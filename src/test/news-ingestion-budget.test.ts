import { describe, expect, it } from 'vitest';
import { aiTimeoutMs, classificationContext, conditionalHeaders, feedsDue, INGESTION_BUDGET, queueTier, refreshOrder, stepFits } from '@/lib/news-ingestion-budget';

describe('Cloud ingestion budget', () => {
  it('ends every run before the 30-second background limit', () => {
    expect(INGESTION_BUDGET.runMs).toBeLessThan(30000);
    expect(INGESTION_BUDGET.runMs).toBe(24000);
  });
  it('bounds each run to three batches of ten articles', () => {
    expect(INGESTION_BUDGET.batches).toBe(3);
    expect(INGESTION_BUDGET.articlesPerBatch).toBe(10);
  });
  it('starts analysis only with enough time left, and refresh with less', () => {
    expect(stepFits('classify', 14000)).toBe(true);
    expect(stepFits('classify', 13999)).toBe(false);
    expect(stepFits('refresh', 14000)).toBe(true);
    expect(stepFits('refresh', 13999)).toBe(false);
  });
  it('aborts AI calls 2.5 s before the deadline', () => {
    expect(aiTimeoutMs(20000)).toBe(17500);
    expect(aiTimeoutMs(500)).toBe(1000);
  });
  it('fetches feeds about every five minutes on minute queue runs', () => {
    const now = Date.parse('2026-11-20T22:00:00Z');
    expect(feedsDue('hourly', '2026-11-20T21:59:00Z', now)).toBe(true);
    expect(feedsDue('drain', '2026-11-20T21:56:00Z', now)).toBe(false);
    expect(feedsDue('drain', '2026-11-20T21:55:00Z', now)).toBe(true);
    expect(feedsDue('drain', null, now)).toBe(true);
  });
  it('retains the two newest context headlines per event and trims only context summaries', () => {
    const rows = ['newest', 'second', 'third'].map(headline => ({ event_id: 'a', headline, summary: 'x'.repeat(400), news_events: { id: 'a', title: 'A' } }));
    const result = classificationContext([...rows, { event_id: 'b', headline: 'B', summary: null, news_events: { id: 'b' } }]);
    expect(result.map(row => row.headline)).toEqual(['newest', 'second', 'B']);
    expect(result[0]?.summary.length).toBe(160);
    expect(rows[0]?.summary.length).toBe(400);
  });
  it('serves fresh news first and reserves only the last batch for the historical backlog', () => {
    expect(queueTier(0, true)).toBe('fresh');
    expect(queueTier(1, true)).toBe('fresh');
    expect(queueTier(2, true)).toBe('backlog');
    expect(queueTier(0, false)).toBe('backlog');
  });
  it('refreshes cards that just gained articles before other flagged cards', () => {
    expect(refreshOrder(['old1', 'old2', 'new'], ['new'], 2)).toEqual(['new', 'old1']);
    expect(refreshOrder(['a'], ['gone'], 6)).toEqual(['a']);
  });
  it('sends conditional request headers when the feed provided validators', () => {
    expect(conditionalHeaders({ etag: '"x"', lastModified: 'Fri, 20 Nov 2026 22:00:00 GMT' })).toEqual({ 'If-None-Match': '"x"', 'If-Modified-Since': 'Fri, 20 Nov 2026 22:00:00 GMT' });
    expect(conditionalHeaders(undefined)).toEqual({});
  });
});
