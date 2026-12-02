<p align="center">
  <img src="docs/logo.svg" width="96" alt="SameSave logo">
</p>

<h1 align="center">SameSave</h1>

<p align="center">Keeps game saves in sync between my PCs, for games without Steam Cloud.</p>

<p align="center">
  <a href="#how-it-works"><b>How it works</b></a> ·
  <a href="#run-it-yourself"><b>Run it yourself</b></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20Steam%20Deck-1f6feb" alt="Platform: Windows, Linux, Steam Deck">
  <img src="https://img.shields.io/badge/self--host-Docker-0db7ed" alt="Self-host with Docker">
</p>

## Why I built this

I'm a pretty big gamer, and I'm constantly switching which device I play on. Sometimes I'm at my desktop, and other times I want to lie in bed and play on my TV. I kept running into the same problem: games like Crysis Remastered don't support Steam Cloud. To pick up where I left off, I had to find the save folder, upload it to Google Drive, download it on the bedroom PC, and move it into the right folder, every single time. What I needed was a lightweight app that syncs those saves for me automatically.

So I built SameSave. I host it on a Raspberry Pi at home, and the storage layer is designed so it can move to AWS with an S3 bucket if I ever need it to. Now I just sit down, relax, and play without thinking about it.

If you've got the same problem, you're welcome to host your own copy. The steps are in [Run it yourself](#run-it-yourself).

<p align="center">
  <img src="docs/screenshots/library.png" alt="SameSave desktop app: game library with cover art, a conflict banner and version history">
  <br><sub>The desktop app (demo data)</sub>
</p>

## What it does

You install the app on each PC and sign in. It looks through your Steam, Epic and GOG libraries, figures out where each game keeps its saves, and lets you add them with one click. After that it runs in the tray. When you close a game it uploads the save, and when you're about to play on the other PC, the newest save is already there.

If both PCs changed the same save (say one was offline), it doesn't guess. It asks you which one to keep, and the other one stays in the version history.

## Tech stack

SameSave is built in JavaScript end to end. It's lightweight, runs on every platform, and it's what Electron is built on, so the desktop app, server and web dashboard all use one language.

| Part | Tech | Why |
|---|---|---|
| **Desktop app** | Electron + React | One React codebase for the app's screens, and electron-updater gives over-the-air updates out of the box. |
| **Server** | Node.js + Express 5 | JavaScript end to end, so the app, server and dashboard all share one language. |
| **Database** | PostgreSQL + Sequelize | Row locking is what makes two simultaneous uploads safe. Sequelize keeps the models readable. |
| **Web dashboard** | React + Vite | Same components and patterns as the desktop app. |
| **Hosting** | Docker Compose | One command starts the server and database anywhere, including my Raspberry Pi 4. |
| **Testing** | Jest + Supertest | Runs against a real Postgres database, with simulated PCs syncing end to end. |

## How it works

There are three parts: the desktop app, a small API server, and a web dashboard. The server is the only thing that decides what the "newest" save is.

```mermaid
flowchart LR
  A["<b>Desktop app</b><br/>Electron + React<br/>finds games, watches them, syncs"] --> S
  W["<b>Web dashboard</b><br/>React<br/>library, history, devices"] --> S
  S["<b>API server</b><br/>Express + Sequelize, MVC<br/>versions, conflicts, leases, signed upload links"] --> P[("<b>PostgreSQL</b><br/>games, versions, devices")]
  S --> Z[("<b>Save storage</b><br/>one zip per version")]
```

Saves work like git commits. Every upload is a version that points at the one before it. Before a game starts, the app compares three things: what's in the save folder now, the version this PC last synced, and the newest version on the server:

| | Cloud unchanged | Cloud changed |
|---|---|---|
| **This PC unchanged** | In sync, play | Download first |
| **This PC changed** | Upload first | **Conflict: ask the user** |

An upload has to say which version it was based on. The server locks the game's row in Postgres while it checks that, so if two PCs upload at the same moment, one wins and the other gets told it's out of date. There's a test that does exactly that to make sure it holds.

## Problems I ran into

### Crysis won't load just the save file

My first idea was to sync individual save files. Crysis Remastered needs the whole saved-games folder or it won't see the save, so now every version is a zip of the entire folder, swapped in all at once. If something fails partway, the old folder is put back.

### Windows wouldn't let go of the folder

The first time I ran it on my real PC, it crashed with `EPERM: operation not permitted, rename`. Something (File Explorer, OneDrive or antivirus) had the Crysis folder open. Now it retries for a few seconds, then falls back to swapping the files inside the folder instead of renaming the folder, and leaves the save alone if neither works.

### Every MMO said "No save yet"

MMOs keep your progress on their own servers, so there's nothing to sync. The app now checks Steam's store data and puts online-only games in their own filter instead of nagging about them.

## Screenshots

| Games found automatically, one click to add | Two PCs changed the save: you choose, nothing is lost |
|---|---|
| <img src="docs/screenshots/detected.png" alt="Detected games list with one-click Add"> | <img src="docs/screenshots/conflict.png" alt="Conflict dialog asking which save to keep"> |

## Run it yourself

If you want to run SameSave yourself, you host the server (I run mine on a Raspberry Pi 4) and install the app on each PC.

### 1. Start the server

```bash
git clone https://github.com/chipmullins/samesave.git
cd samesave
cp .env.example .env        # add three random secrets: openssl rand -hex 32
docker compose up -d --build
curl http://localhost:4000/api/health   # {"ok":true}
```

### 2. Reach it from your PCs

The easiest private setup is to install [Tailscale](https://tailscale.com) on the server and each PC, then set `PUBLIC_URL=http://your-server:4000` in `.env`.

### 3. Install the desktop app

Build the installer on a PC with Node installed:

```bash
cd desktop
npm install
npm run dist:win      # Windows: desktop/release/SameSave-Setup-x.y.z.exe
npm run dist:linux    # Linux / Steam Deck: desktop/release/SameSave-x.y.z.AppImage
```

Run it on each PC. On the sign-in screen, choose **Change server address**, create an account, and open **Detected games**.

### 4. Back it up

`scripts/backup.sh` dumps the database and saves. Run it nightly with cron, and copy the backups off the machine.

Full guides: [Self-hosting](docs/self-hosting.md) · [Raspberry Pi](docs/raspberry-pi.md) · [Building the desktop app](desktop/README.md#installers) · [Releasing updates](desktop/README.md#over-the-air-updates) · [Development](docs/development.md)

## Project structure

```
server/     Express API (MVC: models, controllers, routes, middleware, services)
desktop/    Electron app: sync engine, game detection, tray, auto-updates
frontend/   React web dashboard
shared/     Folder fingerprinting and sync decisions, used by the desktop app
docs/       Self-hosting, Raspberry Pi and development guides
```

## Status

I use SameSave almost daily on my own PCs, and it's become a staple of my gaming setup. Future ideas: support for Xbox / Game Pass games, moving password hashing to Argon2, and swapping Sequelize for Drizzle.

## Credits

Save locations come from the [Ludusavi Manifest](https://github.com/mtkennerly/ludusavi-manifest), built from [PCGamingWiki](https://www.pcgamingwiki.com) (CC BY-NC-SA 3.0). Each install downloads it directly; it isn't bundled here.

Made by Chip Mullins.
