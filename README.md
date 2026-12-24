# Magic Vault

A free web app for tracking your Magic: The Gathering collection and decks.

Live at [magic-vault.mathewmorris.com](https://magic-vault.mathewmorris.com). Want to help? Start with [CONTRIBUTING.md](./CONTRIBUTING.md).

## What's in it

- **Card search and card pages**: every printing, prices and price history, rulings, buy links and share buttons.
- **Collections**: import and export, counts and finishes, value over time, and a bin for deleted ones.
- **Decks**: build, import and export, with deck stats.
- **Card scanner** (`/scan`): point your camera at a card and it finds the printing. A small image model runs in the browser and the server matches it against a picture index. See [docs/card-recognition.md](docs/card-recognition.md).
- **Judge Call**: a report button for signed-in users. It sends a bug report with a screenshot, and can file it as a GitHub issue.
- **Late Shift looks**: three looks (Open Late, Phosphor, Lamplight), each in dark and light, with a switcher in the nav.
- **Achievements** for using the app.

## Stack

| Part | What |
|---|---|
| App | [Next.js 15](https://nextjs.org) (App Router), React 18, TypeScript |
| API | [tRPC 10](https://trpc.io) with Zod |
| Database | Postgres 16 with [pgvector](https://github.com/pgvector/pgvector), through [Prisma 5](https://prisma.io) |
| Sign-in | [NextAuth 4](https://next-auth.js.org): Google, Discord, GitHub and an email magic link |
| Styling | [Tailwind CSS 3](https://tailwindcss.com) plus the Late Shift theme package (in `vendor/`) |
| Tests | Jest (unit and integration), Playwright (end to end) |
| Card data sync | Python, in `scryfall-data-broker/` |
| Hosting | Vercel (app), Neon (Postgres), GitHub Actions (CI and nightly jobs) |

## Quick start

You need Node 24 (see `.node-version`) and Docker. [CONTRIBUTING.md](./CONTRIBUTING.md#local-setup) has the full walkthrough, a no-Docker route, and how to get cards into your database.

```bash
git clone https://github.com/mathewmorris/magic-vault
cd magic-vault
npm install
cp .env.example .env.local

# Postgres (with pgvector) and Mailcatcher
docker compose up -d db mailcatcher

# Prisma doesn't read .env.local, so pass the database in
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/magicvault npx prisma migrate deploy

# Run the app on your machine
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/magicvault \
EMAIL_SERVER=smtp://localhost:1025 \
npm run dev
```

Open http://localhost:3000 and sign in with your email. The sign-in link lands in Mailcatcher at http://localhost:1080.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Next.js dev server on port 3000 |
| `npm run dev:docker` | Whole stack in Docker: app, Postgres, Mailcatcher |
| `npm run dev:logs` | Tail the Docker logs |
| `npm run rebuild-frontend` | Rebuild just the app container |
| `npm run build` / `npm start` | Production build, then serve it |
| `npm run lint` | ESLint over `src/` |
| `npm test` | Unit tests (no database needed) |
| `npm run test:debug` | Unit tests in watch mode |
| `npm run test:integration` | Integration tests against a local Postgres |
| `npm run test:e2e` | Playwright tests against a running app |
| `npm run db:migrate` | Make and apply a migration after a schema change |
| `npm run db:push` | Push the schema without a migration (scratch databases only) |
| `npm run db:seed` | Load every card from Scryfall's bulk file (big and slow) |
| `npm run studio` | Prisma Studio |
| `npm run embed:cards` | Build card picture embeddings for the scanner |
| `npm run scan:fit` / `npm run embed:calibrate` | Scanner tuning (see `docs/scanner-scoring.md`) |

The `db:*` scripts and `studio` run Prisma's CLI, which reads `DATABASE_URL` from your shell or a `.env` file, never `.env.local`. Put it in front of the command like the quick start does.

## Project layout

```
src/
  app/                 Pages and API routes (App Router)
    api/trpc/          tRPC endpoint
    api/auth/          NextAuth
    api/panel/         tRPC API explorer (local dev only)
  components/          React components, tests next to them
  server/
    api/routers/       tRPC routers: card, collection, deck, scan, achievement, judgeCall
    api/util/          Ownership checks for collections and decks
    auth.ts            NextAuth setup
    scryfall/          Scryfall client and bulk file reader
    recognition/       Scanner matching on the server
    previewLogin/      Test-user sign-in for previews
    judgeCall/         Report button backend
  utils/               Shared helpers (feature flags, themes, scanner, search)
  env.js               Env var validation
prisma/                Schema, migrations, seed
e2e/                   Playwright specs and their seed scripts
scripts/               Scanner index and tuning scripts
scryfall-data-broker/  Python card sync (has its own README)
docs/                  Deeper docs
.github/workflows/     CI and scheduled jobs
```

## Docs

- [CONTRIBUTING.md](./CONTRIBUTING.md): setup, testing, and how PRs work
- [docs/environment.md](docs/environment.md): every env var and feature flag
- [docs/card-recognition.md](docs/card-recognition.md): how the scanner and its picture index work
- [docs/scanner-scoring.md](docs/scanner-scoring.md): how the scanner decides it's sure
- [docs/self-hosting.md](docs/self-hosting.md): run your own Magic Vault with Docker Compose
- [scryfall-data-broker/README.md](scryfall-data-broker/README.md): the card data sync
- [CLAUDE.md](./CLAUDE.md): notes for AI coding assistants

## Deployment

| When | What happens |
|---|---|
| Push a branch | Vercel builds a preview, unless the branch only changes docs. Previews use a Neon branch called `preview`, a copy of production, and have test-user sign-in. |
| Push to a PR | All the browser tests run on GitHub's machines, against a local server. |
| A PR is ready for review | The Preview check workflow takes one short look at its real preview and saves screenshots. |
| Merge to `main` | Vercel deploys production, and the Migrate database workflow runs `prisma migrate deploy`. |
| Every night | The Scryfall card sync updates cards, rulings and prices. |

## Card data and the Fan Content Policy

Card data and images come from [Scryfall](https://scryfall.com).

Magic Vault is unofficial Fan Content permitted under the [Wizards of the Coast Fan Content Policy](https://company.wizards.com/en/legal/fancontentpolicy). It isn't approved or endorsed by Wizards.
