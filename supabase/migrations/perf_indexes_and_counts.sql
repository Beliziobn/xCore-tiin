-- ============================================================================
-- SIGRE / xCore-tiin — Índices de Performance e RPC de Contadores
-- Ficheiro seguro e idempotente (executar manualmente no SQL Editor do Supabase)
-- Baseado exclusivamente nas tabelas reais mapeadas em src/utils/supabaseSync.ts
-- ============================================================================

-- 1. Helper seguro: cria índices apenas se a tabela e as colunas existirem
--    (protege contra pequenas diferenças de schema entre ambientes)
DO $$
BEGIN
  -- ── schools ────────────────────────────────────────────────────────────────
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='schools' AND column_name='status') THEN
    CREATE INDEX IF NOT EXISTS idx_schools_status ON public.schools (status);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='schools' AND column_name='codigo_sige') THEN
    CREATE INDEX IF NOT EXISTS idx_schools_codigo_sige ON public.schools (codigo_sige);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='schools' AND column_name='updated_at') THEN
    CREATE INDEX IF NOT EXISTS idx_schools_updated_at_desc ON public.schools (updated_at DESC);
  END IF;

  -- ── directors ──────────────────────────────────────────────────────────────
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='directors' AND column_name='school_id') THEN
    CREATE INDEX IF NOT EXISTS idx_directors_school_id ON public.directors (school_id);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='directors' AND column_name='status') THEN
    CREATE INDEX IF NOT EXISTS idx_directors_status ON public.directors (status);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='directors' AND column_name='updated_at') THEN
    CREATE INDEX IF NOT EXISTS idx_directors_updated_at_desc ON public.directors (updated_at DESC);
  END IF;

  -- ── teachers ───────────────────────────────────────────────────────────────
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='teachers' AND column_name='school_id') THEN
    CREATE INDEX IF NOT EXISTS idx_teachers_school_id ON public.teachers (school_id);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='teachers' AND column_name='escola_id') THEN
    CREATE INDEX IF NOT EXISTS idx_teachers_escola_id ON public.teachers (escola_id);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='teachers' AND column_name='bi_nif') THEN
    CREATE INDEX IF NOT EXISTS idx_teachers_bi_nif ON public.teachers (bi_nif);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='teachers' AND column_name='status') THEN
    CREATE INDEX IF NOT EXISTS idx_teachers_status ON public.teachers (status);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='teachers' AND column_name='updated_at') THEN
    CREATE INDEX IF NOT EXISTS idx_teachers_updated_at_desc ON public.teachers (updated_at DESC);
  END IF;

  -- ── students ───────────────────────────────────────────────────────────────
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='students' AND column_name='school_id') THEN
    CREATE INDEX IF NOT EXISTS idx_students_school_id ON public.students (school_id);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='students' AND column_name='turma') THEN
    CREATE INDEX IF NOT EXISTS idx_students_turma ON public.students (turma);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='students' AND column_name='classe') THEN
    CREATE INDEX IF NOT EXISTS idx_students_classe ON public.students (classe);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='students' AND column_name='numero_documento') THEN
    CREATE INDEX IF NOT EXISTS idx_students_num_doc ON public.students (numero_documento);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='students' AND column_name='updated_at') THEN
    CREATE INDEX IF NOT EXISTS idx_students_updated_at_desc ON public.students (updated_at DESC);
  END IF;

  -- ── users ──────────────────────────────────────────────────────────────────
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='email') THEN
    CREATE INDEX IF NOT EXISTS idx_users_email ON public.users (email);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='role') THEN
    CREATE INDEX IF NOT EXISTS idx_users_role ON public.users (role);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='school_id') THEN
    CREATE INDEX IF NOT EXISTS idx_users_school_id ON public.users (school_id);
  END IF;

  -- ── applications (homologações) ────────────────────────────────────────────
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='applications' AND column_name='status') THEN
    CREATE INDEX IF NOT EXISTS idx_applications_status ON public.applications (status);
    CREATE INDEX IF NOT EXISTS idx_applications_pending_only ON public.applications (id)
      WHERE lower(coalesce(status, '')) IN ('pendente', 'pending');
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='applications' AND column_name='school_id') THEN
    CREATE INDEX IF NOT EXISTS idx_applications_school_id ON public.applications (school_id);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='applications' AND column_name='updated_at') THEN
    CREATE INDEX IF NOT EXISTS idx_applications_updated_at_desc ON public.applications (updated_at DESC);
  END IF;

  -- ── quick_requests (serviços rápidos) ──────────────────────────────────────
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='quick_requests' AND column_name='status') THEN
    CREATE INDEX IF NOT EXISTS idx_quick_requests_status ON public.quick_requests (status);
    CREATE INDEX IF NOT EXISTS idx_quick_requests_pending_only ON public.quick_requests (id)
      WHERE lower(coalesce(status, '')) IN ('pendente', 'pending');
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='quick_requests' AND column_name='updated_at') THEN
    CREATE INDEX IF NOT EXISTS idx_quick_requests_updated_at_desc ON public.quick_requests (updated_at DESC);
  END IF;

  -- ── homologacoes / classes / turmas / audit_logs / announcements ──────────
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='homologacoes' AND column_name='status') THEN
    CREATE INDEX IF NOT EXISTS idx_homologacoes_status ON public.homologacoes (status);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='classes' AND column_name='school_id') THEN
    CREATE INDEX IF NOT EXISTS idx_classes_school_id ON public.classes (school_id);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='turmas' AND column_name='school_id') THEN
    CREATE INDEX IF NOT EXISTS idx_turmas_school_id ON public.turmas (school_id);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='audit_logs' AND column_name='timestamp') THEN
    CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp_desc ON public.audit_logs ("timestamp" DESC);
  ELSIF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='audit_logs' AND column_name='updated_at') THEN
    CREATE INDEX IF NOT EXISTS idx_audit_logs_updated_at_desc ON public.audit_logs (updated_at DESC);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='announcements' AND column_name='updated_at') THEN
    CREATE INDEX IF NOT EXISTS idx_announcements_updated_at_desc ON public.announcements (updated_at DESC);
  END IF;

  -- ── Índices GIN JSONB (apenas para pesquisa real em data jsonb) ───────────
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='schools' AND column_name='data' AND data_type='jsonb') THEN
    CREATE INDEX IF NOT EXISTS idx_schools_data_gin ON public.schools USING gin (data jsonb_path_ops);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='students' AND column_name='data' AND data_type='jsonb') THEN
    CREATE INDEX IF NOT EXISTS idx_students_data_gin ON public.students USING gin (data jsonb_path_ops);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='teachers' AND column_name='data' AND data_type='jsonb') THEN
    CREATE INDEX IF NOT EXISTS idx_teachers_data_gin ON public.teachers USING gin (data jsonb_path_ops);
  END IF;
