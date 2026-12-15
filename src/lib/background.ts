// Keeps long jobs alive after the HTTP response on workerd; awaits inline elsewhere (dev/tests).
export async function runInBackground(task: () => Promise<unknown>): Promise<boolean> {
  try {
    const specifier = 'cloudflare:workers';
    const mod = (await import(/* @vite-ignore */ specifier)) as { waitUntil?: (p: Promise<unknown>) => void };
    if (typeof mod.waitUntil === 'function') {
      mod.waitUntil(task().catch(error => console.error('background task failed', error)));
      return true;
    }
  } catch { /* not running on workerd */ }
  await task();
  return false;
}
