import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { routeTree } from "@/routeTree.gen";
import { newsHead } from '@/lib/news-head';

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  it("matches a page for / instead of falling back to not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/");

    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });
  it('matches the requested public archive and methodology pages',()=>{
    const router=createRouter({routeTree,context:{queryClient:new QueryClient()}});
    expect(router.matchRoutes('/arkiv').at(-1)?.routeId).toBe('/arkiv');
    expect(router.matchRoutes('/metode').at(-1)?.routeId).toBe('/metode');
  });
  it('omits all three default front-page parameters',()=>{
    const router=createRouter({routeTree,context:{queryClient:new QueryClient()}});
    expect(router.buildLocation({to:'/',search:{filter:'alle',coverage:'alle',expanded:false}}).href).toBe('/');
  });
  it('preserves combined nondefault filter and view values',()=>{
    const router=createRouter({routeTree,context:{queryClient:new QueryClient()}});
    const url=router.buildLocation({to:'/',search:{filter:'utenriks',coverage:'mest',expanded:true}});
    expect(url.search).toEqual({filter:'utenriks',coverage:'mest',expanded:true});
    expect(url.searchStr).toContain('filter=utenriks');
    expect(url.searchStr).toContain('coverage=mest');
  });
  it('removes archive defaults without removing date and keyword',()=>{
    const router=createRouter({routeTree,context:{queryClient:new QueryClient()}});
    expect(router.buildLocation({to:'/arkiv',search:{date:'2026-11-20',q:'budsjett',filter:'alle',coverage:'alle',expanded:false}}).search).toEqual({date:'2026-11-20',q:'budsjett'});
    expect(router.buildLocation({to:'/arkiv',search:{date:'',q:'',filter:'alle',coverage:'alle',expanded:false}}).href).toBe('/arkiv');
  });
  it('normalizes old default links to the bare home path',()=>{
    const router=createRouter({routeTree,history:createMemoryHistory({initialEntries:['/?filter=alle&coverage=alle&expanded=false']}),context:{queryClient:new QueryClient()}});
    expect(router.buildLocation({search:true}).href).toBe('/');
  });
  it('retains the active state of legacy blindspot links',()=>{
    const router=createRouter({routeTree,history:createMemoryHistory({initialEntries:['/?filter=blindsone&expanded=true']}),context:{queryClient:new QueryClient()}});
    expect(router.buildLocation({search:true}).search).toEqual({coverage:'minst',expanded:true});
  });
  it.each(['/','/arkiv','/metode'])('self-references %s on the primary domain',path=>{
    const head=newsHead('Synoptikon','Norske nyheter',path);
    expect(head.links).toEqual([{rel:'canonical',href:`https://synoptikon.no${path}`}]);
    expect(head.meta.find(m=>'property' in m&&m.property==='og:url')?.content).toBe(`https://synoptikon.no${path}`);
    expect(head.meta.find(m=>'property' in m&&m.property==='og:image')?.content).toBe('https://synoptikon.no/synoptikon-share.png');
    expect(head.meta.find(m=>'name' in m&&m.name==='twitter:image')?.content).toBe('https://synoptikon.no/synoptikon-share.png');
  });
});
