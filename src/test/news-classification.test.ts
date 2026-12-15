import { describe, expect, it } from 'vitest';
import { parseAssignments, refreshInput, SCOPES, TOPICS, TONES } from '@/lib/news-classification';
import { failedGeminiResponse } from './fixtures/gemini-array-response';
import { productionGeminiResponse } from './fixtures/gemini-production-array-response';

const event = { index: 0, excluded: false, kind: 'vedtak', event_id: 'new-0', title: 'Stortinget vedtar statsbudsjettet', tone: 'Nøktern', scope: 'Innenriks', location: 'Norge · Oslo', topic: 'Politikk' };
const parse = (a: unknown) => parseAssignments({ articles: [a] }, 1);
describe('News classification contract', () => {
  it('accepts only the two requested scopes', () => {
    expect(SCOPES).toEqual(['Innenriks', 'Utenriks']);
    for (const scope of SCOPES) expect(parse({ ...event, scope })[0]).toMatchObject({ scope });
    expect(parse({ ...event, scope: 'Lokalt' })[0]).toMatchObject({ scope: null });
  });
  it('accepts exactly the eight requested topics', () => {
    expect(TOPICS).toEqual(['Politikk', 'Økonomi', 'Sikkerhet & konflikt', 'Jus & krim', 'Klima & miljø', 'Helse', 'Teknologi', 'Samfunn']);
    for (const topic of TOPICS) expect(parse({ ...event, topic })[0]).toMatchObject({ topic });
    expect(parse({ ...event, topic: 'Sport' })[0]).toMatchObject({ topic: null });
  });
  it('normalizes optional location without failing the article', () => {
    expect(parse(event)[0]).toMatchObject({ location: 'Norge · Oslo' });
    for (const location of ['', ' ', null]) expect(parse({ ...event, location })[0]).toMatchObject({ location: null });
    expect(parse({ ...event, location: 'x'.repeat(101) })[0]).toMatchObject({ location: 'x'.repeat(100) });
  });
  it('accepts only the four headline tones', () => {
    expect(TONES).toEqual(['Nøktern', 'Klikkagn', 'Kritisk', 'Optimistisk']);
    for (const tone of TONES) expect(parse({ ...event, tone })[0]).toMatchObject({ tone });
    expect(parse({ ...event, tone: 'Politisk' })[0]).toMatchObject({ tone: 'Nøktern' });
  });
  it('requires one of the four concrete news kinds for inclusion', () => {
    for (const kind of ['hendelse', 'vedtak', 'rapport', 'nyhetsuttalelse']) expect(parse({ ...event, kind })[0]).toMatchObject({ kind });
    for (const kind of ['kronikk', 'debatt', 'leserinnlegg', 'portrett', 'reportasje', 'guide', 'sport', 'underholdning', 'horoskop']) expect(parse({ ...event, kind })).toEqual([]);
  });
  it('allows excluded genres without inventing event metadata', () => {
    for (const reason of ['kronikk', 'debatt', 'leserinnlegg', 'portrett', 'reportasje', 'guide', 'sport', 'underholdning', 'livsstil', 'horoskop']) expect(parse({ index: 0, excluded: true, reason })[0]).toEqual({ index: 0, excluded: true, reason });
  });
  it('isolates missing, duplicate and out-of-range assignments', () => {
    expect(parseAssignments({ articles: [event] }, 2)).toHaveLength(1);
    expect(parseAssignments({ articles: [event, event] }, 2)).toHaveLength(1);
    expect(parse({ ...event, index: 1 })).toEqual([]);
  });
  it('keeps shared-event metadata identical across different newspaper tones', () => {
    expect(parseAssignments({ articles: [event, { ...event, index: 1, tone: 'Kritisk' }] }, 2)).toHaveLength(2);
    expect(parseAssignments({ articles: [event, { ...event, index: 1, scope: 'Utenriks' }] }, 2)).toHaveLength(1);
  });
  it('accepts the exact raw-array response that stopped the 15-article run', () => {
    const r = parseAssignments(failedGeminiResponse, 15);
    expect(r).toHaveLength(15);
    expect(r.filter(a => a.excluded)).toHaveLength(3);
    expect(r.map(a => a.index)).toEqual(Array.from({ length: 15 }, (_, i) => i));
  });
  it('skips only a malformed article and keeps its valid siblings', () => {
    const r = parseAssignments({ articles: [event, { index: 1, excluded: false, title: null }, { index: 2, excluded: true, reason: 'sport' }] }, 3);
    expect(r.map(a => a.index)).toEqual([0, 2]);
  });
  it('accepts all nine assignments in the response that stopped production on 20 November', () => {
    const result = parseAssignments(productionGeminiResponse, 9, new Set(['520ed1e5-97f3-45e1-9e09-0e04dd270028']));
    expect(result.map(a => a.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(result.filter(a => !a.excluded)).toHaveLength(5);
  });
  it('defaults invalid or absent tone to Nøktern and tolerates optional new fields', () => {
    expect(parse({ ...event, tone: null, topic: null, geo_region: 12, geo_country: null, angle_tag: 'ukjent' })[0]).toMatchObject({ tone: 'Nøktern', topic: null, geo_region: null, geo_country: null, angle_tag: null });
    const { tone, topic, scope, location, ...withoutMetadata } = event;
    expect(parse(withoutMetadata)[0]).toMatchObject({ tone: 'Nøktern' });
  });
  it('limits titles to the storage boundary without rejecting the article', () => {
    expect(parse({ ...event, title: 'x'.repeat(260) })[0]).toMatchObject({ title: 'x'.repeat(240) });
  });
  it('ignores unknown existing IDs without dropping valid new events', () => {
    expect(parseAssignments([event, { ...event, index: 1, event_id: 'unknown' }], 2, new Set()).map(a => a.index)).toEqual([0]);
  });
  it('handles fenced JSON and unreadable responses without throwing', () => {
    expect(parseAssignments('```json\n'+JSON.stringify([event])+'\n```', 1)).toHaveLength(1);
    for (const value of [null, 'not JSON', {}, { articles: null }]) expect(parseAssignments(value, 1)).toEqual([]);
  });
});import { parseArticleRoles, parseRefresh } from '@/lib/news-classification';
describe('Title and angle refresh', () => {
  const counts = new Map([['big', 3], ['small', 2]]);
  it('keeps angle summary only for events covered by 3+ newspapers', () => {
    const r = parseRefresh({ events: [{ id: 'big', title: 'Streiken er avblåst', angle_summary: 'NRK fremhever lønn, VG trafikken.' }, { id: 'small', title: 'T', angle_summary: 'VG fremhever noe.' }] }, counts);
    expect(r).toEqual([{ id: 'big', title: 'Streiken er avblåst', angle_summary: 'NRK fremhever lønn, VG trafikken.', keywords: null, action_line: null }, { id: 'small', title: 'T', angle_summary: null, keywords: null, action_line: null }]);
  });
  it('drops angle summaries longer than 60 words', () => {
    const long = Array.from({ length: 61 }, () => 'ord').join(' ');
    expect(parseRefresh({ events: [{ id: 'big', title: 'T', angle_summary: long }] }, counts)[0]?.angle_summary).toBeNull();
  });
  it('ignores unknown events', () => { expect(parseRefresh({ events: [{ id: 'x', title: 'T' }] }, counts)).toEqual([]); });
  it('keeps valid refreshes alongside invalid events and nullable summaries', () => {
    expect(parseRefresh([{ id: 'big', title: 'Oppdatert', angle_summary: 42 }, { id: 'small', title: null }], counts)).toEqual([{ id: 'big', title: 'Oppdatert', angle_summary: null, keywords: null, action_line: null }]);
  });
  it('does not fail the refresh when generated text exceeds storage limits', () => {
    expect(parseRefresh({ events: [{ id: 'big', title: 'x'.repeat(250), angle_summary: 'x'.repeat(241) }] }, counts)).toEqual([{ id: 'big', title: 'x'.repeat(240), angle_summary: null, keywords: null, action_line: null }]);
  });
});

describe('refresh input separates latest development from background', () => {
  const a = (source: string, published_at: string, headline = source) => ({ source, headline, summary: '', published_at });
  const result = refreshInput([a('DN', '2026-11-20T13:49:00Z'), a('NRK', '2026-11-20T22:05:00Z'), a('TV 2', '2026-11-20T10:21:00Z', 'old'), a('TV 2', '2026-11-20T22:14:00Z', 'new'), a('Aftenposten', '2026-11-20T21:52:00Z')]);
  it('uses each newsroom\'s newest article only', () => {
    expect(result.current_angles.find(x => x.source === 'TV 2')?.headline).toBe('new');
  });
  it('treats newsrooms with only articles older than three hours as background, not angles', () => {
    expect(result.current_angles.map(x => x.source).sort()).toEqual(['Aftenposten', 'NRK', 'TV 2']);
    expect(result.background.map(x => x.source)).toEqual(['DN']);
    expect(result.current_sources).toBe(3);
  });
  it('lets the newest articles drive the latest status', () => {
    expect(result.latest_status.map(x => x.headline)).toEqual(['new', 'NRK', 'Aftenposten']);
  });
});

import { normalizeKeywords } from '@/lib/news-classification';
describe('normalizeKeywords', () => {
  it('joins 2–3 uppercase phrases with a middle dot and strips hashtags', () => {
    expect(normalizeKeywords(['Mistenkelig gjenstand', '#sperringer'])).toBe('MISTENKELIG GJENSTAND · SPERRINGER');
    expect(normalizeKeywords(['a', 'b', 'c', 'd'])).toBe('A · B · C');
  });
  it('drops generic categories and needs at least two keywords', () => {
    expect(normalizeKeywords(['Nyheter', 'Politikk', 'Budsjett'])).toBeNull();
    expect(normalizeKeywords('Budsjett · Frist')).toBe('BUDSJETT · FRIST');
  });
});

import { modelArticle, parseRefresh as parseRefreshRefs } from '@/lib/news-classification';
describe('source basis sent to the model', () => {
  const t = '2026-11-28T20:00:00Z', later = '2026-11-28T21:00:00Z', old = '2026-11-28T15:00:00Z';
  const ntb = (id: string, source: string) => ({ id, source, headline: 'NTB-melding', summary: 'Ingress', published_at: t, origin: ['NTB'], shared_origin: 'text:ntb:x' });
  it('counts four publications of one NTB text as coverage breadth but one shared origin, beside own reporting', () => {
    const r = refreshInput([ntb('a1', 'Nettavisen'), ntb('a2', 'Dagsavisen'), ntb('a3', 'Aftenposten'), ntb('a4', 'Vårt Land'), { id: 'a5', source: 'iNyheter', headline: 'Egen', summary: '', published_at: later, origin: ['iNyheter'] }]);
    expect(r.current_sources).toBe(5);
    expect(r.shared_origin_groups).toEqual([['a1', 'a2', 'a3', 'a4']]);
  });
  it('keeps a shared press release visible as a cited source across different origins', () => {
    const a = modelArticle({ id: 'a1', source: 'VG', headline: 'H', summary: 'I', published_at: t, origin: ['VG'], cited_sources: ['Pressemelding fra Politiet'] });
    const b = modelArticle({ id: 'a2', source: 'NRK', headline: 'H', summary: 'I', published_at: t, origin: ['NRK'], cited_sources: ['Pressemelding fra Politiet'] });
    expect([a.origin, b.origin]).toEqual([['VG'], ['NRK']]);
    expect(a.cited_sources).toEqual(b.cited_sources);
  });
  it('keeps unknown origin unknown and marks headline+ingress-only text basis', () => {
    expect(modelArticle({ source: 'DN', headline: 'H', summary: 'I', published_at: t })).toMatchObject({ origin: ['ukjent'], headline: 'H', ingress: 'I', text_basis: 'overskrift_og_ingress' });
  });
  it('puts an article from before the latest development in background', () => {
    const r = refreshInput([{ id: 'a1', source: 'VG', headline: 'Gammel', summary: '', published_at: old }, { id: 'a2', source: 'NRK', headline: 'Ny', summary: '', published_at: later }]);
    expect(r.background).toEqual([{ source: 'VG', headline: 'Gammel', published_at: old, window_role: 'eldre_aktuell', article_id: 'a1' }]);
  });
  it('drops an angle summary whose references are not among the current articles sent', () => {
    const counts = new Map([['e', 3]]); const ids = new Map([['e', { current: new Map([['a1', 'a1'], ['a2', 'a2'], ['a3', 'a3']]), all: new Map([['a1', 'u1'], ['a2', 'u2'], ['a3', 'u3']]) }]]);
    const ok = { id: 'e', title: 'T', angle_summary: 'VG framhever X i overskriften, NRK Y.', angle_refs: ['a1', 'a2'] };
    expect(parseRefreshRefs({ events: [ok] }, counts, ids)[0]?.angle_summary).toBe(ok.angle_summary);
    expect(parseRefreshRefs({ events: [{ ...ok, angle_refs: ['a1', 'x9'] }] }, counts, ids)[0]?.angle_summary).toBeNull();
  });
});

describe('article roles and presentations', () => {
  const counts = new Map([['e', 5]]);
  const summary = 'iNyheter framhever egne UD-kilder, mens NTB-teksten gjengir Aftenposten.';
  const ntbCtx = { current: new Map([['a1', 'text:ntb:x'], ['a2', 'text:ntb:x'], ['a3', 'text:ntb:x'], ['a4', 'text:ntb:x'], ['a5', 'a5']]), all: new Map([['a1', 'u1'], ['a2', 'u2'], ['a3', 'u3'], ['a4', 'u4'], ['a5', 'u5'], ['b1', 'old']]) };
  it('counts one republished agency text as one presentation and still compares it with own reporting', () => {
    expect(parseRefresh({ events: [{ id: 'e', title: 'T', angle_summary: summary, angle_refs: ['a1', 'a5'] }] }, counts, new Map([['e', ntbCtx]]))[0]?.angle_summary).toBe(summary);
  });
  it('omits the comparison when only one presentation remains after merging duplicates', () => {
    const only = { current: new Map([['a1', 'k'], ['a2', 'k'], ['a3', 'k']]), all: new Map([['a1', 'u1'], ['a2', 'u2'], ['a3', 'u3']]) };
    expect(parseRefresh({ events: [{ id: 'e', title: 'T', angle_summary: summary, angle_refs: ['a1', 'a2'] }] }, counts, new Map([['e', only]]))[0]?.angle_summary).toBeNull();
  });
  it('maps a complete role assessment to urls with internal reasons', () => {
    const expected = new Map([['e', new Map([['a5', 'u5'], ['b1', 'old']])]]);
    const r = parseArticleRoles({ events: [{ id: 'e', article_roles: [{ article_id: 'a5', role: 'aktuell', reason: 'Dekker utviklingen direkte.' }, { article_id: 'b1', role: 'bakgrunn', reason: 'Tidligere utvikling.' }] }] }, expected);
    expect(r[0]?.article_roles).toEqual([{ url: 'u5', role: 'aktuell', reason: 'Dekker utviklingen direkte.' }, { url: 'old', role: 'bakgrunn', reason: 'Tidligere utvikling.' }]);
  });
  it('rejects incomplete role assessments and preserves pending for automatic retry', () => {
    const expected = new Map([['e', new Map([['a5', 'u5'], ['b1', 'old']])]]);
    expect(parseArticleRoles({ events: [{ id: 'e', article_roles: [{ article_id: 'a5', role: 'utenfor' }] }] }, expected)).toEqual([]);
    const pending = parseArticleRoles({ events: [{ id: 'e', article_roles: [{ article_id: 'a5', role: 'vurderes' }, { article_id: 'b1', role: 'aktuell' }] }] }, expected);
    expect(pending[0]?.article_roles[0]).toMatchObject({ role: 'vurderes', reason: 'Tilgjengelig tittel og ingress gir ikke nok belegg for en sikker plassering.' });
  });
});
