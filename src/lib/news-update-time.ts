const clock = new Intl.DateTimeFormat('nb-NO', { timeZone: 'Europe/Oslo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const stampOf = (value: string | null | undefined) => { const v = value ? Date.parse(value) : NaN; return Number.isFinite(v) ? v : null; };
const format = (stamp: number) => { const date = new Date(stamp); return { iso: date.toISOString(), clock: clock.format(date) }; };

/** Time the news itself was last saved: stored data timestamp, else the newest article. */
export function newsUpdateTime(dataTime: string | null | undefined, stories: { newest: string }[]) {
  const stored = stampOf(dataTime);
  const stamp = stored ?? stories.reduce((latest, story) => Math.max(latest, stampOf(story.newest) ?? -Infinity), -Infinity);
  return Number.isFinite(stamp) ? format(stamp) : null;
}

/** Time the automatic fetch last completed without error, tracked separately from saved news. */
export function lastSuccessfulRun(successTime: string | null | undefined) {
  const stamp = stampOf(successTime);
  return stamp === null ? null : format(stamp);
}
