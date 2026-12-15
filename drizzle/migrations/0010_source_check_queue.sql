ALTER TABLE public.news_articles
  ADD COLUMN IF NOT EXISTS rss_credits text,
  ADD COLUMN IF NOT EXISTS source_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS source_next_at timestamptz,
  ADD COLUMN IF NOT EXISTS source_claimed_until timestamptz;
CREATE INDEX IF NOT EXISTS news_articles_source_queue ON public.news_articles (published_at DESC) WHERE source_checked_at IS NULL;

-- Atomically claims due, unclaimed articles: today's front-page articles newest first,
-- plus a reserved share of older queue items oldest first so nothing waits forever.
CREATE OR REPLACE FUNCTION public.claim_source_checks(fresh_limit integer, backlog_limit integer, claim_seconds integer)
RETURNS TABLE(url text, source_id text, source_attempts integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY
  WITH due AS (
    SELECT a.url, a.published_at, (a.published_at > now() - interval '24 hours') AS fresh,
           (a.event_id IS NOT NULL AND a.excluded = false) AS on_card
    FROM news_articles a
    WHERE a.source_checked_at IS NULL
      AND a.published_at > now() - interval '7 days' AND a.published_at <= now()
      AND (a.source_next_at IS NULL OR a.source_next_at <= now())
      AND (a.source_claimed_until IS NULL OR a.source_claimed_until < now())
  ), picked AS (
    (SELECT d.url FROM due d WHERE d.fresh ORDER BY d.on_card DESC, d.published_at DESC LIMIT fresh_limit)
    UNION
    (SELECT d.url FROM due d WHERE NOT d.fresh ORDER BY d.published_at ASC LIMIT backlog_limit)
  ), locked AS (
    SELECT a.url FROM news_articles a JOIN picked p ON p.url = a.url FOR UPDATE OF a SKIP LOCKED
  )
  UPDATE news_articles a SET source_claimed_until = now() + make_interval(secs => claim_seconds)
  FROM locked l WHERE a.url = l.url
  RETURNING a.url, a.source_id, a.source_attempts;
END $$;
REVOKE ALL ON FUNCTION public.claim_source_checks(integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_source_checks(integer, integer, integer) TO service_role;