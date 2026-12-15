import { describe, expect, it } from 'vitest';
import { coverageCount, newspaperDevelopments, splitCoverage, rankStoriesInWindow, type NewsArticle } from '@/lib/news';
import { articleAccess, compactEntries, groupNewspaperRows, originLabel, publicCreditEvidence, classifyAttribution } from '@/lib/news-attribution';
import { extractPageCredits, type SourceCheck } from '@/lib/news-page-credits';

const art = (url: string, source_id: string, published_at: string, extra: Partial<NewsArticle> = {}): NewsArticle => ({ url, source_id, headline: url, summary: '', published_at, event_id: 'e', tone: null, ...extra });

describe('coverage sections', () => {
  it('uses stored roles: an earlier article documenting the same development stays current, off-story articles leave the card', () => {
    const rows = [art('vg', 'vg', '2026-11-28T09:56:00Z', { event_role: 'aktuell' }), art('db', 'db', '2026-11-28T10:13:00Z', { event_role: 'aktuell' }), art('ds', 'ds', '2026-11-28T03:00:00Z', { event_role: 'aktuell' }), art('kk', 'kk', '2026-11-28T10:00:00Z', { event_role: 'bakgrunn' }), art('nt', 'nt', '2026-11-28T10:00:00Z', { event_role: 'utenfor' })];
    const { current, background } = splitCoverage(rows);
    expect(current.map(a => a.url).sort()).toEqual(['db', 'ds', 'vg']);
    expect(background.map(a => a.url)).toEqual(['kk']);
  });
  it('keeps pending and unassessed articles out of current coverage and background', () => {
    const { current, background } = splitCoverage([art('new', 'vg', '2026-11-28T12:00:00Z', { event_role: 'vurderes' }), art('old', 'db', '2026-11-28T08:00:00Z')]);
    expect(current).toEqual([]);
    expect(background).toEqual([]);
  });
  it('counts each publishing medium once from current coverage only', () => {
    const rows = [art('a', 'vg', '2026-11-28T12:00:00Z', { event_role: 'aktuell' }), art('b', 'vg', '2026-11-28T11:00:00Z', { event_role: 'aktuell' }), art('c', 'db', '2026-11-28T11:30:00Z', { event_role: 'aktuell' }), art('d', 'kk', '2026-11-28T12:00:00Z', { event_role: 'bakgrunn' }), art('e', 'nt', '2026-11-28T12:00:00Z', { event_role: 'utenfor' }), art('f', 'nrk', '2026-11-28T12:00:00Z', { event_role: 'vurderes' })];
    expect(coverageCount(rows)).toBe(2);
    const story = rankStoriesInWindow([{ id: 'e', title: 'T' }], rows, 0, Date.parse('2026-11-29T00:00:00Z'))[0];
    expect(story?.count).toBe(2);
    expect(story?.newest).toBe('2026-11-28T12:00:00Z');
    expect(story?.articles.some(a => a.url === 'e' || a.url === 'f')).toBe(false);
  });
  it('keeps relevant background visible even when the same newsroom has current coverage', () => {
    const d = newspaperDevelopments([art('a', 'vg', '2026-11-28T12:00:00Z', { event_role: 'aktuell' }), art('b', 'vg', '2026-11-28T05:00:00Z', { event_role: 'bakgrunn' })]);
    expect(d.current.map(r => r.article.url)).toEqual(['a']);
    expect(d.background.map(r => r.article.url)).toEqual(['b']);
  });
});

const ntbCheck = (byline: string): SourceCheck => ({ status: 'funnet', checked_at: '2026-11-28T12:00:00Z', url: 'u', credits: [], assessment: { version: 4, origin: [{ name: 'NTB', evidence: `Byline: ${byline}`, location: 'byline' }], journalists: [{ name: 'Anne Marjatta Gøystdal', evidence: `Byline: ${byline}`, location: 'byline', newsroom: 'NTB' }], media: [{ name: 'TV 2', evidence: 'Finregner på tallene, skriver TV 2.', location: 'brodtekst', relation: 'citation' }], reporting: [], documents: [], people: [], coverage: 'article-excerpt', textChars: 2000, truncated: false, textSignature: 'same-body' } });

