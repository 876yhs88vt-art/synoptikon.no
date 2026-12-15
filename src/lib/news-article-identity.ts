/** Publisher IDs, not mutable slugs or headlines, identify an original article. */
export function stableArticleId(source: string, address: string): string {
  let url: URL;
  try { url = new URL(address); } catch { return `url:${address}`; }
  const path = url.pathname;
  let id: string | undefined;
  if (['ap', 'vg', 'e24', 'Aftenposten', 'VG', 'E24'].includes(source)) id = /\/i\/([A-Za-z0-9]+)(?:\/|$)/.exec(path)?.[1];
  if (['na', 'nt', 'Nettavisen', 'Nationen'].includes(source)) id = /\/s\/(\d+-\d+-\d+)(?:\/|$)/.exec(path)?.[1];
  if (['nrk', 'NRK'].includes(source)) id = /[.-](\d+\.\d+)\/?$/.exec(path)?.[1];
  if (['ds', 'vl', 'dagen', 'db', 'tv2', 'Dagsavisen', 'Vårt Land', 'Dagen', 'Dagbladet', 'TV 2'].includes(source)) id = /\/(\d{5,})\/?$/.exec(path)?.[1];
  if (id) return id;
  // Without a documented ID, retain the address rather than conflate unrelated query-based articles.
  url.hash = '';
  return `url:${url.href}`;
}

export type OriginalArticle = { url?: string; source_id?: string; source?: string; original_id?: string | null; observed_at?: string | null; processed_at?: string | null; published_at?: string; source_check?: unknown };
export function originalArticleKey(article: OriginalArticle) {
  const publisher = article.source_id ?? article.source ?? '';
  return `${publisher}:${article.original_id || stableArticleId(publisher, article.url ?? '')}`;
}

/** Latest observed content wins; publication time is not the version time. Preserve prior credits
 * if the latest alias has none. Without a URL/identity (model fixtures), retain independent inputs. */
export function mergeOriginalArticles<T extends OriginalArticle>(articles: T[]): T[] {
  const map = new Map<string, T>();
  articles.forEach((article, index) => {
    const key = article.url || article.original_id ? originalArticleKey(article) : `input:${index}`;
    const previous = map.get(key);
    if (!previous) { map.set(key, article); return; }
    const stamp = (a: T) => Date.parse(a.observed_at ?? a.processed_at ?? a.published_at ?? '') || 0;
    const latest = stamp(article) > stamp(previous) ? article : previous;
    const older = latest === article ? previous : article;
    map.set(key, { ...latest, ...(latest.source_check == null && older.source_check != null ? { source_check: older.source_check } : {}) });
  });
  return [...map.values()];
}