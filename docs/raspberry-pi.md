# Running SameSave on a Raspberry Pi

This is how I run mine: a Raspberry Pi 4 (8 GB) on Raspberry Pi OS 64-bit, booting
from the SD card, next to an existing Homebridge install. A Pi 4 with 4 GB is plenty.

## 1. Install Docker

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER    # run docker without sudo
```

Log out and back in so the group change takes effect, then check: `docker run --rm hello-world`.

## 2. Install Tailscale

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up                # opens a sign-in link
```

In the Tailscale admin console, rename the Pi to `samesave-pi`. With MagicDNS on
(the default), every device on your Tailscale network can reach it at
`http://samesave-pi:4000`. Install Tailscale on each PC that runs SameSave too.

You don't need a static IP or port forwarding: Tailscale finds the Pi wherever it is.

## 3. Start SameSave

Follow the [self-hosting guide](self-hosting.md), with this in `.env`:

```
PUBLIC_URL=http://samesave-pi:4000
```

The Docker image builds for ARM automatically; the first build takes a few minutes.

## Living next to Homebridge

They don't interfere. Homebridge uses its own ports (8581 for its UI), SameSave
uses 4000, and SameSave's Postgres stays inside Docker. Neither touches the
other's files.

## About the SD card

It works fine for a personal setup, but SD cards wear out and fail without warning,
so:

- Set up the nightly backup from the self-hosting guide, and copy the backups off the Pi.
- If you outgrow it, move to a USB SSD. Docker's data folder moves with the system.

## Checking on it

```bash
cd ~/samesave
docker compose ps               # both containers should be "running" / "healthy"
docker compose logs --tail 50 server
```
