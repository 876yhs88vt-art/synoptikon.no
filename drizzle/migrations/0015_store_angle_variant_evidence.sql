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