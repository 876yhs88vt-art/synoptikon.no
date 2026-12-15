# Synoptikon

Dagens nyheter fra 23 norske medier. Se hvem som dekker saken, og hvordan de presenterer den.
Gratis, reklamefri og politisk uavhengig. Metoden er beskrevet på siden `/metode`.

## Slik henger det sammen

| Del | Hva | Hvor |
| --- | --- | --- |
| Nettside | TanStack Start (React, server-rendret) | Cloudflare Workers |
| Database | Postgres med RLS (kun lesing for publikum) | Supabase |
| Innhenting | Henter RSS, grupperer og beskriver med KI | `scripts/ingest.ts` i GitHub Actions hvert 10. minutt |
| KI | Gemini API (kan byttes via `AI_BASE_URL` / `AI_MODEL`) | `src/lib/ai.server.ts` |

## Sett opp fra scratch

1. **Supabase:** opprett prosjekt, åpne SQL Editor og kjør hele `supabase/schema.sql` én gang.
2. **GitHub Actions:** legg disse under Settings -> Secrets and variables -> Actions:
   `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `AI_API_KEY`. Kjør «Hent og analyser nyheter» manuelt første gang.
3. **Cloudflare:** koble repoet (Workers & Pages -> Create -> Import repository). Bygg: `bun install && bun run build`.
   Legg inn `SUPABASE_URL` og `SUPABASE_PUBLISHABLE_KEY` som variabler. **Ikke** legg inn service role-nøkkelen her.
4. Pek `synoptikon.no` til Cloudflare først når siden viser nyheter.

## Lokalt

```sh
cp .env.example .env   # fyll inn
bun install
bun run dev
bun run test
bun run ingest         # kjører innhentingen én gang
```

## Kostnad

Sidevisninger mellomlagres i serverminnet (1–2 minutter), og arkivet er begrenset til 6000 artikler per dag.
KI-kostnaden styres av hvor mange nye artikler og saker som endres. Sett en månedsgrense hos KI-leverandøren.
Hvis kvoten tar slutt, pauser jobben seg selv og GitHub varsler om feilet kjøring.
