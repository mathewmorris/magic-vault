###################################################
# Sync of Scryfall's rulings bulk file into the CardRuling table
###################################################
# Used by `python sync.py apply-rulings` (see sync.py) and the daily
# .github/workflows/scryfall-sync.yml run.
#
# Scryfall's "rulings" bulk file is a flat list of rulings, each tagged with
# the oracle_id of the card it's about. Rulings belong to the oracle card, so
# every printing of a card shares them. We store one CardRuling row per
# oracle_id holding that card's rulings as a small JSON array (source,
# published_at, comment), which keeps the table to a few MB.
#
# Like the card sync, a hash of each oracle card's rulings is saved between
# runs (state/rulings/hashes.json), so a normal day only sends the cards whose
# rulings changed. Rows that already match are never rewritten either way.
# Oracle cards that no longer have rulings in the file are deleted. Last, the
# "rulings" row in SyncState records that a full sync finished, which tells
# the app it can trust "no row" to mean "no rulings" (before the first sync
# it asks Scryfall instead). All of it happens in one transaction.
import hashlib
import json
import logging
import re

logger = logging.getLogger('sync')

RULING_FIELDS = ('source', 'published_at', 'comment')
SYNC_STATE_NAME = 'rulings'
# The real file covers ~25k oracle cards. One this small is broken or
# truncated, so the sync refuses rather than deleting most of the table.
MIN_ORACLE_IDS = 5000

UUID = re.compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-'
                  r'[0-9a-f]{12}$')

UPSERT_SQL = '''
INSERT INTO "CardRuling" (oracle_id, rulings, "updatedAt")
VALUES (%s, %s::jsonb, now())
ON CONFLICT (oracle_id) DO UPDATE
SET rulings = EXCLUDED.rulings, "updatedAt" = EXCLUDED."updatedAt"
WHERE "CardRuling".rulings IS DISTINCT FROM EXCLUDED.rulings
'''

DELETE_MISSING_SQL = '''
DELETE FROM "CardRuling" r
WHERE NOT EXISTS (SELECT 1 FROM ruling_keep_ids k
                  WHERE k.oracle_id = r.oracle_id)
'''

SYNC_STATE_SQL = '''
INSERT INTO "SyncState" (name, "bulkUpdatedAt", "itemCount", "syncedAt")
VALUES (%s, %s, %s, now())
ON CONFLICT (name) DO UPDATE
SET "bulkUpdatedAt" = EXCLUDED."bulkUpdatedAt",
    "itemCount" = EXCLUDED."itemCount",
    "syncedAt" = EXCLUDED."syncedAt"
'''


def group_rulings(entries):
    """Group a stream of rulings by oracle_id.

    Returns (grouped, skipped): grouped maps oracle_id to that card's
    rulings, oldest first (file order breaks ties), each trimmed to
    source/published_at/comment. Entries missing one of those or with a
    malformed oracle_id are skipped and counted.
    """
    grouped = {}
    skipped = 0
    for entry in entries:
        if not isinstance(entry, dict):
            skipped += 1
            continue
        oracle_id = entry.get('oracle_id')
        ruling = {name: entry.get(name) for name in RULING_FIELDS}
        if (not isinstance(oracle_id, str) or not UUID.match(oracle_id)
                or not all(isinstance(v, str) and v for v in ruling.values())):
            skipped += 1
            continue
        grouped.setdefault(oracle_id, []).append(ruling)
    for rulings in grouped.values():
        # sort() is stable, so same-day rulings keep Scryfall's order.
        rulings.sort(key=lambda r: r['published_at'])
    return grouped, skipped


def rulings_json(rulings):
    return json.dumps(rulings, separators=(',', ':'), ensure_ascii=False)


def rulings_hash(rulings):
    return hashlib.sha256(rulings_json(rulings).encode('utf-8')).hexdigest()


class RulingsPlan:
    """What changed since the hashes the last run saved."""

    def __init__(self, grouped, previous_hashes):
        self.hashes = {oid: rulings_hash(r) for oid, r in grouped.items()}
        self.changed = sorted(oid for oid, digest in self.hashes.items()
                              if previous_hashes.get(oid) != digest)
        self.new = sum(1 for oid in self.changed if oid not in previous_hashes)
        self.removed = sorted(set(previous_hashes) - set(self.hashes))


def _batches(items, size):
    for start in range(0, len(items), size):
        yield items[start:start + size]


def write_rulings(conn, grouped, plan, updated_at, batch_size=500,
                  min_oracle_ids=MIN_ORACLE_IDS):
    """Upsert changed rows, delete missing ones and mark the sync done.

    Returns the number of rows deleted. Everything is one transaction.
    """
    if batch_size < 1:
        raise ValueError('batch_size must be at least 1')
    if len(grouped) < min_oracle_ids:
        raise RuntimeError(
            f'Refusing to sync rulings: the file only covered {len(grouped)} '
            f'cards (expected at least {min_oracle_ids})')
    cursor = conn.cursor()
    try:
        written = 0
        for batch in _batches(plan.changed, batch_size):
            cursor.executemany(UPSERT_SQL, [(oid, rulings_json(grouped[oid]))
                                            for oid in batch])
            written += len(batch)
            logger.info('Upserted rulings for %d cards so far', written)
        cursor.execute('CREATE TEMP TABLE ruling_keep_ids ON COMMIT DROP AS '
                       'SELECT unnest(%s::text[]) AS oracle_id',
                       (sorted(grouped),))
        cursor.execute(DELETE_MISSING_SQL)
        deleted = cursor.rowcount
        cursor.execute(SYNC_STATE_SQL, (SYNC_STATE_NAME, updated_at,
                                        len(grouped)))
        conn.commit()
    except BaseException:
        conn.rollback()
        logger.exception('Rulings sync failed, rolled back')
        raise
    finally:
        cursor.close()
    return deleted


def summary(grouped, skipped, plan, deleted=None):
    total = sum(len(r) for r in grouped.values())
    text = (f'{total} rulings for {len(grouped)} cards: {plan.new} cards new, '
            f'{len(plan.changed) - plan.new} changed, '
            f'{len(grouped) - len(plan.changed)} unchanged, '
            f'{skipped} rulings skipped, {len(plan.removed)} cards lost their '
            f'rulings since the last run')
    if deleted is not None:
        text += f'. Deleted {deleted} rows no longer in the file'
    return text
