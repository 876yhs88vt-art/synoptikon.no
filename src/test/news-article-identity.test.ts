import { describe, expect, it } from 'vitest';
import { mergeOriginalArticles, originalArticleKey, stableArticleId } from '@/lib/news-article-identity';
import { cardArticles, coverageCount, type NewsArticle } from '@/lib/news';
import { groupNewspaperRows, compactEntries, selectCompactEntries } from '@/lib/news-attribution';
import { refreshInput } from '@/lib/news-classification';
import { buildAngleGroups } from '@/lib/news-angle-variants';
import { extractPageCredits } from '@/lib/news-page-credits';

const prefix='https://www.aftenposten.no/norge/i/ezK87Q/';
const check=extractPageCredits('<article><div class="byline">NTB</div><p>Brann i Holmestrand.</p></article>',prefix+'ny');
const base:NewsArticle={url:prefix+'ny',source_id:'ap',headline:'Gårdsbrann i Holmestrand – flere hundre griser må avlives',summary:'Flere hundre griser må avlives etter den samme brannen.',published_at:'2026-11-28T18:45:23Z',observed_at:'2026-11-28T22:34:04Z',event_id:'fire',event_role:'aktuell',tone:'Nøktern',source_check:check};
const aliases:NewsArticle[]=[{...base,url:prefix+'eksplosjonsfare',headline:'Flere hundre griser evakueres',observed_at:'2026-11-28T18:50:07Z'},{...base,url:prefix+'avlives-melder-nrk',observed_at:'2026-11-28T21:15:06Z'},base];

describe('publisher-scoped original article identity',()=>{
 it('identifies all three Holmestrand URL versions as ezK87Q',()=>{
  expect(aliases.map(a=>stableArticleId(a.source_id,a.url))).toEqual(['ezK87Q','ezK87Q','ezK87Q']);
  expect(mergeOriginalArticles(aliases)).toEqual([base]);
 });
 it('uses latest observation rather than unchanged publication time or headline ordering',()=>{
  expect(mergeOriginalArticles([...aliases].reverse())[0]?.headline).toBe(base.headline);
  expect(mergeOriginalArticles(aliases)[0]?.url).toBe(prefix+'ny');
 });
 it('keeps publisher identity and different original IDs independent',()=>{
  expect(originalArticleKey(base)).not.toBe(originalArticleKey({...base,source_id:'vg'}));
  expect(mergeOriginalArticles([base,{...base,url:prefix.replace('ezK87Q','Other1')+'ny'}])).toHaveLength(2);
 });
 it('does not conflate unrelated query-addressed articles without supported IDs',()=>{
  expect(stableArticleId('unknown','https://example.no/article?id=1')).not.toBe(stableArticleId('unknown','https://example.no/article?id=2'));
 });
 it('retains documented credits when the latest content alias has no saved source assessment',()=>{
  expect(mergeOriginalArticles([base,{...base,source_check:null,observed_at:'2026-11-28T23:00:00Z',url:prefix+'latest'}])[0]?.source_check).toEqual(check);
 });
 it('deduplicates before source grouping and selecting three compact rows while retaining an independent fire article',()=>{
  const independent={...base,url:'https://www.aftenposten.no/norge/i/Other1/egen',headline:'Politiet undersøker brannårsaken'};
  const rows=groupNewspaperRows([...aliases,independent].map(article=>({article})));
  expect(rows.filter(r=>stableArticleId(r.article.source_id,r.article.url)==='ezK87Q')).toHaveLength(1);
  expect(cardArticles([...aliases,independent])).toHaveLength(2);
  expect(selectCompactEntries(compactEntries(rows),3)).toHaveLength(2);
  expect(coverageCount([...aliases,independent])).toBe(1);
 });
 it('keeps one shared NTB angle expandable into distinct publishers, not URL aliases',()=>{
  const syndicated={...base,source_id:'na',url:'https://www.nettavisen.no/nyhet/s/80-95-123456'};
  const entries=compactEntries(groupNewspaperRows([...aliases,syndicated].map(article=>({article}))));
  expect(entries).toHaveLength(1);
  expect(entries[0]?.members.map(r=>r.article.source_id).sort()).toEqual(['ap','na']);
 });
 it('merges original URL aliases before refresh selection and shared-angle analysis',()=>{
  const articles=aliases.map(a=>({source:'Aftenposten',url:a.url,headline:a.headline,summary:a.summary??'',published_at:a.published_at,observed_at:a.observed_at??'',id:a.url,origin:['NTB']}));
  expect(refreshInput(articles).latest_status).toHaveLength(1);
  expect(refreshInput(articles).latest_status[0]?.headline).toBe(base.headline);
  expect(buildAngleGroups(articles)).toHaveLength(1);
  expect(buildAngleGroups(articles)[0]?.article_ids).toHaveLength(1);
 });
});