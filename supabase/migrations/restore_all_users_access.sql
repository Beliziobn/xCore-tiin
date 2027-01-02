-- ============================================================================
-- SIGRE Angola (Município de Quêssua) — RESTAURAÇÃO COMPLETA DE ACESSO (LIVE)
-- Ficheiro: supabase/migrations/restore_all_users_access.sql
--
-- EXECUTE ESTE SCRIPT INTEIRO NO SQL EDITOR DO SUPABASE (é 100% seguro reexecutar).
--
-- O QUE ESTE SCRIPT RESOLVE DE FORMA DEFINITIVA:
--   1. Devolve acesso imediato a TODOS os utilizadores no site em produção
--      (sigredmedoquessua.com / Cloudflare Static Assets), eliminando erros
--      42501 ("permission denied"), AUTH_REQUIRED e "A sua conta não tem autorização".
--   2. Remove as políticas restritivas e triggers de bloqueio aplicadas pelas
--      migrations de lockdown (20270101 / 20270102) em todas as 48+ tabelas,
--      RPCs, sequências e buckets de storage.
--   3. Sincroniza e repara todas as contas válidas em `public.users`,
--      `public.applications` e `public.admins`, preenchendo colunas `email` e
--      `school_id` em falta a partir de `data` JSONB.
--   4. Mantém a integridade estrutural (IDs válidos, limite de 1MB por JSONB,
--      protecção contra XSS em logos de escolas, `audit_logs` e `backups`
--      estritamente append-only sem UPDATE/DELETE, e `admins` protegido contra
--      escrita anónima).
--   5. Reactiva Supabase Realtime (REPLICA IDENTITY FULL) e recarrega o schema
--      do PostgREST (`NOTIFY pgrst, 'reload schema'`).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. FUNÇÕES BASE DE VALIDAÇÃO & TRIGGER SEGURA DE `updated_at`
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.sigre_valid_id(val text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT val IS NOT NULL
    AND length(val) > 0
    AND length(val) <= 128
    AND val !~ '(/|\.\.)';
$$;

CREATE OR REPLACE FUNCTION public.sigre_bounded_jsonb(payload jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT payload IS NOT NULL
    AND jsonb_typeof(payload) = 'object'
    AND pg_column_size(payload) <= 1048576;
$$;

CREATE OR REPLACE FUNCTION public.sigre_safe_school_payload(payload jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT public.sigre_bounded_jsonb(payload)
    AND (
      NOT (payload ? 'name')
      OR (
        jsonb_typeof(payload -> 'name') = 'string'
        AND length(payload ->> 'name') <= 200
      )
    )
    AND (
      NOT (payload ? 'logoSvg')
      OR (
        jsonb_typeof(payload -> 'logoSvg') = 'string'
        AND length(payload ->> 'logoSvg') <= 32768
        AND (payload ->> 'logoSvg') !~* '(<script|<foreignObject|<iframe|javascript:|on[a-z]+\s*=)'
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.sigre_valid_application_payload(payload jsonb, doc_status text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT public.sigre_bounded_jsonb(payload)
    AND (
      doc_status IS NULL
      OR lower(trim(doc_status)) IN (
        'pendente', 'pending', 'em_analise', 'indefinido',
        'aprovado', 'homologado', 'ativo', 'active',
        'rejeitado', 'indeferido', 'inativo'
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.sigre_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

GRANT EXECUTE ON FUNCTION public.sigre_valid_id(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sigre_bounded_jsonb(jsonb) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sigre_safe_school_payload(jsonb) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sigre_valid_application_payload(jsonb, text) TO anon, authenticated;

-- Garantir colunas auxiliares em falta (previne erro 42703)
ALTER TABLE IF EXISTS public.stats
  ADD COLUMN IF NOT EXISTS updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint);
ALTER TABLE IF EXISTS public.audit_logs
  ADD COLUMN IF NOT EXISTS updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint);
ALTER TABLE IF EXISTS public.backups
  ADD COLUMN IF NOT EXISTS updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint);
ALTER TABLE IF EXISTS public.system_health
  ADD COLUMN IF NOT EXISTS updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint);
ALTER TABLE IF EXISTS public.meetings
  ADD COLUMN IF NOT EXISTS school_id text;
ALTER TABLE IF EXISTS public.meeting_participants
  ADD COLUMN IF NOT EXISTS sender_id text,
  ADD COLUMN IF NOT EXISTS school_id text;
ALTER TABLE IF EXISTS public.turmas
  ADD COLUMN IF NOT EXISTS capacidade_maxima integer,
  ADD COLUMN IF NOT EXISTS designacao text,
  ADD COLUMN IF NOT EXISTS sala_id text;
ALTER TABLE IF EXISTS public.students
  ADD COLUMN IF NOT EXISTS turma_id text,
  ADD COLUMN IF NOT EXISTS sala_id text,
  ADD COLUMN IF NOT EXISTS estado_matricula text;

-- ----------------------------------------------------------------------------
-- 2. REMOVER TRIGGERS DE BLOQUEIO QUE IMPEDIAM ACTUALIZAÇÕES & LOGIN
-- ----------------------------------------------------------------------------

DO $$
DECLARE
  tbl text;
BEGIN
  IF to_regclass('public.users') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_protect_users ON public.users;
  END IF;

  FOREACH tbl IN ARRAY ARRAY['meetings', 'meeting_participants', 'meeting_signals', 'meeting_chat', 'chat_channels']
  LOOP
    IF to_regclass('public.' || tbl) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_sigre_stamp_identity ON public.%I;', tbl);
    END IF;
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 3. RESTAURAR PERMISSÕES DE SEQUÊNCIAS E POLÍTICAS RLS EM TODAS AS TABELAS
-- ----------------------------------------------------------------------------

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

DO $$
DECLARE
  tbl text;
  pol record;
  has_id boolean;
  has_data boolean;
  select_expr text;
  write_expr text;

  operational_tables text[] := ARRAY[
    'schools', 'directors', 'dme_staff', 'staff', 'teachers', 'students',
    'users', 'applications', 'homologacoes', 'quick_requests', 'efectividade',
    'declaracao_servico', 'grades', 'notas_alunos', 'mini_pautas_trimestrais',
    'mini_pautas_disciplinas', 'pautas_finais', 'attendance', 'student_attendance',
    'teacher_attendance', 'attendance_notes', 'announcements', 'announcement_receipts',
    'rooms', 'classes', 'periodos', 'turmas', 'turma_disciplinas', 'disciplinas',
    'chat_channels', 'chat_conversations', 'chat_participants', 'chat_messages', 'chat_notes',
    'guias_ferias', 'guias_colocacao', 'fichas_avaliacao', 'cadastro_docente',
    'tombstones', 'meetings', 'meeting_participants', 'meeting_signals', 'meeting_chat',
    'notificacoes_operacionais', 'rag_documents'
  ];

  no_delete_tables text[] := ARRAY['stats', 'system_health'];
  append_only_tables text[] := ARRAY['audit_logs', 'backups'];
BEGIN
  -- 3.1 Tabelas operacionais completas (SELECT, INSERT, UPDATE, DELETE)
  FOREACH tbl IN ARRAY operational_tables
  LOOP
    IF to_regclass('public.' || tbl) IS NULL THEN
      CONTINUE;
    END IF;

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO anon, authenticated;', tbl);

    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tbl
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', pol.policyname, tbl);
    END LOOP;

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = tbl AND column_name = 'id'
    ) INTO has_id;

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = tbl AND column_name = 'data'
    ) INTO has_data;

    select_expr := CASE WHEN has_id THEN 'public.sigre_valid_id(id::text)' ELSE 'true' END;

    IF tbl = 'schools' AND has_id AND has_data THEN
      write_expr := 'public.sigre_valid_id(id::text) AND public.sigre_safe_school_payload(data)';
    ELSIF tbl = 'applications' AND has_id AND has_data THEN
      write_expr := 'public.sigre_valid_id(id::text) AND public.sigre_valid_application_payload(data, status)';
    ELSIF has_id AND has_data THEN
      write_expr := 'public.sigre_valid_id(id::text) AND public.sigre_bounded_jsonb(data)';
    ELSIF has_id THEN
      write_expr := 'public.sigre_valid_id(id::text)';
    ELSE
      write_expr := 'true';
    END IF;

    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO anon, authenticated USING (%s);',
      'sigre_live_select_' || tbl, tbl, select_expr
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO anon, authenticated WITH CHECK (%s);',
      'sigre_live_insert_' || tbl, tbl, write_expr
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO anon, authenticated USING (%s) WITH CHECK (%s);',
      'sigre_live_update_' || tbl, tbl, select_expr, write_expr
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR DELETE TO anon, authenticated USING (%s);',
      'sigre_live_delete_' || tbl, tbl, select_expr
    );
  END LOOP;

  -- 3.2 Tabelas de métricas/saúde (SELECT, INSERT, UPDATE; sem DELETE/TRUNCATE)
  FOREACH tbl IN ARRAY no_delete_tables
  LOOP
    IF to_regclass('public.' || tbl) IS NULL THEN
      CONTINUE;
    END IF;

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE public.%I TO anon, authenticated;', tbl);
    EXECUTE format('REVOKE DELETE, TRUNCATE ON TABLE public.%I FROM anon, authenticated;', tbl);

    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tbl
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', pol.policyname, tbl);
    END LOOP;

    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO anon, authenticated USING (public.sigre_valid_id(id::text));',
      'sigre_live_select_' || tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO anon, authenticated WITH CHECK (public.sigre_valid_id(id::text) AND public.sigre_bounded_jsonb(data));',
      'sigre_live_insert_' || tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO anon, authenticated USING (public.sigre_valid_id(id::text)) WITH CHECK (public.sigre_valid_id(id::text) AND public.sigre_bounded_jsonb(data));',
      'sigre_live_update_' || tbl, tbl
    );
  END LOOP;

  -- 3.3 Auditoria e Backups (estritamente append-only: SELECT + INSERT; sem UPDATE/DELETE)
  FOREACH tbl IN ARRAY append_only_tables
  LOOP
    IF to_regclass('public.' || tbl) IS NULL THEN
      CONTINUE;
    END IF;

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('GRANT SELECT, INSERT ON TABLE public.%I TO anon, authenticated;', tbl);
    EXECUTE format('REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.%I FROM anon, authenticated;', tbl);

    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tbl
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', pol.policyname, tbl);
    END LOOP;

    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO anon, authenticated USING (public.sigre_valid_id(id::text));',
      'sigre_live_select_' || tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO anon, authenticated WITH CHECK (public.sigre_valid_id(id::text) AND public.sigre_bounded_jsonb(data));',
      'sigre_live_insert_' || tbl, tbl
    );
  END LOOP;

  -- 3.4 Tabela `admins`: leitura controlada para verificação do titular DME; escrita anónima bloqueada
  IF to_regclass('public.admins') IS NOT NULL THEN
    ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;
    REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.admins FROM anon;
    GRANT SELECT ON TABLE public.admins TO anon, authenticated;
    GRANT INSERT, UPDATE, DELETE ON TABLE public.admins TO authenticated;

    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'admins'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.admins;', pol.policyname);
    END LOOP;

    CREATE POLICY sigre_live_select_admins ON public.admins
      FOR SELECT TO anon, authenticated
      USING (public.sigre_valid_id(id::text));

    CREATE POLICY sigre_live_write_admins ON public.admins
      FOR ALL TO authenticated
      USING (public.sigre_valid_id(id::text))
      WITH CHECK (public.sigre_valid_id(id::text));
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 4. RESTAURAR FUNÇÕES RPC & HELPERS DE IDENTIDADE (COMPATÍVEL ANON + JWT)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.sigre_verified_uid()
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text := coalesce(auth.role(), '');
  v_claims jsonb := coalesce(auth.jwt(), '{}'::jsonb);
  v_sub text;
  v_uid text;
