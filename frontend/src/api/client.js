// Every call to the server goes through request(), so the login token,
// JSON handling and error messages live in one place.
const TOKEN_KEY = 'samesave.token';

export function getToken() {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}

export function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* storage unavailable: stay signed in for this tab only */ }
}

// An error with the server's message and status code, so pages can show
// "Wrong email or password" and treat 401 (signed out) specially.
export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

let onUnauthorized = () => {};
export function setUnauthorizedHandler(fn) { onUnauthorized = fn; }

async function request(method, path, body) {
  const headers = { Accept: 'application/json' };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, "Can't reach the SameSave server. Is it running?");
  }

  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token) onUnauthorized(); // token expired: sign out
    throw new ApiError(res.status, data.error || `Request failed (${res.status})`, data.details);
  }
  return data;
}

// One function per server route, named after what it does.
export const api = {
  register: (email, password) => request('POST', '/auth/register', { email, password }),
  login: (email, password) => request('POST', '/auth/login', { email, password }),

  listDevices: () => request('GET', '/devices'),
  renameDevice: (id, name) => request('PATCH', `/devices/${id}`, { name }),
  removeDevice: (id) => request('DELETE', `/devices/${id}`),

  listGames: () => request('GET', '/games'),
  addGame: (name) => request('POST', '/games', { name }),
  removeGame: (id) => request('DELETE', `/games/${id}`),
  listVersions: (gameId) => request('GET', `/games/${gameId}/versions`),
  downloadVersion: (gameId, versionId) => request('GET', `/games/${gameId}/versions/${versionId}/download`),
};
