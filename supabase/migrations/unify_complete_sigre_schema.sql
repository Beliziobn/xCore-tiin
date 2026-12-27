-- ============================================================================
-- SIGRE Angola (Município de Quêssua) — Migração Unificada e Completa (Supabase)
-- Ficheiro: supabase/migrations/unify_complete_sigre_schema.sql
-- Seguro para executar múltiplas vezes (100% idempotente).
--
-- Resolve de uma só vez:
--   1. Funções de validação e triggers (sem erro 42703 de updated_at_ms).
--   2. Todas as 4 tabelas que faltavam no schema SQL (student_attendance,
--      teacher_attendance, attendance_notes, chat_channels) + colunas tipadas
--      em students, rooms, turmas, mini_pautas_trimestrais e notificacoes_operacionais.
--   3. Validação unificada de status em applications (7 estados).
--   4. RPC get_sigre_badge_counts() alinhada com todos os estados activos da app.
--   5. Políticas RLS sem duplicados e Realtime (REPLICA IDENTITY FULL) em TODAS as tabelas.
-- ============================================================================

-- 1. Funções auxiliares e triggers sem conflito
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
    AND pg_column_size(payload) <= 2097152;
$$;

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

CREATE OR REPLACE FUNCTION public.sigre_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- 2. Tabelas em falta para sincronização total no Supabase
CREATE TABLE IF NOT EXISTS public.student_attendance (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  student_id text,
  turma_id text,
  classe text,
  turma text,
  date text,
  status text NOT NULL DEFAULT 'Ativo',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'supabase',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.teacher_attendance (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  teacher_id text,
  date text,
  status text NOT NULL DEFAULT 'Ativo',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'supabase',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.attendance_notes (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  author_id text,
  date text,
  status text NOT NULL DEFAULT 'Ativo',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'supabase',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.chat_channels (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  name text,
  type text,
  status text NOT NULL DEFAULT 'Ativo',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'supabase',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);

-- 3. Garantir colunas tipadas completas nas tabelas existentes
ALTER TABLE IF EXISTS public.students
  ADD COLUMN IF NOT EXISTS turma_id text,
  ADD COLUMN IF NOT EXISTS sala_id text,
  ADD COLUMN IF NOT EXISTS genero text,
  ADD COLUMN IF NOT EXISTS estado_matricula text DEFAULT 'activo';

ALTER TABLE IF EXISTS public.rooms
  ADD COLUMN IF NOT EXISTS ano_lectivo text DEFAULT '2026/2027',
  ADD COLUMN IF NOT EXISTS nome text,
  ADD COLUMN IF NOT EXISTS numero text,
  ADD COLUMN IF NOT EXISTS sala_pendente_confirmacao boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS estado text DEFAULT 'activa',
  ADD COLUMN IF NOT EXISTS tipo text DEFAULT 'Regular',
  ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();

ALTER TABLE IF EXISTS public.turmas
  ADD COLUMN IF NOT EXISTS sala_id text,
  ADD COLUMN IF NOT EXISTS nivel_ensino text,
  ADD COLUMN IF NOT EXISTS opcao_nivel text,
  ADD COLUMN IF NOT EXISTS modalidade text DEFAULT 'primario_regular',
  ADD COLUMN IF NOT EXISTS curso text DEFAULT '',
  ADD COLUMN IF NOT EXISTS designacao text,
  ADD COLUMN IF NOT EXISTS turno text DEFAULT 'Manhã',
  ADD COLUMN IF NOT EXISTS horario_opcional text,
  ADD COLUMN IF NOT EXISTS capacidade_maxima integer DEFAULT 45,
  ADD COLUMN IF NOT EXISTS capacidade_alterada_por text,
  ADD COLUMN IF NOT EXISTS capacidade_motivo text,
  ADD COLUMN IF NOT EXISTS capacidade_alterada_em timestamptz,
  ADD COLUMN IF NOT EXISTS origem_reconciliacao boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS teacher_ids jsonb DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS teacher_names jsonb DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();

ALTER TABLE IF EXISTS public.mini_pautas_trimestrais
  ADD COLUMN IF NOT EXISTS escala_avaliacao text,
  ADD COLUMN IF NOT EXISTS estado text DEFAULT 'rascunho',
  ADD COLUMN IF NOT EXISTS versao integer DEFAULT 1,
  ADD COLUMN IF NOT EXISTS ultimo_motivo_devolucao text,
  ADD COLUMN IF NOT EXISTS ultima_resposta_professor text,
  ADD COLUMN IF NOT EXISTS devolvida_por text,
  ADD COLUMN IF NOT EXISTS devolvida_em timestamptz,
  ADD COLUMN IF NOT EXISTS aprovada_por text,
  ADD COLUMN IF NOT EXISTS aprovada_em timestamptz,
  ADD COLUMN IF NOT EXISTS historico jsonb DEFAULT '[]'::jsonb;

-- 4. Garantir system_health apontando para supabase por omissão
UPDATE public.system_health
SET active_backend = 'supabase', sync_source = 'supabase'
WHERE id = 'primary' AND active_backend = 'firestore';

-- 5. Garantir updated_at_ms, RLS limpa (sem políticas duplicadas) e Realtime TOTAL
DO $$
DECLARE
  tbl text;
  all_op_tables text[] := ARRAY[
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
  append_only_tables text[] := ARRAY['audit_logs', 'backups'];
BEGIN
  FOREACH tbl IN ARRAY all_op_tables
  LOOP
    IF to_regclass('public.' || tbl) IS NULL THEN
      CONTINUE;
    END IF;

    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();', tbl);
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS updated_at_ms bigint DEFAULT ((extract(epoch from now()) * 1000)::bigint);', tbl);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO anon, authenticated;', tbl);

    EXECUTE format('DROP POLICY IF EXISTS sigre_select_%I ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_insert_%I ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_update_%I ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_delete_%I ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_global_select_%I ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_global_insert_%I ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_global_update_%I ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_global_delete_%I ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_rooms_read ON public.%I;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_rooms_write ON public.%I;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_turmas_read ON public.%I;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_turmas_write ON public.%I;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_mini_pautas_trim_read ON public.%I;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_mini_pautas_trim_write ON public.%I;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_notif_op_read ON public.%I;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_notif_op_write ON public.%I;', tbl);

    EXECUTE format(
      'CREATE POLICY sigre_global_select_%I ON public.%I FOR SELECT USING (public.sigre_valid_id(id));',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY sigre_global_insert_%I ON public.%I FOR INSERT WITH CHECK (public.sigre_valid_id(id) AND public.sigre_bounded_jsonb(data));',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY sigre_global_update_%I ON public.%I FOR UPDATE USING (public.sigre_valid_id(id)) WITH CHECK (public.sigre_valid_id(id) AND public.sigre_bounded_jsonb(data));',
      tbl, tbl
    );
    IF tbl NOT IN ('stats', 'system_health') THEN
      EXECUTE format(
        'CREATE POLICY sigre_global_delete_%I ON public.%I FOR DELETE USING (public.sigre_valid_id(id));',
        tbl, tbl
      );
    END IF;

    BEGIN
      EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL;', tbl);
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I;', tbl);
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END LOOP;

  FOREACH tbl IN ARRAY append_only_tables
  LOOP
    IF to_regclass('public.' || tbl) IS NULL THEN
      CONTINUE;
    END IF;
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();', tbl);
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS updated_at_ms bigint DEFAULT ((extract(epoch from now()) * 1000)::bigint);', tbl);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('GRANT SELECT, INSERT ON TABLE public.%I TO anon, authenticated;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_select_%I ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_insert_%I ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_global_select_%I ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_global_insert_%I ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY sigre_global_select_%I ON public.%I FOR SELECT USING (public.sigre_valid_id(id));',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY sigre_global_insert_%I ON public.%I FOR INSERT WITH CHECK (public.sigre_valid_id(id) AND public.sigre_bounded_jsonb(data));',
      tbl, tbl
    );
    BEGIN
      EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL;', tbl);
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I;', tbl);
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END LOOP;
END $$;

-- 6. RPC de contagens globais alinhada com todos os estados activos
CREATE OR REPLACE FUNCTION public.get_sigre_badge_counts()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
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

-- Força recarga imediata do cache de esquema do PostgREST
NOTIFY pgrst, 'reload schema';
