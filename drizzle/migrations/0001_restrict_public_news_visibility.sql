ALTER POLICY "Public collection status" ON public.news_job TO anon, authenticated USING (id = 'fetch-news');
ALTER POLICY "Public news events" ON public.news_events TO anon, authenticated USING (
  EXISTS (
    SELECT 1 FROM public.news_articles AS article
    WHERE article.event_id = news_events.id
      AND article.processed = true
      AND article.excluded = false
      AND article.published_at > now() - interval '24 hours'
      AND article.published_at <= now()
  )
);
COMMENT ON POLICY "Public collection status" ON public.news_job IS 'Expose only the displayed fetch-news status row; public grants exclude lease fields.';
COMMENT ON POLICY "Public news events" ON public.news_events IS 'Expose only events backed by current processed, included articles.';