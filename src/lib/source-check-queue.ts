// Client-safe rules for the article-page source-check queue (separate from news ingestion).
export const SOURCE_QUEUE = {
  runMs: 22000,          // below the ~30 s background limit after the scheduler response
  fetchTimeoutMs: 6000,
  concurrency: 8,        // simultaneous page fetches in total
  perHost: 2,            // simultaneous fetches per newspaper site
  claimFresh: 18,
  claimBacklog: 6,       // reserved share for older queue items, oldest first
  claimSeconds: 45,
  maxAttempts: 5,
  maxBytes: 1_500_000,
} as const;

/** Exponential backoff for temporary failures: 2, 4, 8, 16 … minutes, capped at 6 hours. */
export function backoffMs(attempts: number) {
  return Math.min(6 * 3600000, 2 ** Math.max(1, attempts) * 60000);
}
/** Timeouts, network errors, 408, 425, 429 and 5xx may succeed later; other 4xx are permanent. */
export function isTransient(status: number | null) {
  return status === null || status === 408 || status === 425 || status === 429 || status >= 500;
}
/** Retry-After as seconds or an HTTP date; null when absent or invalid. */
export function retryAfterMs(header: string | null, now = Date.now()) {
  if (!header) return null;
  const secs = Number(header);
  if (Number.isFinite(secs)) return Math.max(0, secs * 1000);
  const at = Date.parse(header);
  return Number.isFinite(at) ? Math.max(0, at - now) : null;
}
/** Next attempt after a failure, or null when the failure is final. */
export function nextAttempt(status: number | null, attempts: number, retryAfter: number | null, now = Date.now()) {
  if (!isTransient(status) || attempts >= SOURCE_QUEUE.maxAttempts) return null;
  return new Date(now + Math.max(backoffMs(attempts), retryAfter ?? 0)).toISOString();
}
export const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };

/** Runs tasks with a total limit and a per-host limit, never starting after `shouldStart` turns false. */
export async function runPooled<T extends { url: string }>(items: T[], work: (item: T) => Promise<void>, shouldStart: (item: T) => boolean = () => true, limits: { total: number; perHost: number } = { total: SOURCE_QUEUE.concurrency, perHost: SOURCE_QUEUE.perHost }) {
  const queue = [...items]; const active = new Map<string, number>(); let running = 0;
  await new Promise<void>(resolve => {
    const pump = () => {
      for (let i = 0; i < queue.length && running < limits.total;) {
        const item = queue[i]!; const host = hostOf(item.url);
        if ((active.get(host) ?? 0) >= limits.perHost) { i++; continue; }
        queue.splice(i, 1);
        if (!shouldStart(item)) continue;
        running++; active.set(host, (active.get(host) ?? 0) + 1);
        work(item).catch(() => {}).finally(() => { running--; active.set(host, (active.get(host) ?? 1) - 1); pump(); });
      }
      if (running === 0) resolve();
    };
    pump();
  });
}