describe('public source display', () => {
  it('keeps NTB as origin and TV 2 under «Viser til», without journalist names', () => {
    const a = classifyAttribution({ source_id: 'ds', headline: 'Klimaministeren', summary: '', source_check: ntbCheck('NTB-Anne Marjatta Gøystdal') });
    expect(originLabel(a)).toBe('NTB');
    expect(publicCreditEvidence(a)).toBe('Funnet i artikkelens byline');
    expect(a.assessment?.media.map(m => m.name)).toContain('TV 2');
    expect(JSON.stringify([originLabel(a), publicCreditEvidence(a)])).not.toContain('Gøystdal');
  });
  it('shows «Egen sak» and the concrete evidence field', () => {
    const check: SourceCheck = { ...ntbCheck('x'), assessment: { ...ntbCheck('x').assessment!, origin: [{ name: 'VG', evidence: 'Metadata: forfatter «Martha C. S. Díaz»', location: 'metadata' }], journalists: [{ name: 'Martha C. S. Díaz', evidence: 'Metadata: forfatter «Martha C. S. Díaz»', location: 'metadata' }], media: [] } };
    const a = classifyAttribution({ source_id: 'vg', headline: 'H', summary: '', source_check: check });
    expect(originLabel(a)).toBe('Egen sak');
    expect(publicCreditEvidence(a)).toBe('Funnet i artikkelens metadata om forfatter');
  });
  it('shows «Uavklart» when there is no credit', () => {
    expect(originLabel({ originNames: ['Uavklart'], publisher: 'TV 2', kind: 'ikke-avklart', assessment: ntbCheck('x').assessment! })).toBe('Uavklart');
  });
  it('labels zero fetched characters as unavailable body text, including with a known origin', () => {
    const check = ntbCheck('NTB');
    const zero: SourceCheck = { ...check, assessment: { ...check.assessment!, coverage: 'metadata-only', textChars: 0, textSignature: '' } };
    const a = classifyAttribution({ source_id: 'tv2', headline: 'UD', summary: '', source_check: zero });
    expect(articleAccess(a)).toBe('Brødtekst utilgjengelig');
    expect(publicCreditEvidence(a)).toBe('Funnet i artikkelens byline');
    expect(articleAccess({})).toContain('ukjent');
  });
});

describe('agency text grouping', () => {
  it('uses one shared angle for the same NTB origin and headline until documented evidence justifies a split', () => {
    const check = ntbCheck('NTB');
    const rows = ['na', 'ds', 'ap', 'vl'].map(s => ({ article: art(s, s, '2026-11-28T08:00:00Z', { headline: 'Ansatte i UD brukte jobb-e-posten i sex-app', source_check: check }), additional: 0 }));
    const otherCheck: SourceCheck = { ...check, assessment: { ...check.assessment!, textSignature: 'other-body' } };
    rows.push({ article: art('tv2', 'tv2', '2026-11-28T12:58:00Z', { headline: 'Ansatte i UD brukte jobb-e-posten i sex-app', source_check: otherCheck }), additional: 0 });
    const entries = compactEntries(groupNewspaperRows(rows));
    expect(entries.map(e => e.members.length).sort()).toEqual([5]);
    expect(new Set(entries.map(e => e.groupKey)).size).toBe(1);
  });
  it('reads agency credits from structured data nested in a web page, ignoring a generic «AS» author', () => {
    const html = `<html><head><meta name="author" content="TV 2 AS"><script type="application/ld+json">{"@type":"WebPage","mainEntity":{"@type":"NewsArticle","author":[[{"@type":"Person","name":"Kari Nordmann"},{"@type":"Person","name":"NTB null"}]]}}</script></head><body><article><p>Tekst.</p></article></body></html>`;
    const r = extractPageCredits(html, 'https://www.tv2.no/a/1');
    expect(r.assessment?.origin.map(o => o.name)).toEqual(['NTB']);
  });
});
