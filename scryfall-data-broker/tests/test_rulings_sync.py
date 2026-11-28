import argparse
import io
import json
import os
import tempfile
import unittest
from contextlib import redirect_stdout
from unittest import mock

import rulings_sync
import sync

A = 'f97e405d-4c24-4d4d-9e19-e349c073113c'
B = 'ae92942b-919c-4ea9-b693-85fcef765d5a'
C = 'edd531b9-f615-4399-8c8c-1c5e18c4acbf'


def ruling(oracle_id, published_at='2009-10-01', comment='A ruling.',
           source='wotc'):
    return {'object': 'ruling', 'oracle_id': oracle_id, 'source': source,
            'published_at': published_at, 'comment': comment}


class FakeCursor:
    def __init__(self, fail_on=None):
        self.calls = []
        self.rowcount = 0
        self.closed = False
        self.fail_on = fail_on

    def executemany(self, sql, params):
        self.calls.append(('executemany', sql, list(params)))
        if self.fail_on == 'executemany':
            raise RuntimeError('boom')

    def execute(self, sql, params=None):
        self.calls.append(('execute', sql, params))
        if 'DELETE' in sql:
            self.rowcount = 2

    def close(self):
        self.closed = True


class FakeConnection:
    def __init__(self, cursor=None):
        self.cursor_obj = cursor or FakeCursor()
        self.committed = False
        self.rolled_back = False
        self.closed = False

    def cursor(self):
        return self.cursor_obj

    def commit(self):
        self.committed = True

    def rollback(self):
        self.rolled_back = True

    def close(self):
        self.closed = True


class GroupRulingsTest(unittest.TestCase):
    def test_groups_by_oracle_id_oldest_first_and_trims_fields(self):
        grouped, skipped = rulings_sync.group_rulings([
            ruling(A, '2020-01-01', 'later'),
            ruling(B, '2004-10-04', 'fuse'),
            ruling(A, '2009-10-01', 'first'),
            ruling(A, '2020-01-01', 'later, same day', source='scryfall'),
        ])
        self.assertEqual(skipped, 0)
        self.assertEqual(grouped[A], [
            {'source': 'wotc', 'published_at': '2009-10-01',
             'comment': 'first'},
            {'source': 'wotc', 'published_at': '2020-01-01',
             'comment': 'later'},
            {'source': 'scryfall', 'published_at': '2020-01-01',
             'comment': 'later, same day'},
        ])
        self.assertEqual(list(grouped[B][0]), list(rulings_sync.RULING_FIELDS))

    def test_skips_malformed_entries(self):
        grouped, skipped = rulings_sync.group_rulings([
            ruling(A),
            ruling('not-a-uuid'),
            ruling(B, comment=''),
            {'oracle_id': C, 'source': 'wotc'},
            'junk',
        ])
        self.assertEqual(list(grouped), [A])
        self.assertEqual(skipped, 4)


class RulingsPlanTest(unittest.TestCase):
    def test_finds_new_changed_unchanged_and_removed(self):
        old, _ = rulings_sync.group_rulings([ruling(A), ruling(B), ruling(C)])
        previous = {oid: rulings_sync.rulings_hash(r) for oid, r in old.items()}
        new, _ = rulings_sync.group_rulings([
            ruling(A),                       # unchanged
            ruling(B, comment='Reworded.'),  # changed
            ruling('11111111-1111-4111-8111-111111111111'),  # new
        ])
        plan = rulings_sync.RulingsPlan(new, previous)
        self.assertEqual(plan.changed,
                         sorted([B, '11111111-1111-4111-8111-111111111111']))
        self.assertEqual(plan.new, 1)
        self.assertEqual(plan.removed, [C])

    def test_first_run_sends_everything(self):
        grouped, _ = rulings_sync.group_rulings([ruling(A), ruling(B)])
        plan = rulings_sync.RulingsPlan(grouped, {})
        self.assertEqual(plan.changed, sorted([A, B]))
        self.assertEqual(plan.new, 2)


class WriteRulingsTest(unittest.TestCase):
    def setUp(self):
        self.grouped, _ = rulings_sync.group_rulings(
            [ruling(A), ruling(B), ruling(C)])
        self.plan = rulings_sync.RulingsPlan(self.grouped, {})

    def test_upserts_deletes_missing_and_marks_the_sync_in_one_transaction(self):
        conn = FakeConnection()
        deleted = rulings_sync.write_rulings(conn, self.grouped, self.plan,
                                             'T1', batch_size=2,
                                             min_oracle_ids=1)
        self.assertEqual(deleted, 2)
        self.assertTrue(conn.committed)
        calls = conn.cursor_obj.calls
        upserts = [c for c in calls if c[0] == 'executemany']
        self.assertEqual([len(c[2]) for c in upserts], [2, 1])
        oracle_id, payload = upserts[0][2][0]
        self.assertEqual(json.loads(payload), self.grouped[oracle_id])
        self.assertIn('IS DISTINCT FROM', upserts[0][1])
        executes = [c for c in calls if c[0] == 'execute']
        self.assertEqual(executes[0][2], (sorted(self.grouped),))
        self.assertIn('DELETE FROM "CardRuling"', executes[1][1])
        self.assertEqual(executes[2][2], ('rulings', 'T1', 3))
        self.assertTrue(conn.cursor_obj.closed)

    def test_refuses_a_file_that_covers_too_few_cards(self):
        conn = FakeConnection()
        with self.assertRaises(RuntimeError):
            rulings_sync.write_rulings(conn, self.grouped, self.plan, 'T1',
                                       min_oracle_ids=10)
        self.assertEqual(conn.cursor_obj.calls, [])
        self.assertFalse(conn.committed)

    def test_rolls_back_on_error(self):
        conn = FakeConnection(FakeCursor(fail_on='executemany'))
        with self.assertRaises(RuntimeError), \
                self.assertLogs('sync', level='ERROR'):
            rulings_sync.write_rulings(conn, self.grouped, self.plan, 'T1',
                                       min_oracle_ids=1)
        self.assertTrue(conn.rolled_back)
        self.assertFalse(conn.committed)


