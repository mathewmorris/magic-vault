###################################################
# Daily price snapshot, for the price history charts
###################################################
# Used by `python sync.py snapshot-prices` (see sync.py), which the daily
# .github/workflows/scryfall-sync.yml run calls after the card sync.
#
# Two tables, both in whole cents:
#
# - CollectionValueSnapshot: one row per (not deleted) collection per day,
#   with the same total the collection page shows (each entry's price for its
#   finish, times its count; entries with no price are counted, not summed).
#   Running twice on one day replaces that day's row.
#
# - CardPriceHistory: a card's usd / usd_foil / usd_etched, for cards that are
#   in someone's collection or deck. A row is only added when the prices
#   differ from the card's newest row before that day, so the price on any
#   day is the newest row on or before it. A rerun redoes that day's rows.
#
# A full daily copy of all ~120k cards' prices would outgrow the free
# database within months, so only cards people own are tracked, and only on
# the days they move. Everything runs in one transaction.
import logging
from datetime import date, datetime, timezone

logger = logging.getLogger('sync')

# Scryfall's prices are decimal strings in dollars ("0.25"). Same check as
# priceFor in src/utils/price.ts: anything else counts as no price.
_DOLLARS = r'^\d+(\.\d{1,2})?$'


def _cents(expr):
    """SQL for a Scryfall price string as whole cents, or NULL."""
    return (f"CASE WHEN {expr} ~ '{_DOLLARS}' "
            f"THEN round(({expr})::numeric * 100)::bigint END")


# Keys of Scryfall's prices object for each finish (FINISHES in price.ts).
_FINISH_PRICE = ('CASE e.finish '
                 "WHEN 'nonfoil' THEN p.prices->>'usd' "
                 "WHEN 'foil' THEN p.prices->>'usd_foil' "
                 "WHEN 'etched' THEN p.prices->>'usd_etched' END")

# Entries whose card id doesn't match a card are skipped, like the app does
# when it reads a collection. An int column holds up to ~$21 million.
COLLECTION_VALUE_SQL = f'''
WITH entry AS (
    SELECT e."collectionId", e.count, {_cents(_FINISH_PRICE)} AS cents
    FROM "CardsOnCollections" e
    JOIN "Collection" c ON c.id = e."collectionId" AND c."deletedAt" IS NULL
    JOIN "Card" k ON k.id = e."cardId"
    LEFT JOIN "CardPrice" p ON p."cardId" = e."cardId"
)
INSERT INTO "CollectionValueSnapshot"
    ("collectionId", "day", "totalCents", "unpriced", "cardCount")
SELECT "collectionId", %(day)s::date,
       LEAST(COALESCE(SUM(cents * count), 0), 2147483647)::int,
       COUNT(*) FILTER (WHERE cents IS NULL)::int,
       LEAST(SUM(count), 2147483647)::int
FROM entry
GROUP BY "collectionId"
ON CONFLICT ("collectionId", "day") DO UPDATE
SET "totalCents" = EXCLUDED."totalCents",
    "unpriced" = EXCLUDED."unpriced",
    "cardCount" = EXCLUDED."cardCount"
'''

# Cards in any collection or deck (deleted ones too: they can be restored,
# and a few extra rows cost next to nothing), with today's prices, where
# those differ from the newest row before today. A card with no row yet and
# no price at all gets none.
CARD_HISTORY_SQL = f'''
WITH owned AS (
    SELECT "cardId" FROM "CardsOnCollections"
    UNION
    SELECT "cardId" FROM "CardsOnDecks"
),
today AS (
    SELECT o."cardId",
           {_cents("p.prices->>'usd'")} AS usd,
           {_cents("p.prices->>'usd_foil'")} AS usd_foil,
           {_cents("p.prices->>'usd_etched'")} AS usd_etched
    FROM owned o
    JOIN "CardPrice" p ON p."cardId" = o."cardId"
)
INSERT INTO "CardPriceHistory" ("cardId", "day", "usd", "usdFoil", "usdEtched")
SELECT t."cardId", %(day)s::date, t.usd, t.usd_foil, t.usd_etched
FROM today t
LEFT JOIN LATERAL (
    SELECT true AS found, h.usd, h."usdFoil" AS usd_foil,
           h."usdEtched" AS usd_etched
    FROM "CardPriceHistory" h
    WHERE h."cardId" = t."cardId" AND h.day < %(day)s::date
    ORDER BY h.day DESC
    LIMIT 1
) last ON true
WHERE CASE WHEN last.found
           THEN (last.usd, last.usd_foil, last.usd_etched)
                IS DISTINCT FROM (t.usd, t.usd_foil, t.usd_etched)
           ELSE COALESCE(t.usd, t.usd_foil, t.usd_etched) IS NOT NULL
      END
'''

# A rerun on the same day starts that day's card rows over, so a price that
# moved back since the first run doesn't leave a stale change behind.
CLEAR_DAY_SQL = '''
DELETE FROM "CardPriceHistory" WHERE day = %(day)s::date
'''


def today_utc():
    return datetime.now(timezone.utc).date()


def parse_day(text):
    return date.fromisoformat(text) if text else today_utc()


def snapshot(conn, day=None, dry_run=False):
    """Write the day's collection values and card price changes.

    Returns (collections, cards): how many collection rows were written and
    how many cards got a new price row. A dry run rolls everything back.
    """
    params = {'day': (day or today_utc()).isoformat()}
    cursor = conn.cursor()
    try:
        cursor.execute(COLLECTION_VALUE_SQL, params)
        collections = cursor.rowcount
        cursor.execute(CLEAR_DAY_SQL, params)
        cursor.execute(CARD_HISTORY_SQL, params)
        cards = cursor.rowcount
        if dry_run:
            conn.rollback()
        else:
            conn.commit()
    except BaseException:
        conn.rollback()
        logger.exception('Price snapshot failed, rolled back')
        raise
    finally:
        cursor.close()
    return collections, cards
