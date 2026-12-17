import { mergeOriginalArticles } from './news-article-identity';
import { CURRENT_WINDOW_MS } from './news-classification';
import type { SourceCheck } from './news-page-credits';
import type { StoredAngleVariant } from './news-angle-variants';
import { normalizeActionLine, type ActionLine } from './news-action-line';
export const SOURCES = [
  { id: 'nrk', name: 'NRK', short: 'NRK', feed: 'https://www.nrk.no/toppsaker.rss', major: true },
  { id: 'vg', name: 'VG', short: 'VG', feed: 'https://www.vg.no/rss/feed/', major: true },
  { id: 'ap', name: 'Aftenposten', short: 'AP', feed: 'https://www.aftenposten.no/rss', major: true },
  { id: 'db', name: 'Dagbladet', short: 'DB', feed: 'https://www.dagbladet.no/?lab_viewport=rss', major: true },
  { id: 'tv2', name: 'TV 2', short: 'TV2', feed: 'https://www.tv2.no/rss/nyheter', major: true },
  { id: 'na', name: 'Nettavisen', short: 'NA', feed: 'https://www.nettavisen.no/service/rss', major: true },
  { id: 'abc', name: 'ABC Nyheter', short: 'ABC', feed: 'https://www.abcnyheter.no/?lab_viewport=rss', major: true },
  { id: 'kk', name: 'Klassekampen', short: 'KK', feed: 'https://klassekampen.no/rss', major: false },
  { id: 'ds', name: 'Dagsavisen', short: 'DS', feed: 'https://www.dagsavisen.no/rss', major: false },
  { id: 'mb', name: 'Morgenbladet', short: 'MB', feed: 'https://www.morgenbladet.no/rss', major: false },
  { id: 'dt', name: 'Dag og Tid', short: 'DT', feed: 'https://www.dagogtid.no/?lab_viewport=rss', major: false },
  { id: 'nt', name: 'Nationen', short: 'NT', feed: 'https://www.nationen.no/service/rss', major: false },
  { id: 'vl', name: 'Vårt Land', short: 'VL', feed: 'https://www.vl.no/?lab_viewport=rss', major: false },
  { id: 'dagen', name: 'Dagen', short: 'DA', feed: 'https://www.dagen.no/?lab_viewport=rss', major: false },
  { id: 'document', name: 'Document', short: 'DO', feed: 'https://www.document.no/feed/', major: false },
  { id: 'inyheter', name: 'iNyheter', short: 'iN', feed: 'https://inyheter.no/feed/', major: false },
  { id: 'subjekt', name: 'Subjekt', short: 'SU', feed: null, major: false },
  { id: 'ff', name: 'FriFagbevegelse', short: 'FF', feed: 'https://www.frifagbevegelse.no/?lab_viewport=rss', major: false },
  { id: 'filter', name: 'Filter Nyheter', short: 'FN', feed: null, major: false },
  { id: 'altinget', name: 'Altinget', short: 'AL', feed: 'https://www.altinget.no/rss', major: false },
  { id: 'dn', name: 'Dagens Næringsliv', short: 'DN', feed: 'https://services.dn.no/api/feed/rss/', major: true },
  { id: 'fa', name: 'Finansavisen', short: 'FA', feed: 'https://ws.finansavisen.no/api/articles.rss', major: true },
  { id: 'e24', name: 'E24', short: 'E24', feed: 'https://e24.no/rss2/', major: true },
] as const;
// Sources kept in the list (so old articles still resolve a name) but no longer fetched or shown.
// iNyheter: not covered by PFU per Norsk Redaktørforening (checked 2026-12-16). Subjekt: culture-focused outlet.
// To bring one back, delete its id here.
export const INACTIVE_SOURCE_IDS: ReadonlySet<string> = new Set(['inyheter', 'subjekt']);
export const isActiveSource = (source: { id: string }) => !INACTIVE_SOURCE_IDS.has(source.id);
export type Tone = 'Nøktern' | 'Kritisk' | 'Klikkagn' | 'Optimistisk';
export type NewsArticle = { url: string; source_id: string; headline: string; summary?: string | null; published_at: string; event_id: string | null; tone: string | null; source_check?: SourceCheck | null; event_role?: string | null; card_relevant?: boolean | null; original_id?: string | null; observed_at?: string | null; storage_url?: string };
export type NewsEvent = { id: string; title: string; scope?: string | null; location?: string | null; topic?: string | null; angle_summary?: string | null; angle_summary_at?: string | null; angle_article_urls?: string[] | null; angle_variants?: StoredAngleVariant[] | null; keywords?: string | null; action_line?: ActionLine | null; action_line_at?: string | null };
export type NewsStory = NewsEvent & { articles: NewsArticle[]; count: number; newest: string };
export type SourceStatus = { id: string; status: 'ok' | 'error' | 'unavailable'; count: number; message?: string };
export function newspaperHeadlines(articles: NewsArticle[]) {
  const groups = new Map<string, { article: NewsArticle; additional: number }>();
  for (const article of mergeOriginalArticles(articles)) {
    const current = groups.get(article.source_id);
    if (!current) groups.set(article.source_id, { article, additional: 0 });
    else {
      current.additional++;
      if (Date.parse(article.published_at) > Date.parse(current.article.published_at) || (Date.parse(article.published_at) === Date.parse(current.article.published_at) && article.url.localeCompare(current.article.url) < 0)) current.article = article;
    }
  }
  return [...groups.values()].sort((a, b) => Date.parse(b.article.published_at) - Date.parse(a.article.published_at) || a.article.source_id.localeCompare(b.article.source_id) || a.article.url.localeCompare(b.article.url));
}
export function within24Hours(date: string, now = Date.now()) {
  const stamp = Date.parse(date);
  return Number.isFinite(stamp) && stamp <= now && stamp > now - 24 * 60 * 60 * 1000;
}
export function rankStories(events: NewsEvent[], articles: NewsArticle[], now = Date.now()): NewsStory[] {
  return rankStoriesInWindow(events, articles, now - 86400000, now);
}
export function rankStoriesInWindow(events: NewsEvent[], articles: NewsArticle[], start: number, end: number): NewsStory[] {
  const originals=mergeOriginalArticles(articles);
  return events.map(event => {
    // Only assessed current/background roles are public. Pending, outside and unknown roles never count.
    const rows = originals.filter(a => a.event_id === event.id && (a.event_role === 'aktuell' || a.event_role === 'bakgrunn') && Date.parse(a.published_at) > start && Date.parse(a.published_at) <= end);
    const current = rows.filter(a => a.event_role === 'aktuell');
    const newest = current.reduce((latest,a) => a.published_at > latest ? a.published_at : latest, '');
    const anchor = event.angle_summary_at ? Date.parse(event.angle_summary_at) : NaN;
    const selectedUrls = event.angle_article_urls ?? [];
    const currentUrls = new Set(current.map(a => a.url));
    const datedWindow = start > 0;
    const angleApplies = !datedWindow && !event.angle_summary_at
      || Number.isFinite(anchor) && anchor > start && anchor <= end && selectedUrls.length >= 1 && selectedUrls.every(url => currentUrls.has(url));
    const actionAt = event.action_line_at ? Date.parse(event.action_line_at) : NaN;
    const actionApplies = Number.isFinite(actionAt) && actionAt > start && actionAt <= end && current.some(a => Date.parse(a.published_at) === actionAt);
    return { ...event, action_line: actionApplies ? normalizeActionLine(event.action_line) : null, angle_summary: angleApplies ? event.angle_summary ?? null : null, articles: rows.sort((a,b) => Date.parse(b.published_at)-Date.parse(a.published_at)), count: coverageCount(rows), newest };
  }).filter(s => s.count > 0).sort((a,b) => b.count-a.count || Date.parse(b.newest)-Date.parse(a.newest));
}
export function isBlindspot(count: number) { return count >= 1 && count <= 3; }
/** «Mest dekket» is the complement of the blindspot: four or more publishing media. */
export function isMostCovered(count: number) { return count >= 4; }
export type CoverageFilter = 'alle' | 'mest' | 'minst';
// Building an Intl.DateTimeFormat is slow, so it is created once instead of once per story.
const osloDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo', year: 'numeric', month: '2-digit', day: '2-digit' });
export function isOsloToday(date: string, now = new Date()) {
  const stamp = Date.parse(date);
  if (!Number.isFinite(stamp)) return false;
  return osloDay.format(new Date(stamp)) === osloDay.format(now);
}
export function splitByOsloDay(stories: NewsStory[], now = new Date()) {
  const today: NewsStory[] = [];
  const earlier: NewsStory[] = [];
  for (const story of stories) (isOsloToday(story.newest, now) ? today : earlier).push(story);
  return { today, earlier };
}
/** `coverage` is the current three-way filter; `blindspot` and `filter=blindsone` stay accepted from old links. */
export function parseNewsFilters(search: Record<string, unknown>): { filter: 'alle' | 'innenriks' | 'utenriks'; coverage: CoverageFilter } {
  const filter = search['filter'];
  const coverage = search['coverage'];
  const legacyBlindspot = filter === 'blindsone' || search['blindspot'] === true || search['blindspot'] === 'true';
  return {
    filter: filter === 'innenriks' || filter === 'utenriks' ? filter : 'alle',
    coverage: coverage === 'mest' || coverage === 'minst' ? coverage : legacyBlindspot ? 'minst' : 'alle',
  };
}
export function filterStories(stories: NewsStory[], filter: string, coverage: CoverageFilter = 'alle') {
  return stories.filter(s =>
    (filter !== 'innenriks' || s.scope === 'Innenriks') &&
    (filter !== 'utenriks' || s.scope === 'Utenriks') &&
    (coverage === 'alle' || (coverage === 'minst' ? isBlindspot(s.count) : isMostCovered(s.count)))
  );
}
export function searchStories(stories: NewsStory[], query: string) {
  const term = query.trim().toLocaleLowerCase('nb-NO');
  return term ? stories.filter(s => [s.title,s.location ?? '',s.topic ?? '',...s.articles.map(a => a.headline)].some(t => t.toLocaleLowerCase('nb-NO').includes(term))) : stories;
}export function parseExpanded(search: Record<string, unknown>) { return search['expanded'] === true || search['expanded'] === 'true'; }

