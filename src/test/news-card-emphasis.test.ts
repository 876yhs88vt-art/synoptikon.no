import { describe, expect, it } from 'vitest';
import { parseRefresh, refreshInput, parseArticleRoles, type RefreshArticle } from '@/lib/news-classification';
import { cardArticles, coverageCount, rankStoriesInWindow, type NewsArticle } from '@/lib/news';

const article: RefreshArticle={id:'a1',url:'https://vg.no/test',source:'VG',headline:'Brann i grisefjøs',summary:'Politiet evakuerer naboer på grunn av eksplosjonsfare.',published_at:'2026-11-28T12:00:00Z',origin:['VG']};
function refresh(articles:RefreshArticle[], description:string|null){
 const input=refreshInput(articles);
 const context=new Map([['e',{current:new Map(articles.flatMap(a=>a.id?[[a.id,input.presentation(a)] as const]:[])),all:new Map(articles.flatMap(a=>a.id&&a.url?[[a.id,a.url] as const]:[])),angleGroups:input.angle_groups}]]);
 return parseRefresh({events:[{id:'e',title:'Brann i grisefjøs',angle_summary:description,angle_group_refs:input.angle_groups.map(g=>({group_id:g.group_id,media:g.media}))}]},new Map([['e',articles.length]]),context)[0];
}
describe('descriptions independent of coverage breadth',()=>{
 it('accepts a grounded description for one medium',()=>{
  const description='VG fremhever evakueringen av naboer på grunn av eksplosjonsfare.';
  expect(refresh([article],description)?.angle_summary).toBe(description);
  expect(refresh([article],description)?.angle_group_urls).toEqual(['https://vg.no/test']);
 });
 it('accepts one common agency emphasis with two publishing media',()=>{
  const description='Nettavisen og Dagsavisen fremhever evakueringen i den felles NTB-meldingen.';
  expect(refresh([{...article,source:'Nettavisen',origin:['NTB']},{...article,id:'a2',url:'https://ds.no/test',source:'Dagsavisen',origin:['NTB']}],description)?.angle_summary).toBe(description);
 });
 it('rejects an unqualified analysis when only a headline exists',()=>{
  expect(refresh([{...article,summary:''}],'VG fremhever evakueringen.')?.angle_summary).toBeNull();
  const description='I overskriften fremhever VG brannen i grisefjøset.';
  expect(refresh([{...article,summary:''}],description)?.angle_summary).toBe(description);
 });
 it('does not invent a description when analysis is missing',()=>{
  expect(refresh([article],null)?.angle_summary).toBeNull();
 });
 it('keeps a one-medium dated description when its article belongs to that period',()=>{
  const a:NewsArticle={url:article.url??'',headline:article.headline,source_id:'vg',published_at:article.published_at,event_id:'e',event_role:'aktuell',tone:null};
  const event={id:'e',title:'Brann',angle_summary:'Vurdert beskrivelse',angle_summary_at:article.published_at,angle_article_urls:[a.url]};
  expect(rankStoriesInWindow([event],[a],Date.parse('2026-11-28T00:00:00Z'),Date.parse('2026-11-29T00:00:00Z'))[0]?.angle_summary).toBe(event.angle_summary);
  expect(rankStoriesInWindow([{...event,angle_summary_at:'2026-11-29T12:00:00Z'}],[a],Date.parse('2026-11-28T00:00:00Z'),Date.parse('2026-11-29T00:00:00Z'))[0]?.angle_summary).toBeNull();
 });
});
describe('same incident does not change current coverage',()=>{
 it('includes assessed earlier fire coverage once but excludes another incident and pending articles',()=>{
  const a:NewsArticle={url:'new',source_id:'nrk',headline:'Griser avlives',published_at:article.published_at,event_id:'e',event_role:'aktuell',tone:null};
  const earlier={...a,url:'evacuation',source_id:'vg',event_role:'bakgrunn',card_relevant:true};
  const rows=[a,earlier,earlier,{...earlier,url:'other-fire',card_relevant:false},{...earlier,url:'unchecked',card_relevant:null},{...a,url:'pending',event_role:'vurderes',card_relevant:true}];
  expect(cardArticles(rows).map(a=>a.url)).toEqual(['new','evacuation']);
  expect(coverageCount(rows)).toBe(1);
 });
 it('preserves the background role while accepting same-incident list membership',()=>{
  const parsed=parseArticleRoles({events:[{id:'e',article_roles:[{article_id:'a1',role:'bakgrunn',in_card:true,reason:'Evakuering under den samme gårdsbrannen.'}]}]},new Map([['e',new Map([['a1','evacuation']])]]));
  expect(parsed[0]?.article_roles[0]).toMatchObject({url:'evacuation',role:'bakgrunn',in_card:true});
 });
});