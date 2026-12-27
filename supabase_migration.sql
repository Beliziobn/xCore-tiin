-- ============================================================================
-- SIGRE Angola (Município de Quêssua) — Migração Completa Supabase PostgreSQL
-- Ficheiro: supabase_migration.sql
-- Versão: 3.0 (Idempotente: seguro para executar múltiplas vezes no SQL Editor)
--
-- O QUE ESTE SCRIPT FAZ:
-- 1. Cria funções auxiliares de validação e segurança (search_path protegido).
-- 2. Cria todas as 39 tabelas de domínio do SIGRE (incluindo módulos
--    pedagógicos, turmas/períodos, homologações, notificações operacionais e
--    `system_health` para monitorização).
-- 3. Garante `id text PRIMARY KEY` em todas as tabelas (impede duplicações em
--    upserts repetidos).
-- 4. Garante em TODAS as 39 tabelas os campos de sincronização:
--      - updated_at timestamptz DEFAULT now()
--      - sync_source text DEFAULT 'supabase'
--      - pending_firestore_sync boolean DEFAULT false
--    (incluindo ALTER TABLE IF EXISTS para atualizar bases já existentes).
-- 5. Aplica políticas RLS consistentes com `ENABLE ROW LEVEL SECURITY` e
--    `DROP POLICY IF EXISTS`.
-- 6. Ativa Supabase Realtime em todas as tabelas de sincronização ativa.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. FUNÇÕES AUXILIARES DE SEGURANÇA, VALIDAÇÃO E TRIGGERS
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
  SELECT coalesce(val, 'firestore') IN ('firestore', 'supabase', 'server', 'local', 'manual');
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
        AND (payload ->> 'logoSvg') !~* '(<script|<foreignObject|<iframe|javascript:)'
      )
    );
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
  IF NEW.updated_at IS NULL THEN
    NEW.updated_at := now();
  END IF;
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

