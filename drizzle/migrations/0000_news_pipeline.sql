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