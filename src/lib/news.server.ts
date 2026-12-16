import { mergeOriginalArticles } from './news-article-identity';
import { XMLParser } from 'fast-xml-parser';
import { generateChatCompletion, GatewayError } from './ai.server';
import { z } from 'zod';
import { supabaseAdmin as db } from '@/integrations/supabase/client.server';
import { SOURCES, isActiveSource, within24Hours, type SourceStatus } from './news';
import { CLASSIFICATION_INSTRUCTIONS, REFRESH_INSTRUCTIONS, ROLE_INSTRUCTIONS, modelArticle, parseArticleRoles, parseAssignments, parseRefresh, refreshInput, type RefreshArticle } from './news-classification';
import { toStoredAngleVariants } from './news-angle-variants';
import { ACTION_LINE_INSTRUCTIONS, normalizeActionLine, parseActionLineResponse, type ActionEvidence, type ActionLine } from './news-action-line';
import { classifyAttribution } from './news-attribution';
import type { SourceCheck } from './news-page-credits';
import { creditsFromRss } from './news-page-credits';
import { aiTimeoutMs, classificationContext, conditionalHeaders, feedsDue, INGESTION_BUDGET, queueTier, refreshOrder, stepFits } from './news-ingestion-budget';

type Validators = Record<string, { etag?: string | null; lastModified?: string | null }>;

const text = (v: unknown): string => typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
const clean = (v: unknown) => text(v).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const itemSchema = z.object({ title: z.unknown(), link: z.unknown(), pubDate: z.unknown().optional(), 'dc:date': z.unknown().optional(), description: z.unknown().optional(), 'content:encoded': z.unknown().optional(), author: z.unknown().optional(), 'dc:creator': z.unknown().optional() }).passthrough();
function check(error: { message: string } | null) { if (error) throw new Error(error.message); }

type Kind = 'hourly' | 'drain';
const isDeadlineAbort = (error: unknown) => error instanceof GatewayError ? error.code === 'cancelled' || error.code === 'timeout' : error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');

type ActionGenerationEvent = { id: string; title: string; latestStatus: ActionEvidence[] };
/** A small, dedicated structured retry uses the saved/shared title instead of accepting loose keywords. */
async function generateStructuredActionLines(events: ActionGenerationEvent[], remaining: () => number): Promise<{ lines: Map<string, ActionLine>; deadline: boolean }> {
  if (!events.length) return { lines: new Map(), deadline: false };
  if (remaining() <= 3000) return { lines: new Map(), deadline: true };
  const input = events.map(event => ({ id: event.id, saken: event.title, latest_status: event.latestStatus.map(article => ({ article_id: article.id, headline: article.headline, ingress: article.summary })) }));
  let content: string | null | undefined;
  try {
    const response = await generateChatCompletion({
      messages: [{ role: 'system', content: ACTION_LINE_INSTRUCTIONS }, { role: 'user', content: `Return JSON. Saker: ${JSON.stringify(input)}` }],
      response_format: { type: 'json_object' },
    }, { signal: AbortSignal.timeout(aiTimeoutMs(remaining())), maxRetries: 0 });
    content = response.choices?.[0]?.message?.content;
  } catch (error) {
    if (isDeadlineAbort(error)) return { lines: new Map(), deadline: true };
    throw error;
  }
  const expected = new Map(events.map(event => [event.id, event.latestStatus]));
  const parsed = parseActionLineResponse(content, expected);
  const lines = new Map(parsed.map(update => [update.id, update.action_line]));
  const rejected = events.filter(event => !lines.has(event.id)).map(event => event.id);
  if (rejected.length) console.warn('fetch-news structured action retry rejected incomplete output', { ids: rejected });
  return { lines, deadline: false };
}

