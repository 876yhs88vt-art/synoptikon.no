-- Synoptikon: komplett databaseskjema. Kjør hele filen én gang i Supabase -> SQL Editor på et tomt prosjekt.

-- ===== 0000_news_pipeline.sql =====
CREATE TABLE public.news_events (id text PRIMARY KEY, title text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.news_events TO anon, authenticated;
GRANT ALL ON public.news_events TO service_role;
ALTER TABLE public.news_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public news events" ON public.news_events FOR SELECT TO anon, authenticated USING (true);
CREATE TABLE public.news_articles (url text PRIMARY KEY, source_id text NOT NULL, headline text NOT NULL, summary text NOT NULL DEFAULT '', published_at timestamptz NOT NULL, event_id text REFERENCES public.news_events(id), tone text, excluded boolean NOT NULL DEFAULT false, processed boolean NOT NULL DEFAULT false);
GRANT SELECT ON public.news_articles TO anon, authenticated;
GRANT ALL ON public.news_articles TO service_role;
ALTER TABLE public.news_articles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public processed news" ON public.news_articles FOR SELECT TO anon, authenticated USING (processed AND NOT excluded);
CREATE INDEX news_articles_published_idx ON public.news_articles(published_at DESC);
CREATE INDEX news_articles_event_idx ON public.news_articles(event_id);
CREATE TABLE public.news_job (id text PRIMARY KEY DEFAULT 'fetch-news', status text NOT NULL DEFAULT 'idle', message text, updated_at timestamptz, sources jsonb NOT NULL DEFAULT '[]', pending integer NOT NULL DEFAULT 0, lease_until timestamptz, lease_token uuid);
GRANT SELECT (id, status, message, updated_at, sources, pending) ON public.news_job TO anon, authenticated;
GRANT ALL ON public.news_job TO service_role;
ALTER TABLE public.news_job ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public collection status" ON public.news_job FOR SELECT TO anon, authenticated USING (true);
CREATE FUNCTION public.acquire_news_lease(token uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 INSERT INTO public.news_job(id) VALUES ('fetch-news') ON CONFLICT DO NOTHING;
 UPDATE public.news_job SET lease_token = token, lease_until = now() + interval '12 minutes', status = 'running', message = NULL WHERE id = 'fetch-news' AND (lease_until IS NULL OR lease_until < now()) AND status NOT IN ('paused','failed');
 RETURN FOUND;
END; $$;
REVOKE ALL ON FUNCTION public.acquire_news_lease(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_news_lease(uuid) TO service_role;
CREATE FUNCTION public.commit_news_batch(token uuid, assignments jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a jsonb;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.news_job WHERE id = 'fetch-news' AND lease_token = token AND lease_until > now()) THEN RAISE EXCEPTION 'Expired lease'; END IF;
 FOR a IN SELECT value FROM jsonb_array_elements(assignments) LOOP
  IF NOT (a->>'excluded')::boolean THEN
   INSERT INTO public.news_events(id,title) VALUES (a->>'event_id',a->>'title') ON CONFLICT(id) DO NOTHING;
  END IF;
  UPDATE public.news_articles SET processed = true, excluded = (a->>'excluded')::boolean, event_id = CASE WHEN (a->>'excluded')::boolean THEN NULL ELSE a->>'event_id' END, tone = a->>'tone' WHERE url = a->>'url' AND NOT processed;
 END LOOP;
END; $$;
REVOKE ALL ON FUNCTION public.commit_news_batch(uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_news_batch(uuid,jsonb) TO service_role;
-- ===== 0001_restrict_public_news_visibility.sql =====
ALTER POLICY "Public collection status" ON public.news_job TO anon, authenticated USING (id = 'fetch-news');
ALTER POLICY "Public news events" ON public.news_events TO anon, authenticated USING (
  EXISTS (
    SELECT 1 FROM public.news_articles AS article
    WHERE article.event_id = news_events.id
      AND article.processed = true
      AND article.excluded = false
      AND article.published_at > now() - interval '24 hours'
      AND article.published_at <= now()
  )
);
COMMENT ON POLICY "Public collection status" ON public.news_job IS 'Expose only the displayed fetch-news status row; public grants exclude lease fields.';
COMMENT ON POLICY "Public news events" ON public.news_events IS 'Expose only events backed by current processed, included articles.';
-- ===== 0002_limit_public_collection_columns.sql =====
REVOKE SELECT ON TABLE public.news_job FROM PUBLIC, anon, authenticated;
REVOKE SELECT (lease_until, lease_token) ON public.news_job FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, status, message, updated_at, sources, pending) ON public.news_job TO anon, authenticated;
-- ===== 0003_news_public_read_only.sql =====
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.news_articles, public.news_events, public.news_job FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.news_articles, public.news_events, public.news_job TO service_role;
ALTER TABLE public.news_articles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.news_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.news_job ENABLE ROW LEVEL SECURITY;
-- ===== 0004_news_event_geography_topics.sql =====
ALTER TABLE public.news_events ADD COLUMN scope text, ADD COLUMN location text, ADD COLUMN topic text;
ALTER TABLE public.news_events ADD CONSTRAINT news_events_scope_values CHECK (scope IN ('Innenriks','Utenriks')), ADD CONSTRAINT news_events_location_length CHECK (location IS NULL OR length(trim(location)) BETWEEN 1 AND 100), ADD CONSTRAINT news_events_topic_values CHECK (topic IN ('Politikk','Økonomi','Sikkerhet & konflikt','Jus & krim','Klima & miljø','Helse','Teknologi','Samfunn'));
COMMENT ON TABLE public.news_events IS 'Retain historical events for future archive access; public visibility remains limited by current article RLS.';
CREATE OR REPLACE FUNCTION public.commit_news_batch(token uuid, assignments jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a jsonb;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.news_job WHERE id = 'fetch-news' AND lease_token = token AND lease_until > now()) THEN RAISE EXCEPTION 'Expired lease'; END IF;
 IF jsonb_typeof(assignments) IS DISTINCT FROM 'array' OR jsonb_array_length(assignments) > 80 THEN RAISE EXCEPTION 'Invalid batch'; END IF;
 FOR a IN SELECT value FROM jsonb_array_elements(assignments) LOOP
  IF NOT EXISTS (SELECT 1 FROM public.news_articles WHERE url = a->>'url' AND NOT processed) THEN CONTINUE; END IF;
  IF (a->>'excluded') IS NULL THEN RAISE EXCEPTION 'Missing exclusion'; END IF;
  IF NOT (a->>'excluded')::boolean THEN
   IF a->>'tone' IS NULL OR a->>'tone' NOT IN ('Nøktern','Klikkagn','Kritisk','Optimistisk') THEN RAISE EXCEPTION 'Invalid tone'; END IF;
   IF a ? 'scope' OR a ? 'location' OR a ? 'topic' THEN
    IF a->>'scope' IS NULL OR a->>'scope' NOT IN ('Innenriks','Utenriks') OR a->>'location' IS NULL OR length(trim(a->>'location')) NOT BETWEEN 1 AND 100 OR a->>'topic' IS NULL OR a->>'topic' NOT IN ('Politikk','Økonomi','Sikkerhet & konflikt','Jus & krim','Klima & miljø','Helse','Teknologi','Samfunn') THEN RAISE EXCEPTION 'Invalid event metadata'; END IF;
   END IF;
   INSERT INTO public.news_events(id,title,scope,location,topic) VALUES (a->>'event_id',a->>'title',a->>'scope',a->>'location',a->>'topic')
   ON CONFLICT(id) DO UPDATE SET scope = COALESCE(news_events.scope,EXCLUDED.scope), location = COALESCE(news_events.location,EXCLUDED.location), topic = COALESCE(news_events.topic,EXCLUDED.topic);
  END IF;
  UPDATE public.news_articles SET processed = true, excluded = (a->>'excluded')::boolean, event_id = CASE WHEN (a->>'excluded')::boolean THEN NULL ELSE a->>'event_id' END, tone = CASE WHEN (a->>'excluded')::boolean THEN NULL ELSE a->>'tone' END WHERE url = a->>'url' AND NOT processed;
 END LOOP;
END; $$;
REVOKE ALL ON FUNCTION public.commit_news_batch(uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_news_batch(uuid,jsonb) TO service_role;
-- ===== 0005_public_processed_news_archive.sql =====
ALTER POLICY "Public news events" ON public.news_events USING (EXISTS (SELECT 1 FROM public.news_articles article WHERE article.event_id = news_events.id AND article.processed = true AND article.excluded = false AND article.published_at <= now()));
ALTER POLICY "Public processed news" ON public.news_articles USING (processed AND NOT excluded AND published_at <= now());
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.news_events, public.news_articles, public.news_job FROM anon, authenticated;
-- ===== 0006_migration.sql =====
ALTER TABLE public.news_events ADD COLUMN IF NOT EXISTS angle_summary text CHECK (angle_summary IS NULL OR length(angle_summary) BETWEEN 1 AND 240);
CREATE OR REPLACE FUNCTION public.refresh_news_events(token uuid, updates jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE u jsonb;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.news_job WHERE id='fetch-news' AND lease_token=token AND lease_until>now()) THEN RAISE EXCEPTION 'Expired lease'; END IF;
 IF jsonb_typeof(updates) IS DISTINCT FROM 'array' OR jsonb_array_length(updates) > 120 THEN RAISE EXCEPTION 'Invalid updates'; END IF;
 FOR u IN SELECT value FROM jsonb_array_elements(updates) LOOP
  IF u->>'title' IS NULL OR length(trim(u->>'title')) NOT BETWEEN 1 AND 240 THEN RAISE EXCEPTION 'Invalid title'; END IF;
  UPDATE public.news_events SET title = trim(u->>'title'), angle_summary = NULLIF(trim(COALESCE(u->>'angle_summary','')),'') WHERE id = u->>'id';
 END LOOP;
END; $$;
REVOKE ALL ON FUNCTION public.refresh_news_events(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_news_events(uuid, jsonb) TO service_role;
-- ===== 0007_resumable_news_runs.sql =====
ALTER TABLE public.news_job
  ADD COLUMN IF NOT EXISTS last_run_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_success_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_data_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_processed integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS feeds_fetched_at timestamptz;
GRANT SELECT (last_run_at, last_success_at, last_data_at, last_processed) ON public.news_job TO anon, authenticated;

ALTER TABLE public.news_articles ADD COLUMN IF NOT EXISTS processed_at timestamptz;
ALTER TABLE public.news_events ADD COLUMN IF NOT EXISTS needs_refresh boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS news_events_needs_refresh_idx ON public.news_events(id) WHERE needs_refresh;

CREATE OR REPLACE FUNCTION public.acquire_news_lease(token uuid)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
 INSERT INTO public.news_job(id) VALUES ('fetch-news') ON CONFLICT DO NOTHING;
 UPDATE public.news_job SET lease_token = token, lease_until = now() + interval '2 minutes', status = 'running', message = NULL
 WHERE id = 'fetch-news' AND (lease_until IS NULL OR lease_until < now()) AND status NOT IN ('paused','failed');
 RETURN FOUND;
END; $function$;

CREATE OR REPLACE FUNCTION public.commit_news_batch(token uuid, assignments jsonb)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE a jsonb;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.news_job WHERE id = 'fetch-news' AND lease_token = token AND lease_until > now()) THEN RAISE EXCEPTION 'Expired lease'; END IF;
 IF jsonb_typeof(assignments) IS DISTINCT FROM 'array' OR jsonb_array_length(assignments) > 80 THEN RAISE EXCEPTION 'Invalid batch'; END IF;
 FOR a IN SELECT value FROM jsonb_array_elements(assignments) LOOP
  IF NOT EXISTS (SELECT 1 FROM public.news_articles WHERE url = a->>'url' AND NOT processed) THEN CONTINUE; END IF;
  IF (a->>'excluded') IS NULL THEN RAISE EXCEPTION 'Missing exclusion'; END IF;
  IF NOT (a->>'excluded')::boolean THEN
   IF a->>'tone' IS NULL OR a->>'tone' NOT IN ('Nøktern','Klikkagn','Kritisk','Optimistisk') THEN RAISE EXCEPTION 'Invalid tone'; END IF;
   IF a ? 'scope' OR a ? 'location' OR a ? 'topic' THEN
    IF a->>'scope' IS NULL OR a->>'scope' NOT IN ('Innenriks','Utenriks') OR a->>'location' IS NULL OR length(trim(a->>'location')) NOT BETWEEN 1 AND 100 OR a->>'topic' IS NULL OR a->>'topic' NOT IN ('Politikk','Økonomi','Sikkerhet & konflikt','Jus & krim','Klima & miljø','Helse','Teknologi','Samfunn') THEN RAISE EXCEPTION 'Invalid event metadata'; END IF;
   END IF;
   INSERT INTO public.news_events(id,title,scope,location,topic) VALUES (a->>'event_id',a->>'title',a->>'scope',a->>'location',a->>'topic')
   ON CONFLICT(id) DO UPDATE SET scope = COALESCE(news_events.scope,EXCLUDED.scope), location = COALESCE(news_events.location,EXCLUDED.location), topic = COALESCE(news_events.topic,EXCLUDED.topic), needs_refresh = true;
  END IF;
  UPDATE public.news_articles SET processed = true, processed_at = now(), excluded = (a->>'excluded')::boolean, event_id = CASE WHEN (a->>'excluded')::boolean THEN NULL ELSE a->>'event_id' END, tone = CASE WHEN (a->>'excluded')::boolean THEN NULL ELSE a->>'tone' END WHERE url = a->>'url' AND NOT processed;
 END LOOP;
END; $function$;

CREATE OR REPLACE FUNCTION public.refresh_news_events(token uuid, updates jsonb)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE u jsonb;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.news_job WHERE id='fetch-news' AND lease_token=token AND lease_until>now()) THEN RAISE EXCEPTION 'Expired lease'; END IF;
 IF jsonb_typeof(updates) IS DISTINCT FROM 'array' OR jsonb_array_length(updates) > 120 THEN RAISE EXCEPTION 'Invalid updates'; END IF;
 FOR u IN SELECT value FROM jsonb_array_elements(updates) LOOP
  IF u->>'title' IS NULL OR length(trim(u->>'title')) NOT BETWEEN 1 AND 240 THEN RAISE EXCEPTION 'Invalid title'; END IF;
  UPDATE public.news_events SET title = trim(u->>'title'), angle_summary = NULLIF(trim(COALESCE(u->>'angle_summary','')),''), needs_refresh = false WHERE id = u->>'id';
 END LOOP;
END; $function$;

REVOKE ALL ON FUNCTION public.acquire_news_lease(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.commit_news_batch(uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.refresh_news_events(uuid, jsonb) FROM PUBLIC, anon, authenticated;

-- Events with 3+ newspapers in the last day but no angle summary resume refresh in later runs.
UPDATE public.news_events e SET needs_refresh = true
WHERE e.angle_summary IS NULL AND (
  SELECT count(DISTINCT a.source_id) FROM public.news_articles a
  WHERE a.event_id = e.id AND a.processed AND NOT a.excluded AND a.published_at > now() - interval '24 hours') >= 3;

-- Release the lease left by the run cancelled at 21:50 UTC.
UPDATE public.news_job SET status = 'idle', lease_token = NULL, lease_until = NULL WHERE id = 'fetch-news' AND status = 'running';
-- ===== 0008_feed_validators.sql =====
ALTER TABLE public.news_job ADD COLUMN IF NOT EXISTS feed_validators jsonb NOT NULL DEFAULT '{}'::jsonb;
GRANT ALL ON public.news_job TO service_role;
-- ===== 0009_article_source_check.sql =====
ALTER TABLE public.news_articles ADD COLUMN IF NOT EXISTS source_check jsonb, ADD COLUMN IF NOT EXISTS source_checked_at timestamptz;
GRANT SELECT (source_check, source_checked_at) ON public.news_articles TO anon, authenticated;
CREATE INDEX IF NOT EXISTS news_articles_source_unchecked ON public.news_articles (published_at DESC) WHERE source_checked_at IS NULL;
-- ===== 0010_source_check_queue.sql =====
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
-- ===== 0011_news_event_keywords.sql =====
ALTER TABLE public.news_events ADD COLUMN IF NOT EXISTS keywords text;
CREATE OR REPLACE FUNCTION public.refresh_news_events(token uuid, updates jsonb)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE u jsonb;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.news_job WHERE id='fetch-news' AND lease_token=token AND lease_until>now()) THEN RAISE EXCEPTION 'Expired lease'; END IF;
 IF jsonb_typeof(updates) IS DISTINCT FROM 'array' OR jsonb_array_length(updates) > 120 THEN RAISE EXCEPTION 'Invalid updates'; END IF;
 FOR u IN SELECT value FROM jsonb_array_elements(updates) LOOP
  IF u->>'title' IS NULL OR length(trim(u->>'title')) NOT BETWEEN 1 AND 240 THEN RAISE EXCEPTION 'Invalid title'; END IF;
  UPDATE public.news_events SET title = trim(u->>'title'), angle_summary = NULLIF(trim(COALESCE(u->>'angle_summary','')),''),
    keywords = COALESCE(NULLIF(left(trim(COALESCE(u->>'keywords','')),80),''), keywords), needs_refresh = false WHERE id = u->>'id';
 END LOOP;
END; $function$;
-- ===== 0012_news_article_event_role.sql =====
ALTER TABLE public.news_articles ADD COLUMN IF NOT EXISTS event_role text CHECK (event_role IN ('aktuell','bakgrunn','utenfor'));
CREATE OR REPLACE FUNCTION public.refresh_news_events(token uuid, updates jsonb)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE u jsonb; r jsonb;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.news_job WHERE id='fetch-news' AND lease_token=token AND lease_until>now()) THEN RAISE EXCEPTION 'Expired lease'; END IF;
 IF jsonb_typeof(updates) IS DISTINCT FROM 'array' OR jsonb_array_length(updates) > 120 THEN RAISE EXCEPTION 'Invalid updates'; END IF;
 FOR u IN SELECT value FROM jsonb_array_elements(updates) LOOP
  IF u->>'title' IS NULL OR length(trim(u->>'title')) NOT BETWEEN 1 AND 240 THEN RAISE EXCEPTION 'Invalid title'; END IF;
  UPDATE public.news_events SET title = trim(u->>'title'), angle_summary = NULLIF(trim(COALESCE(u->>'angle_summary','')),''),
    keywords = COALESCE(NULLIF(left(trim(COALESCE(u->>'keywords','')),80),''), keywords), needs_refresh = false WHERE id = u->>'id';
  IF jsonb_typeof(u->'article_roles') = 'array' THEN
   FOR r IN SELECT value FROM jsonb_array_elements(u->'article_roles') LOOP
    IF r->>'role' IN ('aktuell','bakgrunn','utenfor') THEN
     UPDATE public.news_articles SET event_role = r->>'role' WHERE url = r->>'url' AND event_id::text = u->>'id';
    END IF;
   END LOOP;
  END IF;
 END LOOP;
END; $function$;
-- ===== 0013_article_development_review_evidence.sql =====
ALTER TABLE public.news_articles
  ADD COLUMN event_role_reason text,
  ADD COLUMN event_role_assessed_at timestamp with time zone,
  ADD COLUMN event_role_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN event_role_retry_at timestamp with time zone;

ALTER TABLE public.news_events
  ADD COLUMN role_review_after timestamp with time zone,
  ADD COLUMN angle_summary_at timestamp with time zone,
  ADD COLUMN angle_article_urls jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.news_articles DROP CONSTRAINT news_articles_event_role_check;
ALTER TABLE public.news_articles
  ADD CONSTRAINT news_articles_event_role_check
  CHECK (event_role = ANY (ARRAY['aktuell'::text, 'bakgrunn'::text, 'utenfor'::text, 'vurderes'::text]));

UPDATE public.news_articles
SET event_role = 'vurderes',
    event_role_reason = 'Mangler vurdering mot sakens konkrete utvikling.',
    event_role_retry_at = now()
WHERE processed = true
  AND excluded = false
  AND event_id IS NOT NULL
  AND event_role IS NULL;

UPDATE public.news_events AS event
SET role_review_after = review.next_review
FROM (
  SELECT event_id, min(event_role_retry_at) AS next_review
  FROM public.news_articles
  WHERE event_role = 'vurderes' AND event_role_retry_at IS NOT NULL
  GROUP BY event_id
) AS review
WHERE event.id::text = review.event_id;

COMMENT ON COLUMN public.news_articles.event_role_reason IS 'Short internal editorial reason for the article role against the concrete development.';
COMMENT ON COLUMN public.news_articles.event_role_retry_at IS 'Next automatic reassessment time for articles marked vurderes.';
COMMENT ON COLUMN public.news_events.role_review_after IS 'Earliest scheduled retry for pending article-role assessments.';
COMMENT ON COLUMN public.news_events.angle_summary_at IS 'Publication time of the newest qualified article anchoring the three-hour angle window.';
COMMENT ON COLUMN public.news_events.angle_article_urls IS 'Qualified articles used in the stored three-hour angle-comparison window.';
-- ===== 0014_transactional_development_role_refresh.sql =====
CREATE OR REPLACE FUNCTION public.commit_news_batch(token uuid, assignments jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE a jsonb;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.news_job WHERE id = 'fetch-news' AND lease_token = token AND lease_until > now()) THEN RAISE EXCEPTION 'Expired lease'; END IF;
 IF jsonb_typeof(assignments) IS DISTINCT FROM 'array' OR jsonb_array_length(assignments) > 80 THEN RAISE EXCEPTION 'Invalid batch'; END IF;
 FOR a IN SELECT value FROM jsonb_array_elements(assignments) LOOP
  IF NOT EXISTS (SELECT 1 FROM public.news_articles WHERE url = a->>'url' AND NOT processed) THEN CONTINUE; END IF;
  IF (a->>'excluded') IS NULL THEN RAISE EXCEPTION 'Missing exclusion'; END IF;
  IF NOT (a->>'excluded')::boolean THEN
   IF a->>'tone' IS NULL OR a->>'tone' NOT IN ('Nøktern','Klikkagn','Kritisk','Optimistisk') THEN RAISE EXCEPTION 'Invalid tone'; END IF;
   IF a ? 'scope' OR a ? 'location' OR a ? 'topic' THEN
    IF a->>'scope' IS NULL OR a->>'scope' NOT IN ('Innenriks','Utenriks') OR a->>'location' IS NULL OR length(trim(a->>'location')) NOT BETWEEN 1 AND 100 OR a->>'topic' IS NULL OR a->>'topic' NOT IN ('Politikk','Økonomi','Sikkerhet & konflikt','Jus & krim','Klima & miljø','Helse','Teknologi','Samfunn') THEN RAISE EXCEPTION 'Invalid event metadata'; END IF;
   END IF;
   INSERT INTO public.news_events(id,title,scope,location,topic,needs_refresh,role_review_after)
   VALUES (a->>'event_id',a->>'title',a->>'scope',a->>'location',a->>'topic',true,now())
   ON CONFLICT(id) DO UPDATE SET scope = COALESCE(news_events.scope,EXCLUDED.scope), location = COALESCE(news_events.location,EXCLUDED.location), topic = COALESCE(news_events.topic,EXCLUDED.topic), needs_refresh = true;
  END IF;
  UPDATE public.news_articles
  SET processed = true,
      processed_at = now(),
      excluded = (a->>'excluded')::boolean,
      event_id = CASE WHEN (a->>'excluded')::boolean THEN NULL ELSE a->>'event_id' END,
      tone = CASE WHEN (a->>'excluded')::boolean THEN NULL ELSE a->>'tone' END,
      event_role = CASE WHEN (a->>'excluded')::boolean THEN NULL ELSE 'vurderes' END,
      event_role_reason = CASE WHEN (a->>'excluded')::boolean THEN NULL ELSE 'Ny artikkel som ennå ikke er vurdert mot sakens konkrete utvikling.' END,
      event_role_assessed_at = NULL,
      event_role_attempts = 0,
      event_role_retry_at = CASE WHEN (a->>'excluded')::boolean THEN NULL ELSE now() END
  WHERE url = a->>'url' AND NOT processed;
 END LOOP;
END;
$function$;

CREATE OR REPLACE FUNCTION public.refresh_news_events(token uuid, updates jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE u jsonb; r jsonb; next_review timestamptz;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.news_job WHERE id='fetch-news' AND lease_token=token AND lease_until>now()) THEN RAISE EXCEPTION 'Expired lease'; END IF;
 IF jsonb_typeof(updates) IS DISTINCT FROM 'array' OR jsonb_array_length(updates) > 120 THEN RAISE EXCEPTION 'Invalid updates'; END IF;
 FOR u IN SELECT value FROM jsonb_array_elements(updates) LOOP
  IF u->>'title' IS NULL OR length(trim(u->>'title')) NOT BETWEEN 1 AND 240 THEN RAISE EXCEPTION 'Invalid title'; END IF;
  IF jsonb_typeof(u->'article_roles') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Missing article roles'; END IF;
  FOR r IN SELECT value FROM jsonb_array_elements(u->'article_roles') LOOP
   IF r->>'role' NOT IN ('aktuell','bakgrunn','utenfor','vurderes') OR r->>'url' IS NULL OR length(trim(COALESCE(r->>'reason',''))) < 1 THEN RAISE EXCEPTION 'Invalid article role'; END IF;
   UPDATE public.news_articles
   SET event_role = r->>'role',
       event_role_reason = left(trim(r->>'reason'),300),
       event_role_assessed_at = now(),
       event_role_attempts = CASE WHEN r->>'role' = 'vurderes' THEN event_role_attempts + 1 ELSE 0 END,
       event_role_retry_at = CASE WHEN r->>'role' = 'vurderes'
         THEN now() + least(360.0, 5.0 * power(2, least(event_role_attempts,6))) * interval '1 minute'
         ELSE NULL END
   WHERE url = r->>'url' AND event_id::text = u->>'id';
  END LOOP;
  SELECT min(event_role_retry_at) INTO next_review
  FROM public.news_articles
  WHERE event_id::text = u->>'id' AND event_role = 'vurderes' AND event_role_retry_at IS NOT NULL;
  UPDATE public.news_events
  SET title = trim(u->>'title'),
      angle_summary = NULLIF(trim(COALESCE(u->>'angle_summary','')),'') ,
      angle_summary_at = CASE WHEN NULLIF(trim(COALESCE(u->>'angle_summary','')),'') IS NOT NULL THEN NULLIF(u->>'angle_summary_at','')::timestamptz ELSE NULL END,
      angle_article_urls = CASE WHEN NULLIF(trim(COALESCE(u->>'angle_summary','')),'') IS NOT NULL AND jsonb_typeof(u->'angle_article_urls') = 'array' THEN u->'angle_article_urls' ELSE '[]'::jsonb END,
      keywords = NULLIF(left(trim(COALESCE(u->>'keywords','')),80),''),
      needs_refresh = COALESCE((u->>'title_pending')::boolean,false),
      role_review_after = CASE WHEN NULLIF(u->>'retry_at','') IS NOT NULL THEN NULLIF(u->>'retry_at','')::timestamptz ELSE next_review END
  WHERE id = u->>'id';
 END LOOP;
END;
$function$;
-- ===== 0015_store_angle_variant_evidence.sql =====
ALTER TABLE public.news_events ADD COLUMN angle_variants jsonb NOT NULL DEFAULT '[]'::jsonb;
COMMENT ON COLUMN public.news_events.angle_variants IS 'Internal validated angle groups: article URLs, documented origins, headline and evidence for materially different presentations.';

CREATE OR REPLACE FUNCTION public.refresh_news_events(token uuid, updates jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE u jsonb; r jsonb; next_review timestamptz;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.news_job WHERE id='fetch-news' AND lease_token=token AND lease_until>now()) THEN RAISE EXCEPTION 'Expired lease'; END IF;
 IF jsonb_typeof(updates) IS DISTINCT FROM 'array' OR jsonb_array_length(updates) > 120 THEN RAISE EXCEPTION 'Invalid updates'; END IF;
 FOR u IN SELECT value FROM jsonb_array_elements(updates) LOOP
  IF u->>'title' IS NULL OR length(trim(u->>'title')) NOT BETWEEN 1 AND 240 THEN RAISE EXCEPTION 'Invalid title'; END IF;
  IF jsonb_typeof(u->'article_roles') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Missing article roles'; END IF;
  IF jsonb_typeof(COALESCE(u->'angle_variants','[]'::jsonb)) IS DISTINCT FROM 'array' OR jsonb_array_length(COALESCE(u->'angle_variants','[]'::jsonb)) > 40 THEN RAISE EXCEPTION 'Invalid angle variants'; END IF;
  FOR r IN SELECT value FROM jsonb_array_elements(u->'article_roles') LOOP
   IF r->>'role' NOT IN ('aktuell','bakgrunn','utenfor','vurderes') OR r->>'url' IS NULL OR length(trim(COALESCE(r->>'reason',''))) < 1 THEN RAISE EXCEPTION 'Invalid article role'; END IF;
   UPDATE public.news_articles
   SET event_role = r->>'role',
       event_role_reason = left(trim(r->>'reason'),300),
       event_role_assessed_at = now(),
       event_role_attempts = CASE WHEN r->>'role' = 'vurderes' THEN event_role_attempts + 1 ELSE 0 END,
       event_role_retry_at = CASE WHEN r->>'role' = 'vurderes'
          THEN now() + least(360.0, 5.0 * power(2, least(event_role_attempts,6))) * interval '1 minute'
         ELSE NULL END
   WHERE url = r->>'url' AND event_id::text = u->>'id';
  END LOOP;
  SELECT min(event_role_retry_at) INTO next_review
  FROM public.news_articles
  WHERE event_id::text = u->>'id' AND event_role = 'vurderes' AND event_role_retry_at IS NOT NULL;
  UPDATE public.news_events
  SET title = trim(u->>'title'),
      angle_summary = NULLIF(trim(COALESCE(u->>'angle_summary','')),'') ,
      angle_summary_at = CASE WHEN NULLIF(trim(COALESCE(u->>'angle_summary','')),'') IS NOT NULL THEN NULLIF(u->>'angle_summary_at','')::timestamptz ELSE NULL END,
      angle_article_urls = CASE WHEN NULLIF(trim(COALESCE(u->>'angle_summary','')),'') IS NOT NULL AND jsonb_typeof(u->'angle_article_urls') = 'array' THEN u->'angle_article_urls' ELSE '[]'::jsonb END,
      angle_variants = COALESCE(u->'angle_variants','[]'::jsonb),
      keywords = NULLIF(left(trim(COALESCE(u->>'keywords','')),80),''),
      needs_refresh = COALESCE((u->>'title_pending')::boolean,false),
      role_review_after = CASE WHEN NULLIF(u->>'retry_at','') IS NOT NULL THEN NULLIF(u->>'retry_at','')::timestamptz ELSE next_review END
  WHERE id = u->>'id';
 END LOOP;
END;
$function$;
REVOKE ALL ON FUNCTION public.refresh_news_events(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_news_events(uuid, jsonb) TO service_role;
-- ===== 0016_store_same_incident_card_relevance.sql =====
ALTER TABLE public.news_articles ADD COLUMN card_relevant boolean;
COMMENT ON COLUMN public.news_articles.card_relevant IS 'Assessed same-incident inclusion in the unified card list, independent of current-coverage counting; null legacy background stays hidden until assessed.';
CREATE OR REPLACE FUNCTION public.refresh_news_events(token uuid, updates jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE u jsonb; r jsonb; next_review timestamptz;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.news_job WHERE id='fetch-news' AND lease_token=token AND lease_until>now()) THEN RAISE EXCEPTION 'Expired lease'; END IF;
 IF jsonb_typeof(updates) IS DISTINCT FROM 'array' OR jsonb_array_length(updates)>120 THEN RAISE EXCEPTION 'Invalid updates'; END IF;
 FOR u IN SELECT value FROM jsonb_array_elements(updates) LOOP
  IF u->>'title' IS NULL OR length(trim(u->>'title')) NOT BETWEEN 1 AND 240 THEN RAISE EXCEPTION 'Invalid title'; END IF;
  IF jsonb_typeof(u->'article_roles') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Missing article roles'; END IF;
  IF jsonb_typeof(COALESCE(u->'angle_variants','[]'::jsonb)) IS DISTINCT FROM 'array' OR jsonb_array_length(COALESCE(u->'angle_variants','[]'::jsonb))>40 THEN RAISE EXCEPTION 'Invalid angle variants'; END IF;
  FOR r IN SELECT value FROM jsonb_array_elements(u->'article_roles') LOOP
   IF r->>'role' NOT IN ('aktuell','bakgrunn','utenfor','vurderes') OR r->>'url' IS NULL OR length(trim(COALESCE(r->>'reason','')))<1 THEN RAISE EXCEPTION 'Invalid article role'; END IF;
   UPDATE public.news_articles SET event_role=r->>'role', card_relevant=CASE WHEN r->>'role'='aktuell' THEN true WHEN r->>'role'='bakgrunn' THEN COALESCE((r->>'in_card')::boolean,false) ELSE false END,
    event_role_reason=left(trim(r->>'reason'),300), event_role_assessed_at=now(), event_role_attempts=CASE WHEN r->>'role'='vurderes' THEN event_role_attempts+1 ELSE 0 END,
    event_role_retry_at=CASE WHEN r->>'role'='vurderes' THEN now()+least(360.0,5.0*power(2,least(event_role_attempts,6)))*interval '1 minute' ELSE NULL END
   WHERE url=r->>'url' AND event_id::text=u->>'id';
  END LOOP;
  SELECT min(event_role_retry_at) INTO next_review FROM public.news_articles WHERE event_id::text=u->>'id' AND event_role='vurderes' AND event_role_retry_at IS NOT NULL;
  UPDATE public.news_events SET title=trim(u->>'title'),angle_summary=NULLIF(trim(COALESCE(u->>'angle_summary','')),''),
   angle_summary_at=CASE WHEN NULLIF(trim(COALESCE(u->>'angle_summary','')),'') IS NOT NULL THEN NULLIF(u->>'angle_summary_at','')::timestamptz ELSE NULL END,
   angle_article_urls=CASE WHEN NULLIF(trim(COALESCE(u->>'angle_summary','')),'') IS NOT NULL AND jsonb_typeof(u->'angle_article_urls')='array' THEN u->'angle_article_urls' ELSE '[]'::jsonb END,
   angle_variants=COALESCE(u->'angle_variants','[]'::jsonb),keywords=NULLIF(left(trim(COALESCE(u->>'keywords','')),80),''),needs_refresh=COALESCE((u->>'title_pending')::boolean,false),
   role_review_after=CASE WHEN NULLIF(u->>'retry_at','') IS NOT NULL THEN NULLIF(u->>'retry_at','')::timestamptz ELSE next_review END WHERE id=u->>'id';
 END LOOP;
END;
$function$;
REVOKE ALL ON FUNCTION public.refresh_news_events(uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_news_events(uuid,jsonb) TO service_role;
-- ===== 0017_canonical_original_articles.sql =====
ALTER TABLE public.news_articles ADD COLUMN original_id text, ADD COLUMN current_url text, ADD COLUMN observed_at timestamptz, ADD COLUMN superseded_by text;
CREATE OR REPLACE FUNCTION public.news_original_id(publisher text,address text) RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path=public AS $$
DECLARE path text; found text;
BEGIN
 path=split_part(split_part(regexp_replace(address,'^https?://[^/]+',''),'?',1),'#',1);
 IF publisher IN ('ap','vg','e24') THEN found=substring(path from '/i/([A-Za-z0-9]+)(/|$)');
 ELSIF publisher IN ('na','nt') THEN found=substring(path from '/s/([0-9]+-[0-9]+-[0-9]+)(/|$)');
 ELSIF publisher='nrk' THEN found=substring(path from '[.-]([0-9]+\.[0-9]+)/?$');
 ELSIF publisher IN ('ds','vl','dagen','db','tv2') THEN found=substring(path from '/([0-9]{5,})/?$'); END IF;
 RETURN COALESCE(found,'url:'||split_part(address,'#',1));
END $$;
REVOKE ALL ON FUNCTION public.news_original_id(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.news_original_id(text,text) TO service_role;
UPDATE public.news_articles SET original_id=public.news_original_id(source_id,url),current_url=url,observed_at=COALESCE(processed_at,source_checked_at,published_at);
CREATE TEMP TABLE original_aliases AS
SELECT url,first_value(url) OVER(PARTITION BY source_id,original_id ORDER BY observed_at DESC,source_checked_at DESC NULLS LAST,url) AS canonical FROM public.news_articles;
UPDATE public.news_articles a SET superseded_by=x.canonical,excluded=true,processed=true,source_checked_at=COALESCE(a.source_checked_at,now()),source_claimed_until=NULL FROM original_aliases x WHERE a.url=x.url AND x.url<>x.canonical;
DROP TABLE original_aliases;
UPDATE public.news_articles a SET source_check=COALESCE(a.source_check,(SELECT b.source_check FROM public.news_articles b WHERE b.superseded_by=a.url AND b.source_check IS NOT NULL ORDER BY b.source_checked_at DESC NULLS LAST LIMIT 1)) WHERE a.superseded_by IS NULL;
UPDATE public.news_events e SET needs_refresh=true,angle_summary=NULL,angle_summary_at=NULL,angle_article_urls='[]'::jsonb,angle_variants='[]'::jsonb WHERE EXISTS(SELECT 1 FROM public.news_articles a WHERE a.event_id=e.id AND a.superseded_by IS NOT NULL);
CREATE UNIQUE INDEX news_articles_original_unique ON public.news_articles(source_id,original_id) WHERE superseded_by IS NULL;
COMMENT ON COLUMN public.news_articles.url IS 'Immutable storage key for transactional article assignments; use current_url for the current original-article link.';
COMMENT ON COLUMN public.news_articles.original_id IS 'Publisher-scoped stable original article ID; exact URL fallback where no supported publisher ID exists.';
COMMENT ON COLUMN public.news_articles.superseded_by IS 'Internal retained alias merged into this canonical storage URL; excluded from public reads and all analysis queues.';
CREATE OR REPLACE FUNCTION public.merge_news_feed_article() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE existing public.news_articles%ROWTYPE; changed boolean;
BEGIN
 NEW.original_id=public.news_original_id(NEW.source_id,NEW.url); NEW.current_url=NEW.url; NEW.observed_at=now();
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.source_id||':'||NEW.original_id,0));
 SELECT * INTO existing FROM public.news_articles WHERE source_id=NEW.source_id AND original_id=NEW.original_id AND superseded_by IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN NEW; END IF;
 changed=existing.headline IS DISTINCT FROM NEW.headline OR existing.summary IS DISTINCT FROM NEW.summary OR existing.current_url IS DISTINCT FROM NEW.url OR existing.rss_credits IS DISTINCT FROM NEW.rss_credits;
 IF changed THEN
  UPDATE public.news_articles SET headline=NEW.headline,summary=NEW.summary,current_url=NEW.url,observed_at=now(),rss_credits=NEW.rss_credits,
   source_checked_at=NULL,source_attempts=0,source_next_at=NULL,source_claimed_until=NULL,
   processed=CASE WHEN event_id IS NULL THEN false ELSE processed END,
   excluded=CASE WHEN event_id IS NULL THEN false ELSE excluded END,
   event_role=CASE WHEN event_id IS NOT NULL THEN 'vurderes' ELSE event_role END,
   event_role_reason=CASE WHEN event_id IS NOT NULL THEN 'Artikkelen er oppdatert; ny vurdering avventer.' ELSE event_role_reason END,
   event_role_retry_at=CASE WHEN event_id IS NOT NULL THEN now() ELSE NULL END,
   source_check=COALESCE(existing.source_check,NEW.source_check)
  WHERE url=existing.url;
  IF existing.event_id IS NOT NULL THEN UPDATE public.news_events SET needs_refresh=true,role_review_after=now(),angle_summary=NULL,angle_summary_at=NULL,angle_article_urls='[]'::jsonb,angle_variants='[]'::jsonb WHERE id=existing.event_id; END IF;
  UPDATE public.news_job SET last_data_at=now() WHERE id='fetch-news';
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.merge_news_feed_article() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.merge_news_feed_article() TO service_role;
CREATE TRIGGER merge_news_feed_article BEFORE INSERT ON public.news_articles FOR EACH ROW EXECUTE FUNCTION public.merge_news_feed_article();
CREATE OR REPLACE FUNCTION public.save_news_feed(token uuid,articles jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE a jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.news_job WHERE id='fetch-news' AND lease_token=token AND lease_until>now()) THEN RAISE EXCEPTION 'Expired lease'; END IF;
 IF jsonb_typeof(articles) IS DISTINCT FROM 'array' OR jsonb_array_length(articles)>500 THEN RAISE EXCEPTION 'Invalid feed batch'; END IF;
 FOR a IN SELECT value FROM jsonb_array_elements(articles) LOOP
  INSERT INTO public.news_articles(url,source_id,headline,summary,published_at,rss_credits,source_check) VALUES(a->>'url',a->>'source_id',a->>'headline',COALESCE(a->>'summary',''),(a->>'published_at')::timestamptz,a->>'rss_credits',a->'source_check') ON CONFLICT(url) DO NOTHING;
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.save_news_feed(uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.save_news_feed(uuid,jsonb) TO service_role;
-- ===== 0018_store_event_action_lines.sql =====
ALTER TABLE public.news_events ADD COLUMN action_line jsonb, ADD COLUMN action_line_at timestamptz;
COMMENT ON COLUMN public.news_events.action_line IS 'Validated subject, verb_phrase, object_or_complement from latest qualified development; null falls back to keywords.';
GRANT SELECT (action_line, action_line_at) ON public.news_events TO anon, authenticated;
DO $migration$
DECLARE definition text;
BEGIN
 definition := pg_get_functiondef('public.refresh_news_events(uuid,jsonb)'::regprocedure);
 IF position('angle_variants=COALESCE' in definition)=0 THEN RAISE EXCEPTION 'Unexpected refresh function'; END IF;
 definition := replace(definition, 'angle_variants=COALESCE', 'action_line=CASE WHEN u ? ''action_line'' THEN NULLIF(u->''action_line'',''null''::jsonb) ELSE action_line END, action_line_at=CASE WHEN u ? ''action_line'' THEN CASE WHEN jsonb_typeof(u->''action_line'')=''object'' THEN NULLIF(u->>''action_line_at'','''')::timestamptz ELSE NULL END ELSE action_line_at END, angle_variants=COALESCE');
 EXECUTE definition;
END;
$migration$;
REVOKE ALL ON FUNCTION public.refresh_news_events(uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_news_events(uuid,jsonb) TO service_role;