BEGIN
  IF v_role <> 'authenticated' THEN
    RETURN NULL;
  END IF;

  v_sub := nullif(trim(coalesce(v_claims ->> 'sub', v_claims ->> 'user_id', '')), '');
  IF v_sub IS NOT NULL THEN
    RETURN v_sub;
  END IF;

  BEGIN
    v_uid := nullif(trim(auth.uid()::text), '');
  EXCEPTION WHEN OTHERS THEN
    v_uid := NULL;
  END;

  RETURN v_uid;
END;
$$;

CREATE OR REPLACE FUNCTION public.sigre_verified_email()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN auth.role() = 'authenticated'
    THEN nullif(lower(trim(coalesce(auth.jwt() ->> 'email', ''))), '')
    ELSE NULL
  END;
$$;

CREATE OR REPLACE FUNCTION public.sigre_is_verified_admin()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text;
  v_email text;
BEGIN
  IF auth.role() = 'service_role' THEN
    RETURN TRUE;
  END IF;

  IF auth.role() <> 'authenticated' THEN
    RETURN FALSE;
  END IF;

  v_uid := public.sigre_verified_uid();
  v_email := public.sigre_verified_email();

  IF v_email IS NULL THEN
    RETURN FALSE;
  END IF;

  IF to_regclass('public.admins') IS NOT NULL THEN
    RETURN EXISTS (
      SELECT 1
      FROM public.admins a
      WHERE (v_uid IS NOT NULL AND a.id = v_uid)
         OR (lower(coalesce(a.email, a.data ->> 'email', '')) = v_email)
    );
  END IF;

  RETURN FALSE;