CREATE OR REPLACE FUNCTION public.sigre_is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.role() = 'authenticated' AND (
    lower(coalesce(auth.jwt() ->> 'email', '')) IN (
      'dmedoquessua@gmail.com',
      'beliziodos20@gmail.com',
      'socienciadaeduca2018@gmail.com'
    )
    OR EXISTS (
      SELECT 1
      FROM public.admins a
      WHERE a.id = auth.uid()::text
         OR lower(coalesce(a.email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
    )
  );
$$;

-- ----------------------------------------------------------------------------
-- 2. TABELAS DE DOMÍNIO SIGRE (TODAS AS 39 TABELAS)
--    Padrão híbrido: colunas indexadas + documento integral em `data jsonb`
--    para persistência 100% sem perdas.
-- ----------------------------------------------------------------------------

-- 2.1 Escolas (/schools)
CREATE TABLE IF NOT EXISTS public.schools (
  id text PRIMARY KEY,
  name text,
  codigo_sige text,
  municipality text,
  location text,
  level text,
  director_name text,
  student_count integer DEFAULT 0,
  teacher_count integer DEFAULT 0,
  status text DEFAULT 'Ativa',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_schools_updated_at ON public.schools (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_schools_name ON public.schools (lower(name));
CREATE INDEX IF NOT EXISTS idx_schools_codigo_sige ON public.schools (upper(codigo_sige));

-- 2.2 Directores (/directors)
CREATE TABLE IF NOT EXISTS public.directors (
  id text PRIMARY KEY,
  email text,
  email_pessoal text,
  school_id text,
  school_name text,
  status text DEFAULT 'Ativo',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_directors_updated_at ON public.directors (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_directors_email ON public.directors (lower(email));
CREATE INDEX IF NOT EXISTS idx_directors_email_pessoal ON public.directors (lower(email_pessoal));
CREATE INDEX IF NOT EXISTS idx_directors_school_id ON public.directors (school_id);

-- 2.3 Quadro Técnico DME (/dme_staff)
CREATE TABLE IF NOT EXISTS public.dme_staff (
  id text PRIMARY KEY,
  email text,
  role text,
  status text DEFAULT 'Ativo',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_dme_staff_updated_at ON public.dme_staff (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_dme_staff_email ON public.dme_staff (lower(email));

-- 2.4 Outros Funcionários Não-Docentes (/staff)
CREATE TABLE IF NOT EXISTS public.staff (
  id text PRIMARY KEY,
  email text,
  school_id text,
  school_name text,
  bi_nif text,
  funcao text,
  municipio text,
  status text DEFAULT 'Ativo',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_staff_updated_at ON public.staff (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_staff_school_id ON public.staff (school_id);
CREATE INDEX IF NOT EXISTS idx_staff_bi_nif ON public.staff (upper(bi_nif));

-- 2.5 Docentes / Professores (/teachers)
CREATE TABLE IF NOT EXISTS public.teachers (
  id text PRIMARY KEY,
  email text,
  school_id text,
  escola_id text,
  school_name text,
  nome_escola text,
  bi_nif text,
  bi text,
  subject text,
  status text DEFAULT 'Ativo',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_teachers_updated_at ON public.teachers (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_teachers_school_id ON public.teachers (school_id);
CREATE INDEX IF NOT EXISTS idx_teachers_email ON public.teachers (lower(email));
CREATE INDEX IF NOT EXISTS idx_teachers_bi_nif ON public.teachers (upper(bi_nif));
CREATE INDEX IF NOT EXISTS idx_teachers_bi ON public.teachers (upper(bi));

-- 2.6 Alunos / Estudantes (/students)
CREATE TABLE IF NOT EXISTS public.students (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  escola text,
  numero_documento text,
  bi text,
  turma_id text,
  sala_id text,
  turma text,
  classe text,
  genero text,
  status text DEFAULT 'Ativo',
  estado_matricula text NOT NULL DEFAULT 'activa',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS turma_id text,
  ADD COLUMN IF NOT EXISTS sala_id text,
  ADD COLUMN IF NOT EXISTS estado_matricula text NOT NULL DEFAULT 'activa';
CREATE INDEX IF NOT EXISTS idx_students_updated_at ON public.students (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_students_school_id ON public.students (school_id);
CREATE INDEX IF NOT EXISTS idx_students_num_doc ON public.students (upper(numero_documento));
CREATE INDEX IF NOT EXISTS idx_students_bi ON public.students (upper(bi));
CREATE INDEX IF NOT EXISTS idx_students_turma_id_estado ON public.students (turma_id, estado_matricula);
CREATE INDEX IF NOT EXISTS idx_students_sala_id ON public.students (sala_id);

-- 2.7 Contas de Utilizadores (/users)
CREATE TABLE IF NOT EXISTS public.users (
  id text PRIMARY KEY,
  user_id text,
  auth_uid uuid,
  email text,
  role text,
  scope text,
  status text DEFAULT 'pendente',
  school_id text,
  bi_number text,
  account_validated boolean DEFAULT false,
  email_verified boolean DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_users_updated_at ON public.users (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_users_email ON public.users (lower(email));
CREATE INDEX IF NOT EXISTS idx_users_status ON public.users (status);
CREATE INDEX IF NOT EXISTS idx_users_auth_uid ON public.users (auth_uid);
CREATE INDEX IF NOT EXISTS idx_users_school_id ON public.users (school_id);

-- 2.8 Administradores de Sistema (/admins)
CREATE TABLE IF NOT EXISTS public.admins (
  id text PRIMARY KEY,
  email text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_admins_email ON public.admins (lower(email));

-- 2.9 Candidaturas e Homologações (/applications)
CREATE TABLE IF NOT EXISTS public.applications (
  id text PRIMARY KEY,
  user_id text,
  email text,
  bi_number text,
  app_type text,
  perfil text,
  classe text,
  school_id text,
  school_name text,
  status text DEFAULT 'pendente',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
ALTER TABLE public.applications
  ADD COLUMN IF NOT EXISTS school_name text,
  ADD COLUMN IF NOT EXISTS classe text,
  ADD COLUMN IF NOT EXISTS perfil text;
CREATE INDEX IF NOT EXISTS idx_applications_updated_at ON public.applications (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_applications_status ON public.applications (status);
CREATE INDEX IF NOT EXISTS idx_applications_email ON public.applications (lower(email));
CREATE INDEX IF NOT EXISTS idx_applications_school_id ON public.applications (school_id);
CREATE INDEX IF NOT EXISTS idx_applications_school_name ON public.applications (school_name);
CREATE INDEX IF NOT EXISTS idx_applications_classe ON public.applications (classe);
CREATE INDEX IF NOT EXISTS idx_applications_perfil ON public.applications (perfil);
CREATE INDEX IF NOT EXISTS idx_applications_app_type ON public.applications (app_type);

-- 2.10 Pedidos de Serviços Rápidos (/quickRequests)
CREATE TABLE IF NOT EXISTS public.quick_requests (
  id text PRIMARY KEY,
  protocol text,
  status text DEFAULT 'PENDENTE',
  target_school_id text,
  school_id text,
  request_type text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_quick_requests_updated_at ON public.quick_requests (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_quick_requests_status ON public.quick_requests (status);
CREATE INDEX IF NOT EXISTS idx_quick_requests_protocol ON public.quick_requests (upper(protocol));
CREATE INDEX IF NOT EXISTS idx_quick_requests_target_school ON public.quick_requests (target_school_id);

-- 2.11 Declarações de Efectividade (/efectividade)
CREATE TABLE IF NOT EXISTS public.efectividade (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  teacher_id text,
  status text,
  bi text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_efectividade_updated_at ON public.efectividade (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_efectividade_school_id ON public.efectividade (school_id);

-- 2.12 Declarações de Serviço (/declaracao_servico)
CREATE TABLE IF NOT EXISTS public.declaracao_servico (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  teacher_id text,
  status text,
  bi text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_declaracao_servico_updated_at ON public.declaracao_servico (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_declaracao_servico_school_id ON public.declaracao_servico (school_id);

-- 2.13 Notas, Pautas e Mini-Pautas (/grades)
CREATE TABLE IF NOT EXISTS public.grades (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  student_id text,
  teacher_id text,
  turma_id text,
  status text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_grades_updated_at ON public.grades (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_grades_school_id ON public.grades (school_id);
CREATE INDEX IF NOT EXISTS idx_grades_turma_id ON public.grades (turma_id);

-- 2.14 Assiduidade e Livro de Ponto (/attendance)
CREATE TABLE IF NOT EXISTS public.attendance (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  student_id text,
  teacher_id text,
  turma_id text,
  status text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_attendance_updated_at ON public.attendance (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_school_id ON public.attendance (school_id);

-- 2.15 Anúncios e Circulares (/announcements)
CREATE TABLE IF NOT EXISTS public.announcements (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  status text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_announcements_updated_at ON public.announcements (updated_at DESC);

-- 2.16 Salas de Aula (/rooms)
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
  status text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
ALTER TABLE public.rooms
  ADD COLUMN IF NOT EXISTS ano_lectivo text NOT NULL DEFAULT '2026/2027',
  ADD COLUMN IF NOT EXISTS nome text,
  ADD COLUMN IF NOT EXISTS numero text,
  ADD COLUMN IF NOT EXISTS sala_pendente_confirmacao boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS estado text NOT NULL DEFAULT 'activa',
  ADD COLUMN IF NOT EXISTS tipo text DEFAULT 'Regular',
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS idx_rooms_updated_at ON public.rooms (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_rooms_school_id ON public.rooms (school_id);
CREATE INDEX IF NOT EXISTS idx_rooms_school_ano ON public.rooms (school_id, ano_lectivo);
CREATE INDEX IF NOT EXISTS idx_rooms_school_name ON public.rooms (school_name);

-- 2.17 Classes (/classes)
CREATE TABLE IF NOT EXISTS public.classes (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  teacher_id text,
  classe text,
  nivel text,
  ciclo text,
  regime text,
  ano_lectivo text,
  status text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
ALTER TABLE public.classes
  ADD COLUMN IF NOT EXISTS classe text,
  ADD COLUMN IF NOT EXISTS nivel text,
  ADD COLUMN IF NOT EXISTS ciclo text,
  ADD COLUMN IF NOT EXISTS regime text,
  ADD COLUMN IF NOT EXISTS ano_lectivo text;
CREATE INDEX IF NOT EXISTS idx_classes_updated_at ON public.classes (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_classes_school_id ON public.classes (school_id);
CREATE INDEX IF NOT EXISTS idx_classes_classe ON public.classes (classe);
CREATE INDEX IF NOT EXISTS idx_classes_nivel ON public.classes (nivel);
CREATE INDEX IF NOT EXISTS idx_classes_status ON public.classes (status);

-- 2.18 Mensagens de Chat Institucional (/chatMessages)
CREATE TABLE IF NOT EXISTS public.chat_messages (
  id text PRIMARY KEY,
  room_id text,
  sender_id text,
  school_id text,
  status text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_chat_messages_updated_at ON public.chat_messages (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_messages_room_id ON public.chat_messages (room_id);

-- 2.19 Guias de Férias (/guias_ferias)
CREATE TABLE IF NOT EXISTS public.guias_ferias (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  teacher_id text,
  bi text,
  status text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_guias_ferias_updated_at ON public.guias_ferias (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_guias_ferias_school_id ON public.guias_ferias (school_id);

-- 2.20 Guias de Colocação (/guias_colocacao)
CREATE TABLE IF NOT EXISTS public.guias_colocacao (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  teacher_id text,
  bi text,
  status text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_guias_colocacao_updated_at ON public.guias_colocacao (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_guias_colocacao_school_id ON public.guias_colocacao (school_id);

-- 2.21 Fichas de Avaliação de Desempenho (/fichas_avaliacao)
CREATE TABLE IF NOT EXISTS public.fichas_avaliacao (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  teacher_id text,
  bi text,
  status text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_fichas_avaliacao_updated_at ON public.fichas_avaliacao (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_fichas_avaliacao_school_id ON public.fichas_avaliacao (school_id);

-- 2.22 Cadastro Docente e Vagas (/cadastro_docente)
CREATE TABLE IF NOT EXISTS public.cadastro_docente (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  bi text,
  status text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_cadastro_docente_updated_at ON public.cadastro_docente (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_cadastro_docente_bi ON public.cadastro_docente (upper(bi));

-- 2.23 Tombstones / Marcadores de Exclusão (/tombstones)
CREATE TABLE IF NOT EXISTS public.tombstones (
  id text PRIMARY KEY,
  key text,
  col text,
  entity_id text,
  deleted_at timestamptz DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_tombstones_updated_at ON public.tombstones (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_tombstones_col_entity ON public.tombstones (col, entity_id);

-- 2.24 Trilha de Auditoria Imutável (/audit_logs)
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id text PRIMARY KEY,
  action text,
  severity text DEFAULT 'INFO',
  actor_id text,
  actor_role text,
  target_id text,
  target_type text,
  timestamp timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON public.audit_logs (timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON public.audit_logs (actor_id);

-- 2.25 Estatísticas Agregadas do Painel (/stats)
CREATE TABLE IF NOT EXISTS public.stats (
  id text PRIMARY KEY,
  updated_at timestamptz NOT NULL DEFAULT now(),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);

-- 2.26 Salas de Reunião WebRTC (/meetings)
CREATE TABLE IF NOT EXISTS public.meetings (
  id text PRIMARY KEY,
  title text,
  host_name text,
  host_id text,
  school_name text,
  status text DEFAULT 'active',
  participant_count integer DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_meetings_updated_at ON public.meetings (updated_at DESC);

-- 2.27 Participantes de Reunião (/meetings/{roomId}/participants)
CREATE TABLE IF NOT EXISTS public.meeting_participants (
  id text PRIMARY KEY,
  room_id text NOT NULL,
  socket_id text,
  last_seen bigint,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_meeting_participants_room ON public.meeting_participants (room_id);

-- 2.28 Sinalização WebRTC (/meetings/{roomId}/signals)
CREATE TABLE IF NOT EXISTS public.meeting_signals (
  id text PRIMARY KEY,
  room_id text NOT NULL,
  from_peer_id text,
  to_peer_id text,
  payload text,
  created_at_ms bigint,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_meeting_signals_room_to ON public.meeting_signals (room_id, to_peer_id);

-- 2.29 Chat de Reunião (/meetings/{roomId}/chat)
CREATE TABLE IF NOT EXISTS public.meeting_chat (
  id text PRIMARY KEY,
  room_id text NOT NULL,
  created_at_ms bigint,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_meeting_chat_room ON public.meeting_chat (room_id, created_at_ms ASC);

-- 2.30 Cofre de Backups Imutável (/backups)
CREATE TABLE IF NOT EXISTS public.backups (
  id text PRIMARY KEY,
  filename text,
  actor text NOT NULL DEFAULT 'sistema',
  label text,
  size_bytes bigint DEFAULT 0,
  created_at_ms bigint,
  timestamp timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_backups_timestamp ON public.backups (timestamp DESC);

-- 2.31 Períodos Escolares (/periodos)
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

-- 2.32 Turmas Reais (/turmas)
CREATE TABLE IF NOT EXISTS public.turmas (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  classe_id text,
  classe text,
  periodo_id text,
  periodo text,
  nome text,
  designacao text,
  sala_id text,
  sala text,
  nivel_ensino text,
  opcao_nivel text,
  modalidade text NOT NULL DEFAULT 'primario_regular',
  curso text NOT NULL DEFAULT '',
  turno text DEFAULT 'Manhã',
  horario_opcional text,
  teacher_id text,
  teacher_name text,
  teacher_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  teacher_names jsonb NOT NULL DEFAULT '[]'::jsonb,
  capacidade integer DEFAULT 45,
  capacidade_maxima integer NOT NULL DEFAULT 45,
  capacidade_alterada_por text,
  capacidade_motivo text,
  capacidade_alterada_em timestamptz,
  origem_reconciliacao boolean NOT NULL DEFAULT false,
  ano_lectivo text DEFAULT '2026/2027',
  status text DEFAULT 'Ativa',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'supabase',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_turmas_school_id ON public.turmas (school_id);
CREATE INDEX IF NOT EXISTS idx_turmas_classe ON public.turmas (classe);
CREATE INDEX IF NOT EXISTS idx_turmas_sala_id ON public.turmas (sala_id);
CREATE INDEX IF NOT EXISTS idx_turmas_teacher_id ON public.turmas (teacher_id);
CREATE INDEX IF NOT EXISTS idx_turmas_ano_lectivo ON public.turmas (ano_lectivo);
CREATE INDEX IF NOT EXISTS idx_turmas_status ON public.turmas (status);
CREATE INDEX IF NOT EXISTS idx_turmas_updated_at ON public.turmas (updated_at DESC);

-- 2.33 Notas de Alunos (/notas_alunos)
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
CREATE INDEX IF NOT EXISTS idx_notas_alunos_updated_at ON public.notas_alunos (updated_at DESC);

-- 2.34 Mini-Pautas Trimestrais (/mini_pautas_trimestrais)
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
  escala_avaliacao text,
  estado text DEFAULT 'rascunho',
  versao integer NOT NULL DEFAULT 1,
  ultimo_motivo_devolucao text,
  ultima_resposta_professor text,
  devolvida_por text,
  devolvida_em timestamptz,
  aprovada_por text,
  aprovada_em timestamptz,
  historico jsonb NOT NULL DEFAULT '[]'::jsonb,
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
CREATE INDEX IF NOT EXISTS idx_mini_pautas_trim_status ON public.mini_pautas_trimestrais (status);
CREATE INDEX IF NOT EXISTS idx_mini_pautas_trim_updated_at ON public.mini_pautas_trimestrais (updated_at DESC);

-- 2.35 Mini-Pautas por Disciplina (/mini_pautas_disciplinas)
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
CREATE INDEX IF NOT EXISTS idx_mini_pautas_disc_updated_at ON public.mini_pautas_disciplinas (updated_at DESC);

-- 2.36 Pautas Finais (/pautas_finais)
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
CREATE INDEX IF NOT EXISTS idx_pautas_finais_updated_at ON public.pautas_finais (updated_at DESC);

-- 2.37 Homologações (/homologacoes)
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
CREATE INDEX IF NOT EXISTS idx_homologacoes_email ON public.homologacoes (lower(email));
CREATE INDEX IF NOT EXISTS idx_homologacoes_updated_at ON public.homologacoes (updated_at DESC);

-- 2.38 Notificações Operacionais Persistentes (/notificacoes_operacionais)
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
CREATE INDEX IF NOT EXISTS idx_notif_op_school_role_lida ON public.notificacoes_operacionais (school_id, role_destino, lida, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notif_op_user_lida ON public.notificacoes_operacionais (user_id, lida, created_at DESC);

-- 2.39 Saúde do Sistema e Monitorização (system_health)
CREATE TABLE IF NOT EXISTS public.system_health (
  id text PRIMARY KEY,
  active_backend text NOT NULL DEFAULT 'supabase'
    CHECK (active_backend IN ('firestore', 'supabase', 'hybrid')),
  firestore_status text NOT NULL DEFAULT 'online'
    CHECK (firestore_status IN ('online', 'degraded', 'quota_exceeded', 'offline')),
  supabase_status text NOT NULL DEFAULT 'online'
    CHECK (supabase_status IN ('online', 'degraded', 'offline')),
  failover_active boolean NOT NULL DEFAULT false,
  firestore_quota_exceeded boolean NOT NULL DEFAULT false,
  last_error text,
  last_firestore_check timestamptz,
  last_supabase_check timestamptz,
  last_failover_at timestamptz,
  pending_sync_count integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  sync_source text NOT NULL DEFAULT 'supabase',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);

ALTER TABLE public.system_health
  ADD COLUMN IF NOT EXISTS firestore_quota_exceeded boolean NOT NULL DEFAULT false;

INSERT INTO public.system_health (id, active_backend, firestore_status, supabase_status, failover_active, firestore_quota_exceeded, sync_source, pending_firestore_sync, data)
VALUES ('primary', 'supabase', 'online', 'online', false, false, 'supabase', false, '{}'::jsonb)
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. ATUALIZAÇÃO SEGURA PARA BASES EXISTENTES (GARANTE COLUNAS DE SYNC + ÍNDICES)
--    Se alguma tabela já existia sem os novos campos, adiciona automaticamente.
-- ----------------------------------------------------------------------------

DO $$
DECLARE
  tbl text;
  all_tables text[] := ARRAY[
    'schools', 'directors', 'dme_staff', 'staff', 'teachers', 'students',
    'users', 'admins', 'applications', 'homologacoes', 'quick_requests',
    'efectividade', 'declaracao_servico', 'grades', 'notas_alunos',
    'mini_pautas_trimestrais', 'mini_pautas_disciplinas', 'pautas_finais',
    'attendance', 'announcements', 'rooms', 'classes', 'periodos', 'turmas',
    'chat_messages', 'guias_ferias', 'guias_colocacao', 'fichas_avaliacao',
    'cadastro_docente', 'tombstones', 'audit_logs', 'stats', 'meetings',
    'meeting_participants', 'meeting_signals', 'meeting_chat', 'backups',
    'notificacoes_operacionais', 'system_health'
  ];
BEGIN
  FOREACH tbl IN ARRAY all_tables
  LOOP
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();', tbl);
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS sync_source text DEFAULT ''supabase'';', tbl);
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS pending_firestore_sync boolean DEFAULT false;', tbl);
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN updated_at SET DEFAULT now();', tbl);
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN sync_source SET DEFAULT ''supabase'';', tbl);
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN pending_firestore_sync SET DEFAULT false;', tbl);
    EXECUTE format(
      'CREATE INDEX IF NOT EXISTS %I ON public.%I (pending_firestore_sync) WHERE pending_firestore_sync = true;',
      'idx_' || tbl || '_pending_sync',
      tbl
    );
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I;', 'trg_' || tbl || '_updated_at', tbl);
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.sigre_set_updated_at();',
      'trg_' || tbl || '_updated_at',
      tbl
    );
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 4. FUNÇÃO ATÓMICA DE INCREMENTO DE ESTATÍSTICAS DO PAINEL (stats/dashboard)
-- ----------------------------------------------------------------------------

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
  SET data = next_data,
      updated_at = now(),
      sync_source = 'supabase',
      pending_firestore_sync = true
  WHERE id = 'dashboard';

  RETURN next_data;
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. ROW LEVEL SECURITY (RLS) TRADUZIDO DE `firestore.rules`
--
-- NOTA: Tal como documentado em `firestore.rules`, o SIGRE autentica contas
-- institucionais via verificação interna da aplicação (sem exigir sessão
-- Supabase Auth JWT obrigatória neste momento). Por isso, as políticas abaixo
-- aplicam validação rigorosa de IDs, limites de payload, sanitização de SVG,
-- enums de estado, imutabilidade de `audit_logs`/`backups`, proteção de `admins`
-- e bloqueio de remoção em `stats`/`system_health` — idêntico ao Firestore.
--
-- Quando concluir a transição para Supabase Auth JWT, descomente o bloco
-- opcional no final do ficheiro (Secção 7) para exigir `auth.role() = 'authenticated'`.
-- ----------------------------------------------------------------------------

-- 5.1 Tabelas padrão de domínio (CRUD validado por ID, payload e sync_source)
DO $$
DECLARE
  tbl text;
  standard_tables text[] := ARRAY[
    'directors', 'dme_staff', 'staff', 'teachers', 'students',
    'users', 'quick_requests', 'efectividade', 'declaracao_servico',
    'grades', 'notas_alunos', 'mini_pautas_trimestrais',
    'mini_pautas_disciplinas', 'pautas_finais', 'attendance',
    'announcements', 'rooms', 'classes', 'periodos', 'turmas',
    'chat_messages', 'guias_ferias', 'guias_colocacao', 'fichas_avaliacao',
    'cadastro_docente', 'tombstones', 'meetings', 'meeting_participants',
    'meeting_signals', 'meeting_chat', 'notificacoes_operacionais'
  ];
BEGIN
  FOREACH tbl IN ARRAY standard_tables
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_select_%I ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_insert_%I ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_update_%I ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_delete_%I ON public.%I;', tbl, tbl);

    EXECUTE format(
      'CREATE POLICY sigre_select_%I ON public.%I FOR SELECT USING (public.sigre_valid_id(id));',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY sigre_insert_%I ON public.%I FOR INSERT WITH CHECK (public.sigre_valid_id(id) AND public.sigre_bounded_jsonb(data) AND public.sigre_valid_sync_source(sync_source));',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY sigre_update_%I ON public.%I FOR UPDATE USING (public.sigre_valid_id(id)) WITH CHECK (public.sigre_valid_id(id) AND public.sigre_bounded_jsonb(data) AND public.sigre_valid_sync_source(sync_source));',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY sigre_delete_%I ON public.%I FOR DELETE USING (public.sigre_valid_id(id));',
      tbl, tbl
    );
  END LOOP;
END $$;

-- 5.2 schools (validação de nome <= 200 e logoSvg sem scripts/XSS)
ALTER TABLE public.schools ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sigre_select_schools ON public.schools;
DROP POLICY IF EXISTS sigre_insert_schools ON public.schools;
DROP POLICY IF EXISTS sigre_update_schools ON public.schools;
DROP POLICY IF EXISTS sigre_delete_schools ON public.schools;
CREATE POLICY sigre_select_schools ON public.schools
  FOR SELECT USING (public.sigre_valid_id(id));
CREATE POLICY sigre_insert_schools ON public.schools
  FOR INSERT WITH CHECK (
    public.sigre_valid_id(id)
    AND public.sigre_safe_school_payload(data)
    AND public.sigre_valid_sync_source(sync_source)
    AND (name IS NULL OR length(name) <= 200)
  );
CREATE POLICY sigre_update_schools ON public.schools
  FOR UPDATE USING (public.sigre_valid_id(id))
  WITH CHECK (
    public.sigre_valid_id(id)
    AND public.sigre_safe_school_payload(data)
    AND public.sigre_valid_sync_source(sync_source)
    AND (name IS NULL OR length(name) <= 200)
  );
CREATE POLICY sigre_delete_schools ON public.schools
  FOR DELETE USING (public.sigre_valid_id(id));

-- 5.3 applications e homologacoes (validação de email <= 180 e enum de status)
DO $$
DECLARE
  app_tbl text;
  app_tables text[] := ARRAY['applications', 'homologacoes'];
BEGIN
  FOREACH app_tbl IN ARRAY app_tables
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', app_tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_select_%I ON public.%I;', app_tbl, app_tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_insert_%I ON public.%I;', app_tbl, app_tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_update_%I ON public.%I;', app_tbl, app_tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_delete_%I ON public.%I;', app_tbl, app_tbl);

    EXECUTE format(
      'CREATE POLICY sigre_select_%I ON public.%I FOR SELECT USING (public.sigre_valid_id(id));',
      app_tbl, app_tbl
    );
    EXECUTE format(
      'CREATE POLICY sigre_insert_%I ON public.%I FOR INSERT WITH CHECK (public.sigre_valid_id(id) AND public.sigre_valid_application_payload(data, status) AND public.sigre_valid_sync_source(sync_source) AND (email IS NULL OR length(email) <= 180));',
      app_tbl, app_tbl
    );
    EXECUTE format(
      'CREATE POLICY sigre_update_%I ON public.%I FOR UPDATE USING (public.sigre_valid_id(id)) WITH CHECK (public.sigre_valid_id(id) AND public.sigre_valid_application_payload(data, status) AND public.sigre_valid_sync_source(sync_source) AND (email IS NULL OR length(email) <= 180));',
      app_tbl, app_tbl
    );
    EXECUTE format(
      'CREATE POLICY sigre_delete_%I ON public.%I FOR DELETE USING (public.sigre_valid_id(id));',
      app_tbl, app_tbl
    );
  END LOOP;
END $$;

-- 5.4 admins (estritamente restrita — zero escalação de privilégio anónima)
ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sigre_select_admins ON public.admins;
DROP POLICY IF EXISTS sigre_write_admins ON public.admins;
DROP POLICY IF EXISTS sigre_insert_admins ON public.admins;
DROP POLICY IF EXISTS sigre_update_admins ON public.admins;
DROP POLICY IF EXISTS sigre_delete_admins ON public.admins;
CREATE POLICY sigre_select_admins ON public.admins
  FOR SELECT USING (auth.role() = 'authenticated' AND public.sigre_valid_id(id));
CREATE POLICY sigre_insert_admins ON public.admins
  FOR INSERT WITH CHECK (public.sigre_is_admin() AND public.sigre_valid_id(id));
CREATE POLICY sigre_update_admins ON public.admins
  FOR UPDATE USING (public.sigre_is_admin() AND public.sigre_valid_id(id))
  WITH CHECK (public.sigre_is_admin() AND public.sigre_valid_id(id));
CREATE POLICY sigre_delete_admins ON public.admins
  FOR DELETE USING (public.sigre_is_admin() AND public.sigre_valid_id(id));

-- 5.5 audit_logs (imutável / append-only: sem UPDATE nem DELETE)
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sigre_select_audit_logs ON public.audit_logs;
DROP POLICY IF EXISTS sigre_insert_audit_logs ON public.audit_logs;
DROP POLICY IF EXISTS sigre_update_audit_logs ON public.audit_logs;
DROP POLICY IF EXISTS sigre_delete_audit_logs ON public.audit_logs;
CREATE POLICY sigre_select_audit_logs ON public.audit_logs
  FOR SELECT USING (public.sigre_valid_id(id));
CREATE POLICY sigre_insert_audit_logs ON public.audit_logs
  FOR INSERT WITH CHECK (
    public.sigre_valid_id(id)
    AND public.sigre_bounded_jsonb(data)
    AND public.sigre_valid_sync_source(sync_source)
  );

-- 5.6 stats (leitura, criação e atualização; sem DELETE)
ALTER TABLE public.stats ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sigre_select_stats ON public.stats;
DROP POLICY IF EXISTS sigre_insert_stats ON public.stats;
DROP POLICY IF EXISTS sigre_update_stats ON public.stats;
DROP POLICY IF EXISTS sigre_delete_stats ON public.stats;
CREATE POLICY sigre_select_stats ON public.stats
  FOR SELECT USING (public.sigre_valid_id(id));
CREATE POLICY sigre_insert_stats ON public.stats
  FOR INSERT WITH CHECK (
    public.sigre_valid_id(id)
    AND public.sigre_bounded_jsonb(data)
    AND public.sigre_valid_sync_source(sync_source)
  );
CREATE POLICY sigre_update_stats ON public.stats
  FOR UPDATE USING (public.sigre_valid_id(id))
  WITH CHECK (
    public.sigre_valid_id(id)
    AND public.sigre_bounded_jsonb(data)
    AND public.sigre_valid_sync_source(sync_source)
  );

-- 5.7 backups (imutável / append-only: actor obrigatório <= 180; sem UPDATE nem DELETE)
ALTER TABLE public.backups ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sigre_select_backups ON public.backups;
DROP POLICY IF EXISTS sigre_insert_backups ON public.backups;
DROP POLICY IF EXISTS sigre_update_backups ON public.backups;
DROP POLICY IF EXISTS sigre_delete_backups ON public.backups;
CREATE POLICY sigre_select_backups ON public.backups
  FOR SELECT USING (public.sigre_valid_id(id));
CREATE POLICY sigre_insert_backups ON public.backups
  FOR INSERT WITH CHECK (
    public.sigre_valid_id(id)
    AND length(coalesce(actor, '')) > 0
    AND length(actor) <= 180
    AND public.sigre_bounded_jsonb(data)
    AND public.sigre_valid_sync_source(sync_source)
  );

-- 5.8 system_health (monitorização de saúde do sistema; sem DELETE)
ALTER TABLE public.system_health ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sigre_select_system_health ON public.system_health;
DROP POLICY IF EXISTS sigre_insert_system_health ON public.system_health;
DROP POLICY IF EXISTS sigre_update_system_health ON public.system_health;
DROP POLICY IF EXISTS sigre_delete_system_health ON public.system_health;
CREATE POLICY sigre_select_system_health ON public.system_health
  FOR SELECT USING (public.sigre_valid_id(id));
CREATE POLICY sigre_insert_system_health ON public.system_health
  FOR INSERT WITH CHECK (
    public.sigre_valid_id(id)
    AND active_backend IN ('firestore', 'supabase', 'hybrid')
    AND firestore_status IN ('online', 'degraded', 'quota_exceeded', 'offline')
    AND supabase_status IN ('online', 'degraded', 'offline')
    AND public.sigre_bounded_jsonb(data)
    AND public.sigre_valid_sync_source(sync_source)
  );
CREATE POLICY sigre_update_system_health ON public.system_health
  FOR UPDATE USING (public.sigre_valid_id(id))
  WITH CHECK (
    public.sigre_valid_id(id)
    AND active_backend IN ('firestore', 'supabase', 'hybrid')
    AND firestore_status IN ('online', 'degraded', 'quota_exceeded', 'offline')
    AND supabase_status IN ('online', 'degraded', 'offline')
    AND public.sigre_bounded_jsonb(data)
    AND public.sigre_valid_sync_source(sync_source)
  );

-- ----------------------------------------------------------------------------
-- 6. SUPABASE REALTIME (PUBLICAÇÃO PARA SINCRONIZAÇÃO EM TEMPO REAL)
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
    'guias_colocacao', 'fichas_avaliacao', 'cadastro_docente',
    'audit_logs', 'tombstones', 'stats', 'meetings',
    'meeting_participants', 'meeting_signals', 'meeting_chat',
    'notificacoes_operacionais', 'system_health'
  ];
BEGIN
  FOREACH rt_tbl IN ARRAY rt_tables
  LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I;', rt_tbl);
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END;
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 7. OPCIONAL: ENDURECIMENTO ESTRITO COM SUPABASE AUTH JWT
--    Execute apenas DEPOIS que 100% dos utilizadores iniciarem sessão via
--    Supabase Auth (caso contrário, bloqueia o login institucional atual).
-- ----------------------------------------------------------------------------
/*
DO $$
DECLARE
  tbl text;
  protected_tables text[] := ARRAY[
    'directors', 'dme_staff', 'staff', 'teachers', 'students',
    'users', 'efectividade', 'declaracao_servico', 'grades',
    'notas_alunos', 'mini_pautas_trimestrais', 'mini_pautas_disciplinas',
    'pautas_finais', 'attendance', 'guias_ferias', 'guias_colocacao',
    'fichas_avaliacao', 'cadastro_docente', 'tombstones', 'backups'
  ];
BEGIN
  FOREACH tbl IN ARRAY protected_tables
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS sigre_delete_%I ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY sigre_delete_%I ON public.%I FOR DELETE USING (public.sigre_is_admin() AND public.sigre_valid_id(id));',
      tbl, tbl
    );
  END LOOP;
END $$;
*/

-- ----------------------------------------------------------------------------
-- FIM DA MIGRAÇÃO SIGRE — 39 tabelas, RLS e Realtime prontos.
-- ----------------------------------------------------------------------------