async function fetchFeeds(previous: SourceStatus[], validators: Validators, token: string): Promise<{ statuses: SourceStatus[]; validators: Validators }> {
  // All feeds in parallel with a short timeout keeps the step well inside the run deadline.
  // Conditional requests (ETag / Last-Modified) let unchanged feeds answer 304 without a body.
  const next: Validators = { ...validators };
  const statuses = await Promise.all(SOURCES.filter(isActiveSource).map(async (source): Promise<SourceStatus> => {
    if (!source.feed) return { id: source.id, status: 'unavailable', count: 0, message: 'Ingen verifisert åpen RSS-strøm.' };
    try {
      const response = await fetch(source.feed, { signal: AbortSignal.timeout(INGESTION_BUDGET.feedTimeoutMs), headers: { Accept: 'application/rss+xml, application/xml, text/xml', ...conditionalHeaders(validators[source.id]) } });
      if (response.status === 304) {
        const prior = previous.find(p => p.id === source.id);
        return { id: source.id, status: 'ok', count: prior?.count ?? 0 };
      }
      if (!response.ok) throw new Error(`RSS svarte ${response.status}`);
      const xml = await response.text();
      if (!/<rss[\s>]/i.test(xml)) throw new Error('Adressen returnerte ikke RSS.');
      const parsed = new XMLParser({ ignoreAttributes: false }).parse(xml);
      const raw: unknown = parsed?.rss?.channel?.item;
      const items = Array.isArray(raw) ? raw : raw ? [raw] : [];
      const rows = items.flatMap(value => {
        const p = itemSchema.safeParse(value);
        if (!p.success) return [];
        const headline = clean(p.data.title), url = text(p.data.link), published = text(p.data.pubDate ?? p.data['dc:date']);
        if (!headline || !/^https?:\/\//.test(url) || !within24Hours(published)) return [];
        const summary = (clean(p.data.description) || clean(p.data['content:encoded'])).slice(0, 1800);
        // Keep provisional RSS evidence; the page queue still checks full credits.
        const creators = [p.data['dc:creator'], p.data.author].flat().map(clean).filter(Boolean);
        const rssCheck = creditsFromRss(creators, url);
        return [{ url, source_id: source.id, headline, summary, published_at: new Date(published).toISOString(), rss_credits: creators.join('; ').slice(0, 300) || null, ...(rssCheck ? { source_check: rssCheck as never, source_checked_at: null } : {}) }];
      });
      if (rows.length) { const saved = await db.rpc('save_news_feed', { token, articles: mergeOriginalArticles(rows) }); check(saved.error); }
      next[source.id] = { etag: response.headers.get('etag'), lastModified: response.headers.get('last-modified') };
      return { id: source.id, status: 'ok', count: rows.length };
    } catch (error) {
      return { id: source.id, status: 'error', count: 0, message: error instanceof Error ? error.message : 'RSS kunne ikke hentes.' };
    }
  }));
  return { statuses, validators: next };
}

// Called only after managed scheduler authentication. Each run is bounded by INGESTION_BUDGET.runMs
// so it finishes before the cloud cancels background work; unfinished work stays queued in the database.
export async function ingestNews(kind: Kind = 'hourly', startedAt = Date.now()) {
  // Workers must stop within ~24 s; a scheduled Node job (GitHub Actions) may set INGEST_RUN_MS higher (under the 2-minute lease).
  const runMs = Math.min(100_000, Number(process.env['INGEST_RUN_MS']) || INGESTION_BUDGET.runMs);
  const deadline = startedAt + runMs;
  const remaining = () => deadline - Date.now();
  const token = crypto.randomUUID();
  const lease = await db.rpc('acquire_news_lease', { token });
  check(lease.error);
  if (!lease.data) {
    console.info('fetch-news skipped: lease unavailable or job stopped', { kind });
    return { message: 'Innhenting pågår allerede eller er satt på pause.', pending: null as number | null };
  }
  console.info('fetch-news started', { kind });
  let processed = 0, refreshed = 0, stoppedEarly = false;
  try {
    const job = await db.from('news_job').select('feeds_fetched_at, sources, feed_validators').eq('id', 'fetch-news').single();
    check(job.error);
    if (feedsDue(kind, job.data?.feeds_fetched_at, Date.now())) {
      const prior = Array.isArray(job.data?.sources) ? job.data.sources as unknown as SourceStatus[] : [];
      const stored = (job.data?.feed_validators ?? {}) as Validators;
      const fetched = await fetchFeeds(prior, stored, token);
      check((await db.from('news_job').update({ sources: fetched.statuses as never, feed_validators: fetched.validators as never, feeds_fetched_at: new Date().toISOString() }).eq('id', 'fetch-news').eq('lease_token', token)).error);
    }
    const cutoff = new Date(Date.now() - INGESTION_BUDGET.freshWindowMs).toISOString();
    const backlogCutoff = new Date(Date.now() - INGESTION_BUDGET.backlogWindowMs).toISOString();
    const attempted = new Set<string>();
    const nowIso = new Date().toISOString();
    // Small batches while time remains; each committed batch is durable, the rest waits for the next run.
    for (let batch = 0; batch < INGESTION_BUDGET.batches; batch++) {
      if (!stepFits('classify', remaining())) { stoppedEarly = true; break; }
      // Fresh tier: last 24 hours, newest first. Backlog tier: older queued articles, oldest first.
      const fresh = await db.from('news_articles').select('*').eq('processed', false).is('superseded_by', null).gt('published_at', cutoff).lte('published_at', nowIso).order('published_at', { ascending: false }).limit(60);
      check(fresh.error);
      const freshRows = (fresh.data ?? []).filter(r => !attempted.has(r.url));
      const tier = queueTier(batch, freshRows.length > 0);
      let candidates = freshRows;
      if (tier === 'backlog') {
        const backlog = await db.from('news_articles').select('*').eq('processed', false).is('superseded_by', null).gt('published_at', backlogCutoff).lte('published_at', cutoff).order('published_at', { ascending: true }).limit(60);
        check(backlog.error);
        candidates = (backlog.data ?? []).filter(r => !attempted.has(r.url));
        if (!candidates.length) candidates = freshRows;
      }
      const rows = candidates.slice(0, INGESTION_BUDGET.articlesPerBatch);
      if (!rows.length) break;
      rows.forEach(r => attempted.add(r.url));
      // Context: events around the batch's own time, so backlog articles join the events of their day.
      const newest = rows.reduce((m, r) => r.published_at > m ? r.published_at : m, rows[0]?.published_at ?? nowIso);
      const contextFrom = new Date(Date.parse(newest) - INGESTION_BUDGET.freshWindowMs).toISOString();
      const contextTo = new Date(Date.parse(newest) + 6 * 3600000).toISOString();
      const contextRows = await db.from('news_articles').select('event_id, headline, summary, news_events(id,title,scope,location,topic)').eq('processed', true).eq('excluded', false).is('superseded_by', null).gt('published_at', contextFrom).lte('published_at', contextTo).order('published_at', { ascending: false }).limit(INGESTION_BUDGET.contextArticles);
      check(contextRows.error);
      let output: string | null | undefined;
      try {
        const response = await generateChatCompletion({
          messages: [{ role: 'system', content: CLASSIFICATION_INSTRUCTIONS }, { role: 'user', content: `Return JSON. Eksisterende hendelser: ${JSON.stringify(classificationContext(contextRows.data ?? []))}\nNye artikler: ${JSON.stringify(rows.map((r,index) => ({ index, headline: r.headline, summary: (r.summary ?? '').slice(0, 600), published_at: r.published_at })))}` }],
          response_format: { type: 'json_object' },
        }, { signal: AbortSignal.timeout(aiTimeoutMs(remaining())), maxRetries: 0 });
        output = response.choices?.[0]?.message?.content;
      } catch (error) {
        if (isDeadlineAbort(error)) { console.warn('fetch-news classification stopped at run deadline; articles stay queued'); stoppedEarly = true; break; }
        throw error;
      }
      const existingIds = new Set((contextRows.data ?? []).flatMap(r => r.event_id ? [r.event_id] : []));
      const result = parseAssignments(output, rows.length, existingIds);
      if (result.length < rows.length) console.warn('fetch-news skipped invalid assignments', { skipped: rows.length - result.length });
      const newIds = new Map<string,string>();
      const assignments = result.map(a => {
        const row = rows[a.index];
        if (!row) return null;
        if (a.excluded) return { url: row.url, excluded: true };
        let id = a.event_id;
        if (!existingIds.has(id)) {
          if (!newIds.has(id)) newIds.set(id, crypto.randomUUID());
          id = newIds.get(id) ?? crypto.randomUUID();
        }
        // Never invent geography/topic; omit incomplete metadata as supported by the transactional RPC.
        const metadata = a.scope && a.location && a.topic ? { scope: a.scope, location: a.location, topic: a.topic } : {};
        return { url: row.url, excluded: false, event_id: id, title: a.title, tone: a.tone, ...metadata };
      }).filter(a => a !== null);
      if (!assignments.length) continue;
      // Idempotent: the RPC skips already-processed URLs and marks gained events for title refresh.
      check((await db.rpc('commit_news_batch', { token, assignments })).error);
      processed += assignments.length;
      console.info('fetch-news batch committed', { batch: batch + 1, tier, processed: assignments.length });
      // Affected cards first: refresh events that just gained articles before analysing more.
      const touched = assignments.flatMap(a => 'event_id' in a && a.event_id ? [a.event_id] : []);
      if (touched.length && stepFits('refresh', remaining())) {
        const result = await refreshEvents(token, cutoff, remaining, touched);
        if (result === 'deadline') { stoppedEarly = true; break; }
        if (typeof result === 'number') refreshed += result;
      }
    }
    // Title/angle refreshes resume from the durable needs_refresh flag, so a stopped run loses nothing.
    // Leftover time after analysis goes to refreshes, so a long queue cannot starve them.
    for (let chunk = 0; chunk < INGESTION_BUDGET.batches; chunk++) {
      if (!stepFits('refresh', remaining())) { stoppedEarly = true; break; }
      const repaired = await repairActionLines(token, cutoff, remaining);
      if (repaired === 'deadline') { stoppedEarly = true; break; }
      if (repaired !== 'none') { refreshed += repaired; continue; }
      const result = await refreshEvents(token, cutoff, remaining);
      if (result === 'none') break;
      if (result === 'deadline') { stoppedEarly = true; break; }
      refreshed += result;
    }
    const [pending, rolePending] = await Promise.all([
      db.from('news_articles').select('url', { count: 'exact', head: true }).eq('processed', false).is('superseded_by', null).gt('published_at', cutoff),
      db.from('news_articles').select('url', { count: 'exact', head: true }).eq('processed', true).eq('excluded', false).is('superseded_by', null).eq('event_role', 'vurderes'),
    ]);
    check(pending.error); check(rolePending.error);
    const pendingTotal = (pending.count ?? 0) + (rolePending.count ?? 0);
    const now = new Date().toISOString();
    const saved = processed > 0 || refreshed > 0;
    check((await db.from('news_job').update({ status: 'idle', updated_at: now, last_run_at: now, last_success_at: now, last_processed: processed, ...(saved ? { last_data_at: now } : {}), pending: pendingTotal, lease_until: null, lease_token: null, message: null }).eq('lease_token', token)).error);
    console.info('fetch-news completed', { kind, processed, refreshed, pending: pendingTotal, stoppedEarly, ms: Date.now() - startedAt });
    return { message: pendingTotal ? `${pendingTotal} artikler venter på neste automatiske analyse.` : 'Nyhetene er oppdatert.', pending: pendingTotal as number | null };
  } catch (error) {
    console.error('fetch-news failed', error);
    const status = error instanceof GatewayError ? error.httpStatus : undefined;
    // Rate limits, overloaded AI (5xx) and network blips are temporary: retry at the next run instead of locking the job.
    const transient = error instanceof GatewayError && (status === 429 || (status ?? 0) >= 500 || error.code === 'network');
    const message = status === 402 ? 'KI-innhenting er satt på pause: sjekk kvoten eller betalingen hos KI-leverandøren før gjenopptakelse.' : status === 403 ? 'KI-tilgang ble avvist. Tilgangen må gjenopprettes før ny innhenting.' : transient ? 'KI er midlertidig opptatt. Nytt forsøk ved neste automatiske oppdatering.' : 'Innhentingen stoppet. Forrige nyhetsoversikt er bevart; kontroller jobben før gjenopptakelse.';
    const now = new Date().toISOString();
    await db.from('news_job').update({ status: transient ? 'idle' : status === 402 || status === 403 ? 'paused' : 'failed', message, last_run_at: now, last_processed: processed, ...(processed ? { last_data_at: now } : {}), lease_until: null, lease_token: null }).eq('lease_token', token);
    return { message, pending: null as number | null };
  }
}
const sourceName = (id: string) => SOURCES.find(s => s.id === id)?.name ?? id;

/** Backfill missing/stale action lines from existing «Saken» text in small leased batches.
 * Empty article_roles deliberately leaves all editorial roles untouched in refresh_news_events. */
export async function repairActionLines(token: string, cutoff: string, remaining: () => number, priority: string[] = []): Promise<number | 'none' | 'deadline'> {
  const articles = await db.from('news_articles').select('event_id,url,original_id,observed_at,source_id,headline,summary,published_at')
    .eq('processed', true).eq('excluded', false).eq('event_role', 'aktuell').is('superseded_by', null)
    .gt('published_at', cutoff).lte('published_at', new Date().toISOString()).order('published_at', { ascending: false }).limit(1000);
  check(articles.error);
  const byEvent = new Map<string, RefreshArticle[]>();
  for (const row of mergeOriginalArticles(articles.data ?? [])) {
    if (!row.event_id) continue;
    const list = byEvent.get(row.event_id) ?? [];
    list.push({ id: `a${list.length + 1}`, url: row.url, original_id: row.original_id, observed_at: row.observed_at, source: sourceName(row.source_id), headline: row.headline, summary: (row.summary ?? '').slice(0, 600), published_at: row.published_at });
    byEvent.set(row.event_id, list);
  }
  if (!byEvent.size) return 'none';
  const events = await db.from('news_events').select('id,title,angle_summary,angle_summary_at,angle_article_urls,angle_variants,keywords,action_line,action_line_at,needs_refresh,role_review_after').in('id', [...byEvent.keys()]);
  check(events.error);
  const now = Date.now();
  const candidates = (events.data ?? []).flatMap(event => {
    const list = (byEvent.get(event.id) ?? []).sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
    const newest = list[0];
    if (!newest || event.needs_refresh) return [];
    const valid = normalizeActionLine(event.action_line);
    const current = valid && event.action_line_at && Date.parse(event.action_line_at) === Date.parse(newest.published_at);
    const due = priority.includes(event.id) || !event.role_review_after || Date.parse(event.role_review_after) <= now;
    if (current || !due) return [];
    return [{ event, list }];
  }).sort((a, b) => Date.parse(b.list[0]?.published_at ?? '') - Date.parse(a.list[0]?.published_at ?? ''));
  const ordered = refreshOrder(candidates.map(candidate => candidate.event.id), priority, INGESTION_BUDGET.refreshEvents);
  const byId = new Map(candidates.map(candidate => [candidate.event.id, candidate]));
  const chunk = ordered.flatMap(id => {
    const candidate = byId.get(id);
    return candidate ? [candidate] : [];
  });
  if (!chunk.length) return 'none';
  const generated = await generateStructuredActionLines(chunk.map(({ event, list }) => ({
    id: event.id,
    title: event.title,
    latestStatus: list.slice(0, 3).flatMap(article => article.id ? [{ id: article.id, headline: article.headline, summary: article.summary }] : []),
  })), remaining);
  if (generated.deadline) return 'deadline';
  const retryAt = new Date(Date.now() + 5 * 60000).toISOString();
  const updates = chunk.map(({ event, list }) => {
    const actionLine = generated.lines.get(event.id);
    return {
      id: event.id,
      title: event.title,
      angle_summary: event.angle_summary,
      angle_summary_at: event.angle_summary_at,
      angle_article_urls: event.angle_article_urls,
      angle_variants: event.angle_variants,
      keywords: event.keywords,
      article_roles: [],
      ...(actionLine ? { action_line: actionLine, action_line_at: list[0]?.published_at ?? null } : { retry_at: retryAt }),
    };
  });
  check((await db.rpc('refresh_news_events', { token, updates })).error);
  console.info('fetch-news action lines committed', { repaired: generated.lines.size, deferred: updates.length - generated.lines.size });
  return generated.lines.size;
}

// Reassesses every article before regenerating a title. Both stages are bounded and durable:
// incomplete answers get a later retry, while accepted roles and title updates commit transactionally.
export async function refreshEvents(token: string, _cutoff: string, remaining: () => number, priority: string[] = []): Promise<number | 'none' | 'deadline'> {
  const now = new Date().toISOString();
  const prio = priority.length ? await db.from('news_events').select('id').eq('needs_refresh', true).in('id', priority) : { data: [], error: null };
  check(prio.error);
  // A bounded recent backfill shares the normal leased refresh path, never page visits.
  const missing = await db.from('news_events').select('id').is('angle_summary', null).is('angle_summary_at', null).eq('needs_refresh', false).is('role_review_after', null).order('created_at', { ascending: false }).limit(2);
  check(missing.error);
  const pendingEvents = await db.from('news_events').select('id').or(`needs_refresh.eq.true,role_review_after.lte.${now}`).order('created_at', { ascending: false }).limit(INGESTION_BUDGET.refreshEvents);
  check(pendingEvents.error);
  const chunk = refreshOrder([...(prio.data ?? []), ...(pendingEvents.data ?? []), ...(missing.data ?? [])].map(e => e.id), priority, INGESTION_BUDGET.refreshEvents);
  if (!chunk.length) return 'none';
  const eventRows = await db.from('news_events').select('id,title,location,topic,keywords').in('id', chunk);
  check(eventRows.error);
  const eventMeta = new Map((eventRows.data ?? []).map(e => [e.id, e]));
  const rows = await db.from('news_articles').select('event_id, url, original_id, observed_at, source_id, headline, summary, published_at, source_check').in('event_id', chunk).eq('processed', true).eq('excluded', false).is('superseded_by', null).order('published_at', { ascending: false });
  check(rows.error);
  const byEvent = new Map<string, RefreshArticle[]>();
  for (const r of mergeOriginalArticles(rows.data ?? [])) {
    if (!r.event_id) continue;
    const list = byEvent.get(r.event_id) ?? [];
    const at = classifyAttribution({ source_id: r.source_id, headline: r.headline, summary: r.summary, source_check: r.source_check as SourceCheck | null });
    const d = at.assessment;
    const cited = d ? [...new Set([...d.media, ...d.documents, ...d.people, ...d.reporting].map(x => x.name))].slice(0, 6) : [];
    const excerpt = d ? [...d.media, ...d.reporting, ...d.documents, ...d.people].filter(x=>x.location==='brodtekst').map(x=>x.evidence).join(' ').slice(0,1600) : '';
    list.push({ original_id:r.original_id, observed_at:r.observed_at, id: `a${list.length + 1}`, url: r.url, source: sourceName(r.source_id), headline: r.headline, summary: (r.summary ?? '').slice(0, 600), published_at: r.published_at, origin: (at.originNames ?? []).filter(n => n !== 'Uavklart'), cited_sources: cited, article_excerpt: excerpt, text_basis: excerpt ? 'artikkelutdrag' : 'overskrift_og_ingress', shared_origin: at.sameTextKey ?? null });
    byEvent.set(r.event_id, list);
  }
  const expected = new Map([...byEvent].map(([id, list]) => [id, new Map(list.flatMap(a => a.id && a.url ? [[a.id, a.url] as [string, string]] : []))]));
  const roleInput = [...byEvent].map(([id, list]) => ({ id, development: eventMeta.get(id)?.title ?? '', articles: list.map(modelArticle) }));
  let roleContent: string | null | undefined;
  try {
    const response = await generateChatCompletion({ messages: [{ role: 'system', content: ROLE_INSTRUCTIONS }, { role: 'user', content: `Return JSON. Vurder alle artikler individuelt: ${JSON.stringify(roleInput)}` }], response_format: { type: 'json_object' } }, { signal: AbortSignal.timeout(aiTimeoutMs(remaining())), maxRetries: 0 });
    roleContent = response.choices?.[0]?.message?.content;
  } catch (error) {
    if (isDeadlineAbort(error)) { console.warn('fetch-news role assessment stopped at run deadline; events stay queued'); return 'deadline'; }
    throw error;
  }
  const roleUpdates = parseArticleRoles(roleContent, expected);
  if (!roleUpdates.length) {
    check((await db.from('news_events').update({ needs_refresh: false, role_review_after: new Date(Date.now() + 5 * 60000).toISOString() }).in('id', chunk)).error);
    return 0;
  }
  const rolesByEvent = new Map(roleUpdates.map(update => [update.id, update.article_roles]));
  const qualified = new Map<string, { current: RefreshArticle[]; background: RefreshArticle[]; shaped: ReturnType<typeof refreshInput> }>();
  for (const [id, list] of byEvent) {
    const roles = rolesByEvent.get(id);
    if (!roles) continue;
    const roleByUrl = new Map(roles.map(r => [r.url, r.role]));
    const current = list.filter(a => a.url && roleByUrl.get(a.url) === 'aktuell');
    const background = list.filter(a => a.url && roleByUrl.get(a.url) === 'bakgrunn');
    qualified.set(id, { current, background, shaped: refreshInput(current, background) });
  }
  const counts = new Map([...qualified].flatMap(([id, value]) => value.shaped.current_sources ? [[id, value.shaped.current_sources] as [string, number]] : []));
  const groupsForRefresh = (value: ReturnType<typeof refreshInput>) => {
    const selected = value.current_angles.slice(0, INGESTION_BUDGET.refreshArticlesPerEvent);
    const ids = new Set(selected.flatMap(a => a.id ? [a.id] : []));
    return value.angle_groups.filter(group => group.article_ids.some(id => ids.has(id)));
  };
  const input = [...qualified].flatMap(([id, value]) => counts.has(id) ? [{ id, latest_status: value.shaped.latest_status.map(modelArticle), angle_groups: groupsForRefresh(value.shaped), background: value.shaped.background }] : []);
  const context = new Map([...qualified].flatMap(([id, value]) => {
    if (!counts.has(id)) return [];
    const selected = value.shaped.current_angles.slice(0, INGESTION_BUDGET.refreshArticlesPerEvent);
    const angleGroups = groupsForRefresh(value.shaped);
    const all = new Map(angleGroups.flatMap(group => group.article_ids.flatMap((articleId, index) => {
      const url = group.article_urls[index];
      return url ? [[articleId, url] as [string, string]] : [];
    })));
    return [[id, { current: new Map(selected.flatMap(a => a.id ? [[a.id, value.shaped.presentation(a)] as [string, string]] : [])), all, angleGroups, latestStatus: value.shaped.latest_status }] as const];
  }));
  const keywordAvoid = new Map([...qualified].map(([id]) => [id, [eventMeta.get(id)?.location, eventMeta.get(id)?.topic]]));
  let titleUpdates: ReturnType<typeof parseRefresh> = [];
  let titleDeadline = false;
  if (counts.size && remaining() > 3000) {
    let content: string | null | undefined;
    try {
      const response = await generateChatCompletion({ messages: [{ role: 'system', content: REFRESH_INSTRUCTIONS }, { role: 'user', content: `Return JSON. Hendelser: ${JSON.stringify(input)}` }], response_format: { type: 'json_object' } }, { signal: AbortSignal.timeout(aiTimeoutMs(remaining())), maxRetries: 0 });
      content = response.choices?.[0]?.message?.content;
    } catch (error) {
      if (isDeadlineAbort(error)) titleDeadline = true;
      else throw error;
    }
    titleUpdates = parseRefresh(content, counts, context, keywordAvoid);
  } else if (counts.size) titleDeadline = true;
  const repairedActionLines = new Map<string, ActionLine>(titleUpdates.flatMap(update => update.action_line ? [[update.id, update.action_line]] : []));
  const actionCandidates = [...context].flatMap(([id, ctx]) => {
    if (repairedActionLines.has(id) || !ctx.latestStatus?.length) return [];
    const title = titleUpdates.find(update => update.id === id)?.title ?? eventMeta.get(id)?.title;
    // This also catches an entire loose-keyword/malformed refresh item with no usable title row.
    return title ? [{ id, title, latestStatus: ctx.latestStatus }] : [];
  });
  if (actionCandidates.length) {
    const repaired = await generateStructuredActionLines(actionCandidates, remaining);
    for (const [id, line] of repaired.lines) repairedActionLines.set(id, line);
    titleUpdates = titleUpdates.map(update => {
      const actionLine = repairedActionLines.get(update.id);
      return actionLine ? { ...update, action_line: actionLine, action_retry: false } : update;
    });
  }
  const actionRetryIds = new Set(actionCandidates.filter(candidate => !repairedActionLines.has(candidate.id)).map(candidate => candidate.id));
  const titlesById = new Map(titleUpdates.map(update => [update.id, update]));
  const retryAt = new Date(Date.now() + 5 * 60000).toISOString();
  const updates = roleUpdates.map(role => {
    const meta = eventMeta.get(role.id);
    const value = qualified.get(role.id);
    const title = titlesById.get(role.id);
    const angleGroups = value ? groupsForRefresh(value.shaped) : [];
    const newest = value?.shaped.latest_status[0]?.published_at ?? null;
    const actionLine = title?.action_line ?? repairedActionLines.get(role.id);
    return {
      id: role.id,
      title: title?.title ?? meta?.title ?? 'Sak uten kvalifisert aktuell dekning',
      angle_summary: title?.angle_summary ?? null,
      angle_variants: title?.angle_variants ?? toStoredAngleVariants(angleGroups),
      keywords: title ? title.keywords ?? meta?.keywords ?? null : value?.current.length ? meta?.keywords ?? null : null,
      ...(actionLine ? { action_line: actionLine, action_line_at: newest } : !value?.current.length ? { action_line: null, action_line_at: null } : {}),
      article_roles: role.article_roles,
      angle_summary_at: title?.angle_summary ? newest : null,
      angle_article_urls: title?.angle_summary ? title.angle_group_urls : [],
      ...(value?.current.length && !title ? titleDeadline ? { title_pending: true } : { retry_at: retryAt } : {}),
      // Valid but insufficient descriptions wait before another paid attempt.
      ...(title && !title.angle_summary ? { retry_at: new Date(Date.now() + (title.angle_retry ? 5 * 60000 : 24 * 3600000)).toISOString() } : {}),
      // Incomplete action output is never saved as null over a prior valid line; retry it independently.
      ...(actionRetryIds.has(role.id) ? { retry_at: retryAt } : {}),
    };
  });
  if (updates.length) check((await db.rpc('refresh_news_events', { token, updates })).error);
  const updatedIds = new Set(updates.map(u => u.id));
  const deferred = chunk.filter(id => !updatedIds.has(id));
  if (deferred.length) check((await db.from('news_events').update({ needs_refresh: false, role_review_after: retryAt }).in('id', deferred)).error);
  if (titleDeadline) console.warn('fetch-news title stage reached the run deadline; accepted roles saved and titles remain queued');
  return updates.length;
}

