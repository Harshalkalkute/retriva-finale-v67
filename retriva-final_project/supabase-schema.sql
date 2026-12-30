-- ====================================================================
-- RETRIVA SUPABASE PRODUCTION DATABASE SCHEMA & SECURITY POLICIES
-- ====================================================================
-- Run this script in your Supabase Project > SQL Editor (New query > Run).
-- Safe to re-run after partial failures; preserves all existing tables & rows.
-- ====================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Helper function for automatic updated_at timestamps
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = TIMEZONE('utc'::text, NOW());
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ====================================================================
-- 1. PROFILES TABLE (Linked directly to Supabase Auth users)
-- ====================================================================
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  avatar TEXT DEFAULT 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=250&q=80',
  phone TEXT DEFAULT '',
  trust_score INTEGER NOT NULL DEFAULT 95,
  verified BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- Reconcile missing columns if public.profiles pre-existed
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS name TEXT NOT NULL DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar TEXT DEFAULT 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=250&q=80';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone TEXT DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS trust_score INTEGER NOT NULL DEFAULT 95;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS verified BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL;

DROP TRIGGER IF EXISTS set_profiles_updated_at ON public.profiles;
CREATE TRIGGER set_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ====================================================================
-- 2. REPORTS TABLE (Unified table for both Lost & Found Item Reports)
-- ====================================================================
CREATE TABLE IF NOT EXISTS public.reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('lost', 'found')),
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  brand TEXT DEFAULT '',
  color TEXT NOT NULL DEFAULT 'Unspecified',
  location_address TEXT NOT NULL DEFAULT '',
  location_city TEXT NOT NULL DEFAULT '',
  location_area TEXT NOT NULL DEFAULT '',
  location_landmark TEXT DEFAULT '',
  location_lat NUMERIC,
  location_lng NUMERIC,
  date DATE NOT NULL DEFAULT CURRENT_DATE,
  time TEXT DEFAULT '',
  images TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  distinctive_features TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  secret_identifiers TEXT DEFAULT '',
  reward TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'in_review', 'matched', 'claimed', 'returned')),
  holding_status TEXT DEFAULT 'with_finder' CHECK (holding_status IS NULL OR holding_status IN ('with_finder', 'with_security', 'police_station', 'lost_and_found_office')),
  contact_name TEXT NOT NULL DEFAULT '',
  contact_email TEXT NOT NULL DEFAULT '',
  contact_phone TEXT DEFAULT '',
  contact_show_phone BOOLEAN NOT NULL DEFAULT false,
  match_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- Reconcile ownership & item columns if public.reports already existed prior to this migration
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'reports' AND column_name = 'user_id'
  ) THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'reports' AND column_name = 'owner_id' AND data_type = 'uuid'
    ) THEN
      ALTER TABLE public.reports RENAME COLUMN owner_id TO user_id;
    ELSIF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'reports' AND column_name = 'reporter_id' AND data_type = 'uuid'
    ) THEN
      ALTER TABLE public.reports RENAME COLUMN reporter_id TO user_id;
    ELSIF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'reports' AND column_name = 'created_by' AND data_type = 'uuid'
    ) THEN
      ALTER TABLE public.reports RENAME COLUMN created_by TO user_id;
    ELSE
      ALTER TABLE public.reports ADD COLUMN user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;
    END IF;
  END IF;
END $$;

ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS type TEXT NOT NULL DEFAULT 'lost';
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS title TEXT NOT NULL DEFAULT '';
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'Other';
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS brand TEXT DEFAULT '';
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS color TEXT NOT NULL DEFAULT 'Unspecified';
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS location_address TEXT NOT NULL DEFAULT '';
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS location_city TEXT NOT NULL DEFAULT '';
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS location_area TEXT NOT NULL DEFAULT '';
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS location_landmark TEXT DEFAULT '';
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS location_lat NUMERIC;
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS location_lng NUMERIC;
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS date DATE NOT NULL DEFAULT CURRENT_DATE;
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS time TEXT DEFAULT '';
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS images TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS distinctive_features TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS secret_identifiers TEXT DEFAULT '';
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS reward TEXT DEFAULT '';
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS holding_status TEXT DEFAULT 'with_finder';
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS contact_name TEXT NOT NULL DEFAULT '';
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS contact_email TEXT NOT NULL DEFAULT '';
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS contact_phone TEXT DEFAULT '';
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS contact_show_phone BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS match_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL;
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL;