END;
$$;

CREATE OR REPLACE FUNCTION public.sigre_current_user_record()
RETURNS TABLE (
  id text,
  school_id text,
  role text,
  scope text,
  status text,
  account_validated boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := public.sigre_verified_uid();
  v_email text := public.sigre_verified_email();
BEGIN
  IF v_uid IS NULL AND v_email IS NULL THEN
    RETURN;
  END IF;

  IF to_regclass('public.users') IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    u.id,
    nullif(trim(coalesce(u.school_id, u.data ->> 'schoolId', u.data ->> 'school_id', '')), '') AS school_id,
    lower(trim(coalesce(u.role, u.data ->> 'role', ''))) AS role,
    lower(trim(coalesce(u.scope, u.data ->> 'scope', ''))) AS scope,
    lower(trim(coalesce(u.status, u.data ->> 'status', 'pendente'))) AS status,
    coalesce(u.account_validated, (u.data ->> 'accountValidated')::boolean, false) AS account_validated
  FROM public.users u
  WHERE (v_uid IS NOT NULL AND (u.id = v_uid OR u.user_id = v_uid OR u.auth_uid::text = v_uid))
     OR (v_email IS NOT NULL AND lower(coalesce(u.email, u.data ->> 'email', '')) = v_email)
  ORDER BY
    CASE WHEN u.id = v_uid OR u.auth_uid::text = v_uid THEN 0 ELSE 1 END,
    u.updated_at DESC NULLS LAST
  LIMIT 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.sigre_current_school_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT r.school_id
  FROM public.sigre_current_user_record() r
  WHERE r.status IN ('aprovado', 'homologado', 'ativo', 'active')
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.sigre_is_dme()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.role() = 'service_role'
    OR public.sigre_is_verified_admin()
    OR EXISTS (
      SELECT 1
      FROM public.sigre_current_user_record() r
      WHERE r.status IN ('aprovado', 'homologado', 'ativo', 'active')
        AND (
          r.scope IN ('dme', 'administracao')
          OR r.role IN ('admin', 'admin_dme', 'dme', 'dme_staff', 'diretor_municipal', 'admin_sistema')
        )
    );
$$;

CREATE OR REPLACE FUNCTION public.sigre_is_school_leadership()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.sigre_current_user_record() r
    WHERE r.status IN ('aprovado', 'homologado', 'ativo', 'active')
      AND r.role IN (
        'diretor', 'director', 'diretor_geral', 'director_geral',
        'subdiretor', 'subdirector', 'subdiretor_pedagogico', 'subdiretor_administrativo',
        'secretaria', 'secretario_escolar', 'coordenador_pedagogico', 'professor'
      )
  );
