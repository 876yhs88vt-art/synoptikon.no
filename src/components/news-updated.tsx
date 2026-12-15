import { Clock } from 'lucide-react';
import { lastSuccessfulRun, newsUpdateTime } from '@/lib/news-update-time';

type Job = { last_data_at?: string | null; last_success_at?: string | null; updated_at?: string | null } | null | undefined;
const full = (iso: string) => new Date(iso).toLocaleString('nb-NO', { timeZone: 'Europe/Oslo' });

export function NewsUpdated({ job, stories }: { job: Job; stories: { newest: string }[] }) {
  const data = newsUpdateTime(job?.last_data_at ?? job?.updated_at, stories);
  const run = lastSuccessfulRun(job?.last_success_at);
  return <p role="status" className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground">
    <Clock aria-hidden="true" className="size-3.5 shrink-0" />
    {data ? <span>Nyheter sist oppdatert: kl. <time dateTime={data.iso} title={full(data.iso)}>{data.clock}</time></span> : <span>Oppdateringstidspunkt ikke tilgjengelig</span>}
    {run && <span>· Siste vellykkede innhenting: kl. <time dateTime={run.iso} title={full(run.iso)}>{run.clock}</time></span>}
  </p>;
}