-- Reconcile reports.status check constraint safely (PostgreSQL word boundary uses \y)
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
      AND rel.relname = 'reports'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ~* '\ystatus\y'
      AND pg_get_constraintdef(con.oid) !~* 'holding_status'
  LOOP
    EXECUTE format('ALTER TABLE public.reports DROP CONSTRAINT IF EXISTS %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.reports DROP CONSTRAINT IF EXISTS reports_status_check;
ALTER TABLE public.reports
  ADD CONSTRAINT reports_status_check
  CHECK (status IN ('active', 'in_review', 'matched', 'claimed', 'returned'));

CREATE INDEX IF NOT EXISTS idx_reports_user_id ON public.reports(user_id);
CREATE INDEX IF NOT EXISTS idx_reports_type_status ON public.reports(type, status);
CREATE INDEX IF NOT EXISTS idx_reports_created_at ON public.reports(created_at DESC);

DROP TRIGGER IF EXISTS set_reports_updated_at ON public.reports;
CREATE TRIGGER set_reports_updated_at
  BEFORE UPDATE ON public.reports
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Safe public view that masks private fields for non-owners
CREATE OR REPLACE VIEW public.reports_safe
WITH (security_invoker = true) AS
SELECT
  id,
  user_id,
  type,
  title,
  category,
  description,
  brand,
  color,
  CASE WHEN auth.uid() = user_id THEN location_address ELSE '' END AS location_address,
  location_city,
  location_area,
  location_landmark,
  location_lat,
  location_lng,
  date,
  time,
  images,
  distinctive_features,
  CASE WHEN auth.uid() = user_id THEN secret_identifiers ELSE '' END AS secret_identifiers,
  reward,
  status,
  holding_status,
  contact_name,
  CASE WHEN auth.uid() = user_id THEN contact_email ELSE '' END AS contact_email,
  CASE WHEN auth.uid() = user_id THEN contact_phone ELSE '' END AS contact_phone,
  false AS contact_show_phone,
  match_count,
  created_at,
  updated_at
FROM public.reports;

-- ====================================================================
-- 3. MATCHES TABLE (AI Correlation & Matchmaking)
-- ====================================================================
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

-- Reconcile columns if public.matches pre-existed with an older schema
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

-- Ensure confidence_score stays within 0..100
ALTER TABLE public.matches DROP CONSTRAINT IF EXISTS matches_confidence_score_check;
ALTER TABLE public.matches
  ADD CONSTRAINT matches_confidence_score_check
  CHECK (confidence_score >= 0 AND confidence_score <= 100);

-- Re-point foreign keys and collapse exact duplicate (lost_item_id, found_item_id) pairs safely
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

-- ====================================================================
-- 4. CLAIMS TABLE (Ownership Claims & Recovery Requests)
-- ====================================================================
CREATE TABLE IF NOT EXISTS public.claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL REFERENCES public.reports(id) ON DELETE CASCADE,
  item_title TEXT NOT NULL,
  item_type TEXT NOT NULL,
  claimant_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  claimant_name TEXT NOT NULL,
  claimant_email TEXT NOT NULL DEFAULT '',
  proof_description TEXT NOT NULL,
  proof_images TEXT[] DEFAULT ARRAY[]::TEXT[],
  security_answers TEXT DEFAULT '',
  match_id UUID REFERENCES public.matches(id) ON DELETE SET NULL,
  lost_item_id UUID REFERENCES public.reports(id) ON DELETE SET NULL,
  finder_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled', 'completed')),
  status_note TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- Reconcile recovery workflow columns & status check constraint if public.claims pre-existed
ALTER TABLE public.claims ADD COLUMN IF NOT EXISTS claimant_email TEXT NOT NULL DEFAULT '';
ALTER TABLE public.claims ADD COLUMN IF NOT EXISTS proof_images TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE public.claims ADD COLUMN IF NOT EXISTS security_answers TEXT DEFAULT '';
ALTER TABLE public.claims ADD COLUMN IF NOT EXISTS status_note TEXT DEFAULT '';
ALTER TABLE public.claims ADD COLUMN IF NOT EXISTS match_id UUID REFERENCES public.matches(id) ON DELETE SET NULL;
ALTER TABLE public.claims ADD COLUMN IF NOT EXISTS lost_item_id UUID REFERENCES public.reports(id) ON DELETE SET NULL;
ALTER TABLE public.claims ADD COLUMN IF NOT EXISTS finder_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.claims ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL;
ALTER TABLE public.claims ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL;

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
      AND rel.relname = 'claims'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ~* '\ystatus\y'
  LOOP
    EXECUTE format('ALTER TABLE public.claims DROP CONSTRAINT IF EXISTS %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.claims DROP CONSTRAINT IF EXISTS claims_status_check;
ALTER TABLE public.claims
  ADD CONSTRAINT claims_status_check
  CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled', 'completed'));

-- Backfill finder_id from reports.user_id for any existing claims
UPDATE public.claims c
SET finder_id = r.user_id
FROM public.reports r
WHERE c.item_id = r.id AND c.finder_id IS NULL;

-- Prevent duplicate active recovery requests for the same item and claimant
CREATE UNIQUE INDEX IF NOT EXISTS idx_claims_active_unique
  ON public.claims(item_id, claimant_id)
  WHERE status IN ('pending', 'accepted');

CREATE INDEX IF NOT EXISTS idx_claims_claimant_id ON public.claims(claimant_id);
CREATE INDEX IF NOT EXISTS idx_claims_finder_id ON public.claims(finder_id);
CREATE INDEX IF NOT EXISTS idx_claims_item_id ON public.claims(item_id);

DROP TRIGGER IF EXISTS set_claims_updated_at ON public.claims;
CREATE TRIGGER set_claims_updated_at
  BEFORE UPDATE ON public.claims
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ====================================================================
-- 5. MESSAGES TABLE (Secure In-App Communication)
-- ====================================================================
CREATE TABLE IF NOT EXISTS public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id TEXT NOT NULL,
  item_id UUID NOT NULL REFERENCES public.reports(id) ON DELETE CASCADE,
  item_title TEXT NOT NULL,
  sender_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sender_name TEXT NOT NULL,
  sender_avatar TEXT DEFAULT '',
  receiver_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  is_system BOOLEAN DEFAULT false,
  timestamp TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS conversation_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS item_title TEXT NOT NULL DEFAULT '';
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS sender_name TEXT NOT NULL DEFAULT '';
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS sender_avatar TEXT DEFAULT '';
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS is_system BOOLEAN DEFAULT false;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS timestamp TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL;

CREATE INDEX IF NOT EXISTS idx_messages_item_timestamp ON public.messages(item_id, timestamp ASC);
CREATE INDEX IF NOT EXISTS idx_messages_participants ON public.messages(sender_id, receiver_id);

-- ====================================================================
-- 6. NOTIFICATIONS TABLE
-- ====================================================================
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

-- Reconcile user_id & notification columns if public.notifications pre-existed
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

-- Remove exact duplicate match notifications before applying partial unique index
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

-- ====================================================================
-- 7. AUTOMATIC MATCH COUNT & NOTIFICATION TRIGGERS
-- ====================================================================
CREATE OR REPLACE FUNCTION public.handle_match_change()
RETURNS TRIGGER AS $$
DECLARE
  lost_rec RECORD;
  found_rec RECORD;
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Keep reports.match_count accurate for both lost & found reports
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

    -- Notify the lost-item owner automatically (deduplicated)
    SELECT id, user_id, title INTO lost_rec FROM public.reports WHERE id = NEW.lost_item_id;
    SELECT id, user_id, title INTO found_rec FROM public.reports WHERE id = NEW.found_item_id;

    IF lost_rec.user_id IS NOT NULL
       AND found_rec.user_id IS NOT NULL
       AND lost_rec.user_id <> found_rec.user_id THEN
      INSERT INTO public.notifications (
        user_id,
        title,
        message,
        type,
        related_item_id,
        related_match_id,
        read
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

-- ====================================================================
-- 8. AUTOMATIC USER PROFILE TRIGGER & BACKFILL
-- ====================================================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, name, email, avatar, trust_score, verified, created_at, updated_at)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
    COALESCE(NEW.email, ''),
    COALESCE(NEW.raw_user_meta_data->>'avatar_url', 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=250&q=80'),
    95,
    true,
    NOW(),
    NOW()
  )
  ON CONFLICT (id) DO UPDATE SET
    name = COALESCE(NULLIF(EXCLUDED.name, ''), public.profiles.name),
    email = COALESCE(NULLIF(EXCLUDED.email, ''), public.profiles.email),
    updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

INSERT INTO public.profiles (id, name, email, avatar, trust_score, verified)
SELECT 
  u.id,
  COALESCE(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', split_part(u.email, '@', 1)),
  COALESCE(u.email, ''),
  COALESCE(u.raw_user_meta_data->>'avatar_url', 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=250&q=80'),
  95,
  true
FROM auth.users u
ON CONFLICT (id) DO NOTHING;

-- ====================================================================
-- 9. ROW LEVEL SECURITY (RLS) POLICIES
-- ====================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Profiles Policies
DROP POLICY IF EXISTS "Public profiles are viewable by everyone" ON public.profiles;
CREATE POLICY "Public profiles are viewable by everyone"
  ON public.profiles FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Users can insert their own profile" ON public.profiles;
CREATE POLICY "Users can insert their own profile"
  ON public.profiles FOR INSERT
  WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users can update their own profile" ON public.profiles;
CREATE POLICY "Users can update their own profile"
  ON public.profiles FOR UPDATE
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- Reports Policies (Consistent with public.reports.user_id)
DROP POLICY IF EXISTS "Anyone can view reports" ON public.reports;
CREATE POLICY "Anyone can view reports"
  ON public.reports FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Authenticated users can create reports" ON public.reports;
CREATE POLICY "Authenticated users can create reports"
  ON public.reports FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update their own reports" ON public.reports;
CREATE POLICY "Users can update their own reports"
  ON public.reports FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete their own reports" ON public.reports;
CREATE POLICY "Users can delete their own reports"
  ON public.reports FOR DELETE
  USING (auth.uid() = user_id);

-- Matches Policies (Only report owners can record/update matches for their reports)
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

-- Claims / Recovery Requests Policies
DROP POLICY IF EXISTS "Users can view their own claims or claims on their reports" ON public.claims;
CREATE POLICY "Users can view their own claims or claims on their reports"
  ON public.claims FOR SELECT
  USING (
    auth.uid() = claimant_id OR
    EXISTS (SELECT 1 FROM public.reports WHERE reports.id = claims.item_id AND reports.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "Authenticated users can submit claims" ON public.claims;
CREATE POLICY "Authenticated users can submit claims"
  ON public.claims FOR INSERT
  WITH CHECK (
    auth.uid() = claimant_id
    AND status = 'pending'
    AND NOT EXISTS (
      SELECT 1 FROM public.reports r
      WHERE r.id = claims.item_id AND r.user_id = auth.uid()
    )
    AND (
      claims.lost_item_id IS NULL OR EXISTS (
        SELECT 1 FROM public.reports lr
        WHERE lr.id = claims.lost_item_id
          AND lr.user_id = auth.uid()
          AND lr.type = 'lost'
      )
    )
  );

DROP POLICY IF EXISTS "Item owner can update claim status" ON public.claims;
DROP POLICY IF EXISTS "Found report owner can respond to claims" ON public.claims;
CREATE POLICY "Found report owner can respond to claims"
  ON public.claims FOR UPDATE
  USING (
    auth.uid() <> claimant_id
    AND EXISTS (
      SELECT 1 FROM public.reports r
      WHERE r.id = claims.item_id AND r.user_id = auth.uid()
    )
  )
  WITH CHECK (
    auth.uid() <> claimant_id
    AND status IN ('accepted', 'declined', 'completed')
    AND EXISTS (
      SELECT 1 FROM public.reports r
      WHERE r.id = claims.item_id AND r.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Claimant can cancel own pending claim" ON public.claims;
CREATE POLICY "Claimant can cancel own pending claim"
  ON public.claims FOR UPDATE
  USING (
    auth.uid() = claimant_id AND status = 'pending'
  )
  WITH CHECK (
    auth.uid() = claimant_id AND status = 'cancelled'
  );

-- Messages Policies
DROP POLICY IF EXISTS "Participants can view messages" ON public.messages;
CREATE POLICY "Participants can view messages"
  ON public.messages FOR SELECT
  USING (auth.uid() = sender_id OR auth.uid() = receiver_id);

DROP POLICY IF EXISTS "Authenticated users can send messages" ON public.messages;
CREATE POLICY "Authenticated users can send messages"
  ON public.messages FOR INSERT
  WITH CHECK (auth.uid() = sender_id);

-- Notifications Policies (Strictly scoped to owner for SELECT/UPDATE; scoped participants for INSERT)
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

-- ====================================================================
-- 10. STORAGE BUCKET & POLICIES: item-images (storage.objects uses "owner", not "user_id")
-- ====================================================================
INSERT INTO storage.buckets (id, name, public)
VALUES ('item-images', 'item-images', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "Public item image access" ON storage.objects;
CREATE POLICY "Public item image access"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'item-images');

DROP POLICY IF EXISTS "Authenticated users can upload item images" ON storage.objects;
CREATE POLICY "Authenticated users can upload item images"
  ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'item-images' AND auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Users can update their own uploaded images" ON storage.objects;
CREATE POLICY "Users can update their own uploaded images"
  ON storage.objects FOR UPDATE
  USING (bucket_id = 'item-images' AND auth.uid() = owner);

DROP POLICY IF EXISTS "Users can delete their own uploaded images" ON storage.objects;
CREATE POLICY "Users can delete their own uploaded images"
  ON storage.objects FOR DELETE
  USING (bucket_id = 'item-images' AND auth.uid() = owner);

-- ====================================================================
-- 11. REALTIME PUBLICATION (Notifications, Recovery Claims, Matches)
-- ====================================================================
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
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'claims'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.claims;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'matches'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.matches;
    END IF;
  END IF;
END $$;

-- Refresh PostgREST schema cache immediately so new tables & columns are visible
NOTIFY pgrst, 'reload schema';