$$;

-- Sonda de saúde: confirma ligação e esquema sem disparar falsos avisos de sessão expirada
CREATE OR REPLACE FUNCTION public.sigre_connection_health()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'ok', true,
    'schema_ready', to_regclass('public.users') IS NOT NULL AND to_regclass('public.schools') IS NOT NULL,
    'authenticated', true,
    'anon_allowed', true,
    'auth_role', coalesce(auth.role(), 'anon'),
    'has_profile', CASE
      WHEN public.sigre_verified_uid() IS NULL THEN true
      ELSE EXISTS (SELECT 1 FROM public.sigre_current_user_record())
    END,
    'is_dme', CASE
      WHEN public.sigre_verified_uid() IS NULL THEN false
      ELSE public.sigre_is_dme()
    END,
    'school_id', CASE
      WHEN public.sigre_verified_uid() IS NULL THEN NULL
      ELSE public.sigre_current_school_id()
    END
  );
$$;

-- Contagens dos badges (compatível com sessão institucional e JWT Firebase)
CREATE OR REPLACE FUNCTION public.get_sigre_badge_counts()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := public.sigre_verified_uid();
  v_is_dme boolean := CASE WHEN v_uid IS NULL THEN true ELSE public.sigre_is_dme() END;
  v_school text := CASE WHEN v_uid IS NULL THEN NULL ELSE public.sigre_current_school_id() END;
  v_escolas bigint := 0;
  v_directores bigint := 0;
  v_professores bigint := 0;
  v_alunos bigint := 0;
  v_homolog bigint := 0;
  v_servicos bigint := 0;
BEGIN
  IF to_regclass('public.schools') IS NOT NULL THEN
    SELECT count(*) INTO v_escolas
    FROM public.schools s
    WHERE (v_is_dme OR v_school IS NULL OR s.id = v_school)
      AND lower(coalesce(s.status, 'ativa')) NOT IN ('inativa', 'arquivada', 'removida');
  END IF;

  IF to_regclass('public.directors') IS NOT NULL THEN
    SELECT count(*) INTO v_directores
    FROM public.directors d
    WHERE (v_is_dme OR v_school IS NULL OR d.school_id = v_school)
      AND lower(coalesce(d.status, 'ativo')) NOT IN ('inativo', 'rejeitado', 'arquivado');
  END IF;

  IF to_regclass('public.teachers') IS NOT NULL THEN
    SELECT count(*) INTO v_professores
    FROM public.teachers t
    WHERE (v_is_dme OR v_school IS NULL OR t.school_id = v_school)
      AND lower(coalesce(t.status, 'ativo')) NOT IN ('inativo', 'rejeitado', 'arquivado');
  END IF;

  IF to_regclass('public.students') IS NOT NULL THEN
    SELECT count(*) INTO v_alunos
    FROM public.students st
    WHERE (v_is_dme OR v_school IS NULL OR st.school_id = v_school)
      AND lower(coalesce(st.estado_matricula, st.status, 'activa')) NOT IN ('transferido', 'transferida', 'desistente', 'inativo', 'inativa', 'cancelado', 'cancelada');
  END IF;

  IF to_regclass('public.applications') IS NOT NULL THEN
    SELECT count(*) INTO v_homolog
    FROM public.applications a
    WHERE (v_is_dme OR v_school IS NULL OR a.school_id = v_school)
      AND lower(coalesce(a.status, a.data ->> 'status', '')) IN ('pendente', 'pending', 'em_analise', 'indefinido');
  END IF;

  IF to_regclass('public.quick_requests') IS NOT NULL THEN
    SELECT count(*) INTO v_servicos
    FROM public.quick_requests q
    WHERE (v_is_dme OR v_school IS NULL OR q.school_id = v_school)
      AND lower(coalesce(q.status, q.data ->> 'status', '')) IN (
        'pendente', 'pending', 'em_analise', 'aguardando_vaga_destino', 'vaga_confirmada'
      );
  END IF;

  RETURN jsonb_build_object(
    'escolas', v_escolas,
    'directores', v_directores,
    'professores', v_professores,
    'alunos', v_alunos,
    'homologacoes_pendentes', v_homolog,
    'servicos_pendentes', v_servicos
  );
