// Where save zips are stored.
//
// Clients never send zips through our API routes. They ask for a short-lived
// signed link, then upload or download the file at that link. Right now the
// links point at this server's own /storage route (files land in storage-data/),
// so you can develop without an AWS account. Later, swap this file for an S3
// version that returns S3 pre-signed URLs. Nothing else has to change.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const config = require('../config');
const { HttpError } = require('../middleware/errors');

const LINK_SECONDS = 15 * 60; // links work for 15 minutes
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
// Keys look like <userId>/<gameId>/<random>.zip. Checking the exact shape
// stops tricks like "../../etc/passwd" from escaping the storage folder.
const KEY_PATTERN = new RegExp(`^${UUID}/${UUID}/${UUID}\\.zip$`);

function newKey(userId, gameId) {
  return `${userId}/${gameId}/${crypto.randomUUID()}.zip`;
}

function sign(op, key, expires) {
  return crypto.createHmac('sha256', config.storageSecret).update(`${op}\n${key}\n${expires}`).digest('hex');
}

function signedUrl(op, key) {
  const expires = Math.floor(Date.now() / 1000) + LINK_SECONDS;
  const params = new URLSearchParams({ op, key, expires: String(expires), sig: sign(op, key, expires) });
  return { url: `${config.publicUrl}/storage/object?${params}`, expiresAt: new Date(expires * 1000) };
}

// Called by the storage controller when someone uses a link.
function checkLink({ op, key, expires, sig }) {
  if (!KEY_PATTERN.test(key || '')) throw new HttpError(400, 'Bad storage key');
  if (!sig || Number(expires) < Date.now() / 1000) throw new HttpError(403, 'Link expired');
  const expected = sign(op, key, expires);
  const ok = expected.length === sig.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig));
  if (!ok) throw new HttpError(403, 'Bad link signature');
}

function filePath(key) {
  return path.join(config.storageDir, key);
}

async function writeObject(key, buffer) {
  await fs.promises.mkdir(path.dirname(filePath(key)), { recursive: true });
  await fs.promises.writeFile(filePath(key), buffer);
}

async function objectSize(key) {
  try {
    return (await fs.promises.stat(filePath(key))).size;
  } catch {
    return null; // not uploaded (yet)
  }
}

// Deletes one stored zip. Missing files are fine (already gone).
async function deleteObject(key) {
  if (!KEY_PATTERN.test(key || '')) return;
  await fs.promises.rm(filePath(key), { force: true });
}

// Deletes every zip a game ever stored, including uploads that never became
// a version (a cancelled or refused upload).
async function deleteGameFolder(userId, gameId) {
  const id = new RegExp(`^${UUID}$`);
  if (!id.test(userId) || !id.test(gameId)) return;
  await fs.promises.rm(path.join(config.storageDir, userId, gameId), { recursive: true, force: true });
}

module.exports = {
  newKey,
  deleteObject,
  deleteGameFolder,
  KEY_PATTERN,
  uploadUrl: (key) => signedUrl('put', key),
  downloadUrl: (key) => signedUrl('get', key),
  checkLink,
  filePath,
  writeObject,
  objectSize,
};
