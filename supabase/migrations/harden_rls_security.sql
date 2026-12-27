-- ============================================================================
-- SIGRE Angola (Município de Quêssua) — Endurecimento de Segurança RLS (Supabase)
-- Ficheiro: supabase/migrations/harden_rls_security.sql
--
-- Seguro para executar em DUAS FASES (sem quebrar o sistema em produção):
--   FASE A (activa agora): endurece tabelas sensíveis/imutáveis e aplica
--     validações estritas de payload em `applications`, `schools` e `admins`
--     SEM exigir sessão Supabase Auth (compatível com o login atual).
--   FASE B (comentada no final): exige JWT real do Firebase Auth em TODAS
--     as tabelas. Execute APENAS depois de ativar:
--       1. Supabase Dashboard -> Authentication -> Third-Party Auth -> Firebase
--          (Project ID: sigre-7b309)
--       2. Variável VITE_SUPABASE_FIREBASE_AUTH=true no ambiente / Cloudflare.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- FASE A — ENDURECIMENTO IMEDIATO (SEM QUEBRAR O LOGIN ATUAL)
-- ----------------------------------------------------------------------------

-- A.1. Garantir função de validação segura de escolas (bloqueia SVG com script)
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
        AND (payload ->> 'logoSvg') !~* '(<script|<foreignObject|<iframe|javascript:)'
      )
    );
$$;

-- A.2. Função helper para identificar administradores via JWT Firebase/Supabase
CREATE OR REPLACE FUNCTION public.sigre_is_verified_admin()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT auth.role() = 'service_role'
    OR (
      auth.role() = 'authenticated'
      AND lower(coalesce(auth.jwt() ->> 'email', '')) IN (
        'dmedoquessua@gmail.com',
        'beliziodos20@gmail.com',
        'socienciadaeduca2018@gmail.com'
      )
      AND coalesce((auth.jwt() ->> 'email_verified')::boolean, false) = true
    );
$$;

-- A.3. Imutabilidade estrita de registos de auditoria e backups (sem UPDATE/DELETE)
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs FROM anon, authenticated;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.backups FROM anon, authenticated;
REVOKE DELETE, TRUNCATE ON TABLE public.stats FROM anon, authenticated;
REVOKE DELETE, TRUNCATE ON TABLE public.system_health FROM anon, authenticated;

-- A.4. Bloquear qualquer alteração anónima na tabela `admins`
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.admins FROM anon;
ALTER TABLE IF EXISTS public.admins ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sigre_select_admins ON public.admins;
DROP POLICY IF EXISTS sigre_insert_admins ON public.admins;
DROP POLICY IF EXISTS sigre_update_admins ON public.admins;
DROP POLICY IF EXISTS sigre_delete_admins ON public.admins;
CREATE POLICY sigre_select_admins ON public.admins
  FOR SELECT USING (public.sigre_is_verified_admin());
CREATE POLICY sigre_insert_admins ON public.admins
  FOR INSERT WITH CHECK (public.sigre_is_verified_admin() AND public.sigre_valid_id(id));
CREATE POLICY sigre_update_admins ON public.admins
  FOR UPDATE USING (public.sigre_is_verified_admin())
  WITH CHECK (public.sigre_is_verified_admin() AND public.sigre_valid_id(id));
CREATE POLICY sigre_delete_admins ON public.admins
  FOR DELETE USING (public.sigre_is_verified_admin());

-- A.5. Validação estrita em `applications` (7 estados permitidos + email limitado)
DROP POLICY IF EXISTS sigre_global_insert_applications ON public.applications;
DROP POLICY IF EXISTS sigre_global_update_applications ON public.applications;
CREATE POLICY sigre_global_insert_applications ON public.applications
  FOR INSERT WITH CHECK (
    public.sigre_valid_id(id)
    AND public.sigre_valid_application_payload(data, status)
  );
CREATE POLICY sigre_global_update_applications ON public.applications
  FOR UPDATE USING (public.sigre_valid_id(id))
  WITH CHECK (
    public.sigre_valid_id(id)
    AND public.sigre_valid_application_payload(data, status)
  );

-- A.6. Validação estrita em `schools` (bloqueia XSS via SVG e nomes abusivos)
DROP POLICY IF EXISTS sigre_global_insert_schools ON public.schools;
DROP POLICY IF EXISTS sigre_global_update_schools ON public.schools;
CREATE POLICY sigre_global_insert_schools ON public.schools
  FOR INSERT WITH CHECK (
    public.sigre_valid_id(id)
    AND public.sigre_safe_school_payload(data)
  );
CREATE POLICY sigre_global_update_schools ON public.schools
  FOR UPDATE USING (public.sigre_valid_id(id))
  WITH CHECK (
    public.sigre_valid_id(id)
    AND public.sigre_safe_school_payload(data)
  );

