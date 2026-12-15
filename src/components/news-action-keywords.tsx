import { Fragment } from 'react';
import { actionFields, markerSpans, type ActionFields, type ActionLine } from '@/lib/news-action-line';

export function NewsActionKeywords({ line }: { line: ActionLine | null }) {
  const fragments = line ? Object.entries(actionFields(line)) : [];
  if (!fragments.length) return null;
  return <div className="mt-1 flex flex-col items-start pt-2" aria-label="Siste utvikling">
    {fragments.map(([field, text], index) => {
      const { before, mark, after } = markerSpans(text, field as keyof ActionFields);
      return <Fragment key={field}>
        {index > 0 && <svg aria-hidden="true" focusable="false" width="12" height="18" viewBox="0 0 12 18" fill="none" className="ml-4 block h-[18px] w-3 shrink-0 text-marker-arrow">
          <path d="M6 1.5v12" stroke="currentColor" strokeWidth="1" strokeDasharray="1.5 2.5" strokeLinecap="round" />
          <path d="m3.5 11.5 2.5 3 2.5-3" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" />
        </svg>}
        <span data-field={field} className="marker-line">{before ? `${before} ` : ''}<span className={`marker-word ${field === 'V' ? 'marker-word-verb' : ''}`}>{mark}</span>{after ? ` ${after}` : ''}</span>
      </Fragment>;
    })}
  </div>;
}
