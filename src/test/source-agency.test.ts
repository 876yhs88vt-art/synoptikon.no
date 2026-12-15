import { describe, it, expect } from 'vitest';
import { extractPageCredits as extractCredits, creditsFromRss } from '@/lib/news-page-credits';
import { classifyAttribution, groupNewspaperRows } from '@/lib/news-attribution';
const extractPageCredits = (html: string) => extractCredits(html, 'https://test');
const page = (author: string, body = '', head = '') => `<html><head>${head}</head><body><article><span class="byline">${author}</span>${body}</article></body></html>`;
const article = (source_id: string, author: string, body: string, summary = '') => ({ source_id, headline: 'Ny hendelse', summary, published_at: '2026-11-24T12:00:00Z', url: `https://test/${source_id}`, event_id: 'e', tone: null, source_check: extractCredits(page(author, body), `https://test/${source_id}`) });
describe('byråer er organisasjoner, også i author-felt', () => {
  it.each(['Reuters', 'TT', 'AFP', 'NTB', 'Associated Press'])('%s i metadata er ikke journalist', name => {
    const a = extractPageCredits(page('', '', `<meta name="author" content="${name}">`)).assessment;
    expect(a?.journalists).toEqual([]);
    expect(a?.origin.map(x => x.name)).toEqual([name === 'Associated Press' ? 'AP (Associated Press)' : name]);
  });
  it.each(['Reuters', 'TT', 'AFP', 'NTB', 'Associated Press'])('%s i strukturerte author-data er ikke journalist', name => {
    const a = extractPageCredits(page('', '', `<script type="application/ld+json">${JSON.stringify({ '@type': 'NewsArticle', author: { '@type': 'Person', name } })}</script>`)).assessment;
    expect(a?.journalists).toEqual([]);
    expect(a?.origin).toHaveLength(1);
  });
  it.each(['NTB-TT', 'NTB-Reuters', 'NTB-AFP'])('%s bevarer begge byråer', author => {
    const a = extractPageCredits(page(`${author} ${author}`)).assessment;
    expect(a?.origin.map(x => x.name)).toEqual(author.split('-'));
    expect(a?.journalists).toEqual([]);
  });
  it('sammensatt byline bevarer person og byråer uten å gjette tilknytning', () => {
    const a = extractPageCredits(page('NTB-Reuters / Kari Nordmann')).assessment;
    expect(a?.origin.map(x => x.name)).toEqual(['NTB', 'Reuters']);
    expect(a?.journalists).toEqual([expect.objectContaining({ name: 'Kari Nordmann' })]);
    expect(a?.journalists[0]?.newsroom).toBeUndefined();
  });
  it('NTB-Ann Fredriksen er person med byråtilknytning', () => {
    const a = extractPageCredits(page('NTB-Ann Fredriksen')).assessment;
    expect(a?.origin.map(x => x.name)).toEqual(['NTB']);
    expect(a?.journalists).toEqual([expect.objectContaining({ name: 'Ann Fredriksen', newsroom: 'NTB' })]);
  });
  it('Reuters og Kari Nordmann dokumenterer krediteringer, ikke arbeidsforhold', () => {
    const a = extractPageCredits(page('Reuters og Kari Nordmann')).assessment;
    expect(a?.origin.map(x => x.name)).toEqual(['Reuters']);
    expect(a?.journalists[0]?.name).toBe('Kari Nordmann'); expect(a?.journalists[0]?.newsroom).toBeUndefined();
  });
  it('RSS author følger samme regel for NTB-Reuters og TT', () => {
    expect(creditsFromRss(['NTB-Reuters'], 'u')?.assessment?.journalists).toEqual([]);
    expect(creditsFromRss(['TT'], 'u')?.assessment?.origin.map(x => x.name)).toEqual(['TT']);
  });
  it('AP alene er uavklart', () => {
    const a = extractPageCredits(page('AP')).assessment;
    expect(a?.origin).toEqual([]); expect(a?.journalists).toEqual([]);
    expect(classifyAttribution(article('ap', 'AP', '<p>Ifølge AP er det vedtatt.</p>')).names).toEqual([]);
  });
  it('foto-byline lekker ikke byråer til tekstens opphav', () => {
    const a = extractPageCredits(page('NTB-Reuters', '<span class="byline">Foto: Abdel Kareem Hana / AP / NTB</span>')).assessment;
    expect(a?.origin.map(x => x.name)).toEqual(['NTB', 'Reuters']); expect(a?.journalists).toEqual([]);
  });
});
describe('egne opplysninger følger dokumentert opphav, ikke publiserende avis', () => {
  it('ambassadørsaken bevarer NTBs egne opplysninger og tekstbelegg', () => {
    const evidence = 'Etter hva NTB kjenner til, er det første gang Kinas ambassade inviterer til en slik seanse.';
    const a = classifyAttribution(article('ap', 'NTB-Ann Fredriksen', `<p>${evidence}</p>`));
    expect(a.originNames).toEqual(['NTB']); expect(a.names).toEqual([]);
    expect(a.assessment?.reporting).toEqual([expect.objectContaining({ newsroom: 'NTB', evidence })]);
  });
  it.each([['NTB', 'Hun sier til NTB at det er vedtatt.'], ['Reuters', 'Hun opplyser til Reuters at det er vedtatt.'], ['VG', 'Etter det VG erfarer, er det vedtatt.']])('%s egne opplysninger er eget materiale', (author, evidence) => {
    const a = classifyAttribution(article('ap', author, `<p>${evidence}</p>`));
    expect(a.names).toEqual([]); expect(a.assessment?.reporting[0]?.newsroom).toBe(author);
  });
  it('reell Reuters-henvisning bevares når opphavet er VG', () => {
    const a = classifyAttribution(article('vg', 'Kari Nordmann', '<p>Hun opplyser til Reuters at det er vedtatt.</p>'));
    expect(a.names).toEqual(['Reuters']); expect(a.originNames).toEqual(['VG']);
  });
  it('samme organisasjon kan ha egne opplysninger og en separat reportasjehenvisning', () => {
    const a = classifyAttribution(article('ap', 'Reuters', '<p>Hun opplyser til Reuters at det er vedtatt.</p><p>Ifølge Reuters sin tidligere reportasje var det varslet.</p>'));
    expect(a.names).toEqual(['Reuters']); expect(a.assessment?.reporting).toHaveLength(1);
    expect(a.assessment?.media[0]?.evidence).toContain('tidligere reportasje');
  });
  it('samme setning kan dokumentere to forskjellige roller for Reuters', () => {
    const a = classifyAttribution(article('ap', 'Reuters', '<p>Hun sier til Reuters at det er vedtatt, men ifølge Reuters sin tidligere reportasje var det varslet.</p>'));
    expect(a.names).toEqual(['Reuters']); expect(a.assessment?.reporting).toHaveLength(1);
    expect(a.assessment?.media[0]?.relation).toBe('citation');
  });
  it('Associated Press egne intervjuer følger byråets fulle navn', () => {
    const a = classifyAttribution(article('ap', 'Associated Press', '<p>Hun sier til Associated Press at det er vedtatt.</p>'));
    expect(a.names).toEqual([]); expect(a.assessment?.reporting[0]?.newsroom).toBe('AP (Associated Press)');
  });
  it('egenhenvisning i RSS-ingress vurderes mot artikkelsidens opphav', () => {
    const a = classifyAttribution(article('ap', 'NTB', '<p>Innledning.</p>', 'Etter hva NTB kjenner til, er det vedtatt.'));
    expect(a.names).toEqual([]); expect(a.assessment?.reporting[0]?.location).toBe('rss-ingress');
  });
  it('uten dokumentert opphav beholdes NTB-henvisningen som kilde', () => {
    const a = classifyAttribution(article('ap', '', '<p>Hun sier til NTB at det er vedtatt.</p>'));
    expect(a.originNames).toEqual(['Uavklart']); expect(a.names).toEqual(['NTB']);
  });
  it('felles Reuters-kilde grupperes tross forskjellig opphav, uten tekstpåstand', () => {
    const rows = groupNewspaperRows([article('vg', 'Kari Nordmann', '<p>Ifølge Reuters er det vedtatt.</p>'), article('ap', 'Per Hansen', '<p>Reuters melder noe annet. Ifølge Reuters er det kjent.</p>')].map(article => ({ article })));
    expect(rows.map(x => x.attribution.originNames)).toEqual(expect.arrayContaining([['VG'], ['Aftenposten']]));
    expect(rows.map(x => x.groupKey)).toEqual(['ref:Reuters', 'ref:Reuters']);
    expect(rows.every(x => !x.groupKey?.startsWith('text:'))).toBe(true);
  });
});