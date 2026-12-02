// End-to-end tests against a real Postgres database (samesave_test).
// They wipe that database every run, so never point TEST_DATABASE_URL at real data.
const os = require('os');
const path = require('path');
const fs = require('fs');

process.env.STORAGE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'samesave-storage-'));

const request = require('supertest');
const app = require('../src/app');
const { sequelize } = require('../src/models');

const api = request(app);
const hash = (c) => c.repeat(64); // fake sha256 values: 'aaaa...', 'bbbb...'

let token;
let desktop;
let laptop;
let gameId;

const as = (device) => ({ Authorization: `Bearer ${token}`, 'X-Device-Id': device.id });

// Runs the real three-step upload: get link, PUT the zip, save the version.
async function upload(device, expectedParentId, contentHash, extra = {}, status) {
  const link = await api.post(`/api/games/${gameId}/uploads`).set(as(device)).expect(201);
  const url = new URL(link.body.uploadUrl);
  await api.put(url.pathname + url.search).set('Content-Type', 'application/zip').send(Buffer.from(`zip-${contentHash}`)).expect(204);
  const res = await api.post(`/api/games/${gameId}/versions`).set(as(device))
    .send({ expectedParentId, contentHash, storageKey: link.body.storageKey, ...extra });
  if (status !== undefined) expect({ status: res.status, body: res.body }).toMatchObject({ status });
  return res;
}

beforeAll(async () => {
  await sequelize.sync({ force: true });
  const reg = await api.post('/api/auth/register').send({ email: 'Chip@Example.com', password: 'correct-horse' }).expect(201);
  token = reg.body.token;
  const auth = { Authorization: `Bearer ${token}` };
  desktop = (await api.post('/api/devices').set(auth).send({ name: 'Desktop', platform: 'windows' }).expect(201)).body.device;
  laptop = (await api.post('/api/devices').set(auth).send({ name: 'Laptop', platform: 'windows' }).expect(201)).body.device;
  gameId = (await api.post('/api/games').set(auth).send({ name: 'Hollow Reach' }).expect(201)).body.game.id;
});

afterAll(async () => {
  await sequelize.close();
  fs.rmSync(process.env.STORAGE_DIR, { recursive: true, force: true });
});

describe('auth', () => {
  test('login works, emails are case-insensitive, wrong passwords fail', async () => {
    await api.post('/api/auth/login').send({ email: 'chip@example.com', password: 'correct-horse' }).expect(200);
    await api.post('/api/auth/login').send({ email: 'chip@example.com', password: 'nope-nope-nope' }).expect(401);
  });
  test('bad input is rejected with a reason', async () => {
    const res = await api.post('/api/auth/register').send({ email: 'not-an-email', password: 'short' }).expect(400);
    expect(res.body.details.map((d) => d.field)).toEqual(expect.arrayContaining(['email', 'password']));
  });
  test('sync routes need a known device', async () => {
    await api.get(`/api/games/${gameId}/sync-state`).set({ Authorization: `Bearer ${token}` }).expect(400);
    await api.get(`/api/games/${gameId}/sync-state`).set({ Authorization: `Bearer ${token}`, 'X-Device-Id': '00000000-0000-4000-8000-000000000000' }).expect(403);
  });
});

