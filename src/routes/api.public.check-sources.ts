import { createFileRoute } from '@tanstack/react-router';
import { authenticateCronRequest } from '@/integrations/supabase/cron-auth';

// Separate minute queue for article-page source checks, so news ingestion never waits for it.
export const Route = createFileRoute('/api/public/check-sources')({
  server: { handlers: { POST: async ({ request }) => {
    const startedAt = Date.now();
    const denied = await authenticateCronRequest(request);
    if (denied) return denied;
    const { runSourceChecks } = await import('@/lib/source-check.server');
    const { runInBackground } = await import('@/lib/background');
    const background = await runInBackground(() => runSourceChecks(startedAt));
    return Response.json({ accepted: true, background }, { status: background ? 202 : 200 });
  } } },
});
