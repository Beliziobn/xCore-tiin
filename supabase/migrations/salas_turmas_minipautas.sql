-- ============================================================================
-- SIGRE / xCore-tiin — Migração Idempotente:
-- Salas Reais, Turmas Reais (partilha livre de sala, limite 45+ auditado),
-- Matrícula Transaccional Anti-Race Condition, Fluxo de Mini-Pautas e
-- Notificações Operacionais Persistentes.
--
-- INSTRUÇÕES:
--   Execute este ficheiro no SQL Editor do Supabase.
--   Seguro para múltiplas execuções (CREATE ... IF NOT EXISTS / ADD COLUMN IF NOT EXISTS).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. FUNÇÃO AUXILIAR DE PERMISSÕES (Director, Subdirector e Admin/DME)
-- Espelha exactamente canManageSchoolStructureAndPautas(user) no frontend.
-- ----------------------------------------------------------------------------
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
    lower(trim(coalesce(p_role, ''))) = 'admin'
    OR (
      lower(trim(coalesce(p_role, ''))) IN ('diretor', 'director')
      AND (
        coalesce(trim(p_school_role), '') = ''
        OR lower(trim(p_school_role)) IN (
          'diretor_geral',
          'director_geral',
          'subdiretor_pedagogico',
          'subdirector_pedagogico',
          'subdiretor_administrativo',
          'subdirector_administrativo'
        )
      )
    )
    OR lower(coalesce(p_cargo_title, '')) LIKE '%subdirector%'
    OR lower(coalesce(p_cargo_title, '')) LIKE '%subdiretor%'
    OR lower(coalesce(p_cargo_title, '')) LIKE '%director%'
    OR lower(coalesce(p_cargo_title, '')) LIKE '%diretor%';
$$;

-- ----------------------------------------------------------------------------
-- 2. SALAS FÍSICAS REAIS (public.rooms)
-- Suporta partilha livre entre várias classes e várias turmas, mesmo no mesmo turno.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rooms (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  ano_lectivo text NOT NULL DEFAULT '2026/2027',
  nome text,
  numero text,
  sala_pendente_confirmacao boolean NOT NULL DEFAULT false,
  estado text NOT NULL DEFAULT 'activa',
  tipo text DEFAULT 'Regular',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'supabase',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);

ALTER TABLE public.rooms
  ADD COLUMN IF NOT EXISTS school_id text,
  ADD COLUMN IF NOT EXISTS school_name text,
  ADD COLUMN IF NOT EXISTS ano_lectivo text NOT NULL DEFAULT '2026/2027',
  ADD COLUMN IF NOT EXISTS nome text,
  ADD COLUMN IF NOT EXISTS numero text,
  ADD COLUMN IF NOT EXISTS sala_pendente_confirmacao boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS estado text NOT NULL DEFAULT 'activa',
  ADD COLUMN IF NOT EXISTS tipo text DEFAULT 'Regular',
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_rooms_school_ano
  ON public.rooms (school_id, ano_lectivo);
CREATE INDEX IF NOT EXISTS idx_rooms_school_name
  ON public.rooms (school_name);
CREATE INDEX IF NOT EXISTS idx_rooms_pendente
  ON public.rooms (sala_pendente_confirmacao)
  WHERE sala_pendente_confirmacao = true;

-- ----------------------------------------------------------------------------
-- 3. TURMAS REAIS (public.turmas)
-- REGRA CRÍTICA:
--   - Unicidade na identidade da TURMA (escola + ano + modalidade + classe + curso + designação + turno).
--   - NUNCA criar constraint UNIQUE em (sala_id, turno): uma mesma sala física
--     pode alojar várias classes e várias turmas, inclusive no mesmo turno.
--   - Limite padrão de 45 alunos, editável acima de 45 por Director/Subdirector com auditoria.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.turmas (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  ano_lectivo text NOT NULL DEFAULT '2026/2027',
  sala_id text,
  sala text,
  nivel_ensino text,
  opcao_nivel text,
  modalidade text NOT NULL DEFAULT 'primario_regular',
  classe text,
  curso text NOT NULL DEFAULT '',
  designacao text,
  nome text,
  periodo text,
  turno text DEFAULT 'Manhã',
  horario_opcional text,
  capacidade integer DEFAULT 45,
  capacidade_maxima integer NOT NULL DEFAULT 45,
  capacidade_alterada_por text,
  capacidade_motivo text,
  capacidade_alterada_em timestamptz,
  origem_reconciliacao boolean NOT NULL DEFAULT false,
  teacher_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  teacher_names jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'Ativa',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'supabase',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);

