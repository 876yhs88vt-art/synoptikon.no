import { useEffect, useState } from 'react';
import { ArrowUpRight, Info, ChevronDown } from 'lucide-react';
import { MapIcon, GlobeIcon, PolitikkIcon, SamfunnIcon, KlimaIcon, OkonomiIcon, SikkerhetIcon, JusIcon, HelseIcon, TeknologiIcon } from '@/components/tag-icons';
import { Button } from '@/components/ui/button';
import { OpticalGlassButton } from '@/components/optical-glass-button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { SOURCES, cardArticles, type NewsStory, type Tone } from '@/lib/news';
import { articleAccess, compactEntries, dedupeRepeats, groupNewspaperRows, originLabel, publicCreditEvidence, type Attribution, type CompactEntry } from '@/lib/news-attribution';
import { cardVisibility, toggleGroup } from '@/lib/news-card-visibility';
import { sharedAngleTone } from '@/lib/news-angle-variants';
import { normalizeActionLine } from '@/lib/news-action-line';
import { NewsActionKeywords } from './news-action-keywords';
const toneClass: Record<Tone,string> = { Nøktern:'bg-tone-neutral text-tone-neutral-fg', Kritisk:'bg-tone-critical text-tone-critical-fg', Klikkagn:'bg-tone-click text-tone-click-fg', Optimistisk:'bg-tone-positive text-tone-positive-fg' };
const topicIcons: Record<string,(p:{className?:string})=>React.ReactElement> = { Politikk:PolitikkIcon, Økonomi:OkonomiIcon, 'Sikkerhet & konflikt':SikkerhetIcon, 'Jus & krim':JusIcon, 'Klima & miljø':KlimaIcon, Helse:HelseIcon, Teknologi:TeknologiIcon, Samfunn:SamfunnIcon };
const topicColor: Record<string,string> = { Politikk:'bg-tag-politikk', Økonomi:'bg-tag-okonomi', 'Sikkerhet & konflikt':'bg-tag-sikkerhet', 'Jus & krim':'bg-tag-jus', 'Klima & miljø':'bg-tag-klima', Helse:'bg-tag-helse', Teknologi:'bg-tag-teknologi', Samfunn:'bg-tag-samfunn' };
// Shared formatters: calling toLocale*String with options builds a new formatter every time, which was a large part of the render cost.
const cardDate = new Intl.DateTimeFormat('nb-NO',{day:'numeric',month:'short',timeZone:'Europe/Oslo'});
const cardTime = new Intl.DateTimeFormat('nb-NO',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Oslo'});
export const COMPACT_ROWS = 3;
export const coverageInfo = (period: string) => `Viser kvalifisert aktuell dekning i tilgjengelige åpne nyhetsstrømmer (RSS) for ${period}. Grå merker betyr at mediet ikke har en registrert, kvalifisert sak om utviklingen i strømmen. Flere medier med samme dokumenterte opphav og overskrift teller som flere publiserende medier, men én felles vinkel – ikke som uavhengige bekreftelser.`;
function SourceBadge({a,url,paper}:{a:Attribution;url:string;paper:string}) {
  const detail = a.assessment;
  const ownInformationLabel = (newsroom: string) => `${newsroom}${/[sxz]$/i.test(newsroom)?'’':'s'} egne opplysninger`;
  // Journalist names are never shown publicly; credits appear only as organisation and generic evidence.
  const origin = originLabel(a);
  const evidence = publicCreditEvidence(a);
  const observations = [
    ['Viser til', detail?.media ?? []], ['Eget innhentet materiale', detail?.reporting.filter(x=>x.newsroom && a.originNames?.includes(x.newsroom)) ?? []], ['Uttalelser innhentet av andre redaksjoner', detail?.reporting.filter(x=>!x.newsroom || !a.originNames?.includes(x.newsroom)) ?? []], ['Dokumenter og registre', detail?.documents ?? []], ['Personkilder (mottaker ikke fastslått)', detail?.people ?? []],
  ] as const;
  const originNames = [...new Set((detail?.origin ?? []).map(o => o.name))];
  return <Popover><PopoverTrigger asChild><Button variant="ghost" type="button" aria-label={`Kilde for ${paper}: Opphav ${origin}. Vis forklaring`} className="h-auto w-full min-w-0 flex-col items-start gap-1 whitespace-normal rounded-md bg-src-ntb px-1.5 py-1 text-left text-src-ntb-fg">
    <span className="w-full break-words text-[11px] leading-tight">{origin}</span>
    {evidence&&<span className="line-clamp-2 w-full break-words text-[10px] font-normal leading-tight text-src-ntb-fg">{dedupeRepeats(evidence)}</span>}
  </Button></PopoverTrigger><PopoverContent align="start" className="synoptikon-glass synoptikon-glass-panel max-h-[70vh] w-80 max-w-[calc(100vw-2rem)] space-y-3 overflow-y-auto text-xs leading-relaxed">
    <p><span className="text-muted-foreground">Publisert av: </span><span className="font-semibold">{a.publisher ?? paper}</span></p>
    <section><p className="font-semibold">Opphav: {origin}</p>
      {originNames.length>0?<p className="mt-1 text-muted-foreground">{originNames.join(', ')}</p>:<p className="mt-1 text-muted-foreground">Ingen tilstrekkelig tekstkreditering er funnet. Generiske forfatterdata som «… AS», felles kilder eller fotokreditering avgjør ikke opphavet.</p>}
      <p className="mt-1 text-muted-foreground"><span className="font-medium text-foreground">Grunnlag for opphavsmerking: </span>{evidence ?? 'Uavklart'}</p>
      <p className="mt-1 text-muted-foreground"><span className="font-medium text-foreground">Artikkeltilgang: </span>{articleAccess(a)}</p>
    </section>
    {detail&&observations.map(([label,items])=>items.length>0?<section key={label}><p className="font-semibold">{label}</p>{items.map((item,i)=>{
      const ownInformation = label==='Eget innhentet materiale' && item.newsroom;
      const knowledge = item.relation==='knowledge' || item.name.startsWith('Egne opplysninger hos ');
      const name = ownInformation ? `${ownInformationLabel(ownInformation)}${knowledge?'':` · ${item.name}`}` : item.name;
      return <div key={`${item.name}-${i}`} className="mt-1"><p>{item.url?<a href={item.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{name}</a>:name}{item.newsroom&&!ownInformation?` · innhentet av ${item.newsroom}`:''}</p><blockquote className="border-l-2 border-story-group pl-2 italic text-muted-foreground">{dedupeRepeats(item.evidence)}</blockquote></div>;
    })}</section>:null)}
    {detail&&!detail.media.length&&<p className="text-muted-foreground">Viser ikke til andre medier i tilgjengelig tekst.</p>}
    <p className="text-muted-foreground">{a.basis}</p>
    {a.checked&&<p className="text-[11px] text-muted-foreground"><span className="font-medium text-foreground">Kontrollert: </span>{a.checked}</p>}
    <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-4">Åpne originalartikkelen<ArrowUpRight className="size-3"/></a>
  </PopoverContent></Popover>;
}

export function NewsCard({story,expanded=false,resetGroups=0,onExpandedChange,coveragePeriod='de siste 24 timene',coverageLabel='siste 24 timer'}:{story:NewsStory;expanded?:boolean;resetGroups?:number;onExpandedChange?:(expanded:boolean)=>void;coveragePeriod?:string;coverageLabel?:string}) {
  const actionLine=normalizeActionLine(story.action_line);
  const hasHeading=!!actionLine;
  const [active,setActive]=useState<string|null>(null);
  const [localExpanded,setLocalExpanded]=useState(false);
  const [entryOverrides,setEntryOverrides]=useState<Set<string>>(new Set());
  const [openGroups,setOpenGroups]=useState<Set<string>>(new Set());
  useEffect(()=>{
    setEntryOverrides(new Set());setOpenGroups(new Set());setLocalExpanded(false);setActive(null);
  },[expanded,resetGroups]);
  const current=groupNewspaperRows(cardArticles(story.articles).map(article=>({article,additional:0})));
  // The same validated angle groups drive tone, compact rows, expansion and the saved comparison.
  const currentEntries=compactEntries(current,false,story.angle_variants??[]);
  const sharedTexts=currentEntries.flatMap(entry=>{
    const count=new Set(entry.members.map(m=>m.article.source_id)).size;
    return count>1?[{id:entry.key,label:entry.label??originLabel(entry.lead.attribution),count}]:[];
  });
  const sharedText=sharedTexts[0];
  const sharedTextSummary=sharedTexts.length===1&&sharedText?`${sharedText.count} medier deler én ${sharedText.label}-vinkel`:sharedTexts.length>1?`${sharedTexts.length} grupper med felles vinkel`:null;
  const visibility=cardVisibility(currentEntries,expanded||localExpanded,entryOverrides,openGroups,active!==null);
  const shown=visibility.shown;
  const compactKeys=new Set(visibility.compact.map(entry=>entry.key));
  const variantGroups=[...new Set(currentEntries.flatMap(entry=>entry.groupKey?[entry.groupKey]:[]))].flatMap(key=>{
    const entries=currentEntries.filter(entry=>entry.groupKey===key);
    const hidden=entries.filter(entry=>!compactKeys.has(entry.key)).length;
    const label=entries[0]?.label;
    return hidden>0&&label&&entries.some(entry=>compactKeys.has(entry.key))?[{key,label,hidden}]:[];
  });
  const toggleEntry=(key:string)=>setEntryOverrides(prev=>toggleGroup(prev,key));
  const changeList=()=>{
    const next=visibility.action==='expand';
    setEntryOverrides(new Set());setOpenGroups(new Set());setActive(null);
    if(onExpandedChange)onExpandedChange(next);else setLocalExpanded(next);
  };
  type Row=(typeof current)[number];
  const rowGrid='grid grid-cols-[4.5rem_minmax(0,1fr)_4.5rem] gap-x-2 gap-y-1 md:grid-cols-[5.5rem_8.5rem_minmax(0,1fr)_6rem] md:gap-x-3';
  const renderRow=(row:Row,tone:Tone|null,sharedCount=1)=>{
    const a=row.article;
    const source=SOURCES.find(s=>s.id===a.source_id);
    const highlighted=active===a.source_id||(active==='other'&&source&&!source.major);
    const date=new Date(a.published_at);
    return <div className={`${rowGrid} py-2.5 ${highlighted?'bg-accent':''} ${active&&!highlighted?'opacity-40':''}`}>
      <div className="col-start-1 row-span-2 row-start-1 self-start"><SourceBadge a={row.attribution} url={a.url} paper={source?.name??a.source_id}/></div>
      <div className="col-start-2 row-start-1 min-w-0 text-xs text-muted-foreground"><span className="break-words font-semibold">{source?.name??a.source_id}{sharedCount>1?' m.fl.':''}</span><time dateTime={a.published_at} className="mt-0.5 block text-[10px]">{cardDate.format(date)} · {cardTime.format(date)}</time></div>
      <a href={a.url} target="_blank" rel="noopener noreferrer" className="col-start-2 row-start-2 min-w-0 break-words text-sm leading-relaxed text-foreground underline-offset-4 hover:underline md:col-start-3 md:row-start-1">{a.headline}<ArrowUpRight className="ml-1 inline size-3 text-muted-foreground"/></a>
      <span className="col-start-3 row-span-2 row-start-1 min-w-0 self-start justify-self-end md:col-start-4">{tone?<span className={`inline-block max-w-full break-words rounded-full px-2 py-1 text-[10px] font-medium ${toneClass[tone]}`}>{tone}</span>:<span className="block text-right text-[10px] leading-tight text-muted-foreground">Vinkling ikke vurdert</span>}</span>
    </div>;
  };
  const renderEntries=(list:CompactEntry<Row>[],all:Row[],prefix:string)=><ul className="mt-1">{list.map((entry,i)=>{
    const groupStart=entry.groupKey?list.findIndex(e=>e.groupKey===entry.groupKey)===i:true;
    const size=new Set(all.filter(r=>r.groupKey===entry.groupKey).map(r=>r.article.source_id)).size;
    const memberCount=new Set(entry.members.map(m=>m.article.source_id)).size;
    const entryOpen=visibility.entryOpen(entry.key);
    const panelId=`entry-${story.id}-${prefix}-${i}`;
    const tone=sharedAngleTone(entry.members.map(m=>m.article.tone));
    return <li key={entry.key} className={i>0?'border-t border-story-border':''}>
      {entry.groupKey&&groupStart&&<p className="pt-2 text-[10px] font-medium text-muted-foreground">{entry.lead.attribution.groupLabel} · {size} medier</p>}
      {memberCount>1?<>
        {!entryOpen&&renderRow(entry.lead,tone,memberCount)}
        <ul id={panelId} hidden={!entryOpen}>{entryOpen&&entry.members.map(m=><li key={m.article.url}>{renderRow(m,sharedAngleTone([m.article.tone]))}</li>)}</ul>
        <div className={`${rowGrid} py-1`}><Button variant="ghost" size="sm" type="button" aria-expanded={entryOpen} aria-controls={panelId} onClick={()=>toggleEntry(entry.key)} className="col-span-2 col-start-2 h-auto min-h-7 justify-start whitespace-normal px-0 text-left text-[11px] md:col-start-2 md:col-span-3"><ChevronDown className={`size-3.5 shrink-0 transition-transform ${entryOpen?'rotate-180':''}`}/>{entry.label??originLabel(entry.lead.attribution)} · publisert hos {memberCount} medier</Button></div>
      </>:renderRow(entry.lead,sharedAngleTone([entry.lead.article.tone]))}
    </li>;
  })}</ul>;
  const covered=new Set(story.articles.filter(a=>a.event_role==='aktuell').map(a=>a.source_id));
  const other=SOURCES.filter(s=>!s.major&&covered.has(s.id));
  const TopicIcon=topicIcons[story.topic ?? ''] ?? SamfunnIcon;
  const PlaceIcon=story.scope==='Utenriks'?GlobeIcon:MapIcon;
  const placeColor=story.scope==='Utenriks'?'bg-tag-world':'bg-tag-place';
  return <article className="liquid-glass relative rounded-xl px-4 pb-4 sm:px-7 sm:pb-6">
    <div className="relative -mt-5 mb-3 flex max-w-full flex-wrap items-start gap-2.5 pl-0.5 sm:pl-0">
      <span className={`tag-chip tag-place ${placeColor}`}><span className="tag-icon"><PlaceIcon className="size-6 shrink-0"/></span><span className="tag-label break-words">{story.location || 'Sted ikke klassifisert'}</span></span>
      <span className={`tag-chip tag-topic ${topicColor[story.topic??'']??'bg-tag-sikkerhet'}`}><span className="tag-icon"><TopicIcon className="size-6 shrink-0"/></span><span className="tag-label break-words">{story.topic || 'Tema ikke klassifisert'}</span></span>
    </div>
    <NewsActionKeywords line={actionLine}/>
    <section className={hasHeading?'mt-3':'mt-1'} aria-label="Saken">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Saken</p>
      {hasHeading?<h3 className="mt-0.5 break-words font-sans text-base font-bold leading-[1.45] text-foreground sm:text-[17px]">{story.title}</h3>:<h2 className="mt-0.5 break-words font-sans text-base font-bold leading-[1.45] text-foreground sm:text-[17px]">{story.title}</h2>}
    </section>
    <section className="mt-2 text-left" aria-label="Hva avisene vektlegger"><p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Hva avisene vektlegger</p><p className="mt-0.5 break-words text-base font-normal leading-[1.45] text-foreground sm:text-[17px] md:max-w-[50%]">{story.angle_summary||(current.some(row=>row.article.headline.trim())?'Vinklingsbeskrivelsen er ikke klar ennå.':'For lite tilgjengelig artikkelgrunnlag til å beskrive vinklingen.')}</p></section>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"><span className="inline-flex flex-wrap items-center gap-x-1 gap-y-0.5"><span>Dekket av</span><strong className="font-medium text-foreground">{story.count} av {SOURCES.length} medier</strong><span>· {coverageLabel}</span>{sharedTextSummary&&<span>· {sharedTextSummary}</span>}<Popover><PopoverTrigger asChild><Button variant="ghost" size="icon" type="button" aria-label="Om dekningstallet" className="inline-flex size-6 items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Info className="size-3.5"/></Button></PopoverTrigger><PopoverContent className="w-72 text-xs leading-relaxed"><p>{coverageInfo(coveragePeriod)}</p>{sharedTexts.length>0&&<ul className="mt-2 space-y-1">{sharedTexts.map(group=><li key={group.id}>{group.count} medier · én felles {group.label}-vinkel</li>)}</ul>}</PopoverContent></Popover></span><span>Siste sak <time dateTime={story.newest} title={`Nyeste kvalifiserte artikkel i dette utvalget: ${new Date(story.newest).toLocaleString('nb-NO',{timeZone:'Europe/Oslo'})}`}>{new Date(story.newest).toLocaleTimeString('nb-NO',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Oslo'})}</time></span></div>
    <div className="mt-4 flex flex-wrap items-center gap-2" aria-label="Kilderadar">{SOURCES.filter(s=>s.major).map(s=><Button key={s.id} disabled={!covered.has(s.id)} aria-label={s.name} aria-pressed={active===s.id} title={s.name} onClick={()=>setActive(active===s.id?null:s.id)} size="icon" variant={covered.has(s.id)?'default':'outline'} className={`rounded-full text-[10px] font-bold shadow-none ${covered.has(s.id)?'h-9 w-9':'h-7 w-7 border-story-border bg-transparent text-muted-foreground disabled:opacity-100'} ${active===s.id?'ring-2 ring-ring ring-offset-2 ring-offset-card':''}`}>{s.short}</Button>)}{other.length>0&&<Button size="sm" variant="default" className="shadow-none" aria-pressed={active==='other'} onClick={()=>setActive(active==='other'?null:'other')}>+ {other.length} andre</Button>}</div>
    <div aria-hidden="true" className={`mt-4 ${rowGrid} border-b border-story-border pb-1.5 text-[10px] font-semibold uppercase text-muted-foreground`}><span>Kilde</span><span>Avis<span className="block font-normal md:hidden">Originaloverskrift</span></span><span className="hidden md:block">Originaloverskrift</span><span className="text-right">Vinkling</span></div>
    {renderEntries(shown,current,'cur')}
    {!expanded&&!localExpanded&&active===null&&variantGroups.map(g=><Button key={g.key} variant="ghost" size="sm" aria-expanded={openGroups.has(g.key)} className="mt-2 h-auto max-w-full whitespace-normal px-2 text-xs text-muted-foreground" onClick={()=>setOpenGroups(prev=>toggleGroup(prev,g.key))}><ChevronDown className={`size-3.5 shrink-0 transition-transform ${openGroups.has(g.key)?'rotate-180':''}`}/>{openGroups.has(g.key)?'Skjul':'Vis'} {g.hidden} {g.hidden===1?'annen variant':'andre varianter'} fra {g.label}</Button>)}
    {visibility.action&&<OpticalGlassButton size="sm" className="mt-2 h-8 px-3 text-xs" onClick={changeList}><ChevronDown className={`size-3.5 transition-transform ${visibility.action==='compact'?'rotate-180':''}`}/>{visibility.action==='compact'?'Tilbake til kompakt':'Se alle saker'}</OpticalGlassButton>}
  </article>;
}
