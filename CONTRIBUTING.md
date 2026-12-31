# Contributing to Magic Vault

Thanks for checking out Magic Vault. It's a free web app for tracking your Magic: The Gathering collection, and you're welcome to follow along, pitch ideas, or jump in on the code.

This guide gets you from a fresh clone to a merged PR. The [README](./README.md) has the overview, scripts and project layout.

- [Where things are tracked](#where-things-are-tracked)
- [Ways to help](#ways-to-help)
- [What you need](#what-you-need)
- [Local setup](#local-setup)
- [Testing](#testing)
- [Working on the app](#working-on-the-app)
- [Branches and pull requests](#branches-and-pull-requests)

## Where things are tracked

- **[Project board](https://github.com/users/mathewmorris/projects/2)**: the big picture. Every card sits in **Backlog** (on the list, not planned yet), **To Do** (up next), **In Progress** (someone's on it) or **Done**.
- **[Issues](https://github.com/mathewmorris/magic-vault/issues)**: bugs, ideas and feedback. The issue templates put new issues on the board.
- **[Discussions](https://github.com/mathewmorris/magic-vault/discussions)**: questions, loose ideas and anything that isn't a clear to-do yet.

## Ways to help

You don't need to write code to help out.

- **Report a bug.** [Open a bug report](https://github.com/mathewmorris/magic-vault/issues/new?template=bug_report.yml) with what happened and how to make it happen again. Signed in on the app? The Judge Call button sends one with a screenshot.
- **Pitch an idea.** [Open an idea](https://github.com/mathewmorris/magic-vault/issues/new?template=feature_request.yml), or start a discussion if it's still rough.
- **Leave feedback.** [Tell us](https://github.com/mathewmorris/magic-vault/issues/new?template=feedback.yml) what's working, what's annoying and what's confusing.
- **Pick up an issue.** Look for [`good first issue`](https://github.com/mathewmorris/magic-vault/issues?q=is%3Aopen+label%3A%22good+first+issue%22) or [`help wanted`](https://github.com/mathewmorris/magic-vault/issues?q=is%3Aopen+label%3A%22help+wanted%22). Leave a comment saying you're taking it so nobody doubles up.

## What you need

- **Node 24.** The version is pinned in `.node-version`, and CI uses it. A version manager like [fnm](https://github.com/Schniz/fnm), [nvm](https://github.com/nvm-sh/nvm) or [nodenv](https://github.com/nodenv/nodenv) picks it up for you.
- **Docker**, for Postgres and Mailcatcher. You can skip it if you run Postgres yourself (see [Without Docker](#without-docker)).
- **Git.**
- **Python 3.12**, only if you work on `scryfall-data-broker/`.

You don't need access to the Vercel project or any real keys. Everything below runs on placeholder values.

Handy to know going in: [tRPC](https://trpc.io/docs) (procedures in place of REST endpoints), [Prisma](https://www.prisma.io/docs) (schema in `prisma/schema.prisma`, changes go through migrations) and the [Next.js App Router](https://nextjs.org/docs/app).

## Local setup

### 1. Install and copy the env file

```bash
git clone https://github.com/mathewmorris/magic-vault
cd magic-vault
npm install
cp .env.example .env.local
```

`npm install` also runs `prisma generate`. `.env.local` is git-ignored. Every variable is explained in [docs/environment.md](docs/environment.md).

### 2. Start the database

```bash
docker compose up -d db mailcatcher
```

That starts Postgres 16 with pgvector on `localhost:5432` (user and password `postgres`, from `db/password.txt`) and Mailcatcher, which catches sign-in emails, at http://localhost:1080.

Then apply the migrations:

```bash
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/magicvault npx prisma migrate deploy
```

Two things trip people up here:

- **Prisma's CLI doesn't read `.env.local`.** Next.js does, Prisma doesn't. Any `npx prisma ...`, `npm run db:*` or `npm run studio` command needs `DATABASE_URL` in front of it (or in a `.env` file).
- **`.env.local` uses Docker hostnames** (`magicvault-db`, `mailcatcher`). Those only work inside Docker. From your own machine it's `localhost`.

### 3. Run the app

Run it on your machine (fastest, and what we test with):

```bash
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/magicvault \
EMAIL_SERVER=smtp://localhost:1025 \
npm run dev
```

Or run the whole thing in Docker with `npm run dev:docker`. There the Docker hostnames in `.env.local` are right as they are. You still run the migrations from your machine first (step 2), since the app container doesn't run them. `npm run dev:logs` tails the logs and `npm run rebuild-frontend` rebuilds the app after a dependency change.

Either way, it's at http://localhost:3000. The tRPC API explorer is at http://localhost:3000/api/panel in dev.

### 4. Sign in

- **Email link:** type any email on the sign-in page, then open the link from Mailcatcher at http://localhost:1080.
- **Test users, like on previews:** add `VERCEL_ENV=preview PREVIEW_LOGIN=on` in front of `npm run dev` (or put both in `.env.local`). **Select user** at the top then takes the place of Sign in and Sign out. It opens `/preview-login`, where you pick one of four test users with ready-made collections and decks. This is the same switch the CI browser tests use.

Google, Discord and GitHub sign-in won't work locally. The placeholder IDs aren't real OAuth apps.

### 5. Get some cards

An empty database works fine. When a search finds no local match, the app asks Scryfall and saves what it finds, so your database fills up as you search. Set `SCRYFALL_FALLBACK=off` if you want searches to stay local.

Want more up front?

```bash
# The few dozen cards the test users' collections use (quick)
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/magicvault node e2e/collections/seed-cards.mjs

# Every card from Scryfall's bulk file (a big download, takes a while)
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/magicvault npm run db:seed
```

Seed cards before the first time you sign in as a test user. Their collections are built from whatever cards are in the database at that moment.

### Without Docker

Use any Postgres 16 with **pgvector 0.7 or newer**. The migrations use pgvector's `halfvec` type, which older versions don't have. Make a database, point `DATABASE_URL` at it everywhere above, and blank out `EMAIL_SERVER` in `.env.local`. With no mail server the email sign-in is off, so sign in with the test users from step 4.

### Optional pieces

- **The card scanner** is off unless `NEXT_PUBLIC_FEATURE_AI_SCAN=on`, and it needs a picture index in the database to match against. [docs/card-recognition.md](docs/card-recognition.md) walks through it.
- **Donation, affiliate and Judge Call GitHub settings** are all off when unset. See [docs/environment.md](docs/environment.md).

## Testing

| Kind | Files | Command | Needs |
|---|---|---|---|
| Unit | `*.test.ts(x)` | `npm test` | Nothing |
| Integration | `*.integration.test.ts` | `npm run test:integration` | A local test database |
| End to end | `e2e/*.spec.ts` | `npm run test:e2e` | A running app |
| Scryfall broker | `scryfall-data-broker/tests/` | `python3 -I -m unittest` (from that folder) | Python 3.12 |

### Unit or integration?

- **Unit tests** mock Prisma with `jest-mock-extended` (see `singleton.ts`), so they need no database.
- **Integration tests** call the real tRPC procedures with the real Prisma client against Postgres. Setup runs `prisma migrate deploy` once and empties every table before each test.

If what you care about is decided by the database, write an integration test. That covers anything in a Prisma `where`, `select` or relation (scoping to the current user, leaving out soft-deleted rows, date cutoffs), plus constraints and cascades. A mocked Prisma returns whatever the test tells it to, so a unit test there only proves you passed the arguments you expected. Write a unit test for logic in our own code (input checks, branching, error mapping, pure helpers like `src/utils/scan`), or to check that a failure path never reaches the database.

Rule of thumb for tRPC routers: one integration test per behavior a user would notice, and unit tests for the edge cases that are a pain to set up with real data.

### Running integration tests

The suite wipes its tables, so it refuses to run unless `DATABASE_URL` points at `localhost` and the database name contains `test`. With the Docker database running:

```bash
docker exec magicvault-db createdb magicvault_test
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/magicvault_test npm run test:integration
```

### Checking the real EDHREC

Tests use made-up EDHREC answers, so they can't tell you when EDHREC changes. One test asks the real site. It's skipped unless you switch it on:

```bash
npm run test:edhrec
```

That sets `EDHREC_LIVE=1` and makes two requests. You can also start it on GitHub: **Actions**, **EDHREC check**, **Run workflow**. It never runs on a PR. Use it when picks look wrong or go missing, or when you change that feature. If it says EDHREC refused us, that machine is being turned away and our code may be fine, so try once from another network and leave it there.

### Running end-to-end tests

Install Chromium once with `npx playwright install chromium`. The specs drive an app on http://localhost:3000 (or `E2E_BASE_URL`), and most of them sign in as test users, so start the app with test users on (step 4), seed the cards the spec needs, and run one spec at a time:

```bash
E2E_PREVIEW_LOGIN=on npx playwright test e2e/collections.spec.ts
```

Each workflow in `.github/workflows/` (Look check, Collections, Decks and cards, Judge Call, Link previews, Rulings) is the exact recipe for its specs: which seed script, which env vars, which spec. Look check has every feature flag on, like previews do, so a new spec usually goes in its list.

Browser tests run on GitHub's machines, not against Vercel previews. Every page opened on a preview uses Vercel CPU and Neon transfer, and the free plan only has a little of both. No test or preview asks the real EDHREC: with `VERCEL_ENV=preview` the app makes up its picks (`src/server/edhrec/standIn.ts`). In Look check, Commander Spellbook is a stand-in too (`e2e/look-check/stand-ins.mjs`). So nothing in CI tells you if those sites change their answers.

## Working on the app

### Code conventions

- Keep tests next to the code: `Thing.test.ts` beside `Thing.ts`. Arrange, act, assert.
- tRPC routers live in `src/server/api/routers/` and get added to `src/server/api/root.ts`. Use `protectedProcedure` for anything signed-in, `publicProcedure` for public reads like card search, Zod for input, and the ownership checks in `src/server/api/util/` before touching a collection or deck.
- Collections and decks soft-delete: `deletedAt` set means it's in the bin.
- New env vars go in `src/env.js` (validation), `.env.example` and [docs/environment.md](docs/environment.md).

### Feature flags

New features that change what users see go behind a flag in `src/utils/featureFlags.ts`. The usual setup: on in previews, off in production until Mat turns it on. Copy how `scanReview` follows `NEXT_PUBLIC_FEATURE_AI_SCAN_DEBUG` when it's unset. `NEXT_PUBLIC_` flags are read at build time, so flipping one needs a rebuild or redeploy.

### Database changes

```bash
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/magicvault npm run db:migrate -- --name what_changed
```

Commit the new folder in `prisma/migrations/`. Migrations run against production automatically when a PR merges, so keep them additive: new tables, new columns, new indexes. If you need to drop or rename something that holds data, open an issue first so we can plan it.

### Looks

The app has three looks (Open Late, Phosphor, Lamplight), each in dark and light, from the Late Shift theme package in `vendor/`. Its Tailwind preset points `gray`, `pink` and `purple` at the active look, so build with those classes and new screens follow every look for free. Hard-coded hex colors won't. Before you open a PR, flip through all three looks and both modes with the switcher in the nav.

### Card data and the Fan Content Policy

Card data and images come from [Scryfall](https://scryfall.com). Keep crediting them wherever card data shows up, and send a real `User-Agent` on any new Scryfall request (see `prisma/seed.ts`).

Magic Vault is unofficial Fan Content permitted under the [Wizards of the Coast Fan Content Policy](https://company.wizards.com/en/legal/fancontentpolicy). It isn't approved or endorsed by Wizards. Please don't add official Wizards of the Coast frame art, logos or other trademarks to the app.

## Branches and pull requests

1. **Branch off `main`** and keep the PR about one thing. Small PRs get reviewed faster.
2. **Run the checks** before you push: `npm run lint`, `npx tsc --noEmit` and `npm test`. Touched the database or a tRPC router? Run `npm run test:integration` too.
3. **Open the PR as a draft and fill in the template**: before and after, the issue it closes, how you tested it.
4. **Push once, not five times.** Every push builds a preview and starts every check again, so save up small fixes (lint, types, a review comment or two) and push them together.
5. **Mark it ready for review when CI is green.** That starts the Preview check: one short look at the real Vercel preview (strangers are turned away, and a quick walk), with screenshots saved as an artifact. Drafts don't get it, and each push after that runs it again.
6. **Try it on the preview.** Vercel posts a preview link on the PR. It asks for a preview code first. Then pick a test user and click through what you changed. A PR that only changes docs (Markdown files and `docs/`) gets no preview, and its Preview check shows as skipped.
7. **Add screenshots for anything visual**, taken from the preview. Phone width too if the layout changed. Maintainers can have a spec take them there: `gh workflow run preview-check.yml -f pr=123 -f specs="e2e/copies.spec.ts"`, then get them from the run's artifact. Name only the specs for your change.
8. **Get CI green.** On every PR it runs lint, unit tests and a build, integration tests, a browser run of the scanner, the Look check and iPhone check, the Collections, Decks and cards, Judge Call, Link previews and Preview login guard browser tests, and Rulings when app code changes. The Scryfall broker tests and the homelab picture index check only run when their files change.
9. **Mat reviews and merges.** PRs are squash-merged into `main`.

### Questions

Stuck, or not sure which way to go? Ask on the issue you're working on, or open a new one. A question in an issue is easy to find later and answer properly. For loose ideas, use [Discussions](https://github.com/mathewmorris/magic-vault/discussions).

### Using an AI coding assistant?

Point it at [CLAUDE.md](./CLAUDE.md) first. It has the project's conventions in a form assistants pick up on their own.

## Be decent

Be kind and assume good intent. We're all here because we like Magic.
