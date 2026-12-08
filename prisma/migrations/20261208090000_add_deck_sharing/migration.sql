-- Deck sharing (issue 176). Additive: every existing deck stays private.

-- AlterTable
ALTER TABLE "Deck" ADD COLUMN "shareEnabled" BOOLEAN NOT NULL DEFAULT false;
