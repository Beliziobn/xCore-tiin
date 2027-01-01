-- ============================================================================
-- SIGRE — Comunicados Oficiais & Confirmação Hierárquica por Escola
-- Script 100% idempotente para Supabase (PostgreSQL + Realtime)
-- ============================================================================

-- 1. Registos individuais de confirmação / cumprimento por escola
-- Evita sobrescritas concorrentes quando vários Directores confirmam em simultâneo
CREATE TABLE IF NOT EXISTS public.announcement_receipts (
  id TEXT PRIMARY KEY,
  announcement_id TEXT NOT NULL,
  school_key TEXT NOT NULL,
  school_id TEXT,
  school_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'em_curso' CHECK (status IN ('em_curso', 'concluido')),
  updated_by_email TEXT,
  updated_by_name TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at_ms BIGINT NOT NULL DEFAULT ((EXTRACT(EPOCH FROM NOW()) * 1000)::bigint),
  CONSTRAINT uq_announcement_receipts_school UNIQUE (announcement_id, school_key)
);

CREATE INDEX IF NOT EXISTS idx_announcement_receipts_announcement
  ON public.announcement_receipts (announcement_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_announcement_receipts_school
  ON public.announcement_receipts (school_key, updated_at DESC);

-- 2. RLS compatível com o modelo institucional SIGRE
ALTER TABLE public.announcement_receipts ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'announcement_receipts' AND policyname = 'sigre_announcement_receipts_all'
  ) THEN
    CREATE POLICY sigre_announcement_receipts_all
      ON public.announcement_receipts
      FOR ALL
      TO anon, authenticated
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;

-- 3. Publicação em Realtime
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'announcement_receipts'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.announcement_receipts;
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

-- 4. Garante a existência do canal institucional de Broadcast ("Comunicados Oficiais DME")
DO $$
BEGIN
  IF to_regclass('public.chat_conversations') IS NOT NULL THEN
    INSERT INTO public.chat_conversations (
      id,
      type,
      school_id,
      initiated_by_dme,
      title,
      status,
      created_by,
      last_message_preview,
      last_message_at,
      created_at,
      updated_at
    )
    VALUES (
      'sigre_chat_broadcast_official',
      'broadcast',
      NULL,
      TRUE,
      'Comunicados Oficiais DME',
      'open',
      'dme-quessua',
      'Canal oficial de comunicados e editais da Direcção Municipal da Educação',
      NOW(),
      NOW(),
      NOW()
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;
