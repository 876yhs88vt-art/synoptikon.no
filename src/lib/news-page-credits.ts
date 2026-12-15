import { SOURCES } from './news';
// Client-safe: extracts documented credits from an original article's HTML (workerd has no DOM, so regex).
export type CreditLocation = 'rss-forfatter' | 'byline' | 'metadata' | 'strukturerte-data' | 'avslutning' | 'brodtekst';
export type PageCredit = { name: string; role: 'ntb' | 'byra' | 'medium' | 'journalist' | 'informasjon'; location: CreditLocation; evidence: string };
export type SourceCheck = { status: 'funnet' | 'ingen' | 'feilet'; checked_at: string; url: string; credits: PageCredit[]; photo_only_ntb?: boolean; message?: string; recheck_error?: string; recheck_at?: string; assessment?: SourceAssessment };

export const MEDIA_NAMES = [...SOURCES.map(x => x.name as string), 'Reuters', 'AFP', 'Associated Press', 'Bloomberg', 'NTB', 'TT', 'DPA', 'Ritzau', 'Fiskeribladet', 'iTromsø', 'Bergens Tidende', 'Adresseavisen', 'Stavanger Aftenblad', 'Fædrelandsvennen', 'Nordlys', 'Avisa Nordland', 'Sunnmørsposten', 'Kyst og Fjord', 'Financial Times', 'The Guardian', 'BBC', 'CNN', 'The New York Times', 'New York Times', 'Wall Street Journal', 'The Wall Street Journal', 'Washington Post', 'The Washington Post', 'Politico', 'Bild', 'Le Monde', 'Der Spiegel', 'Al Jazeera', 'Axios', 'Sky News', 'Vatican News', 'Electrek', 'The Times', 'The Telegraph', 'Dagens Nyheter', 'Aftonbladet', 'Expressen', 'Svenska Dagbladet', 'Kyiv Independent', 'Haaretz', 'Times of Israel', 'Fox News', 'CBS', 'NBC', 'ABC News', 'Mediazona', 'Meduza'].sort((a, b) => b.length - a.length);
const MEDIA_ALT = MEDIA_NAMES.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
const AGENCY: [RegExp, string][] = [[/^(?:ntb|norsk telegrambyrå)$/i, 'NTB'], [/^reuters$/i, 'Reuters'], [/^afp$/i, 'AFP'], [/^(?:associated press|ap associated press)$/i, 'AP (Associated Press)'], [/^bloomberg$/i, 'Bloomberg'], [/^dpa$/i, 'DPA'], [/^ritzau$/i, 'Ritzau'], [/^tt$/i, 'TT']];
const decode = (s: string) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&copy;/g, '©').replace(/&#169;/g, '©').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
const strip = (s: string) => decode(s.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const short = (s: string) => s.slice(0, 160);

const ROLE_WORDS = /\b(?:journalist|reporter|fotograf|kommentator|kommentar|redaktør|journalister|skribent)\b/gi;
const JUNK = /\b(?:tips oss|del|til toppen|null|undefined|følg|abonner|logg inn)\b/i;
/** "Kari Kari" or "NTB NTB NTB" (repeated responsive markup) collapses to one name. */
function collapseRepeat(name: string) {
  const w = name.split(/\s+/);
  for (let k = 1; k <= w.length / 2; k++) if (w.length % k === 0 && w.every((x, i) => x === w[i % k])) return w.slice(0, k).join(' ');
  return name;
}
export function sourceIdentity(name: string): string {
  const trimmed = name.trim();
  const agency = AGENCY.find(([re]) => re.test(trimmed.replace(/[()]/g, '')));
  const canonical = agency?.[1] ?? trimmed.replace(/^The New York Times$/i, 'New York Times');
  return canonical.toLocaleLowerCase('nb-NO');
}

function classifyName(raw: string, location: CreditLocation, evidence: string): PageCredit[] {
  // Photo-credit scope extends across slash-separated photographers and agencies.
  raw = raw.replace(/(?:foto|bilde|photo|illustrasjon|grafikk|video)\s*:[^,;]*/gi, '');
  return raw.replace(/^(?:av|tekst|by)\s*:?\s*/i, '').split(/\s*(?:,|\bog\b|\band\b|&|\/|\||;)\s*/i).flatMap(part => {
    if (/^\s*(?:foto|bilde|photo|illustrasjon|grafikk|video)\b/i.test(part)) return [];
    const name = collapseRepeat(part.replace(/\s+(?:null|undefined)$/i, '').replace(/[()©]/g, '').replace(ROLE_WORDS, '').replace(/\s+/g, ' ').trim());
    if (name.length < 2 || name.length > 60 || JUNK.test(name)) return [];
    if (/^AP$/i.test(name)) return []; // Ambiguous initials are not evidence of Associated Press.
    const staff = /^(NTB|Reuters|AFP|TT|DPA|Ritzau|Bloomberg|Associated Press)\s*[-–—]\s*(.+)$/i.exec(name);
    if (staff?.[1] && staff[2]) return [...classifyName(staff[1], location, evidence), ...classifyName(staff[2], location, evidence)];
    const agency = AGENCY.find(([re]) => re.test(name));
    if (agency) return [{ name: agency[1], role: agency[1] === 'NTB' ? 'ntb' : 'byra', location, evidence: short(evidence) } as PageCredit];
    const medium = MEDIA_NAMES.find(n => n.toLocaleLowerCase('nb-NO') === name.toLocaleLowerCase('nb-NO'));
    if (medium) return [{ name: medium, role: 'medium', location, evidence: short(evidence) } as PageCredit];
    if (/\b(?:AS|ASA|redaksjon|nyheter|desk)\b/i.test(name)) return [{ name, role: 'medium', location, evidence: short(evidence) } as PageCredit];
    // A journalist name: 2–5 capitalised words.
    const words = name.split(' ');
    if (words.length >= 2 && words.length <= 5 && words.every(x => /^[\p{Lu}][\p{L}'’.-]*$/u.test(x) || /^(?:von|van|de|af|la|le)$/.test(x))) return [{ name, role: 'journalist', location, evidence: short(evidence) } as PageCredit];
    return words.length === 1 && /^[\p{Lu}]/u.test(name) ? [{ name, role: 'medium', location, evidence: short(evidence) } as PageCredit] : [];
  });
}

/** Complete <article> elements, respecting nesting (pages nest teaser <article>s inside the main one). */
function outerArticles(html: string) {
  const out: string[] = []; let depth = 0, start = -1;
  for (const m of html.matchAll(/<(\/?)article\b[^>]*>/gi)) {
    if (!m[1]) { if (depth++ === 0) start = m.index!; }
    else if (depth > 0 && --depth === 0) out.push(html.slice(start, m.index! + m[0].length));
  }
  if (depth > 0 && start >= 0) out.push(html.slice(start));
  return out;
}
/** Photo credits ("Foto: NTB", image alt/src) document only the image and are excluded from text credits. */
export function extractPageCredits(html: string, url: string, checkedAt = new Date().toISOString()): SourceCheck {
  const credits: PageCredit[] = [];
  const add = (c: PageCredit[]) => { for (const x of c) { const i = credits.findIndex(y => y.name === x.name && y.role === x.role); if (i < 0) credits.push(x); else if (['byline','avslutning'].includes(x.location) && !['byline','avslutning'].includes(credits[i]!.location)) credits[i] = x; } };
  const art = outerArticles(html).sort((a, b) => b.length - a.length)[0] ?? /<main\b[^>]*>[\s\S]*?<\/main>/i.exec(html)?.[0] ?? '';
  const head = html.slice(0, html.search(/<body[\s>]/i) > 0 ? html.search(/<body[\s>]/i) : 20000);
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    if (!/(?:property|name)=["'](?:article:author|author|dc\.creator)["']/i.test(m[0])) continue;
    const c = /content=["']([^"']+)["']/i.exec(m[0]); if (c && !/^https?:/.test(c[1]!)) add(classifyName(decode(c[1]!), 'metadata', `Metadata: forfatter «${decode(c[1]!)}»`));
  }
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const walk = (v: unknown): void => { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') { const o = v as Record<string, unknown>; const types = Array.isArray(o['@type']) ? o['@type'] : [o['@type']]; const a = types.some(t => typeof t === 'string' && /(?:NewsArticle|Article|ReportageNewsArticle)$/.test(t)) ? (o['author'] ?? o['creator']) : null; for (const x of (Array.isArray(a) ? a : a ? [a] : []).flat(3) as unknown[]) { const n = typeof x === 'string' ? x : (x as { name?: unknown })?.name; if (typeof n === 'string') add(classifyName(n, 'strukturerte-data', `Strukturerte data: forfatter ${n}`)); } for (const [k, child] of Object.entries(o)) if (k !== 'author' && k !== 'creator' && child && typeof child === 'object') walk(child); } };
      walk(JSON.parse(m[1]!));
    } catch { /* malformed JSON-LD is ignored */ }
  }
  // Byline elements: class/itemprop author or byline, but not byline-date.
  for (const m of (art || html).matchAll(/<(span|div|p|address|a|button)[^>]+(?:class=["'][^"']*\b(?:byline|author|forfatter)(?![-_]?(?:date|time|image|img|avatar))[^"']*["']|itemprop=["']author["']|rel=["']author["'])[^>]*>([\s\S]{0,1600}?)<\/\1>/gi)) {
    const t = strip(m[2]!); if (t && t.length < 120) add(classifyName(t, 'byline', `Byline: ${dedupeRepeats(t)}`));
  }
  // Article body: the longest <article> (pages also wrap teasers in <article>); captions and photo credits removed.
  const bodyHtml = art.replace(/<figcaption[\s\S]*?<\/figcaption>/gi, ' ').replace(/<img[^>]*>/gi, ' ');
  const body = strip(bodyHtml).replace(/\b(?:Foto|Bilde|Photo|Illustrasjon)\s*:\s*[^.()]{0,80}/gi, ' ');
  const tail = body.slice(-200);
  const end = /(?:\(\s*©?\s*(NTB|Reuters|AFP|AP|DPA|Ritzau)\s*\)|©\s*(NTB|Reuters|AFP|AP)\b)/i.exec(tail);
  if (end) add(classifyName(end[1] ?? end[2]!, 'avslutning', `Avslutning: «${end[0].trim()}»`));
  const ev = (i: number) => `Brødtekst: «…${body.slice(Math.max(0, i - 60), i + 60)}…»`;
  // Quotes given "til NTB" or "etter hva NTB kjenner til" show NTB produced the text.
  for (const m of body.matchAll(/\b(?:sier|sa|opplyser|opplyste|forteller|fortalte|bekrefter|skriver)\b[^.]{0,80}?\btil NTB\b|\b(?:[Ee]tter hva|[Ii]følge det) NTB (?:kjenner til|erfarer)/g)) add([{ name: 'NTB', role: 'ntb', location: 'brodtekst', evidence: short(ev(m.index ?? 0)) }]);
  // Credited media vs. information sources (police, a report, an interviewee) are kept apart.
  for (const m of body.matchAll(new RegExp(`\\b(?:ifølge|skriver|melder|meldte|skrev|opplyser til|sier til|sa til|forteller til|bekrefter overfor)\\s+(${MEDIA_ALT})(?![\\p{L}\\p{N}])`, 'gu'))) {
    const name = m[1]!; const agency = AGENCY.find(([re]) => re.test(name));
    add([{ name: agency ? agency[1] : name, role: agency ? (agency[1] === 'NTB' ? 'ntb' : 'byra') : 'medium', location: 'brodtekst', evidence: short(ev(m.index ?? 0)) }]);
  }
  for (const m of body.matchAll(/\bifølge\s+((?:politiet|påtalemyndigheten|rapporten|dommen|tingretten|lagmannsretten|Lovdata|Brønnøysundregistrene|SSB|Statistisk sentralbyrå|Folkehelseinstituttet|meldingen|pressemeldingen|kunngjøringen|kjennelsen|tiltalen|Proff|proff)\b|(?:en|et)\s+[\p{Ll}]+(?:\s+(?:fra|i)\s+[\p{Lu}][\p{L}]+)?)/gu)) {
    const name = m[1]!.replace(/^proff$/, 'Proff'); add([{ name, role: 'informasjon', location: 'brodtekst', evidence: short(ev(m.index ?? 0)) }]);
  }
  const order: CreditLocation[] = ['rss-forfatter', 'byline', 'avslutning', 'metadata', 'strukturerte-data', 'brodtekst'];
  credits.sort((a, b) => order.indexOf(a.location) - order.indexOf(b.location));
  const textNtb = credits.some(c => c.role === 'ntb');
  const photoNtb = !textNtb && /(?:Foto|Bilde|Photo)\s*:[^<]{0,80}\bNTB\b|<figcaption[\s\S]{0,400}?\bNTB\b/i.test(html);
  return { status: credits.length ? 'funnet' : 'ingen', checked_at: checkedAt, url, credits, assessment: assessSources(credits, bodyHtml, html.length >= 1_500_000, undefined, publisherFor(url)), ...(photoNtb ? { photo_only_ntb: true } : {}) };
}

export const LOCATION_TEXT: Record<CreditLocation, string> = { 'rss-forfatter': 'forfatterfeltet i avisens nyhetsstrøm', byline: 'artikkelens byline', avslutning: 'artikkelens avsluttende kreditering', metadata: 'artikkelens metadata om forfatter', 'strukturerte-data': 'artikkelens strukturerte forfatterdata', brodtekst: 'artikkelteksten' };

/** RSS author / dc:creator credits use exactly the same organisation/person rules as page bylines. */
export function creditsFromRss(names: string[], url: string, checkedAt = new Date().toISOString()): SourceCheck | null {
  const credits = names.flatMap(n => classifyName(n, 'rss-forfatter', `Forfatterfelt: ${n}`));
  return credits.some(c => c.role === 'ntb' || c.role === 'byra') ? { status: 'funnet', checked_at: checkedAt, url, credits, assessment: assessSources(credits, '', false, 'rss') } : null;
}


/** Versioned observations: body references never determine text origin. */
export type SourceObservation = { id?: string; url?: string; name: string; evidence: string; location: CreditLocation | 'rss-ingress'; newsroom?: string; relation?: 'knowledge' | 'statement' | 'citation' };
export type SourceAssessment = {
  version: 2 | 3 | 4;
  publisher?: string;
  mainOriginId?: string;
  origin: SourceObservation[];
  journalists: SourceObservation[];
  media: SourceObservation[];
  reporting: SourceObservation[];
  documents: SourceObservation[];
  people: SourceObservation[];
  coverage: 'article-excerpt' | 'rss' | 'metadata-only';
  textChars: number;
  truncated: boolean;
  textSignature?: string;
};
const observation = (c: PageCredit): SourceObservation => ({ id: sourceIdentity(c.name), name: c.name, evidence: c.evidence, location: c.location });
export function assessSources(credits: PageCredit[], bodyHtml: string, truncated = false, coverage?: 'rss', publisher?: string): SourceAssessment {
  // Related stories, navigation and captions cannot document this article's sources.
  const clean = bodyHtml.replace(/^<article\b[^>]*>/i, '').replace(/<\/article>\s*$/i, '').replace(/<(nav|aside|figure|figcaption)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<article\b[\s\S]*?<\/article>/gi, ' ')
    .replace(/<(div|section)[^>]*class=["'][^"']*(?:related|recommended|teaser|les-ogs)[^"']*["'][^>]*>[\s\S]*?<\/\1>/gi, ' ');
  const paragraphHtml = [...clean.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map(m => m[1] ?? '');
  const paragraphs = paragraphHtml.map(strip).map(t => t.replace(/^(?:Foto|Video|Illustrasjon)\s*:[^.]+(?:\.|$)/i, '').trim()).filter(Boolean);
  const links = paragraphHtml.flatMap(p => [...p.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)].map(m => ({ href: decode(m[1] ?? ''), text: strip(m[2] ?? ''), paragraph: strip(p) })));
  const text = paragraphs.join(' ');
  const direct = credits.filter(c => c.location !== 'brodtekst' && c.role !== 'informasjon' && !(c.role === 'medium' && ['metadata', 'strukturerte-data'].includes(c.location) && /\b(?:AS|ASA)\b/.test(c.name)));
  const journalists = direct.filter(c => c.role === 'journalist').map(c => {
    const agencies = direct.filter(a => (a.role === 'ntb' || a.role === 'byra') && a.evidence === c.evidence);
    const agency = agencies.length === 1 ? agencies[0] : undefined;
    const escape = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const affiliated = agency && new RegExp(`${escape(agency.name)}\\s*[-–/]\\s*${escape(c.name)}|${escape(c.name)}\\s*/\\s*${escape(agency.name)}`, 'iu').test(c.evidence);
    return { ...observation(c), ...(affiliated && agency ? { newsroom: agency.name } : {}) };
  });
  const origin = direct.filter(c => c.role === 'ntb' || c.role === 'byra' || c.role === 'medium').map(observation);
  if (!origin.length && journalists.length && publisher) { const author = journalists[0]; if (author) origin.push({ ...author, name: publisher }); }
  const media: SourceObservation[] = [], reporting: SourceObservation[] = [], documents: SourceObservation[] = [], people: SourceObservation[] = [];
  const add = (list: SourceObservation[], item: SourceObservation) => { if (!list.some(x => x.name === item.name && x.evidence === item.evidence && x.relation === item.relation)) list.push(item); };
  for (const p of paragraphs) {
    for (const sentence of p.split(/(?<=[.!?])\s+(?=[\p{Lu}])/u)) {
      if (/^(?:les også|se også)/i.test(sentence)) continue;
      if (/få mer innhold|google-søk|abonner|logg inn/i.test(sentence)) continue;
      const evidence = sentence.slice(0, 360);
      const located = (name: string): SourceObservation => {
        const link = links.find(l => l.paragraph.includes(sentence) && sourceIdentity(l.text) === sourceIdentity(name));
        return { id: sourceIdentity(name), name, evidence, location: 'brodtekst', ...(link ? { url: link.href } : {}) };
      };
      for (const m of sentence.matchAll(new RegExp(`(?:ifølge|etter hva|etter det|ifølge det|sammen med|fra|skriver|melder|meldte|skrev)\\s+(${MEDIA_ALT})(?![\\p{L}\\p{N}])|(?:sier|sa|forteller|bekrefter|opplyser|skriver|skrev)[^.!?]{0,120}?(?:til|overfor)\\s+(${MEDIA_ALT})(?![\\p{L}\\p{N}])`, 'giu'))) {
        const name = m[1] ?? m[2]; if (!name || /(?:også|allerede|tidligere) (?:har )?(?:omtalt|skrevet om|dekket)/i.test(sentence)) continue;
        const relation = m[2] ? 'statement' : /^(?:etter hva|etter det|ifølge det)/i.test(m[0]) ? 'knowledge' : 'citation';
        add(media, { ...located(name), relation });
      }
      for (const m of sentence.matchAll(new RegExp(`(${MEDIA_ALT})(?![\\p{L}\\p{N}])\\s+(?:erfarer|kjenner til|har fått tilgang|har gått gjennom|har kartlagt)`, 'giu'))) if (m[1]) add(media, { ...located(m[1]), relation: 'knowledge' });
      // Named producers of a calculation/report are sources even when the verb follows the name.
      for (const m of sentence.matchAll(new RegExp(`(${MEDIA_ALT})(?![\\p{L}\\p{N}])[^.!?]{0,160}?(?:har funnet|beregner|anslår|mener[^.!?]{0,40}identifisert)`, 'gu'))) {
        if (m[1]) add(media, { ...located(m[1]), relation: 'citation' });
      }
      for (const m of sentence.matchAll(/([\p{Lu}][\p{L}'’.-]+ [\p{Lu}][\p{L}'’.-]+),[^.!?]{0,120}?(?:mener|sier|forklarer|opplyser)/gu)) {
        if (m[1]) add(people, located(m[1]));
      }
      // A coordinated attribution also applies to the subsequent named media.
      if (media.some(x => x.evidence === evidence)) for (const m of sentence.matchAll(new RegExp(`(?:og|,)\\s+(${MEDIA_ALT})(?![\\p{L}\\p{N}])`, 'gu'))) if (m[1]) add(media, { ...located(m[1]), relation: 'citation' });
      for (const m of sentence.matchAll(new RegExp(`(?:sier|sa|skriver|skrev|opplyser|forteller|bekrefter)[^.!?]{0,160}?\\b(?:til|overfor)\\s+(${MEDIA_ALT})(?![\\p{L}\\p{N}])`, 'giu'))) {
        const newsroom = m[1]; if (newsroom) add(reporting, { ...located(/e-post/i.test(sentence) ? `E-post til ${newsroom}` : `Direkte uttalelse til ${newsroom}`), newsroom });
      }
      for (const m of sentence.matchAll(/\b(?:Brønnøysundregistrene|Proff|Lovdata|Rosstat|SSB|Statistisk sentralbyrå|kunngjøring(?:en)?|pressemelding(?:en)?|rapport(?:en)?|kjennelse(?:n)?|tingrettens kjennelse|politiet)\b/giu)) {
        if (m[0] && (m[0].toLocaleLowerCase('nb-NO') !== 'politiet' || /(?:ifølge|melder|opplyser|fra)\s+politiet|politiet\s+(?:opplyser|melder|sier)/i.test(sentence)) && /(?:ifølge|viser til|fremgår|kunngjøring|rapport|pressemelding|registreringer fra)/i.test(sentence)) add(documents, located(/^proff$/i.test(m[0]) ? 'Proff' : m[0]));
      }
    }
  }
  // A sufficiently long available text is a concrete equality witness, not an NTB-byline assumption.
  const normalized = text.toLocaleLowerCase('nb-NO').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return organizeSourceReferences({ version: 4, ...(publisher ? { publisher } : {}), ...(origin[0] ? { mainOriginId: sourceIdentity(origin[0].name) } : {}), origin, journalists, media, reporting, documents, people, coverage: coverage ?? (text ? 'article-excerpt' : 'metadata-only'), textChars: text.length, truncated, ...(normalized.length >= 600 && normalized.length <= 20000 && !truncated ? { textSignature: normalized } : {}) });
}

/** Move only documented own-gathering functions, never every reference with the same name. */
export function organizeSourceReferences(assessment: SourceAssessment, origins = assessment.origin.map(x => x.name)): SourceAssessment {
  const canonical = (name: string) => AGENCY.find(([re]) => re.test(name.replace(/[()]/g, '')))?.[1] ?? name.toLocaleLowerCase('nb-NO');
  const matchingOrigin = (name: string) => origins.find(origin => canonical(origin) === canonical(name));
  const reporting = assessment.reporting.map(item => {
    const origin = item.newsroom ? matchingOrigin(item.newsroom) : undefined;
    return origin ? { ...item, newsroom: origin } : item;
  });
  const media = assessment.media.filter(item => {
    const origin = matchingOrigin(item.name);
    if (!origin || item.relation === 'citation') return true;
    const name = item.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const ownKnowledge = item.relation === 'knowledge' || (!item.relation && new RegExp(`(?:etter hva|etter det|ifølge det)\\s+${name}\\s+(?:kjenner til|erfarer)|${name}\\s+(?:erfarer|kjenner til|har fått tilgang|har gått gjennom|har kartlagt)`, 'iu').test(item.evidence));
    const directStatement = item.relation === 'statement' || (!item.relation && new RegExp(`(?:sier|sa|opplyser|opplyste|forteller|fortalte|bekrefter|skriver|skrev)[^.!?]{0,160}?(?:til|overfor)\\s+${name}(?![\\p{L}\\p{N}])`, 'iu').test(item.evidence));
    if (!ownKnowledge && !directStatement) return true;
    if (!reporting.some(x => x.newsroom === origin && x.evidence === item.evidence)) reporting.push({ ...item, name: ownKnowledge ? `Egne opplysninger hos ${item.name}` : `Direkte uttalelse til ${item.name}`, newsroom: origin });
    return false;
  });
  const normalize = (items: SourceObservation[]) => items.map(x => ({ ...x, id: sourceIdentity(x.name) }));
  return { ...assessment, origin: normalize(assessment.origin), journalists: normalize(assessment.journalists), media: normalize(media), reporting: normalize(reporting), documents: normalize(assessment.documents), people: normalize(assessment.people) };
}

function publisherFor(url: string): string | undefined {
  try { const host = new URL(url).hostname.replace(/^www\./, ''); return SOURCES.find(s => s.feed && new URL(s.feed).hostname.replace(/^www\./, '') === host)?.name; } catch { return undefined; }
}

/** Same extraction rules for RSS excerpts; each observation retains its narrower evidence scope. */
export function assessmentFromIngress(headline: string, summary: string): SourceAssessment {
  const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const body = `<p>${escape(headline)}. ${escape(summary)}</p>`;
  const check = extractPageCredits(`<html><body><article>${body}</article></body></html>`, '');
  const a = assessSources(check.credits, body, false, 'rss');
  const scoped = (rows: SourceObservation[]) => rows.map(x => ({ ...x, location: 'rss-ingress' as const }));
  const { textSignature: _signature, ...rest } = a;
  return { ...rest, origin: scoped(a.origin), journalists: scoped(a.journalists), media: scoped(a.media), reporting: scoped(a.reporting), documents: scoped(a.documents), people: scoped(a.people) };
}

/** Keep documented RSS credits with their original scope when the page adds evidence. */
export function mergeRssCredits(page: SourceCheck, rawCredits: string): SourceCheck {
  const rss = creditsFromRss(rawCredits.split(';'), page.url, page.checked_at);
  if (!page.assessment || !rss?.assessment) return page;
  const merge = (a: SourceObservation[], b: SourceObservation[]) => [...a, ...b.filter(x => !a.some(y => sourceIdentity(y.name) === sourceIdentity(x.name)))];
  const assessment = organizeSourceReferences({ ...page.assessment, origin: merge(page.assessment.origin, rss.assessment.origin), journalists: merge(page.assessment.journalists, rss.assessment.journalists) });
  return { ...page, assessment, credits: [...page.credits, ...rss.credits.filter(x => !page.credits.some(y => y.name === x.name && y.role === x.role))] };
}

/** Collapse repeated adjacent words/phrases ("Byline: NTB NTB" → "Byline: NTB"); real compound credits stay. */
export function dedupeRepeats(text: string) {
  const t = text.split(/\s+/).filter(Boolean);
  for (let n = 3; n >= 1; n--) for (let i = 0; i + 2 * n <= t.length;) {
    const same = t.slice(i, i + n).every((w, k) => w.replace(/[,;]$/, '') === t[i + n + k]!.replace(/[,;]$/, ''));
    if (same) t.splice(i + n, n); else i++;
  }
  return t.join(' ');
}

