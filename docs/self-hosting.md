# Self-hosting SameSave

You run one server. The desktop app on each of your PCs connects to it.
Running it on a Raspberry Pi? [Raspberry Pi guide](raspberry-pi.md) has the Pi-specific steps.

## What you need

- A computer that stays on: a Raspberry Pi 4, a home server, or a small VPS
- [Docker](https://docs.docker.com/get-docker/) with Docker Compose
- A way for your PCs to reach it. [Tailscale](https://tailscale.com) is the easiest
  private option: install it on the server and on every PC, and they can see each
  other from anywhere with no port forwarding and no static IP.

## 1. Get the code and set your secrets

```bash
git clone https://github.com/chipmullins/samesave.git
cd samesave
cp .env.example .env
```

Open `.env` and fill it in:

| Setting | What to put |
|---|---|
| `POSTGRES_PASSWORD` | a random value: `openssl rand -hex 32` |
| `JWT_SECRET` | another random value |
| `STORAGE_SECRET` | another random value |
| `PUBLIC_URL` | the address your PCs use to reach this server, e.g. `http://samesave-pi:4000` with Tailscale |
| `SERVER_PORT` | optional, defaults to `4000` |

Never commit `.env`; it's in `.gitignore`.

## 2. Start it

```bash
docker compose up -d --build
docker compose logs -f server            # watch it start (Ctrl+C stops watching, not the server)
curl http://localhost:4000/api/health    # {"ok":true}
```

What's running:

- **db**: Postgres 16. It isn't exposed outside Docker; only the server can reach it.
- **server**: the API on port 4000, running as a non-root user.
- Data lives in two Docker volumes that survive rebuilds: `db-data` (the database)
  and `save-data` (one zip per save version).

## 3. Connect the desktop app

Build the installer (`cd desktop && npm install && npm run dist:win`, or `dist:linux`
for Linux / Steam Deck; see [desktop/README.md](../desktop/README.md#installers)) and
run it on each PC. On the sign-in screen choose **Change server address**, enter your `PUBLIC_URL`,
then create an account. Open **Detected games** to add your games.

## Backups

```bash
./scripts/backup.sh
```

This dumps the database and the saved versions into `./backups` and keeps the newest 14.
Run it nightly with cron:

```bash
crontab -e
# add:
0 3 * * * cd /home/YOU/samesave && ./scripts/backup.sh
```

Copy the backups somewhere else too (another machine or cloud storage). A backup on
the same disk as the server won't help if that disk dies.

## Updating

```bash
git pull
docker compose up -d --build
```

The tables update themselves on start. One exception: if you created your database
before December 1, 2026, run this once so removing a device works:

```bash
docker compose exec db psql -U samesave -d samesave \
  -c "ALTER TABLE save_versions ALTER COLUMN device_id DROP NOT NULL;"
```

## Where your saves are

Inside the `save-data` volume. On Linux that's
`/var/lib/docker/volumes/samesave_save-data/_data`. Zips are organized by account, then game,
one zip per version. You normally never need to touch it; restore old versions from the app.
