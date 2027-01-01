-- ============================================================================
-- SIGRE Angola (Município de Quêssua) — Blindagem Multi-Escola de Reuniões
-- Ficheiro: supabase/migrations/20270102_meetings_security_lockdown.sql
-- Versão: 1.0 (aditiva e 100% idempotente — seguro para reexecução)
--
-- OBJECTIVOS:
--   [1] Adicionar school_id em meetings (com índice + backfill) e
--       school_id / sender_id em meeting_participants, meeting_signals,
--       meeting_chat e chat_channels (garantindo to_peer_id em meeting_signals).
--   [2] Criar helpers SECURITY DEFINER para acesso escopado por escola/sala:
--       sigre_can_access_meeting, sigre_is_meeting_host, sigre_is_peer_owner.
--   [3] Endurecer RLS de meetings, meeting_participants, meeting_signals,
--       meeting_chat e chat_channels (revoga anon; isola por escola/sala).
--   [4] Permitir ao remetente (sender_id) ou destinatário (to_peer_id)
--       consumir/apagar sinais em meeting_signals.
--   [5] Mover actualização de participant_count para trigger automática e
--       RPC segura sigre_refresh_meeting_participant_count.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. SCHEMA ADITIVO & BACKFILL (IDEMPOTENTE)
-- ----------------------------------------------------------------------------

