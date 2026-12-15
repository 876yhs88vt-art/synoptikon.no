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