END $$;

-- 2. RPC leve de contadores numa única viagem HTTP (SECURITY INVOKER — respeita RLS)
CREATE OR REPLACE FUNCTION public.get_sigre_badge_counts()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
STABLE
AS $$
DECLARE
  v_escolas bigint := 0;
  v_directores bigint := 0;
  v_professores bigint := 0;
  v_alunos bigint := 0;
  v_homologacoes_pendentes bigint := 0;
  v_servicos_pendentes bigint := 0;
BEGIN
  IF to_regclass('public.schools') IS NOT NULL THEN
    SELECT count(*) INTO v_escolas FROM public.schools;
  END IF;

  IF to_regclass('public.directors') IS NOT NULL THEN
    SELECT count(*) INTO v_directores FROM public.directors;
  END IF;

  IF to_regclass('public.teachers') IS NOT NULL THEN
    SELECT count(*) INTO v_professores FROM public.teachers;
  END IF;

  IF to_regclass('public.students') IS NOT NULL THEN
    SELECT count(*) INTO v_alunos FROM public.students;
  END IF;

  IF to_regclass('public.applications') IS NOT NULL THEN
    SELECT count(*) INTO v_homologacoes_pendentes
    FROM public.applications
    WHERE lower(coalesce(status, data->>'status', '')) IN ('pendente', 'pending', 'em_analise', 'indefinido');
  END IF;

  IF to_regclass('public.quick_requests') IS NOT NULL THEN
    SELECT count(*) INTO v_servicos_pendentes
    FROM public.quick_requests
    WHERE lower(coalesce(status, data->>'status', '')) IN (
      'pendente', 'pending', 'em_analise', 'aguardando_vaga_destino', 'vaga_confirmada'
    );
  END IF;

  RETURN jsonb_build_object(
    'escolas', v_escolas,
    'directores', v_directores,
    'professores', v_professores,
    'alunos', v_alunos,
    'homologacoes_pendentes', v_homologacoes_pendentes,
    'servicos_pendentes', v_servicos_pendentes
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_sigre_badge_counts() TO anon, authenticated;

-- 3. Rollback manual (comentado por segurança):
-- DROP FUNCTION IF EXISTS public.get_sigre_badge_counts();
-- DROP INDEX IF EXISTS idx_schools_status, idx_schools_codigo_sige, idx_schools_updated_at_desc,
--   idx_directors_school_id, idx_directors_status, idx_directors_updated_at_desc,
--   idx_teachers_school_id, idx_teachers_escola_id, idx_teachers_bi_nif, idx_teachers_status, idx_teachers_updated_at_desc,
--   idx_students_school_id, idx_students_turma, idx_students_classe, idx_students_num_doc, idx_students_updated_at_desc,
--   idx_users_email, idx_users_role, idx_users_school_id,
--   idx_applications_status, idx_applications_pending_only, idx_applications_school_id, idx_applications_updated_at_desc,
--   idx_quick_requests_status, idx_quick_requests_pending_only, idx_quick_requests_updated_at_desc,
--   idx_homologacoes_status, idx_classes_school_id, idx_turmas_school_id,
--   idx_audit_logs_created_at_desc, idx_announcements_updated_at_desc,
--   idx_schools_data_gin, idx_students_data_gin, idx_teachers_data_gin;
