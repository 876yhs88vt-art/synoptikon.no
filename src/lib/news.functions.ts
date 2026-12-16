import { createServerFn } from '@tanstack/react-start';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Database } from '@/integrations/supabase/types';
import { rankStories, rankStoriesInWindow, searchStories, isActiveSource, SOURCES, type SourceStatus, type NewsArticle } from './news';

// Articles from sources that have been switched off must not count towards rankings or show up on cards.
const activeSourceIds = new Set(SOURCES.filter(isActiveSource).map(s => s.id as string));
const onlyActive = <T extends { source_id: string }>(list: T[]) => list.filter(a => activeSourceIds.has(a.source_id));
import { archiveWindow } from './news-archive';
import type { SourceCheck } from './news-page-credits';
import { normalizeActionLine } from './news-action-line';
import { ttlCached } from './ttl-cache';

const currentAddress=(url:string,articles:{storage_url:string;url:string}[])=>articles.find(a=>a.storage_url===url)?.url??url;
const publicAngleVariants = (value: unknown) => z.array(z.object({
  id: z.string(), article_urls: z.array(z.string()), origin: z.array(z.string()), headline: z.string(), difference_evidence: z.string().nullable().optional(),
})).catch([]).parse(value).map(({ difference_evidence: _internal, ...variant }) => variant);

export const getNews = createServerFn({ method: 'GET' }).handler(() => ttlCached('news', 60_000, async () => {
  const { runtimeEnv } = await import('./runtime-env.server');
  const url = await runtimeEnv('SUPABASE_URL'), key = await runtimeEnv('SUPABASE_PUBLISHABLE_KEY');
  if (!url || !key) throw new Error('Nyhetstjenesten er ikke tilgjengelig.');
  const db = createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: (input,init) => { const headers = new Headers(init?.headers); if (key.startsWith('sb_')) headers.delete('Authorization'); headers.set('apikey',key); return fetch(input,{ ...init,headers }); } } });
  const cutoff = new Date(Date.now()-86400000).toISOString();
  const articles: (NewsArticle & {storage_url:string})[] = [];
  for (let offset = 0; ; offset += 1000) {
    const result = await db.from('news_articles').select('url,source_id,headline,summary,published_at,event_id,tone,source_check,event_role,card_relevant,original_id,current_url,observed_at').is('superseded_by',null).gt('published_at',cutoff).order('url').range(offset,offset+999);
    if (result.error) { console.error('getNews articles query failed:', result.error.message, result.error.code); throw new Error('Nyhetene kunne ikke lastes.'); }
    articles.push(...result.data.map(a => ({ ...a, storage_url:a.url, url:a.current_url??a.url, source_check: a.source_check as SourceCheck | null })));
    if (result.data.length < 1000) break;
  }
  articles.splice(0, articles.length, ...onlyActive(articles));
  const eventIds = [...new Set(articles.flatMap(a => a.event_id ? [a.event_id] : []))];
  const events = [];
  for (let offset = 0; offset < eventIds.length; offset += 200) {
    const result = await db.from('news_events').select('id,title,scope,location,topic,angle_summary,angle_summary_at,angle_article_urls,angle_variants,keywords,action_line,action_line_at').in('id',eventIds.slice(offset,offset+200));
    if (result.error) { console.error('getNews events query failed:', result.error.message, result.error.code); throw new Error('Sakene kunne ikke lastes.'); }
    events.push(...result.data.map(event => ({ ...event, action_line: normalizeActionLine(event.action_line), angle_article_urls: z.array(z.string()).catch([]).parse(event.angle_article_urls).map(url=>currentAddress(url,articles)), angle_variants: publicAngleVariants(event.angle_variants).map(v=>({...v,article_urls:v.article_urls.map(url=>currentAddress(url,articles))})) })));
  }
  const job = await db.from('news_job').select('status,message,updated_at,sources,pending,last_run_at,last_success_at,last_data_at,last_processed').eq('id','fetch-news').maybeSingle();
  if (job.error) { console.error('getNews job query failed:', job.error.message, job.error.code); throw new Error('Innhentingsstatus kunne ikke lastes.'); }
  const sources = z.array(z.object({ id:z.string(), status:z.enum(['ok','error','unavailable']), count:z.number(), message:z.string().optional() })).safeParse(job.data?.sources);
  return { stories: rankStories(events,articles), job: job.data ? { status: job.data.status, message: job.data.message, updated_at: job.data.updated_at, pending: job.data.pending, last_run_at: job.data.last_run_at, last_success_at: job.data.last_success_at, last_data_at: job.data.last_data_at, last_processed: job.data.last_processed } : null, sources: sources.success ? sources.data as SourceStatus[] : [] };
}));
export const getArchive = createServerFn({ method:'GET' })
  .inputValidator(z.object({date:z.string().max(10),q:z.string().max(120)}))
  .handler(({data})=>ttlCached(`archive:${data.date}:${data.q.trim().toLowerCase()}`,120_000,async()=>{
    const window = archiveWindow(data.date);
    const { runtimeEnv } = await import('./runtime-env.server');
    const url=await runtimeEnv('SUPABASE_URL'),key=await runtimeEnv('SUPABASE_PUBLISHABLE_KEY');
    if (!url||!key) throw new Error('Arkivet er ikke tilgjengelig.');
    const db=createClient<Database>(url,key,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:(input,init)=>{const headers=new Headers(init?.headers);if(key.startsWith('sb_'))headers.delete('Authorization');headers.set('apikey',key);return fetch(input,{...init,headers});}}});
    const articles: (NewsArticle & {storage_url:string})[]=[];
    let truncated=false;
    for(let offset=0;offset<6000;offset+=1000){
      const result=await db.from('news_articles').select('url,source_id,headline,summary,published_at,event_id,tone,source_check,event_role,card_relevant,original_id,current_url,observed_at').is('superseded_by',null).gt('published_at',new Date(window.start).toISOString()).lte('published_at',new Date(window.end).toISOString()).order('published_at',{ascending:false}).order('url').range(offset,offset+999);
      if(result.error)throw new Error('Arkivet kunne ikke lastes.');
      articles.push(...result.data.map(a => ({ ...a, storage_url:a.url, url:a.current_url??a.url, source_check: a.source_check as SourceCheck | null })));
      if(result.data.length<1000)break;
      if(offset===5000)truncated=true;
    }
    articles.splice(0, articles.length, ...onlyActive(articles));
    const ids=[...new Set(articles.flatMap(a=>a.event_id?[a.event_id]:[]))];const events=[];
    for(let offset=0;offset<ids.length;offset+=200){
      const result=await db.from('news_events').select('id,title,scope,location,topic,angle_summary,angle_summary_at,angle_article_urls,angle_variants,keywords,action_line,action_line_at').in('id',ids.slice(offset,offset+200));
      if(result.error)throw new Error('Sakene kunne ikke lastes.');events.push(...result.data.map(event => ({ ...event, action_line: normalizeActionLine(event.action_line), angle_article_urls: z.array(z.string()).catch([]).parse(event.angle_article_urls).map(url=>currentAddress(url,articles)), angle_variants: publicAngleVariants(event.angle_variants).map(v=>({...v,article_urls:v.article_urls.map(url=>currentAddress(url,articles))})) })));
    }
    return {stories:searchStories(rankStoriesInWindow(events,articles,window.start,window.end),data.q),truncated};
  }));
