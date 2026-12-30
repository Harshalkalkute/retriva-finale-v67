-- Run AFTER supabase-schema.sql (run again if you ever re-run that file)
BEGIN;
-- 1. Private report columns: not readable straight from the table
REVOKE SELECT ON public.reports FROM PUBLIC, anon, authenticated;
DO $$ DECLARE cols text; BEGIN
  SELECT string_agg(quote_ident(column_name), ',') INTO cols FROM information_schema.columns
  WHERE table_schema='public' AND table_name='reports'
    AND column_name NOT IN ('secret_identifiers','contact_email','contact_phone','location_address');
  EXECUTE format('GRANT SELECT (%s) ON public.reports TO anon, authenticated', cols);
END $$;
-- 2. Safe view: everyone sees every report, only the owner sees private fields
ALTER VIEW public.reports_safe SET (security_invoker = false);
REVOKE ALL ON public.reports_safe FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.reports_safe TO anon, authenticated;
-- 3. Profiles (email, phone): own row only
DROP POLICY IF EXISTS "Public profiles are viewable by everyone" ON public.profiles;
DROP POLICY IF EXISTS "Own profile only" ON public.profiles;
CREATE POLICY "Own profile only" ON public.profiles FOR SELECT USING (auth.uid() = id);
-- 4. Live feed: a tiny public "something changed" signal
CREATE TABLE IF NOT EXISTS public.feed_ping (id int PRIMARY KEY, changed_at timestamptz NOT NULL DEFAULT now());
INSERT INTO public.feed_ping (id) VALUES (1) ON CONFLICT DO NOTHING;
ALTER TABLE public.feed_ping ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "read ping" ON public.feed_ping;
CREATE POLICY "read ping" ON public.feed_ping FOR SELECT USING (true);
GRANT SELECT ON public.feed_ping TO anon, authenticated;
CREATE OR REPLACE FUNCTION public.ping_feed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN UPDATE public.feed_ping SET changed_at = now() WHERE id = 1; RETURN NULL; END $$;
DROP TRIGGER IF EXISTS reports_ping ON public.reports;
CREATE TRIGGER reports_ping AFTER INSERT OR UPDATE OR DELETE ON public.reports FOR EACH STATEMENT EXECUTE FUNCTION public.ping_feed();
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND tablename='feed_ping')
  THEN ALTER PUBLICATION supabase_realtime ADD TABLE public.feed_ping; END IF;
END $$;
COMMIT;