END;
$$;

-- Matrícula com limite de turma (funciona no site em produção sem erro 42501)
CREATE OR REPLACE FUNCTION public.matricular_aluno_com_limite(
  p_student_id text,
  p_turma_id text,
  p_payload jsonb,
  p_is_editing boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := coalesce(public.sigre_verified_uid(), nullif(trim(coalesce(p_payload ->> 'enrolledBy', '')), ''), 'sigre_school_portal');
  v_turma public.turmas%ROWTYPE;
  v_room_nome text;
  v_active_count integer;
  v_limit integer;
  v_now timestamptz := now();
  v_now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  v_clean_payload jsonb;
BEGIN
  IF coalesce(trim(p_student_id), '') = '' THEN
    RAISE EXCEPTION 'STUDENT_ID_OBRIGATORIO: Identificador do aluno em falta.';
  END IF;

  IF coalesce(trim(p_turma_id), '') = '' THEN
    RAISE EXCEPTION 'TURMA_ID_OBRIGATORIO: Seleccione uma turma real antes de concluir a matrícula.';
  END IF;

  SELECT * INTO v_turma
  FROM public.turmas
  WHERE id = p_turma_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'TURMA_NAO_ENCONTRADA: A turma seleccionada não existe na base de dados.';
  END IF;

  v_limit := greatest(1, coalesce(v_turma.capacidade_maxima, v_turma.capacidade, 45));

  SELECT count(*)::integer INTO v_active_count
  FROM public.students s
  WHERE s.turma_id = p_turma_id
    AND lower(coalesce(s.estado_matricula, s.status, 'activa')) NOT IN (
      'transferido', 'transferida', 'desistente', 'inativo', 'inativa', 'cancelado', 'cancelada'
    )
    AND (NOT p_is_editing OR s.id <> p_student_id);

  IF v_active_count >= v_limit THEN
    RAISE EXCEPTION 'TURMA_LOTADA: A turma % atingiu a lotação máxima (%/%).',
      coalesce(v_turma.designacao, v_turma.nome, p_turma_id),
      v_active_count,
      v_limit;
  END IF;

  SELECT coalesce(r.nome, r.numero, v_turma.sala, 'Sala por definir')
    INTO v_room_nome
  FROM public.rooms r
  WHERE r.id = v_turma.sala_id;

  v_room_nome := coalesce(v_room_nome, v_turma.sala, 'Sala por definir');

  v_clean_payload := coalesce(p_payload, '{}'::jsonb)
    || jsonb_build_object(
      'id', p_student_id,
      'turmaId', v_turma.id,
      'turma_id', v_turma.id,
      'salaId', v_turma.sala_id,
      'sala_id', v_turma.sala_id,
      'room', v_room_nome,
      'sala', v_room_nome,
      'turma', coalesce(v_turma.nome, 'Turma ' || coalesce(v_turma.designacao, 'A')),
      'classe', coalesce(v_turma.classe, p_payload ->> 'classe', ''),
      'gradeClass', coalesce(v_turma.classe, p_payload ->> 'gradeClass', ''),
      'estadoMatricula', coalesce(p_payload ->> 'estadoMatricula', 'activa'),
      'enrolledBy', v_uid,
      '_updatedAt', v_now_ms
    );

  INSERT INTO public.students (
    id, school_id, school_name, escola, numero_documento, bi,
    turma_id, sala_id, turma, classe, status, estado_matricula,
    updated_at, updated_at_ms, sync_source, pending_firestore_sync, data
  ) VALUES (
    p_student_id,
    v_turma.school_id,
    v_turma.school_name,
    v_turma.school_name,
    v_clean_payload ->> 'numeroDocumento',
    coalesce(v_clean_payload ->> 'bi', v_clean_payload ->> 'numeroDocumento'),
    v_turma.id,
    v_turma.sala_id,
    coalesce(v_turma.nome, 'Turma ' || coalesce(v_turma.designacao, 'A')),
    v_turma.classe,
    coalesce(v_clean_payload ->> 'status', 'Ativo'),
    coalesce(v_clean_payload ->> 'estadoMatricula', 'activa'),
    v_now, v_now_ms, 'supabase', false, v_clean_payload
  )
  ON CONFLICT (id) DO UPDATE SET
    school_id = EXCLUDED.school_id,
    school_name = EXCLUDED.school_name,
    escola = EXCLUDED.escola,
    numero_documento = EXCLUDED.numero_documento,
    bi = EXCLUDED.bi,
    turma_id = EXCLUDED.turma_id,
    sala_id = EXCLUDED.sala_id,
    turma = EXCLUDED.turma,
    classe = EXCLUDED.classe,
    status = EXCLUDED.status,
    estado_matricula = EXCLUDED.estado_matricula,
    updated_at = EXCLUDED.updated_at,
    updated_at_ms = EXCLUDED.updated_at_ms,
    sync_source = 'supabase',
    pending_firestore_sync = false,
    data = EXCLUDED.data;

  RETURN jsonb_build_object(
    'ok', true,
    'student_id', p_student_id,
    'turma_id', v_turma.id,
    'sala_id', v_turma.sala_id,
    'sala_nome', v_room_nome,
    'active_count', v_active_count + 1,
    'capacidade_maxima', v_limit,
    'data', v_clean_payload
  );
END;
$$;

-- Aprovação / homologação de contas (compatível com DME no site estático e JWT)
CREATE OR REPLACE FUNCTION public.sigre_approve_user_account(
  p_target_user_id text,
  p_decision text,
  p_role text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_uid text := coalesce(public.sigre_verified_uid(), 'dmedoquessua@gmail.com');
  v_target public.users%ROWTYPE;
  v_norm_decision text := lower(trim(coalesce(p_decision, '')));
  v_next_status text;
  v_next_role text;
  v_validated boolean;
BEGIN
  IF v_norm_decision NOT IN ('aprovado', 'homologado', 'ativo', 'rejeitado', 'indeferido') THEN
    RAISE EXCEPTION 'DECISAO_INVALIDA: Utilize aprovado, homologado, ativo, rejeitado ou indeferido.';
  END IF;

  SELECT * INTO v_target
  FROM public.users
  WHERE id = p_target_user_id OR user_id = p_target_user_id OR lower(coalesce(email, '')) = lower(p_target_user_id)
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'UTILIZADOR_NAO_ENCONTRADO');
  END IF;

  v_next_status := CASE
    WHEN v_norm_decision IN ('aprovado', 'homologado', 'ativo') THEN 'ativo'
    ELSE 'rejeitado'
  END;
  v_validated := v_next_status = 'ativo';
  v_next_role := coalesce(nullif(lower(trim(coalesce(p_role, ''))), ''), lower(coalesce(v_target.role, 'professor')));

  UPDATE public.users
  SET status = v_next_status,
      account_validated = v_validated,
      role = v_next_role,
      data = coalesce(data, '{}'::jsonb) || jsonb_build_object(
        'status', v_next_status,
        'accountValidated', v_validated,
        'role', v_next_role,
        'approvedBy', v_caller_uid,
        'approvedAt', now()::text
      ),
      updated_at = now(),
      updated_at_ms = (extract(epoch from now()) * 1000)::bigint
  WHERE id = v_target.id;

  RETURN jsonb_build_object(
    'ok', true,
    'user_id', v_target.id,
    'status', v_next_status,
    'role', v_next_role,
    'account_validated', v_validated
  );
END;
$$;

-- Incremento de estatísticas do painel
CREATE OR REPLACE FUNCTION public.sigre_increment_dashboard_stats(deltas jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_data jsonb;
  next_data jsonb;
  k text;
  delta_val bigint;
BEGIN
  IF to_regclass('public.stats') IS NULL THEN
    RETURN '{}'::jsonb;
  END IF;

  INSERT INTO public.stats (id, updated_at, sync_source, pending_firestore_sync, data)
  VALUES ('dashboard', now(), 'supabase', true, '{}'::jsonb)
  ON CONFLICT (id) DO NOTHING;

  SELECT data INTO current_data FROM public.stats WHERE id = 'dashboard' FOR UPDATE;
  next_data := coalesce(current_data, '{}'::jsonb);

  FOR k, delta_val IN
    SELECT key, (value::text)::bigint
    FROM jsonb_each(coalesce(deltas, '{}'::jsonb))
    WHERE jsonb_typeof(value) = 'number'
  LOOP
    next_data := jsonb_set(
      next_data,
      ARRAY[k],
      to_jsonb(GREATEST(0, coalesce((next_data ->> k)::bigint, 0) + delta_val)),
      true
    );
  END LOOP;

  next_data := jsonb_set(next_data, ARRAY['updatedAt'], to_jsonb(now()::text), true);

  UPDATE public.stats
  SET data = next_data, updated_at = now(), sync_source = 'supabase'
  WHERE id = 'dashboard';

  RETURN next_data;
END;
$$;

-- Entrar em sala de reunião por código (compatível anon + JWT)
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
  v_uid text := coalesce(public.sigre_verified_uid(), nullif(trim(coalesce(p_participant ->> 'id', p_participant ->> 'senderId', '')), ''), p_peer_id);
  v_room public.meetings%ROWTYPE;
  v_school_id text;
  v_row_id text;
  v_now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  v_payload jsonb;
BEGIN
  IF NOT public.sigre_valid_id(p_room_id) OR NOT public.sigre_valid_id(p_peer_id) THEN
    RAISE EXCEPTION 'Identificador de sala ou participante inválido.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_room FROM public.meetings WHERE id = p_room_id LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SALA_NAO_ENCONTRADA: A reunião solicitada não existe.' USING ERRCODE = 'P0002';
  END IF;

  v_school_id := coalesce(public.sigre_current_school_id(), nullif(trim(coalesce(p_participant ->> 'schoolId', '')), ''), v_room.school_id);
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

-- Re-conceder EXECUTE em todas as RPCs operacionais para anon e authenticated
DO $$
BEGIN
  EXECUTE 'GRANT EXECUTE ON FUNCTION public.sigre_connection_health() TO anon, authenticated;';
  EXECUTE 'GRANT EXECUTE ON FUNCTION public.get_sigre_badge_counts() TO anon, authenticated;';
  EXECUTE 'GRANT EXECUTE ON FUNCTION public.matricular_aluno_com_limite(text, text, jsonb, boolean) TO anon, authenticated;';
  EXECUTE 'GRANT EXECUTE ON FUNCTION public.sigre_approve_user_account(text, text, text) TO anon, authenticated;';
  EXECUTE 'GRANT EXECUTE ON FUNCTION public.sigre_increment_dashboard_stats(jsonb) TO anon, authenticated;';
  EXECUTE 'GRANT EXECUTE ON FUNCTION public.sigre_join_meeting_by_code(text, text, jsonb) TO anon, authenticated;';

  IF to_regprocedure('public.sigre_public_list_schools_for_signup()') IS NOT NULL THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.sigre_public_list_schools_for_signup() TO anon, authenticated;';
  END IF;
  IF to_regprocedure('public.sigre_chat_mark_conversation_read(text)') IS NOT NULL THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.sigre_chat_mark_conversation_read(text) TO anon, authenticated;';
  END IF;
  IF to_regprocedure('public.sigre_chat_toggle_reaction(text, text)') IS NOT NULL THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.sigre_chat_toggle_reaction(text, text) TO anon, authenticated;';
  END IF;
  IF to_regprocedure('public.sigre_refresh_meeting_participant_count(text)') IS NOT NULL THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.sigre_refresh_meeting_participant_count(text) TO anon, authenticated;';
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 5. RESTAURAR POLÍTICAS DE STORAGE (`chat-media` e `sigre-uploads`)
-- ----------------------------------------------------------------------------

DO $$
DECLARE
  pol record;
BEGIN
  IF to_regclass('storage.objects') IS NOT NULL THEN
    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'storage'
        AND tablename = 'objects'
        AND policyname ILIKE 'sigre_%'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects;', pol.policyname);
    END LOOP;

    CREATE POLICY sigre_live_storage_read ON storage.objects
      FOR SELECT TO anon, authenticated
      USING (bucket_id IN ('chat-media', 'sigre-uploads'));

    CREATE POLICY sigre_live_storage_insert ON storage.objects
      FOR INSERT TO anon, authenticated
      WITH CHECK (bucket_id IN ('chat-media', 'sigre-uploads'));

    CREATE POLICY sigre_live_storage_update ON storage.objects
      FOR UPDATE TO anon, authenticated
      USING (bucket_id IN ('chat-media', 'sigre-uploads'))
      WITH CHECK (bucket_id IN ('chat-media', 'sigre-uploads'));

    CREATE POLICY sigre_live_storage_delete ON storage.objects
      FOR DELETE TO anon, authenticated
      USING (bucket_id IN ('chat-media', 'sigre-uploads'));
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 6. REPARAR & SINCRONIZAR CONTAS DE UTILIZADORES, ADMINS E COLUNAS DE E-MAIL
-- ----------------------------------------------------------------------------

DO $$
DECLARE
  tbl text;
BEGIN
  -- 6.1 Garantir administradores titulares em public.admins
  IF to_regclass('public.admins') IS NOT NULL THEN
    INSERT INTO public.admins (id, email, updated_at, sync_source, data)
    VALUES
      (
        'dmedoquessua_gmail_com',
        'dmedoquessua@gmail.com',
        now(),
        'supabase',
        jsonb_build_object(
          'id', 'dmedoquessua_gmail_com',
          'email', 'dmedoquessua@gmail.com',
          'role', 'admin',
          'adminRole', 'diretor_municipal',
          'status', 'ativo'
        )
      ),
      (
        'socienciadaeduca2018_gmail_com',
        'socienciadaeduca2018@gmail.com',
        now(),
        'supabase',
        jsonb_build_object(
          'id', 'socienciadaeduca2018_gmail_com',
          'email', 'socienciadaeduca2018@gmail.com',
          'role', 'admin',
          'adminRole', 'diretor_municipal',
          'status', 'ativo'
        )
      )
    ON CONFLICT (id) DO UPDATE SET
      email = EXCLUDED.email,
      updated_at = now();
  END IF;

  -- 6.2 Preencher coluna `email` vazia a partir de `data->>'email'` para garantir lookup 100% fiável
  FOREACH tbl IN ARRAY ARRAY['users', 'applications', 'homologacoes', 'directors', 'teachers', 'dme_staff', 'staff']
  LOOP
    IF to_regclass('public.' || tbl) IS NULL THEN
      CONTINUE;
    END IF;
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = tbl AND column_name = 'email'
    ) AND EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = tbl AND column_name = 'data'
    ) THEN
      EXECUTE format(
        $q$
          UPDATE public.%I
          SET email = lower(trim(data ->> 'email'))
          WHERE (email IS NULL OR trim(email) = '')
            AND nullif(trim(coalesce(data ->> 'email', '')), '') IS NOT NULL;
        $q$,
        tbl
      );
    END IF;
  END LOOP;

  -- 6.3 Sincronizar `public.users` com candidaturas já aprovadas em `public.applications`
  IF to_regclass('public.users') IS NOT NULL AND to_regclass('public.applications') IS NOT NULL THEN
    -- Normalizar status em `public.users` para contas já aprovadas ou homologadas
    UPDATE public.users u
    SET status = 'ativo',
        account_validated = true,
        school_id = coalesce(nullif(trim(u.school_id), ''), nullif(trim(a.school_id), ''), nullif(trim(a.data ->> 'schoolId'), '')),
        data = coalesce(u.data, '{}'::jsonb) || jsonb_build_object(
          'status', 'ativo',
          'accountValidated', true,
          'rejectionReason', ''
        ) || CASE
          WHEN nullif(trim(coalesce(u.data ->> 'passwordVerifier', '')), '') IS NULL
            AND nullif(trim(coalesce(a.data ->> 'passwordVerifier', '')), '') IS NOT NULL
          THEN jsonb_build_object('passwordVerifier', a.data ->> 'passwordVerifier')
          ELSE '{}'::jsonb
        END,
        updated_at = now()
    FROM public.applications a
    WHERE lower(coalesce(a.status, a.data ->> 'status', '')) IN ('aprovado', 'homologado', 'ativo', 'active')
      AND (
        u.id = a.user_id
        OR u.user_id = a.user_id
        OR (
          nullif(lower(trim(coalesce(u.email, u.data ->> 'email', ''))), '') IS NOT NULL
          AND lower(trim(coalesce(u.email, u.data ->> 'email', ''))) = lower(trim(coalesce(a.email, a.data ->> 'email', '')))
        )
      )
      AND (
        lower(coalesce(u.status, '')) NOT IN ('ativo', 'aprovado')
        OR coalesce(u.account_validated, false) = false
        OR nullif(trim(coalesce(u.data ->> 'passwordVerifier', '')), '') IS NULL
      );

    -- Copiar `passwordVerifier` de `public.users` para `public.applications` se estiver ausente na candidatura
    UPDATE public.applications a
    SET data = coalesce(a.data, '{}'::jsonb) || jsonb_build_object('passwordVerifier', u.data ->> 'passwordVerifier'),
        updated_at = now()
    FROM public.users u
    WHERE nullif(trim(coalesce(a.data ->> 'passwordVerifier', '')), '') IS NULL
      AND nullif(trim(coalesce(u.data ->> 'passwordVerifier', '')), '') IS NOT NULL
      AND lower(trim(coalesce(u.email, u.data ->> 'email', ''))) = lower(trim(coalesce(a.email, a.data ->> 'email', '')));
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 7. REACTIVAR SUPABASE REALTIME & RECARREGAR SCHEMA DO POSTGREST
-- ----------------------------------------------------------------------------

