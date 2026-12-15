// Cloud invocations keep background work alive for only ~30 s after the scheduler's response
// (production logs: "waitUntil() tasks did not complete within the allowed time"). Every run
// therefore ends before RUN_MS and resumes from durable queue state on the next schedule.
export const INGESTION_BUDGET = {
  runMs: 24000,
  aiSafetyMs: 2500,
  minClassifyMs: 14000,
  minRefreshMs: 14000,
  feedTimeoutMs: 5000,
  feedRefreshMs: 4.5 * 60000,
  freshWindowMs: 24 * 3600000,
  backlogWindowMs: 7 * 24 * 3600000,
  batches: 3,
  articlesPerBatch: 10,
  contextArticles: 120,
  contextSummaryLength: 160,
  refreshEvents: 6,
  refreshArticlesPerEvent: 8,
} as const;

export type IngestionStep = 'classify' | 'refresh';

/** Whether a step may start with `remainingMs` left before the run deadline. */
export function stepFits(step: IngestionStep, remainingMs: number) {
  return remainingMs >= (step === 'classify' ? INGESTION_BUDGET.minClassifyMs : INGESTION_BUDGET.minRefreshMs);
}

/** AI calls are aborted before the deadline so the run can release its lease and save status. */
export function aiTimeoutMs(remainingMs: number) {
  return Math.max(1000, remainingMs - INGESTION_BUDGET.aiSafetyMs);
}

/** Feeds are fetched on the half-hourly run, or by a minute queue run when the last fetch is ~5 minutes old. */
export function feedsDue(kind: 'hourly' | 'drain', fetchedAt: string | null | undefined, now: number) {
  if (kind === 'hourly') return true;
  const at = fetchedAt ? Date.parse(fetchedAt) : NaN;
  return !Number.isFinite(at) || now - at >= INGESTION_BUDGET.feedRefreshMs;
}

export function classificationContext<T extends { event_id: string | null; headline: string; summary: string | null; news_events: unknown }>(rows: T[]) {
  const counts = new Map<string, number>();
  return rows.flatMap(row => {
    if (!row.event_id) return [];
    const count = counts.get(row.event_id) ?? 0;
    if (count >= 2) return [];
    counts.set(row.event_id, count + 1);
    return [{ event_id: row.event_id, headline: row.headline, summary: (row.summary ?? '').slice(0, INGESTION_BUDGET.contextSummaryLength), news_events: row.news_events }];
  });
}

export type QueueTier = 'fresh' | 'backlog';
/** Every batch serves the last 24 hours newest-first, except the final batch of a run, which
 * advances the historical backlog oldest-first so old articles never block today's news. */
export function queueTier(batch: number, freshAvailable: boolean): QueueTier {
  if (!freshAvailable) return 'backlog';
  return batch === INGESTION_BUDGET.batches - 1 ? 'backlog' : 'fresh';
}

/** Priority events (just gained articles) are refreshed before the rest of the flagged backlog. */
export function refreshOrder(flagged: string[], priority: string[], limit: number) {
  const set = new Set(flagged);
  const first = priority.filter(id => set.has(id));
  return [...new Set([...first, ...flagged])].slice(0, limit);
}

/** Conditional-request headers from the stored ETag / Last-Modified validators for one feed. */
export function conditionalHeaders(v: { etag?: string | null; lastModified?: string | null } | undefined) {
  const h: Record<string, string> = {};
  if (v?.etag) h['If-None-Match'] = v.etag;
  if (v?.lastModified) h['If-Modified-Since'] = v.lastModified;
  return h;
}
