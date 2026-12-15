import { describe, it, expect } from 'vitest';
import { extractPageCredits } from '@/lib/news-page-credits';
import { compactEntries, dedupeRepeats, groupNewspaperRows, hiddenAngleGroups, selectCompactEntries } from '@/lib/news-attribution';
import { sharedAngleTone } from '@/lib/news-angle-variants';
const art = (source_id:string, author:string, headline:string, time='2026-11-28T18:00:00Z', signature=`text:${headline}`, tone:string|null='Nøktern') => {
  const source_check=extractPageCredits(`<html><body><article><span class="byline">${author}</span><p>Tekst.</p></article></body></html>`,`https://test/${source_id}`);
  if(source_check.assessment) source_check.assessment.textSignature=signature;
  return {source_id,headline,summary:'',url:`https://test/${source_id}/${headline.length}`,published_at:time,event_id:'e',tone,source_check};
};
const entries = (items:ReturnType<typeof art>[]) => compactEntries(groupNewspaperRows(items.map(article=>({article}))));
describe('kompakte vinkelgrupper', () => {
  it('identisk NTB-opphav og normalisert overskrift vises én gang med alle medier', () => {
    const e = entries([art('ap','NTB','Netanyahu  ber om «benådning»'),art('vg','NTB','Netanyahu ber om "benådning".'),art('na','NTB','Netanyahu ber om «benådning»'),art('abc','NTB','Netanyahu ber om «benådning»')]);
    expect(e).toHaveLength(1); expect(e[0]?.members).toHaveLength(4); expect(e[0]?.label).toBe('NTB');
  });
  it('ulike overskrifter er egne vinkler selv når brødtekstsignaturen er lik', () => {
    const e=entries([art('ap','NTB','Første overskrift',undefined,'same'),art('vg','NTB','En helt annen overskrift',undefined,'same')]);
    expect(e).toHaveLength(2);expect(e.map(x=>x.members.length)).toEqual([1,1]);
  });
  it('lik overskrift og opphav deles når brødteksten er utilgjengelig', () => {
    const e=entries([art('ap','NTB','Brann i Oslo',undefined,''),art('vg','NTB','Brann i Oslo',undefined,'')]);
    expect(e).toHaveLength(1);expect(e[0]?.members).toHaveLength(2);
  });
  it('lagret dokumentert forskjell deler lik overskrift i to varianter', () => {
    const items=[art('ap','NTB','Brann i Oslo',undefined,'one'),art('vg','NTB','Brann i Oslo',undefined,'two')];
    const base=groupNewspaperRows(items.map(article=>({article})));
    const split=compactEntries(base,false,[{id:'one',article_urls:[items[0]!.url],origin:['NTB'],headline:'Brann i Oslo',difference_evidence:'Ingressen fremhever ulike hovedutsagn.'},{id:'two',article_urls:[items[1]!.url],origin:['NTB'],headline:'Brann i Oslo',difference_evidence:'Ingressen fremhever ulike hovedutsagn.'}]);
    expect(split).toHaveLength(2);
  });
  it('identisk overskrift uten felles opphav slås ikke sammen', () => expect(entries([art('ap','Kari Nordmann','Samme tittel'),art('vg','Per Hansen','Samme tittel')])).toHaveLength(2));
  it('sammensatt byråkreditering kan dele NTB-vinkel uten å miste nøyaktig opphav', () => {
    const e=entries([art('ap','NTB-AFP','Samme overskrift'),art('na','NTB','Samme overskrift')]);
    expect(e).toHaveLength(1);expect(e[0]?.members.map(m=>m.attribution.compactLabel).sort()).toEqual(['NTB','NTB + AFP']);
  });
  it('motstridende toner på identisk presentasjon blir ett nøkternt felles merke', () => {
    const e=entries([art('ds','NTB','Samme overskrift',undefined,'','Nøktern'),art('na','NTB','Samme overskrift',undefined,'','Optimistisk')]);
    expect(sharedAngleTone(e[0]!.members.map(m=>m.article.tone))).toBe('Nøktern');
  });
  it('utvidelse teller skjulte varianter, ikke flere publiseringer av synlig vinkel', () => {
    const items=[art('ap','NTB','A'),art('vg','NTB','A'),art('na','NTB','B'),art('abc','NTB','C')];
    const all=entries(items);const visible=selectCompactEntries(all,2);
    expect(hiddenAngleGroups(all,visible)).toEqual([{key:'origin:NTB',label:'NTB',hidden:1}]);
  });
  it('kompakt prioriterer ulik presentasjon foran gjentakelser', () => {
    const e = entries([art('ap','NTB','A'),art('vg','NTB','A'),art('na','NTB','A'),art('db','Kari Nordmann','Annerledes vinkel','2026-11-28T17:00:00Z')]);
    expect(selectCompactEntries(e,3).map(x=>x.lead.article.headline)).toEqual(['A','Annerledes vinkel']);
  });
  it('eldre bakgrunn kommer etter siste utvikling', () => {
    const cur = compactEntries(groupNewspaperRows([art('ap','Kari Nordmann','Ny')].map(article=>({article}))));
    const bg = compactEntries(groupNewspaperRows(['vg','db','na'].map(id=>art(id,'Per Hansen',`Gammel ${id}`)).map(article=>({article}))),true);
    expect(selectCompactEntries([...cur,...bg],2).map(x=>x.background)).toEqual([false,true]);
  });
  it('fjerner gjentatt byline, beholder sammensatt kreditering', () => {
    expect(dedupeRepeats('Byline: NTB NTB')).toBe('Byline: NTB');
    expect(dedupeRepeats('Byline: NTB og Kari Nordmann')).toBe('Byline: NTB og Kari Nordmann');
  });
});
