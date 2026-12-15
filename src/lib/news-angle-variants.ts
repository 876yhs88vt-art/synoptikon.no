import { mergeOriginalArticles } from './news-article-identity';
export type AngleTone = 'Nøktern' | 'Kritisk' | 'Klikkagn' | 'Optimistisk';

export type AngleVariantArticle = {
  original_id?: string | null;
  observed_at?: string | null;
  id?: string;
  url?: string;
  source: string;
  headline: string;
  summary: string;
  article_excerpt?: string;
  origin?: string[];
  tone?: string | null;
  text_basis?: 'overskrift_og_ingress' | 'artikkelutdrag';
};

export type AngleGroup = {
  group_id: string;
  article_ids: string[];
  article_urls: string[];
  media: string[];
  origin: string[];
  credits: { article_id: string; medium: string; origin: string[] }[];
  headline: string;
  evidence: { article_id: string; medium: string; headline: string; ingress: string; text_basis: string; article_excerpt?: string }[];
  difference_evidence: string | null;
};

/** Public cards need only membership and presentation. Difference evidence stays on the server. */
export type StoredAngleVariant = {
  id: string;
  article_urls: string[];
  origin: string[];
  headline: string;
  difference_evidence?: string | null;
};

/** Normalize presentation without discarding words, numbers or meaning-bearing symbols. */
export function normalizeAngleHeadline(headline: string) {
  return headline.normalize('NFKC')
    .replace(/[«»“”„‟"‘’‚‛`´]/g, '')
    .replace(/[‐‑‒–—―−]/g, '-')
    .replace(/\u00AD/g, '')
    .replace(/[.,;:!?]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('nb-NO');
}

const canonicalOrigin = (name: string) => /^norsk telegrambyrå$/i.test(name.trim()) ? 'NTB' : name.trim();

/** NTB remains the common origin when an article documents a composite agency credit. */
export function angleOriginKey(article: Pick<AngleVariantArticle, 'id' | 'url' | 'source' | 'origin'>) {
  const origins = [...new Set((article.origin ?? []).map(canonicalOrigin).filter(Boolean))];
  if (origins.includes('NTB')) return 'origin:NTB';
  if (origins.length) return `origin:${origins.sort((a, b) => a.localeCompare(b, 'nb-NO')).join('+')}`;
  return `article:${article.id ?? article.url ?? article.source}`;
}

export function anglePresentationKey(article: AngleVariantArticle) {
  return `${angleOriginKey(article)}:${normalizeAngleHeadline(article.headline)}`;
}

/** Build deterministic variants first. selectedIds seeds the three-hour comparison, while matching
 * older current publications remain members of the selected variant rather than becoming background. */
export function buildAngleGroups(articles: AngleVariantArticle[], selectedIds?: Set<string>): AngleGroup[] {
  const blocks = new Map<string, AngleVariantArticle[]>();
  for (const article of mergeOriginalArticles(articles)) {
    const key = anglePresentationKey(article);
    blocks.set(key, [...(blocks.get(key) ?? []), article]);
  }
  const groups: AngleGroup[] = [];
  for (const members of blocks.values()) {
    if (selectedIds && !members.some(article => article.id && selectedIds.has(article.id))) continue;
    const index = groups.length + 1;
    const ids = members.flatMap(article => article.id ? [article.id] : []);
    const origins = [...new Set(members.flatMap(article => (article.origin ?? []).map(canonicalOrigin)).filter(Boolean))];
    groups.push({
      group_id: `v${index}`,
      article_ids: ids,
      article_urls: members.flatMap(article => article.url ? [article.url] : []),
      media: members.map(article => article.source),
      origin: origins,
      credits: members.flatMap(article => article.id ? [{ article_id: article.id, medium: article.source, origin: article.origin ?? [] }] : []),
      headline: members[0]?.headline ?? '',
      evidence: members.flatMap(article => article.id ? [{ article_id: article.id, medium: article.source, headline: article.headline, ingress: article.summary, text_basis: article.text_basis ?? 'overskrift_og_ingress', article_excerpt: article.article_excerpt ?? '' }] : []),
      difference_evidence: null,
    });
  }
  return groups;
}

export function toStoredAngleVariants(groups: AngleGroup[]): StoredAngleVariant[] {
  return groups.map(group => ({
    id: group.group_id,
    article_urls: group.article_urls,
    origin: group.origin,
    headline: group.headline,
    difference_evidence: group.difference_evidence,
  }));
}

/** Identical evidence cannot support conflicting public tone labels. Disagreement is shown conservatively. */
export function sharedAngleTone(tones: (string | null | undefined)[]): AngleTone | null {
  const present = [...new Set(tones.filter((tone): tone is AngleTone => tone === 'Nøktern' || tone === 'Kritisk' || tone === 'Klikkagn' || tone === 'Optimistisk'))];
  if (!present.length) return null;
  return present.length === 1 ? present[0] ?? null : 'Nøktern';
}

const mediaList = (media: string[]) => media.length < 2 ? media[0] ?? '' : `${media.slice(0, -1).join(', ')} og ${media.at(-1)}`;

/** Safe comparison made only from group data when Gemini's media/group links fail validation. */
export function fallbackAngleSummary(groups: AngleGroup[]) {
  if (groups.length < 2) return null;
  const sentences = groups.slice(0, 3).map(group => {
    const label = group.origin.includes('NTB') ? 'NTB-overskriften' : 'Overskriften';
    const headline = group.headline.length > 42 ? `${group.headline.slice(0, 41).trimEnd()}…` : group.headline;
    return `${label} hos ${mediaList(group.media)} er «${headline}».`;
  });
  const summary = sentences.join(' ');
  return summary.length <= 240 ? summary : null;
}
