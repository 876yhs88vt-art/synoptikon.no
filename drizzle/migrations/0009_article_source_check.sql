ALTER TABLE public.news_articles ADD COLUMN IF NOT EXISTS source_check jsonb, ADD COLUMN IF NOT EXISTS source_checked_at timestamptz;
GRANT SELECT (source_check, source_checked_at) ON public.news_articles TO anon, authenticated;
CREATE INDEX IF NOT EXISTS news_articles_source_unchecked ON public.news_articles (published_at DESC) WHERE source_checked_at IS NULL;