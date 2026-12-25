-- ============================================================================
-- SIGRE — Tabelas Pedagógicas, Estruturais, Homologações, RLS e Realtime
-- Execute este script completo no SQL Editor do Supabase (idempotente).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. FUNÇÕES AUXILIARES DE VALIDAÇÃO (RLS) E TIMESTAMP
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

CREATE OR REPLACE FUNCTION public.sigre_valid_sync_source(val text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT coalesce(val, 'supabase') IN ('firestore', 'supabase', 'server', 'local', 'manual');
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

CREATE OR REPLACE FUNCTION public.sigre_set_updated_at_ms()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  NEW.updated_at_ms := (extract(epoch from now()) * 1000)::bigint;
  RETURN NEW;
END;
$$;

-- Atualiza a validação de candidaturas/homologações para aceitar 'indefinido', 'indeferido' e 'homologado'
CREATE OR REPLACE FUNCTION public.sigre_valid_application_payload(payload jsonb, doc_status text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT public.sigre_bounded_jsonb(payload)
    AND coalesce(lower(doc_status), 'pendente') IN (
      'pendente', 'indefinido', 'indeferido', 'em_analise', 'aprovado', 'homologado', 'rejeitado'
    )
    AND (
      NOT (payload ? 'email')
      OR (
        jsonb_typeof(payload -> 'email') = 'string'
        AND length(payload ->> 'email') <= 180
      )
    )
    AND (
      NOT (payload ? 'status')
      OR (
        jsonb_typeof(payload -> 'status') = 'string'
        AND lower(payload ->> 'status') IN (
          'pendente', 'indefinido', 'indeferido', 'em_analise', 'aprovado', 'homologado', 'rejeitado'
        )
      )
    );
$$;

-- ----------------------------------------------------------------------------
-- 2. EXTENSÃO DAS TABELAS EXISTENTES (applications e classes)
-- ----------------------------------------------------------------------------

ALTER TABLE public.applications
  ADD COLUMN IF NOT EXISTS school_name text,
  ADD COLUMN IF NOT EXISTS classe text,
  ADD COLUMN IF NOT EXISTS perfil text;

CREATE INDEX IF NOT EXISTS idx_applications_status ON public.applications (status);
CREATE INDEX IF NOT EXISTS idx_applications_school_id ON public.applications (school_id);
CREATE INDEX IF NOT EXISTS idx_applications_school_name ON public.applications (school_name);
CREATE INDEX IF NOT EXISTS idx_applications_classe ON public.applications (classe);
CREATE INDEX IF NOT EXISTS idx_applications_perfil ON public.applications (perfil);
CREATE INDEX IF NOT EXISTS idx_applications_app_type ON public.applications (app_type);

ALTER TABLE public.classes
  ADD COLUMN IF NOT EXISTS classe text,
  ADD COLUMN IF NOT EXISTS nivel text,
  ADD COLUMN IF NOT EXISTS ciclo text,
  ADD COLUMN IF NOT EXISTS regime text,
  ADD COLUMN IF NOT EXISTS ano_lectivo text;

CREATE INDEX IF NOT EXISTS idx_classes_school_id ON public.classes (school_id);
CREATE INDEX IF NOT EXISTS idx_classes_classe ON public.classes (classe);
CREATE INDEX IF NOT EXISTS idx_classes_nivel ON public.classes (nivel);
CREATE INDEX IF NOT EXISTS idx_classes_status ON public.classes (status);

-- ----------------------------------------------------------------------------
-- 3. NOVAS TABELAS ESTRUTURAIS: periodos, turmas
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.periodos (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  nome text,
  codigo text,
  horario_inicio text,
  horario_fim text,
  status text DEFAULT 'Ativo',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'supabase',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_periodos_school_id ON public.periodos (school_id);
CREATE INDEX IF NOT EXISTS idx_periodos_codigo ON public.periodos (codigo);
CREATE INDEX IF NOT EXISTS idx_periodos_status ON public.periodos (status);
CREATE INDEX IF NOT EXISTS idx_periodos_updated_at ON public.periodos (updated_at DESC);

CREATE TABLE IF NOT EXISTS public.turmas (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  classe_id text,
  classe text,
  periodo_id text,
  periodo text,
  nome text,
  sala text,
  teacher_id text,
  teacher_name text,
  capacidade integer,
  ano_lectivo text,
  status text DEFAULT 'Ativa',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'supabase',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_turmas_school_id ON public.turmas (school_id);
CREATE INDEX IF NOT EXISTS idx_turmas_classe_id ON public.turmas (classe_id);
CREATE INDEX IF NOT EXISTS idx_turmas_classe ON public.turmas (classe);
CREATE INDEX IF NOT EXISTS idx_turmas_periodo_id ON public.turmas (periodo_id);
CREATE INDEX IF NOT EXISTS idx_turmas_periodo ON public.turmas (periodo);
CREATE INDEX IF NOT EXISTS idx_turmas_teacher_id ON public.turmas (teacher_id);
CREATE INDEX IF NOT EXISTS idx_turmas_ano_lectivo ON public.turmas (ano_lectivo);
CREATE INDEX IF NOT EXISTS idx_turmas_status ON public.turmas (status);
CREATE INDEX IF NOT EXISTS idx_turmas_updated_at ON public.turmas (updated_at DESC);

-- ----------------------------------------------------------------------------
-- 4. NOVAS TABELAS DE AVALIAÇÃO E PAUTAS
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.notas_alunos (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  student_id text,
  student_name text,
  turma_id text,
  turma text,
  classe text,
  disciplina text,
  trimestre text,
  mac numeric,
  npt numeric,
  mt numeric,
  mfd numeric,
  observacao text,
  teacher_id text,
  ano_lectivo text,
  status text DEFAULT 'lancada',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'supabase',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_notas_alunos_school_id ON public.notas_alunos (school_id);
CREATE INDEX IF NOT EXISTS idx_notas_alunos_student_id ON public.notas_alunos (student_id);
CREATE INDEX IF NOT EXISTS idx_notas_alunos_turma_id ON public.notas_alunos (turma_id);
CREATE INDEX IF NOT EXISTS idx_notas_alunos_classe ON public.notas_alunos (classe);
CREATE INDEX IF NOT EXISTS idx_notas_alunos_disciplina ON public.notas_alunos (disciplina);
CREATE INDEX IF NOT EXISTS idx_notas_alunos_trimestre ON public.notas_alunos (trimestre);
CREATE INDEX IF NOT EXISTS idx_notas_alunos_teacher_id ON public.notas_alunos (teacher_id);
CREATE INDEX IF NOT EXISTS idx_notas_alunos_ano_lectivo ON public.notas_alunos (ano_lectivo);
CREATE INDEX IF NOT EXISTS idx_notas_alunos_updated_at ON public.notas_alunos (updated_at DESC);

CREATE TABLE IF NOT EXISTS public.mini_pautas_trimestrais (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  turma_id text,
  turma text,
  classe text,
  periodo text,
  disciplina text,
  trimestre text,
  teacher_id text,
  teacher_name text,
  ano_lectivo text,
  status text DEFAULT 'em_preenchimento',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'supabase',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_mini_pautas_trim_school_id ON public.mini_pautas_trimestrais (school_id);
CREATE INDEX IF NOT EXISTS idx_mini_pautas_trim_turma_id ON public.mini_pautas_trimestrais (turma_id);
CREATE INDEX IF NOT EXISTS idx_mini_pautas_trim_classe ON public.mini_pautas_trimestrais (classe);
CREATE INDEX IF NOT EXISTS idx_mini_pautas_trim_trimestre ON public.mini_pautas_trimestrais (trimestre);
CREATE INDEX IF NOT EXISTS idx_mini_pautas_trim_disciplina ON public.mini_pautas_trimestrais (disciplina);
CREATE INDEX IF NOT EXISTS idx_mini_pautas_trim_ano ON public.mini_pautas_trimestrais (ano_lectivo);
CREATE INDEX IF NOT EXISTS idx_mini_pautas_trim_status ON public.mini_pautas_trimestrais (status);
CREATE INDEX IF NOT EXISTS idx_mini_pautas_trim_updated_at ON public.mini_pautas_trimestrais (updated_at DESC);

CREATE TABLE IF NOT EXISTS public.mini_pautas_disciplinas (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  turma_id text,
  turma text,
  classe text,
  disciplina text,
  teacher_id text,
  teacher_name text,
  ano_lectivo text,
  status text DEFAULT 'em_preenchimento',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'supabase',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_mini_pautas_disc_school_id ON public.mini_pautas_disciplinas (school_id);
CREATE INDEX IF NOT EXISTS idx_mini_pautas_disc_turma_id ON public.mini_pautas_disciplinas (turma_id);
CREATE INDEX IF NOT EXISTS idx_mini_pautas_disc_classe ON public.mini_pautas_disciplinas (classe);
CREATE INDEX IF NOT EXISTS idx_mini_pautas_disc_disciplina ON public.mini_pautas_disciplinas (disciplina);
CREATE INDEX IF NOT EXISTS idx_mini_pautas_disc_teacher_id ON public.mini_pautas_disciplinas (teacher_id);
CREATE INDEX IF NOT EXISTS idx_mini_pautas_disc_ano ON public.mini_pautas_disciplinas (ano_lectivo);
CREATE INDEX IF NOT EXISTS idx_mini_pautas_disc_status ON public.mini_pautas_disciplinas (status);
CREATE INDEX IF NOT EXISTS idx_mini_pautas_disc_updated_at ON public.mini_pautas_disciplinas (updated_at DESC);

CREATE TABLE IF NOT EXISTS public.pautas_finais (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  turma_id text,
  turma text,
  classe text,
  periodo text,
  ano_lectivo text,
  status text DEFAULT 'pendente',
  homologada_por text,
  homologada_em timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'supabase',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_pautas_finais_school_id ON public.pautas_finais (school_id);
CREATE INDEX IF NOT EXISTS idx_pautas_finais_turma_id ON public.pautas_finais (turma_id);
CREATE INDEX IF NOT EXISTS idx_pautas_finais_classe ON public.pautas_finais (classe);
CREATE INDEX IF NOT EXISTS idx_pautas_finais_ano ON public.pautas_finais (ano_lectivo);
CREATE INDEX IF NOT EXISTS idx_pautas_finais_status ON public.pautas_finais (status);
CREATE INDEX IF NOT EXISTS idx_pautas_finais_updated_at ON public.pautas_finais (updated_at DESC);

-- ----------------------------------------------------------------------------
-- 5. TABELA DEDICADA DE HOMOLOGAÇÕES (espelho indexado por classe/escola/perfil)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.homologacoes (
  id text PRIMARY KEY,
  user_id text,
  email text,
  app_type text,
  perfil text,
  classe text,
  school_id text,
  school_name text,
  status text NOT NULL DEFAULT 'pendente',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'supabase',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_homologacoes_status ON public.homologacoes (status);
CREATE INDEX IF NOT EXISTS idx_homologacoes_school_id ON public.homologacoes (school_id);
CREATE INDEX IF NOT EXISTS idx_homologacoes_school_name ON public.homologacoes (school_name);
CREATE INDEX IF NOT EXISTS idx_homologacoes_classe ON public.homologacoes (classe);
CREATE INDEX IF NOT EXISTS idx_homologacoes_perfil ON public.homologacoes (perfil);
CREATE INDEX IF NOT EXISTS idx_homologacoes_app_type ON public.homologacoes (app_type);
CREATE INDEX IF NOT EXISTS idx_homologacoes_email ON public.homologacoes (lower(email));
CREATE INDEX IF NOT EXISTS idx_homologacoes_updated_at ON public.homologacoes (updated_at DESC);

-- ----------------------------------------------------------------------------
-- 6. TRIGGERS DE ATUALIZAÇÃO AUTOMÁTICA DE updated_at / updated_at_ms
-- ----------------------------------------------------------------------------

DO $$
DECLARE
  t text;
  trig_tables text[] := ARRAY[
    'periodos', 'turmas', 'notas_alunos', 'mini_pautas_trimestrais',
    'mini_pautas_disciplinas', 'pautas_finais', 'homologacoes'
  ];
BEGIN
  FOREACH t IN ARRAY trig_tables
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', t, t);
    EXECUTE format(
      'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.sigre_set_updated_at_ms();',
      t, t
    );
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 7. POLÍTICAS RLS (sigre_valid_id + sigre_bounded_jsonb) E PERMISSÕES GLOBAIS
-- ----------------------------------------------------------------------------

GRANT USAGE ON SCHEMA public TO anon, authenticated;

DO $$
DECLARE
  t text;
  rls_tables text[] := ARRAY[
    'periodos', 'turmas', 'notas_alunos', 'mini_pautas_trimestrais',
    'mini_pautas_disciplinas', 'pautas_finais', 'classes', 'rooms', 'grades',
    'schools', 'directors', 'dme_staff', 'staff', 'teachers', 'students',
    'users', 'quick_requests', 'efectividade', 'declaracao_servico',
    'attendance', 'announcements', 'chat_messages', 'guias_ferias',
    'guias_colocacao', 'fichas_avaliacao', 'cadastro_docente', 'tombstones'
  ];
BEGIN
  FOREACH t IN ARRAY rls_tables
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO anon, authenticated;', t);

    EXECUTE format('DROP POLICY IF EXISTS sigre_select_%I ON public.%I;', t, t);
    EXECUTE format('DROP POLICY IF EXISTS sigre_insert_%I ON public.%I;', t, t);
    EXECUTE format('DROP POLICY IF EXISTS sigre_update_%I ON public.%I;', t, t);
    EXECUTE format('DROP POLICY IF EXISTS sigre_delete_%I ON public.%I;', t, t);

    EXECUTE format(
      'CREATE POLICY sigre_select_%I ON public.%I FOR SELECT USING (public.sigre_valid_id(id));',
      t, t
    );
    EXECUTE format(
      'CREATE POLICY sigre_insert_%I ON public.%I FOR INSERT WITH CHECK (public.sigre_valid_id(id) AND public.sigre_bounded_jsonb(data) AND public.sigre_valid_sync_source(sync_source));',
      t, t
    );
    EXECUTE format(
      'CREATE POLICY sigre_update_%I ON public.%I FOR UPDATE USING (public.sigre_valid_id(id)) WITH CHECK (public.sigre_valid_id(id) AND public.sigre_bounded_jsonb(data) AND public.sigre_valid_sync_source(sync_source));',
      t, t
    );
    EXECUTE format(
      'CREATE POLICY sigre_delete_%I ON public.%I FOR DELETE USING (public.sigre_valid_id(id));',
      t, t
    );
  END LOOP;
END $$;

-- Políticas dedicadas para applications e homologacoes (permite pendente/indefinido/em_analise/aprovado/homologado/rejeitado)
DO $$
DECLARE
  t text;
  app_tables text[] := ARRAY['applications', 'homologacoes'];
BEGIN
  FOREACH t IN ARRAY app_tables
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO anon, authenticated;', t);

    EXECUTE format('DROP POLICY IF EXISTS sigre_select_%I ON public.%I;', t, t);
    EXECUTE format('DROP POLICY IF EXISTS sigre_insert_%I ON public.%I;', t, t);
    EXECUTE format('DROP POLICY IF EXISTS sigre_update_%I ON public.%I;', t, t);
    EXECUTE format('DROP POLICY IF EXISTS sigre_delete_%I ON public.%I;', t, t);

    EXECUTE format(
      'CREATE POLICY sigre_select_%I ON public.%I FOR SELECT USING (public.sigre_valid_id(id));',
      t, t
    );
    EXECUTE format(
      'CREATE POLICY sigre_insert_%I ON public.%I FOR INSERT WITH CHECK (public.sigre_valid_id(id) AND public.sigre_valid_application_payload(data, status) AND public.sigre_valid_sync_source(sync_source));',
      t, t
    );
    EXECUTE format(
      'CREATE POLICY sigre_update_%I ON public.%I FOR UPDATE USING (public.sigre_valid_id(id)) WITH CHECK (public.sigre_valid_id(id) AND public.sigre_valid_application_payload(data, status) AND public.sigre_valid_sync_source(sync_source));',
      t, t
    );
    EXECUTE format(
      'CREATE POLICY sigre_delete_%I ON public.%I FOR DELETE USING (public.sigre_valid_id(id));',
      t, t
    );
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 8. SUPABASE REALTIME — PUBLICAÇÃO GLOBAL
-- ----------------------------------------------------------------------------

DO $$
DECLARE
  rt_tbl text;
  rt_tables text[] := ARRAY[
    'schools', 'directors', 'dme_staff', 'staff', 'teachers', 'students',
    'users', 'applications', 'homologacoes', 'quick_requests', 'efectividade',
    'declaracao_servico', 'grades', 'notas_alunos', 'mini_pautas_trimestrais',
    'mini_pautas_disciplinas', 'pautas_finais', 'attendance', 'announcements',
    'rooms', 'classes', 'periodos', 'turmas', 'chat_messages', 'guias_ferias',
    'guias_colocacao', 'fichas_avaliacao', 'cadastro_docente', 'audit_logs',
    'tombstones', 'stats', 'meetings', 'meeting_participants',
    'meeting_signals', 'meeting_chat', 'system_health'
  ];
BEGIN
  FOREACH rt_tbl IN ARRAY rt_tables
  LOOP
    BEGIN
      EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL;', rt_tbl);
    EXCEPTION
      WHEN undefined_table THEN NULL;
      WHEN OTHERS THEN NULL;
    END;
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I;', rt_tbl);
    EXCEPTION
      WHEN duplicate_object THEN NULL;
      WHEN undefined_table THEN NULL;
    END;
  END LOOP;
END $$;

-- Verificação final das tabelas pedagógicas e de homologação no Realtime
SELECT tablename
FROM pg_publication_tables
WHERE pubname = 'supabase_realtime'
ORDER BY tablename;
