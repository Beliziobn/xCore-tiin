-- ============================================================================
-- SIGRE Angola (Município de Quêssua) — Blindagem Final de Segurança (PASSO 1)
-- Ficheiro: supabase/migrations/20270101_security_lockdown.sql
-- Versão: 1.0 (100% idempotente — seguro para reexecução no SQL Editor)
--
-- PRÉ-REQUISITOS & COMANDO DE ACTIVAÇÃO ANTES DE APLICAR EM PRODUÇÃO:
--   1. No Supabase Dashboard:
--        Authentication -> Third-Party Auth -> Add Provider -> Firebase
--        Firebase Project ID: sigre-7b309
--   2. Nas variáveis de ambiente (AI Studio Secrets / Cloudflare / .env):
--        VITE_SUPABASE_FIREBASE_AUTH=true
--      Exemplo de activação local / build:
--        VITE_SUPABASE_FIREBASE_AUTH=true npm run build
--   3. Garanta que 100% dos utilizadores iniciam sessão com JWT válido
--      (Firebase Auth) antes de executar este script, pois todo o acesso da
--      role `anon` às tabelas operacionais, RPCs mutáveis e buckets será revogado.
--   4. Execute primeiro em staging/pré-produção e valide:
--        - Login Professor / Director / DME
--        - Lançamento de notas (0..20) e bloqueio após submissão/homologação
--        - Envio de mensagens e anexos privados via Signed URLs
--        - Registo público (consulta mínima via RPC sigre_public_list_schools_for_signup)
--
-- O QUE ESTA MIGRATION BLINDA:
--   [1] Funções helper canónicas JWT (sigre_verified_uid, sigre_is_verified_admin,
--       sigre_current_user_record, sigre_current_school_id, sigre_current_role,
--       sigre_is_dme, sigre_is_school_leadership, sigre_is_teacher_assigned_to_turma)
--   [2] Revogação total de `anon` + RLS multi-escola real nas 41+ tabelas
--       (incluindo announcement_receipts e turma_disciplinas)
--   [3] Trigger anti-escalação em public.users + RPC sigre_approve_user_account
--   [4] Integridade académica (notas 0..20 sem NaN, índice único anti-duplicado,
--       imutabilidade de pautas submetidas/aprovadas/homologadas)
--   [5] Auditoria estritamente append-only (SELECT só DME, trigger anti-UPDATE/DELETE)
--   [6] Reconciliação relacional de chat_messages, remoção total de bypass
--       `sigre_chat_jwt_uid() IS NULL` e `WITH CHECK (TRUE)`, Notas 24h restritas
--   [7] Endurecimento de RPCs SECURITY DEFINER (sem parâmetro falsificável p_user_id)
--   [8] Buckets privados (`chat-media` e `sigre-uploads`) com RLS por pasta
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. UTILITÁRIOS BASE DE VALIDAÇÃO (mantém compatibilidade idempotente)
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
    AND pg_column_size(payload) <= 1048576
    AND (
      NOT (payload ? 'registrationData')
      OR jsonb_typeof(payload -> 'registrationData') <> 'object'
      OR NOT ((payload -> 'registrationData') ? 'registrationData')
    );
$$;

CREATE OR REPLACE FUNCTION public.sigre_valid_grade_range(val numeric)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  -- Em PostgreSQL, 'NaN'::numeric >= 0 é TRUE; bloqueio explícito contra NaN obrigatório
  SELECT val IS NULL
    OR (val <> 'NaN'::numeric AND val >= 0 AND val <= 20);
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

-- ----------------------------------------------------------------------------
-- 1. FUNÇÕES HELPER CANÓNICAS & IDENTIDADE JWT REAL
--    Compatíveis com UUID (Supabase GoTrue) e string UID (Firebase Third-Party Auth)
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

  -- Firebase Third-Party Auth usa `sub` (string não-UUID) ou `user_id`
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
      AND coalesce((auth.jwt() ->> 'email_verified')::boolean, false) = true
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

  -- Email verificado é obrigatório para reconhecimento de administrador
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

-- Unifica sigre_is_admin() para nunca aceitar emails não verificados
CREATE OR REPLACE FUNCTION public.sigre_is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.sigre_is_verified_admin();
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

-- Verifica se um identificador (UUID/sub Firebase ou id/user_id interno de public.users)
-- pertence efectivamente ao utilizador autenticado no JWT actual (sem falsificação).
CREATE OR REPLACE FUNCTION public.sigre_is_current_user_id(p_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.sigre_verified_uid() IS NOT NULL
    AND nullif(trim(coalesce(p_id, '')), '') IS NOT NULL
    AND (
      trim(p_id) = public.sigre_verified_uid()
      OR EXISTS (
        SELECT 1
        FROM public.sigre_current_user_record() r
        WHERE r.id = trim(p_id)
      )
      OR (
        to_regclass('public.users') IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM public.users u
          JOIN public.sigre_current_user_record() r ON r.id = u.id
          WHERE u.user_id = trim(p_id)
        )
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.sigre_current_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT r.role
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
      AND r.school_id IS NOT NULL
      AND r.role IN ('diretor', 'director', 'subdiretor', 'subdirector', 'secretaria', 'secretario_escolar')
  );
$$;

CREATE OR REPLACE FUNCTION public.sigre_is_school_director()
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
      AND r.school_id IS NOT NULL
      AND r.role IN ('diretor', 'director', 'subdiretor', 'subdirector')
  );
$$;

