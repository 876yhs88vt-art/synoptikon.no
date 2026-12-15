REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.news_articles, public.news_events, public.news_job FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.news_articles, public.news_events, public.news_job TO service_role;
ALTER TABLE public.news_articles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.news_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.news_job ENABLE ROW LEVEL SECURITY;