ALTER TABLE public.turmas
  ADD COLUMN IF NOT EXISTS sala_id text,
  ADD COLUMN IF NOT EXISTS nivel_ensino text,
  ADD COLUMN IF NOT EXISTS opcao_nivel text,
  ADD COLUMN IF NOT EXISTS modalidade text NOT NULL DEFAULT 'primario_regular',
  ADD COLUMN IF NOT EXISTS curso text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS designacao text,
  ADD COLUMN IF NOT EXISTS turno text DEFAULT 'Manhã',
  ADD COLUMN IF NOT EXISTS horario_opcional text,
  ADD COLUMN IF NOT EXISTS capacidade_maxima integer NOT NULL DEFAULT 45,
  ADD COLUMN IF NOT EXISTS capacidade_alterada_por text,
  ADD COLUMN IF NOT EXISTS capacidade_motivo text,
  ADD COLUMN IF NOT EXISTS capacidade_alterada_em timestamptz,
  ADD COLUMN IF NOT EXISTS origem_reconciliacao boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS teacher_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS teacher_names jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_turmas_capacidade_maxima_pos'
  ) THEN
    ALTER TABLE public.turmas
      ADD CONSTRAINT chk_turmas_capacidade_maxima_pos
      CHECK (capacidade_maxima >= 1 AND capacidade_maxima <= 300);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'fk_turmas_sala_id_rooms'
  ) THEN
    ALTER TABLE public.turmas
      ADD CONSTRAINT fk_turmas_sala_id_rooms
      FOREIGN KEY (sala_id) REFERENCES public.rooms(id)
      ON UPDATE CASCADE ON DELETE RESTRICT
      NOT VALID;
  END IF;
END $$;

-- Índice de unicidade EXCLUSIVAMENTE na identidade da turma (permite partilha livre de sala_id)
CREATE UNIQUE INDEX IF NOT EXISTS uq_turmas_identidade_real
  ON public.turmas (
    lower(trim(coalesce(school_id, school_name, ''))),
    lower(trim(coalesce(ano_lectivo, '2026/2027'))),
    lower(trim(coalesce(modalidade, 'primario_regular'))),
    lower(trim(coalesce(classe, ''))),
    lower(trim(coalesce(curso, ''))),
    lower(trim(coalesce(designacao, nome, ''))),
    lower(trim(coalesce(turno, periodo, 'manhã')))
  )
  WHERE lower(coalesce(status, 'ativa')) NOT IN ('inativa', 'arquivada', 'removida');

CREATE INDEX IF NOT EXISTS idx_turmas_sala_id ON public.turmas (sala_id);
CREATE INDEX IF NOT EXISTS idx_turmas_school_modalidade_classe
  ON public.turmas (school_id, ano_lectivo, modalidade, classe);

-- ----------------------------------------------------------------------------
-- 4. MATRÍCULAS DE ALUNOS LIGADAS À TURMA REAL (public.students)
-- Apenas alunos com estado_matricula = 'activa' consomem vaga da turma.
-- ----------------------------------------------------------------------------
ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS turma_id text,
  ADD COLUMN IF NOT EXISTS sala_id text,
  ADD COLUMN IF NOT EXISTS estado_matricula text NOT NULL DEFAULT 'activa';

CREATE INDEX IF NOT EXISTS idx_students_turma_id_estado
  ON public.students (turma_id, estado_matricula);
CREATE INDEX IF NOT EXISTS idx_students_sala_id
  ON public.students (sala_id);