DO $$
BEGIN
  -- 1.1 public.meetings: school_id + índice + backfill
  IF to_regclass('public.meetings') IS NOT NULL THEN
    ALTER TABLE public.meetings ADD COLUMN IF NOT EXISTS school_id text;
    CREATE INDEX IF NOT EXISTS idx_meetings_school_id ON public.meetings (school_id);
    CREATE INDEX IF NOT EXISTS idx_meetings_host_id ON public.meetings (host_id);

    -- Backfill 1: JSONB data.schoolId / data.school_id
    UPDATE public.meetings
    SET school_id = nullif(trim(coalesce(data ->> 'schoolId', data ->> 'school_id', '')), '')
    WHERE school_id IS NULL
      AND nullif(trim(coalesce(data ->> 'schoolId', data ->> 'school_id', '')), '') IS NOT NULL;

    -- Backfill 2: via host_id em public.users
    IF to_regclass('public.users') IS NOT NULL THEN
      UPDATE public.meetings m
      SET school_id = nullif(trim(coalesce(u.school_id, u.data ->> 'schoolId', u.data ->> 'school_id', '')), '')
      FROM public.users u
      WHERE m.school_id IS NULL
        AND nullif(trim(coalesce(m.host_id, m.data ->> 'hostId', '')), '') IS NOT NULL
        AND (
          u.id = coalesce(m.host_id, m.data ->> 'hostId')
          OR u.user_id = coalesce(m.host_id, m.data ->> 'hostId')
          OR u.auth_uid::text = coalesce(m.host_id, m.data ->> 'hostId')
        )
        AND nullif(trim(coalesce(u.school_id, u.data ->> 'schoolId', u.data ->> 'school_id', '')), '') IS NOT NULL;
    END IF;

    -- Backfill 3: via school_name em public.schools
    IF to_regclass('public.schools') IS NOT NULL THEN
      UPDATE public.meetings m
      SET school_id = s.id
      FROM public.schools s
      WHERE m.school_id IS NULL
        AND nullif(trim(coalesce(m.school_name, m.data ->> 'schoolName', '')), '') IS NOT NULL
        AND lower(trim(coalesce(s.name, s.data ->> 'name', ''))) = lower(trim(coalesce(m.school_name, m.data ->> 'schoolName', '')));
    END IF;

    -- Backfill host_id a partir de data.hostId caso a coluna esteja vazia
    UPDATE public.meetings
    SET host_id = nullif(trim(coalesce(data ->> 'hostId', '')), '')
    WHERE host_id IS NULL
      AND nullif(trim(coalesce(data ->> 'hostId', '')), '') IS NOT NULL;
  END IF;

  -- 1.2 public.meeting_participants: school_id + sender_id + índices + backfill
  IF to_regclass('public.meeting_participants') IS NOT NULL THEN
    ALTER TABLE public.meeting_participants ADD COLUMN IF NOT EXISTS school_id text;
    ALTER TABLE public.meeting_participants ADD COLUMN IF NOT EXISTS sender_id text;
    CREATE INDEX IF NOT EXISTS idx_meeting_participants_school_id ON public.meeting_participants (school_id);
    CREATE INDEX IF NOT EXISTS idx_meeting_participants_sender_id ON public.meeting_participants (sender_id);
    CREATE INDEX IF NOT EXISTS idx_meeting_participants_room_socket ON public.meeting_participants (room_id, socket_id);

    UPDATE public.meeting_participants
    SET sender_id = nullif(trim(coalesce(data ->> 'senderId', data ->> 'id', '')), '')
    WHERE sender_id IS NULL
      AND nullif(trim(coalesce(data ->> 'senderId', data ->> 'id', '')), '') IS NOT NULL;

    IF to_regclass('public.meetings') IS NOT NULL THEN
      UPDATE public.meeting_participants mp
      SET school_id = coalesce(
        nullif(trim(coalesce(mp.data ->> 'schoolId', mp.data ->> 'school_id', '')), ''),
        m.school_id
      )
      FROM public.meetings m
      WHERE mp.school_id IS NULL
        AND mp.room_id = m.id
        AND (m.school_id IS NOT NULL OR nullif(trim(coalesce(mp.data ->> 'schoolId', mp.data ->> 'school_id', '')), '') IS NOT NULL);
    END IF;
  END IF;

  -- 1.3 public.meeting_signals: school_id + sender_id + to_peer_id + índices + backfill
  IF to_regclass('public.meeting_signals') IS NOT NULL THEN
    ALTER TABLE public.meeting_signals ADD COLUMN IF NOT EXISTS school_id text;
    ALTER TABLE public.meeting_signals ADD COLUMN IF NOT EXISTS sender_id text;
    ALTER TABLE public.meeting_signals ADD COLUMN IF NOT EXISTS to_peer_id text;
    CREATE INDEX IF NOT EXISTS idx_meeting_signals_school_id ON public.meeting_signals (school_id);
    CREATE INDEX IF NOT EXISTS idx_meeting_signals_sender_id ON public.meeting_signals (sender_id);

    UPDATE public.meeting_signals
    SET sender_id = nullif(trim(coalesce(data ->> 'senderId', '')), '')
    WHERE sender_id IS NULL
      AND nullif(trim(coalesce(data ->> 'senderId', '')), '') IS NOT NULL;

    UPDATE public.meeting_signals
    SET to_peer_id = nullif(trim(coalesce(data ->> 'toPeerId', '')), '')
    WHERE to_peer_id IS NULL
      AND nullif(trim(coalesce(data ->> 'toPeerId', '')), '') IS NOT NULL;

    IF to_regclass('public.meetings') IS NOT NULL THEN
      UPDATE public.meeting_signals ms
      SET school_id = m.school_id
      FROM public.meetings m
      WHERE ms.school_id IS NULL
        AND ms.room_id = m.id
        AND m.school_id IS NOT NULL;
    END IF;
  END IF;

  -- 1.4 public.meeting_chat: school_id + sender_id + to_peer_id + índices + backfill
  IF to_regclass('public.meeting_chat') IS NOT NULL THEN
    ALTER TABLE public.meeting_chat ADD COLUMN IF NOT EXISTS school_id text;
    ALTER TABLE public.meeting_chat ADD COLUMN IF NOT EXISTS sender_id text;
    ALTER TABLE public.meeting_chat ADD COLUMN IF NOT EXISTS to_peer_id text;
    CREATE INDEX IF NOT EXISTS idx_meeting_chat_school_id ON public.meeting_chat (school_id);
    CREATE INDEX IF NOT EXISTS idx_meeting_chat_sender_id ON public.meeting_chat (sender_id);

    UPDATE public.meeting_chat
    SET sender_id = nullif(trim(coalesce(data ->> 'senderId', '')), '')
    WHERE sender_id IS NULL
      AND nullif(trim(coalesce(data ->> 'senderId', '')), '') IS NOT NULL;

    IF to_regclass('public.meetings') IS NOT NULL THEN
      UPDATE public.meeting_chat mc
      SET school_id = m.school_id
      FROM public.meetings m
      WHERE mc.school_id IS NULL
        AND mc.room_id = m.id
        AND m.school_id IS NOT NULL;
    END IF;
  END IF;

  -- 1.5 public.chat_channels (legado): school_id + sender_id + índice + backfill
  IF to_regclass('public.chat_channels') IS NOT NULL THEN
    ALTER TABLE public.chat_channels ADD COLUMN IF NOT EXISTS school_id text;
    ALTER TABLE public.chat_channels ADD COLUMN IF NOT EXISTS sender_id text;
    CREATE INDEX IF NOT EXISTS idx_chat_channels_school_id ON public.chat_channels (school_id);

    UPDATE public.chat_channels
    SET school_id = nullif(trim(coalesce(data ->> 'schoolId', data ->> 'school_id', '')), '')
    WHERE school_id IS NULL
      AND nullif(trim(coalesce(data ->> 'schoolId', data ->> 'school_id', '')), '') IS NOT NULL;

    UPDATE public.chat_channels
    SET sender_id = nullif(trim(coalesce(data ->> 'senderId', data ->> 'hostId', data ->> 'createdBy', '')), '')
    WHERE sender_id IS NULL
      AND nullif(trim(coalesce(data ->> 'senderId', data ->> 'hostId', data ->> 'createdBy', '')), '') IS NOT NULL;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. FUNÇÕES HELPER SECURITY DEFINER (ESCOPO MULTI-ESCOLA & SALA)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.sigre_is_meeting_host(p_room_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.sigre_is_dme()
    OR (
      public.sigre_verified_uid() IS NOT NULL
      AND p_room_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM public.meetings m
        WHERE m.id = p_room_id
          AND coalesce(m.host_id, m.data ->> 'hostId', '') = public.sigre_verified_uid()
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.sigre_can_access_meeting(p_room_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.sigre_is_dme()
    OR (
      public.sigre_verified_uid() IS NOT NULL
      AND p_room_id IS NOT NULL
      AND (
        EXISTS (
          SELECT 1
          FROM public.meetings m
          WHERE m.id = p_room_id
            AND (
              (
                m.school_id IS NOT NULL
                AND m.school_id = public.sigre_current_school_id()
              )
              OR coalesce(m.host_id, m.data ->> 'hostId', '') = public.sigre_verified_uid()
            )
        )
        OR EXISTS (
          SELECT 1
          FROM public.meeting_participants mp
          WHERE mp.room_id = p_room_id
            AND (
              mp.sender_id = public.sigre_verified_uid()
              OR coalesce(mp.data ->> 'id', '') = public.sigre_verified_uid()
            )
        )
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.sigre_is_peer_owner(p_room_id text, p_peer_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.sigre_is_dme()
    OR (
      public.sigre_verified_uid() IS NOT NULL
      AND p_room_id IS NOT NULL
      AND nullif(trim(coalesce(p_peer_id, '')), '') IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM public.meeting_participants mp
        WHERE mp.room_id = p_room_id
          AND (mp.socket_id = p_peer_id OR mp.data ->> 'socketId' = p_peer_id)
          AND (
            mp.sender_id = public.sigre_verified_uid()
            OR coalesce(mp.data ->> 'id', '') = public.sigre_verified_uid()
          )
      )
    );
$$;

REVOKE ALL ON FUNCTION public.sigre_is_meeting_host(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sigre_can_access_meeting(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sigre_is_peer_owner(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sigre_is_meeting_host(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sigre_can_access_meeting(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sigre_is_peer_owner(text, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. TRIGGER DE CARIMBO DE IDENTIDADE & CONTAGEM SEGURA DE PARTICIPANTES
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.sigre_stamp_meeting_identity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := public.sigre_verified_uid();
  v_school text := public.sigre_current_school_id();
  v_is_dme boolean := public.sigre_is_dme();
BEGIN
  IF TG_TABLE_NAME = 'meetings' THEN
    IF TG_OP = 'INSERT' THEN
      IF NOT v_is_dme AND v_uid IS NOT NULL THEN
        NEW.host_id := coalesce(nullif(trim(NEW.host_id), ''), v_uid);
        NEW.school_id := coalesce(nullif(trim(NEW.school_id), ''), v_school);
      END IF;
    ELSIF TG_OP = 'UPDATE' AND NOT v_is_dme THEN
      -- Impede alteração maliciosa de host_id ou school_id por não-DME
      NEW.host_id := OLD.host_id;
      NEW.school_id := OLD.school_id;
    END IF;
  ELSE
    IF TG_OP = 'INSERT' THEN
      IF NOT v_is_dme AND v_uid IS NOT NULL THEN
        NEW.sender_id := coalesce(nullif(trim(NEW.sender_id), ''), v_uid);
      END IF;
      IF nullif(trim(NEW.school_id), '') IS NULL AND TG_TABLE_NAME IN ('meeting_participants', 'meeting_signals', 'meeting_chat') THEN
        SELECT m.school_id INTO NEW.school_id
        FROM public.meetings m
        WHERE m.id = NEW.room_id
        LIMIT 1;
      END IF;
      IF nullif(trim(NEW.school_id), '') IS NULL AND v_school IS NOT NULL THEN
        NEW.school_id := v_school;
      END IF;
    ELSIF TG_OP = 'UPDATE' AND NOT v_is_dme THEN
      NEW.sender_id := OLD.sender_id;
      NEW.school_id := OLD.school_id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['meetings', 'meeting_participants', 'meeting_signals', 'meeting_chat', 'chat_channels']
  LOOP
    IF to_regclass('public.' || tbl) IS NULL THEN
      CONTINUE;
    END IF;
    EXECUTE format('DROP TRIGGER IF EXISTS trg_sigre_stamp_identity ON public.%I;', tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_sigre_stamp_identity BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.sigre_stamp_meeting_identity();',
      tbl
    );
  END LOOP;
END $$;

-- Recalcular contagem de participantes exclusivamente via trigger/RPC SECURITY DEFINER
CREATE OR REPLACE FUNCTION public._sigre_recalc_meeting_participant_count(p_room_id text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  v_stale_ms bigint := 95000;
  v_count integer := 0;
BEGIN
  IF p_room_id IS NULL OR to_regclass('public.meetings') IS NULL OR to_regclass('public.meeting_participants') IS NULL THEN
    RETURN 0;
  END IF;

  SELECT count(*)::integer INTO v_count
  FROM public.meeting_participants mp
  WHERE mp.room_id = p_room_id
    AND (
      mp.last_seen IS NULL
      OR mp.last_seen <= 0
      OR (v_now_ms - mp.last_seen) <= v_stale_ms
    );

  UPDATE public.meetings
  SET participant_count = greatest(0, v_count),
      updated_at = now(),
      updated_at_ms = v_now_ms,
      data = coalesce(data, '{}'::jsonb) || jsonb_build_object(
        'participantCount', greatest(0, v_count),
        'updatedAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      )
  WHERE id = p_room_id;

  RETURN greatest(0, v_count);
END;
$$;

REVOKE ALL ON FUNCTION public._sigre_recalc_meeting_participant_count(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.sigre_trg_sync_meeting_participant_count()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public._sigre_recalc_meeting_participant_count(OLD.room_id);
    RETURN OLD;
  END IF;

  PERFORM public._sigre_recalc_meeting_participant_count(NEW.room_id);
  IF TG_OP = 'UPDATE' AND OLD.room_id IS DISTINCT FROM NEW.room_id THEN
    PERFORM public._sigre_recalc_meeting_participant_count(OLD.room_id);
  END IF;
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.meeting_participants') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_sigre_sync_meeting_count ON public.meeting_participants;
    CREATE TRIGGER trg_sigre_sync_meeting_count
      AFTER INSERT OR UPDATE OR DELETE ON public.meeting_participants
      FOR EACH ROW EXECUTE FUNCTION public.sigre_trg_sync_meeting_participant_count();
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.sigre_refresh_meeting_participant_count(p_room_id text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.sigre_verified_uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.sigre_valid_id(p_room_id) OR NOT public.sigre_can_access_meeting(p_room_id) THEN
    RAISE EXCEPTION 'Sem permissão para esta sala.' USING ERRCODE = '42501';
  END IF;
  RETURN public._sigre_recalc_meeting_participant_count(p_room_id);
END;
$$;

REVOKE ALL ON FUNCTION public.sigre_refresh_meeting_participant_count(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sigre_refresh_meeting_participant_count(text) TO authenticated;

-- RPC segura para entrar numa sala existente (incluindo convites inter-escolas)
-- Resolve o impasse de RLS ("ovo e galinha") sem abrir INSERT livre em meeting_participants.
CREATE OR REPLACE FUNCTION public.sigre_join_meeting_by_code(
  p_room_id text,
  p_peer_id text,
  p_participant jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := public.sigre_verified_uid();
  v_room public.meetings%ROWTYPE;
  v_school_id text;
  v_row_id text;
  v_now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  v_payload jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.sigre_valid_id(p_room_id) OR NOT public.sigre_valid_id(p_peer_id) THEN
    RAISE EXCEPTION 'Identificador de sala ou participante inválido.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_room
  FROM public.meetings
  WHERE id = p_room_id
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SALA_NAO_ENCONTRADA: A reunião solicitada não existe.' USING ERRCODE = 'P0002';
  END IF;

  IF lower(coalesce(v_room.status, v_room.data ->> 'status', 'active')) = 'ended' THEN
    RAISE EXCEPTION 'SALA_ENCERRADA: Esta reunião já foi encerrada.' USING ERRCODE = '42501';
  END IF;

  v_school_id := coalesce(public.sigre_current_school_id(), v_room.school_id);
  v_row_id := p_room_id || '__' || p_peer_id;
  v_payload := coalesce(p_participant, '{}'::jsonb) || jsonb_build_object(
    'id', v_uid,
    'senderId', v_uid,
    'schoolId', coalesce(v_school_id, ''),
    'socketId', p_peer_id,
    'lastSeen', v_now_ms
  );

  INSERT INTO public.meeting_participants (
    id, room_id, socket_id, sender_id, school_id, last_seen, updated_at, data
  ) VALUES (
    v_row_id, p_room_id, p_peer_id, v_uid, v_school_id, v_now_ms, now(), v_payload
  )
  ON CONFLICT (id) DO UPDATE SET
    socket_id = EXCLUDED.socket_id,
    sender_id = v_uid,
    school_id = coalesce(EXCLUDED.school_id, meeting_participants.school_id),
    last_seen = v_now_ms,
    updated_at = now(),
    data = EXCLUDED.data;

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_row_id,
    'room_id', p_room_id,
    'school_id', v_school_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.sigre_join_meeting_by_code(text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sigre_join_meeting_by_code(text, text, jsonb) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. POLÍTICAS RLS MULTI-ESCOLA & ISOLAMENTO POR SALA
-- ----------------------------------------------------------------------------

DO $$
DECLARE
  tbl text;
  pol record;
BEGIN
  -- Helper inline autónomo (não depende de public._sigre_drop_all_policies existir)
  FOREACH tbl IN ARRAY ARRAY['meetings', 'meeting_participants', 'meeting_signals', 'meeting_chat', 'chat_channels']
  LOOP
    IF to_regclass('public.' || tbl) IS NULL THEN
      CONTINUE;
    END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon;', tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated;', tbl);
    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = tbl
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', pol.policyname, tbl);
    END LOOP;
  END LOOP;

  -- 4.1 public.meetings
  IF to_regclass('public.meetings') IS NOT NULL THEN
    CREATE POLICY meetings_select_scoped ON public.meetings
      FOR SELECT TO authenticated
      USING (
        public.sigre_is_dme()
        OR (
          public.sigre_verified_uid() IS NOT NULL
          AND (
            (school_id IS NOT NULL AND school_id = public.sigre_current_school_id())
            OR coalesce(host_id, data ->> 'hostId', '') = public.sigre_verified_uid()
            OR public.sigre_can_access_meeting(id)
          )
        )
      );

    CREATE POLICY meetings_insert_scoped ON public.meetings
      FOR INSERT TO authenticated
      WITH CHECK (
        public.sigre_verified_uid() IS NOT NULL
        AND public.sigre_valid_id(id)
        AND public.sigre_bounded_jsonb(data)
        AND (
          public.sigre_is_dme()
          OR (
            school_id IS NOT NULL
            AND school_id = public.sigre_current_school_id()
            AND coalesce(host_id, '') = public.sigre_verified_uid()
          )
        )
      );

    CREATE POLICY meetings_update_host_or_dme ON public.meetings
      FOR UPDATE TO authenticated
      USING (
        public.sigre_is_dme()
        OR coalesce(host_id, data ->> 'hostId', '') = public.sigre_verified_uid()
      )
      WITH CHECK (
        public.sigre_bounded_jsonb(data)
        AND (
          public.sigre_is_dme()
          OR (
            coalesce(host_id, data ->> 'hostId', '') = public.sigre_verified_uid()
            AND (school_id IS NULL OR school_id = public.sigre_current_school_id())
          )
        )
      );

    CREATE POLICY meetings_delete_host_or_dme ON public.meetings
      FOR DELETE TO authenticated
      USING (
        public.sigre_is_dme()
        OR coalesce(host_id, data ->> 'hostId', '') = public.sigre_verified_uid()
      );
  END IF;

  -- 4.2 public.meeting_participants
  IF to_regclass('public.meeting_participants') IS NOT NULL THEN
    CREATE POLICY meeting_participants_select_scoped ON public.meeting_participants
      FOR SELECT TO authenticated
      USING (public.sigre_can_access_meeting(room_id));

    CREATE POLICY meeting_participants_insert_scoped ON public.meeting_participants
      FOR INSERT TO authenticated
      WITH CHECK (
        public.sigre_verified_uid() IS NOT NULL
        AND public.sigre_valid_id(id)
        AND public.sigre_bounded_jsonb(data)
        AND public.sigre_can_access_meeting(room_id)
        AND (
          public.sigre_is_dme()
          OR (
            coalesce(sender_id, '') = public.sigre_verified_uid()
            AND (school_id IS NULL OR school_id = public.sigre_current_school_id())
          )
        )
      );

    CREATE POLICY meeting_participants_update_self ON public.meeting_participants
      FOR UPDATE TO authenticated
      USING (
        public.sigre_is_dme()
        OR coalesce(sender_id, data ->> 'id', '') = public.sigre_verified_uid()
        OR public.sigre_is_meeting_host(room_id)
      )
      WITH CHECK (
        public.sigre_bounded_jsonb(data)
        AND (
          public.sigre_is_dme()
          OR coalesce(sender_id, data ->> 'id', '') = public.sigre_verified_uid()
          OR public.sigre_is_meeting_host(room_id)
        )
      );

    CREATE POLICY meeting_participants_delete_self ON public.meeting_participants
      FOR DELETE TO authenticated
      USING (
        public.sigre_is_dme()
        OR coalesce(sender_id, data ->> 'id', '') = public.sigre_verified_uid()
        OR public.sigre_is_meeting_host(room_id)
      );
  END IF;

  -- 4.3 public.meeting_signals (remetente OU destinatário podem ler/consumir/apagar)
  IF to_regclass('public.meeting_signals') IS NOT NULL THEN
    CREATE POLICY meeting_signals_select_scoped ON public.meeting_signals
      FOR SELECT TO authenticated
      USING (
        public.sigre_is_dme()
        OR (
          public.sigre_can_access_meeting(room_id)
          AND (
            coalesce(sender_id, '') = public.sigre_verified_uid()
            OR public.sigre_is_peer_owner(room_id, to_peer_id)
            OR public.sigre_is_peer_owner(room_id, from_peer_id)
          )
        )
      );

    CREATE POLICY meeting_signals_insert_scoped ON public.meeting_signals
      FOR INSERT TO authenticated
      WITH CHECK (
        public.sigre_verified_uid() IS NOT NULL
        AND public.sigre_valid_id(id)
        AND public.sigre_bounded_jsonb(data)
        AND public.sigre_can_access_meeting(room_id)
        AND (
          public.sigre_is_dme()
          OR (
            coalesce(sender_id, '') = public.sigre_verified_uid()
            AND (school_id IS NULL OR school_id = public.sigre_current_school_id())
          )
        )
      );

    CREATE POLICY meeting_signals_update_peer ON public.meeting_signals
      FOR UPDATE TO authenticated
      USING (
        public.sigre_is_dme()
        OR coalesce(sender_id, '') = public.sigre_verified_uid()
        OR public.sigre_is_peer_owner(room_id, to_peer_id)
      )
      WITH CHECK (
        public.sigre_bounded_jsonb(data)
        AND (
          public.sigre_is_dme()
          OR coalesce(sender_id, '') = public.sigre_verified_uid()
          OR public.sigre_is_peer_owner(room_id, to_peer_id)
        )
      );

    CREATE POLICY meeting_signals_delete_peer ON public.meeting_signals
      FOR DELETE TO authenticated
      USING (
        public.sigre_is_dme()
        OR coalesce(sender_id, '') = public.sigre_verified_uid()
        OR public.sigre_is_peer_owner(room_id, to_peer_id)
      );
  END IF;

  -- 4.4 public.meeting_chat
  IF to_regclass('public.meeting_chat') IS NOT NULL THEN
    CREATE POLICY meeting_chat_select_scoped ON public.meeting_chat
      FOR SELECT TO authenticated
      USING (public.sigre_can_access_meeting(room_id));

    CREATE POLICY meeting_chat_insert_scoped ON public.meeting_chat
      FOR INSERT TO authenticated
      WITH CHECK (
        public.sigre_verified_uid() IS NOT NULL
        AND public.sigre_valid_id(id)
        AND public.sigre_bounded_jsonb(data)
        AND public.sigre_can_access_meeting(room_id)
        AND (
          public.sigre_is_dme()
          OR (
            coalesce(sender_id, '') = public.sigre_verified_uid()
            AND (school_id IS NULL OR school_id = public.sigre_current_school_id())
          )
        )
      );

    CREATE POLICY meeting_chat_update_owner ON public.meeting_chat
      FOR UPDATE TO authenticated
      USING (
        public.sigre_is_dme()
        OR coalesce(sender_id, data ->> 'senderId', '') = public.sigre_verified_uid()
        OR public.sigre_is_meeting_host(room_id)
      )
      WITH CHECK (
        public.sigre_bounded_jsonb(data)
        AND (
          public.sigre_is_dme()
          OR coalesce(sender_id, data ->> 'senderId', '') = public.sigre_verified_uid()
          OR public.sigre_is_meeting_host(room_id)
        )
      );

    CREATE POLICY meeting_chat_delete_owner ON public.meeting_chat
      FOR DELETE TO authenticated
      USING (
        public.sigre_is_dme()
        OR coalesce(sender_id, data ->> 'senderId', '') = public.sigre_verified_uid()
        OR public.sigre_is_meeting_host(room_id)
      );
  END IF;

  -- 4.5 public.chat_channels (canal legado)
  IF to_regclass('public.chat_channels') IS NOT NULL THEN
    CREATE POLICY chat_channels_select_scoped ON public.chat_channels
      FOR SELECT TO authenticated
      USING (
        public.sigre_is_dme()
        OR (
          school_id IS NOT NULL
          AND school_id = public.sigre_current_school_id()
        )
      );

    CREATE POLICY chat_channels_insert_scoped ON public.chat_channels
      FOR INSERT TO authenticated
      WITH CHECK (
        public.sigre_verified_uid() IS NOT NULL
        AND public.sigre_valid_id(id)
        AND public.sigre_bounded_jsonb(data)
        AND (
          public.sigre_is_dme()
          OR (
            school_id IS NOT NULL
            AND school_id = public.sigre_current_school_id()
            AND coalesce(sender_id, '') = public.sigre_verified_uid()
          )
        )
      );

    CREATE POLICY chat_channels_update_owner ON public.chat_channels
      FOR UPDATE TO authenticated
      USING (
        public.sigre_is_dme()
        OR coalesce(sender_id, data ->> 'hostId', data ->> 'senderId', '') = public.sigre_verified_uid()
      )
      WITH CHECK (
        public.sigre_bounded_jsonb(data)
        AND (
          public.sigre_is_dme()
          OR (
            coalesce(sender_id, data ->> 'hostId', data ->> 'senderId', '') = public.sigre_verified_uid()
            AND (school_id IS NULL OR school_id = public.sigre_current_school_id())
          )
        )
      );

    CREATE POLICY chat_channels_delete_owner ON public.chat_channels
      FOR DELETE TO authenticated
      USING (
        public.sigre_is_dme()
        OR coalesce(sender_id, data ->> 'hostId', data ->> 'senderId', '') = public.sigre_verified_uid()
      );
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
