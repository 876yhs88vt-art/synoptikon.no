REVOKE SELECT ON TABLE public.news_job FROM PUBLIC, anon, authenticated;
REVOKE SELECT (lease_until, lease_token) ON public.news_job FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, status, message, updated_at, sources, pending) ON public.news_job TO anon, authenticated;