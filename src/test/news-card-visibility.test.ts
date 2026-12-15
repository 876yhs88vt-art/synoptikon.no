import { describe, expect, it } from 'vitest';
import { cardVisibility, toggleGroup } from '@/lib/news-card-visibility';
import { compactEntries, groupNewspaperRows } from '@/lib/news-attribution';
import { extractPageCredits } from '@/lib/news-page-credits';

function entries(extra = 0) {
  const rows = ['ap', 'vg', 'na', 'db', ...Array.from({length: extra}, (_, i) => `independent-${i}`)].map((source_id, i) => {
    const grouped = i < 4;
    return { article: {
      source_id, url: `https://test/${source_id}`, headline: grouped ? 'Felles overskrift' : `Selvstendig artikkel ${i}`,
      summary: '', published_at: '2026-11-29T00:00:00Z', event_id: 'e', tone: 'Nøktern',
      source_check: extractPageCredits(`<article><span class="byline">${grouped ? 'NTB' : 'Kari Nordmann'}</span><p>Tekst.</p></article>`, `https://test/${source_id}`),
    }};
  });
  return compactEntries(groupNewspaperRows(rows));
}
const none = new Set<string>();
describe('actual card-list visibility', () => {
  it('opening every shared publication exposes all four originals without changing density', () => {
    const all = entries();
    const key = all[0]?.key;
    if (!key) throw new Error('Missing shared entry');
    expect(cardVisibility(all, false, none, none).hidden).toBe(3);
    const opened = toggleGroup(none, key);
    const view = cardVisibility(all, false, opened, none);
    expect(view.visible).toBe(4);
    expect(view.hidden).toBe(0);
    expect(view.action).toBe('compact');
    const reset = cardVisibility(all, false, none, none);
    expect(reset.visible).toBe(1);
    expect(reset.entryOpen(key)).toBe(false);
  });
  it('opening all shared publications does not reveal independent articles beyond the three compact entries', () => {
    const all = entries(3);
    const key = all[0]?.key;
    if (!key) throw new Error('Missing shared entry');
    const view = cardVisibility(all, false, new Set([key]), none);
    expect(view.shown).toHaveLength(3);
    expect(view.visible).toBe(6);
    expect(view.hidden).toBe(1);
    expect(view.action).toBe('expand');
  });
  it('full expansion shows seven originals and closing a group recomputes three hidden publications', () => {
    const all = entries(3);
    const key = all[0]?.key;
    if (!key) throw new Error('Missing shared entry');
    expect(cardVisibility(all, true, none, none).visible).toBe(7);
    const closed = cardVisibility(all, true, toggleGroup(none, key), none);
    expect(closed.shown).toHaveLength(4);
    expect(closed.hidden).toBe(3);
    expect(closed.action).toBe('expand');
  });
  it('hides the list action when the entire selection fits normal compact mode with closed groups', () => {
    const all = entries(2).filter(entry => entry.members.length === 1);
    expect(cardVisibility(all, false, none, none).action).toBeNull();
  });
  it('recomputes visibility after opening two groups one at a time or together', () => {
    const first = entries()[0];
    if (!first) throw new Error('Missing group');
    const second = {...first, key: 'second', groupKey: 'origin:Reuters'};
    const all = [first, second];
    const oneOpen = toggleGroup(none, first.key);
    expect(cardVisibility(all, false, oneOpen, none).hidden).toBe(3);
    const bothOpen = toggleGroup(oneOpen, second.key);
    expect(cardVisibility(all, false, bothOpen, none).visible).toBe(8);
    expect(cardVisibility(all, false, bothOpen, none).action).toBe('compact');
    expect(cardVisibility(all, false, new Set(all.map(entry => entry.key)), none).hidden).toBe(0);
  });
  it('an origin-group toggle exposes only that group’s variants and closes them independently', () => {
    const all = entries(3).flatMap(entry => entry.members.length > 1 ? entry.members.map((member, i) => ({...entry, key: `variant-${i}`, members: [member], lead: member})) : [entry]);
    const key = all[0]?.groupKey;
    if (!key) throw new Error('Missing origin group');
    const groups = toggleGroup(none, key);
    const view = cardVisibility(all, false, none, groups);
    expect(view.shown).toHaveLength(4);
    expect(view.hidden).toBe(3);
    expect(view.action).toBe('expand');
    expect(cardVisibility(all, false, none, toggleGroup(groups, key)).shown).toHaveLength(3);
  });
});