-- Substitui matching inseguro por substring de `cargo_title` por verificação estrita de enums
CREATE OR REPLACE FUNCTION public.sigre_can_manage_school_structure_and_pautas(
  p_role text,
  p_school_role text DEFAULT NULL,
  p_cargo_title text DEFAULT NULL
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT
    lower(trim(coalesce(p_role, ''))) IN ('admin', 'admin_dme', 'diretor_municipal')
    OR lower(trim(coalesce(p_role, ''))) IN ('diretor', 'director', 'subdiretor', 'subdirector')
    OR lower(trim(coalesce(p_school_role, ''))) IN (
      'diretor_geral',
      'director_geral',
      'subdiretor_pedagogico',
      'subdirector_pedagogico',
      'subdiretor_administrativo',
      'subdirector_administrativo'
    );
$$;

CREATE OR REPLACE FUNCTION public.sigre_turma_school_id(p_turma_id text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_school_id text;
BEGIN
  IF coalesce(trim(p_turma_id), '') = '' OR to_regclass('public.turmas') IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT nullif(trim(coalesce(t.school_id, t.data ->> 'schoolId', t.data ->> 'school_id', '')), '')
  INTO v_school_id
  FROM public.turmas t
  WHERE t.id = p_turma_id
  LIMIT 1;
  RETURN v_school_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.sigre_is_teacher_assigned_to_turma(
  p_turma_id text,
  p_school_id text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := public.sigre_verified_uid();
  v_my_school text := public.sigre_current_school_id();
  v_my_role text := public.sigre_current_role();
  v_user_id text;
  v_turma_school text;
BEGIN
  IF v_uid IS NULL OR v_my_school IS NULL THEN
    RETURN FALSE;
  END IF;

  IF v_my_role NOT IN ('professor', 'docente', 'coordenador_pedagogico') THEN
    RETURN FALSE;
  END IF;

  SELECT r.id INTO v_user_id FROM public.sigre_current_user_record() r LIMIT 1;

  IF p_school_id IS NOT NULL AND p_school_id <> v_my_school THEN
    RETURN FALSE;
  END IF;

  IF coalesce(trim(p_turma_id), '') = '' OR to_regclass('public.turmas') IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT nullif(trim(coalesce(t.school_id, t.data ->> 'schoolId', '')), '')
  INTO v_turma_school
  FROM public.turmas t
  WHERE t.id = p_turma_id
    AND nullif(trim(coalesce(t.school_id, t.data ->> 'schoolId', '')), '') = v_my_school
    AND (
      coalesce(to_jsonb(t) ->> 'teacher_id', '') IN (v_uid, coalesce(v_user_id, ''))
      OR (
        jsonb_typeof(coalesce(to_jsonb(t) -> 'teacher_ids', '[]'::jsonb)) = 'array'
        AND (
          (to_jsonb(t) -> 'teacher_ids') ? v_uid
          OR (v_user_id IS NOT NULL AND (to_jsonb(t) -> 'teacher_ids') ? v_user_id)
        )
      )
      OR (
        jsonb_typeof(coalesce(t.data -> 'teacherIds', '[]'::jsonb)) = 'array'
        AND (
          (t.data -> 'teacherIds') ? v_uid
          OR (v_user_id IS NOT NULL AND (t.data -> 'teacherIds') ? v_user_id)
        )
      )
    )
  LIMIT 1;

  RETURN v_turma_school IS NOT NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.sigre_is_pauta_locked_for_turma(
  p_turma_id text,
  p_school_id text DEFAULT NULL,
  p_ano_lectivo text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF coalesce(trim(p_turma_id), '') = '' OR to_regclass('public.pautas_finais') IS NULL THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.pautas_finais pf
    WHERE pf.turma_id = p_turma_id
      AND (p_school_id IS NULL OR pf.school_id = p_school_id)
      AND (
        p_ano_lectivo IS NULL
        OR coalesce(pf.ano_lectivo, pf.data ->> 'anoLectivo', '') = p_ano_lectivo
      )
      AND lower(coalesce(pf.status, pf.data ->> 'status', '')) IN ('homologada', 'homologado', 'aprovada', 'selada', 'fechada')
  );
END;
$$;

-- Helper de leitura pública mínima de escolas para o formulário de registo (sem PII)
CREATE OR REPLACE FUNCTION public.sigre_public_list_schools_for_signup()
RETURNS TABLE (
  id text,
  name text,
  municipality text,
  codigo_sige text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    s.id,
    s.name,
    s.municipality,
    s.codigo_sige
  FROM public.schools s
  WHERE lower(coalesce(s.status, 'ativa')) NOT IN ('inativa', 'arquivada', 'removida')
  ORDER BY lower(coalesce(s.name, '')) ASC
  LIMIT 500;
$$;

-- ----------------------------------------------------------------------------
-- 2. REVOGAR `anon` EM TODO O SCHEMA `public` & APLICAR RLS MULTI-ESCOLA REAL
-- ----------------------------------------------------------------------------

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon;

-- Concede à role `anon` apenas a consulta pública mínima de escolas no ecrã de registo
GRANT EXECUTE ON FUNCTION public.sigre_public_list_schools_for_signup() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sigre_valid_id(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sigre_bounded_jsonb(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sigre_valid_grade_range(numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sigre_safe_school_payload(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sigre_verified_uid() TO authenticated;
GRANT EXECUTE ON FUNCTION public.sigre_verified_email() TO authenticated;
GRANT EXECUTE ON FUNCTION public.sigre_is_verified_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.sigre_is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.sigre_current_user_record() TO authenticated;
GRANT EXECUTE ON FUNCTION public.sigre_current_school_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.sigre_is_current_user_id(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sigre_current_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.sigre_is_dme() TO authenticated;
GRANT EXECUTE ON FUNCTION public.sigre_is_school_leadership() TO authenticated;
GRANT EXECUTE ON FUNCTION public.sigre_is_school_director() TO authenticated;
GRANT EXECUTE ON FUNCTION public.sigre_turma_school_id(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sigre_is_teacher_assigned_to_turma(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sigre_is_pauta_locked_for_turma(text, text, text) TO authenticated;

-- Sonda segura de saúde da ligação (sem PII) para distinguir falta de schema vs. falta de JWT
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
    'authenticated', public.sigre_verified_uid() IS NOT NULL,
    'auth_role', coalesce(auth.role(), 'anon'),
    'has_profile', CASE
      WHEN public.sigre_verified_uid() IS NULL THEN false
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

GRANT EXECUTE ON FUNCTION public.sigre_connection_health() TO anon, authenticated;

-- Helper interno para limpar todas as policies antigas de uma tabela
CREATE OR REPLACE FUNCTION public._sigre_drop_all_policies(p_schema text, p_table text)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = p_schema AND tablename = p_table
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I;', pol.policyname, p_schema, p_table);
  END LOOP;
END;
$$;

-- 2.1 Escolas (`public.schools`)
DO $$
BEGIN
  IF to_regclass('public.schools') IS NOT NULL THEN
    ALTER TABLE public.schools ENABLE ROW LEVEL SECURITY;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.schools TO authenticated;
    PERFORM public._sigre_drop_all_policies('public', 'schools');

    CREATE POLICY schools_select_scoped ON public.schools
      FOR SELECT TO authenticated
      USING (
        public.sigre_is_dme()
        OR id = public.sigre_current_school_id()
      );
    CREATE POLICY schools_insert_dme ON public.schools
      FOR INSERT TO authenticated
      WITH CHECK (
        public.sigre_is_dme()
        AND public.sigre_valid_id(id)
        AND public.sigre_safe_school_payload(data)
      );
    CREATE POLICY schools_update_scoped ON public.schools
      FOR UPDATE TO authenticated
      USING (
        public.sigre_is_dme()
        OR (public.sigre_is_school_director() AND id = public.sigre_current_school_id())
      )
      WITH CHECK (
        (
          public.sigre_is_dme()
          OR (public.sigre_is_school_director() AND id = public.sigre_current_school_id())
        )
        AND public.sigre_safe_school_payload(data)
      );
    CREATE POLICY schools_delete_dme ON public.schools
      FOR DELETE TO authenticated
      USING (public.sigre_is_dme());
  END IF;
END $$;

-- 2.2 Tabelas escolares com coluna `school_id` geridas por liderança da escola ou DME
DO $$
DECLARE
  tbl text;
  school_mgmt_tables text[] := ARRAY[
    'students', 'teachers', 'directors', 'staff', 'rooms', 'classes',
    'periodos', 'turmas', 'pautas_finais', 'mini_pautas_disciplinas',
    'efectividade', 'declaracao_servico', 'guias_ferias', 'guias_colocacao',
    'fichas_avaliacao', 'cadastro_docente', 'student_attendance',
    'teacher_attendance', 'attendance_notes', 'announcements',
    'announcement_receipts', 'quick_requests', 'homologacoes',
    'notificacoes_operacionais'
  ];
BEGIN
  FOREACH tbl IN ARRAY school_mgmt_tables
  LOOP
    IF to_regclass('public.' || tbl) IS NULL THEN
      CONTINUE;
    END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated;', tbl);
    PERFORM public._sigre_drop_all_policies('public', tbl);

    IF tbl IN ('announcements') THEN
      -- Comunicados municipais (school_id NULL) são visíveis a todos os autenticados
      EXECUTE format($p$
        CREATE POLICY %I ON public.%I
          FOR SELECT TO authenticated
          USING (
            public.sigre_is_dme()
            OR school_id IS NULL
            OR school_id = public.sigre_current_school_id()
          );
      $p$, tbl || '_select_scoped', tbl);
    ELSIF tbl IN ('quick_requests') THEN
      EXECUTE format($p$
        CREATE POLICY %I ON public.%I
          FOR SELECT TO authenticated
          USING (
            public.sigre_is_dme()
            OR school_id = public.sigre_current_school_id()
            OR target_school_id = public.sigre_current_school_id()
            OR coalesce(data ->> 'requesterId', '') = public.sigre_verified_uid()
          );
      $p$, tbl || '_select_scoped', tbl);
    ELSE
      EXECUTE format($p$
        CREATE POLICY %I ON public.%I
          FOR SELECT TO authenticated
          USING (
            public.sigre_is_dme()
            OR school_id = public.sigre_current_school_id()
          );
      $p$, tbl || '_select_scoped', tbl);
    END IF;

    IF tbl IN ('quick_requests') THEN
      EXECUTE format($p$
        CREATE POLICY %I ON public.%I
          FOR INSERT TO authenticated
          WITH CHECK (
            public.sigre_is_dme()
            OR (
              public.sigre_is_school_leadership()
              AND (school_id = public.sigre_current_school_id() OR target_school_id = public.sigre_current_school_id())
            )
            OR (
              public.sigre_verified_uid() IS NOT NULL
              AND coalesce(data ->> 'requesterId', '') = public.sigre_verified_uid()
            )
          );
      $p$, tbl || '_insert_scoped', tbl);
    ELSIF tbl IN ('announcement_receipts') THEN
      EXECUTE format($p$
        CREATE POLICY %I ON public.%I
          FOR INSERT TO authenticated
          WITH CHECK (
            public.sigre_is_dme()
            OR (
              public.sigre_is_school_leadership()
              AND school_id = public.sigre_current_school_id()
            )
          );
      $p$, tbl || '_insert_scoped', tbl);
    ELSE
      EXECUTE format($p$
        CREATE POLICY %I ON public.%I
          FOR INSERT TO authenticated
          WITH CHECK (
            public.sigre_is_dme()
            OR (
              public.sigre_is_school_leadership()
              AND school_id = public.sigre_current_school_id()
            )
          );
      $p$, tbl || '_insert_scoped', tbl);
    END IF;

    EXECUTE format($p$
      CREATE POLICY %I ON public.%I
        FOR UPDATE TO authenticated
        USING (
          public.sigre_is_dme()
          OR (
            public.sigre_is_school_leadership()
            AND school_id = public.sigre_current_school_id()
          )
        )
        WITH CHECK (
          public.sigre_is_dme()
          OR (
            public.sigre_is_school_leadership()
            AND school_id = public.sigre_current_school_id()
          )
        );
    $p$, tbl || '_update_scoped', tbl);

    IF tbl = 'announcement_receipts' THEN
      EXECUTE format('REVOKE DELETE, TRUNCATE ON TABLE public.%I FROM authenticated;', tbl);
    ELSE
      EXECUTE format($p$
        CREATE POLICY %I ON public.%I
          FOR DELETE TO authenticated
          USING (
            public.sigre_is_dme()
            OR (
              public.sigre_is_school_director()
              AND school_id = public.sigre_current_school_id()
            )
          );
      $p$, tbl || '_delete_scoped', tbl);
    END IF;
  END LOOP;
END $$;

-- 2.3 Tabelas académicas onde docentes lançam/actualizam nas SUAS turmas enquanto desbloqueadas
ALTER TABLE IF EXISTS public.mini_pautas_trimestrais
  ADD COLUMN IF NOT EXISTS turma_id text;

DO $$
DECLARE
  tbl text;
  teacher_write_tables text[] := ARRAY['notas_alunos', 'mini_pautas_trimestrais', 'grades', 'attendance'];
BEGIN
  FOREACH tbl IN ARRAY teacher_write_tables
  LOOP
    IF to_regclass('public.' || tbl) IS NULL THEN
      CONTINUE;
    END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated;', tbl);
    PERFORM public._sigre_drop_all_policies('public', tbl);

    EXECUTE format($p$
      CREATE POLICY %I ON public.%I
        FOR SELECT TO authenticated
        USING (
          public.sigre_is_dme()
          OR school_id = public.sigre_current_school_id()
        );
    $p$, tbl || '_select_scoped', tbl);

    EXECUTE format($p$
      CREATE POLICY %I ON public.%I
        FOR INSERT TO authenticated
        WITH CHECK (
          public.sigre_is_dme()
          OR (
            public.sigre_is_school_leadership()
            AND school_id = public.sigre_current_school_id()
          )
          OR (
            school_id = public.sigre_current_school_id()
            AND public.sigre_is_teacher_assigned_to_turma(turma_id, school_id)
            AND NOT public.sigre_is_pauta_locked_for_turma(turma_id, school_id, NULL)
          )
        );
    $p$, tbl || '_insert_scoped', tbl);

    EXECUTE format($p$
      CREATE POLICY %I ON public.%I
        FOR UPDATE TO authenticated
        USING (
          public.sigre_is_dme()
          OR (
            public.sigre_is_school_leadership()
            AND school_id = public.sigre_current_school_id()
          )
          OR (
            school_id = public.sigre_current_school_id()
            AND public.sigre_is_teacher_assigned_to_turma(turma_id, school_id)
            AND NOT public.sigre_is_pauta_locked_for_turma(turma_id, school_id, NULL)
          )
        )
        WITH CHECK (
          public.sigre_is_dme()
          OR (
            public.sigre_is_school_leadership()
            AND school_id = public.sigre_current_school_id()
          )
          OR (
            school_id = public.sigre_current_school_id()
            AND public.sigre_is_teacher_assigned_to_turma(turma_id, school_id)
            AND NOT public.sigre_is_pauta_locked_for_turma(turma_id, school_id, NULL)
          )
        );
    $p$, tbl || '_update_scoped', tbl);

    EXECUTE format($p$
      CREATE POLICY %I ON public.%I
        FOR DELETE TO authenticated
        USING (
          public.sigre_is_dme()
          OR (
            public.sigre_is_school_director()
            AND school_id = public.sigre_current_school_id()
          )
        );
    $p$, tbl || '_delete_scoped', tbl);
  END LOOP;
END $$;

-- 2.4 `public.turma_disciplinas` (isolada via escola da `turma_id`) & `public.disciplinas`
DO $$
BEGIN
  IF to_regclass('public.disciplinas') IS NOT NULL THEN
    ALTER TABLE public.disciplinas ENABLE ROW LEVEL SECURITY;
    GRANT SELECT ON TABLE public.disciplinas TO authenticated;
    PERFORM public._sigre_drop_all_policies('public', 'disciplinas');
    CREATE POLICY disciplinas_select_auth ON public.disciplinas
      FOR SELECT TO authenticated
      USING (public.sigre_verified_uid() IS NOT NULL);
    CREATE POLICY disciplinas_write_dme ON public.disciplinas
      FOR ALL TO authenticated
      USING (public.sigre_is_dme())
      WITH CHECK (public.sigre_is_dme());
  END IF;

  IF to_regclass('public.turma_disciplinas') IS NOT NULL THEN
    ALTER TABLE public.turma_disciplinas ENABLE ROW LEVEL SECURITY;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.turma_disciplinas TO authenticated;
    PERFORM public._sigre_drop_all_policies('public', 'turma_disciplinas');
    CREATE POLICY turma_disciplinas_select_scoped ON public.turma_disciplinas
      FOR SELECT TO authenticated
      USING (
        public.sigre_is_dme()
        OR public.sigre_turma_school_id(turma_id) = public.sigre_current_school_id()
      );
    CREATE POLICY turma_disciplinas_write_scoped ON public.turma_disciplinas
      FOR ALL TO authenticated
      USING (
        public.sigre_is_dme()
        OR (
          public.sigre_is_school_leadership()
          AND public.sigre_turma_school_id(turma_id) = public.sigre_current_school_id()
        )
      )
      WITH CHECK (
        public.sigre_is_dme()
        OR (
          public.sigre_is_school_leadership()
          AND public.sigre_turma_school_id(turma_id) = public.sigre_current_school_id()
        )
      );
  END IF;
END $$;

-- 2.5 `public.applications` (candidaturas: próprio utilizador, liderança da escola ou DME)
DO $$
BEGIN
  IF to_regclass('public.applications') IS NOT NULL THEN
    ALTER TABLE public.applications ENABLE ROW LEVEL SECURITY;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.applications TO authenticated;
    PERFORM public._sigre_drop_all_policies('public', 'applications');

    CREATE POLICY applications_select_scoped ON public.applications
      FOR SELECT TO authenticated
      USING (
        public.sigre_is_dme()
        OR (
          public.sigre_is_school_leadership()
          AND school_id = public.sigre_current_school_id()
        )
        OR user_id = public.sigre_verified_uid()
        OR (
          public.sigre_verified_email() IS NOT NULL
          AND lower(coalesce(email, '')) = public.sigre_verified_email()
        )
      );
    CREATE POLICY applications_insert_self_pending ON public.applications
      FOR INSERT TO authenticated
      WITH CHECK (
        public.sigre_valid_id(id)
        AND (
          public.sigre_is_dme()
          OR (
            coalesce(lower(status), 'pendente') = 'pendente'
            AND (
              user_id = public.sigre_verified_uid()
              OR (
                public.sigre_verified_email() IS NOT NULL
                AND lower(coalesce(email, '')) = public.sigre_verified_email()
              )
            )
          )
        )
      );
    CREATE POLICY applications_update_scoped ON public.applications
      FOR UPDATE TO authenticated
      USING (
        public.sigre_is_dme()
        OR (
          public.sigre_is_school_director()
          AND school_id = public.sigre_current_school_id()
        )
      )
      WITH CHECK (
        public.sigre_is_dme()
        OR (
          public.sigre_is_school_director()
          AND school_id = public.sigre_current_school_id()
        )
      );
    CREATE POLICY applications_delete_dme ON public.applications
      FOR DELETE TO authenticated
      USING (public.sigre_is_dme());
  END IF;
END $$;

-- 2.6 Tabelas exclusivamente DME / Admin (`admins`, `dme_staff`, `stats`, `system_health`, `backups`, `rag_documents`, `tombstones`)
DO $$
DECLARE
  tbl text;
  dme_only_tables text[] := ARRAY['admins', 'dme_staff', 'backups', 'system_health', 'stats', 'rag_documents', 'tombstones'];
BEGIN
  FOREACH tbl IN ARRAY dme_only_tables
  LOOP
    IF to_regclass('public.' || tbl) IS NULL THEN
      CONTINUE;
    END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    PERFORM public._sigre_drop_all_policies('public', tbl);

    IF tbl = 'admins' THEN
      EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.admins TO authenticated;';
      CREATE POLICY admins_all_verified_admin ON public.admins
        FOR ALL TO authenticated
        USING (public.sigre_is_verified_admin())
        WITH CHECK (public.sigre_is_verified_admin() AND public.sigre_valid_id(id));
    ELSIF tbl = 'backups' THEN
      EXECUTE 'GRANT SELECT, INSERT ON TABLE public.backups TO authenticated;';
      EXECUTE 'REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.backups FROM authenticated;';
      CREATE POLICY backups_select_dme ON public.backups
        FOR SELECT TO authenticated
        USING (public.sigre_is_dme());
      CREATE POLICY backups_insert_dme ON public.backups
        FOR INSERT TO authenticated
        WITH CHECK (public.sigre_is_dme() AND public.sigre_valid_id(id) AND public.sigre_bounded_jsonb(data));
    ELSIF tbl IN ('stats', 'system_health') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE public.%I TO authenticated;', tbl);
      EXECUTE format('REVOKE DELETE, TRUNCATE ON TABLE public.%I FROM authenticated;', tbl);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.sigre_verified_uid() IS NOT NULL);', tbl || '_select_auth', tbl);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (public.sigre_is_dme());', tbl || '_insert_dme', tbl);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (public.sigre_is_dme()) WITH CHECK (public.sigre_is_dme());', tbl || '_update_dme', tbl);
    ELSIF tbl = 'rag_documents' THEN
      EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.rag_documents TO authenticated;';
      CREATE POLICY rag_select_auth ON public.rag_documents
        FOR SELECT TO authenticated
        USING (public.sigre_verified_uid() IS NOT NULL);
      CREATE POLICY rag_write_dme ON public.rag_documents
        FOR ALL TO authenticated
        USING (public.sigre_is_dme())
        WITH CHECK (public.sigre_is_dme() AND public.sigre_valid_id(id));
    ELSE
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated;', tbl);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.sigre_is_dme());', tbl || '_select_dme', tbl);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (public.sigre_is_dme());', tbl || '_insert_dme', tbl);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (public.sigre_is_dme()) WITH CHECK (public.sigre_is_dme());', tbl || '_update_dme', tbl);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (public.sigre_is_dme());', tbl || '_delete_dme', tbl);
    END IF;
  END LOOP;
END $$;

-- 2.7 Tabelas de reuniões e canal legado (`meetings`, `meeting_participants`, `meeting_signals`, `meeting_chat`, `chat_channels`)
DO $$
DECLARE
  tbl text;
  collab_tables text[] := ARRAY['meetings', 'meeting_participants', 'meeting_signals', 'meeting_chat', 'chat_channels'];
BEGIN
  FOREACH tbl IN ARRAY collab_tables
  LOOP
    IF to_regclass('public.' || tbl) IS NULL THEN
      CONTINUE;
    END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated;', tbl);
    PERFORM public._sigre_drop_all_policies('public', tbl);

    EXECUTE format($p$
      CREATE POLICY %I ON public.%I
        FOR SELECT TO authenticated
        USING (public.sigre_verified_uid() IS NOT NULL);
    $p$, tbl || '_select_auth', tbl);
    EXECUTE format($p$
      CREATE POLICY %I ON public.%I
        FOR INSERT TO authenticated
        WITH CHECK (public.sigre_verified_uid() IS NOT NULL AND public.sigre_valid_id(id) AND public.sigre_bounded_jsonb(data));
    $p$, tbl || '_insert_auth', tbl);
    EXECUTE format($p$
      CREATE POLICY %I ON public.%I
        FOR UPDATE TO authenticated
        USING (public.sigre_is_dme() OR coalesce(data ->> 'hostId', data ->> 'senderId', '') = public.sigre_verified_uid())
        WITH CHECK (public.sigre_is_dme() OR coalesce(data ->> 'hostId', data ->> 'senderId', '') = public.sigre_verified_uid());
    $p$, tbl || '_update_owner', tbl);
    EXECUTE format($p$
      CREATE POLICY %I ON public.%I
        FOR DELETE TO authenticated
        USING (public.sigre_is_dme() OR coalesce(data ->> 'hostId', data ->> 'senderId', '') = public.sigre_verified_uid());
    $p$, tbl || '_delete_owner', tbl);
  END LOOP;
END $$;

-- 2.8 `public.users` — Protecção de Privilégios, RLS & Trigger Anti-Escalação
DO $$
BEGIN
  IF to_regclass('public.users') IS NOT NULL THEN
    ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.users TO authenticated;
    PERFORM public._sigre_drop_all_policies('public', 'users');

    CREATE POLICY users_select_scoped ON public.users
      FOR SELECT TO authenticated
      USING (
        public.sigre_is_dme()
        OR id = public.sigre_verified_uid()
        OR user_id = public.sigre_verified_uid()
        OR auth_uid::text = public.sigre_verified_uid()
        OR (
          public.sigre_verified_email() IS NOT NULL
          AND lower(coalesce(email, '')) = public.sigre_verified_email()
        )
        OR (
          public.sigre_is_school_leadership()
          AND school_id = public.sigre_current_school_id()
        )
      );

    CREATE POLICY users_insert_self_pending ON public.users
      FOR INSERT TO authenticated
      WITH CHECK (
        public.sigre_is_dme()
        OR (
          (id = public.sigre_verified_uid() OR auth_uid::text = public.sigre_verified_uid())
          AND coalesce(lower(status), 'pendente') = 'pendente'
          AND coalesce(account_validated, false) = false
          AND coalesce(lower(role), 'professor') NOT IN ('admin', 'admin_dme', 'dme', 'diretor_municipal', 'admin_sistema')
        )
      );

    CREATE POLICY users_update_self_or_dme ON public.users
      FOR UPDATE TO authenticated
      USING (
        public.sigre_is_dme()
        OR id = public.sigre_verified_uid()
        OR auth_uid::text = public.sigre_verified_uid()
      )
      WITH CHECK (
        public.sigre_is_dme()
        OR id = public.sigre_verified_uid()
        OR auth_uid::text = public.sigre_verified_uid()
      );

    CREATE POLICY users_delete_dme ON public.users
      FOR DELETE TO authenticated
      USING (public.sigre_is_dme());
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.sigre_protect_users_privileges()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_in_approval_rpc boolean :=
    coalesce(current_setting('sigre.approval_rpc', true), '') = 'on'
    AND current_user NOT IN ('anon', 'authenticated');
BEGIN
  IF auth.role() = 'service_role' OR public.sigre_is_dme() OR v_in_approval_rpc THEN
    RETURN NEW;
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role
     OR NEW.scope IS DISTINCT FROM OLD.scope
     OR NEW.school_id IS DISTINCT FROM OLD.school_id
     OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.account_validated IS DISTINCT FROM OLD.account_validated
  THEN
    RAISE EXCEPTION 'ALTERACAO_PRIVILEGIO_NEGADA: Apenas a DME ou o Director (via RPC sigre_approve_user_account) podem alterar cargo, escola ou estado de validação.';
  END IF;

  -- Permite upserts parciais que omitam chaves JSONB de privilégio, preservando os valores antigos;
  -- rejeita apenas tentativas explícitas de alterar qualquer uma dessas chaves.
  IF (NEW.data ? 'role' AND coalesce(NEW.data ->> 'role', '') IS DISTINCT FROM coalesce(OLD.data ->> 'role', ''))
     OR (NEW.data ? 'scope' AND coalesce(NEW.data ->> 'scope', '') IS DISTINCT FROM coalesce(OLD.data ->> 'scope', ''))
     OR (NEW.data ? 'schoolId' AND coalesce(NEW.data ->> 'schoolId', '') IS DISTINCT FROM coalesce(OLD.data ->> 'schoolId', ''))
     OR (NEW.data ? 'status' AND coalesce(NEW.data ->> 'status', '') IS DISTINCT FROM coalesce(OLD.data ->> 'status', ''))
     OR (NEW.data ? 'accountValidated' AND coalesce(NEW.data ->> 'accountValidated', '') IS DISTINCT FROM coalesce(OLD.data ->> 'accountValidated', ''))
  THEN
    RAISE EXCEPTION 'ALTERACAO_PRIVILEGIO_NEGADA: Apenas a DME ou o Director (via RPC sigre_approve_user_account) podem alterar cargo, escola ou estado de validação.';
  END IF;

  -- Re-injeta chaves JSONB omitidas para manter consistência entre colunas e JSONB
  IF OLD.data IS NOT NULL THEN
    IF NOT (NEW.data ? 'role') AND OLD.data ? 'role' THEN
      NEW.data := jsonb_set(coalesce(NEW.data, '{}'::jsonb), '{role}', OLD.data -> 'role', true);
    END IF;
    IF NOT (NEW.data ? 'scope') AND OLD.data ? 'scope' THEN
      NEW.data := jsonb_set(coalesce(NEW.data, '{}'::jsonb), '{scope}', OLD.data -> 'scope', true);
    END IF;
    IF NOT (NEW.data ? 'schoolId') AND OLD.data ? 'schoolId' THEN
      NEW.data := jsonb_set(coalesce(NEW.data, '{}'::jsonb), '{schoolId}', OLD.data -> 'schoolId', true);
    END IF;
    IF NOT (NEW.data ? 'status') AND OLD.data ? 'status' THEN
      NEW.data := jsonb_set(coalesce(NEW.data, '{}'::jsonb), '{status}', OLD.data -> 'status', true);
    END IF;
    IF NOT (NEW.data ? 'accountValidated') AND OLD.data ? 'accountValidated' THEN
      NEW.data := jsonb_set(coalesce(NEW.data, '{}'::jsonb), '{accountValidated}', OLD.data -> 'accountValidated', true);
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.users') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_protect_users ON public.users;
    CREATE TRIGGER trg_protect_users
      BEFORE UPDATE ON public.users
      FOR EACH ROW
      EXECUTE FUNCTION public.sigre_protect_users_privileges();
  END IF;
END $$;

-- 2.9 RPC SECURITY DEFINER de Aprovação / Rejeição de Contas (DME ou Director da mesma escola)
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
  v_caller_uid text := public.sigre_verified_uid();
  v_is_dme boolean := public.sigre_is_dme();
  v_is_dir boolean := public.sigre_is_school_director();
  v_caller_school text := public.sigre_current_school_id();
  v_target public.users%ROWTYPE;
  v_norm_decision text := lower(trim(coalesce(p_decision, '')));
  v_next_status text;
  v_next_role text;
  v_validated boolean;
BEGIN
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'NAO_AUTENTICADO: Sessão JWT válida obrigatória.';
  END IF;

  IF NOT v_is_dme AND NOT v_is_dir THEN
    RAISE EXCEPTION 'ACESSO_NEGADO: Apenas a DME ou a Direcção Escolar podem aprovar ou rejeitar contas.';
  END IF;

  IF v_norm_decision NOT IN ('aprovado', 'homologado', 'rejeitado', 'indeferido') THEN
    RAISE EXCEPTION 'DECISAO_INVALIDA: Utilize aprovado, homologado, rejeitado ou indeferido.';
  END IF;

  SELECT * INTO v_target
  FROM public.users
  WHERE id = p_target_user_id OR user_id = p_target_user_id
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'UTILIZADOR_NAO_ENCONTRADO: Conta alvo inexistente.';
  END IF;

  IF NOT v_is_dme THEN
    IF v_caller_school IS NULL OR coalesce(v_target.school_id, '') <> v_caller_school THEN
      RAISE EXCEPTION 'ISOLAMENTO_MULTI_ESCOLA: O Director apenas pode gerir contas da sua própria unidade escolar.';
    END IF;
    IF lower(coalesce(v_target.role, '')) IN ('admin', 'admin_dme', 'dme', 'diretor_municipal', 'admin_sistema', 'diretor', 'director') THEN
      RAISE EXCEPTION 'PRIVILEGIO_INSUFICIENTE: Apenas a DME pode aprovar ou rejeitar Directores ou contas DME.';
    END IF;
  END IF;

  v_next_status := CASE
    WHEN v_norm_decision IN ('aprovado', 'homologado') THEN 'aprovado'
    ELSE 'rejeitado'
  END;
  v_validated := v_next_status = 'aprovado';

  v_next_role := coalesce(nullif(lower(trim(coalesce(p_role, ''))), ''), lower(coalesce(v_target.role, 'professor')));
  IF NOT v_is_dme AND v_next_role NOT IN ('professor', 'docente', 'secretario_escolar', 'secretaria', 'school_staff', 'aluno', 'estudante') THEN
    RAISE EXCEPTION 'CARGO_NAO_PERMITIDO: O Director não pode atribuir o cargo %.', v_next_role;
  END IF;

  -- Activa flag local de transacção reconhecida apenas dentro do contexto SECURITY DEFINER
  PERFORM set_config('sigre.approval_rpc', 'on', true);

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

  IF to_regclass('public.audit_logs') IS NOT NULL THEN
    INSERT INTO public.audit_logs (id, action, severity, actor_id, actor_role, target_id, target_type, timestamp, updated_at, sync_source, data)
    VALUES (
      'aud_' || gen_random_uuid()::text,
      'user_account_' || v_next_status,
      'SECURITY',
      v_caller_uid,
      CASE WHEN v_is_dme THEN 'dme' ELSE 'diretor' END,
      v_target.id,
      'user',
      now(),
      now(),
      'supabase',
      jsonb_build_object(
        'decision', v_next_status,
        'assignedRole', v_next_role,
        'schoolId', v_target.school_id
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'user_id', v_target.id,
    'status', v_next_status,
    'role', v_next_role,
    'account_validated', v_validated
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.sigre_approve_user_account(text, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.sigre_approve_user_account(text, text, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. INTEGRIDADE ACADÉMICA & AUDITORIA APPEND-ONLY
-- ----------------------------------------------------------------------------

-- 3.0 Reconciliação defensiva de colunas necessárias (evita 42703 se migrations antigas tiverem sido omitidas)
DO $$
BEGIN
  IF to_regclass('public.students') IS NOT NULL THEN
    ALTER TABLE public.students
      ADD COLUMN IF NOT EXISTS turma_id text,
      ADD COLUMN IF NOT EXISTS sala_id text,
      ADD COLUMN IF NOT EXISTS estado_matricula text NOT NULL DEFAULT 'activa';
  END IF;

  IF to_regclass('public.turmas') IS NOT NULL THEN
    ALTER TABLE public.turmas
      ADD COLUMN IF NOT EXISTS capacidade integer,
      ADD COLUMN IF NOT EXISTS capacidade_maxima integer NOT NULL DEFAULT 45,
      ADD COLUMN IF NOT EXISTS teacher_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS sala_id text,
      ADD COLUMN IF NOT EXISTS sala text,
      ADD COLUMN IF NOT EXISTS designacao text,
      ADD COLUMN IF NOT EXISTS nome text;
  END IF;

  IF to_regclass('public.notas_alunos') IS NOT NULL THEN
    ALTER TABLE public.notas_alunos
      ADD COLUMN IF NOT EXISTS ano_lectivo text;
  END IF;

  IF to_regclass('public.pautas_finais') IS NOT NULL THEN
    ALTER TABLE public.pautas_finais
      ADD COLUMN IF NOT EXISTS ano_lectivo text;
  END IF;
END $$;

-- 3.1 Constraints legais angolanas (0..20 valores sem NaN) e unicidade em notas_alunos
DO $$
BEGIN
  IF to_regclass('public.notas_alunos') IS NOT NULL THEN
    -- Remove eventuais duplicados preservando o registo mais recente antes do UNIQUE INDEX
    WITH ranked AS (
      SELECT
        ctid,
        row_number() OVER (
          PARTITION BY student_id, turma_id, lower(disciplina), lower(trimestre), coalesce(ano_lectivo, '2026/2027')
          ORDER BY updated_at DESC NULLS LAST, updated_at_ms DESC NULLS LAST, id DESC
        ) AS rn
      FROM public.notas_alunos
      WHERE student_id IS NOT NULL
        AND turma_id IS NOT NULL
        AND disciplina IS NOT NULL
        AND trimestre IS NOT NULL
    )
    DELETE FROM public.notas_alunos n
    USING ranked r
    WHERE n.ctid = r.ctid AND r.rn > 1;

    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'chk_notas_alunos_escala_0_20'
        AND conrelid = 'public.notas_alunos'::regclass
    ) THEN
      ALTER TABLE public.notas_alunos
        ADD CONSTRAINT chk_notas_alunos_escala_0_20
        CHECK (
          public.sigre_valid_grade_range(mac)
          AND public.sigre_valid_grade_range(npt)
          AND public.sigre_valid_grade_range(mt)
          AND public.sigre_valid_grade_range(mfd)
        )
        NOT VALID;
    END IF;

    CREATE UNIQUE INDEX IF NOT EXISTS uq_notas_alunos_aluno_turma_disc_trim
      ON public.notas_alunos (
        student_id,
        turma_id,
        lower(disciplina),
        lower(trimestre),
        coalesce(ano_lectivo, '2026/2027')
      )
      WHERE student_id IS NOT NULL
        AND turma_id IS NOT NULL
        AND disciplina IS NOT NULL
        AND trimestre IS NOT NULL;
  END IF;
END $$;

-- 3.2 Trigger de Imutabilidade de Pautas Submetidas / Aprovadas / Homologadas
CREATE OR REPLACE FUNCTION public.sigre_guard_pauta_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_json jsonb := to_jsonb(OLD);
  v_old_estado text := lower(coalesce(
    v_old_json ->> 'estado',
    v_old_json -> 'data' ->> 'estado',
    v_old_json ->> 'status',
    v_old_json -> 'data' ->> 'status',
    ''
  ));
  v_turma_id text := nullif(trim(coalesce(v_old_json ->> 'turma_id', v_old_json -> 'data' ->> 'turmaId', '')), '');
  v_school_id text := nullif(trim(coalesce(v_old_json ->> 'school_id', v_old_json -> 'data' ->> 'schoolId', '')), '');
  v_ano text := nullif(trim(coalesce(v_old_json ->> 'ano_lectivo', v_old_json -> 'data' ->> 'anoLectivo', '')), '');
  v_is_privileged boolean := auth.role() = 'service_role' OR public.sigre_is_dme() OR public.sigre_is_school_director();
BEGIN
  IF v_is_privileged THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  IF v_old_estado IN ('submetida', 'aprovada', 'homologada', 'homologado', 'selada', 'fechada') THEN
    RAISE EXCEPTION 'PAUTA_BLOQUEADA: Não é permitido alterar ou apagar registos no estado "%". Solicite reabertura formal à Direcção.', v_old_estado;
  END IF;

  IF public.sigre_is_pauta_locked_for_turma(v_turma_id, v_school_id, v_ano) THEN
    RAISE EXCEPTION 'PAUTA_FINAL_HOMOLOGADA: A Pauta Final desta turma/ano encontra-se homologada. Alterações exigem reabertura formal pela Direcção.';
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.notas_alunos') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_guard_notas_immutability ON public.notas_alunos;
    CREATE TRIGGER trg_guard_notas_immutability
      BEFORE UPDATE OR DELETE ON public.notas_alunos
      FOR EACH ROW
      EXECUTE FUNCTION public.sigre_guard_pauta_immutability();
  END IF;

  IF to_regclass('public.mini_pautas_trimestrais') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_guard_mini_pautas_immutability ON public.mini_pautas_trimestrais;
    CREATE TRIGGER trg_guard_mini_pautas_immutability
      BEFORE UPDATE OR DELETE ON public.mini_pautas_trimestrais
      FOR EACH ROW
      EXECUTE FUNCTION public.sigre_guard_pauta_immutability();
  END IF;
END $$;

-- 3.3 Auditoria estritamente Append-Only (`public.audit_logs`)
CREATE OR REPLACE FUNCTION public.sigre_block_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'AUDIT_LOG_IMUTAVEL: Os registos de auditoria são estritamente append-only e não podem ser alterados nem eliminados.';
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.audit_logs') IS NOT NULL THEN
    ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
    GRANT SELECT, INSERT ON TABLE public.audit_logs TO authenticated;
    REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs FROM anon, authenticated;
    PERFORM public._sigre_drop_all_policies('public', 'audit_logs');

    CREATE POLICY audit_logs_select_dme ON public.audit_logs
      FOR SELECT TO authenticated
      USING (public.sigre_is_dme());

    CREATE POLICY audit_logs_insert_verified_actor ON public.audit_logs
      FOR INSERT TO authenticated
      WITH CHECK (
        auth.role() = 'authenticated'
        AND public.sigre_verified_uid() IS NOT NULL
        AND actor_id = public.sigre_verified_uid()::text
        AND public.sigre_valid_id(id)
        AND public.sigre_bounded_jsonb(data)
      );

    DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON public.audit_logs;
    CREATE TRIGGER trg_audit_logs_append_only
      BEFORE UPDATE OR DELETE ON public.audit_logs
      FOR EACH ROW
      EXECUTE FUNCTION public.sigre_block_audit_log_mutation();
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 4. BLINDAGEM DO CHAT INSTITUCIONAL, NOTAS 24H, RPCS & STORAGE PRIVADO
-- ----------------------------------------------------------------------------

-- 4.1 Reconciliar schema relacional completo de chat (sem perda de dados legados)
CREATE TABLE IF NOT EXISTS public.chat_conversations (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  type text NOT NULL DEFAULT 'direct' CHECK (type IN ('direct', 'support', 'broadcast')),
  school_id text,
  initiated_by_dme boolean NOT NULL DEFAULT false,
  title text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'archived')),
  created_by text,
  last_message_preview text,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.chat_participants (
  conversation_id text NOT NULL REFERENCES public.chat_conversations(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  role_snapshot text NOT NULL DEFAULT 'professor',
  display_name text,
  school_id text,
  school_name text,
  avatar_url text,
  unread_count integer NOT NULL DEFAULT 0 CHECK (unread_count >= 0),
  muted boolean NOT NULL DEFAULT false,
  last_read_at timestamptz,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.chat_messages (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  conversation_id text,
  sender_id text NOT NULL,
  sender_name text,
  sender_role text,
  reply_to_id text,
  content_type text NOT NULL DEFAULT 'text',
  body text NOT NULL DEFAULT '',
  media_url text,
  media_meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  reactions jsonb NOT NULL DEFAULT '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.chat_messages
  ADD COLUMN IF NOT EXISTS conversation_id text,
  ADD COLUMN IF NOT EXISTS sender_id text,
  ADD COLUMN IF NOT EXISTS sender_name text,
  ADD COLUMN IF NOT EXISTS sender_role text,
  ADD COLUMN IF NOT EXISTS reply_to_id text,
  ADD COLUMN IF NOT EXISTS content_type text NOT NULL DEFAULT 'text',
  ADD COLUMN IF NOT EXISTS body text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS media_url text,
  ADD COLUMN IF NOT EXISTS media_meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS reactions jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS read_at timestamptz,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_chat_messages_conv_created_lockdown
  ON public.chat_messages (conversation_id, created_at ASC);

CREATE TABLE IF NOT EXISTS public.chat_notes (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL,
  school_id text,
  author_name text,
  author_role text,
  avatar_url text,
  text text NOT NULL CHECK (char_length(btrim(text)) >= 1 AND char_length(text) <= 60),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Mantém sigre_chat_jwt_uid() estritamente vinculada a sigre_verified_uid()
CREATE OR REPLACE FUNCTION public.sigre_chat_jwt_uid()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.sigre_verified_uid();
$$;

CREATE OR REPLACE FUNCTION public.sigre_chat_is_participant(
  p_conversation_id text,
  p_user_id text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_conversation_id IS NOT NULL
    AND p_user_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.chat_participants cp
      WHERE cp.conversation_id = p_conversation_id
        AND cp.user_id = p_user_id
    );
$$;

-- 4.2 Policies estritas de Chat (ZERO `jwt_uid() IS NULL`, ZERO `WITH CHECK (TRUE)`)
ALTER TABLE public.chat_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_notes ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.chat_conversations,
  public.chat_participants,
  public.chat_messages,
  public.chat_notes
TO authenticated;

DO $$
BEGIN
  PERFORM public._sigre_drop_all_policies('public', 'chat_conversations');
  PERFORM public._sigre_drop_all_policies('public', 'chat_participants');
  PERFORM public._sigre_drop_all_policies('public', 'chat_messages');
  PERFORM public._sigre_drop_all_policies('public', 'chat_notes');
END $$;

CREATE POLICY chat_conversations_select_strict ON public.chat_conversations
  FOR SELECT TO authenticated
  USING (
    public.sigre_is_dme()
    OR type = 'broadcast'
    OR public.sigre_is_current_user_id(created_by)
    OR public.sigre_chat_is_participant(chat_conversations.id, public.sigre_verified_uid()::text)
    OR EXISTS (
      SELECT 1 FROM public.sigre_current_user_record() r
      WHERE public.sigre_chat_is_participant(chat_conversations.id, r.id)
    )
  );

CREATE POLICY chat_conversations_insert_strict ON public.chat_conversations
  FOR INSERT TO authenticated
  WITH CHECK (
    public.sigre_verified_uid() IS NOT NULL
    AND public.sigre_is_current_user_id(created_by)
    AND (type <> 'broadcast' OR public.sigre_is_dme())
    AND (NOT initiated_by_dme OR public.sigre_is_dme())
  );

CREATE POLICY chat_conversations_update_strict ON public.chat_conversations
  FOR UPDATE TO authenticated
  USING (
    public.sigre_is_dme()
    OR public.sigre_chat_is_participant(chat_conversations.id, public.sigre_verified_uid()::text)
    OR EXISTS (
      SELECT 1 FROM public.sigre_current_user_record() r
      WHERE public.sigre_chat_is_participant(chat_conversations.id, r.id)
    )
  )
  WITH CHECK (
    public.sigre_is_dme()
    OR (
      (
        public.sigre_chat_is_participant(chat_conversations.id, public.sigre_verified_uid()::text)
        OR EXISTS (
          SELECT 1 FROM public.sigre_current_user_record() r
          WHERE public.sigre_chat_is_participant(chat_conversations.id, r.id)
        )
      )
      AND (type <> 'broadcast' OR public.sigre_is_dme())
      AND (NOT initiated_by_dme OR public.sigre_is_dme())
    )
  );

CREATE POLICY chat_conversations_delete_dme ON public.chat_conversations
  FOR DELETE TO authenticated
  USING (public.sigre_is_dme());

CREATE POLICY chat_participants_select_strict ON public.chat_participants
  FOR SELECT TO authenticated
  USING (
    public.sigre_is_dme()
    OR public.sigre_is_current_user_id(user_id)
    OR public.sigre_chat_is_participant(chat_participants.conversation_id, public.sigre_verified_uid()::text)
    OR EXISTS (
      SELECT 1 FROM public.sigre_current_user_record() r
      WHERE public.sigre_chat_is_participant(chat_participants.conversation_id, r.id)
    )
  );

CREATE POLICY chat_participants_insert_strict ON public.chat_participants
  FOR INSERT TO authenticated
  WITH CHECK (
    public.sigre_is_dme()
    OR EXISTS (
      SELECT 1
      FROM public.chat_conversations c
      WHERE c.id = chat_participants.conversation_id
        AND (
          public.sigre_is_current_user_id(c.created_by)
          OR (c.type = 'support' AND public.sigre_is_current_user_id(chat_participants.user_id))
        )
    )
  );

CREATE POLICY chat_participants_update_self ON public.chat_participants
  FOR UPDATE TO authenticated
  USING (
    public.sigre_is_dme()
    OR public.sigre_is_current_user_id(user_id)
  )
  WITH CHECK (
    public.sigre_is_dme()
    OR public.sigre_is_current_user_id(user_id)
  );

CREATE POLICY chat_participants_delete_self_or_dme ON public.chat_participants
  FOR DELETE TO authenticated
  USING (
    public.sigre_is_dme()
    OR public.sigre_is_current_user_id(user_id)
  );

CREATE POLICY chat_messages_select_strict ON public.chat_messages
  FOR SELECT TO authenticated
  USING (
    public.sigre_is_dme()
    OR public.sigre_is_current_user_id(sender_id)
    OR public.sigre_chat_is_participant(chat_messages.conversation_id, public.sigre_verified_uid()::text)
    OR EXISTS (
      SELECT 1 FROM public.sigre_current_user_record() r
      WHERE public.sigre_chat_is_participant(chat_messages.conversation_id, r.id)
    )
    OR EXISTS (
      SELECT 1
      FROM public.chat_conversations c
      WHERE c.id = chat_messages.conversation_id AND c.type = 'broadcast'
    )
  );

CREATE POLICY chat_messages_insert_strict ON public.chat_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    public.sigre_verified_uid() IS NOT NULL
    AND public.sigre_is_current_user_id(sender_id)
    AND (
      public.sigre_is_dme()
      OR (
        (
          public.sigre_chat_is_participant(conversation_id, public.sigre_verified_uid()::text)
          OR EXISTS (
            SELECT 1 FROM public.sigre_current_user_record() r
            WHERE public.sigre_chat_is_participant(conversation_id, r.id)
          )
        )
        AND NOT EXISTS (
          SELECT 1
          FROM public.chat_conversations c
          WHERE c.id = chat_messages.conversation_id
            AND c.type = 'broadcast'
        )
      )
    )
  );

CREATE POLICY chat_messages_update_owner_or_dme ON public.chat_messages
  FOR UPDATE TO authenticated
  USING (
    public.sigre_is_current_user_id(sender_id)
    OR public.sigre_is_dme()
  )
  WITH CHECK (
    public.sigre_is_current_user_id(sender_id)
    OR public.sigre_is_dme()
  );

CREATE POLICY chat_messages_delete_owner_or_dme ON public.chat_messages
  FOR DELETE TO authenticated
  USING (
    public.sigre_is_current_user_id(sender_id)
    OR public.sigre_is_dme()
  );

CREATE POLICY chat_notes_select_strict ON public.chat_notes
  FOR SELECT TO authenticated
  USING (
    auth.role() = 'authenticated'
    AND expires_at > now()
    AND (
      public.sigre_is_dme()
      OR public.sigre_is_current_user_id(user_id)
      OR (school_id IS NOT NULL AND school_id = public.sigre_current_school_id())
    )
  );

CREATE POLICY chat_notes_insert_strict ON public.chat_notes
  FOR INSERT TO authenticated
  WITH CHECK (
    public.sigre_verified_uid() IS NOT NULL
    AND public.sigre_is_current_user_id(user_id)
    AND (public.sigre_is_dme() OR school_id IS NULL OR school_id = public.sigre_current_school_id())
    AND char_length(btrim(text)) BETWEEN 1 AND 60
  );

CREATE POLICY chat_notes_update_owner_or_dme ON public.chat_notes
  FOR UPDATE TO authenticated
  USING (
    public.sigre_is_current_user_id(user_id)
    OR public.sigre_is_dme()
  )
  WITH CHECK (
    public.sigre_is_current_user_id(user_id)
    OR public.sigre_is_dme()
  );

CREATE POLICY chat_notes_delete_owner_or_dme ON public.chat_notes
  FOR DELETE TO authenticated
  USING (
    public.sigre_is_current_user_id(user_id)
    OR public.sigre_is_dme()
  );

-- 4.3 Endurecer RPCs SECURITY DEFINER (derivar identidade EXCLUSIVAMENTE do JWT)

-- Remover assinaturas legadas com parâmetro falsificável p_user_id
DROP FUNCTION IF EXISTS public.sigre_chat_mark_conversation_read(text, text);
DROP FUNCTION IF EXISTS public.sigre_chat_toggle_reaction(text, text, text);

CREATE OR REPLACE FUNCTION public.sigre_chat_mark_conversation_read(
  p_conversation_id text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := public.sigre_verified_uid();
  v_is_member boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'NAO_AUTENTICADO: Sessão JWT válida obrigatória.';
  END IF;

  v_is_member := public.sigre_chat_is_participant(p_conversation_id, v_uid)
    OR EXISTS (
      SELECT 1 FROM public.sigre_current_user_record() r
      WHERE public.sigre_chat_is_participant(p_conversation_id, r.id)
    );

  IF NOT public.sigre_is_dme() AND NOT v_is_member THEN
    RAISE EXCEPTION 'ACESSO_NEGADO: Utilizador não pertence à conversa.';
  END IF;

  UPDATE public.chat_participants
  SET unread_count = 0, last_read_at = now()
  WHERE conversation_id = p_conversation_id
    AND public.sigre_is_current_user_id(user_id);

  UPDATE public.chat_messages
  SET read_at = coalesce(read_at, now()), updated_at = now()
  WHERE conversation_id = p_conversation_id
    AND NOT public.sigre_is_current_user_id(sender_id)
    AND read_at IS NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.sigre_chat_toggle_reaction(
  p_message_id text,
  p_emoji text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := public.sigre_verified_uid();
  v_conv_id text;
  v_reactions jsonb;
  v_current text;
  v_is_member boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'NAO_AUTENTICADO: Sessão JWT válida obrigatória.';
  END IF;

  IF coalesce(char_length(btrim(p_emoji)), 0) NOT BETWEEN 1 AND 12 THEN
    RAISE EXCEPTION 'EMOJI_INVALIDO';
  END IF;

  SELECT conversation_id, coalesce(reactions, '{}'::jsonb)
  INTO v_conv_id, v_reactions
  FROM public.chat_messages
  WHERE id = p_message_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN '{}'::jsonb;
  END IF;

  v_is_member := public.sigre_chat_is_participant(v_conv_id, v_uid)
    OR EXISTS (
      SELECT 1 FROM public.sigre_current_user_record() r
      WHERE public.sigre_chat_is_participant(v_conv_id, r.id)
    );

  IF NOT public.sigre_is_dme() AND NOT v_is_member THEN
    RAISE EXCEPTION 'ACESSO_NEGADO: Utilizador não pertence à conversa.';
  END IF;

  v_current := v_reactions ->> v_uid;
  IF v_current = p_emoji THEN
    v_reactions := v_reactions - v_uid;
  ELSE
    v_reactions := jsonb_set(v_reactions, ARRAY[v_uid], to_jsonb(p_emoji), true);
  END IF;

  UPDATE public.chat_messages
  SET reactions = v_reactions, updated_at = now()
  WHERE id = p_message_id;

  RETURN v_reactions;
END;
$$;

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
  v_uid text := public.sigre_verified_uid();
  v_is_dme boolean := public.sigre_is_dme();
  v_is_lead boolean := public.sigre_is_school_leadership();
  v_my_school text := public.sigre_current_school_id();
  v_turma public.turmas%ROWTYPE;
  v_room_nome text;
  v_active_count integer;
  v_limit integer;
  v_now timestamptz := now();
  v_now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  v_clean_payload jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'NAO_AUTENTICADO: Sessão JWT válida obrigatória.';
  END IF;

  IF NOT v_is_dme AND NOT v_is_lead THEN
    RAISE EXCEPTION 'ACESSO_NEGADO: Apenas a Direcção/Secretaria Escolar ou a DME podem efectuar matrículas.';
  END IF;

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

  IF NOT v_is_dme AND coalesce(v_turma.school_id, '') <> coalesce(v_my_school, '__none__') THEN
    RAISE EXCEPTION 'ISOLAMENTO_MULTI_ESCOLA: Não é permitido matricular alunos em turmas de outra unidade escolar.';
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

REVOKE EXECUTE ON FUNCTION public.sigre_chat_mark_conversation_read(text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.sigre_chat_toggle_reaction(text, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.matricular_aluno_com_limite(text, text, jsonb, boolean) FROM anon;
GRANT EXECUTE ON FUNCTION public.sigre_chat_mark_conversation_read(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sigre_chat_toggle_reaction(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.matricular_aluno_com_limite(text, text, jsonb, boolean) TO authenticated;

-- Endurecer RPC de estatísticas globais (apenas DME / service_role)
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
  IF auth.role() <> 'service_role' AND NOT public.sigre_is_dme() THEN
    RAISE EXCEPTION 'ACESSO_NEGADO: Apenas a DME pode actualizar estatísticas globais.' USING ERRCODE = '42501';
  END IF;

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

REVOKE ALL ON FUNCTION public.sigre_increment_dashboard_stats(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sigre_increment_dashboard_stats(jsonb) TO authenticated;

-- Garantir RPC get_sigre_badge_counts() idempotente e escopada por escola/DME
CREATE OR REPLACE FUNCTION public.get_sigre_badge_counts()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_dme boolean := public.sigre_is_dme();
  v_school text := public.sigre_current_school_id();
  v_escolas bigint := 0;
  v_directores bigint := 0;
  v_professores bigint := 0;
  v_alunos bigint := 0;
  v_homolog bigint := 0;
  v_servicos bigint := 0;
BEGIN
  IF public.sigre_verified_uid() IS NULL THEN
    RAISE EXCEPTION 'NAO_AUTENTICADO: Sessão JWT válida obrigatória.' USING ERRCODE = '42501';
  END IF;

  IF to_regclass('public.schools') IS NOT NULL THEN
    SELECT count(*) INTO v_escolas
    FROM public.schools s
    WHERE (v_is_dme OR s.id = v_school)
      AND lower(coalesce(s.status, 'ativa')) NOT IN ('inativa', 'arquivada', 'removida');
  END IF;

  IF to_regclass('public.directors') IS NOT NULL THEN
    SELECT count(*) INTO v_directores
    FROM public.directors d
    WHERE (v_is_dme OR d.school_id = v_school)
      AND lower(coalesce(d.status, 'ativo')) NOT IN ('inativo', 'rejeitado', 'arquivado');
  END IF;

  IF to_regclass('public.teachers') IS NOT NULL THEN
    SELECT count(*) INTO v_professores
    FROM public.teachers t
    WHERE (v_is_dme OR t.school_id = v_school)
      AND lower(coalesce(t.status, 'ativo')) NOT IN ('inativo', 'rejeitado', 'arquivado');
  END IF;

  IF to_regclass('public.students') IS NOT NULL THEN
    SELECT count(*) INTO v_alunos
    FROM public.students st
    WHERE (v_is_dme OR st.school_id = v_school)
      AND lower(coalesce(st.estado_matricula, st.status, 'activa')) NOT IN ('transferido', 'transferida', 'desistente', 'inativo', 'inativa', 'cancelado', 'cancelada');
  END IF;

  IF to_regclass('public.applications') IS NOT NULL THEN
    SELECT count(*) INTO v_homolog
    FROM public.applications a
    WHERE (v_is_dme OR a.school_id = v_school)
      AND lower(coalesce(a.status, a.data ->> 'status', '')) IN ('pendente', 'pending', 'em_analise', 'indefinido');
  END IF;

  IF to_regclass('public.quick_requests') IS NOT NULL THEN
    SELECT count(*) INTO v_servicos
    FROM public.quick_requests q
    WHERE (v_is_dme OR q.school_id = v_school)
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

REVOKE ALL ON FUNCTION public.get_sigre_badge_counts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_sigre_badge_counts() TO authenticated;

-- 4.4 Buckets privados (`chat-media` e `sigre-uploads`) & RLS por pasta em `storage.objects`
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'chat-media',
    'chat-media',
    false,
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
  ),
  (
    'sigre-uploads',
    'sigre-uploads',
    false,
    10485760,
    ARRAY[
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    ]
  )
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DO $$
BEGIN
  DROP POLICY IF EXISTS "sigre_chat_media_read" ON storage.objects;
  DROP POLICY IF EXISTS "sigre_chat_media_upload" ON storage.objects;
  DROP POLICY IF EXISTS "sigre_chat_media_delete" ON storage.objects;
  DROP POLICY IF EXISTS "sigre_chat_media_read_strict" ON storage.objects;
  DROP POLICY IF EXISTS "sigre_chat_media_upload_strict" ON storage.objects;
  DROP POLICY IF EXISTS "sigre_chat_media_delete_strict" ON storage.objects;
  DROP POLICY IF EXISTS "sigre_uploads_read_strict" ON storage.objects;
  DROP POLICY IF EXISTS "sigre_uploads_upload_strict" ON storage.objects;
  DROP POLICY IF EXISTS "sigre_uploads_delete_strict" ON storage.objects;
END $$;

CREATE POLICY "sigre_chat_media_read_strict"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'chat-media'
    AND auth.role() = 'authenticated'
    AND cardinality(storage.foldername(name)) >= 1
    AND (
      public.sigre_is_dme()
      OR public.sigre_chat_is_participant((storage.foldername(name))[1], public.sigre_verified_uid()::text)
      OR EXISTS (
        SELECT 1 FROM public.sigre_current_user_record() r
        WHERE public.sigre_chat_is_participant((storage.foldername(name))[1], r.id)
      )
    )
  );

CREATE POLICY "sigre_chat_media_upload_strict"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'chat-media'
    AND auth.role() = 'authenticated'
    AND cardinality(storage.foldername(name)) >= 1
    AND (
      public.sigre_is_dme()
      OR public.sigre_chat_is_participant((storage.foldername(name))[1], public.sigre_verified_uid()::text)
      OR EXISTS (
        SELECT 1 FROM public.sigre_current_user_record() r
        WHERE public.sigre_chat_is_participant((storage.foldername(name))[1], r.id)
      )
    )
  );

CREATE POLICY "sigre_chat_media_delete_strict"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'chat-media'
    AND auth.role() = 'authenticated'
    AND (
      public.sigre_is_dme()
      OR owner::text = public.sigre_verified_uid()::text
    )
  );

CREATE POLICY "sigre_uploads_read_strict"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'sigre-uploads'
    AND auth.role() = 'authenticated'
    AND cardinality(storage.foldername(name)) >= 1
    AND (
      public.sigre_is_dme()
      OR (storage.foldername(name))[1] = public.sigre_current_school_id()
    )
  );

CREATE POLICY "sigre_uploads_upload_strict"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'sigre-uploads'
    AND auth.role() = 'authenticated'
    AND cardinality(storage.foldername(name)) >= 1
    AND (
      public.sigre_is_dme()
      OR (
        public.sigre_is_school_leadership()
        AND (storage.foldername(name))[1] = public.sigre_current_school_id()
      )
    )
  );

CREATE POLICY "sigre_uploads_delete_strict"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'sigre-uploads'
    AND auth.role() = 'authenticated'
    AND (
      public.sigre_is_dme()
      OR (
        public.sigre_is_school_director()
        AND (storage.foldername(name))[1] = public.sigre_current_school_id()
      )
    )
  );

-- Remove função utilitária interna após uso
DROP FUNCTION IF EXISTS public._sigre_drop_all_policies(text, text);

NOTIFY pgrst, 'reload schema';
