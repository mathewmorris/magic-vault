# Project Instructions for AI Agents

This file provides instructions and context for AI coding agents working on this project.

<!-- BEGIN BEADS INTEGRATION v:1 profile:minimal hash:ca08a54f -->
## Beads Issue Tracker

This project uses **bd (beads)** for issue tracking. Run `bd prime` to see full workflow context and commands.

### Quick Reference

```bash
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --claim  # Claim work
bd close <id>         # Complete work
```

### Rules

- Use `bd` for ALL task tracking — do NOT use TodoWrite, TaskCreate, or markdown TODO lists
- Run `bd prime` for detailed command reference and session close protocol
- Use `bd remember` for persistent knowledge — do NOT use MEMORY.md files

## Session Completion

**When ending a work session**, you MUST complete ALL steps below. Work is NOT complete until `git push` succeeds.

**MANDATORY WORKFLOW:**

1. **File issues for remaining work** - Create issues for anything that needs follow-up
2. **Run quality gates** (if code changed) - Tests, linters, builds
3. **Update issue status** - Close finished work, update in-progress items
4. **PUSH TO REMOTE** - This is MANDATORY:
   ```bash
   git pull --rebase
   bd dolt push
   git push
   git status  # MUST show "up to date with origin"
   ```
5. **Clean up** - Clear stashes, prune remote branches
6. **Verify** - All changes committed AND pushed
7. **Hand off** - Provide context for next session

**CRITICAL RULES:**
- Work is NOT complete until `git push` succeeds
- NEVER stop before pushing - that leaves work stranded locally
- NEVER say "ready to push when you are" - YOU must push
- If push fails, resolve and retry until it succeeds
<!-- END BEADS INTEGRATION -->


## Stack

- Next.js 15 (App Router, `src/app`), React 18, TypeScript
- tRPC 10 with Zod
- Prisma 5 + Postgres 16 with pgvector
- NextAuth 4 (Discord, GitHub, Google, Email magic link)
- Tailwind CSS 3 with the Late Shift theme package (`vendor/`)
- Jest (unit and integration), Playwright (e2e)

Setup, env vars and testing are in `CONTRIBUTING.md` and `docs/environment.md`.

## Build & Test

```bash
docker compose up -d db mailcatcher   # Postgres (pgvector) + Mailcatcher
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/magicvault npx prisma migrate deploy
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/magicvault EMAIL_SERVER=smtp://localhost:1025 npm run dev
npm run lint
npm test                  # Unit tests
npm run test:integration  # DB-backed tests (needs a local *test* database)
npx tsc --noEmit          # Typecheck
```

Prisma's CLI reads `.env` or the shell, never `.env.local`, so pass `DATABASE_URL` inline.
Mailcatcher UI at `localhost:1080` for magic link emails.

## Architecture Overview

```
src/
├── app/                 # Pages + API routes (App Router)
├── server/
│   ├── api/
│   │   ├── routers/     # tRPC routers (card, collection, deck, scan, achievement, judgeCall)
│   │   └── util/        # Ownership checks (verifyCollectionOwnership, verifyDeckOwnership)
│   ├── auth.ts          # NextAuth config
│   ├── db.ts            # Prisma client singleton
│   ├── recognition/     # Scanner matching
│   ├── previewLogin/    # Test-user sign-in for previews
│   └── judgeCall/       # Report button backend
├── components/          # React components
├── utils/               # Shared helpers (feature flags, themes, scanner)
└── env.js               # Env var validation
prisma/
├── schema.prisma        # Database schema
└── migrations/          # Migration history
scryfall-data-broker/    # Python card sync
```

## Conventions & Patterns

### tRPC Routers
- Located in `src/server/api/routers/`
- Use `protectedProcedure` for authenticated endpoints
- Use `publicProcedure` for unauthenticated (e.g., card search)
- Validate with Zod schemas inline
- Authorization via `verifyCollectionOwnership` and `verifyDeckOwnership`

### Testing
- Colocate tests: `Component.test.ts` next to `Component.ts`
- Follow Arrange-Act-Assert pattern
- Mock Prisma using `jest-mock-extended` in unit tests
- Put DB-backed tRPC tests in `*.integration.test.ts` (run with `npm run test:integration`, see CONTRIBUTING "Testing")

### Database
- Soft delete pattern: `deletedAt` field (null = active)
- Collections tied to users via `userId`, cascade delete
- Keep migrations additive. Drops and renames need an issue first.

### Feature flags
- In `src/utils/featureFlags.ts`, listed in `docs/environment.md`
- New features: on in previews, off in production until Mat turns them on

### Deployment
- Vercel hosting, Neon Postgres
- Push to branch = preview deploy (Neon branch `preview`, test-user sign-in), unless the branch only changes docs
- Previews are closed by Vercel's own login (a Vercel setting, not code), then the test-user picker. CI gets in through `e2e/vercelPass.ts`
- Previews run on a free plan with little CPU. Browser tests run on GitHub's machines (`look-check.yml` and friends); never point a big Playwright run at a preview
- Bundle changes into few pushes. Finish the work, run lint, types and unit tests, then push once. Each push builds a preview and restarts every check
- Open PRs as drafts. Mark ready for review once CI is green: that runs `preview-check.yml`, one short check of the real preview
- PR screenshots come from the ready preview: the Preview check's `preview-shots` artifact, or `gh workflow run preview-check.yml -f pr=<n> -f specs="e2e/<your>.spec.ts"` for the PR's own screens
- Merge to main = production; the Migrate database workflow runs `prisma migrate deploy`
