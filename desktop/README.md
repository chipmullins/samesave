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
│   │       ├── detection/         finds games and their save folders (see below)
│   │       ├── zipService.js      whole-folder zip / unzip
│   │       ├── folderSwap.js      replaces a save folder safely, with rollback
│   │       └── localBackups.js    zips the current save before any replace
│   ├── preload/index.js     the only bridge between window and background
│   └── renderer/            the window's UI (React)
│       ├── pages/           SignInPage, LibraryPage, DetectedGames, ...
│       └── components/      GameCard, GameDetail, ConflictDialog, ...
└── tests/engine.test.js     two simulated PCs syncing through the real server
```

**Why two processes?** Electron apps have a *main* process (Node.js: files, network,
tray) and a *renderer* (the web page in the window). The page is locked down
(`contextIsolation`, `sandbox`, a strict Content Security Policy) and can only call
the functions in `preload/index.js`. Even if the page were somehow compromised,
it couldn't read your files.

## Running it

```bash
# server must be running (see docs/self-hosting.md or docs/development.md)
cd desktop
npm install
npm run dev          # builds the UI and opens the app
npm test             # two-PC sync tests (needs Postgres, like the server tests)
```

Most games set themselves up: open **Detected games** and click **Add** (or
**Add all**). For anything else, choose its **save folder** and its **program**
by hand on **Your games**, or use **learn mode**. The folder is what gets synced;
the program name is how SameSave notices you started and closed the game.

## Automatic game detection (`src/main/services/detection/`)

1. **Find installed games** from the launchers' own files:
   `steam.js` (library folders + app manifests, via `vdf.js`), `epic.js`
   (.item manifests), `gog.js` (Windows registry).
2. **Look up where each saves** in the Ludusavi Manifest (`manifestIndex.js`):
   ~25,000 games, matched by Steam/GOG id, then name, then install folder.
   `manifestStore.js` downloads it to the user's PC weekly and indexes it in a
   worker thread so the app never freezes.
3. **Find the real folder** (`resolvePaths.js`): fills placeholders like
   `<winDocuments>` for this OS (also OneDrive Documents, and inside Proton
   prefixes on Linux / Steam Deck), and expands wildcards.
4. **Pick one safe folder** (`chooseFolder.js`):
   - several locations -> the folder they share (Crysis: SaveGames + Profiles -> CrysisRemastered)
   - generic names like "SaveGames" or "Profiles" widen to the game's folder
   - never AppData, Documents, Steam itself, or a whole install folder
   - over 1 GB -> flagged, not synced
5. **Guess the program** (`guessExe.js`): launcher info, then the database,
   then the biggest .exe that isn't an uninstaller or redistributable.
6. **Learn mode** (`learnMode.js`) for unknown games: snapshot the usual save
   locations, you play once, it ranks the folders that changed (ignoring
   caches, logs and Windows itself), and you confirm.

SameSave scans at startup and daily, and notifies you once about new games.
A game added on one PC links up on your other PCs (same key, e.g. `steam:367520`),
so there are no duplicates.

**Licensing:** the save-location data is CC BY-NC-SA 3.0. Each copy downloads it
directly and the app shows the credit. Fine for a free app; if SameSave ever
charges, get permission or build your own database first.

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
2. In `electron-builder.yml`, check `publish.owner` is your GitHub username (it is set to `chipmullins`; change it if you fork).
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

- Xbox / Game Pass games (locked-down save folders; they mostly sync via Xbox already)
- Games that save to the Windows registry
- Steam launch-option wrapper for syncing right before launch
