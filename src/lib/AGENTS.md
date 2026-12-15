# Source assessment
- Version origin, authors and cited-source evidence in source_check.assessment; client-safe attribution shares RSS/page rules and labels legacy results pending recheck.
- Shared agency origin and normalized headline define the default angle; only validated ingress/text evidence may split it. Keep shared references separate from origin.
- Classify agency/person credits before affiliation parsing and resolve own-reporting functions against documented origin (including merged RSS); preserve other same-name citations, because organisation names alone do not establish a reporting role.

# Background work
- The fetch-news cron route acknowledges immediately and runs ingestion via workerd `waitUntil` (src/lib/background.ts), because the managed scheduler's HTTP call times out after seconds and would cancel an awaited job, leaving stale "running" leases.

- Form deterministic source groups from normalized documented origin IDs before cited-source groups; use unique newsroom counts, primary-origin evidence and fixed ID ties, then select compact rows without regrouping.
- RSS credits remain provisional until the page queue finishes; keep their scoped evidence when page credits add observations, and preserve prior evidence on incomplete/failed checks.
- Angle variants use documented shared origin AND normalized headline (src/lib/news-angle-variants.ts); unavailable body text does not block a shared headline angle, while validated evidence-backed splits are stored on the event. Tone, compact rows, expansion and Gemini comparisons all consume those same variants; conflicting per-article tones display Nøktern.

- Use one shared article-row template for closed and expanded variants, because source and tone columns must stay fixed; mobile moves only the headline below the publisher.
- Missing descriptions join bounded leased ordinary refresh with delayed retries, because public reads must never spend AI credits.
- Assess same-incident card relevance separately from article roles in the same leased transaction, because older relevant context must not inflate current-period coverage.

- Publisher plus stable article ID is the original identity; merge URL aliases before grouping, refresh and compact selection, because mutable slugs are not independent articles. Keep immutable storage URLs for existing RPC references and project current_url for links.
- Feed writes use a lease-checked RPC and atomic publisher-ID merge trigger; preserve prior source evidence and requeue changed content, because repeated feeds must update rather than duplicate or repeatedly spend on unchanged articles.
- Validate nonempty action-line fragments and latest-status references in the client-safe action module, then save them in the existing leased refresh transaction; incomplete output gets a dedicated structured retry from «Saken» and durable backoff, never a public keyword fallback.

- Map subject/verb/object response fields to existing action-line storage in the client-safe action module; shared NewsActionKeywords keeps arrows attached to following fragments, so history stays compatible and mobile reading order is stable.
- Choose the marker's core word deterministically in the client-safe action module (subject/object head noun, verb's main action), because the AI fields stay readable and an unknown fragment still shows all its words unmarked.
