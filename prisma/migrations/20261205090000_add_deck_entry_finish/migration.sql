-- Foil marker on deck entries (issue 153). Additive: every existing entry
-- reads as nonfoil, same as before.

-- AlterTable
ALTER TABLE "CardsOnDecks" ADD COLUMN "finish" TEXT NOT NULL DEFAULT 'nonfoil';
