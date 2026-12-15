import { describe, it, expect } from 'vitest';
import { backoffMs, isTransient, nextAttempt, retryAfterMs, runPooled, SOURCE_QUEUE } from '@/lib/source-check-queue';
import { creditsFromRss } from '@/lib/news-page-credits';
import { classifyAttribution } from '@/lib/news-attribution';
describe('kildekø', () => {
  it('maks 8 samtidig totalt og 2 per nettsted', async () => {
    const items = [...Array(12)].map((_, i) => ({ url: `https://${i % 3 === 0 ? 'a.no' : `s${i}.no`}/${i}` }));
    let now = 0, peak = 0; const host = new Map<string, number>(); let hostPeak = 0;
    await runPooled(items, async ({ url }) => { const h = new URL(url).host; now++; host.set(h, (host.get(h) ?? 0) + 1); peak = Math.max(peak, now); hostPeak = Math.max(hostPeak, host.get('a.no') ?? 0); await new Promise(r => setTimeout(r, 5)); now--; host.set(h, host.get(h)! - 1); });
    expect(peak).toBe(8); expect(hostPeak).toBe(2);
    expect(SOURCE_QUEUE.concurrency).toBe(8); expect(SOURCE_QUEUE.perHost).toBe(2);
  });
  it('midlertidige feil prøves igjen med økende ventetid', () => {
    expect(backoffMs(1)).toBe(120000); expect(backoffMs(3)).toBe(480000);
    expect(nextAttempt(503, 1, null, 0)).toBe(new Date(120000).toISOString());
    expect(nextAttempt(null, 2, null, 0)).toBe(new Date(240000).toISOString());
    expect(nextAttempt(503, 5, null, 0)).toBeNull();
    expect(nextAttempt(404, 1, null, 0)).toBeNull();
  });
  it('respekterer Retry-After', () => {
    expect(retryAfterMs('600')).toBe(600000);
    expect(nextAttempt(429, 1, 600000, 0)).toBe(new Date(600000).toISOString());
    expect(isTransient(429)).toBe(true); expect(isTransient(403)).toBe(false);
  });
});
describe('RSS-forfatter og kilde', () => {
  it('NTB i dc:creator registreres straks', () => expect(creditsFromRss(['NTB'], 'u')?.credits[0]).toMatchObject({ name: 'NTB', location: 'rss-forfatter' }));
  it('vanlig journalist i RSS gir ingen avklaring alene', () => expect(creditsFromRss(['Mari Skurdal'], 'u')).toBeNull());
  it('navngitt journalist alene er forfatter, ikke egen journalistikk', () => {
    const a = classifyAttribution({ source_id: 'nrk', headline: 'X', summary: 'Y', source_check: { status: 'funnet', checked_at: '2026-11-24T20:00:00Z', url: 'u', credits: [{ name: 'Kari Nordmann', role: 'journalist', location: 'byline', evidence: 'Byline: Kari Nordmann' }] } });
    expect(a.kind).toBe('forfatter');
  });
});
