// Thin client for any OpenAI-compatible chat-completions API. The default is Google's Gemini API,
// which keeps the prompts and JSON output the pipeline was built with. Change provider or model
// with environment variables only:
//   AI_API_KEY   (required)  API key from the provider
//   AI_BASE_URL  (optional)  default https://generativelanguage.googleapis.com/v1beta/openai
//   AI_MODEL     (optional)  default gemini-3-flash-preview

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export type ChatRequest = {
  messages: ChatMessage[];
  response_format?: { type: 'json_object' };
  model?: string;
};

export type ChatResponse = {
  choices?: { message?: { content?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
};

/** Running token totals for this process, so a scheduled run can report what it used. */
export const aiUsage = { calls: 0, promptTokens: 0, completionTokens: 0, byStep: {} as Record<string, { calls: number; promptTokens: number; completionTokens: number }> };

type GatewayCode = 'cancelled' | 'timeout' | 'http' | 'config' | 'network';

/** Carries the HTTP status so the ingestion job can pause on 402/403 and back off on 429. */
export class GatewayError extends Error {
  constructor(
    message: string,
    readonly code: GatewayCode,
    readonly httpStatus?: number,
  ) {
    super(message);
    this.name = 'GatewayError';
  }
}

const DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai';
const DEFAULT_MODEL = 'gemini-3-flash-preview';

export async function generateChatCompletion(
  request: ChatRequest,
  options: { signal?: AbortSignal } = {},
): Promise<ChatResponse> {
  const key = process.env['AI_API_KEY'];
  if (!key) throw new GatewayError('AI_API_KEY mangler.', 'config');
  const base = (process.env['AI_BASE_URL'] || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const model = request.model || process.env['AI_MODEL'] || DEFAULT_MODEL;

  // Overloaded (503), rate-limited (429) or other 5xx answers are usually gone within seconds: retry
  // a couple of times with a short pause, but never past the caller's deadline (the signal).
  const delays = [3000, 8000];
  let response: Response | undefined;
  for (let attempt = 0; ; attempt++) {
    try {
      response = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify({ model, messages: request.messages, response_format: request.response_format }),
        signal: options.signal,
      });
    } catch (error) {
      // Deadline aborts keep their own error name; news.server.ts treats them as "stop and resume later".
      if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) throw error;
      throw new GatewayError(error instanceof Error ? error.message : 'Nettverksfeil mot KI-tjenesten.', 'network');
    }
    const retryable = response.status === 429 || response.status >= 500;
    const delay = delays[attempt];
    if (response.ok || !retryable || delay === undefined || options.signal?.aborted) break;
    await new Promise(resolve => setTimeout(resolve, delay));
  }
  if (!response.ok) {
    // The provider's explanation (e.g. which quota was hit) goes to the job log only, never to visitors.
    const detail = await response.text().then(t => t.slice(0, 600)).catch(() => '');
    console.error(`KI-tjenesten svarte ${response.status}: ${detail}`);
    throw new GatewayError(`KI-tjenesten svarte ${response.status}`, 'http', response.status);
  }
  const json = (await response.json()) as ChatResponse;
  aiUsage.calls += 1;
  aiUsage.promptTokens += json.usage?.prompt_tokens ?? 0;
  aiUsage.completionTokens += json.usage?.completion_tokens ?? 0;
  // Per-step totals (identified by the start of the system prompt) show which step costs the most.
  const step = (request.messages.find(m => m.role === 'system')?.content ?? 'ukjent').replace(/\s+/g, ' ').slice(0, 40);
  const entry = (aiUsage.byStep[step] ??= { calls: 0, promptTokens: 0, completionTokens: 0 });
  entry.calls += 1;
  entry.promptTokens += json.usage?.prompt_tokens ?? 0;
  entry.completionTokens += json.usage?.completion_tokens ?? 0;
  return json;
}
