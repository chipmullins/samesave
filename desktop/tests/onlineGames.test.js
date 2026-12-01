const fs = require('fs');
const os = require('os');
const path = require('path');
const { OnlineGames, isOnlineOnly } = require('../src/main/services/detection/onlineGames');
const DetectionService = require('../src/main/services/detection/detectionService');
const SettingsStore = require('../src/main/services/settingsStore');

// Trimmed copies of what Steam's store really returned (Dec 2026).
const ESO = { categories: [{ id: 1 }, { id: 20 }, { id: 49 }, { id: 36 }, { id: 9 }, { id: 38 }], genres: [{ id: '1' }, { id: '25' }, { id: '29' }, { id: '3' }] };
const CONAN = { categories: [{ id: 2 }, { id: 1 }, { id: 49 }, { id: 36 }, { id: 9 }, { id: 38 }], genres: [{ id: '1' }, { id: '25' }, { id: '29' }, { id: '3' }] };
const STARDEW = { categories: [{ id: 2 }, { id: 1 }], genres: [{ id: '23' }, { id: '28' }] };

const reply = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });

let tmp;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'samesave-online-')); });
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('the rule', () => {
  test('MMO without single-player is online-only; with single-player it is not', () => {
    expect(isOnlineOnly(ESO)).toBe(true);
    expect(isOnlineOnly(CONAN)).toBe(false); // has local single-player saves
    expect(isOnlineOnly(STARDEW)).toBe(false);
    expect(isOnlineOnly(null)).toBe(false);
  });
});

describe('asking Steam', () => {
  test('labels games, remembers answers, and does not ask twice', async () => {
    const calls = [];
    const data = { 306130: ESO, 440900: CONAN, 999: null };
    const fetchImpl = async (url) => {
      const id = /appids=(\d+)/.exec(url)[1];
      calls.push(id);
      return reply(200, { [id]: data[id] ? { success: true, data: data[id] } : { success: false } });
    };
    const og = new OnlineGames({ dir: tmp, fetchImpl, delayMs: 0 });
    expect(await og.classify(['306130', '440900', '999'])).toEqual({ 306130: true, 440900: false, 999: false });

    const again = new OnlineGames({ dir: tmp, fetchImpl, delayMs: 0 }); // fresh start, same cache file
    expect(await again.classify(['306130', '440900'])).toEqual({ 306130: true, 440900: false });
    expect(calls).toEqual(['306130', '440900', '999']); // no repeat questions
  });

  test('stops politely when Steam says "slow down", and when offline', async () => {
    let n = 0;
    const limited = new OnlineGames({ dir: tmp, delayMs: 0, fetchImpl: async () => (n++ === 0 ? reply(200, { 1: { success: true, data: ESO } }) : reply(429, {})) });
    expect(await limited.classify(['1', '2', '3'])).toEqual({ 1: true });

    const offline = new OnlineGames({ dir: path.join(tmp, 'b'), delayMs: 0, fetchImpl: async () => { throw new Error('offline'); } });
    expect(await offline.classify(['1'])).toEqual({});
  });
});

describe('in the Detected games list', () => {
  function makeService(results, labels) {
    const settings = new SettingsStore({ dir: tmp });
    const engine = { games: [], refresh: async () => {} };
    const onlineGames = { classify: async (ids) => Object.fromEntries(ids.map((id) => [id, Boolean(labels[id])])) };
    const svc = new DetectionService({
      api: {}, settings, engine, onlineGames, env: { os: 'windows' },
      manifestStore: { get: async () => ({}) },
      detect: async () => results,
    });
    return svc;
  }

  test('only no-save Steam games get relabeled; games with saves are left alone', async () => {
    const svc = makeService([
      { key: 'steam:306130', name: 'The Elder Scrolls Online', store: 'steam', status: 'no_save_yet' },
      { key: 'steam:440900', name: 'Conan Exiles', store: 'steam', status: 'no_save_yet' },
      { key: 'steam:555', name: 'MMO With Settings', store: 'steam', status: 'ready', saveFolder: 'C:/x' },
      { key: 'epic:abc', name: 'Epic Game', store: 'epic', status: 'unknown' },
    ], { 306130: true, 555: true });
    await svc.scan();
    await new Promise((r) => setImmediate(r)); // let the background labeling finish
    const by = (k) => svc.snapshot().results.find((r) => r.key === k).status;
    expect(by('steam:306130')).toBe('online_only');
    expect(by('steam:440900')).toBe('no_save_yet');
    expect(by('steam:555')).toBe('ready');
    expect(by('epic:abc')).toBe('unknown');
  });

  test('Hide is remembered across scans, and Show brings it back', async () => {
    const svc = makeService([{ key: 'steam:1', name: 'Some Game', store: 'steam', status: 'unknown' }], {});
    await svc.scan();
    svc.setHidden('steam:1', true);
    await svc.scan();
    expect(svc.snapshot().results[0].hidden).toBe(true);
    svc.setHidden('steam:1', false);
    expect(svc.snapshot().results[0].hidden).toBe(false);
  });
});