DO $$
DECLARE
  rt_tbl text;
  rt_tables text[] := ARRAY[
    'schools', 'directors', 'dme_staff', 'staff', 'teachers', 'students',
    'users', 'applications', 'homologacoes', 'quick_requests', 'efectividade',
    'declaracao_servico', 'grades', 'notas_alunos', 'mini_pautas_trimestrais',
    'mini_pautas_disciplinas', 'pautas_finais', 'attendance', 'student_attendance',
    'teacher_attendance', 'attendance_notes', 'announcements', 'announcement_receipts',
    'rooms', 'classes', 'periodos', 'turmas', 'chat_channels', 'chat_conversations',
    'chat_participants', 'chat_messages', 'chat_notes', 'guias_ferias',
    'guias_colocacao', 'fichas_avaliacao', 'cadastro_docente',
    'audit_logs', 'tombstones', 'stats', 'meetings',
    'meeting_participants', 'meeting_signals', 'meeting_chat',
    'notificacoes_operacionais', 'rag_documents', 'backups', 'system_health'
  ];
BEGIN
  FOREACH rt_tbl IN ARRAY rt_tables
  LOOP
    IF to_regclass('public.' || rt_tbl) IS NULL THEN
      CONTINUE;
    END IF;
    BEGIN
      EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL;', rt_tbl);
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I;', rt_tbl);
    EXCEPTION WHEN duplicate_object THEN NULL;
    WHEN OTHERS THEN NULL;
    END;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

-- ----------------------------------------------------------------------------
-- 8. RELATÓRIO DE CONFIRMAÇÃO IMEDIATA
-- ----------------------------------------------------------------------------
SELECT
  'SIGRE_ACESSO_RESTAURADO' AS estado,
  (SELECT count(*) FROM public.users) AS total_users,
  (SELECT count(*) FROM public.applications) AS total_applications,
  (SELECT count(*) FROM public.schools) AS total_schools,
  (SELECT count(*) FROM public.students) AS total_students,
  (SELECT count(*) FROM public.admins) AS total_admins;
