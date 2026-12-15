// Reads a setting on Cloudflare Workers, where variables may be exposed as bindings rather than process.env.
//
// These two values are PUBLIC by design (the database only allows read-only access to the anon role),
// so they are built in as a fallback. That way a deploy that wipes the dashboard variables can't take
// the site down. NEVER add secret keys (service role, AI key, ...) here.
const PUBLIC_DEFAULTS: Record<string, string> = {
  SUPABASE_URL: 'https://ysxtxxhsgxfciidsggnj.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_sN09ZoGSzJEK8JrgS19tsw_aYMXVNZc',
};

export async function runtimeEnv(name: string): Promise<string | undefined> {
  const direct = process.env[name];
  if (direct) return direct;
  try {
    const specifier = 'cloudflare:workers';
    const mod = (await import(/* @vite-ignore */ specifier)) as { env?: Record<string, unknown> };
    const value = mod.env?.[name];
    if (typeof value === 'string' && value) return value;
  } catch {
    // not running on Workers
  }
  return PUBLIC_DEFAULTS[name];
}
