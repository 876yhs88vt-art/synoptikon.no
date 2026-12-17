import { createFileRoute, stripSearchParams, useRouter } from '@tanstack/react-router';
import { queryOptions, useSuspenseQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { NewsCard } from '@/components/news-card';
import { NewsFilters } from '@/components/news-filters';
import { NewsUpdated } from '@/components/news-updated';
import { getNews } from '@/lib/news.functions';
import { SOURCES, isActiveSource, filterStories, parseNewsFilters, parseExpanded, parseSort, sortStories, splitByOsloDay } from '@/lib/news';
import { newsHead } from '@/lib/news-head';
import { useNewsView } from '@/hooks/use-news-view';
const newsQuery = queryOptions({ queryKey:['news'],queryFn:async()=>{try{return await getNews();}catch{await new Promise(r=>setTimeout(r,500));return getNews();}},staleTime:60000 });
export const Route = createFileRoute('/')({
 validateSearch:(s:Record<string,unknown>)=>({...parseNewsFilters(s),expanded:parseExpanded(s),...(parseSort(s)==='dekning'?{sort:'dekning' as const}:{})}),
 search:{middlewares:[stripSearchParams({filter:'alle',coverage:'alle',expanded:false})]},
 loader:({context})=>context.queryClient.ensureQueryData(newsQuery),
 head:()=>newsHead('Synoptikon – Norske nyheter, sett fra alle sider','Dagens nyheter fra 21 norske medier. Se hvem som dekker saken, og hvordan de presenterer den.','/'),
 component:Index,
 errorComponent:()=>{const router=useRouter();return <main className="mx-auto max-w-3xl px-5 py-12"><h1 className="font-display text-2xl">Nyhetene kunne ikke lastes</h1><Button className="mt-5" onClick={()=>router.invalidate()}>Prøv igjen</Button></main>;},
 notFoundComponent:()=> <p>Ingen nyhetsoversikt funnet.</p>,
});
function Index(){
 const {data}=useSuspenseQuery({...newsQuery,refetchInterval:60000});
 const search=Route.useSearch();const navigate=Route.useNavigate();
  const {resetGroups,changeExpanded}=useNewsView(expanded=>navigate({search:prev=>({...prev,expanded}),resetScroll:false}));
 const list=sortStories(filterStories(data.stories,search.filter,search.coverage),search.sort??'nyeste');
 const {today,earlier}=splitByOsloDay(list);
 return <main className="mx-auto max-w-4xl px-4 pb-12 pt-5 sm:px-8 sm:pt-7"><h1 className="sr-only">Synoptikon – Norske nyheter, sett fra alle sider</h1><div className="mb-5"><div className="mb-3"><p className="mb-1.5 text-sm leading-relaxed text-foreground">Dagens nyheter fra {SOURCES.filter(isActiveSource).length} norske medier. Se hvor saken kommer fra og hvordan den representeres.</p><NewsUpdated job={data.job} stories={data.stories}/></div><NewsFilters value={search.filter} coverage={search.coverage} onChange={filter=>navigate({search:prev=>({...prev,filter}),resetScroll:false})} onCoverageChange={coverage=>navigate({search:prev=>({...prev,coverage}),resetScroll:false})}/></div><div className="space-y-10 pt-3 sm:space-y-12">{today.map(story=><NewsCard key={story.id} story={story} expanded={search.expanded} resetGroups={resetGroups} onExpandedChange={changeExpanded}/>)}{earlier.length>0&&<div aria-hidden="true" className="flex items-center gap-3 pt-2"><span className="h-px flex-1 bg-border"/><span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">I går</span><span className="h-px flex-1 bg-border"/></div>}{earlier.map(story=><NewsCard key={story.id} story={story} expanded={search.expanded} resetGroups={resetGroups} onExpandedChange={changeExpanded}/>)}{!list.length&&<div className="border-t border-border py-16 text-center"><h2 className="font-display text-2xl">Ingen saker i dette utvalget</h2><p className="mt-3 text-sm text-muted-foreground">{data.job?.status==='running'?'Nyhetene hentes nå.':'Velg et annet filter eller kom tilbake senere.'}</p></div>}</div></main>;
}
