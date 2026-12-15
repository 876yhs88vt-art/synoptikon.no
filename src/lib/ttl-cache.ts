// Small in-memory cache for server functions. It lives as long as the server instance does, so
// repeated page views inside the window reuse one database read and one ranking pass instead of
// repeating them. A failed load is never cached, and the map is capped so odd URLs cannot fill memory.
const store = new Map<string, { at: number; value: Promise<unknown> }>();
const MAX_ENTRIES = 40;

export function ttlCached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = store.get(key);
  if (hit && now - hit.at < ttlMs) return hit.value as Promise<T>;
  const value = load().catch(error => {
    if (store.get(key)?.value === value) store.delete(key);
    throw error;
  });
  if (store.size >= MAX_ENTRIES) {
    for (const [k, v] of store) if (now - v.at >= ttlMs) store.delete(k);
    if (store.size >= MAX_ENTRIES) store.delete(store.keys().next().value as string);
  }
  store.set(key, { at: now, value });
  return value;
}
