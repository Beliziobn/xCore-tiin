-- ============================================================================
-- SIGRE — Bate-Papo Institucional Completo (Realtime + Mídia + Notas 24h)
-- Script SQL 100% Idempotente para Supabase (PostgreSQL + Realtime + Storage)
-- ============================================================================

-- 1. TABELAS PRINCIPAIS
CREATE TABLE IF NOT EXISTS public.chat_conversations (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  type TEXT NOT NULL DEFAULT 'direct' CHECK (type IN ('direct', 'support', 'broadcast')),
  school_id TEXT,
  initiated_by_dme BOOLEAN NOT NULL DEFAULT FALSE,
  title TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'archived')),
  created_by TEXT,
  last_message_preview TEXT,
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.chat_participants (
  conversation_id TEXT NOT NULL REFERENCES public.chat_conversations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  role_snapshot TEXT NOT NULL DEFAULT 'professor',
  display_name TEXT,
  school_id TEXT,
  school_name TEXT,
  avatar_url TEXT,
  unread_count INTEGER NOT NULL DEFAULT 0 CHECK (unread_count >= 0),
  muted BOOLEAN NOT NULL DEFAULT FALSE,
  last_read_at TIMESTAMPTZ,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.chat_messages (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  conversation_id TEXT NOT NULL REFERENCES public.chat_conversations(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL,
  sender_name TEXT,
  sender_role TEXT,
  reply_to_id TEXT REFERENCES public.chat_messages(id) ON DELETE SET NULL,
  content_type TEXT NOT NULL DEFAULT 'text' CHECK (content_type IN ('text', 'audio', 'image', 'document', 'call_log')),
  body TEXT NOT NULL DEFAULT '',
  media_url TEXT,
  media_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  reactions JSONB NOT NULL DEFAULT '{}'::jsonb,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.chat_notes (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id TEXT NOT NULL,
  school_id TEXT,
  author_name TEXT,
  author_role TEXT,
  avatar_url TEXT,
  text TEXT NOT NULL CHECK (char_length(btrim(text)) >= 1 AND char_length(text) <= 60),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. ÍNDICES DE PERFORMANCE (LEITURAS INSTANTÂNEAS E INCREMENTAIS)
CREATE INDEX IF NOT EXISTS idx_chat_conversations_last_msg
  ON public.chat_conversations (last_message_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_conversations_type_school
  ON public.chat_conversations (type, school_id, last_message_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_participants_user
  ON public.chat_participants (user_id, conversation_id);

CREATE INDEX IF NOT EXISTS idx_chat_participants_unread
  ON public.chat_participants (user_id, unread_count)
  WHERE unread_count > 0;

CREATE INDEX IF NOT EXISTS idx_chat_messages_conv_created
  ON public.chat_messages (conversation_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_chat_messages_updated
  ON public.chat_messages (conversation_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_notes_active
  ON public.chat_notes (expires_at DESC, user_id);

-- 3. TRIGGER DE ATUALIZAÇÃO DE TIMESTAMPS E LAST_MESSAGE_AT
CREATE OR REPLACE FUNCTION public.sigre_chat_touch_conversation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_preview TEXT;
BEGIN
  v_preview := CASE NEW.content_type
    WHEN 'audio' THEN 'Mensagem de voz'
    WHEN 'image' THEN 'Fotografia'
    WHEN 'document' THEN COALESCE(NULLIF(NEW.media_meta->>'fileName', ''), 'Documento')
    WHEN 'call_log' THEN COALESCE(NULLIF(NEW.body, ''), 'Chamada institucional')
    ELSE LEFT(COALESCE(NEW.body, ''), 140)
  END;

  UPDATE public.chat_conversations
  SET
    last_message_at = GREATEST(COALESCE(last_message_at, NEW.created_at), NEW.created_at),
    last_message_preview = v_preview,
    updated_at = NOW()
  WHERE id = NEW.conversation_id;

  UPDATE public.chat_participants
  SET unread_count = unread_count + 1
  WHERE conversation_id = NEW.conversation_id
    AND user_id <> NEW.sender_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sigre_chat_touch_conversation ON public.chat_messages;
CREATE TRIGGER trg_sigre_chat_touch_conversation
  AFTER INSERT ON public.chat_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.sigre_chat_touch_conversation();

-- 4. MOTOR DE HIERARQUIA INSTITUCIONAL NO POSTGRES (ESPELHO DE chatHierarchy.ts)
CREATE OR REPLACE FUNCTION public.sigre_chat_actor_tier(p_role_snapshot TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_norm TEXT := lower(trim(coalesce(p_role_snapshot, '')));
BEGIN
  IF v_norm IN (
    'admin',
    'dme',
    'dme_staff',
    'diretor_municipal',
    'admin_sistema',
    'chefe_reparticao',
    'inspetor_escolar',
    'tecnico_estatistica',
    'tecnico_recursos_humanos'
  ) THEN
    RETURN 'dme';
  END IF;

  IF v_norm IN (
    'diretor',
    'diretor_geral',
    'subdiretor_pedagogico',
    'subdiretor_administrativo'
  ) THEN
    RETURN 'school_leadership';
  END IF;

  IF v_norm IN (
    'professor',
    'secretario_escolar',
    'coordenador_pedagogico',
    'school_staff'
  ) THEN
    RETURN 'school_staff';
  END IF;

  IF v_norm IN ('aluno', 'estudante', 'student') THEN
    RETURN 'student';
  END IF;

  RETURN 'school_staff';
END;
$$;

CREATE OR REPLACE FUNCTION public.sigre_chat_resolve_user_tier(p_user_id TEXT)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
  v_school_role TEXT;
  v_admin_role TEXT;
  v_email TEXT;
BEGIN
  IF p_user_id IS NULL OR btrim(p_user_id) = '' THEN
    RETURN 'student';
  END IF;

  IF to_regclass('public.users') IS NOT NULL THEN
    SELECT
      lower(coalesce(u.data->>'role', '')),
      lower(coalesce(u.data->>'schoolRole', '')),
      lower(coalesce(u.data->>'adminRole', u.data->>'adminStaffRole', '')),
      lower(coalesce(u.data->>'email', ''))
    INTO v_role, v_school_role, v_admin_role, v_email
    FROM public.users u
    WHERE u.id = p_user_id
       OR lower(coalesce(u.data->>'email', '')) = lower(p_user_id)
    LIMIT 1;

    IF v_email = 'dmedoquessua@gmail.com' OR v_role = 'admin' OR v_admin_role <> '' THEN
      RETURN 'dme';
    END IF;
    IF v_school_role <> '' THEN
      RETURN public.sigre_chat_actor_tier(v_school_role);
    END IF;
    IF v_role <> '' THEN
      RETURN public.sigre_chat_actor_tier(v_role);
    END IF;
  END IF;

  -- Fallback para snapshot em chat_participants caso o utilizador ainda não esteja espelhado em public.users
  SELECT public.sigre_chat_actor_tier(cp.role_snapshot)
  INTO v_role
  FROM public.chat_participants cp
  WHERE cp.user_id = p_user_id
  ORDER BY cp.joined_at DESC
  LIMIT 1;

  RETURN coalesce(v_role, 'school_staff');
END;
$$;

CREATE OR REPLACE FUNCTION public.sigre_chat_resolve_user_school(p_user_id TEXT)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_school TEXT;
BEGIN
  IF to_regclass('public.users') IS NOT NULL THEN
    SELECT nullif(trim(coalesce(u.data->>'schoolId', u.data->>'schoolName', '')), '')
    INTO v_school
    FROM public.users u
    WHERE u.id = p_user_id
       OR lower(coalesce(u.data->>'email', '')) = lower(p_user_id)
    LIMIT 1;
    IF v_school IS NOT NULL THEN
      RETURN v_school;
    END IF;
  END IF;

  SELECT nullif(trim(coalesce(cp.school_id, cp.school_name, '')), '')
  INTO v_school
  FROM public.chat_participants cp
  WHERE cp.user_id = p_user_id
  ORDER BY cp.joined_at DESC
  LIMIT 1;

  RETURN v_school;
END;
$$;

CREATE OR REPLACE FUNCTION public.sigre_chat_can_send_message(
  p_conversation_id TEXT,
  p_sender_id TEXT,
  p_sender_role TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_conv public.chat_conversations%ROWTYPE;
  v_sender_tier TEXT;
  v_sender_school TEXT;
  v_other_tier TEXT;
  v_other_school TEXT;
BEGIN
  SELECT * INTO v_conv
  FROM public.chat_conversations
  WHERE id = p_conversation_id;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  v_sender_tier := CASE
    WHEN p_sender_role IS NOT NULL AND btrim(p_sender_role) <> ''
      THEN public.sigre_chat_actor_tier(p_sender_role)
    ELSE public.sigre_chat_resolve_user_tier(p_sender_id)
  END;

  -- Regra 1: Canal Oficial "Suporte Técnico SIGRE" aberto a 100% dos utilizadores
  IF v_conv.type = 'support' THEN
    RETURN TRUE;
  END IF;

  -- Comunicados oficiais: apenas Admin/DME envia
  IF v_conv.type = 'broadcast' THEN
    RETURN v_sender_tier = 'dme';
  END IF;

  -- Regra 2: Conversa iniciada pela DME (Admin ou Pessoal DME)
  -- Blindagem: Apenas a própria DME ou Directores/Subdirectores podem responder!
  IF v_conv.initiated_by_dme THEN
    RETURN v_sender_tier IN ('dme', 'school_leadership');
  END IF;

  -- Conversas directas fora da DME: verificar se remetente é participante ou DME
  IF v_sender_tier = 'dme' THEN
    RETURN TRUE;
  END IF;

  SELECT
    public.sigre_chat_actor_tier(cp.role_snapshot),
    nullif(trim(coalesce(cp.school_id, cp.school_name, '')), '')
  INTO v_other_tier, v_other_school
  FROM public.chat_participants cp
  WHERE cp.conversation_id = p_conversation_id
    AND cp.user_id <> p_sender_id
  LIMIT 1;

  IF v_other_tier IS NULL THEN
    RETURN TRUE;
  END IF;

  -- Proibição estrita: externos nunca iniciam ou respondem a DME se não tiver sido iniciada pela DME
  IF v_other_tier = 'dme' THEN
    RETURN FALSE;
  END IF;

  v_sender_school := coalesce(
    (SELECT nullif(trim(coalesce(cp.school_id, cp.school_name, '')), '')
     FROM public.chat_participants cp
     WHERE cp.conversation_id = p_conversation_id AND cp.user_id = p_sender_id
     LIMIT 1),
    public.sigre_chat_resolve_user_school(p_sender_id)
  );

  -- Regra 3: Directores/Subdirectores podem falar com outros Directores/Subdirectores da rede ou com a própria escola
  IF v_sender_tier = 'school_leadership' THEN
    IF v_other_tier = 'school_leadership' THEN
      RETURN TRUE;
    END IF;
    RETURN v_sender_school IS NOT NULL AND v_other_school IS NOT NULL AND lower(v_sender_school) = lower(v_other_school);
  END IF;

  -- Regra 4: Professores e restante equipa escolar
  -- Podem falar com professores iguais entre si ou com todos os integrantes da mesma escola.
  -- Proibição: nunca com Directores de outras escolas.
  IF v_sender_tier = 'school_staff' THEN
    IF v_other_tier = 'school_staff' THEN
      RETURN TRUE;
    END IF;
    IF v_other_tier = 'school_leadership' THEN
      RETURN v_sender_school IS NOT NULL AND v_other_school IS NOT NULL AND lower(v_sender_school) = lower(v_other_school);
    END IF;
    RETURN FALSE;
  END IF;

  RETURN FALSE;
END;
$$;

-- 5. RPCs ATÓMICAS DE CONVENIÊNCIA (MARCAR LIDA E REACÇÕES)
CREATE OR REPLACE FUNCTION public.sigre_chat_mark_conversation_read(
  p_conversation_id TEXT,
  p_user_id TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.chat_participants
  SET unread_count = 0, last_read_at = NOW()
  WHERE conversation_id = p_conversation_id
    AND user_id = p_user_id;

  UPDATE public.chat_messages
  SET read_at = COALESCE(read_at, NOW()), updated_at = NOW()
  WHERE conversation_id = p_conversation_id
    AND sender_id <> p_user_id
    AND read_at IS NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.sigre_chat_toggle_reaction(
  p_message_id TEXT,
  p_user_id TEXT,
  p_emoji TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reactions JSONB;
  v_current TEXT;
BEGIN
  SELECT COALESCE(reactions, '{}'::jsonb)
  INTO v_reactions
  FROM public.chat_messages
  WHERE id = p_message_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN '{}'::jsonb;
  END IF;

  v_current := v_reactions->>p_user_id;
  IF v_current = p_emoji THEN
    v_reactions := v_reactions - p_user_id;
  ELSE
    v_reactions := jsonb_set(v_reactions, ARRAY[p_user_id], to_jsonb(p_emoji), TRUE);
  END IF;

  UPDATE public.chat_messages
  SET reactions = v_reactions, updated_at = NOW()
  WHERE id = p_message_id;

  RETURN v_reactions;
END;
$$;

-- 6. ROW LEVEL SECURITY (RLS) COM HIERARQUIA INSTITUCIONAL
ALTER TABLE public.chat_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_notes ENABLE ROW LEVEL SECURITY;

-- Helper para verificar identidade JWT quando disponível (compatível com Firebase JWT / Supabase Auth)
CREATE OR REPLACE FUNCTION public.sigre_chat_jwt_uid()
RETURNS TEXT
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    NULLIF(auth.uid()::text, ''),
    NULLIF(current_setting('request.jwt.claims', true)::jsonb->>'sub', ''),
    NULLIF(current_setting('request.jwt.claims', true)::jsonb->>'email', '')
  );
$$;

-- Limpeza idempotente de políticas anteriores
DO $$
BEGIN
  DROP POLICY IF EXISTS "sigre_chat_conversations_select" ON public.chat_conversations;
  DROP POLICY IF EXISTS "sigre_chat_conversations_insert" ON public.chat_conversations;
  DROP POLICY IF EXISTS "sigre_chat_conversations_update" ON public.chat_conversations;

  DROP POLICY IF EXISTS "sigre_chat_participants_select" ON public.chat_participants;
  DROP POLICY IF EXISTS "sigre_chat_participants_insert" ON public.chat_participants;
  DROP POLICY IF EXISTS "sigre_chat_participants_update" ON public.chat_participants;

  DROP POLICY IF EXISTS "sigre_chat_messages_select" ON public.chat_messages;
  DROP POLICY IF EXISTS "sigre_chat_messages_insert" ON public.chat_messages;
  DROP POLICY IF EXISTS "sigre_chat_messages_update" ON public.chat_messages;

  DROP POLICY IF EXISTS "sigre_chat_notes_select" ON public.chat_notes;
  DROP POLICY IF EXISTS "sigre_chat_notes_insert" ON public.chat_notes;
  DROP POLICY IF EXISTS "sigre_chat_notes_update" ON public.chat_notes;
  DROP POLICY IF EXISTS "sigre_chat_notes_delete" ON public.chat_notes;
END $$;

-- Helper SECURITY DEFINER para verificar participação sem recursão RLS (evita erro 42P17)
CREATE OR REPLACE FUNCTION public.sigre_chat_is_participant(
  p_conversation_id TEXT,
  p_user_id TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.chat_participants cp
    WHERE cp.conversation_id = p_conversation_id
      AND cp.user_id = p_user_id
  );
$$;

-- Políticas chat_conversations
CREATE POLICY "sigre_chat_conversations_select"
  ON public.chat_conversations FOR SELECT
  USING (
    public.sigre_chat_jwt_uid() IS NULL
    OR type = 'support'
    OR created_by = public.sigre_chat_jwt_uid()
    OR public.sigre_chat_resolve_user_tier(public.sigre_chat_jwt_uid()) = 'dme'
    OR public.sigre_chat_is_participant(chat_conversations.id, public.sigre_chat_jwt_uid())
  );

CREATE POLICY "sigre_chat_conversations_insert"
  ON public.chat_conversations FOR INSERT
  WITH CHECK (
    (type <> 'broadcast' OR public.sigre_chat_jwt_uid() IS NULL OR public.sigre_chat_resolve_user_tier(public.sigre_chat_jwt_uid()) = 'dme')
    AND (NOT initiated_by_dme OR public.sigre_chat_jwt_uid() IS NULL OR public.sigre_chat_resolve_user_tier(public.sigre_chat_jwt_uid()) = 'dme')
  );

CREATE POLICY "sigre_chat_conversations_update"
  ON public.chat_conversations FOR UPDATE
  USING (
    public.sigre_chat_jwt_uid() IS NULL
    OR public.sigre_chat_resolve_user_tier(public.sigre_chat_jwt_uid()) = 'dme'
    OR public.sigre_chat_is_participant(chat_conversations.id, public.sigre_chat_jwt_uid())
  );

-- Políticas chat_participants (sem auto-referência recursiva — evita erro 42P17)
CREATE POLICY "sigre_chat_participants_select"
  ON public.chat_participants FOR SELECT
  USING (
    public.sigre_chat_jwt_uid() IS NULL
    OR user_id = public.sigre_chat_jwt_uid()
    OR public.sigre_chat_resolve_user_tier(public.sigre_chat_jwt_uid()) = 'dme'
    OR public.sigre_chat_is_participant(chat_participants.conversation_id, public.sigre_chat_jwt_uid())
  );

CREATE POLICY "sigre_chat_participants_insert"
  ON public.chat_participants FOR INSERT
  WITH CHECK (TRUE);

CREATE POLICY "sigre_chat_participants_update"
  ON public.chat_participants FOR UPDATE
  USING (
    public.sigre_chat_jwt_uid() IS NULL
    OR user_id = public.sigre_chat_jwt_uid()
    OR public.sigre_chat_resolve_user_tier(public.sigre_chat_jwt_uid()) = 'dme'
  );

-- Políticas chat_messages (com validação estrita da hierarquia em INSERT)
CREATE POLICY "sigre_chat_messages_select"
  ON public.chat_messages FOR SELECT
  USING (
    public.sigre_chat_jwt_uid() IS NULL
    OR sender_id = public.sigre_chat_jwt_uid()
    OR public.sigre_chat_resolve_user_tier(public.sigre_chat_jwt_uid()) = 'dme'
    OR public.sigre_chat_is_participant(chat_messages.conversation_id, public.sigre_chat_jwt_uid())
  );

CREATE POLICY "sigre_chat_messages_insert"
  ON public.chat_messages FOR INSERT
  WITH CHECK (
    public.sigre_chat_can_send_message(conversation_id, sender_id, sender_role)
  );

CREATE POLICY "sigre_chat_messages_update"
  ON public.chat_messages FOR UPDATE
  USING (
    public.sigre_chat_jwt_uid() IS NULL
    OR sender_id = public.sigre_chat_jwt_uid()
    OR public.sigre_chat_resolve_user_tier(public.sigre_chat_jwt_uid()) = 'dme'
    OR public.sigre_chat_is_participant(chat_messages.conversation_id, public.sigre_chat_jwt_uid())
  );

-- Políticas chat_notes (Notas 24h)
CREATE POLICY "sigre_chat_notes_select"
  ON public.chat_notes FOR SELECT
  USING (expires_at > NOW());

CREATE POLICY "sigre_chat_notes_insert"
  ON public.chat_notes FOR INSERT
  WITH CHECK (char_length(btrim(text)) BETWEEN 1 AND 60);

CREATE POLICY "sigre_chat_notes_update"
  ON public.chat_notes FOR UPDATE
  USING (
    public.sigre_chat_jwt_uid() IS NULL
    OR user_id = public.sigre_chat_jwt_uid()
    OR public.sigre_chat_resolve_user_tier(public.sigre_chat_jwt_uid()) = 'dme'
  );

CREATE POLICY "sigre_chat_notes_delete"
  ON public.chat_notes FOR DELETE
  USING (
    public.sigre_chat_jwt_uid() IS NULL
    OR user_id = public.sigre_chat_jwt_uid()
    OR public.sigre_chat_resolve_user_tier(public.sigre_chat_jwt_uid()) = 'dme'
  );

-- 7. BUCKET STORAGE `chat-media` (ÁUDIOS, IMAGENS COMPRIMIDAS E DOCUMENTOS LEVES ATÉ 10 MB)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'chat-media',
  'chat-media',
  TRUE,
  10485760,
  ARRAY[
    'audio/webm',
    'audio/ogg',
    'audio/mp4',
    'audio/mpeg',
    'audio/wav',
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/msword',
    'application/vnd.ms-excel'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DO $$
BEGIN
  DROP POLICY IF EXISTS "sigre_chat_media_read" ON storage.objects;
  DROP POLICY IF EXISTS "sigre_chat_media_upload" ON storage.objects;
  DROP POLICY IF EXISTS "sigre_chat_media_delete" ON storage.objects;
END $$;

CREATE POLICY "sigre_chat_media_read"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'chat-media');

CREATE POLICY "sigre_chat_media_upload"
  ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'chat-media');

CREATE POLICY "sigre_chat_media_delete"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'chat-media'
    AND (
      public.sigre_chat_jwt_uid() IS NULL
      OR owner::text = public.sigre_chat_jwt_uid()
      OR public.sigre_chat_resolve_user_tier(public.sigre_chat_jwt_uid()) = 'dme'
    )
  );

-- 8. ACTIVAR SUPABASE REALTIME NAS 4 TABELAS DO CHAT
DO $$
DECLARE
  v_tbl TEXT;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY['chat_conversations', 'chat_participants', 'chat_messages', 'chat_notes']
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = v_tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tbl);
    END IF;
  END LOOP;
END $$;
