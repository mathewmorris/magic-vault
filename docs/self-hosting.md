# Self-hosting Magic Vault

Run your own Magic Vault on a home server with Docker Compose. The steps below
use placeholders: swap in your own server, names and addresses. Keep your real
ones (IPs, machine names, network setup) out of any public repo.

The setup is meant for a private network (a LAN or a VPN like Tailscale).
Don't port-forward any of it to the internet.

| What | Example address | Container |
|---|---|---|
| App | https://magicvault.internal | `magic-vault` on 127.0.0.1:3000 |
| Sign-in inbox | http://mailpit.internal | `magic-vault-mailpit` on 127.0.0.1:8025 |
| Database | inside the compose network only | `magic-vault-db` (Postgres 16 + pgvector) |

`.internal` is a top-level name reserved for private networks, so it never
clashes with a real site. Pick any names you like and use them throughout.

## What you need

- A Linux box with Docker and Docker Compose (`docker compose version`)
- About 10 GB free disk (`df -h ~`) and 4 GB of RAM or more
- A reverse proxy on the host. The examples use [Caddy](https://caddyserver.com)
- A way to point the names at your server: a local DNS server (Pi-hole,
  AdGuard Home, your router) or each device's hosts file

## First time

On your server:

```bash
mkdir -p ~/apps && cd ~/apps
git clone https://github.com/mathewmorris/magic-vault
cd magic-vault
cp .env.homelab.example .env.homelab
```

Generate the secrets on the server, so they never get pasted anywhere (hex
keeps the password safe inside `DATABASE_URL`):

```bash
PW=$(openssl rand -hex 24)
sed -i "s|^NEXTAUTH_SECRET=.*|NEXTAUTH_SECRET=$(openssl rand -base64 32)|; s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$PW|; s|PASSWORD_HERE|$PW|" .env.homelab
chmod 600 .env.homelab
```

If you picked a name other than `magicvault.internal`, set `NEXTAUTH_URL` in
`.env.homelab` to match.

Set up the reverse proxy and DNS (below), then start it:

```bash
docker compose -f compose.homelab.yaml up -d --build
```

The app runs `prisma migrate deploy` each time it starts, so the database
schema is created on the first start.

The first build is slow on a small CPU. If it runs out of memory, build on a
bigger machine and copy the image over:

```bash
# on the bigger machine, in the repo
docker build -f Dockerfile.homelab -t magic-vault:homelab .
docker save magic-vault:homelab | ssh your-server docker load
# then on your server
docker compose -f compose.homelab.yaml up -d --no-build
```

### Reverse proxy (Caddy)

Add to `/etc/caddy/Caddyfile`, then `sudo systemctl reload caddy`:

```
magicvault.internal {
	tls internal
	reverse_proxy 127.0.0.1:3000
}

http://mailpit.internal {
	reverse_proxy 127.0.0.1:8025
}
```

`tls internal` has Caddy sign the certificate with its own local CA, because
browsers only open the camera (for the scanner) on HTTPS. Nothing goes to a
public certificate log. Mailpit stays plain `http://`.

### Trust Caddy's certificate

Once on each device that opens the app. On the server:

```bash
sudo cp /var/lib/caddy/.local/share/caddy/pki/authorities/local/root.crt ~/caddy-root.crt
sudo chown "$USER" ~/caddy-root.crt
```

Copy `caddy-root.crt` to the device and add it to its trusted root
certificates. On Windows: double-click it, Install Certificate, Local Machine,
Trusted Root Certification Authorities, then restart the browser. On iPhone:
open the file, install the profile in Settings, then turn it on under General >
About > Certificate Trust Settings.

Every device that trusts this certificate trusts anything your server signs,
so keep the server locked down.

### Local DNS

Point both names at your server's private IP (`<SERVER_IP>`). With a hosts
file:

```
<SERVER_IP> magicvault.internal
<SERVER_IP> mailpit.internal
```

With Pi-hole, add the same two under Local DNS > DNS Records.

## Load the cards

A fresh database has no cards. Load them from Scryfall:

```bash
docker compose -f compose.homelab.yaml exec app npx prisma db seed
```

The seed streams Scryfall's default-cards file (about 500 MB) in batches of
1,000, so it fits in 4 GB of RAM. Expect 10 to 20 minutes.

## AI scanner and the picture index

This build has the AI scanner on, with its debug view (scorecard, tuning, step
trace). `/scan?view=user` hides the debug view. The camera needs HTTPS, which
the Caddy setup above gives you.

### Load a ready-made index (quickest)

In your own fork, run Actions > "Picture index file" > Run workflow
(`.github/workflows/picture-index.yml`). It takes about 20 minutes on GitHub's
machines and touches no real database. The run's page then has a
`picture-index` download (a .zip of about 90 MB). Downloads are kept for 30
days.

Copy it to the server (`scp picture-index.zip your-server:~/apps/magic-vault/`),
or download it there with the GitHub CLI:
`gh run download --repo <you>/magic-vault --name picture-index`. Then, after the
cards are loaded:

```bash
scripts/homelab/load-picture-index.sh picture-index.zip   # or picture-index.csv.gz
```

It prints how many pictures went in. Pictures for cards you haven't loaded yet
are skipped; load the cards first, then run it again.

### Or build the index on the server

```bash
docker compose -f compose.homelab.yaml --profile index run --rm indexer
```

It downloads and embeds each card's picture from Scryfall (about 124,000). It
takes hours on a small server, so run it in `tmux` or overnight. It's safe to
stop and run again: it skips cards it already did. `--limit 20000` does a slice
at a time. The full index is about 200 MB in Postgres.

## Sign in

1. Open https://magicvault.internal and sign in with any email address.
2. Open http://mailpit.internal and click the link in the message.

Mailpit catches every message, so no mail leaves your network. Discord and
GitHub sign-in turn on only if you put their credentials in `.env.homelab` and
add `https://magicvault.internal/api/auth/callback/discord` (or `/github`) to
that OAuth app. Google won't accept a `.internal` address.

## Updating

```bash
cd ~/apps/magic-vault
git pull
docker compose -f compose.homelab.yaml up -d --build
```

## Known gaps

- **Backups:** the Postgres volume `magic-vault-pgdata` isn't backed up by
  anything here. Add a `pg_dump` to your own backup.
- **Card and picture updates:** new cards need the Scryfall seed or broker
  (`scryfall-data-broker/`) and the indexer run again. Neither is scheduled.
- **Going public:** swap Mailpit for a real sending service and set
  `NEXTAUTH_URL` to the public address.

## Keeping your setup private

If you fork this repo, keep your own notes (IPs, machine names, VPN names,
DNS setup) in a private place, and only commit placeholders like the ones
above.
