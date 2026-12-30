// The access token lives only in memory. The refresh token is an httpOnly cookie that scripts cannot read.
let token = null;
let refreshing = null;
let onSignedOut = () => {};

export const setToken = (t) => { token = t; };
export const setSignedOutHandler = (fn) => { onSignedOut = fn; };

export class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function send(method, path, body) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('Cannot reach the server. Check your connection and try again.', 0, 'OFFLINE');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(data?.error ?? 'The server is not responding. Please try again shortly.', res.status, data?.code);
  }
  return data;
}

/** Exchanges the session cookie for a new access token. Simultaneous callers share one request. */
export function refresh() {
  refreshing ??= send('POST', '/auth/refresh')
    .then((data) => { token = data.accessToken; return data; })
    .catch((err) => {
      if (err.status === 401) { token = null; onSignedOut(); }
      throw err;
    })
    .finally(() => { refreshing = null; });
  return refreshing;
}

export async function api(method, path, body) {
  const used = token;
  try {
    return await send(method, path, body);
  } catch (err) {
    if (err.code !== 'UNAUTHENTICATED') throw err;
    if (token === used) await refresh();
    return send(method, path, body);
  }
}

/** A token with at least a few seconds left, for opening the live connection. */
export async function freshToken() {
  const exp = token ? JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp : 0;
  if (exp * 1000 < Date.now() + 10_000) await refresh();
  return token;
}

export const queryString = (params) => {
  const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
  return s ? `?${s}` : '';
};
