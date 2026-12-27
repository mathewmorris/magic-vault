# Environment variables

Every setting the app reads. For local dev, copy `.env.example` to `.env.local` and you're set: nothing below needs a real key to run the app. Server-side variables are checked in `src/env.js`, and feature flags live in `src/utils/featureFlags.ts`.

`NEXT_PUBLIC_` variables are baked into the browser bundle at build time. Change one and you need a rebuild (locally) or a redeploy (on Vercel) before it shows.

## Core

| Variable | Needed | What it's for |
|---|---|---|
| `DATABASE_URL` | Always | Postgres connection string. Postgres 16 with pgvector 0.7 or newer. |
| `NEXTAUTH_URL` | Always | The app's own URL, like `http://localhost:3000`. On Vercel it's taken from `VERCEL_URL`. |
| `NEXTAUTH_SECRET` | Production | Signs session cookies. Optional in dev and previews. |
| `SKIP_ENV_VALIDATION` | No | Set it to skip the `src/env.js` checks. The test scripts and CI set it. |

## Sign-in

| Variable | Needed | What it's for |
|---|---|---|
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | Vercel production | Discord sign-in. |
| `GITHUB_ID`, `GITHUB_SECRET` | Vercel production | GitHub sign-in. |
| `GOOGLE_ID`, `GOOGLE_SECRET` | Vercel production | Google sign-in. |
| `EMAIL_SERVER` | No | SMTP server for the email magic link, like `smtp://localhost:1025` for Mailcatcher. Email sign-in is on only when this and `EMAIL_FROM` are both set. |
| `EMAIL_FROM` | No | The address sign-in emails come from. |

## Previews and tests

| Variable | Needed | What it's for |
|---|---|---|
| `VERCEL_ENV` | No | Set by Vercel (`preview` or `production`). Unset locally. With `preview`, EDHREC picks are made up (`src/server/edhrec/standIn.ts`), except on a production host. |
| `PREVIEW_LOGIN` | No | `on` turns on the pick-a-test-user sign-in at `/preview-login`, but only together with `VERCEL_ENV=preview`, and never on a production host. Set on Vercel's Preview environment and in the CI browser tests. Locally, set both to sign in as a test user. |
| `PREVIEW_PASSCODES` | On Vercel Preview | Who gets past the preview gate (`src/middleware.ts`): one code per person, as `name=code` pairs, comma separated, e.g. `mat=some long phrase,reid=another long phrase`. Every Vercel preview shows a closed-door page with one box; the right code gives a 30-day pass on that preview and goes straight to the test-user picker. Codes under 12 characters are ignored, and can't contain commas. Caps and extra spaces don't matter. Unset means nobody gets in, and the door says so. Changes only reach a preview when it's redeployed; taking a name out then ends that person's passes. Needs `NEXTAUTH_SECRET` set on Preview too, to sign the passes. |
| `PREVIEW_AUTOMATION_KEY` | On Vercel Preview | Lets automation (the preview check) past the preview gate when sent in the `x-preview-key` header or, from a browser, the `mv_preview_key` cookie. Never put it in a link. Keys under 24 characters are ignored. |
| `PREVIEW_GATE` | No | `on` turns the preview gate on outside Vercel, for the gate's own CI test. |
| `SCRYFALL_FALLBACK` | No | `off` keeps card search local. On by default (off under Jest): a search with no local match asks Scryfall and saves the cards it finds. |
| `E2E_BASE_URL` | No | Where Playwright points. Defaults to `http://localhost:3000`. |
| `E2E_PREVIEW_LOGIN` | No | `on` runs the e2e specs that sign in as test users. |
| `E2E_PREVIEW_KEY` | No | The preview automation key. Playwright keeps it in a cookie for the preview, so specs can run against a real one and no other site sees the key. Used by the Preview check only. |

## Optional extras

All off when unset.

