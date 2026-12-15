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