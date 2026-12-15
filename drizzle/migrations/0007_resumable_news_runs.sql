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