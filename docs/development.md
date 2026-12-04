# Developing SameSave

How the code is organized, how sync works in detail, and how to run everything
locally. To just run your own server, see [self-hosting](self-hosting.md).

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
│                        (see [desktop/README.md](../desktop/README.md))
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

**Tokens.** Signing in returns an *account* token (used by the website). The
desktop app trades it for a *device* token that belongs to one PC. Removing
that PC from any device or the website revokes its token on its next request,
which is how "sign out remotely" works.

**Leases** stop the same game running on two devices at once. Take one at launch
(`POST /lease`), renew it every ~30 s (`PUT /lease`), release it after uploading
(`DELETE /lease`). Leases expire on their own if the app crashes.

## Running it locally (without Docker)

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
cd ../desktop && npm install && npm test   # two simulated PCs syncing end to end
```


The desktop app has its own guide: [desktop/README.md](../desktop/README.md)
(running it, installers, and over-the-air updates).

## API

All routes start with `/api`. Sync routes need `Authorization: Bearer <token>` and `X-Device-Id`.

| Method | Path | What it does |
|---|---|---|
| POST | /auth/register, /auth/login | returns a token |
| GET, POST | /devices | list, or register this computer (returns its device token) |
| POST | /devices/:id/token | new device token for a PC that's already registered (signing in again) |
| PATCH, DELETE | /devices/:id | rename, or remove (signs that PC out: its device token stops working) |
| GET, POST | /games | your library / add a game (adding one you already have, or archived, returns that game so its history carries on) |
| PATCH | /games/:id | `{ archived: true/false }`: stop syncing but keep its history, or resume |
| DELETE | /games/:id | delete a game, its history, and its stored zips |
| GET | /games/:id/sync-state | head + this device's base *(device)* |
| POST | /games/:id/uploads | signed upload link *(device)* |
| POST | /games/:id/versions | save a version; 409 on conflict, 423 if played elsewhere *(device)* |
| GET | /games/:id/versions | history, newest first |
| GET | /games/:id/versions/:vid/download | signed download link |
| PUT | /games/:id/base | "I restored this version" *(device)* |
| POST, PUT, DELETE | /games/:id/lease | take, renew, release *(device)* |

## Housekeeping the server does on its own

- **Old versions are cleaned up** after each new upload: a version is kept if it's one of
  the newest 20, newer than 30 days, the current version, or the version some PC last
  synced. Their zips are deleted with them.
- **Unused uploads are deleted:** a zip uploaded for a save that was refused (another PC
  saved first) or identical to the current version.

## What the desktop app does on its own

- **Finds new games** by watching Steam's library folders and Epic's manifests folder for
  changes, plus a scan at startup, when the window opens, and every 4 hours.
- **Pauses uninstalled games** on that PC (status "Not installed") instead of recreating
  their save folder, and puts the newest save back on reinstall.
- **Local checkpoints** while a game runs: when the save changes and then stays the same for
  30 seconds, it zips a copy into its data folder (keeps 10 per game, skips saves over 200 MB).
  Only the final save is uploaded, when the game closes.
- **Holds background uploads** for a save that changed in the last 5 minutes while the game
  isn't seen running, and shows a hint to check the game's Program setting.

