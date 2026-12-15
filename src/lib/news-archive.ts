export function osloDate(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
function osloMidnight(date: string) {
  const utc = Date.parse(`${date}T00:00:00Z`);
  let result = utc;
  for (let i = 0; i < 3; i++) {
    const parts = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Oslo', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23' }).formatToParts(new Date(result));
    const get = (key: string) => parts.find(p => p.type === key)?.value ?? '';
    const represented = Date.parse(`${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}:${get('second')}Z`);
    result += utc - represented;
  }
  return result;
}
export function archiveWindow(date: string, now = Date.now()) {
  if (!date) return { start: 0, end: now };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0,10) !== date) throw new Error('Velg en gyldig dato.');
  const next = new Date(Date.parse(`${date}T00:00:00Z`) + 86400000).toISOString().slice(0,10);
  return { start: osloMidnight(date) - 1, end: Math.min(osloMidnight(next) - 1, now) };
}