-- ----------------------------------------------------------------------------
-- 5. RPC TRANSACCIONAL ANTI-RACE CONDITION PARA MATRÍCULA COM LIMITE
-- Bloqueia a linha da turma (FOR UPDATE), conta apenas matrículas activas
-- (excluindo o próprio aluno em modo edição) e recusa explicitamente se lotada.
-- ----------------------------------------------------------------------------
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

  -- Lock exclusivo na linha da turma impede ultrapassar capacidade por cliques simultâneos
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
      '_updatedAt', v_now_ms
    );

  INSERT INTO public.students (
    id,
    school_id,
    school_name,
    escola,
    numero_documento,
    bi,
    turma_id,
    sala_id,
    turma,
    classe,
    status,
    estado_matricula,
    updated_at,
    updated_at_ms,
    sync_source,
    pending_firestore_sync,
    data
  ) VALUES (
    p_student_id,
    coalesce(v_turma.school_id, v_clean_payload ->> 'schoolId'),
    coalesce(v_turma.school_name, v_clean_payload ->> 'schoolName', v_clean_payload ->> 'escola'),
    coalesce(v_turma.school_name, v_clean_payload ->> 'escola', v_clean_payload ->> 'schoolName'),
    v_clean_payload ->> 'numeroDocumento',
    coalesce(v_clean_payload ->> 'bi', v_clean_payload ->> 'numeroDocumento'),
    v_turma.id,
    v_turma.sala_id,
    coalesce(v_turma.nome, 'Turma ' || coalesce(v_turma.designacao, 'A')),
    v_turma.classe,
    coalesce(v_clean_payload ->> 'status', 'Ativo'),
    coalesce(v_clean_payload ->> 'estadoMatricula', 'activa'),
    v_now,
    v_now_ms,
    'supabase',
    false,
    v_clean_payload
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

-- ----------------------------------------------------------------------------
-- 6. MINI-PAUTAS: ESTADOS, VERSIONAMENTO E HISTÓRICO AUDITÁVEL
-- Fluxo: rascunho -> submetida <-> devolvida -> reenviada -> aprovada
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mini_pautas_trimestrais (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  ano_lectivo text NOT NULL DEFAULT '2026/2027',
  teacher_id text,
  teacher_name text,
  classe text,
  turma text,
  disciplina text,
  escala_avaliacao text,
  estado text NOT NULL DEFAULT 'rascunho',
  versao integer NOT NULL DEFAULT 1,
  ultimo_motivo_devolucao text,
  ultima_resposta_professor text,
  devolvida_por text,
  devolvida_em timestamptz,
  aprovada_por text,
  aprovada_em timestamptz,
  historico jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'supabase',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);

ALTER TABLE public.mini_pautas_trimestrais
  ADD COLUMN IF NOT EXISTS escala_avaliacao text,
  ADD COLUMN IF NOT EXISTS estado text NOT NULL DEFAULT 'rascunho',
  ADD COLUMN IF NOT EXISTS versao integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS ultimo_motivo_devolucao text,
  ADD COLUMN IF NOT EXISTS ultima_resposta_professor text,
  ADD COLUMN IF NOT EXISTS devolvida_por text,
  ADD COLUMN IF NOT EXISTS devolvida_em timestamptz,
  ADD COLUMN IF NOT EXISTS aprovada_por text,
  ADD COLUMN IF NOT EXISTS aprovada_em timestamptz,
  ADD COLUMN IF NOT EXISTS historico jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_mini_pautas_estado_valido'
  ) THEN
    ALTER TABLE public.mini_pautas_trimestrais
      ADD CONSTRAINT chk_mini_pautas_estado_valido
      CHECK (estado IN ('rascunho', 'submetida', 'devolvida', 'reenviada', 'aprovada'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_mini_pautas_trim_estado
  ON public.mini_pautas_trimestrais (school_id, ano_lectivo, estado);
CREATE INDEX IF NOT EXISTS idx_mini_pautas_trim_teacher_estado
  ON public.mini_pautas_trimestrais (teacher_id, estado);

-- ----------------------------------------------------------------------------
-- 7. NOTIFICAÇÕES OPERACIONAIS PERSISTENTES (public.notificacoes_operacionais)
-- Separadas de toasts efémeros; sobrevivem ao F5 e ligam directamente à mini-pauta.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notificacoes_operacionais (
  id text PRIMARY KEY,
  user_id text,
  role_destino text NOT NULL,
  school_id text,
  school_name text,
  tipo text NOT NULL,
  entidade_id text NOT NULL,
  titulo text NOT NULL,
  mensagem text NOT NULL,
  classe text,
  turma text,
  disciplina text,
  trimestre text,
  lida boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'supabase',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_notificacoes_op_tipo'
  ) THEN
    ALTER TABLE public.notificacoes_operacionais
      ADD CONSTRAINT chk_notificacoes_op_tipo
      CHECK (tipo IN (
        'mini_pauta_submetida',
        'mini_pauta_devolvida',
        'mini_pauta_reenviada',
        'mini_pauta_aprovada'
      ));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_notif_op_school_role_lida
  ON public.notificacoes_operacionais (school_id, role_destino, lida, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notif_op_user_lida
  ON public.notificacoes_operacionais (user_id, lida, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notif_op_entidade
  ON public.notificacoes_operacionais (entidade_id);

-- ----------------------------------------------------------------------------
-- 8. TRIGGERS DE UPDATED_AT & RLS BASE (alinhado ao modelo existente SIGRE)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'sigre_set_updated_at_ms') THEN
    DROP TRIGGER IF EXISTS trg_rooms_updated_at_ms ON public.rooms;
    CREATE TRIGGER trg_rooms_updated_at_ms
      BEFORE INSERT OR UPDATE ON public.rooms
      FOR EACH ROW EXECUTE FUNCTION public.sigre_set_updated_at_ms();

    DROP TRIGGER IF EXISTS trg_notif_op_updated_at_ms ON public.notificacoes_operacionais;
    CREATE TRIGGER trg_notif_op_updated_at_ms
      BEFORE INSERT OR UPDATE ON public.notificacoes_operacionais
      FOR EACH ROW EXECUTE FUNCTION public.sigre_set_updated_at_ms();
  END IF;
END $$;

ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.turmas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mini_pautas_trimestrais ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notificacoes_operacionais ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl text;
  target_tables text[] := ARRAY['rooms', 'turmas', 'mini_pautas_trimestrais', 'notificacoes_operacionais'];
BEGIN
  FOREACH tbl IN ARRAY target_tables
  LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO anon, authenticated;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_rooms_read ON public.%I;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_rooms_write ON public.%I;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_turmas_read ON public.%I;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_turmas_write ON public.%I;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_mini_pautas_trim_read ON public.%I;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_mini_pautas_trim_write ON public.%I;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_notif_op_read ON public.%I;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_notif_op_write ON public.%I;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_global_select_%I ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_global_insert_%I ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_global_update_%I ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_global_delete_%I ON public.%I;', tbl, tbl);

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
    EXECUTE format(
      'CREATE POLICY sigre_global_delete_%I ON public.%I FOR DELETE USING (public.sigre_valid_id(id));',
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

-- ============================================================================
-- ROLLBACK SEGURO (executar apenas se necessário reverter esta migração):
--   DROP FUNCTION IF EXISTS public.matricular_aluno_com_limite(text, text, jsonb, boolean);
--   DROP INDEX IF EXISTS public.uq_turmas_identidade_real;
--   DROP TABLE IF EXISTS public.notificacoes_operacionais;
--   ALTER TABLE public.mini_pautas_trimestrais
--     DROP CONSTRAINT IF EXISTS chk_mini_pautas_estado_valido;
--   ALTER TABLE public.turmas
--     DROP CONSTRAINT IF EXISTS fk_turmas_sala_id_rooms,
--     DROP CONSTRAINT IF EXISTS chk_turmas_capacidade_maxima_pos;
-- ============================================================================
