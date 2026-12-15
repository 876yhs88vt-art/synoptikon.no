import { describe, it, expect } from 'vitest';
import { classifyAttribution, groupNewspaperRows } from '@/lib/news-attribution';
const art = (source_id: string, headline: string, summary = '', t = '2026-11-24T10:00:00Z') => ({ url: `https://x/${source_id}/${headline}`, source_id, headline, summary, published_at: t, event_id: 'e', tone: null });
describe('kildeklassifisering', () => {
  it('NTB vises som NTB', () => expect(classifyAttribution(art('vg','Brann i Oslo','Det melder politiet. (NTB)')).label).toBe('NTB'));
  it('Reuters er kilde, ikke dokumentert opphav', () => { const a = classifyAttribution(art('ap','Nvidia granskes','ifølge Reuters.')); expect(a.label).toBe('Uavklart'); expect(a.names).toEqual(['Reuters']); });
  it('henvisninger dokumenterer kilder og innhenting, ikke opphav', () => {
    expect(classifyAttribution(art('nrk','ID-porten nede','opplyser Digitaliseringsdirektoratet til VG.')).sub).toBe('VG');
    const own = classifyAttribution(art('nrk','ID-porten nede','Det bekrefter rådgiver Sara Neziri overfor NRK.')); expect(own.label).toBe('Uavklart'); expect(own.assessment?.reporting[0]?.newsroom).toBe('NRK');
  });
  it('NTB-kreditering og egen omtale er separate observasjoner', () => expect(classifyAttribution(art('vg','X','VG erfarer at ... (NTB)')).label).toBe('NTB'));
  it('uten henvisning i ingress er status ikke avklart', () => expect(classifyAttribution(art('db','Sponsor brudd','Engelsk klubb avslutter.')).kind).toBe('ikke-avklart'));
});
describe('gruppering', () => {
  const rows = [art('db','Ukjent A'), art('vg','Brann','(NTB)'), art('nt','Ukjent B'), art('ap','Brann i natt','(NTB)', '2026-11-24T09:00:00Z')].map(article => ({ article, additional: 0 }));
  it('NTB-kreditering alene dokumenterer ikke samme tekst', () => {
    const out = groupNewspaperRows(rows);
    expect(out.map(r => r.groupKey)).toEqual(['origin:NTB','origin:NTB',null,null]);
  });
  it('rekkefølgen er stabil', () => expect(groupNewspaperRows([...rows].reverse()).map(r => r.article.url)).toEqual(groupNewspaperRows(rows).map(r => r.article.url)));
});
import { classifyAttribution as ca } from '@/lib/news-attribution';
import { it as it2, expect as ex2 } from 'vitest';
it2('ingress «ifølge Fiskeribladet» gir ekstern kilde', () => ex2(ca({ source_id: 'e24', headline: 'Konkurs', summary: 'Selskapet er konkurs, ifølge Fiskeribladet.' }).names).toContain('Fiskeribladet'));
