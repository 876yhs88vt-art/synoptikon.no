import { supabaseAdmin as db } from '@/integrations/supabase/client.server';
import { extractPageCredits, mergeRssCredits, type SourceCheck } from './news-page-credits';
import { SOURCE_QUEUE, hostOf, nextAttempt, retryAfterMs, runPooled } from './source-check-queue';

/** One bounded pass of the source-check queue. No AI; each result is saved as soon as it arrives. */
export async function runSourceChecks(startedAt = Date.now()) {
  const deadline = startedAt + SOURCE_QUEUE.runMs;
  const hostPause = new Map<string, number>(); // in-run Retry-After per site
  const stats = { checked: 0, found: 0, none: 0, failed: 0, retried: 0, ms: [] as number[] };
  while (Date.now() + SOURCE_QUEUE.fetchTimeoutMs + 1000 < deadline) {
    const claim = await db.rpc('claim_source_checks', { fresh_limit: SOURCE_QUEUE.claimFresh, backlog_limit: SOURCE_QUEUE.claimBacklog, claim_seconds: SOURCE_QUEUE.claimSeconds });
    if (claim.error) throw new Error(claim.error.message);
    const rows = claim.data ?? [];
    if (!rows.length) break;
    const skipped: string[] = [];
    await runPooled(rows, async row => {
      const now = new Date().toISOString(); const t0 = Date.now(); let status: number | null = null; let retryAfter: number | null = null;
      try {
        const stored = await db.from('news_articles').select('rss_credits,current_url,observed_at,superseded_by').eq('url',row.url).maybeSingle();
        if(stored.error)throw new Error(stored.error.message);
        if(!stored.data||stored.data.superseded_by)return;
        const address=stored.data.current_url??row.url;
        const response = await fetch(address, { redirect: 'follow', signal: AbortSignal.timeout(Math.min(SOURCE_QUEUE.fetchTimeoutMs, deadline - Date.now() - 500)), headers: { Accept: 'text/html', 'User-Agent': 'Mozilla/5.0 (compatible; Synoptikon/1.0; +https://synoptikon.no/metode)' } });
        status = response.status;
        if (!response.ok) { retryAfter = retryAfterMs(response.headers.get('retry-after')); if (retryAfter !== null) hostPause.set(hostOf(row.url), Date.now() + retryAfter); throw new Error(`Artikkelsiden svarte ${response.status}`); }
        const page = extractPageCredits((await response.text()).slice(0, SOURCE_QUEUE.maxBytes), address, now);
        if (!page.assessment?.textChars && !page.assessment?.origin.length && !page.assessment?.journalists.length) throw new Error('Ufullstendig artikkeltekst og kreditering');
        const result = mergeRssCredits(page, stored.data?.rss_credits ?? '');
        stats.ms.push(Date.now() - t0);
        await save(row.url, { source_check: result, source_checked_at: now, source_claimed_until: null, source_attempts: row.source_attempts + 1 }, stored.data.observed_at);
        stats.checked++; if (result.status === 'funnet') stats.found++; else stats.none++;
      } catch (error) {
        const attempts = row.source_attempts + 1;
        const next = nextAttempt(status, attempts, retryAfter);
        const message = error instanceof Error ? error.message.slice(0, 120) : 'Ukjent feil';
        console.warn('check-sources fetch failed', { host: hostOf(row.url), status, attempts, retryAfter, message, final: !next });
        if (next) { stats.retried++; await save(row.url, { source_attempts: attempts, source_next_at: next, source_claimed_until: null }); }
        else {
          stats.failed++;
          const existing = await db.from('news_articles').select('source_check').eq('url', row.url).maybeSingle();
          if (existing.error) throw new Error(existing.error.message);
          const failed: SourceCheck = { status: 'feilet', checked_at: now, url: row.url, credits: [], message };
          // A failed recheck never destroys the previously documented assessment.
          await save(row.url, { source_check: existing.data?.source_check && typeof existing.data.source_check === 'object' && !Array.isArray(existing.data.source_check) ? { ...existing.data.source_check, recheck_error: message, recheck_at: now } : failed, source_checked_at: now, source_attempts: attempts, source_claimed_until: null });
        }
      }
    }, row => {
      const ok = Date.now() + 2000 < deadline && (hostPause.get(hostOf(row.url)) ?? 0) <= Date.now();
      if (!ok) skipped.push(row.url);
      return ok;
    });
    // Release claims not started in this run so the next run can take them at once.
    if (skipped.length) await db.from('news_articles').update({ source_claimed_until: null }).in('url', skipped);
    if (skipped.length === rows.length) break;
  }
  const sorted = [...stats.ms].sort((a, b) => a - b);
  const summary = { checked: stats.checked, found: stats.found, none: stats.none, failed: stats.failed, retried: stats.retried, medianFetchMs: sorted[Math.floor(sorted.length / 2)] ?? null, ms: Date.now() - startedAt };
  console.info('check-sources completed', summary);
  return summary;
}
async function save(url: string, values: Record<string, unknown>, observedAt?: string | null) {
  let query=db.from('news_articles').update(values as never).eq('url',url).is('superseded_by',null);
  if(observedAt)query=query.eq('observed_at',observedAt);
  const r=await query;
  if (r.error) throw new Error(`Kildekontrollen kunne ikke lagres: ${r.error.message}`);
}
