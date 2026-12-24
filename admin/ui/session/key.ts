// The second half of the session, next to the cookie. Cookies are sent to every port of a host, so another service there can
// read them. This storage belongs to the address of the panel only.
const NAME = 'desktop-pink-session';
let memory = '';

export function getKey(): string {
  try { return localStorage.getItem(NAME) ?? memory; } catch { return memory; }
}
export function setKey(key: string) {
  memory = key;
  try {
    if (key) localStorage.setItem(NAME, key);
    else localStorage.removeItem(NAME);
  } catch { /* blocked: a reload asks for the password again */ }
}
