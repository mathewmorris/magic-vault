-- Official rulings per oracle card, synced from Scryfall's "rulings" bulk
-- file by scryfall-data-broker/rulings_sync.py, and a record of when each
-- bulk sync last finished.

-- CreateTable
CREATE TABLE "CardRuling" (
    "oracle_id" TEXT NOT NULL,
    "rulings" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CardRuling_pkey" PRIMARY KEY ("oracle_id")
);

-- CreateTable
CREATE TABLE "SyncState" (
    "name" TEXT NOT NULL,
    "bulkUpdatedAt" TEXT,
    "itemCount" INTEGER,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SyncState_pkey" PRIMARY KEY ("name")
);
