-- Copies you own and which decks hold them (Mat and Reid, Dec 6). Additive:
-- every existing deck reads as not built and every entry as no proxies,
-- same as before.

-- AlterTable
ALTER TABLE "Deck" ADD COLUMN "built" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "CardsOnDecks" ADD COLUMN "proxies" INTEGER NOT NULL DEFAULT 0;
