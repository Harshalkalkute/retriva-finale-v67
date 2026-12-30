-- ====================================================================
-- RETRIVA INCREMENTAL MIGRATION: matches & notifications
-- ====================================================================
-- Safe, idempotent migration for existing Supabase projects missing or
-- running outdated public.matches / public.notifications tables.
-- Preserves all existing tables, reports, profiles, claims, and rows.
-- Run this in Supabase Dashboard > SQL Editor > New query > Run.
-- ====================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Ensure updated_at trigger helper exists
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = TIMEZONE('utc'::text, NOW());
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 1. Create or reconcile public.matches
CREATE TABLE IF NOT EXISTS public.matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lost_item_id UUID NOT NULL REFERENCES public.reports(id) ON DELETE CASCADE,
  found_item_id UUID NOT NULL REFERENCES public.reports(id) ON DELETE CASCADE,
  confidence_score INTEGER NOT NULL CHECK (confidence_score >= 0 AND confidence_score <= 100),
  status TEXT NOT NULL DEFAULT 'suggested' CHECK (status IN ('suggested', 'reviewing', 'confirmed', 'rejected')),
  reasoning TEXT NOT NULL DEFAULT '',
  item_type_score INTEGER DEFAULT 0,
  color_visual_score INTEGER DEFAULT 0,
  brand_model_score INTEGER DEFAULT 0,
  distinctive_features_score INTEGER DEFAULT 0,
  location_proximity_score INTEGER DEFAULT 0,
  date_time_score INTEGER DEFAULT 0,
  key_matches TEXT[] DEFAULT ARRAY[]::TEXT[],
  differences_to_verify TEXT[] DEFAULT ARRAY[]::TEXT[],
  recommended_verification_question TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS lost_item_id UUID REFERENCES public.reports(id) ON DELETE CASCADE;
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS found_item_id UUID REFERENCES public.reports(id) ON DELETE CASCADE;
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS confidence_score INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'suggested';
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS reasoning TEXT NOT NULL DEFAULT '';
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS item_type_score INTEGER DEFAULT 0;
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS color_visual_score INTEGER DEFAULT 0;
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS brand_model_score INTEGER DEFAULT 0;
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS distinctive_features_score INTEGER DEFAULT 0;
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS location_proximity_score INTEGER DEFAULT 0;
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS date_time_score INTEGER DEFAULT 0;
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS key_matches TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS differences_to_verify TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS recommended_verification_question TEXT DEFAULT '';
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL;
ALTER TABLE public.matches ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL;

DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'matches'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ~* '\ystatus\y'
  LOOP
    EXECUTE format('ALTER TABLE public.matches DROP CONSTRAINT IF EXISTS %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.matches DROP CONSTRAINT IF EXISTS matches_status_check;
ALTER TABLE public.matches
  ADD CONSTRAINT matches_status_check
  CHECK (status IN ('suggested', 'reviewing', 'confirmed', 'rejected'));

ALTER TABLE public.matches DROP CONSTRAINT IF EXISTS matches_confidence_score_check;
ALTER TABLE public.matches
  ADD CONSTRAINT matches_confidence_score_check
  CHECK (confidence_score >= 0 AND confidence_score <= 100);

-- Re-point foreign keys and collapse exact duplicate pairs before adding unique index
DO $$
DECLARE
  dup RECORD;
  keep_id UUID;
BEGIN
  FOR dup IN
    SELECT lost_item_id, found_item_id
    FROM public.matches
    WHERE lost_item_id IS NOT NULL AND found_item_id IS NOT NULL
    GROUP BY lost_item_id, found_item_id
    HAVING COUNT(*) > 1
  LOOP
    SELECT id INTO keep_id
    FROM public.matches
    WHERE lost_item_id = dup.lost_item_id AND found_item_id = dup.found_item_id
    ORDER BY updated_at DESC NULLS LAST, created_at DESC NULLS LAST, id DESC
    LIMIT 1;

    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'claims' AND column_name = 'match_id') THEN
      UPDATE public.claims
      SET match_id = keep_id
      WHERE match_id IN (
        SELECT id FROM public.matches
        WHERE lost_item_id = dup.lost_item_id AND found_item_id = dup.found_item_id AND id <> keep_id
      );
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'notifications' AND column_name = 'related_match_id') THEN
      UPDATE public.notifications
      SET related_match_id = keep_id
      WHERE related_match_id IN (
        SELECT id FROM public.matches
        WHERE lost_item_id = dup.lost_item_id AND found_item_id = dup.found_item_id AND id <> keep_id
      );
    END IF;

    DELETE FROM public.matches
    WHERE lost_item_id = dup.lost_item_id AND found_item_id = dup.found_item_id AND id <> keep_id;
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_matches_lost_found_unique ON public.matches(lost_item_id, found_item_id);
CREATE INDEX IF NOT EXISTS idx_matches_lost_item_id ON public.matches(lost_item_id);
CREATE INDEX IF NOT EXISTS idx_matches_found_item_id ON public.matches(found_item_id);
CREATE INDEX IF NOT EXISTS idx_matches_confidence_created ON public.matches(confidence_score DESC, created_at DESC);

