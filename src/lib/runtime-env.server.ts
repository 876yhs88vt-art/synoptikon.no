// Reads a setting on Cloudflare Workers, where variables may be exposed as bindings rather than process.env.
export async function runtimeEnv(name: string): Promise<string | undefined> {
  const direct = process.env[name];
  if (direct) return direct;
  try {
    const specifier = 'cloudflare:workers';
    const mod = (await import(/* @vite-ignore */ specifier)) as { env?: Record<string, unknown> };
    const value = mod.env?.[name];
    return typeof value === 'string' && value ? value : undefined;
  } catch {
    return undefined; // not running on Workers
  }
}