describe('versions and conflicts', () => {
  let v1;

  test('first upload becomes version 1 and the device base', async () => {
    const res = await upload(desktop, null, hash('a'), {}, 201);
    v1 = res.body.version;
    expect(v1.number).toBe(1);
    const state = await api.get(`/api/games/${gameId}/sync-state`).set(as(desktop)).expect(200);
    expect(state.body.head.id).toBe(v1.id);
    expect(state.body.base.id).toBe(v1.id);
  });

  test('a device that never synced cannot upload over existing saves', async () => {
    const res = await upload(laptop, null, hash('b'), {}, 409);
    expect(res.body.details.head.id).toBe(v1.id);
  });

  test('two devices uploading at the same moment: exactly one wins', async () => {
    const results = await Promise.all([
      upload(desktop, v1.id, hash('c')),
      upload(laptop, v1.id, hash('d')),
    ]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409]);
    const winner = results.find((r) => r.status === 201).body.version;
    expect(winner.number).toBe(2);
    expect(winner.parentId).toBe(v1.id);
  });

  test('the loser resolves the conflict by keeping its own save', async () => {
    const state = await api.get(`/api/games/${gameId}/sync-state`).set(as(laptop)).expect(200);
    const res = await upload(laptop, state.body.head.id, hash('e'), { resolvedConflict: true }, 201);
    expect(res.body.version.number).toBe(3);
    expect(res.body.version.resolvedConflict).toBe(true);
  });

  test('history keeps every version, newest first', async () => {
    const res = await api.get(`/api/games/${gameId}/versions`).set({ Authorization: `Bearer ${token}` }).expect(200);
    expect(res.body.versions.map((v) => v.number)).toEqual([3, 2, 1]);
    expect(res.body.versions[0].current).toBe(true);
  });

  test('download links work and restoring moves the device base', async () => {
    const dl = await api.get(`/api/games/${gameId}/versions/${v1.id}/download`).set({ Authorization: `Bearer ${token}` }).expect(200);
    const url = new URL(dl.body.downloadUrl);
    const file = await api.get(url.pathname + url.search).buffer(true).parse((res, cb) => {
      const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect(file.body.toString()).toBe(`zip-${hash('a')}`);
    await api.put(`/api/games/${gameId}/base`).set(as(desktop)).send({ versionId: v1.id }).expect(200);
    const state = await api.get(`/api/games/${gameId}/sync-state`).set(as(desktop)).expect(200);
    expect(state.body.base.id).toBe(v1.id);
  });

  test('uploading identical contents does not create a new version', async () => {
    const head = (await api.get(`/api/games/${gameId}/sync-state`).set(as(laptop))).body.head;
    const res = await upload(laptop, head.id, head.contentHash, {}, 200);
    expect(res.body.created).toBe(false);
  });

  test('a version must point at an uploaded file in this game', async () => {
    const head = (await api.get(`/api/games/${gameId}/sync-state`).set(as(laptop))).body.head;
    await api.post(`/api/games/${gameId}/versions`).set(as(laptop))
      .send({ expectedParentId: head.id, contentHash: hash('f'), storageKey: 'someone/else.zip' }).expect(400);
  });

  test('tampered or expired storage links are refused', async () => {
    const link = await api.post(`/api/games/${gameId}/uploads`).set(as(desktop)).expect(201);
    const url = new URL(link.body.uploadUrl);
    url.searchParams.set('sig', '0'.repeat(64));
    await api.put(url.pathname + url.search).send(Buffer.from('x')).expect(403);
    url.searchParams.set('key', '../../etc/passwd');
    await api.put(url.pathname + url.search).send(Buffer.from('x')).expect(400);
  });
});

describe('leases', () => {
  test('one device plays at a time; others are told who has it', async () => {
    await api.post(`/api/games/${gameId}/lease`).set(as(desktop)).send({}).expect(200);
    const blocked = await api.post(`/api/games/${gameId}/lease`).set(as(laptop)).send({}).expect(409);
    expect(blocked.body.details.deviceName).toBe('Desktop');
    await api.put(`/api/games/${gameId}/lease`).set(as(desktop)).expect(200);
    await api.put(`/api/games/${gameId}/lease`).set(as(laptop)).expect(409);
  });

  test('uploads from another device are blocked while the game is being played', async () => {
    const head = (await api.get(`/api/games/${gameId}/sync-state`).set(as(laptop))).body.head;
    await upload(laptop, head.id, hash('9'), {}, 423);
  });

  test('the library shows where a game is being played', async () => {
    const res = await api.get('/api/games').set({ Authorization: `Bearer ${token}` }).expect(200);
    expect(res.body.games[0].playingOn).toBe(desktop.id);
  });

  test('"Continue anyway" takes over, and releasing frees the game', async () => {
    await api.post(`/api/games/${gameId}/lease`).set(as(laptop)).send({ force: true }).expect(200);
    await api.delete(`/api/games/${gameId}/lease`).set(as(laptop)).expect(204);
    await api.post(`/api/games/${gameId}/lease`).set(as(desktop)).send({}).expect(200);
    await api.delete(`/api/games/${gameId}/lease`).set(as(desktop)).expect(204);
  });
});

describe('removing a device', () => {
  test('keeps the versions it uploaded in history', async () => {
    const auth = { Authorization: `Bearer ${token}` };
    const before = (await api.get(`/api/games/${gameId}/versions`).set(auth)).body.versions.length;
    await api.delete(`/api/devices/${laptop.id}`).set(auth).expect(204);
    const after = (await api.get(`/api/games/${gameId}/versions`).set(auth)).body.versions;
    expect(after.length).toBe(before);
    expect(after.some((v) => v.deviceId === null)).toBe(true);
  });
});

describe('signing a device out remotely', () => {
  test("a removed PC's device token stops working, and it can't register itself again", async () => {
    const auth = { Authorization: `Bearer ${token}` };
    const reg = await api.post('/api/devices').set(auth).send({ name: 'Couch PC', platform: 'linux' }).expect(201);
    const couch = { Authorization: `Bearer ${reg.body.token}`, 'X-Device-Id': reg.body.device.id };
    await api.get(`/api/games/${gameId}/sync-state`).set(couch).expect(200);

    // A device token can act only as its own device, and can't mint new devices.
    await api.get(`/api/games/${gameId}/sync-state`).set({ ...couch, 'X-Device-Id': desktop.id }).expect(403);
    await api.post('/api/devices').set(couch).send({ name: 'Sneaky', platform: 'linux' }).expect(403);

    // Sign it out from "another device" (the account token here).
    await api.delete(`/api/devices/${reg.body.device.id}`).set(auth).expect(204);
    const res = await api.get('/api/games').set(couch).expect(401);
    expect(res.body.error).toBe('This device was signed out');
  });

  test('signing in again on a known PC gets a fresh device token for the same device', async () => {
    const auth = { Authorization: `Bearer ${token}` };
    const res = await api.post(`/api/devices/${desktop.id}/token`).set(auth).expect(200);
    await api.get(`/api/games/${gameId}/sync-state`).set({ Authorization: `Bearer ${res.body.token}`, 'X-Device-Id': desktop.id }).expect(200);
    await api.post('/api/devices/00000000-0000-4000-8000-000000000000/token').set(auth).expect(404);
  });
});

describe('ownership', () => {
  test("another user can't see or touch your games", async () => {
    const other = await api.post('/api/auth/register').send({ email: 'other@example.com', password: 'another-pass' }).expect(201);
    await api.get(`/api/games/${gameId}/versions`).set({ Authorization: `Bearer ${other.body.token}` }).expect(404);
    const list = await api.get('/api/games').set({ Authorization: `Bearer ${other.body.token}` }).expect(200);
    expect(list.body.games).toEqual([]);
  });
});
