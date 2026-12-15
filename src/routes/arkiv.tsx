import { createFileRoute, stripSearchParams, useRouter } from '@tanstack/react-router';
import { queryOptions, useSuspenseQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Search, CalendarDays, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NewsCard } from '@/components/news-card';
import { NewsFilters } from '@/components/news-filters';
import { NewsUpdated } from '@/components/news-updated';
import { getArchive, getNews } from '@/lib/news.functions';
import { filterStories, parseNewsFilters, parseExpanded, parseSort, sortStories } from '@/lib/news';
import { osloDate } from '@/lib/news-archive';
import { newsHead } from '@/lib/news-head';
import { useNewsView } from '@/hooks/use-news-view';
const archiveQuery=(date:string,q:string)=>queryOptions({queryKey:['archive',date,q],queryFn:()=>getArchive({data:{date,q}}),staleTime:60000});
const statusQuery=queryOptions({queryKey:['news'],queryFn:()=>getNews(),staleTime:60000});
export const Route=createFileRoute('/arkiv')({
 validateSearch:(s:Record<string,unknown>)=>({date:typeof s['date']==='string'?s['date']:'',q:typeof s['q']==='string'?s['q']:'',...parseNewsFilters(s),expanded:parseExpanded(s),...(parseSort(s)==='dekning'?{sort:'dekning' as const}:{})}),
 search:{middlewares:[stripSearchParams({date:'',q:'',filter:'alle',coverage:'alle',expanded:false})]},
 loaderDeps:({search})=>({date:search.date.slice(0,10),q:search.q.slice(0,120)}),
 loader:async({context,deps})=>{const [archive]=await Promise.all([context.queryClient.ensureQueryData(archiveQuery(deps.date,deps.q)),context.queryClient.ensureQueryData(statusQuery)]);return archive;},
 head:()=>newsHead('Arkiv – Synoptikon','Finn tidligere nyhetshendelser og sammenlign overskrifter fra norske redaksjoner. Søk på stikkord eller velg dato.','/arkiv'),
 component:Archive,
 errorComponent:()=>{const router=useRouter();return <main className="mx-auto max-w-3xl px-5 py-12"><h1 className="font-display text-2xl">Arkivet kunne ikke lastes</h1><p className="my-4 text-sm text-muted-foreground">Kontroller datoen og prøv igjen.</p><Button onClick={()=>router.navigate({to:'/arkiv',search:{date:'',q:'',filter:'alle',coverage:'alle',expanded:false}})}>Nullstill søket</Button></main>;},
 notFoundComponent:()=> <p>Arkivet finnes ikke.</p>,
});
function Archive(){
 const search=Route.useSearch(); const navigate=Route.useNavigate();
 const {resetGroups,changeExpanded}=useNewsView(expanded=>navigate({search:prev=>({...prev,expanded}),resetScroll:false}));
 const {data}=useSuspenseQuery(archiveQuery(search.date.slice(0,10),search.q.slice(0,120)));
 const {data:latest}=useSuspenseQuery({...statusQuery,refetchInterval:60000});
 const list=sortStories(filterStories(data.stories,search.filter,search.coverage),search.sort??'nyeste');
 return <main className="mx-auto max-w-4xl px-4 py-7 sm:px-8 sm:py-10"><header className="mb-6"><p className="mb-2 text-xs text-muted-foreground">Synoptikon / Arkiv</p><h1 className="font-display text-3xl font-semibold">Arkiv</h1><div className="mt-3"><NewsUpdated job={latest.job} stories={latest.stories}/></div></header><ArchiveSearch key={`${search.date}|${search.q}`} date={search.date} query={search.q} onSearch={(date,q)=>navigate({search:prev=>({...prev,date,q})})}/><div className="my-5"><NewsFilters value={search.filter} coverage={search.coverage} onChange={filter=>navigate({search:prev=>({...prev,filter}),resetScroll:false})} onCoverageChange={coverage=>navigate({search:prev=>({...prev,coverage}),resetScroll:false})}/></div><p role="status" className="mb-5 text-xs text-muted-foreground">{list.length} saker{data.truncated?' · Utvalget er stort – velg en dato for alle treff.':''}</p><div className="space-y-10 pt-3 sm:space-y-12">{list.map(story=><NewsCard key={story.id} story={story} expanded={search.expanded} resetGroups={resetGroups} onExpandedChange={changeExpanded} coveragePeriod={search.date?`valgt dato (${search.date})`:'hele den lagrede historikken'} coverageLabel={search.date||'lagret historikk'}/>)}{!list.length&&<div className="border-t border-border py-14 text-center"><h2 className="font-display text-2xl">Ingen saker funnet</h2><p className="mt-3 text-sm text-muted-foreground">Prøv en annen dato eller et annet stikkord.</p></div>}</div></main>;
}
function ArchiveSearch({date,query,onSearch}:{date:string;query:string;onSearch:(date:string,q:string)=>void}){
 const [day,setDay]=useState(date),[q,setQ]=useState(query);
 return <form onSubmit={e=>{e.preventDefault();onSearch(day,q.trim());}} className="flex flex-wrap gap-3"><label className="relative min-w-0 flex-1 basis-56"><span className="sr-only">Søk på stikkord</span><Search className="absolute left-3 top-3 size-4 text-muted-foreground"/><Input type="search" value={q} maxLength={120} onChange={e=>setQ(e.target.value)} placeholder="Søk på stikkord" className="h-10 bg-card pl-9"/></label><label className="relative"><span className="sr-only">Velg dato</span><CalendarDays className="absolute left-3 top-3 size-4 text-muted-foreground"/><Input type="date" value={day} max={osloDate()} onChange={e=>setDay(e.target.value)} className="h-10 w-44 bg-card pl-9"/></label><Button type="submit" className="h-10"><Search/>Søk</Button>{(day||q)&&<Button type="button" variant="ghost" size="icon" className="h-10 w-10" aria-label="Nullstill søket" title="Nullstill søket" onClick={()=>{setDay('');setQ('');onSearch('','');}}><X/></Button>}</form>;
}
