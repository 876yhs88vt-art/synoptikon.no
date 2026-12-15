import { describe, it, expect } from 'vitest';
import { extractPageCredits, mergeRssCredits, sourceIdentity } from '@/lib/news-page-credits';
import { newspaperDevelopments, newspaperHeadlines } from '@/lib/news';
import { classifyAttribution, groupNewspaperRows, hiddenGroupRows } from '@/lib/news-attribution';
const article = (source_id:string, author:string, text='Ifølge NRK er det avklart.', headline='Hendelse') => ({source_id,headline,summary:'',url:`https://test/${source_id}`,published_at:'2026-11-28T18:00:00Z',event_id:'e',tone:null,source_check:extractPageCredits(`<html><body><article><span class="byline">${author}</span><p>${text}</p></article></body></html>`,`https://test/${source_id}`)});
const group = (items:ReturnType<typeof article>[])=>groupNewspaperRows(items.map(article=>({article})));
describe('documented origin first',()=>{
 it('Moskva: three NTB papers stay together despite AFP on two rows',()=>{
  const rows=group([article('ap','NTB-AFP'),article('abc','NTB-AFP'),article('na','NTB')]);
  expect(rows.map(r=>r.groupKey)).toEqual(['origin:NTB','origin:NTB','origin:NTB']);
  expect(rows.filter(r=>r.attribution.compactLabel==='NTB + AFP')).toHaveLength(2);
 });
 it('Minde: identical headlines with NTB form one visible logical group',()=>{
  const rows=group([article('ap','NTB'),article('na','NTB'),article('vg','NTB')]);
  expect(rows.filter(r=>r.groupStart)).toHaveLength(1);expect(rows[0]?.attribution.groupLabel).toBe('NTB');expect(rows.every(r=>r.groupKey==='origin:NTB')).toBe(true);
 });
 it('Rauma: NRK references do not override NTB origin',()=>{
  const rows=group([article('ap','NTB'),article('na','NTB'),article('nrk','Kari Nordmann')]);
  expect(rows.filter(r=>r.groupKey==='origin:NTB')).toHaveLength(2);expect(rows.find(r=>r.article.source_id==='nrk')?.groupKey).toBeNull();
 });
 it('overlap chooses largest unique newsroom group, independent of arrival order',()=>{
  const data=[article('ap','NTB-AFP'),article('abc','NTB-AFP'),article('na','NTB'),article('vg','AFP')];
  const expected=group(data).map(r=>[r.article.source_id,r.groupKey]);
  expect(group([...data].reverse()).map(r=>[r.article.source_id,r.groupKey])).toEqual(expected);
  expect(group(data).filter(r=>r.groupKey==='origin:NTB')).toHaveLength(3);
 });
 it('shared references only group remaining rows',()=>{
  const rows=group([article('ap','NTB'),article('na','NTB'),article('vg','Kari Nordmann'),article('abc','Per Hansen')]);
  expect(rows.filter(r=>r.groupKey==='origin:NTB')).toHaveLength(2);expect(rows.filter(r=>r.attribution.groupLabel==='Viser til NRK')).toHaveLength(2);
 });
 it('identical headlines remain adjacent within the complete group',()=>{
  const rows=group([article('ap','NTB','x','Brann'),article('na','NTB','x','Annen tittel'),article('vg','NTB','x','Brann')]);
  const indexes=rows.flatMap((r,i)=>r.article.headline==='Brann'?[i]:[]);expect((indexes[1]??-10)-(indexes[0]??10)).toBe(1);
 });
 it('compact groups keep whole membership and report two hidden papers',()=>{
  const rows=group(['ap','na','vg','abc','db'].map(id=>article(id,'NTB')));
  expect(hiddenGroupRows(rows,rows.slice(0,3))).toEqual([{key:'origin:NTB',label:'NTB',hidden:2}]);expect(hiddenGroupRows(rows,rows)).toEqual([]);
 });
 it('publisher name with no authorship evidence is not Egen sak',()=>{
  const a=classifyAttribution(article('vg','','Foto: NTB. Politiet opplyser til NTB at det er avklart.'));
  expect(a.compactLabel).toBe('Uavklart');expect(a.names).toContain('NTB');
 });
 it('normalizes agency variants, en/em dash and compound bylines',()=>{
  expect(sourceIdentity('Norsk Telegrambyrå')).toBe(sourceIdentity('NTB'));
  for(const byline of ['NTB–TT','NTB—TT','NTB / Reuters','Norsk Telegrambyrå']){
   expect(article('ap',byline).source_check.assessment?.origin[0]?.id).toBe('ntb');
  }
 });
 it('metadata content before property is extracted (Nettavisen)',()=>{
  const c=extractPageCredits('<html><head><meta content="NTB og Stine Grøtting" property="article:author"></head><body><article><p>Hendelse.</p></article></body></html>','u');
  expect(c.assessment?.origin[0]?.name).toBe('NTB');expect(c.assessment?.journalists[0]?.name).toBe('Stine Grøtting');
 });
 it('TV2 button byline survives main content and corporate metadata',()=>{
  const c=extractPageCredits('<html><head><meta name="author" content="TV 2 AS"></head><body><main><button class="byline"><div><span>Sindre Camilo</span><span>Lode</span><p>Journalist</p></div></button><p>Nyhet.</p></main></body></html>','https://www.tv2.no/x');
  expect(c.assessment?.journalists[0]?.name).toBe('Sindre Camilo Lode');expect(c.assessment?.origin.map(x=>x.name)).toEqual(['TV 2']);
 });
 it('explicit source links retain only the actual link and evidence',()=>{
  const c=article('vg','Kari Nordmann','Dette skriver <a href="https://www.nrk.no/actual">NRK</a>.');
  expect(c.source_check.assessment?.media[0]).toMatchObject({name:'NRK',url:'https://www.nrk.no/actual',evidence:'Dette skriver NRK .'});
 });
 it('articles judged background stay background without changing coverage input',()=>{
  const fresh={...article('ap','NTB'),event_role:'aktuell'}, old={...article('vg','NTB'),published_at:'2026-11-28T12:00:00Z',event_role:'bakgrunn'};
  expect(newspaperDevelopments([old,fresh]).background.map(r=>r.article.source_id)).toEqual(['vg']);expect(newspaperDevelopments([old,fresh]).current.map(r=>r.article.source_id)).toEqual(['ap']);
 });
 it('same newspaper timestamp ties pick the same URL regardless of arrival',()=>{
  const a=article('ap','NTB'), b={...a,url:'https://test/ap/new'};
  expect(newspaperHeadlines([a,b])[0]?.article.url).toBe(newspaperHeadlines([b,a])[0]?.article.url);
 });
 it('page check adds journalists while retaining documented RSS agency',()=>{
  const c=mergeRssCredits(article('na','NTB og Stine Grøtting').source_check,'NTB');
  expect(c.assessment?.origin.map(x=>x.name)).toEqual(['NTB']);expect(c.assessment?.journalists[0]?.name).toBe('Stine Grøtting');
 });
});