| Variable | What it's for |
|---|---|
| `NEXT_PUBLIC_DONATION_URL` | An `https://` donation link. Shows "Support Magic Vault" in the footer and on /about. |
| `AFFILIATE_LINKS` | `on` or `off` (default `off`). Turns affiliate tracking on buy links. While off, buy links use Scryfall's own store links and no disclosure shows. |
| `TCGPLAYER_AFFILIATE_URL` | TCGplayer tracking link (`https://`). The product page goes on the end as `?u=`. Used only while `AFFILIATE_LINKS=on`. |
| `CARDKINGDOM_PARTNER_ID` | Card Kingdom partner ID, sent as `?partner=`. Used only while `AFFILIATE_LINKS=on`. |
| `COLLECTION_SUMMARY_TOKEN` | Turns on the read-only `GET /api/collection-summary` endpoint (a collection's value and biggest price moves, for a personal dashboard). A secret of at least 32 characters, sent as `Authorization: Bearer <token>`. Never put it in a URL. Needs `COLLECTION_SUMMARY_COLLECTION_ID` too. |
| `COLLECTION_SUMMARY_COLLECTION_ID` | The id of the one collection that endpoint summarizes. The request can't choose another. Unset or blank, or a missing or too-short token, and the endpoint answers 404. |
| `JUDGE_CALL_GITHUB_TOKEN` | A fine-grained GitHub token with Issues read and write. With it, Judge Call reports are filed as GitHub issues. Without it they're only saved in the database. |
| `JUDGE_CALL_GITHUB_REPO` | `owner/name` to file reports in. Defaults to this repo. |
| `JUDGE_CALL_GITHUB_ON_PREVIEW` | `on` lets previews and test users file real issues too. Off, previews never file, even if a token reaches them. |
| `CRON_SECRET` | Guards `/api/collections/cleanup`, the nightly Vercel cron in `vercel.json`. Unset, the route turns everyone away. |

## Feature flags

A flag is on when its value is `true`, `1`, `on` or `yes` (any case), and off otherwise. All are read at build time.

| Variable | Unset means | What it turns on |
|---|---|---|
| `NEXT_PUBLIC_FEATURE_AI_SCAN` | Off | The AI scanner on /scan. Off, /scan uses title OCR and the scan API answers 404. Setup: [card-recognition.md](card-recognition.md). |
| `NEXT_PUBLIC_FEATURE_AI_SCAN_DEBUG` | Off | The scanner's debug view: raw corners, detector and score over the camera, and what matched after each capture. On in previews. |
| `NEXT_PUBLIC_FEATURE_SCAN_REVIEW` | Follows `AI_SCAN_DEBUG` | Scanned cards wait in a review list (kept in the browser) and only go into the collection, and a deck run's deck, on "Add all". |
| `NEXT_PUBLIC_FEATURE_DECK_RUN_V2` | Follows `AI_SCAN_DEBUG` | Deck run v2 on /scan: good guesses go in marked, the run builds a deck, and the end screen has the full numbers. |
| `NEXT_PUBLIC_FEATURE_PLAIN_SLEEVES` | Follows `AI_SCAN_DEBUG` | The scanner finds cards inside clear and black sleeves too, not only coloured ones. |
| `NEXT_PUBLIC_FEATURE_JUDGE_ASK` | Follows `AI_SCAN_DEBUG` | Judge Call's Ask tab: questions about cards, rulings, combos (Commander Spellbook) and synergy (EDHREC). Never files an issue. |
| `NEXT_PUBLIC_FEATURE_DECK_TO_COLLECTION` | Follows `AI_SCAN_DEBUG` | "Add to collection" on the deck page: puts the deck's cards, or only the ones you're missing, into a collection (issue 157). |
| `NEXT_PUBLIC_FEATURE_DECK_COMBOS` | Follows `AI_SCAN_DEBUG` | Combos and synergy picks on deck pages (issue 160): combos in the deck and one card away from Commander Spellbook, and cards that go with the commander from EDHREC. Both free, no keys. Previews never ask EDHREC: they show made-up picks, marked as test picks. |
| `NEXT_PUBLIC_FEATURE_DECK_COPIES` | Follows `AI_SCAN_DEBUG` | Copies you own and where they are (Mat and Reid, Dec 6): a Built checkbox on decks, proxies on deck cards, a mark on a card whose copy sits in another built deck (tap it for the deck), and owned counts in the add-cards panels. |
| `NEXT_PUBLIC_FEATURE_SCAN_NAME_FIRST` | Follows `AI_SCAN_DEBUG` | The scanner goes by the name first: a rough name read finds the card, then set code, number, year and symbol pick the printing, and when they can't it asks only which printing. |
| `NEXT_PUBLIC_FEATURE_SCAN_SYMBOL_SIZED` | Follows `AI_SCAN_DEBUG` | The scanner matches the set symbol at the size it read it, with its outline and holes, and finds wide symbols (M12's box). Off, it compares filled-in outlines as before. |
| `NEXT_PUBLIC_FEATURE_DECK_SHARING` | Follows `AI_SCAN_DEBUG` | Deck sharing (issue 176): the owner turns sharing on for a deck, and anyone signed in with the link sees it read only. Decks stay private until shared. |
| `NEXT_PUBLIC_FEATURE_CARD_COPIES_BY_PRINTING` | Follows `AI_SCAN_DEBUG` | The card page's Your copies panel goes printing by printing (issue 181): how many of each printing you have and which collections and decks hold it. |
| `NEXT_PUBLIC_FEATURE_CARD_BACKS` | Follows `AI_SCAN_DEBUG` | A card back per look: the back that shows while a card's picture loads is a Magic Vault sleeve for the look you're in, and Lamplight shows the real Magic back (Scryfall's). Settings shows all three. Needs themes on. |
| `NEXT_PUBLIC_FEATURE_UPDATE_NOTICE` | Follows `AI_SCAN_DEBUG` | A heads-up when a newer deploy is live (issue 133): a small card at the top with Refresh and Later. The page checks `/api/version` when it opens, when the tab comes back, and every 15 minutes. Quiet off Vercel, since the build id (`VERCEL_DEPLOYMENT_ID`, baked in by `next.config.js`) is empty there. |
| `NEXT_PUBLIC_FEATURE_ADD_SUGGEST` | Follows `AI_SCAN_DEBUG` | Forgiving search in the add-cards panels: names spelled a bit off, your own cards first, cards legal in a deck's format first, arrow keys and Enter move through the names. |
| `NEXT_PUBLIC_FEATURE_SPLIT_FINISHES` | Follows `AI_SCAN_DEBUG` | Foil and non-foil copies of one card side by side in a collection (issue 182): "+ Foil" on a card, "Make 1 foil" to split one copy off, and Add foil in the add panel. |
| `NEXT_PUBLIC_FEATURE_COPY_TRACKING` | Follows `AI_SCAN_DEBUG` | Real copies (issue 206, step 1): each copy you own is its own row that can sit in one deck at a time and keeps a history. On your own decks the owned pill opens a Manage drawer (step 2), and Your decks has a review that puts your free copies into decks, with Undo (step 2b); the copies calls keep copies in step with your collection counts and work out where your free copies would go in your decks. Adding a card to a deck uses a free copy, taking it out gives the copy back, and the drawer can pull one from another deck, each with Undo (step 3). See [copies.md](copies.md). |
| `NEXT_PUBLIC_FEATURE_MAGIC_DRAWER` | Follows `AI_SCAN_DEBUG` | The magic drawer (issue 207): the Manage drawer slides open and every version of the card you own fans out, so you can pick which goes in the deck. Needs `COPY_TRACKING` too. See [copies.md](copies.md). |
| `NEXT_PUBLIC_FEATURE_THEMES` | On | The three Late Shift looks with the switcher in the nav. `off` keeps the classic look. Tailwind reads it too. |

"Follows `AI_SCAN_DEBUG`" means it's on wherever the debug view is on (previews) and off in production, until it gets its own value there.

## Scanner models

| Variable | What it's for |
|---|---|
| `NEXT_PUBLIC_SCAN_EMBED_MODEL_URL` | Where the browser loads the card embedding model from. Defaults to the pinned model in `src/utils/recognition/model.ts`. |
| `NEXT_PUBLIC_SCAN_POSE_MODEL_URL` | Where the corner-finding model loads from. Set it to `""` to skip it and use OpenCV only. |

## GitHub Actions settings

Set in the repo's Actions settings, not in `.env`. Only maintainers need these.

| Name | Kind | Used by |
|---|---|---|
| `DATABASE_URL` | Secret | Migrate database (on merge to `main`) and the nightly Scryfall card sync. |
| `PREVIEW_DATABASE_URL` | Secret | Card image embeddings, when it targets the preview database. |
| `PREVIEW_AUTOMATION_KEY` | Secret | The Preview check's way past the preview gate; the same value as `PREVIEW_AUTOMATION_KEY` on Vercel Preview. |
| `AI_SCAN_INDEX_ENABLED` | Variable | `true` lets the nightly Card image embeddings job run against production. |

Self-hosting with `compose.homelab.yaml` has its own env file, `.env.homelab.example`. See [self-hosting.md](self-hosting.md).
