import { selectCompactEntries, type Attribution, type CompactEntry } from './news-attribution';
import type { NewsArticle } from './news';

type Row = { article: NewsArticle; groupKey: string | null; attribution: Attribution };
export function toggleGroup(keys: ReadonlySet<string>, key: string) {
  const next = new Set(keys);
  if (next.has(key)) next.delete(key); else next.add(key);
  return next;
}

/** Selection, actual publication visibility and the list action share one calculation. */
export function cardVisibility<T extends Row>(entries: CompactEntry<T>[], expanded: boolean, entryOverrides: ReadonlySet<string>, openGroups: ReadonlySet<string>, radarActive = false) {
  const fullList = expanded || radarActive;
  const compact = selectCompactEntries(entries, 3);
  const compactKeys = new Set(compact.map(entry => entry.key));
  const shown = fullList ? entries : entries.filter(entry => compactKeys.has(entry.key) || (entry.groupKey !== null && openGroups.has(entry.groupKey)));
  const entryOpen = (key: string) => fullList ? !entryOverrides.has(key) : entryOverrides.has(key);
  const total = entries.reduce((sum, entry) => sum + entry.members.length, 0);
  const visible = shown.reduce((sum, entry) => sum + (entryOpen(entry.key) ? entry.members.length : Math.min(1, entry.members.length)), 0);
  const modified = expanded || radarActive || shown.length > compact.length || shown.some(entry => entry.members.length > 1 && entryOpen(entry.key));
  const action: 'expand' | 'compact' | null = visible < total ? 'expand' : modified ? 'compact' : null;
  return { compact, shown, entryOpen, visible, hidden: total - visible, action };
}