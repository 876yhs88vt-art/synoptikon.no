import { describe, expect, it } from 'vitest';
import { lastSuccessfulRun, newsUpdateTime } from '@/lib/news-update-time';
describe('News update timestamp', () => {
  it('uses the stored data timestamp in Norwegian HH:MM', () => {
    expect(newsUpdateTime('2026-11-20T12:30:00Z', [{ newest: '2026-11-20T12:28:00Z' }])).toEqual({ iso: '2026-11-20T12:30:00.000Z', clock: '13:30' });
  });
  it('falls back to the latest article, independent of coverage order', () => {
    expect(newsUpdateTime(null, [{ newest: '2026-11-20T10:43:00Z' }, { newest: '2026-11-20T12:28:00Z' }])?.clock).toBe('13:28');
  });
  it('uses Norwegian daylight-saving time', () => {
    expect(newsUpdateTime('2026-07-20T11:30:00Z', [])?.clock).toBe('13:30');
  });
  it('handles invalid or absent dates without inventing a timestamp', () => {
    expect(newsUpdateTime('invalid', [{ newest: '2026-11-20T12:28:00Z' }])?.clock).toBe('13:28');
    expect(newsUpdateTime(null, [])).toBeNull();
  });
  it('tracks the last successful run separately, without article fallback', () => {
    expect(lastSuccessfulRun('2026-11-20T22:05:00Z')?.clock).toBe('23:05');
    expect(lastSuccessfulRun(null)).toBeNull();
    expect(newsUpdateTime('2026-11-20T21:30:00Z', [])?.clock).not.toBe(lastSuccessfulRun('2026-11-20T22:05:00Z')?.clock);
  });
});
