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

-- A.1. Garantir função de validação segura de escolas (bloqueia SVG com script e handlers inline)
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

-- A.2. Função helper para identificar administradores via tabela `public.admins` + JWT verificado
CREATE OR REPLACE FUNCTION public.sigre_is_verified_admin()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
  v_uid text;
BEGIN
  IF auth.role() = 'service_role' THEN
    RETURN TRUE;
  END IF;

  IF auth.role() <> 'authenticated' THEN
    RETURN FALSE;
  END IF;

  IF coalesce((auth.jwt() ->> 'email_verified')::boolean, false) <> true THEN
    RETURN FALSE;
  END IF;

  v_email := nullif(lower(trim(coalesce(auth.jwt() ->> 'email', ''))), '');
  v_uid := nullif(trim(coalesce(auth.jwt() ->> 'sub', auth.jwt() ->> 'user_id', '')), '');

  IF v_email IS NULL THEN
    RETURN FALSE;
  END IF;

  IF to_regclass('public.admins') IS NOT NULL THEN
    RETURN EXISTS (
      SELECT 1
      FROM public.admins a
      WHERE (v_uid IS NOT NULL AND a.id = v_uid)
         OR lower(coalesce(a.email, a.data ->> 'email', '')) = v_email
    );
  END IF;

  RETURN FALSE;
END;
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
-- FASE B — BLOQUEIO TOTAL MULTI-ESCOLA POR JWT (SUBSTITUÍDO POR 20270101)
-- ----------------------------------------------------------------------------
-- ATENÇÃO: NÃO utilize o antigo bloco genérico `auth.role() = 'authenticated'`
-- sem isolamento por `school_id`, pois não impede fuga de dados entre escolas.
--
-- Para activar a blindagem completa (revogação total de `anon`, RLS multi-escola,
-- triggers de protecção de privilégios em `users`, RPC `sigre_approve_user_account`,
-- escala legal 0..20 sem NaN, imutabilidade de pautas homologadas, auditoria
-- append-only, chat sem bypass e buckets privados `chat-media`/`sigre-uploads`):
--   1. No Supabase Dashboard: Authentication -> Third-Party Auth -> Firebase
--      (Project ID: sigre-7b309)
--   2. Defina no ambiente:
--      VITE_SUPABASE_FIREBASE_AUTH=true
--   3. Execute integralmente:
--      supabase/migrations/20270101_security_lockdown.sql
-- ----------------------------------------------------------------------------

