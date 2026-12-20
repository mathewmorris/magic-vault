#!/usr/bin/env bash
# Loads a ready-made picture index into the self-hosted database, so the server
# doesn't have to download and read every card picture itself.
#
#   scripts/homelab/load-picture-index.sh picture-index.zip
#
# The file comes from the "Picture index file" workflow on GitHub
# (.github/workflows/picture-index.yml): download its picture-index artifact
# (a .zip) or the picture-index.csv.gz inside it. See docs/self-hosting.md.
#
# Run it from the repo folder with the stack up. Safe to run again: it
# replaces pictures already loaded. Pictures for cards this database doesn't
# have yet (load the cards first) are skipped and counted.
set -euo pipefail

file="${1:-}"
if [ -z "$file" ] || [ ! -f "$file" ]; then
  echo "Usage: $0 picture-index.zip (or picture-index.csv.gz)" >&2
  exit 1
fi

compose_file="${COMPOSE_FILE:-compose.homelab.yaml}"

# The rows, as CSV: cardId, face, modelId, embedding.
rows() {
  case "$file" in
    *.zip)
      if command -v unzip >/dev/null; then
        unzip -p "$file" picture-index.csv.gz | gunzip -c
      else
        python3 -c 'import sys, zipfile; sys.stdout.buffer.write(zipfile.ZipFile(sys.argv[1]).read("picture-index.csv.gz"))' "$file" | gunzip -c
      fi
      ;;
    *.gz) gunzip -c "$file" ;;
    *) cat "$file" ;;
  esac
}

echo "Loading $file into the homelab database. This takes a few minutes."

{
  cat <<'SQL'
\set ON_ERROR_STOP on
SET maintenance_work_mem = '256MB';
BEGIN;
CREATE TEMP TABLE picture_index (card_id text, face integer, model_id text, embedding text) ON COMMIT DROP;
COPY picture_index FROM STDIN WITH (FORMAT csv);
SQL
  rows
  cat <<'SQL'
\.
-- Rebuilding the nearest-neighbour index once is far quicker than updating
-- it row by row, so drop it for the load and put it back after (same
-- definition as prisma/migrations/20261126060000_add_card_embeddings).
DROP INDEX IF EXISTS "CardEmbedding_embedding_hnsw_idx";
INSERT INTO "CardEmbedding" ("cardId", "face", "modelId", "embedding")
SELECT p.card_id, p.face, p.model_id, p.embedding::halfvec(256)
  FROM picture_index p
  JOIN "Card" c ON c."id" = p.card_id
ON CONFLICT ("cardId", "face", "modelId")
DO UPDATE SET "embedding" = EXCLUDED."embedding", "createdAt" = CURRENT_TIMESTAMP;
\echo Rebuilding the picture search index...
CREATE INDEX "CardEmbedding_embedding_hnsw_idx" ON "CardEmbedding" USING hnsw ("embedding" halfvec_cosine_ops);
SELECT count(*) AS "pictures in file",
       count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM "Card" c WHERE c."id" = p.card_id)) AS "skipped (card not loaded)"
  FROM picture_index p;
COMMIT;
SELECT "modelId" AS model, count(*) AS "pictures indexed" FROM "CardEmbedding" GROUP BY 1;
SQL
} | docker compose -f "$compose_file" exec -T db psql -q -U magic_vault -d magic_vault

echo "Done. Open /scan and point the camera at a card."
