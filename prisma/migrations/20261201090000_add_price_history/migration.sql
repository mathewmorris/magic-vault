-- Price history: a daily snapshot of what each collection is worth, and the
-- days each collected card's price changed. Both are written by the nightly
-- sync (scryfall-data-broker/price_history.py). Prices are whole cents.

-- CreateTable
CREATE TABLE "CardPriceHistory" (
    "cardId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "usd" INTEGER,
    "usdFoil" INTEGER,
    "usdEtched" INTEGER,

    CONSTRAINT "CardPriceHistory_pkey" PRIMARY KEY ("cardId","day")
);

-- CreateTable
CREATE TABLE "CollectionValueSnapshot" (
    "collectionId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "unpriced" INTEGER NOT NULL,
    "cardCount" INTEGER NOT NULL,

    CONSTRAINT "CollectionValueSnapshot_pkey" PRIMARY KEY ("collectionId","day")
);

-- AddForeignKey
ALTER TABLE "CardPriceHistory" ADD CONSTRAINT "CardPriceHistory_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "Card"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollectionValueSnapshot" ADD CONSTRAINT "CollectionValueSnapshot_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "Collection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
