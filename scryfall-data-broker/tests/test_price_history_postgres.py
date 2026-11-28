"""The daily price snapshot (price_history.py) against a real Postgres.

Skipped unless BROKER_TEST_DATABASE_URL points at a throwaway database with
the Prisma migrations applied. Deletes every card, user and their history.
"""
import json
import os
import unittest
from datetime import date

import price_history
import sync

URL = os.environ.get('BROKER_TEST_DATABASE_URL')

DAY1 = date(2026, 12, 1)
DAY2 = date(2026, 12, 2)
DAY3 = date(2026, 12, 3)


@unittest.skipUnless(URL, 'BROKER_TEST_DATABASE_URL not set')
class PriceSnapshotTest(unittest.TestCase):
    def setUp(self):
        self.conn = sync.connect_with_retry(URL, attempts=1)
        with self.conn.cursor() as cur:
            cur.execute('DELETE FROM "Card"')
            cur.execute('DELETE FROM "User"')
            cur.execute('''INSERT INTO "User" (id, name) VALUES ('u1', 'Test')''')
            cur.execute('''INSERT INTO "Collection" (id, name, "userId", "updatedAt")
                           VALUES ('binder', 'Binder', 'u1', now()),
                                  ('gone', 'Gone', 'u1', now())''')
            cur.execute('''UPDATE "Collection" SET "deletedAt" = now()
                           WHERE id = 'gone' ''')
            cur.execute('''INSERT INTO "Deck" (id, name, "userId", "updatedAt")
                           VALUES ('deck', 'Deck', 'u1', now())''')
        self.conn.commit()
        self.card('bolt', usd='1.50', usd_foil='4.00')
        self.card('ring', usd='0.99', usd_foil=None, usd_etched='3.10')
        self.card('lotus', usd=None)  # no price at all
        self.card('shock', usd='0.10')  # in a deck only
        self.card('opt', usd='0.05')  # nobody owns it
        self.entry('binder', 'bolt', 'nonfoil', 4)
        self.entry('binder', 'bolt', 'foil', 1)
        self.entry('binder', 'ring', 'foil', 2)  # no foil price
        self.entry('binder', 'ring', 'etched', 1)
        self.entry('binder', 'lotus', 'nonfoil', 1)
        self.entry('binder', 'missing-card', 'nonfoil', 9)  # skipped
        self.entry('gone', 'bolt', 'nonfoil', 1)
        with self.conn.cursor() as cur:
            cur.execute('''INSERT INTO "CardsOnDecks"
                           ("deckId", "cardId", count, "updatedAt")
                           VALUES ('deck', 'shock', 4, now())''')
        self.conn.commit()

    def tearDown(self):
        self.conn.rollback()
        with self.conn.cursor() as cur:
            cur.execute('DELETE FROM "Card"')
            cur.execute('DELETE FROM "User"')
        self.conn.commit()
        self.conn.close()

    def card(self, card_id, **prices):
        with self.conn.cursor() as cur:
            cur.execute('''INSERT INTO "Card"
                           (id, name, scryfall_uri, image_status, layout)
                           VALUES (%s, %s, 'https://scryfall.com', 'x', 'normal')''',
                        (card_id, card_id))
            cur.execute('''INSERT INTO "CardPrice" ("cardId", prices)
                           VALUES (%s, %s::jsonb)''',
                        (card_id, json.dumps(prices)))
        self.conn.commit()

    def set_prices(self, card_id, **prices):
        with self.conn.cursor() as cur:
            cur.execute('''UPDATE "CardPrice" SET prices = %s::jsonb
                           WHERE "cardId" = %s''', (json.dumps(prices), card_id))
        self.conn.commit()

    def entry(self, collection, card_id, finish, count):
        with self.conn.cursor() as cur:
            cur.execute('''INSERT INTO "CardsOnCollections"
                           ("collectionId", "cardId", finish, count, "updatedAt")
                           VALUES (%s, %s, %s, %s, now())''',
                        (collection, card_id, finish, count))
        self.conn.commit()

    def values(self):
        self.conn.rollback()
        with self.conn.cursor() as cur:
            cur.execute('''SELECT "collectionId", day, "totalCents", unpriced,
                                  "cardCount"
                           FROM "CollectionValueSnapshot" ORDER BY 1, 2''')
            return cur.fetchall()

    def history(self):
        self.conn.rollback()
        with self.conn.cursor() as cur:
            cur.execute('''SELECT "cardId", day, usd, "usdFoil", "usdEtched"
                           FROM "CardPriceHistory" ORDER BY 1, 2''')
            return cur.fetchall()

    def test_collection_value_matches_the_page_total(self):
        collections, _cards = price_history.snapshot(self.conn, DAY1)
        self.assertEqual(collections, 1)
        # 4 x $1.50 + 1 x $4.00 foil + 1 x $3.10 etched. Ring foil and Lotus
        # have no price; the missing card and the deleted collection are left
        # out.
        self.assertEqual(self.values(), [('binder', DAY1, 1310, 2, 9)])

    def test_rerun_on_the_same_day_replaces_the_value(self):
        price_history.snapshot(self.conn, DAY1)
        self.set_prices('bolt', usd='2.00', usd_foil='4.00')
        price_history.snapshot(self.conn, DAY1)
        self.assertEqual(self.values(), [('binder', DAY1, 1510, 2, 9)])

    def test_card_history_only_for_owned_cards_with_a_price(self):
        _collections, cards = price_history.snapshot(self.conn, DAY1)
        self.assertEqual(cards, 3)
        self.assertEqual(self.history(), [
            ('bolt', DAY1, 150, 400, None),
            ('ring', DAY1, 99, None, 310),
            ('shock', DAY1, 10, None, None),
        ])

    def test_card_history_only_adds_a_row_when_a_price_moves(self):
        price_history.snapshot(self.conn, DAY1)
        _collections, cards = price_history.snapshot(self.conn, DAY2)
        self.assertEqual(cards, 0)
        self.set_prices('bolt', usd='1.75', usd_foil='4.00')
        _collections, cards = price_history.snapshot(self.conn, DAY3)
        self.assertEqual(cards, 1)
        bolt = [row for row in self.history() if row[0] == 'bolt']
        self.assertEqual(bolt, [('bolt', DAY1, 150, 400, None),
                                ('bolt', DAY3, 175, 400, None)])
        # One value row a day either way.
        self.assertEqual([row[1] for row in self.values()], [DAY1, DAY2, DAY3])

    def test_price_that_goes_away_is_recorded(self):
        price_history.snapshot(self.conn, DAY1)
        self.set_prices('shock')
        price_history.snapshot(self.conn, DAY2)
        shock = [row for row in self.history() if row[0] == 'shock']
        self.assertEqual(shock, [('shock', DAY1, 10, None, None),
                                 ('shock', DAY2, None, None, None)])

    def test_rerun_drops_a_change_that_moved_back(self):
        price_history.snapshot(self.conn, DAY1)
        self.set_prices('bolt', usd='9.99', usd_foil='4.00')
        price_history.snapshot(self.conn, DAY2)
        self.set_prices('bolt', usd='1.50', usd_foil='4.00')
        price_history.snapshot(self.conn, DAY2)
        bolt = [row for row in self.history() if row[0] == 'bolt']
        self.assertEqual(bolt, [('bolt', DAY1, 150, 400, None)])

    def test_bad_price_strings_count_as_no_price(self):
        self.set_prices('bolt', usd='1.5.0', usd_foil='-4')
        price_history.snapshot(self.conn, DAY1)
        self.assertEqual(self.values(), [('binder', DAY1, 310, 4, 9)])

    def test_dry_run_writes_nothing(self):
        price_history.snapshot(self.conn, DAY1, dry_run=True)
        self.assertEqual(self.values(), [])
        self.assertEqual(self.history(), [])

    def test_history_goes_with_the_card_and_the_collection(self):
        price_history.snapshot(self.conn, DAY1)
        with self.conn.cursor() as cur:
            cur.execute('''DELETE FROM "Card" WHERE id = 'bolt' ''')
            cur.execute('''DELETE FROM "Collection" WHERE id = 'binder' ''')
        self.conn.commit()
        self.assertEqual(self.values(), [])
        self.assertNotIn('bolt', [row[0] for row in self.history()])


if __name__ == '__main__':
    unittest.main()
