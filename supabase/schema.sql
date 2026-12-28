-- ============================================================================
-- SIGRE Angola (Município de Quêssua) — Migração Completa Firestore → Supabase
-- Ficheiro: supabase_migration.sql
-- Versão: 2.0 (Idempotente: seguro para executar múltiplas vezes no SQL Editor)
--
-- Espelho de /supabase_migration.sql para manter o projeto sincronizado.
-- ============================================================================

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

CREATE OR REPLACE FUNCTION public.sigre_is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.role() = 'authenticated' AND (
    lower(coalesce(auth.jwt() ->> 'email', '')) IN (
      'dmedoquessua@gmail.com'
    )
    OR EXISTS (
      SELECT 1
      FROM public.admins a
      WHERE a.id = auth.uid()::text
         OR lower(coalesce(a.email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
    )
  );
$$;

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

CREATE TABLE IF NOT EXISTS public.students (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  escola text,
  numero_documento text,
  bi text,
  turma text,
  classe text,
  genero text,
  status text DEFAULT 'Ativo',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_students_updated_at ON public.students (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_students_school_id ON public.students (school_id);
CREATE INDEX IF NOT EXISTS idx_students_num_doc ON public.students (upper(numero_documento));
CREATE INDEX IF NOT EXISTS idx_students_bi ON public.students (upper(bi));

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

CREATE TABLE IF NOT EXISTS public.applications (
  id text PRIMARY KEY,
  user_id text,
  email text,
  bi_number text,
  app_type text,
  school_id text,
  school_name text,
  status text DEFAULT 'pendente',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_applications_updated_at ON public.applications (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_applications_status ON public.applications (status);
CREATE INDEX IF NOT EXISTS idx_applications_email ON public.applications (lower(email));
CREATE INDEX IF NOT EXISTS idx_applications_school_id ON public.applications (school_id);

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
CREATE INDEX IF NOT EXISTS idx_student_attendance_updated_at ON public.student_attendance (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_student_attendance_school_id ON public.student_attendance (school_id);
CREATE INDEX IF NOT EXISTS idx_student_attendance_turma_id ON public.student_attendance (turma_id);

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
CREATE INDEX IF NOT EXISTS idx_teacher_attendance_updated_at ON public.teacher_attendance (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_teacher_attendance_school_id ON public.teacher_attendance (school_id);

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
CREATE INDEX IF NOT EXISTS idx_attendance_notes_updated_at ON public.attendance_notes (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_notes_school_id ON public.attendance_notes (school_id);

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

CREATE TABLE IF NOT EXISTS public.rooms (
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
CREATE INDEX IF NOT EXISTS idx_rooms_updated_at ON public.rooms (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_rooms_school_id ON public.rooms (school_id);

CREATE TABLE IF NOT EXISTS public.classes (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  teacher_id text,
  status text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_classes_updated_at ON public.classes (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_classes_school_id ON public.classes (school_id);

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
CREATE INDEX IF NOT EXISTS idx_chat_channels_updated_at ON public.chat_channels (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_channels_school_id ON public.chat_channels (school_id);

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

CREATE TABLE IF NOT EXISTS public.stats (
  id text PRIMARY KEY,
  updated_at timestamptz NOT NULL DEFAULT now(),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);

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

CREATE TABLE IF NOT EXISTS public.rag_documents (
  id text PRIMARY KEY,
  title text NOT NULL DEFAULT 'Documento SIGRE',
  category text,
  author text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  sync_source text NOT NULL DEFAULT 'firestore',
  pending_firestore_sync boolean NOT NULL DEFAULT false,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_rag_documents_created_at ON public.rag_documents (created_at DESC);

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

DO $$
DECLARE
  tbl text;
  all_tables text[] := ARRAY[
    'schools', 'directors', 'dme_staff', 'staff', 'teachers', 'students',
    'users', 'admins', 'applications', 'quick_requests', 'efectividade',
    'declaracao_servico', 'grades', 'attendance', 'student_attendance',
    'teacher_attendance', 'attendance_notes', 'announcements', 'rooms',
    'classes', 'chat_channels', 'chat_messages', 'guias_ferias', 'guias_colocacao',
    'fichas_avaliacao', 'cadastro_docente', 'tombstones', 'audit_logs',
    'stats', 'meetings', 'meeting_participants', 'meeting_signals',
    'meeting_chat', 'backups', 'rag_documents', 'system_health'
  ];
BEGIN
  FOREACH tbl IN ARRAY all_tables
  LOOP
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();', tbl);
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS updated_at_ms bigint DEFAULT ((extract(epoch from now()) * 1000)::bigint);', tbl);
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

DO $$
DECLARE
  tbl text;
  standard_tables text[] := ARRAY[
    'directors', 'dme_staff', 'staff', 'teachers', 'students',
    'users', 'quick_requests', 'efectividade', 'declaracao_servico',
    'grades', 'attendance', 'student_attendance', 'teacher_attendance',
    'attendance_notes', 'announcements', 'rooms', 'classes',
    'chat_channels', 'chat_messages', 'guias_ferias', 'guias_colocacao', 'fichas_avaliacao',
    'cadastro_docente', 'tombstones', 'meetings', 'meeting_participants',
    'meeting_signals', 'meeting_chat'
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

ALTER TABLE public.applications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sigre_select_applications ON public.applications;
DROP POLICY IF EXISTS sigre_insert_applications ON public.applications;
DROP POLICY IF EXISTS sigre_update_applications ON public.applications;
DROP POLICY IF EXISTS sigre_delete_applications ON public.applications;
CREATE POLICY sigre_select_applications ON public.applications
  FOR SELECT USING (public.sigre_valid_id(id));
CREATE POLICY sigre_insert_applications ON public.applications
  FOR INSERT WITH CHECK (
    public.sigre_valid_id(id)
    AND public.sigre_valid_application_payload(data, status)
    AND public.sigre_valid_sync_source(sync_source)
    AND (email IS NULL OR length(email) <= 180)
  );
CREATE POLICY sigre_update_applications ON public.applications
  FOR UPDATE USING (public.sigre_valid_id(id))
  WITH CHECK (
    public.sigre_valid_id(id)
    AND public.sigre_valid_application_payload(data, status)
    AND public.sigre_valid_sync_source(sync_source)
    AND (email IS NULL OR length(email) <= 180)
  );
CREATE POLICY sigre_delete_applications ON public.applications
  FOR DELETE USING (public.sigre_valid_id(id));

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

ALTER TABLE public.rag_documents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sigre_select_rag ON public.rag_documents;
DROP POLICY IF EXISTS sigre_insert_rag ON public.rag_documents;
DROP POLICY IF EXISTS sigre_update_rag ON public.rag_documents;
DROP POLICY IF EXISTS sigre_delete_rag ON public.rag_documents;
CREATE POLICY sigre_select_rag ON public.rag_documents
  FOR SELECT USING (public.sigre_valid_id(id));
CREATE POLICY sigre_insert_rag ON public.rag_documents
  FOR INSERT WITH CHECK (
    public.sigre_valid_id(id)
    AND length(coalesce(title, '')) > 0
    AND length(title) <= 300
    AND public.sigre_bounded_jsonb(data)
    AND public.sigre_valid_sync_source(sync_source)
  );
CREATE POLICY sigre_update_rag ON public.rag_documents
  FOR UPDATE USING (public.sigre_valid_id(id))
  WITH CHECK (
    public.sigre_valid_id(id)
    AND length(coalesce(title, '')) > 0
    AND length(title) <= 300
    AND public.sigre_bounded_jsonb(data)
    AND public.sigre_valid_sync_source(sync_source)
  );
CREATE POLICY sigre_delete_rag ON public.rag_documents
  FOR DELETE USING (public.sigre_valid_id(id));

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

DO $$
DECLARE
  rt_tbl text;
  rt_tables text[] := ARRAY[
    'schools', 'directors', 'dme_staff', 'staff', 'teachers', 'students',
    'users', 'applications', 'homologacoes', 'quick_requests', 'efectividade',
    'declaracao_servico', 'grades', 'notas_alunos', 'mini_pautas_trimestrais',
    'mini_pautas_disciplinas', 'pautas_finais', 'attendance', 'student_attendance',
    'teacher_attendance', 'attendance_notes', 'announcements', 'rooms', 'classes',
    'periodos', 'turmas', 'chat_channels', 'chat_messages', 'guias_ferias',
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
    EXCEPTION
      WHEN OTHERS THEN NULL;
    END;
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I;', rt_tbl);
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END;
  END LOOP;
END $$;
