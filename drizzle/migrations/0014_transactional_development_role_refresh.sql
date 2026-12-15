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