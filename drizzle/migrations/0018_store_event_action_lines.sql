ALTER TABLE public.news_events ADD COLUMN action_line jsonb, ADD COLUMN action_line_at timestamptz;
COMMENT ON COLUMN public.news_events.action_line IS 'Validated subject, verb_phrase, object_or_complement from latest qualified development; null falls back to keywords.';
GRANT SELECT (action_line, action_line_at) ON public.news_events TO anon, authenticated;
DO $migration$
DECLARE definition text;
BEGIN
 definition := pg_get_functiondef('public.refresh_news_events(uuid,jsonb)'::regprocedure);
 IF position('angle_variants=COALESCE' in definition)=0 THEN RAISE EXCEPTION 'Unexpected refresh function'; END IF;
 definition := replace(definition, 'angle_variants=COALESCE', 'action_line=CASE WHEN u ? ''action_line'' THEN NULLIF(u->''action_line'',''null''::jsonb) ELSE action_line END, action_line_at=CASE WHEN u ? ''action_line'' THEN CASE WHEN jsonb_typeof(u->''action_line'')=''object'' THEN NULLIF(u->>''action_line_at'','''')::timestamptz ELSE NULL END ELSE action_line_at END, angle_variants=COALESCE');
 EXECUTE definition;
END;
$migration$;
REVOKE ALL ON FUNCTION public.refresh_news_events(uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_news_events(uuid,jsonb) TO service_role;