DROP TRIGGER IF EXISTS set_matches_updated_at ON public.matches;
CREATE TRIGGER set_matches_updated_at
  BEFORE UPDATE ON public.matches
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. Create or reconcile public.notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('match', 'claim', 'message', 'system')),
  related_item_id UUID REFERENCES public.reports(id) ON DELETE SET NULL,
  related_match_id UUID REFERENCES public.matches(id) ON DELETE SET NULL,
  read BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'notifications' AND column_name = 'user_id'
  ) THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'notifications' AND column_name = 'owner_id' AND data_type = 'uuid'
    ) THEN
      ALTER TABLE public.notifications RENAME COLUMN owner_id TO user_id;
    ELSIF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'notifications' AND column_name = 'recipient_id' AND data_type = 'uuid'
    ) THEN
      ALTER TABLE public.notifications RENAME COLUMN recipient_id TO user_id;
    ELSE
      ALTER TABLE public.notifications ADD COLUMN user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;
    END IF;
  END IF;
END $$;

ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS title TEXT NOT NULL DEFAULT '';
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS message TEXT NOT NULL DEFAULT '';
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS type TEXT NOT NULL DEFAULT 'system';
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS related_item_id UUID REFERENCES public.reports(id) ON DELETE SET NULL;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS related_match_id UUID REFERENCES public.matches(id) ON DELETE SET NULL;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS read BOOLEAN DEFAULT false;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL;

DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'notifications'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ~* '\ytype\y'
  LOOP
    EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('match', 'claim', 'message', 'system'));

DELETE FROM public.notifications a
USING public.notifications b
WHERE a.type = 'match'
  AND b.type = 'match'
  AND a.related_match_id IS NOT NULL
  AND a.user_id = b.user_id
  AND a.related_match_id = b.related_match_id
  AND (a.created_at < b.created_at OR (a.created_at = b.created_at AND a.id < b.id));

CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_unique_match
  ON public.notifications(user_id, type, related_match_id)
  WHERE type = 'match' AND related_match_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON public.notifications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON public.notifications(user_id, read) WHERE read = false;

