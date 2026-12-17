import { mergeOriginalArticles, originalArticleKey } from './news-article-identity';
import { SOURCES, type NewsArticle } from './news';
import { normalizeAngleHeadline, type StoredAngleVariant } from './news-angle-variants';
import { LOCATION_TEXT, MEDIA_NAMES, type SourceCheck, type SourceAssessment, assessmentFromIngress, organizeSourceReferences, sourceIdentity } from './news-page-credits';

/** Kind of source the article itself states. Ranks nothing: purely descriptive. */
export type AttributionKind = 'ntb' | 'intern' | 'ekstern' | 'blandet' | 'ikke-oppgitt' | 'ikke-avklart' | 'ikke-undersokt' | 'ikke-hentet' | 'ingen-kilde' | 'forfatter';
export type Attribution = { kind: AttributionKind; label: string; sub: string; names: string[]; evidence: string | null; basis: string; groupKey: string | null; sameTextKey?: string | null; publisher?: string; checked?: string; informationSources?: string[]; assessment?: SourceAssessment; originNames?: string[]; groupLabel?: string; compactLabel?: string };

const AGENCIES: [RegExp, string][] = [
  [/\bReuters\b/, 'Reuters'], [/\bAFP\b/, 'AFP'], [/\bAssociated Press\b/, 'AP (Associated Press)'], [/\bBloomberg\b/, 'Bloomberg'], [/\bdpa\b|\bDPA\b/, 'DPA'], [/\bRitzau\b/, 'Ritzau'], [/\bTT\b(?= )/, 'TT'],
];
const OTHER_MEDIA = ['iTromsø', 'Bergens Tidende', 'BT', 'Adresseavisen', 'Stavanger Aftenblad', 'Fædrelandsvennen', 'Nordlys', 'BBC', 'CNN', 'The Guardian', 'New York Times', 'Financial Times', 'Wall Street Journal', 'Washington Post', 'Politico', 'Bild', 'Le Monde', 'Der Spiegel', 'Al Jazeera', 'Axios', 'Sky News'];
const MEDIA = [...SOURCES.map(s => ({ id: s.id as string, name: s.name as string })), ...[...new Set([...OTHER_MEDIA, ...MEDIA_NAMES])].filter(n => !SOURCES.some(s => s.name === n) && !['NTB','Reuters','AFP','Associated Press','Bloomberg'].includes(n)).map(name => ({ id: `ext:${name.toLocaleLowerCase('nb-NO')}`, name }))]
  .sort((a, b) => b.name.length - a.name.length);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const mediaAlt = MEDIA.map(m => esc(m.name)).join('|');
const CREDIT = new RegExp(`(?:melder|ifølge|skriver|meldte|skrev|opplyser[^.]{0,80}? til|opplyste[^.]{0,80}? til|sier[^.]{0,80}? til|sa[^.]{0,80}? til|bekrefter[^.]{0,80}? (?:overfor|til)|overfor|erfarer)\\s+(${mediaAlt})(?![\\wæøå])`, 'g');
const OWN_ERFARER = new RegExp(`(?:^|[\\s(])(${mediaAlt}) (?:erfarer|kjenner til|har fått tilgang|har gått gjennom|har kartlagt)`, 'g');

function sentenceAround(text: string, index: number) {
  const start = Math.max(text.lastIndexOf('.', index) + 1, 0);
  const endDot = text.indexOf('.', index);
  return text.slice(start, endDot === -1 ? undefined : endDot + 1).trim().slice(0, 220);
}

