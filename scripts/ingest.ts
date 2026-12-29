// Runs the news pipeline from a scheduled job (GitHub Actions) instead of a Worker request.
// Usage: bun run scripts/ingest.ts
// Needs: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, AI_API_KEY (see .env.example).
import { supabaseAdmin as db } from '../src/integrations/supabase/client.server';
import { aiUsage } from '../src/lib/ai.server';
import { ingestNews } from '../src/lib/news.server';
import { runSourceChecks } from '../src/lib/source-check.server';

const MAX_MS = Number(process.env['INGEST_MAX_MS'] ?? 8 * 60_000);
const started = Date.now();
const timeLeft = () => MAX_MS - (Date.now() - started);

// 1) Fetch feeds and analyse. Each round is bounded and resumable; repeat while articles are queued.
let round = 0;
while (timeLeft() > 30_000 && round < 12) {
  const result = await ingestNews(round === 0 ? 'hourly' : 'drain');
  console.log(`ingest round ${round + 1}:`, result.message);
  round++;
  if (!result.pending) break; // 0 = all done; null = skipped or stopped, so do not hammer
}

// 2) Check article pages for credits (no AI). Repeat until the queue is empty or time runs out.
for (let i = 0; i < 8 && timeLeft() > 30_000; i++) {
  const summary = await runSourceChecks();
  console.log('source checks:', JSON.stringify(summary));
  if (!summary.checked && !summary.failed && !summary.retried) break;
}

// A paused or failed job (e.g. AI quota used up, bad key) should make the workflow fail, so you get an email.
const job = await db.from('news_job').select('status,message').eq('id', 'fetch-news').single();
if (job.error) throw new Error(job.error.message);
if (job.data.status === 'paused' || job.data.status === 'failed') {
  console.log(`AI-forbruk i denne kjøringen: ${aiUsage.calls} kall, ${aiUsage.promptTokens} input-tokens, ${aiUsage.completionTokens} output-tokens`);
for (const [step, u] of Object.entries(aiUsage.byStep)) console.log(`  AI-steg «${step}»: ${u.calls} kall, ${u.promptTokens} inn, ${u.completionTokens} ut`);
  console.error(`Jobben er ${job.data.status}: ${job.data.message ?? ''}`);
  process.exit(1);
}
console.log(`AI-forbruk i denne kjøringen: ${aiUsage.calls} kall, ${aiUsage.promptTokens} input-tokens, ${aiUsage.completionTokens} output-tokens`);
for (const [step, u] of Object.entries(aiUsage.byStep)) console.log(`  AI-steg «${step}»: ${u.calls} kall, ${u.promptTokens} inn, ${u.completionTokens} ut`);
console.log(`done in ${Math.round((Date.now() - started) / 1000)} s`);