def rulings_args(state_dir, **overrides):
    values = dict(rulings='unused.json', state_dir=state_dir, updated_at='T2',
                  dry_run=False, full=False, batch_size=500, min_cards=1)
    values.update(overrides)
    return argparse.Namespace(**values)


class ApplyRulingsCommandTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.state = os.path.join(self.tmp.name, 'rulings')
        self.entries = [ruling(A), ruling(B)]

    def tearDown(self):
        self.tmp.cleanup()

    def run_apply(self, entries, **overrides):
        conn = FakeConnection()
        with mock.patch.dict(os.environ, {'DATABASE_URL': 'postgres://x'}), \
                redirect_stdout(io.StringIO()) as out, \
                self.assertLogs('sync', level='INFO'):
            sync.cmd_apply_rulings(rulings_args(self.state, **overrides),
                                   entries=entries, connect=lambda url: conn)
        return conn, out.getvalue()

    def test_saves_state_after_commit_and_next_run_is_incremental(self):
        conn, out = self.run_apply(self.entries)
        self.assertTrue(conn.committed and conn.closed)
        self.assertIn('2 cards new', out)
        self.assertEqual(sync.load_state(self.state)['updated_at'], 'T2')
        self.assertEqual(set(sync.load_hashes(self.state)), {A, B})

        conn, out = self.run_apply([ruling(A), ruling(B, comment='New.')],
                                   updated_at='T3')
        upserts = [c for c in conn.cursor_obj.calls if c[0] == 'executemany']
        self.assertEqual([p[0] for p in upserts[0][2]], [B])
        self.assertIn('0 cards new, 1 changed, 1 unchanged', out)

    def test_full_resends_everything(self):
        self.run_apply(self.entries)
        conn, out = self.run_apply(self.entries, full=True)
        self.assertIn('2 cards new', out)

    def test_dry_run_never_connects_or_saves_state(self):
        with redirect_stdout(io.StringIO()) as out, \
                self.assertLogs('sync', level='INFO'):
            sync.cmd_apply_rulings(
                rulings_args(self.state, dry_run=True), entries=self.entries,
                connect=lambda url: self.fail('connected on a dry run'))
        self.assertIn('Dry run, nothing written', out.getvalue())
        self.assertFalse(os.path.exists(self.state))

    def test_failed_write_keeps_old_state(self):
        conn = FakeConnection(FakeCursor(fail_on='executemany'))
        with mock.patch.dict(os.environ, {'DATABASE_URL': 'postgres://x'}), \
                self.assertRaises(RuntimeError), \
                self.assertLogs('sync', level='INFO'):
            sync.cmd_apply_rulings(rulings_args(self.state),
                                   entries=self.entries,
                                   connect=lambda url: conn)
        self.assertFalse(os.path.exists(self.state))


class ParseArgsTest(unittest.TestCase):
    def test_apply_rulings_and_check_bulk_type(self):
        args = sync.parse_args(['apply-rulings', 'r.json', '--dry-run'])
        self.assertEqual((args.command, args.rulings, args.state_dir),
                         ('apply-rulings', 'r.json', 'state/rulings'))
        args = sync.parse_args(['check', '--bulk-type', 'rulings'])
        self.assertEqual(args.bulk_type, 'rulings')
        self.assertEqual(sync.parse_args(['check']).bulk_type, 'default_cards')

    def test_check_reads_the_requested_bulk_type(self):
        entry = {'type': 'rulings', 'updated_at': 'R1',
                 'download_uri': 'https://data.scryfall.io/rulings/r.json'}
        with tempfile.TemporaryDirectory() as tmp, \
                mock.patch.object(sync, 'fetch_bulk_entry',
                                  return_value=entry) as fetch, \
                mock.patch.dict(os.environ, {'GITHUB_OUTPUT': ''}), \
                redirect_stdout(io.StringIO()) as out, \
                self.assertLogs('sync', level='INFO'):
            sync.cmd_check(argparse.Namespace(state_dir=tmp, force=False,
                                              bulk_type='rulings'))
        fetch.assert_called_once_with('rulings')
        self.assertTrue(json.loads(out.getvalue())['changed'])


if __name__ == '__main__':
    unittest.main()
