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
CREATE TEMP TABLE original_aliases ON COMMIT DROP AS
SELECT url,first_value(url) OVER(PARTITION BY source_id,original_id ORDER BY observed_at DESC,source_checked_at DESC NULLS LAST,url) AS canonical FROM public.news_articles;
UPDATE public.news_articles a SET superseded_by=x.canonical,excluded=true,processed=true,source_checked_at=COALESCE(a.source_checked_at,now()),source_claimed_until=NULL FROM original_aliases x WHERE a.url=x.url AND x.url<>x.canonical;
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