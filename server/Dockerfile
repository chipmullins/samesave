# SameSave server image.
# Build:  docker build -t samesave-server ./server   (Compose does this for you)

# Debian "slim" rather than Alpine: bcrypt ships ready-made binaries for it,
# so nothing has to compile. Works on Intel/AMD and ARM (Mac, Raspberry Pi, AWS t4g).
FROM node:22-bookworm-slim

WORKDIR /app
ENV NODE_ENV=production

# Dependencies first, code second. Docker caches each step, so editing your
# code doesn't trigger a full reinstall: only package changes do.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY src ./src

# Folder for uploaded save zips (a volume is mounted here). It must belong to
# the "node" user, because the server doesn't run as root (below).
RUN mkdir -p /app/storage-data && chown node:node /app/storage-data

# Don't run as root: if the server were ever compromised, the attacker
# wouldn't own the container.
USER node

EXPOSE 4000

# Create/update tables, then start. (Switch to proper migrations before real users.)
CMD ["sh", "-c", "node src/scripts/syncDb.js && exec node src/index.js"]