-- A.7. Remover qualquer política DELETE residual em tabelas imutáveis/críticas
DROP POLICY IF EXISTS sigre_global_delete_audit_logs ON public.audit_logs;
DROP POLICY IF EXISTS sigre_global_update_audit_logs ON public.audit_logs;
DROP POLICY IF EXISTS sigre_global_delete_backups ON public.backups;
DROP POLICY IF EXISTS sigre_global_update_backups ON public.backups;
DROP POLICY IF EXISTS sigre_global_delete_stats ON public.stats;
DROP POLICY IF EXISTS sigre_global_delete_system_health ON public.system_health;

NOTIFY pgrst, 'reload schema';

-- ----------------------------------------------------------------------------
-- FASE B — BLOQUEIO TOTAL POR JWT (ATIVAR APÓS LIGAR FIREBASE THIRD-PARTY AUTH)
-- ----------------------------------------------------------------------------
-- PASSOS ANTES DE DESCOMENTAR:
--   1. No painel do Supabase: Authentication -> Third-Party Auth -> Add Provider -> Firebase
--      Informe o Firebase Project ID: sigre-7b309
--   2. Nas variáveis de ambiente (AI Studio Secrets + Cloudflare):
--      VITE_SUPABASE_FIREBASE_AUTH=true
--   3. Garanta que todos os utilizadores fazem login com Firebase Auth (Google ou Email/Senha).
--   4. Só então descomente e execute o bloco DO $$ abaixo no SQL Editor:
/*
DO $$
DECLARE
  tbl text;
  auth_tables text[] := ARRAY[
    'schools', 'directors', 'dme_staff', 'staff', 'teachers', 'students',
    'users', 'applications', 'homologacoes', 'quick_requests', 'efectividade',
    'declaracao_servico', 'grades', 'notas_alunos', 'mini_pautas_trimestrais',
    'mini_pautas_disciplinas', 'pautas_finais', 'attendance', 'student_attendance',
    'teacher_attendance', 'attendance_notes', 'announcements', 'rooms', 'classes',
    'periodos', 'turmas', 'chat_channels', 'chat_messages', 'guias_ferias',
    'guias_colocacao', 'fichas_avaliacao', 'cadastro_docente',
    'tombstones', 'stats', 'meetings', 'meeting_participants',
    'meeting_signals', 'meeting_chat', 'notificacoes_operacionais',
    'rag_documents', 'system_health'
  ];
  admin_only_delete text[] := ARRAY[
    'schools', 'directors', 'dme_staff', 'staff', 'teachers', 'students',
    'users', 'efectividade', 'declaracao_servico', 'guias_ferias',
    'guias_colocacao', 'fichas_avaliacao', 'cadastro_docente'
  ];
BEGIN
  FOREACH tbl IN ARRAY auth_tables
  LOOP
    IF to_regclass('public.' || tbl) IS NULL THEN
      CONTINUE;
    END IF;
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_global_select_%I ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_global_insert_%I ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_global_update_%I ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_global_delete_%I ON public.%I;', tbl, tbl);

    EXECUTE format(
      'CREATE POLICY sigre_global_select_%I ON public.%I FOR SELECT USING (auth.role() = ''authenticated'' AND public.sigre_valid_id(id));',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY sigre_global_insert_%I ON public.%I FOR INSERT WITH CHECK (auth.role() = ''authenticated'' AND public.sigre_valid_id(id) AND public.sigre_bounded_jsonb(data));',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY sigre_global_update_%I ON public.%I FOR UPDATE USING (auth.role() = ''authenticated'' AND public.sigre_valid_id(id)) WITH CHECK (auth.role() = ''authenticated'' AND public.sigre_valid_id(id) AND public.sigre_bounded_jsonb(data));',
      tbl, tbl
    );
    IF tbl = ANY(admin_only_delete) THEN
      EXECUTE format(
        'CREATE POLICY sigre_global_delete_%I ON public.%I FOR DELETE USING (public.sigre_is_verified_admin());',
        tbl, tbl
      );
    ELSIF tbl NOT IN ('stats', 'system_health') THEN
      EXECUTE format(
        'CREATE POLICY sigre_global_delete_%I ON public.%I FOR DELETE USING (auth.role() = ''authenticated'' AND public.sigre_valid_id(id));',
        tbl, tbl
      );
    END IF;
  END LOOP;

  -- Auditoria e Backups: apenas admins verificados podem ler; ninguém pode apagar/alterar
  REVOKE ALL ON TABLE public.audit_logs FROM anon;
  REVOKE ALL ON TABLE public.backups FROM anon;
  DROP POLICY IF EXISTS sigre_global_select_audit_logs ON public.audit_logs;
  DROP POLICY IF EXISTS sigre_global_select_backups ON public.backups;
  CREATE POLICY sigre_global_select_audit_logs ON public.audit_logs
    FOR SELECT USING (public.sigre_is_verified_admin());
  CREATE POLICY sigre_global_select_backups ON public.backups
    FOR SELECT USING (public.sigre_is_verified_admin());
END $$;
NOTIFY pgrst, 'reload schema';
*/
