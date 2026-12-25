/** Connecting to a Yarukoto server, and the one thing asked of it: a new Inbox task. */

const TIMEOUT_MS = 15_000;

export class ServerError extends Error {
  constructor(message, { signedOut = false } = {}) {
    super(message);
    /** The token no longer works, so only connecting again helps. */
    this.signedOut = signedOut;
  }
}

/**
 * A connection code is the join link the app makes for a device that is about
 * to sign in: the server's address, and a single-use claim on a sign-in that
 * has already been approved.
 */
export function parseCode(text) {
  const match = /yarukoto:\/\/join\?(\S+)/i.exec(text);
  if (!match) return null;
  const params = new URLSearchParams(match[1]);
  const pairingId = params.get('pairing');
  const secret = params.get('secret');
  let url;
  try {
    url = new URL(params.get('server') ?? '');
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol) || !pairingId || !secret) return null;
  return {
    serverUrl: (url.origin + url.pathname).replace(/\/+$/, ''),
    /** Just this server, for the permission prompt. A match pattern covers every port. */
    origin: `${url.protocol}//${url.hostname}/*`,
    pairing: { pairingId, secret },
  };
}

async function request(serverUrl, path, { token, ...init } = {}) {
  let res;
  try {
    res = await fetch(serverUrl + path, {
      ...init,
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      credentials: 'omit',
      // The popup closes when it loses focus, which must not cancel a save.
      keepalive: true,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    if (err?.name === 'TimeoutError') {
      throw new ServerError('Your server took too long to answer. Check your Inbox before trying again.');
    }
    throw new ServerError("Couldn't reach your server. Check your connection and try again.");
  }
  const body = await res.json().catch(() => null);
  if (res.status === 401) throw new ServerError('This browser was signed out of Yarukoto.', { signedOut: true });
  if (!res.ok) throw Object.assign(new ServerError(body?.message ?? `Your server answered with an error (${res.status}).`), { status: res.status });
  // A proxy's sign-in page answers 200 too.
  if (!body) throw new ServerError("That address answered, but not as a Yarukoto server.");
  return body;
}

export async function getConnection() {
  return (await chrome.storage.local.get('connection')).connection ?? null;
}

export const forgetConnection = () => chrome.storage.local.remove('connection');

/** Trades a parsed code for this browser's own token, which works until it is signed out. */
export async function claim({ serverUrl, origin, pairing }) {
  let result;
  try {
    result = await request(serverUrl, '/api/v1/pair/poll', { method: 'POST', body: JSON.stringify(pairing) });
  } catch (err) {
    if (err.status === 404 || err.status === 410) {
      throw new ServerError('That code was already used or has expired. Make a new one in Yarukoto.');
    }
    throw err;
  }
  if (result.status !== 'approved') throw new ServerError("That code hasn't been approved. Make a new one in Yarukoto.");
  const connection = { serverUrl, origin, token: result.token, name: result.member?.name ?? '' };
  await chrome.storage.local.set({ connection });
  // The first signed-in request is how the app sees that the code was used.
  await request(serverUrl, '/api/v1/me', { token: result.token }).catch(() => {});
  return connection;
}

/** With no list named, the server files a new task in the person's Inbox. */
export async function addTask({ serverUrl, token }, { title, notes }) {
  const { task } = await request(serverUrl, '/api/v1/tasks', {
    method: 'POST',
    token,
    body: JSON.stringify({ title, notes }),
  });
  if (!task) throw new ServerError("That address answered, but not as a Yarukoto server.");
  return task;
}

/** Signs this browser out on the server too, so its token stops working. */
export async function signOut({ serverUrl, token }) {
  const { device } = await request(serverUrl, '/api/v1/me', { token });
  if (device) await request(serverUrl, `/api/v1/devices/${encodeURIComponent(device.id)}`, { method: 'DELETE', token });
}
