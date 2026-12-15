import { describe, it, expect } from 'vitest';
import { sortStories, parseSort } from '@/lib/news';
const s = [{ id: 'a', newest: '2026-11-25T14:11:00Z' }, { id: 'b', newest: '2026-11-25T22:50:00Z' }];
describe('sortering', () => {
  it('standard beholder dekningsrekkefølge', () => { expect(sortStories(s, 'dekning').map(x => x.id)).toEqual(['a', 'b']); });
  it('nyeste sorterer etter siste artikkel', () => { expect(sortStories(s, 'nyeste').map(x => x.id)).toEqual(['b', 'a']); });
  it('standard er sist oppdatert', () => { expect(parseSort({})).toBe('nyeste'); });
  it('ukjent verdi gir sist oppdatert', () => { expect(parseSort({ sort: 'x' })).toBe('nyeste'); });
  it('eldre dekningslenker beholdes', () => { expect(parseSort({ sort: 'dekning' })).toBe('dekning'); });
});
