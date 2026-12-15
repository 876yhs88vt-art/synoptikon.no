import { OpticalSegmented } from '@/components/optical-glass-button';
import type { CoverageFilter } from '@/lib/news';
export type GeographyFilter = 'alle' | 'innenriks' | 'utenriks';
export const FILTERS: readonly {value:GeographyFilter;label:string}[] = [{value:'alle',label:'Alle'},{value:'utenriks',label:'Utenriks'},{value:'innenriks',label:'Innenriks'}];
export const COVERAGE_FILTERS: readonly {value:CoverageFilter;label:string}[] = [{value:'alle',label:'Alle'},{value:'mest',label:'Mest dekket'},{value:'minst',label:'Minst dekket'}];
// Both rows share one option width, so the two controls end at the same edge.
const SPAN = 100;
export type NewsFilterProps={value:GeographyFilter;coverage:CoverageFilter;onChange:(value:GeographyFilter)=>void;onCoverageChange:(value:CoverageFilter)=>void};
export function NewsFilters({value,coverage,onChange,onCoverageChange}:NewsFilterProps) {
  const geoIndex=Math.max(0,FILTERS.findIndex(f=>f.value===value));
  const coverageIndex=Math.max(0,COVERAGE_FILTERS.findIndex(f=>f.value===coverage));
  const geography=<OpticalSegmented label="Geografi" span={SPAN} options={FILTERS.map(f=>({key:f.value,label:f.label}))} active={geoIndex} onSelect={i=>onChange(FILTERS[i]?.value??'alle')}/>;
  const coverageControl=<OpticalSegmented label="Dekning" span={SPAN} options={COVERAGE_FILTERS.map(f=>({key:f.value,label:f.label}))} active={coverageIndex} onSelect={i=>onCoverageChange(COVERAGE_FILTERS[i]?.value??'alle')}/>;
  return <div className="flex flex-col items-start gap-3 py-1">
  {geography}{coverageControl}
  </div>;
}
