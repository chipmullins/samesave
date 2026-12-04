// Talks to the SameSave server. Same routes as the web dashboard, plus the
// device-only sync routes (these send the X-Device-Id header).
class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

class ApiClient {
  constructor({ getBaseUrl, getToken, getDeviceId }) {
    this.getBaseUrl = getBaseUrl;
    this.getToken = getToken;
    this.getDeviceId = getDeviceId;
  }

  async request(method, path, body) {
    const headers = { Accept: 'application/json' };
    const token = this.getToken();
    const deviceId = this.getDeviceId();
    if (token) headers.Authorization = `Bearer ${token}`;
    if (deviceId) headers['X-Device-Id'] = deviceId;
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    let res;
    try {
      res = await fetch(`${this.getBaseUrl()}/api${path}`, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, "Can't reach the SameSave server");
    }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(res.status, data.error || `Request failed (${res.status})`, data.details);
    return data;
  }

  // Account and device
  login(email, password) { return this.request('POST', '/auth/login', { email, password }); }
  register(email, password) { return this.request('POST', '/auth/register', { email, password }); }
  registerDevice(name, platform) { return this.request('POST', '/devices', { name, platform }); }
  listDevices() { return this.request('GET', '/devices'); }
  deviceToken(deviceId) { return this.request('POST', `/devices/${deviceId}/token`); }
  removeDevice(deviceId) { return this.request('DELETE', `/devices/${deviceId}`); }

  // Games and sync
  listGames() { return this.request('GET', '/games'); }
  addGame(name, manifestKey) { return this.request('POST', '/games', manifestKey ? { name, manifestKey } : { name }); }
  updateGame(gameId, values) { return this.request('PATCH', `/games/${gameId}`, values); }
  deleteGame(gameId) { return this.request('DELETE', `/games/${gameId}`); }
  syncState(gameId) { return this.request('GET', `/games/${gameId}/sync-state`); }
  listVersions(gameId) { return this.request('GET', `/games/${gameId}/versions`); }
  setBase(gameId, versionId) { return this.request('PUT', `/games/${gameId}/base`, { versionId }); }
  acquireLease(gameId, force = false) { return this.request('POST', `/games/${gameId}/lease`, { force }); }
  renewLease(gameId) { return this.request('PUT', `/games/${gameId}/lease`); }
  releaseLease(gameId) { return this.request('DELETE', `/games/${gameId}/lease`); }

  // Upload = get a link, PUT the zip there, then save the version.
  async uploadVersion(gameId, { zip, contentHash, expectedParentId, resolvedConflict = false }) {
    const { uploadUrl, storageKey } = await this.request('POST', `/games/${gameId}/uploads`);
    const put = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'application/zip' }, body: zip })
      .catch(() => { throw new ApiError(0, 'Upload failed: lost connection'); });
    if (!put.ok) throw new ApiError(put.status, `Upload failed (${put.status})`);
    return this.request('POST', `/games/${gameId}/versions`, { expectedParentId, contentHash, storageKey, resolvedConflict });
  }

  async downloadVersion(gameId, versionId) {
    const { downloadUrl } = await this.request('GET', `/games/${gameId}/versions/${versionId}/download`);
    const res = await fetch(downloadUrl).catch(() => { throw new ApiError(0, 'Download failed: lost connection'); });
    if (!res.ok) throw new ApiError(res.status, `Download failed (${res.status})`);
    return Buffer.from(await res.arrayBuffer());
  }
}

module.exports = { ApiClient, ApiError };