/** Deterministic classification from the headline and RSS ingress we actually store. */
const fmt = (iso: string) => new Intl.DateTimeFormat('nb-NO', { timeZone: 'Europe/Oslo', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

/** Credits documented on the article page take precedence; RSS-ingress credits are kept as additional sources. */
type AttributionInput = Pick<NewsArticle, 'source_id' | 'headline' | 'summary'> & { source_check?: SourceCheck | null };
// Classifying an article parses its text, and every card does it for every article on every render. The result depends only on
// these four fields, so it is cached (bounded) and shared between requests that hit the same server instance.
const attributionCache = new Map<string, Attribution>();
export function classifyAttribution(article: AttributionInput): Attribution {
  const key = `${article.source_id}\u0000${article.headline}\u0000${article.summary ?? ''}\u0000${article.source_check ? JSON.stringify(article.source_check) : ''}`;
  const hit = attributionCache.get(key);
  if (hit) return hit;
  const result = classifyAttributionUncached(article);
  if (attributionCache.size >= 6000) attributionCache.clear();
  attributionCache.set(key, result);
  return result;
}
function classifyAttributionUncached(article: AttributionInput): Attribution {
  const check = article.source_check;
  const publisher = SOURCES.find(s => s.id === article.source_id)?.name ?? article.source_id;
  // Historical results stay visibly historical; do not turn an old category into a new conclusion.
  if (check && !check.assessment) {
    const old = classifyLegacyAttribution(article);
    return { ...old, groupKey: null, label: 'Tidligere vurdering', sub: old.label, basis: `${old.basis} ${check.recheck_error ? `Ny kontroll mislyktes: ${check.recheck_error}. Tidligere resultat er beholdt.` : 'Ny vurdering av opphav og kilder avventes.'}` };
  }
  const ingress = assessmentFromIngress(article.headline, article.summary ?? '');
  let assessment = check?.assessment ? {
    ...check.assessment,
    media: [...check.assessment.media, ...ingress.media.filter(x => !check.assessment?.media.some(y=>y.name===x.name && y.evidence===x.evidence))],
    reporting: [...check.assessment.reporting, ...ingress.reporting.filter(x => !check.assessment?.reporting.some(y=>y.name===x.name && y.evidence===x.evidence))],
    documents: [...check.assessment.documents, ...ingress.documents.filter(x => !check.assessment?.documents.some(y=>y.name===x.name && y.evidence===x.evidence))],
  } : ingress;
  const authored = assessment.journalists.length > 0;
  const origins = [...new Set(assessment.origin.map(x => x.name))];
  if (!origins.length && authored) origins.push(publisher);
  // A byline must explicitly name both organisations to document collaboration.
  if (origins.includes('NTB') && assessment.journalists.some(j => new RegExp(`\\b${publisher}\\b.*\\bog\\b.*NTB|NTB.*\\bog\\b.*\\b${publisher}\\b`, 'i').test(j.evidence))) origins.push(publisher);
  assessment = organizeSourceReferences(assessment, origins);
  const media = assessment.media;
  const names = [...new Set(media.map(x => x.name))];
  const ownReporting = assessment.reporting.filter(x => x.newsroom && origins.includes(x.newsroom));
  const sourceNames = origins.length ? [...new Set(origins)] : ['Uavklart'];
  const compactLabel = !origins.length ? 'Uavklart' : origins.length === 1 && origins[0] === publisher ? 'Egen sak' : origins.join(' + ');
  const evidence = assessment.origin[0]?.evidence ?? assessment.journalists[0]?.evidence ?? media[0]?.evidence ?? null;
  const groupKey = check?.assessment && assessment.coverage !== 'rss' && origins.length && assessment.textSignature ? `text:${assessment.textSignature}` : null;
  return { kind: origins.includes('NTB') ? 'ntb' : authored ? 'intern' : 'ikke-avklart', label: sourceNames.join(', '), sub: names.length ? `${names[0]}${names.length > 1 ? ` +${names.length - 1}` : ''}` : '', names, evidence,
    basis: assessment.coverage === 'rss' || !check ? 'Kun overskrift og ingress er undersøkt; opphav er ikke fastslått uten uttrykkelig kreditering.' : 'Tilgjengelig artikkeltekst er undersøkt. Manglende funn beviser ikke at eget arbeid mangler.',
    compactLabel, groupKey, sameTextKey: groupKey, ...(groupKey ? { groupLabel: 'Samsvar i tilgjengelig brødtekst' } : {}), publisher,
    ...(check ? { checked: `${fmt(check.checked_at)}${check.recheck_error ? `. Ny kontroll mislyktes: ${check.recheck_error}. Tidligere belegg er beholdt` : ''}` } : {}),
    assessment: { ...assessment, media, reporting: [...ownReporting, ...assessment.reporting.filter(x => !x.newsroom || !origins.includes(x.newsroom))] }, originNames: sourceNames, informationSources: assessment.documents.map(x => x.name) };
}

function classifyLegacyAttribution(article: Pick<NewsArticle, 'source_id' | 'headline' | 'summary'> & { source_check?: SourceCheck | null }): Attribution {
  const rss = classifyFromIngress(article);
  const check = article.source_check;
  const own = SOURCES.find(s => s.id === article.source_id);
  const publisher = own?.name ?? article.source_id;
  if (!check) return { ...rss, publisher, ...(article.summary ? {} : rss.kind === 'ikke-avklart' ? { kind: 'ikke-undersokt' as const, label: 'Ikke undersøkt', sub: 'Ikke kontrollert', basis: 'Verken ingress eller artikkelside er undersøkt ennå.' } : {}) };
  const checked = `Artikkelsiden kontrollert ${fmt(check.checked_at)}.`;
  const rssExtra = rss.kind === 'ikke-avklart' ? [] : rss.names.filter(n => n !== 'NTB' && n !== publisher);
  if (check.status === 'feilet') return rss.kind === 'ikke-avklart'
    ? { kind: 'ikke-hentet', label: 'Ikke hentet', sub: 'Artikkelen utilgjengelig', names: [], evidence: null, basis: 'Artikkelen kunne ikke hentes, og ingressen nevner ingen kilde.', groupKey: null, publisher, checked }
    : { ...rss, basis: `${rss.basis} Artikkelen kunne ikke hentes for kontroll.`, publisher, checked };
  const text = check.credits; const text_photo = check.photo_only_ntb;
  function classifyChecked(): Attribution {
  const ntb = text.find(c => c.role === 'ntb');
  const agencies = text.filter(c => c.role === 'byra');
  const media = text.filter(c => c.role === 'medium' && c.name.toLocaleLowerCase('nb-NO') !== publisher.toLocaleLowerCase('nb-NO') && c.location === 'brodtekst');
  const journalists = text.filter(c => c.role === 'journalist' && (c.location === 'byline' || c.location === 'rss-forfatter' || c.location === 'metadata' || c.location === 'strukturerte-data'));
  const external = [...agencies, ...media].map(c => c.name);
  const where = (c: { name: string; location: keyof typeof LOCATION_TEXT }) => `${c.name} er oppført i ${LOCATION_TEXT[c.location]}.`;
  const photo = text_photo ? ' NTB står bare i en fotokreditering, som kun dokumenterer bildet.' : '';
  if (ntb) {
    const others = [...external, ...rssExtra.filter(n => !external.includes(n)), ...journalists.map(j => j.name)];
    if (others.length) return { kind: 'blandet', label: journalists.length && !external.length ? 'NTB + forfatter' : `NTB + ${others.length}`, sub: others.join(', ').slice(0, 60), names: ['NTB', ...others], evidence: ntb.evidence, basis: `${where(ntb)} Publisert av ${publisher}.`, groupKey: 'ntb', publisher, checked };
    return { kind: 'ntb', label: 'NTB', sub: 'Nyhetsbyrå', names: ['NTB'], evidence: ntb.evidence, basis: `${where(ntb)} ${publisher} er publiserende medium, NTB er tekstleverandør.`, groupKey: 'ntb', publisher, checked };
  }
  const ext = [...external, ...rssExtra.filter(n => !external.includes(n))];
  if (ext.length) {
    const first = text.find(c => c.name === ext[0]);
    return { kind: 'ekstern', label: 'Ekstern', sub: ext.length > 1 ? `${ext[0]} +${ext.length - 1}` : ext[0]!, names: [...ext, ...journalists.map(j => j.name)], evidence: first?.evidence ?? rss.evidence, basis: (first ? where(first) : rss.basis) + photo, groupKey: `ext:${ext[0]!.toLocaleLowerCase('nb-NO')}`, publisher, checked };
  }
  // A named author documents who wrote it, not that the story rests on the newsroom's own reporting.
  if (rss.kind === 'intern') return { ...rss, publisher, checked };
  if (journalists.length) return { kind: 'forfatter', label: 'Forfatter', sub: journalists.map(j => j.name).join(', ').slice(0, 60), names: journalists.map(j => j.name), evidence: journalists[0]!.evidence, basis: `Navngitt forfatter i ${LOCATION_TEXT[journalists[0]!.location]}. Det viser hvem som skrev saken, ikke hvilke kilder den bygger på. Ingen byrå eller annen kilde er oppgitt.${photo}`, groupKey: null, publisher, checked };
  return { kind: 'ingen-kilde', label: 'Ingen kilde', sub: 'Ikke identifisert', names: [], evidence: null, basis: `Verken byline, kreditering, metadata eller tekst på artikkelsiden oppgir en kilde.${photo}`, groupKey: null, publisher, checked };
  }
  const info = text.filter(c => c.role === 'informasjon').map(c => c.name);
  const r = classifyChecked();
  return info.length ? { ...r, informationSources: [...new Set(info)] } : r;
}

function classifyFromIngress(article: Pick<NewsArticle, 'source_id' | 'headline' | 'summary'>): Attribution {
  const text = `${article.headline}. ${article.summary ?? ''}`;
  const own = SOURCES.find(s => s.id === article.source_id);
  const external = new Map<string, { name: string; evidence: string }>();
  let ntb: string | null = null, intern: string | null = null;
  const m = /\bNTB\b/.exec(text); if (m) ntb = sentenceAround(text, m.index);
  for (const [re, name] of AGENCIES) { const hit = re.exec(text); if (hit && !external.has(name)) external.set(name, { name, evidence: sentenceAround(text, hit.index) }); }
  for (const re of [CREDIT, OWN_ERFARER]) {
    re.lastIndex = 0;
    for (let hit = re.exec(text); hit; hit = re.exec(text)) {
      const name = hit[1]!; const media = MEDIA.find(x => x.name === name);
      if (!media) continue;
      if (media.id === article.source_id) intern ??= sentenceAround(text, hit.index);
      else if (!external.has(media.name)) external.set(media.name, { name: media.name, evidence: sentenceAround(text, hit.index) });
    }
  }
  const ext = [...external.values()];
  const basis = 'Vurdert ut fra overskrift og ingress i avisens åpne nyhetsstrøm (RSS). Byline og full artikkeltekst er ikke tilgjengelig for Synoptikon.';
  if (ntb && (intern || ext.length)) {
    const names = ['NTB', ...ext.map(e => e.name), ...(intern ? [own?.name ?? 'Egen redaksjon'] : [])];
    return { kind: 'blandet', label: intern ? 'NTB + egen' : `NTB + ${ext.length}`, sub: intern ? 'Byrå og egen redaksjon' : ext.map(e => e.name).join(', '), names, evidence: ntb, basis, groupKey: 'ntb' };
  }
  if (ntb) return { kind: 'ntb', label: 'NTB', sub: 'Nyhetsbyrå', names: ['NTB'], evidence: ntb, basis, groupKey: 'ntb' };
  if (ext.length) {
    const first = ext[0]!;
    return { kind: 'ekstern', label: 'Ekstern', sub: ext.length > 1 ? `${first.name} +${ext.length - 1}` : first.name, names: [...ext.map(e => e.name), ...(intern ? [own?.name ?? 'Egen redaksjon'] : [])], evidence: first.evidence, basis, groupKey: `ext:${first.name.toLocaleLowerCase('nb-NO')}` };
  }
  if (intern) return { kind: 'intern', label: 'Intern', sub: 'Egen redaksjon', names: [own?.name ?? article.source_id], evidence: intern, basis, groupKey: null };
  // Only an RSS ingress is available, so absence of a credit is never proof that the newspaper names no source.
  return { kind: 'ikke-avklart', label: 'Kun ingress', sub: 'Kun ingress undersøkt', names: [], evidence: null, basis: 'Ingen kildehenvisning i overskrift eller ingress. Vi har ikke tilgang til full artikkeltekst eller byline, så vi kan ikke si hva avisen selv oppgir.', groupKey: null };
}

const words = (s: string) => new Set(s.toLocaleLowerCase('nb-NO').split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 2));
export function headlineSimilarity(a: string, b: string) {
  const x = words(a), y = words(b); if (!x.size || !y.size) return 0;
  let shared = 0; for (const w of x) if (y.has(w)) shared++;
  return shared / (x.size + y.size - shared);
}

type Row = { article: NewsArticle };
const newer = (a: Row, b: Row) => Date.parse(b.article.published_at) - Date.parse(a.article.published_at) || a.article.source_id.localeCompare(b.article.source_id) || a.article.url.localeCompare(b.article.url);
const headlineKey = (r: Row) => r.article.headline.toLocaleLowerCase('nb-NO').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function ordered<T extends Row>(rows: T[]): T[] {
  const blocks = new Map<string, T[]>();
  for (const row of rows) { const key = headlineKey(row); blocks.set(key, [...(blocks.get(key) ?? []), row]); }
  return [...blocks.values()].map(g => g.sort(newer)).sort((a,b) => {
    const x = a[0], y = b[0]; return x && y ? newer(x,y) || headlineKey(x).localeCompare(headlineKey(y)) : 0;
  }).flat();
}

/** Greedy largest unique-newsroom origin groups precede references; ties use main-origin evidence then normalized ID. */
export function groupNewspaperRows<T extends Row>(rows: T[]): (T & { attribution: Attribution; groupKey: string | null; groupStart: boolean; groupEnd: boolean })[] {
  const originals=mergeOriginalArticles(rows.map(r=>r.article));
  const selected=new Map(originals.map(a=>[originalArticleKey(a),a]));
  const seen=new Set<string>();
  const tagged = rows.flatMap(r=>{const key=originalArticleKey(r.article);if(seen.has(key))return [];seen.add(key);return [{...r,article:selected.get(key)??r.article}];}).map(r => ({ ...r, attribution: classifyAttribution(r.article) }));
  const remaining = new Set(tagged);
  const groups: { key: string; label: string; rows: typeof tagged }[] = [];
  for (const kind of ['origin', 'ref'] as const) {
    while (true) {
      const candidates = new Map<string, { name: string; rows: typeof tagged; primary: number }>();
      for (const row of remaining) {
        const a = row.attribution;
        const observations = kind === 'origin' ? a.assessment?.origin ?? [] : a.assessment?.media ?? [];
        for (const id of new Set(observations.map(x => sourceIdentity(x.name)))) {
          const item = observations.find(x => sourceIdentity(x.name) === id);
          if (!item) continue;
          const candidate = candidates.get(id) ?? { name: item.name === 'Norsk Telegrambyrå' ? 'NTB' : item.name, rows: [], primary: 0 };
          candidate.rows.push(row);
          if (kind === 'origin' && sourceIdentity(a.assessment?.origin[0]?.name ?? '') === id) candidate.primary++;
          candidates.set(id, candidate);
        }
      }
      const best = [...candidates.entries()].filter(([,g]) => new Set(g.rows.map(r => r.article.source_id)).size >= 2)
        .sort(([idA,a],[idB,b]) => new Set(b.rows.map(r=>r.article.source_id)).size - new Set(a.rows.map(r=>r.article.source_id)).size || b.primary-a.primary || idA.localeCompare(idB))[0];
      if (!best) break;
      const [,g] = best;
      groups.push({ key: `${kind}:${g.name}`, label: kind === 'origin' ? g.name : `Viser til ${g.name}`, rows: ordered(g.rows) });
      g.rows.forEach(r => remaining.delete(r));
    }
  }
  const out: (T & { attribution: Attribution; groupKey: string | null; groupStart: boolean; groupEnd: boolean })[] = [];
  for (const g of groups) g.rows.forEach((r,i) => out.push({ ...r, attribution: { ...r.attribution, groupKey: g.key, groupLabel: g.label }, groupKey: g.key, groupStart: i === 0, groupEnd: i === g.rows.length-1 }));
  for (const r of ordered([...remaining])) out.push({ ...r, groupKey: null, groupStart: true, groupEnd: true });
  return out;
}

/** Compact selection never recomputes groups or counts. */
export function hiddenGroupRows<T extends { groupKey: string | null; attribution: Attribution }>(all: T[], visible: T[]) {
  const visibleKeys = new Set(visible.flatMap(r => r.groupKey ? [r.groupKey] : []));
  return [...visibleKeys].flatMap(key => {
    const hidden = all.filter(r => r.groupKey === key).length - visible.filter(r => r.groupKey === key).length;
    const label = all.find(r => r.groupKey === key)?.attribution.groupLabel;
    return hidden > 0 && label ? [{ key, label, hidden }] : [];
  });
}

export { dedupeRepeats } from './news-page-credits';

/** Shared presentation normalization used by ingestion, compact cards and archive. */
export function normalizeHeadline(h: string) {
  return normalizeAngleHeadline(h);
}

type GroupedRow = { article: NewsArticle; groupKey: string | null; attribution: Attribution };
export type CompactEntry<T extends GroupedRow> = { key: string; lead: T; members: T[]; groupKey: string | null; label: string | null; background: boolean };

/** One documented origin + one normalized headline is one angle. Stored, evidence-backed splits
 * subdivide that base angle; unavailable body text never prevents a shared headline angle. */
export function compactEntries<T extends GroupedRow>(rows: T[], background = false, angleVariants: StoredAngleVariant[] = []): CompactEntry<T>[] {
  const out: CompactEntry<T>[] = []; const byKey = new Map<string, CompactEntry<T>>();
  const storedByUrl = new Map(angleVariants.flatMap(variant => variant.article_urls.map(url => [url, variant.id] as const)));
  const seenOriginals=new Set<string>();
  for (const row of rows) {
    const identity=originalArticleKey(row.article);
    if(seenOriginals.has(identity))continue;
    seenOriginals.add(identity);
    const origin = row.groupKey?.replace(/^background:/, '') ?? '';
    const stored = storedByUrl.get(row.article.url);
    const presentation = stored ?? `headline:${normalizeAngleHeadline(row.article.headline)}`;
    const key = origin.startsWith('origin:') ? `${row.groupKey}|${presentation}` : `row:${row.article.url}`;
    const found = byKey.get(key);
    if (found) { found.members.push(row); continue; }
    const entry = { key, lead: row, members: [row], groupKey: row.groupKey, label: origin.startsWith('origin:') ? row.attribution.groupLabel ?? null : null, background };
    byKey.set(key, entry); out.push(entry);
  }
  return out;
}

/** Count hidden angle variants, not individual publications of an already visible angle. */
export function hiddenAngleGroups<T extends GroupedRow>(all: CompactEntry<T>[], visible: CompactEntry<T>[]) {
  const visibleEntries = new Set(visible.map(entry => entry.key));
  const visibleGroups = new Set(visible.flatMap(entry => entry.groupKey ? [entry.groupKey] : []));
  return [...visibleGroups].flatMap(groupKey => {
    const hidden = all.filter(entry => entry.groupKey === groupKey && !visibleEntries.has(entry.key)).length;
    const label = all.find(entry => entry.groupKey === groupKey)?.label;
    return hidden > 0 && label ? [{ key: groupKey, label, hidden }] : [];
  });
}

/** Compact picks distinct current wordings first (stable order), then background, keeping the original order on screen. */
export function selectCompactEntries<T extends GroupedRow>(entries: CompactEntry<T>[], limit: number) {
  const pick = new Set<CompactEntry<T>>();
  for (const e of entries) if (pick.size < limit && !e.background) pick.add(e);
  for (const e of entries) if (pick.size < limit) pick.add(e);
  return entries.filter(e => pick.has(e));
}

/** Public origin evidence names only the field, never a person or raw author metadata. */
export function publicCreditEvidence(a: Pick<Attribution, 'assessment' | 'label' | 'kind' | 'evidence'>): string | null {
  const origin = a.assessment?.origin ?? [];
  if (origin.length) {
    const locations = [...new Set(origin.map(o => o.location === 'rss-ingress' ? 'RSS-ingressen' : LOCATION_TEXT[o.location] ?? 'ukjent felt'))];
    return `Funnet i ${locations.join(' og ')}`;
  }
  if (a.assessment?.journalists.length) {
    const locations = [...new Set(a.assessment.journalists.map(o => o.location === 'rss-ingress' ? 'RSS-ingressen' : LOCATION_TEXT[o.location] ?? 'ukjent felt'))];
    return `Funnet i ${locations.join(' og ')}`;
  }
  const media = a.assessment?.media[0];
  if (media) return media.evidence;
  return !a.assessment && (a.kind === 'ntb' || a.kind === 'blandet') ? 'Krediteringsfeltet er ukjent for denne eldre vurderingen' : null;
}

export function articleAccess(a: Pick<Attribution, 'assessment'>): string {
  const detail = a.assessment;
  if (!detail) return 'Artikkeltilgangen er ukjent for denne eldre vurderingen';
  if (detail.coverage === 'rss') return 'Bare overskrift og ingress fra RSS er tilgjengelige';
  if (detail.textChars === 0 || detail.coverage === 'metadata-only') return 'Brødtekst utilgjengelig';
  return detail.truncated ? 'Brødtekst delvis hentet; artikkelsiden ble avkortet' : 'Brødtekst hentet som artikkelutdrag';
}
/** Opphav label: «Egen sak» for documented own origin, agency names, every documented origin when mixed, else «Uavklart». */
export function originLabel(a: Pick<Attribution, 'originNames' | 'publisher' | 'kind' | 'assessment'>) {
  const names = (a.originNames ?? []).filter(n => n !== 'Uavklart');
  if (!names.length) return !a.assessment && a.kind === 'ntb' ? 'NTB' : 'Uavklart';
  return names.map(n => n === a.publisher ? 'Egen sak' : n).join(' + ');
}