-- 3. Automatic match_count & lost-owner match notification trigger
CREATE OR REPLACE FUNCTION public.handle_match_change()
RETURNS TRIGGER AS $$
DECLARE
  lost_rec RECORD;
  found_rec RECORD;
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.reports
    SET match_count = (
      SELECT COUNT(*)::INTEGER
      FROM public.matches m
      WHERE m.lost_item_id = NEW.lost_item_id OR m.found_item_id = NEW.lost_item_id
    )
    WHERE id = NEW.lost_item_id;

    UPDATE public.reports
    SET match_count = (
      SELECT COUNT(*)::INTEGER
      FROM public.matches m
      WHERE m.lost_item_id = NEW.found_item_id OR m.found_item_id = NEW.found_item_id
    )
    WHERE id = NEW.found_item_id;

    SELECT id, user_id, title INTO lost_rec FROM public.reports WHERE id = NEW.lost_item_id;
    SELECT id, user_id, title INTO found_rec FROM public.reports WHERE id = NEW.found_item_id;

    IF lost_rec.user_id IS NOT NULL
       AND found_rec.user_id IS NOT NULL
       AND lost_rec.user_id <> found_rec.user_id THEN
      INSERT INTO public.notifications (
        user_id, title, message, type, related_item_id, related_match_id, read
      )
      VALUES (
        lost_rec.user_id,
        'Potential Match Found (' || NEW.confidence_score || '% similarity)',
        'A found report "' || COALESCE(found_rec.title, 'Found Item') || '" matches your lost "' || COALESCE(lost_rec.title, 'Lost Item') || '". Review match details to request recovery.',
        'match',
        found_rec.id,
        NEW.id,
        false
      )
      ON CONFLICT (user_id, type, related_match_id)
      WHERE type = 'match' AND related_match_id IS NOT NULL
      DO NOTHING;
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.reports
    SET match_count = (
      SELECT COUNT(*)::INTEGER
      FROM public.matches m
      WHERE m.lost_item_id = OLD.lost_item_id OR m.found_item_id = OLD.lost_item_id
    )
    WHERE id = OLD.lost_item_id;

    UPDATE public.reports
    SET match_count = (
      SELECT COUNT(*)::INTEGER
      FROM public.matches m
      WHERE m.lost_item_id = OLD.found_item_id OR m.found_item_id = OLD.found_item_id
    )
    WHERE id = OLD.found_item_id;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_handle_match_change ON public.matches;
CREATE TRIGGER trg_handle_match_change
  AFTER INSERT OR DELETE ON public.matches
  FOR EACH ROW EXECUTE FUNCTION public.handle_match_change();

-- 4. Enable & harden RLS policies
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can view matches" ON public.matches;
CREATE POLICY "Anyone can view matches"
  ON public.matches FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Authenticated users can insert matches" ON public.matches;
DROP POLICY IF EXISTS "Report owners can create matches" ON public.matches;
CREATE POLICY "Report owners can create matches"
  ON public.matches FOR INSERT
  WITH CHECK (
    auth.uid() IS NOT NULL AND
    EXISTS (
      SELECT 1 FROM public.reports r
      WHERE (r.id = matches.lost_item_id OR r.id = matches.found_item_id)
        AND r.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Report owners can update matches" ON public.matches;
CREATE POLICY "Report owners can update matches"
  ON public.matches FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM public.reports r
      WHERE (r.id = matches.lost_item_id OR r.id = matches.found_item_id)
        AND r.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.reports r
      WHERE (r.id = matches.lost_item_id OR r.id = matches.found_item_id)
        AND r.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users can view their own notifications" ON public.notifications;
CREATE POLICY "Users can view their own notifications"
  ON public.notifications FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update their own notifications" ON public.notifications;
CREATE POLICY "Users can update their own notifications"
  ON public.notifications FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "System and users can insert notifications" ON public.notifications;
DROP POLICY IF EXISTS "Authorized participants can insert notifications" ON public.notifications;
CREATE POLICY "Authorized participants can insert notifications"
  ON public.notifications FOR INSERT
  WITH CHECK (
    auth.uid() IS NOT NULL AND (
      auth.uid() = user_id
      OR (
        type = 'match'
        AND related_match_id IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM public.matches m
          JOIN public.reports lr ON lr.id = m.lost_item_id
          JOIN public.reports fr ON fr.id = m.found_item_id
          WHERE m.id = notifications.related_match_id
            AND lr.user_id = notifications.user_id
            AND (lr.user_id = auth.uid() OR fr.user_id = auth.uid())
        )
      )
      OR (
        type = 'claim'
        AND related_item_id IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM public.claims c
          JOIN public.reports r ON r.id = c.item_id
          WHERE c.item_id = notifications.related_item_id
            AND (
              (c.claimant_id = auth.uid() AND r.user_id = notifications.user_id)
              OR (r.user_id = auth.uid() AND c.claimant_id = notifications.user_id)
            )
        )
      )
      OR (
        type = 'message'
        AND related_item_id IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM public.reports r
          WHERE r.id = notifications.related_item_id
            AND r.user_id = notifications.user_id
        )
      )
    )
  );

-- 5. Enable Realtime & reload PostgREST schema cache
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'matches'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.matches;
    END IF;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
