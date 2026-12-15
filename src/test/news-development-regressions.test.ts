import { describe, expect, it } from 'vitest';
import { coverageCount, rankStoriesInWindow, splitCoverage, type NewsArticle } from '@/lib/news';
import { articleAccess, classifyAttribution, compactEntries, groupNewspaperRows, originLabel, publicCreditEvidence } from '@/lib/news-attribution';
import { parseArticleRoles, refreshInput, type RefreshArticle } from '@/lib/news-classification';
import type { SourceCheck, SourceObservation } from '@/lib/news-page-credits';

const check = (origin: string[], textSignature: string, textChars = 2000, media: SourceObservation[] = []): SourceCheck => ({
  status: 'funnet', checked_at: '2026-11-28T20:00:00Z', url: 'https://example.test', credits: [],
  assessment: { version: 4, origin: origin.map(name => ({ name, evidence: 'Byline: kreditering', location: 'byline' })), journalists: [], media, reporting: [], documents: [], people: [], coverage: textChars ? 'article-excerpt' : 'metadata-only', textChars, truncated: false, ...(textSignature ? { textSignature } : {}) },
});
const article = (source_id: string, url: string, headline: string, source_check: SourceCheck, event_role = 'aktuell', published_at = '2026-11-28T12:00:00Z'): NewsArticle => ({ source_id, url, headline, summary: 'Dokumentert ingress om utviklingen.', published_at, event_id: 'event', tone: 'Nøktern', source_check, event_role });
const rows = (articles: NewsArticle[]) => groupNewspaperRows(articles.map(article => ({ article, additional: 0 })));

describe('UD-regresjon', () => {
  it('viser fire publiseringer av samme NTB-tekst i én rad, iNyheter separat og teller fem medier', () => {
    const same = check(['NTB'], 'ud-same');
    const articles = ['tv2', 'na', 'vg', 'document'].map(id => article(id, id, 'Ansatte i UD brukte jobb-e-posten i sex-app', same));
    articles.push(article('inyheter', 'iny', 'UD topper statistikken', check(['iNyheter'], 'ud-own')));
    const entries = compactEntries(rows(articles));
    expect(new Set(articles.map(article => article.source_id)).size).toBe(5);
    expect(coverageCount(articles)).toBe(5);
    expect(entries.map(entry => entry.members.length).sort()).toEqual([1, 4]);
    expect(entries.find(entry => entry.members.length === 4)?.members.map(member => member.article.source_id).sort()).toEqual(['document', 'na', 'tv2', 'vg']);
  });
  it('viser TV 2 som publiserer, NTB som opphav, Aftenposten som henvisning og null brødtekst presist', () => {
    const cited: SourceObservation = { name: 'Aftenposten', evidence: 'Opplysningene til Aftenposten.', location: 'brodtekst', relation: 'citation' };
    const a = classifyAttribution(article('tv2', 'tv2-zero', 'UD-saken', check(['NTB'], '', 0, [cited])));
    expect(a.publisher).toBe('TV 2');
    expect(originLabel(a)).toBe('NTB');
    expect(a.assessment?.media.map(item => item.name)).toContain('Aftenposten');
    expect(articleAccess(a)).toBe('Brødtekst utilgjengelig');
    expect(publicCreditEvidence(a)).toBe('Funnet i artikkelens byline');
  });
});

describe('Malmö/Köln-regresjon', () => {
  it('samler fire NTB-opphav, tre publiseringer av samme tekst og VGs separate versjon', () => {
    const same = check(['NTB'], 'malmo-same');
    const articles = ['document', 'na'].map(id => article(id, id, 'To pågrepet for terrorplaner i Malmö og Köln', same));
    articles.push(article('ap', 'ap', 'To pågrepet for terrorplaner i Malmö og Köln', check(['NTB', 'TT', 'Reuters'], 'malmo-same')));
    articles.push(article('vg', 'vg', 'To pågrepet for terrorplaner mot svensk synagoge', check(['NTB'], 'malmo-vg')));
    const grouped = rows(articles);
    expect(new Set(grouped.map(row => row.groupKey))).toEqual(new Set(['origin:NTB']));
    const entries = compactEntries(grouped);
    expect(entries.map(entry => entry.members.length).sort()).toEqual([1, 3]);
    expect(entries.find(entry => entry.members.length === 1)?.lead.article.source_id).toBe('vg');
    expect(grouped.map(row => originLabel(row.attribution))).toContain('NTB + TT + Reuters');
    expect(grouped.map(row => originLabel(row.attribution))).toContain('NTB');
  });
});

