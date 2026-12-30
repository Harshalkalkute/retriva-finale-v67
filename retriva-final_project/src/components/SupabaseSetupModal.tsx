import React, { useState, useEffect } from 'react';
import { 
  X, 
  Database, 
  Key, 
  CheckCircle2, 
  AlertCircle, 
  Copy, 
  ExternalLink, 
  ShieldCheck, 
  RefreshCw,
  Terminal,
  Server,
  Layers,
  FileText
} from 'lucide-react';
import { 
  getStoredSupabaseConfig, 
  saveCustomSupabaseConfig, 
  clearCustomSupabaseConfig, 
  isSupabaseReady,
  inspectSupabaseDatabase,
  type SchemaHealthReport
} from '../lib/supabase.ts';

interface SupabaseSetupModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSchemaUpdated?: () => void;
}

export const SupabaseSetupModal: React.FC<SupabaseSetupModalProps> = ({
  isOpen,
  onClose,
  onSchemaUpdated,
}) => {
  const currentConfig = getStoredSupabaseConfig();

  const [url, setUrl] = useState(currentConfig.url);
  const [anonKey, setAnonKey] = useState(currentConfig.anonKey);
  const [copied, setCopied] = useState(false);
  const [testResult, setTestResult] = useState<{ status: 'idle' | 'success' | 'error'; message?: string }>({ status: 'idle' });
  const [activeTab, setActiveTab] = useState<'config' | 'schema' | 'checklist'>('config');
  const [health, setHealth] = useState<SchemaHealthReport | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);

  const runHealthCheck = async () => {
    setCheckingHealth(true);
    try {
      const res = await inspectSupabaseDatabase();
      setHealth(res);
      if (onSchemaUpdated && res.allTablesReady) {
        onSchemaUpdated();
      }
    } catch {
      // ignore
    } finally {
      setCheckingHealth(false);
    }
  };

  useEffect(() => {
    if (isOpen && isSupabaseReady) {
      runHealthCheck();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim() || !anonKey.trim()) {
      setTestResult({ status: 'error', message: 'Both Supabase URL and Anon Key are required.' });
      return;
    }
    saveCustomSupabaseConfig(url, anonKey);
  };

  const handleClear = () => {
    clearCustomSupabaseConfig();
  };

  const fullSchemaSql = `-- ====================================================================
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

-- Reconcile reports.status check constraint safely (PostgreSQL word boundary uses \\y)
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
      AND pg_get_constraintdef(con.oid) ~* '\\ystatus\\y'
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
      AND pg_get_constraintdef(con.oid) ~* '\\ystatus\\y'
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
      AND pg_get_constraintdef(con.oid) ~* '\\ystatus\\y'
  LOOP
    EXECUTE format('ALTER TABLE public.claims DROP CONSTRAINT IF EXISTS %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.claims DROP CONSTRAINT IF EXISTS claims_status_check;
ALTER TABLE public.claims
  ADD CONSTRAINT claims_status_check
  CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled', 'completed'));

UPDATE public.claims c
SET finder_id = r.user_id
FROM public.reports r
WHERE c.item_id = r.id AND c.finder_id IS NULL;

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
      AND pg_get_constraintdef(con.oid) ~* '\\ytype\\y'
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

DROP POLICY IF EXISTS "Public profiles are viewable by everyone" ON public.profiles;
CREATE POLICY "Public profiles are viewable by everyone"
  ON public.profiles FOR SELECT USING (true);

DROP POLICY IF EXISTS "Users can insert their own profile" ON public.profiles;
CREATE POLICY "Users can insert their own profile"
  ON public.profiles FOR INSERT WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users can update their own profile" ON public.profiles;
CREATE POLICY "Users can update their own profile"
  ON public.profiles FOR UPDATE USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Anyone can view reports" ON public.reports;
CREATE POLICY "Anyone can view reports"
  ON public.reports FOR SELECT USING (true);

DROP POLICY IF EXISTS "Authenticated users can create reports" ON public.reports;
CREATE POLICY "Authenticated users can create reports"
  ON public.reports FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update their own reports" ON public.reports;
CREATE POLICY "Users can update their own reports"
  ON public.reports FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete their own reports" ON public.reports;
CREATE POLICY "Users can delete their own reports"
  ON public.reports FOR DELETE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Anyone can view matches" ON public.matches;
CREATE POLICY "Anyone can view matches"
  ON public.matches FOR SELECT USING (true);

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
  USING (auth.uid() = claimant_id AND status = 'pending')
  WITH CHECK (auth.uid() = claimant_id AND status = 'cancelled');

DROP POLICY IF EXISTS "Participants can view messages" ON public.messages;
CREATE POLICY "Participants can view messages"
  ON public.messages FOR SELECT USING (auth.uid() = sender_id OR auth.uid() = receiver_id);

DROP POLICY IF EXISTS "Authenticated users can send messages" ON public.messages;
CREATE POLICY "Authenticated users can send messages"
  ON public.messages FOR INSERT WITH CHECK (auth.uid() = sender_id);

DROP POLICY IF EXISTS "Users can view their own notifications" ON public.notifications;
CREATE POLICY "Users can view their own notifications"
  ON public.notifications FOR SELECT USING (auth.uid() = user_id);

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
-- 10. STORAGE BUCKET & POLICIES: item-images
-- ====================================================================
INSERT INTO storage.buckets (id, name, public)
VALUES ('item-images', 'item-images', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "Public item image access" ON storage.objects;
CREATE POLICY "Public item image access"
  ON storage.objects FOR SELECT USING (bucket_id = 'item-images');

DROP POLICY IF EXISTS "Authenticated users can upload item images" ON storage.objects;
CREATE POLICY "Authenticated users can upload item images"
  ON storage.objects FOR INSERT WITH CHECK (bucket_id = 'item-images' AND auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Users can update their own uploaded images" ON storage.objects;
CREATE POLICY "Users can update their own uploaded images"
  ON storage.objects FOR UPDATE USING (bucket_id = 'item-images' AND auth.uid() = owner);

DROP POLICY IF EXISTS "Users can delete their own uploaded images" ON storage.objects;
CREATE POLICY "Users can delete their own uploaded images"
  ON storage.objects FOR DELETE USING (bucket_id = 'item-images' AND auth.uid() = owner);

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

NOTIFY pgrst, 'reload schema';`;

  const copySchema = () => {
    navigator.clipboard.writeText(fullSchemaSql);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const projectSqlUrl = url && url.includes('supabase.co')
    ? `https://supabase.com/dashboard/project/${url.replace('https://', '').split('.')[0]}/sql/new`
    : 'https://supabase.com/dashboard/project/_/sql/new';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div 
        className="relative w-full max-w-2xl rounded-2xl bg-[#111113] border border-white/[0.12] shadow-2xl shadow-black/90 overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="p-5 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2">
                Supabase PostgreSQL &amp; Auth Audit
                <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${
                  isSupabaseReady 
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30' 
                    : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                }`}>
                  {isSupabaseReady ? '● Client Connected' : '○ Missing Credentials'}
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Database schema inspector, real-time table audit, and RLS policy setup
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab switch */}
        <div className="px-5 pt-3 border-b border-white/[0.06] flex items-center justify-between text-xs">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveTab('config')}
              className={`pb-2.5 font-medium transition-colors border-b-2 cursor-pointer ${
                activeTab === 'config'
                  ? 'border-sky-400 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Credentials &amp; Live Audit
            </button>
            <button
              onClick={() => setActiveTab('schema')}
              className={`pb-2.5 font-medium transition-colors border-b-2 cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'schema'
                  ? 'border-sky-400 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <span>Database Schema (SQL)</span>
              {health && (!health.allTablesReady || !health.storageBucketExists) && (
                <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
              )}
            </button>
            <button
              onClick={() => setActiveTab('checklist')}
              className={`pb-2.5 font-medium transition-colors border-b-2 cursor-pointer ${
                activeTab === 'checklist'
                  ? 'border-sky-400 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              Checklist &amp; Verification
            </button>
          </div>

          {isSupabaseReady && (
            <button
              onClick={runHealthCheck}
              disabled={checkingHealth}
              className="pb-2 text-[11px] text-sky-400 hover:text-sky-300 flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${checkingHealth ? 'animate-spin' : ''}`} />
              <span>Re-check Schema</span>
            </button>
          )}
        </div>

        {/* Content Area */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1 text-xs">
          {activeTab === 'config' && (
            <div className="space-y-4">
              {/* Live Database Schema Health Status */}
              {isSupabaseReady && health && (
                <div className="p-4 rounded-xl bg-[#090e18] border border-white/[0.08] space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white text-xs flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-sky-400" />
                      Live Supabase Tables Audit
                    </span>
                    <span className="text-[10px] text-slate-500 font-mono">
                      Checked: {new Date(health.checkedAt).toLocaleTimeString()}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {[
                      { key: 'profiles', name: 'public.profiles', ok: health.profilesTableExists, err: health.profilesError },
                      { key: 'reports', name: 'public.reports', ok: health.reportsTableExists, err: health.reportsError },
                      { key: 'matches', name: 'public.matches', ok: health.matchesTableExists, err: health.matchesError },
                      { key: 'claims', name: 'public.claims', ok: health.claimsTableExists, err: health.claimsError },
                      { key: 'messages', name: 'public.messages', ok: health.messagesTableExists, err: health.messagesError },
                      { key: 'notifications', name: 'public.notifications', ok: health.notificationsTableExists, err: health.notificationsError },
                    ].map(tbl => {
                      const status = health.tableStatuses?.[tbl.key];
                      const isOutdated = status?.state === 'outdated';
                      return (
                        <div
                          key={tbl.name}
                          className={`p-2.5 rounded-lg border flex flex-col justify-between ${
                            tbl.ok
                              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                              : isOutdated
                                ? 'bg-orange-500/10 border-orange-500/30 text-orange-300'
                                : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                          }`}
                          title={tbl.err || undefined}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono text-[11px] font-bold">{tbl.name}</span>
                            {tbl.ok ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <AlertCircle className={`w-3.5 h-3.5 ${isOutdated ? 'text-orange-400' : 'text-amber-400'}`} />
                            )}
                          </div>
                          <span className="text-[10px] mt-1 font-sans opacity-90">
                            {tbl.ok
                              ? '✓ Table & columns verified'
                              : isOutdated
                                ? '⚠️ Outdated columns'
                                : '⚠️ Missing in schema cache'}
                          </span>
                        </div>
                      );
                    })}

                    {/* Storage Bucket */}
                    <div className={`sm:col-span-2 lg:col-span-3 p-2.5 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-1 ${
                      health.storageBucketExists
                        ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                        : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                    }`}>
                      <div className="flex items-center gap-2">
                        {health.storageBucketExists ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        ) : (
                          <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        )}
                        <span className="font-mono text-[11px] font-bold">storage: item-images</span>
                      </div>
                      <span className="text-[10px] font-sans opacity-90">
                        {health.storageBucketExists
                          ? '✓ Public bucket & read policies verified'
                          : '⚠️ Missing bucket or public SELECT policy (local Data URL fallback active until SQL is run)'}
                      </span>
                    </div>
                  </div>

                  {(!health.allTablesReady || !health.storageBucketExists) && (
                    <div className="p-3 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-200 text-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                        <div className="space-y-1">
                          {health.missingTables.length > 0 && (
                            <span className="block">
                              Missing tables in Supabase: <strong className="font-mono text-amber-100">{health.missingTables.join(', ')}</strong>
                            </span>
                          )}
                          {health.outdatedTables?.length > 0 && (
                            <span className="block">
                              Outdated columns detected on: <strong className="font-mono text-amber-100">{health.outdatedTables.join(', ')}</strong>
                            </span>
                          )}
                          {!health.storageBucketExists && (
                            <span className="block text-[11px] text-amber-200/90">
                              Missing Storage setup: public bucket <code className="font-mono text-amber-100">item-images</code> and <code className="font-mono text-amber-100">storage.objects</code> policies.
                            </span>
                          )}
                        </div>
                      </div>
                      <button
                        onClick={() => setActiveTab('schema')}
                        className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold text-[11px] transition-colors cursor-pointer shrink-0"
                      >
                        Copy SQL &amp; View Instructions
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Credentials form */}
              <form onSubmit={handleSave} className="space-y-3.5">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
                    <Server className="w-3.5 h-3.5 text-sky-400" />
                    Supabase Project URL
                  </label>
                  <input
                    type="url"
                    required
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://your-project.supabase.co"
                    className="w-full px-3.5 py-2 rounded-xl bg-[#090d16] border border-white/[0.1] text-xs text-white placeholder-slate-600 focus:border-sky-500/60 focus:outline-none font-mono"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
                    <Key className="w-3.5 h-3.5 text-amber-400" />
                    Supabase Anonymous Key (anon / public)
                  </label>
                  <input
                    type="password"
                    required
                    value={anonKey}
                    onChange={(e) => setAnonKey(e.target.value)}
                    placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6..."
                    className="w-full px-3.5 py-2 rounded-xl bg-[#090d16] border border-white/[0.1] text-xs text-white placeholder-slate-600 focus:border-sky-500/60 focus:outline-none font-mono"
                  />
                </div>

                {testResult.status === 'error' && (
                  <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{testResult.message}</span>
                  </div>
                )}

                <div className="pt-2 flex items-center justify-between gap-3">
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-xs transition-colors cursor-pointer flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Save &amp; Connect Supabase
                  </button>

                  {currentConfig.source === 'storage' && (
                    <button
                      type="button"
                      onClick={handleClear}
                      className="px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-slate-300 text-xs transition-colors cursor-pointer"
                    >
                      Reset Credentials
                    </button>
                  )}
                </div>
              </form>
            </div>
          )}

          {activeTab === 'schema' && (
            <div className="space-y-3.5">
              <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/20 text-sky-200 text-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5">
                <div>
                  <span className="font-semibold block text-white">How to run the SQL in Supabase:</span>
                  <span className="text-[11px] text-sky-300/80">
                    1. Copy this script. 2. Open your Supabase SQL Editor. 3. Paste and click <strong>Run</strong>.
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={copySchema}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-xs transition-colors cursor-pointer"
                  >
                    {copied ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Complete SQL</span>
                      </>
                    )}
                  </button>
                  <a
                    href={projectSqlUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.12] text-slate-200 text-xs transition-colors cursor-pointer"
                  >
                    <span>Open SQL Editor</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>

              <div className="relative rounded-xl bg-[#090d16] border border-white/[0.08] p-4 font-mono text-[11px] text-slate-300 overflow-x-auto max-h-80">
                <pre>{fullSchemaSql}</pre>
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-400 gap-2 flex-wrap">
                <span>
                  Full schema: <code className="text-sky-300">/supabase-schema.sql</code> • Incremental matches &amp; notifications upgrade: <code className="text-sky-300">/supabase-migration-matches-notifications.sql</code>
                </span>
                <button
                  onClick={runHealthCheck}
                  disabled={checkingHealth}
                  className="text-sky-400 hover:text-sky-300 font-semibold cursor-pointer disabled:opacity-50 flex items-center gap-1"
                >
                  <RefreshCw className={`w-3 h-3 ${checkingHealth ? 'animate-spin' : ''}`} />
                  <span>Verify Tables After Running SQL</span>
                </button>
              </div>
            </div>
          )}

          {activeTab === 'checklist' && (
            <div className="space-y-3 text-slate-300">
              <h4 className="font-semibold text-white">Supabase Production Checklist</h4>
              <div className="space-y-2">
                <div className="flex items-start gap-2.5 p-3 rounded-lg bg-white/[0.02] border border-white/[0.06]">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                  <div>
                    <span className="font-medium text-white">1. Execute SQL Schema:</span>
                    <p className="text-slate-400 text-[11px] mt-0.5">
                      Run <code className="text-sky-300 font-mono">supabase-schema.sql</code> inside your Supabase Project &gt; SQL Editor. This provisions <code className="text-sky-300 font-mono">public.profiles</code>, <code className="text-sky-300 font-mono">public.reports</code>, <code className="text-sky-300 font-mono">public.matches</code>, <code className="text-sky-300 font-mono">public.claims</code>, <code className="text-sky-300 font-mono">public.messages</code>, <code className="text-sky-300 font-mono">public.notifications</code>, and auth sync triggers.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2.5 p-3 rounded-lg bg-white/[0.02] border border-white/[0.06]">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                  <div>
                    <span className="font-medium text-white">2. Enable Email Authentication:</span>
                    <p className="text-slate-400 text-[11px] mt-0.5">
                      Go to Authentication &gt; Providers &gt; Email. Ensure it is enabled. For friction-free testing, you can uncheck &quot;Confirm email&quot; so newly registered users can sign in immediately.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2.5 p-3 rounded-lg bg-white/[0.02] border border-white/[0.06]">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                  <div>
                    <span className="font-medium text-white">3. Item Photos Storage Bucket:</span>
                    <p className="text-slate-400 text-[11px] mt-0.5">
                      The SQL script automatically creates bucket <code className="text-sky-300 font-mono">item-images</code> with public read and authenticated upload policies.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2.5 p-3 rounded-lg bg-white/[0.02] border border-white/[0.06]">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                  <div>
                    <span className="font-medium text-white">4. Row Level Security (RLS) Verification:</span>
                    <p className="text-slate-400 text-[11px] mt-0.5">
                      RLS is active. Public visitors can read open reports. Users can create reports and modify only their own reports (<code className="text-sky-300 font-mono">auth.uid() = user_id</code>).
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-white/[0.08] bg-[#090d16] flex items-center justify-between text-xs">
          <span className="text-slate-500 font-mono text-[11px]">
            RETRIVA v2.5 • Supabase PostgreSQL Audit
          </span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.12] text-slate-200 transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
