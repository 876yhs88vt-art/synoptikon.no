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