export type NewsSort = 'dekning' | 'nyeste';
/** «Sist oppdatert» is the default; only an explicit «dekning» link keeps the coverage ranking. */
export function parseSort(search: Record<string, unknown>): NewsSort { return search['sort'] === 'dekning' ? 'dekning' : 'nyeste'; }
/** 'dekning' keeps the deterministic coverage ranking; 'nyeste' orders by latest article in the window. */
export function sortStories<T extends { newest: string }>(stories: T[], sort: NewsSort): T[] {
  return sort === 'nyeste' ? [...stories].sort((a,b) => Date.parse(b.newest) - Date.parse(a.newest)) : stories;
}

/** Effective section per article from the stored editorial role. Pending articles stay out of every public count. */
export function splitCoverage(articles: NewsArticle[]) {
  return {
    current: articles.filter(a => a.event_role === 'aktuell'),
    background: articles.filter(a => a.event_role === 'bakgrunn'),
  };
}
/** «Dekket av» counts each publishing medium once, from current coverage only. */
export function coverageCount(articles: NewsArticle[]) { return new Set(splitCoverage(articles).current.map(a => a.source_id)).size; }
/** Rows per newsroom in two sections; relevant background remains visible even when the newsroom also has current coverage. */
export function newspaperDevelopments(articles: NewsArticle[]) {
  const { current, background } = splitCoverage(articles);
  return { current: newspaperHeadlines(current), background: newspaperHeadlines(background) };
}

/** Same-incident list membership never changes the coverage count or latest current article. */
export function cardArticles(articles: NewsArticle[]) {
  const seen=new Set<string>();
  return mergeOriginalArticles(articles).filter(a=>{
    if(seen.has(a.url)||!(a.event_role==='aktuell'||(a.event_role==='bakgrunn'&&a.card_relevant===true)))return false;
    seen.add(a.url);return true;
  });
}
