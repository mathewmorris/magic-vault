# Magic Vault on the homelab

Runs Magic Vault on bananajuice the same way quest-log runs there: built from a
clone in `~/apps/`, Docker Compose, Caddy on the host, and a Pi-hole `.internal`
name. Tailnet only. Nothing is port-forwarded.

| What | Address | Container |
|---|---|---|
| App | http://magicvault.internal | `magic-vault` on 127.0.0.1:3000 |
| Sign-in inbox | http://mailpit.internal | `magic-vault-mailpit` on 127.0.0.1:8025 |
| Database | inside the compose network only | `magic-vault-db` (Postgres 16) |

## First time

On bananajuice:

```bash
git clone https://github.com/mathewmorris/magic-vault ~/apps/magic-vault
cd ~/apps/magic-vault
cp .env.homelab.example .env.homelab
nano .env.homelab   # fill in NEXTAUTH_SECRET and the Postgres password (twice)
docker compose -f compose.homelab.yaml up -d --build
```

The first build is slow on bananajuice's CPU. If it runs out of memory, build on
juicemachine and copy the image over:

```bash
# on juicemachine, in the repo
docker build -f Dockerfile.homelab -t magic-vault:homelab .
docker save magic-vault:homelab | ssh bj docker load
# then on bananajuice
docker compose -f compose.homelab.yaml up -d --no-build
```

The app runs `prisma migrate deploy` every time it starts, so the database
schema is created on the first start.

The database runs `pgvector/pgvector:pg16` (Postgres 16 with pgvector, for AI
scan). It used to be `postgres:16-alpine`. Same major version, so the volume
carries over, but Alpine and Debian sort text differently, so after the switch
rebuild the indexes once:

```bash
docker compose -f compose.homelab.yaml exec db psql -U magic_vault -d magic_vault \
  -c 'REINDEX DATABASE magic_vault' -c 'ALTER DATABASE magic_vault REFRESH COLLATION VERSION'
```

### Caddy (bananajuice)

Add to `/etc/caddy/Caddyfile`, then `sudo systemctl reload caddy`:

```
http://magicvault.internal {
	reverse_proxy 127.0.0.1:3000
}

http://mailpit.internal {
	reverse_proxy 127.0.0.1:8025
}
```

The `http://` prefix keeps Caddy from trying to get certificates for `.internal`.

### Pi-hole (applejuice)

Add two local DNS records pointing at bananajuice's Tailscale IP. `dns.hosts`
is replaced whole, so read the current list first and pass it back with the
two new entries added:

```bash
sudo pihole-FTL --config dns.hosts
sudo pihole-FTL --config dns.hosts '[ ...existing entries..., "<bananajuice IP> magicvault.internal", "<bananajuice IP> mailpit.internal" ]'
```

The IPs live in the private homelab repo, not here, since this repo is public.

### Load the cards

A fresh database has no cards. Load them from Scryfall:

```bash
docker compose -f compose.homelab.yaml exec app npx prisma db seed
```

The seed streams Scryfall's default-cards file (about 500 MB) and inserts in
batches of 1,000, so it fits in bananajuice's 4 GB. Expect 10 to 20 minutes.

## AI scanner with the picture index

The homelab build has the AI scanner on with the debug view (scorecard,
tuning, step trace). `/scan?view=user` hides the debug view. This is where
picture matching gets dialed in for free before it goes on Neon.

### HTTPS, for the camera

Browsers only open the camera on HTTPS (or localhost), so
`http://magicvault.internal` can't scan. Tailscale gives bananajuice a real
certificate on the tailnet:

1. Tailscale admin console > DNS: MagicDNS and HTTPS Certificates on.
2. On bananajuice: `sudo tailscale serve --bg --https=8443 http://127.0.0.1:3000`
3. In `.env.homelab`, set `NEXTAUTH_URL=https://<bananajuice>.<tailnet>.ts.net:8443`
   (the name `tailscale status` shows), then
   `docker compose -f compose.homelab.yaml up -d` to restart the app.

Port 8443 keeps it off anything already served on 443. Still tailnet only:
`serve` is not `funnel`.

### Load the ready-made index (quickest)

GitHub builds the whole index for you: Actions > "Picture index file" > Run
workflow (`.github/workflows/picture-index.yml`). It takes about 20 minutes
on GitHub's machines and touches no real database. When it's done, the run's
page has a `picture-index` download (a .zip of about 90 MB, all ~124,000
pictures).

Get it onto bananajuice, either by downloading it in the browser and
copying it over (`scp picture-index.zip bananajuice:~/apps/magic-vault/`),
or on bananajuice with the GitHub CLI signed in:
`gh run download --repo mathewmorris/magic-vault --name picture-index`
(this unzips it to `picture-index.csv.gz`). Then, after the cards are loaded:

```bash
scripts/homelab/load-picture-index.sh picture-index.zip   # or picture-index.csv.gz
```

It takes a few minutes, mostly rebuilding the search index, and prints how
many pictures went in. Pictures for cards your database doesn't have yet are
skipped; load the cards first, then run it again. A downloaded artifact is
kept for 30 days.

### Build the index on bananajuice

Or let bananajuice build it itself. After the cards are loaded:

```bash
docker compose -f compose.homelab.yaml --profile index run --rm indexer
```

It downloads each card's picture from Scryfall (about 124,000, newest sets
first), embeds it and writes it to `CardEmbedding`. It takes hours on
bananajuice, so leave it running in `tmux` or overnight. It's safe to stop
(Ctrl+C) and run again: it skips the cards it already did. Pass
`--limit 20000` to do a slice at a time. The first run downloads the model
(into the `magic-vault-models` volume) once.

The full index is about 200 MB in Postgres. Check it:

```bash
docker compose -f compose.homelab.yaml exec db psql -U magic_vault -d magic_vault \
  -c "SELECT count(*), pg_size_pretty(pg_total_relation_size('\"CardEmbedding\"')) FROM \"CardEmbedding\""
```

Then open `/scan`. The "No card pictures are indexed yet" note goes away and
matches come from the picture as well as the text.

## Sign in

1. Open http://magicvault.internal and sign in with any email address.
2. Open http://mailpit.internal and click the link in the message.

Mailpit catches every message, so no mail leaves the house. Discord and GitHub
sign-in turn on only if you put their credentials in `.env.homelab` and add
`http://magicvault.internal/api/auth/callback/discord` (or `/github`) to that
OAuth app. Google won't accept a `.internal` address.

## Updating

```bash
cd ~/apps/magic-vault
git pull
docker compose -f compose.homelab.yaml up -d --build
```

## Known gaps

- **Backups:** the Postgres volume `magic-vault-pgdata` is not in the nightly
  snapshot yet. That waits on `pg_dump` in the homelab backup (homelab ROADMAP).
- **Shared Postgres:** this compose file runs its own Postgres because the shared
  instance doesn't exist yet. When it does, point `DATABASE_URL` at it and drop
  the `db` service.
- **Picture index updates:** new cards from a sync need the indexer run
  again (it only does the missing ones). Not scheduled here yet.
- **Card updates:** the Scryfall broker (`scryfall-data-broker/`) isn't scheduled
  here yet.
- **Public v1:** swap Mailpit for a sending service and set `NEXTAUTH_URL` to the
  public address.
