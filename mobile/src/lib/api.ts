import * as SecureStore from 'expo-secure-store';

// BibuWork uses better-auth with a session cookie. iOS keeps it in the shared cookie jar,
// we also store it ourselves so SSE, images and WebViews can send it explicitly.

export const DEFAULT_SERVER = 'https://bibu.henny.dev';
// Addresses used before BibuWork was public; they only work at home, so move them over.
const OLD_SERVERS = ['http://192.168.178.177', 'http://bibu.local'];

const KEY_SERVER = 'bibu.server';
const KEY_COOKIE = 'bibu.cookie';

let server = DEFAULT_SERVER;
let cookie: string | null = null;
let loaded = false;

// Readable after the first unlock, so the background refresh can call the server while the
// iPhone is locked (the default keychain class is only readable while unlocked).
const KEYCHAIN = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function loadCredentials() {
  let storedServer = await SecureStore.getItemAsync(KEY_SERVER, KEYCHAIN);
  if (storedServer && OLD_SERVERS.includes(storedServer)) storedServer = DEFAULT_SERVER;
  server = storedServer ?? DEFAULT_SERVER;
  cookie = await SecureStore.getItemAsync(KEY_COOKIE, KEYCHAIN);
  loaded = true;
  // Re-save once so entries written before get the new keychain class.
  if (storedServer) SecureStore.setItemAsync(KEY_SERVER, storedServer, KEYCHAIN).catch(() => {});
  if (cookie) SecureStore.setItemAsync(KEY_COOKIE, cookie, KEYCHAIN).catch(() => {});
  return { server, hasCookie: cookie !== null };
}

/** Loads the stored server and cookie unless that already happened (background launches). */
export async function ensureCredentials() {
  if (!loaded) await loadCredentials();
  return cookie !== null;
}

export function getServer() {
  return server;
}

export async function setServer(url: string) {
  server = normalizeServer(url);
  await SecureStore.setItemAsync(KEY_SERVER, server, KEYCHAIN);
}

export function normalizeServer(url: string) {
  let s = url.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
  return s;
}

function origin() {
  return /^(https?:\/\/[^/]+)/i.exec(server)?.[1] ?? server;
}

export function authHeaders(): Record<string, string> {
  return cookie ? { cookie } : {};
}

export function apiUrl(path: string) {
  return `${server}/api${path}`;
}

export function fileUrl(fileId: string, download = false) {
  return apiUrl(`/files/${fileId}${download ? '?download=1' : ''}`);
}

export let lastSetCookie: string | null = null;

export function hasSession() {
  return cookie !== null;
}

async function rememberCookie(res: Response) {
  const raw = res.headers.get('set-cookie');
  lastSetCookie = raw;
  if (!raw) return;
  const m = /((?:__Secure-)?better-auth\.session_token)=([^;,\s]*)/.exec(raw);
  if (!m) return;
  if (!m[2]) {
    cookie = null;
    await SecureStore.deleteItemAsync(KEY_COOKIE);
  } else {
    cookie = `${m[1]}=${m[2]}`;
    await SecureStore.setItemAsync(KEY_COOKIE, cookie, KEYCHAIN);
  }
}

type Options = { method?: string; body?: unknown; form?: FormData };

export async function api<T>(path: string, opts: Options = {}): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined || opts.form ? 'POST' : 'GET');
  const headers: Record<string, string> = { accept: 'application/json', ...authHeaders() };
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  // better-auth rejects POSTs without a trusted Origin; it must equal the server's APP_URL.
  if (path.startsWith('/auth/')) headers.origin = origin();
  let res: Response;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.form ? 180_000 : 12_000);
  try {
    res = await fetch(apiUrl(path), {
      method,
      headers,
      // 'omit' turns off the iOS cookie jar (HTTPShouldHandleCookies = NO). Otherwise iOS replaces
      // our own Cookie header, and the session cookie never reaches the server.
      credentials: 'omit',
      signal: ctrl.signal,
      body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
    });
  } catch {
    throw new ApiError(0, `Server ${server} nicht erreichbar`);
  } finally {
    clearTimeout(timer);
  }
  if (path.startsWith('/auth/')) await rememberCookie(res);
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const d = data as { error?: string; message?: string } | null;
    const detail =
      typeof data === 'string' ? data.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) : '';
    throw new ApiError(
      res.status,
      d?.error ?? d?.message ?? `Fehler ${res.status}${detail ? `: ${detail}` : ''} (${method} ${apiUrl(path)})`,
    );
  }
  return data as T;
}

export async function clearSession() {
  cookie = null;
  await SecureStore.deleteItemAsync(KEY_COOKIE);
}

/**
 * Subscribes to one of the SSE streams (/events or /threads/:id/events).
 * The server has no replay, so `onReady` fires after every (re)connect and the caller reloads.
 *
 * Own small client on XMLHttpRequest: React Native's XHR defaults to withCredentials = true,
 * which lets iOS replace our Cookie header with its (empty) cookie jar. We turn that off.
 */
export function subscribe<E>(
  path: string,
  onEvent: (e: E) => void,
  onReady?: () => void,
  onUnauthorized?: () => void,
) {
  let xhr: XMLHttpRequest | null = null;
  let closed = false;
  let retry = 1000;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const dispatch = (block: string) => {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    }
    if (event === 'ready') {
      retry = 1000;
      onReady?.();
    } else if (event === 'message' && data.length) {
      try {
        onEvent(JSON.parse(data.join('\n')) as E);
      } catch {}
    }
  };

  const reconnect = () => {
    if (closed) return;
    timer = setTimeout(open, retry);
    retry = Math.min(retry * 2, 15000);
  };

  const open = () => {
    if (closed) return;
    let seen = 0;
    let buffer = '';
    const x = new XMLHttpRequest();
    xhr = x;
    x.open('GET', apiUrl(path), true);
    x.withCredentials = false;
    x.setRequestHeader('accept', 'text/event-stream');
    x.setRequestHeader('cache-control', 'no-cache');
    for (const [k, v] of Object.entries(authHeaders())) x.setRequestHeader(k, v);
    const consume = () => {
      const text = x.responseText ?? '';
      if (text.length <= seen) return;
      buffer += text.slice(seen).replace(/\r\n/g, '\n');
      seen = text.length;
      let idx: number;
      while ((idx = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        if (block.trim()) dispatch(block);
      }
      // responseText keeps growing on a long-lived stream; start fresh now and then.
      if (seen > 2_000_000) {
        xhr = null;
        x.abort();
        retry = 0;
        reconnect();
      }
    };
    x.onprogress = consume;
    x.onreadystatechange = () => {
      if (x.readyState === 3) consume();
      if (x.readyState !== 4 || xhr !== x) return;
      consume();
      xhr = null;
      if (x.status === 401) {
        // Only sign out when a normal request confirms that the session is really gone.
        api('/me')
          .then(reconnect)
          .catch((err) => {
            if (err instanceof ApiError && err.status === 401) onUnauthorized?.();
            else reconnect();
          });
        return;
      }
      reconnect();
    };
    x.send();
  };

  open();
  return () => {
    closed = true;
    if (timer) clearTimeout(timer);
    const x = xhr;
    xhr = null;
    x?.abort();
  };
}
