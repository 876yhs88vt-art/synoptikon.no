import { describe, it, expect } from 'vitest';
import { extractPageCredits } from '@/lib/news-page-credits';
import { classifyAttribution } from '@/lib/news-attribution';
const page = (head: string, body: string) => `<html><head>${head}</head><body><article>${body}</article></body></html>`;
const docPage = page('<meta property="article:author" content="NTB" />', '<h1>Forsvarsbygg har inngått milliardkontrakt</h1><span class="byline"><img alt="NTB" src="ntb.jpg"><a href="/skribent/ntb">NTB</a></span><span class="byline-date">24.11.2026 18:32</span><p>Sier forsvarsministeren i en <a href="https://kommunikasjon.ntb.no/pressemelding/1">pressemelding</a>.</p><p class="txt">(©NTB)</p>');
const art = (source_check: ReturnType<typeof extractPageCredits>, source_id = 'document') => ({ source_id, headline: 'Forsvarsbygg har inngått milliardkontrakt', summary: 'Kontrakten gjelder ubåtanlegg.', source_check });
describe('kilde fra artikkelsiden', () => {
  it('Document-artikkelen med NTB i byline gir NTB', () => {
    const a = classifyAttribution(art(extractPageCredits(docPage, 'https://www.document.no/x', '2026-11-24T18:00:00Z')));
    expect(a.label).toBe('NTB');
    expect(a.assessment?.origin[0]?.location).toBe('byline');
    expect(a.publisher).toBe('Document');
  });
  it('NTB bare i fotokreditering gir ikke NTB som tekstkilde', () => {
    const c = extractPageCredits(page('', '<figure><img src="NTB_1.jpg" alt="x"><figcaption>Foto: Ole Berg-Rusten / NTB</figcaption></figure><p>Tekst uten kilde.</p>'), 'u');
    expect(c.credits.some(x => x.role === 'ntb')).toBe(false);
    expect(c.photo_only_ntb).toBe(true);
    expect(classifyAttribution(art(c)).label).toBe('Uavklart');
  });
  it('lenke til NTB Kommunikasjon alene gir ikke NTB', () => expect(extractPageCredits(page('', '<p>Se <a href="https://kommunikasjon.ntb.no/p">pressemelding</a>.</p>'), 'u').credits).toEqual([]));
  it('journalist og NTB bevares separat uten å anta samarbeid', () => {
    const a = classifyAttribution(art(extractPageCredits(page('', '<span class="byline">Av NTB og Kari Nordmann</span><p>x</p>'), 'u')));
    expect(a.label).toBe('NTB'); expect(a.assessment?.journalists.map(x=>x.name)).toEqual(['Kari Nordmann']);
  });
  it('mislykket henting og manglende kilde holdes adskilt', () => {
    expect(classifyAttribution({ ...art({ status: 'feilet', checked_at: '2026-11-24T18:00:00Z', url: 'u', credits: [] }), summary: 'Ingen kilde.' }).kind).toBe('ikke-hentet');
    expect(classifyAttribution({ source_id: 'vg', headline: 'X', summary: 'Ingen kilde.' }).kind).toBe('ikke-avklart');
    expect(classifyAttribution({ source_id: 'vg', headline: 'X', summary: '' }).label).toBe('Uavklart');
  });
});
describe('rydding av byline', () => {
  const credits = (b: string) => extractPageCredits(page('', `<span class="byline">${b}</span><p>x</p>`), 'u').credits.map(c => `${c.name}:${c.role}`);
  it('gjentatte navn slås sammen', () => expect(credits('NTB NTB NTB')).toEqual(['NTB:ntb']));
  it('fotokreditering og knappetekst i byline tas ikke med', () => expect(credits('NTB, Foto: Tor Erik Schrøder, Tips oss Del')).toEqual(['NTB:ntb']));
  it('rolleord fjernes fra journalistnavn', () => expect(credits('Tommy Flatby Journalist')).toEqual(['Tommy Flatby:journalist']));
});
describe('kilder i brødteksten (stikkprøve 24. nov)', () => {
  const body = (t: string) => extractPageCredits(page('', `<article><p>Teaser</p></article>`) .replace('</body>', `<article><span class="byline">Kari Nordmann</span><p>${t}</p></article></body>`), 'u');
  it('«ifølge NRK» og «ifølge Fiskeribladet» gir eksterne medier', () => {
    const a = classifyAttribution(art(body('Gjelden er 125 millioner, ifølge NRK. Den ble pågrepet, ifølge Fiskeribladet.'), 'e24'));
    expect(a.label).toBe('E24'); expect(a.names).toEqual(expect.arrayContaining(['NRK', 'Fiskeribladet']));
  });
  it('sitat «til NTB» er en kildehenvisning, ikke tekstleverandør', () => expect(classifyAttribution(art(body('Tirsdag sier Gram til NTB at det er krevende.'), 'abc')).label).toBe('ABC Nyheter'));
  it('«sier til The New York Times» fanges', () => expect(body('Han sier til The New York Times at det går tregt.').credits.map(c => c.name)).toContain('The New York Times'));
  it('politiet og Lovdata er informasjonskilder, ikke tekstkilde', () => {
    const a = classifyAttribution(art(body('Boten er 62 500 kroner, ifølge Lovdata. Mannen er siktet, ifølge politiet.'), 'db'));
    expect(a.label).toBe('Dagbladet'); expect(a.informationSources).toEqual(['Lovdata', 'politiet']);
  });
  it('avisens omtale av seg selv teller ikke som ekstern', () => expect(classifyAttribution(art(body('Dette skriver Klassekampen.'), 'kk')).label).toBe('Klassekampen'));
});
describe('nestede artikler og NTB-byline', () => {
  it('teaser-<article> inni hovedartikkelen kutter ikke brødteksten', () => {
    const c = extractPageCredits('<html><body><article><span class="byline">Kari Nordmann</span><p>Innledning.</p><article>Les også</article><p>Gjelden er stor, ifølge NRK.</p></article></body></html>', 'u');
    expect(c.credits.map(x => x.name)).toContain('NRK');
  });
  it('«NTB-Ann Fredriksen» gir NTB og journalist', () => expect(extractPageCredits(page('', '<span class="byline">NTB-Ann Fredriksen</span>'), 'u').credits.map(c => `${c.name}:${c.role}`)).toEqual(['NTB:ntb', 'Ann Fredriksen:journalist']));
});
