/**
 * A visitor's own Anthropic API key. It is kept in their browser only, and sent to this site with each request that
 * asks Claude, so that chat and clip reading run on their account instead of the claude program on this computer.
 * The server uses it for that one request and never saves or logs it.
 */
export const KEY_HEADER = "x-anthropic-key";
const STORE = "crime-map:anthropic-key";

/** Anthropic keys start with sk-ant- and are letters, digits, - and _. */
export const looksLikeKey = (key: string) => /^sk-ant-[A-Za-z0-9_-]{20,300}$/.test(key);

/** "sk-ant-…a1B2", to show which key is in use without showing it. */
export const maskKey = (key: string) => `${key.slice(0, 7)}…${key.slice(-4)}`;

const listeners = new Set<() => void>();

export function getKey(): string {
  try {
    return localStorage.getItem(STORE) ?? "";
  } catch {
    return "";
  }
}

/** Saves the key in this browser, or removes it with "". */
export function setKey(key: string) {
  try {
    if (key) localStorage.setItem(STORE, key);
    else localStorage.removeItem(STORE);
  } catch {
    // Storage is off (private window): the key cannot be kept.
  }
  for (const tell of listeners) tell();
}

/** For useSyncExternalStore. Also hears other tabs. */
export function subscribeKey(tell: () => void): () => void {
  listeners.add(tell);
  const other = (e: StorageEvent) => { if (e.key === STORE) tell(); };
  window.addEventListener("storage", other);
  return () => { listeners.delete(tell); window.removeEventListener("storage", other); };
}

/** The header to send with a request that asks Claude, when a key is saved. */
export function keyHeaders(): Record<string, string> {
  const key = getKey();
  return key ? { [KEY_HEADER]: key } : {};
}
