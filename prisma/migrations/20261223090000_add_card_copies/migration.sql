-- Real copies you own, which deck each one sits in, and their history
-- (issue 206, step 1). Additive only: two new tables and two new columns
-- with defaults, so every existing row reads the same as before. Nothing
-- is filled in here; copies are made from CardsOnCollections counts by the
-- app (src/server/copies/sync.ts), behind the copyTracking flag.

-- AlterTable
ALTER TABLE "User" ADD COLUMN "defaultCollectionId" TEXT;

-- AlterTable
ALTER TABLE "CardsOnDecks" ADD COLUMN "exactPrinting" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "CardCopy" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "collectionId" TEXT NOT NULL,
    "cardId" TEXT NOT NULL,
    "finish" TEXT NOT NULL DEFAULT 'nonfoil',
    "condition" TEXT NOT NULL DEFAULT 'NM',
    "language" TEXT NOT NULL DEFAULT 'en',
    "deckId" TEXT,
    "board" TEXT,
    "leftAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CardCopy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CopyEvent" (
    "id" TEXT NOT NULL,
    "copyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "deckId" TEXT,
    "deckName" TEXT,
    "board" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CopyEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CardCopy_userId_idx" ON "CardCopy"("userId");

-- CreateIndex
CREATE INDEX "CardCopy_collectionId_cardId_finish_idx" ON "CardCopy"("collectionId", "cardId", "finish");

-- CreateIndex
CREATE INDEX "CardCopy_deckId_idx" ON "CardCopy"("deckId");

-- CreateIndex
CREATE INDEX "CopyEvent_copyId_createdAt_idx" ON "CopyEvent"("copyId", "createdAt");

-- CreateIndex
CREATE INDEX "CopyEvent_userId_createdAt_idx" ON "CopyEvent"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "CardCopy" ADD CONSTRAINT "CardCopy_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardCopy" ADD CONSTRAINT "CardCopy_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "Collection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardCopy" ADD CONSTRAINT "CardCopy_deckId_fkey" FOREIGN KEY ("deckId") REFERENCES "Deck"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CopyEvent" ADD CONSTRAINT "CopyEvent_copyId_fkey" FOREIGN KEY ("copyId") REFERENCES "CardCopy"("id") ON DELETE CASCADE ON UPDATE CASCADE;
