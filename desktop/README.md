# SameSave desktop app (Electron)

Lives in the tray, watches your games, and keeps their save folders in sync.

## Folder layout

```
desktop/
├── electron-builder.yml     how installers are built and where updates come from
├── vite.config.mjs          builds the window's React UI into dist/renderer
├── build/icon.png           app icon (logo C); installers are generated from it
├── src/
│   ├── main/                the background process (Node.js, always running)
│   │   ├── index.js         starts everything: settings, engine, tray, updater
│   │   ├── windows.js       the window (destroyed when closed, to save memory)
│   │   ├── tray.js          tray icon + menu
│   │   ├── ipc.js           what the window is allowed to ask for
│   │   ├── updater.js       over-the-air updates (never restarts mid-game)
│   │   ├── assets/          icons used at runtime
│   │   └── services/        plain Node, no Electron: tested on their own
│   │       ├── syncEngine.js      the brain: when to download, upload, or ask
│   │       ├── apiClient.js       talks to the server
│   │       ├── settingsStore.js   remembers folders and sign-in (token encrypted)
│   │       ├── processWatcher.js  notices games starting and stopping
│   │       ├── zipService.js      whole-folder zip / unzip
│   │       ├── folderSwap.js      replaces a save folder safely, with rollback
│   │       └── localBackups.js    zips the current save before any replace
│   ├── preload/index.js     the only bridge between window and background
│   └── renderer/            the window's UI (React)
│       ├── pages/           SignInPage, GamesPage
│       └── components/      GameRow, ConflictDialog, UpdateBanner, ...
└── tests/engine.test.js     two simulated PCs syncing through the real server
```

**Why two processes?** Electron apps have a *main* process (Node.js: files, network,
tray) and a *renderer* (the web page in the window). The page is locked down
(`contextIsolation`, `sandbox`, a strict Content Security Policy) and can only call
the functions in `preload/index.js`. Even if the page were somehow compromised,
it couldn't read your files.

## Running it

```bash
# server must be running (see the main README)
cd desktop
npm install
npm run dev          # builds the UI and opens the app
npm test             # two-PC sync tests (needs Postgres, like the server tests)
```

To set up a game: choose its **save folder** and its **program** (the .exe).
The folder is what gets synced; the program name is how SameSave notices
you started and closed the game. Automatic detection is the next milestone.

## How syncing behaves

- **In the background (every minute, after sleep, at startup):** for each game that
  isn't running, compare this PC's save, the version this PC last synced, and the
  newest cloud version. Download, upload, or flag a conflict. This is what makes
  your save current *before* you press Play.
- **Game starts:** SameSave claims the "playing on this PC" lease. If the cloud
  already had a newer save, you get a notification (too late to swap a running game).
- **Game closes:** waits until the save stops changing, uploads it, releases the lease.
- **Conflict:** a dialog asks which save to keep. The other one stays in cloud
  history, and every replaced save is also zipped to a local backups folder first.
- **Quitting mid-upload:** SameSave finishes the sync first (up to 60 seconds).

## Installers

```bash
npm run dist:win     # on Windows: release/SameSave-Setup-x.y.z.exe
npm run dist:linux   # release/SameSave-x.y.z.AppImage (Steam Deck)
```

The Windows installer is one click, installs for the current user only (no admin
prompt), and adds a Start menu entry. Expect roughly 80–100 MB: most of that is
Electron's built-in Chromium. Our own code is about 1.6 MB, and only the English
language pack is included.

## Over-the-air updates

Wired in from day one with `electron-updater`.

**One-time setup**
1. Create a **public** GitHub repo just for releases, e.g. `samesave-releases`.
   (Your code can stay in a private repo.)
2. In `electron-builder.yml`, set `publish.owner` to your GitHub username.
3. Create a GitHub token that can publish releases, and set it as `GH_TOKEN`
   in your terminal.

**Shipping an update**
1. Bump `version` in `package.json` (e.g. 0.1.0 → 0.1.1).
2. `npm run release` builds the installer and uploads it, plus `latest.yml`
   and a `.blockmap`, to a GitHub release.
3. Done. Every installed copy checks at startup and every 4 hours, downloads
   only the changed parts in the background, and installs on the next quit,
   or right away if the user clicks "Restart now" (deferred while a game is open
   or a sync is running).

**Code signing**
- **Windows:** updates work unsigned, but new users see a SmartScreen warning on
  install. Add a certificate in `electron-builder.yml` (see the comment under `win`).
- **Mac:** auto-update only works for signed apps (Apple Developer Program).

## Not built yet

- Automatic game detection (launcher libraries + save-path database)
- "Learn a new game" mode
- Steam launch-option wrapper for syncing right before launch
