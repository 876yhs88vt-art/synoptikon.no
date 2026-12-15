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