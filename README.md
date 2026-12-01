# SameSave

Sync game saves between your computers, for games that don't support Steam Cloud.

## Project layout

```
samesave/
├── frontend/            React web dashboard (Vite + React Router)
│   └── src/
│       ├── main.jsx         mounts the app
│       ├── App.jsx          which page shows for which URL
│       ├── api/client.js    every call to the server goes through here
│       ├── context/         AuthContext: who is signed in
│       ├── components/      reusable pieces: sidebar layout, game card, detail panel, dialog
│       ├── pages/           one file per screen: Login, Library, Devices
│       ├── utils/format.js  dates, file sizes, tile colors
│       └── styles/          global.css (colors live in variables at the top)
├── server/              Express API, organized as MVC
│   ├── src/
│   │   ├── index.js         starts the server
│   │   ├── app.js           builds the Express app (tests import this)
│   │   ├── config.js        all settings from .env, in one place
│   │   ├── db.js            the Sequelize connection
│   │   ├── models/          M: one file per database table
│   │   ├── controllers/     C: handle a request, send a response
│   │   ├── routes/          which URL goes to which controller
│   │   ├── middleware/      runs before controllers: login check, validation, errors
│   │   ├── services/        logic shared by controllers (version commits, leases, storage)
│   │   ├── validators/      the shape every request body must have (zod)
│   │   └── scripts/         one-off commands, like creating tables
│   └── tests/
├── desktop/             Electron app: tray, sync engine, installers, auto-updates
│                        (see desktop/README.md)
└── shared/              sync logic used by the desktop app
    ├── src/
    │   ├── hashFolder.js    fingerprints a whole save folder
    │   ├── decide.js        the launch check: download, upload, or conflict?
    │   └── waitForQuiet.js  waits for a game to finish writing its save
    └── tests/
```

The "V" in MVC is the React app. This server only sends JSON.

## How a request flows

`routes/gameRoutes.js` → `middleware/auth.js` (who are you, which device?) →
`middleware/validate.js` (is the body valid?) → `controllers/versionController.js` →
`services/versionService.js` (the actual work) → `models/` (the database).

If anything throws an `HttpError`, `middleware/errors.js` turns it into a JSON error response.

## How sync works

Each game has a chain of **versions**, like git commits. Each version is a zip of the
**whole save folder**, never single files, because some games won't load a save
without the rest of its folder.

- **head**: the game's newest version (`games.head_version_id`)
- **base**: the version a device last synced (`device_game_states`)
- **local**: the fingerprint of the save folder on disk right now

Before a game starts, the desktop app compares those three (`shared/src/decide.js`):

| | cloud = base | cloud ≠ base |
|---|---|---|
| **local = base** | in sync, play | download first |
| **local ≠ base** | upload first | **conflict**: ask the user |

When the game closes, the app waits for the files to stop changing, then uploads in three steps:

1. `POST /api/games/:id/uploads`: get a signed upload link
2. `PUT <link>`: send the zip (straight to storage, not through the API)
3. `POST /api/games/:id/versions` with `expectedParentId` = this device's base

In step 3 the server **locks the game's row** and checks the head is still
`expectedParentId`. If another device uploaded first, the answer is **409** and nothing
is overwritten. The test suite runs two uploads at the same instant to prove exactly one wins.
A unique index on `(game_id, number)` is a second safety net.

**Leases** stop the same game running on two devices at once. Take one at launch
(`POST /lease`), renew it every ~30 s (`PUT /lease`), release it after uploading
(`DELETE /lease`). Leases expire on their own if the app crashes.

## Running the server with Docker (recommended)

```bash
cp .env.example .env          # then fill in the secrets: openssl rand -hex 32
docker compose up -d --build  # builds the server image, starts server + Postgres
docker compose logs -f server # watch it start (Ctrl+C stops watching, not the server)
```

- `docker-compose.yml`: Postgres (only reachable by the server) + the server on port 4000
- `server/Dockerfile`: the server image (production install, runs as a non-root user)
- Data lives in two Docker volumes, `db-data` and `save-data`, which survive rebuilds
- `scripts/backup.sh`: database dump + saves into `./backups` (keeps 14; add an off-site copy)
- Update after pulling new code: `git pull && docker compose up -d --build`

## Running it without Docker

You need Node 20+ and Postgres.

```bash
# 1. Create a database user and two databases (once)
psql -U postgres -c "CREATE USER samesave WITH PASSWORD 'samesave' CREATEDB;"
psql -U postgres -c "CREATE DATABASE samesave_dev OWNER samesave;"
psql -U postgres -c "CREATE DATABASE samesave_test OWNER samesave;"

# 2. Server
cd server
cp .env.example .env        # then put real random values in JWT_SECRET and STORAGE_SECRET
npm install
npm run db:sync             # creates the tables
npm run dev                 # http://localhost:4000/api/health

npm run db:seed             # optional: demo account with sample games
                            #   sign in as demo@samesave.dev / samesave-demo

# 3. Web dashboard (in a second terminal, with the server still running)
cd frontend
npm install
npm run dev                 # open http://localhost:5173

# 4. Tests (wipes samesave_test, never your dev data)
cd server && npm test
cd ../shared && npm install && npm test
```

## API

All routes start with `/api`. Sync routes need `Authorization: Bearer <token>` and `X-Device-Id`.

| Method | Path | What it does |
|---|---|---|
| POST | /auth/register, /auth/login | returns a token |
| GET, POST | /devices | list or register this computer |
| PATCH, DELETE | /devices/:id | rename or remove |
| GET, POST | /games | your library / add a game |
| DELETE | /games/:id | remove a game and its history |
| GET | /games/:id/sync-state | head + this device's base *(device)* |
| POST | /games/:id/uploads | signed upload link *(device)* |
| POST | /games/:id/versions | save a version; 409 on conflict, 423 if played elsewhere *(device)* |
| GET | /games/:id/versions | history, newest first |
| GET | /games/:id/versions/:vid/download | signed download link |
| PUT | /games/:id/base | "I restored this version" *(device)* |
| POST, PUT, DELETE | /games/:id/lease | take, renew, release *(device)* |

## Not built yet

- Web dashboard: Settings and an account-wide History page
- Switch from `npm run db:sync` to Sequelize migrations before real users
- S3 storage driver (replace `services/storageService.js`)
- Sequelize migrations (for now `npm run db:sync` creates tables). If you created
  your tables before Dec 1 2026, run this once so removing a device works:
  `ALTER TABLE save_versions ALTER COLUMN device_id DROP NOT NULL;`
