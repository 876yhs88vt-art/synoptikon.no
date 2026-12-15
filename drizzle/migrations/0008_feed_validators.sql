ALTER TABLE public.news_job ADD COLUMN IF NOT EXISTS feed_validators jsonb NOT NULL DEFAULT '{}'::jsonb;
GRANT ALL ON public.news_job TO service_role;