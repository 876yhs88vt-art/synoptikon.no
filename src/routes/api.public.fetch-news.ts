import { createFileRoute } from '@tanstack/react-router';
import { authenticateCronRequest } from '@/integrations/supabase/cron-auth';
import { z } from 'zod';

export const Route = createFileRoute('/api/public/fetch-news')({
  server: { handlers: { POST: async ({ request }) => {
    const startedAt = Date.now();
    const denied = await authenticateCronRequest(request);
    if (denied) return denied;
    // 'hourly' (every 30 min) fetches feeds; 'drain' (every 5 min) resumes queued analysis.
    const body = z.object({ kind: z.enum(['hourly', 'drain']) }).safeParse(await request.json().catch(() => null));
    if (!body.success) return Response.json({ error: 'Invalid request' }, { status:400 });
    const { ingestNews } = await import('@/lib/news.server');
    const { runInBackground } = await import('@/lib/background');
    // Scheduler HTTP calls time out after a few seconds; answer immediately. ingestNews ends itself
    // before the ~30 s background limit, so runs are never cancelled mid-write.
    const background = await runInBackground(() => ingestNews(body.data.kind, startedAt));
    return Response.json({ accepted: true, background }, { status: background ? 202 : 200 });
  } } },
});
