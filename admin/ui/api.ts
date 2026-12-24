import { useCallback, useEffect, useRef, useState } from 'react';
import { errorText } from './errors';
import { getLang, useLang } from './lang';
import { getKey, setKey } from './session/key';
import { loginAgain, loginCount } from './session/session';
import type { Api, Session } from './types';

/** message is already in the language of the user. status 0: no answer (code "network" or "aborted"). */
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: any) {
    super(errorText(getLang(), code, message, details));
    this.name = 'ApiError';
  }
}

/** Text for the user from anything that was thrown. */
export const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : errorText(getLang(), 'unexpected', e instanceof Error ? e.message : String(e)));
export const isAborted = (e: unknown) => e instanceof ApiError && e.code === 'aborted';

const listeners = new Set<(change: string) => void>();
/** Called for every answer with "change" to a writing request (/api/status has one too): the files are written, the website is built next. */
export const onChange = (l: (change: string) => void) => { listeners.add(l); };

function read<T>(method: string, status: number, text: string): T {
  let body: any;
  try { body = text ? JSON.parse(text) : undefined; } catch { /* not from the panel, for example from a proxy */ }
  if (status < 200 || status > 299) {
    throw new ApiError(status, body?.error?.code ?? `http_${status}`, body?.error?.message ?? `HTTP ${status}`, body?.error?.details);
  }
  if (method !== 'GET' && typeof body?.change === 'string') for (const l of listeners) l(body.change);
  return body as T;
}

// 401 means that the session has ended. The request was not carried out, so it is sent again after the login.
async function withLogin<T>(send: () => Promise<T>): Promise<T> {
  for (;;) {
    const before = loginCount();
    const key = getKey();
    try {
      return await send();
    } catch (e) {
      const first = e instanceof ApiError && e.code === 'change_password';
      if (!(e instanceof ApiError) || (e.status !== 401 && !first)) throw e;
      if (!first && getKey() && getKey() !== key) continue; // another tab has logged in or changed the password
      if (loginCount() === before) await loginAgain(first ? 'change-password' : 'login');
    }
  }
}

/** Without the login on 401, for the login itself. */
export async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let answer: Response;
  let text: string;
  try {
    answer = await fetch(path, {
      method,
      headers: { 'X-Lang': getLang(), 'X-Session-Key': getKey(), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
    });
    text = await answer.text();
  } catch (e) {
    throw new ApiError(0, 'network', String(e));
  }
  const result = read<T>(method, answer.status, text);
  if (path === '/api/login' || path === '/api/password') setKey((result as Session).key ?? '');
  if (path === '/api/logout') setKey('');
  return result;
}

type UploadOptions = Parameters<Api['upload']>[2];
const send = <T,>(url: string, file: Blob, { onProgress, signal }: NonNullable<UploadOptions>) => new Promise<T>((resolve, reject) => {
  const aborted = () => reject(new ApiError(0, 'aborted', 'Aborted'));
  if (signal?.aborted) return aborted();
  const xhr = new XMLHttpRequest();
  const abort = () => xhr.abort();
  xhr.open('PUT', url);
  xhr.setRequestHeader('X-Lang', getLang());
  xhr.setRequestHeader('X-Session-Key', getKey());
  xhr.setRequestHeader('Content-Type', 'application/octet-stream');
  xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.total ? e.loaded / e.total : 1); };
  xhr.onload = () => { try { resolve(read<T>('PUT', xhr.status, xhr.responseText)); } catch (e) { reject(e); } };
  xhr.onerror = () => reject(new ApiError(0, 'network', 'No answer'));
  xhr.onabort = aborted;
  xhr.onloadend = () => signal?.removeEventListener('abort', abort);
  signal?.addEventListener('abort', abort);
  xhr.send(file);
});

export const api: Api = {
  get: (path) => withLogin(() => request('GET', path)),
  post: (path, body) => withLogin(() => request('POST', path, body ?? {})),
  put: (path, body) => withLogin(() => request('PUT', path, body ?? {})),
  delete: (path) => withLogin(() => request('DELETE', path)),
  // path is a path in configs/, or a complete address like /api/favicon?type=svg
  upload: (path, file, options = {}) => withLogin(async () => {
    // The server may close the connection before a large file has arrived. Then the browser never sees the 401.
    const { state } = await request<Session>('GET', '/api/session');
    if (state !== 'ok') throw new ApiError(401, 'login', 'Log in again');
    const url = path.startsWith('/api/') ? path : `/api/file?path=${encodeURIComponent(path)}${options.overwrite ? '&overwrite=1' : ''}`;
    return send(url, file, options);
  }),
};

export interface Loading<T> {
  /** Stays while the same address is loaded again. */
  data?: T;
  error?: ApiError;
  loading: boolean;
  reload: () => void;
  /** Replaces the data, for example with the answer of a PUT. */
  set: (data: T) => void;
}

/** Loads with GET, again after the address or the language has changed. null loads nothing. */
export function useApi<T>(path: string | null): Loading<T> {
  const lang = useLang();
  const [answer, setAnswer] = useState<{ path: string | null; data?: T; error?: ApiError; loading: boolean }>({ path, loading: true });
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(0);
  useEffect(() => {
    const n = ++latest.current;
    if (path === null) return;
    setAnswer((a) => ({ path, data: a.path === path ? a.data : undefined, loading: true }));
    api.get<T>(path).then(
      (data) => { if (n === latest.current) setAnswer({ path, data, loading: false }); },
      (e) => {
        const error = e instanceof ApiError ? e : new ApiError(0, 'unexpected', String(e));
        if (n === latest.current) setAnswer((a) => ({ ...a, error, loading: false }));
      },
    );
    return () => { latest.current += 1; };
  }, [path, lang, attempt]);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const set = useCallback((data: T) => { latest.current += 1; setAnswer({ path, data, loading: false }); }, [path]);
  // An answer for the old address must not be shown for the new one.
  const { data, error, loading } = answer.path === path ? answer : { data: undefined, error: undefined, loading: true };
  return { data, error, loading: path !== null && loading, reload, set };
}