describe('MDG- og tidsvinduregler', () => {
  const model = (id: string, source: string, published_at: string): RefreshArticle => ({ id, url: id, source, headline: id, summary: 'Utslippsregnskapet i budsjettavtalen.', published_at });
  it('vurderer byråopphav og relevans uavhengig og beholder eldre aktuell dekning utenfor analysevinduet', () => {
    const articles = [
      article('ds', 'climate', 'Klimaministeren: Budsjettavtalen gir store utslippskutt', check(['NTB'], 'climate'), 'aktuell', '2026-11-28T09:50:00Z'),
      article('kk', 'other', 'Andre kutt i budsjettet', check(['Klassekampen'], 'other'), 'utenfor', '2026-11-28T10:00:00Z'),
      article('db', 'sign', 'Ber dem signere', check(['Dagbladet'], 'sign'), 'aktuell', '2026-11-28T10:13:00Z'),
      article('vg', 'numbers', 'Ap og SV med nye klimatall', check(['VG'], 'numbers'), 'aktuell', '2026-11-28T06:00:00Z'),
      article('na', 'background', 'Tidligere forhandlingsbrudd', check(['NTB'], 'background'), 'bakgrunn', '2026-11-28T11:00:00Z'),
      article('nrk', 'pending', 'Samleoppsummering', check(['NTB'], 'pending'), 'vurderes', '2026-11-28T10:00:00Z'),
    ];
    expect(splitCoverage(articles).current.map(a => a.url)).toEqual(['climate', 'sign', 'numbers']);
    expect(coverageCount(articles)).toBe(3);
    const ranked = rankStoriesInWindow([{ id: 'event', title: 'Uenighet om klimaeffekt' }], articles, 0, Date.parse('2026-11-29T00:00:00Z'))[0];
    expect(ranked?.newest).toBe('2026-11-28T10:13:00Z');
    const selected = refreshInput(articles.filter(a => a.event_role === 'aktuell').map(a => model(a.url, a.source_id, a.published_at)));
    expect(selected.current_angles.map(a => a.id).sort()).toEqual(['climate', 'sign']);
    expect(selected.background.find(a => a.article_id === 'numbers')?.window_role).toBe('eldre_aktuell');
  });
});

describe('Norse-regresjon og rollekontrakt', () => {
  it('plasserer analytikervurdering, konkursbakgrunn og samleartikkel individuelt med begrunnelse', () => {
    const expected = new Map([['norse', new Map([['a1', 'dn'], ['a2', 'e24'], ['a3', 'iny']])]]);
    const parsed = parseArticleRoles({ events: [{ id: 'norse', article_roles: [
      { article_id: 'a1', role: 'aktuell', reason: 'Analytikeren vurderer direkte hvor attraktive Norse-flyene er.' },
      { article_id: 'a2', role: 'bakgrunn', reason: 'Grep før konkursen er relevant bakgrunn, ikke et svar på flyvurderingen.' },
      { article_id: 'a3', role: 'vurderes', reason: 'Ingressen viser ikke om økonomioppsummeringen omtaler flyvurderingen.' },
    ] }] }, expected);
    expect(parsed[0]?.article_roles.map(role => role.role)).toEqual(['aktuell', 'bakgrunn', 'vurderes']);
    expect(parsed[0]?.article_roles.every(role => role.reason.length > 10)).toBe(true);
  });
  it('oppdaterer ikke roller fra et ufullstendig svar', () => {
    const expected = new Map([['norse', new Map([['a1', 'dn'], ['a2', 'e24']])]]);
    expect(parseArticleRoles({ events: [{ id: 'norse', article_roles: [{ article_id: 'a1', role: 'aktuell' }] }] }, expected)).toEqual([]);
  });
});

describe('Arkivets analysegrunnlag', () => {
  it('viser bare lagret sammenligning når hele det dokumenterte utvalget er innen valgt periode', () => {
    const articles = ['nrk', 'vg', 'db'].map((source, index) => article(source, source, `Overskrift ${index}`, check([source], `own-${index}`), 'aktuell', `2026-11-28T1${index}:00:00Z`));
    const event = { id: 'event', title: 'Utvikling', angle_summary: 'Mediene fremhever ulike sider i overskriftene.', angle_summary_at: '2026-11-28T12:00:00Z', angle_article_urls: ['nrk', 'vg', 'db'] };
    const day = rankStoriesInWindow([event], articles, Date.parse('2026-11-27T23:00:00Z'), Date.parse('2026-11-28T23:00:00Z'))[0];
    const otherDay = rankStoriesInWindow([event], articles, Date.parse('2026-11-26T23:00:00Z'), Date.parse('2026-11-27T23:00:00Z'));
    expect(day?.angle_summary).toBe(event.angle_summary);
    expect(otherDay).toEqual([]);
  });
});
