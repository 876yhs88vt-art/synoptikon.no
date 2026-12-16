// Small in-memory cache for server functions. It lives as long as the server instance does, so
// repeated page views inside the window reuse one database read and one ranking pass instead of
// repeating them. A failed load is never cached, and the map is capped so odd URLs cannot fill memory.
//
// If a reload fails (database hiccup, timeout) and we still hold a recent good result for the same
// key, that older result is served instead of an error page. The real error is logged.
const store = new Map<string, { at: number; value: Promise<unknown> }>();
const lastGood = new Map<string, { at: number; value: unknown }>();
const MAX_ENTRIES = 40;
const STALE_MS = 30 * 60_000;

export function ttlCached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = store.get(key);
  if (hit && now - hit.at < ttlMs) return hit.value as Promise<T>;
  const value: Promise<T> = load().then(
    result => {
      lastGood.set(key, { at: Date.now(), value: result });
      if (lastGood.size > MAX_ENTRIES) lastGood.delete(lastGood.keys().next().value as string);
      return result;
    },
    error => {
      if (store.get(key)?.value === value) store.delete(key);
      console.error(`ttlCached: load failed for "${key.slice(0, 40)}":`, error instanceof Error ? error.message : error);
      const stale = lastGood.get(key);
      if (stale && Date.now() - stale.at < STALE_MS) return stale.value as T;
      throw error;
    },
  );
  if (store.size >= MAX_ENTRIES) {
    for (const [k, v] of store) if (now - v.at >= ttlMs) store.delete(k);
    if (store.size >= MAX_ENTRIES) store.delete(store.keys().next().value as string);
  }
  store.set(key, { at: now, value });
  return value;
}
