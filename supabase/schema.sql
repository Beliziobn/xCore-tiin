-- ============================================================================
-- SIGRE Angola (Município de Quêssua) - Esquema Completo PostgreSQL / Supabase
-- Migração integral do Cloud Firestore + Firebase Auth para Supabase
-- Execute este script no SQL Editor do seu projeto Supabase antes de ativar
-- as variáveis VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.
-- ============================================================================

-- 1. FUNÇÕES AUXILIARES DE SEGURANÇA & VALIDAÇÃO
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

CREATE OR REPLACE FUNCTION public.sigre_safe_school_payload(payload jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT public.sigre_bounded_jsonb(payload)
    AND (
      NOT (payload ? 'logoSvg')
      OR (
        jsonb_typeof(payload -> 'logoSvg') = 'string'
        AND length(payload ->> 'logoSvg') <= 32768
        AND (payload ->> 'logoSvg') !~* '(<script|<foreignObject|<iframe|javascript:)'
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.sigre_is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT auth.role() = 'authenticated' AND (
    lower(coalesce(auth.jwt() ->> 'email', '')) IN (
      'dmedoquessua@gmail.com',
      'beliziodos20@gmail.com',
      'socienciadaeduca2018@gmail.com'
    )
    OR EXISTS (
      SELECT 1 FROM public.admins a
      WHERE a.id = auth.uid()::text
         OR lower(coalesce(a.email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
    )
  );
$$;

-- 2. TABELAS DE DOMÍNIO SIGRE (TODAS AS COLEÇÕES)

CREATE TABLE IF NOT EXISTS public.schools (
  id text PRIMARY KEY,
  name text,
  codigo_sige text,
  status text DEFAULT 'Ativa',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_schools_updated_at ON public.schools (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_schools_name ON public.schools (lower(name));

CREATE TABLE IF NOT EXISTS public.directors (
  id text PRIMARY KEY,
  email text,
  email_pessoal text,
  school_id text,
  school_name text,
  status text DEFAULT 'Ativo',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_directors_updated_at ON public.directors (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_directors_email ON public.directors (lower(email));
CREATE INDEX IF NOT EXISTS idx_directors_email_pessoal ON public.directors (lower(email_pessoal));

CREATE TABLE IF NOT EXISTS public.dme_staff (
  id text PRIMARY KEY,
  email text,
  role text,
  status text DEFAULT 'Ativo',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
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
  status text DEFAULT 'Ativo',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_staff_updated_at ON public.staff (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_staff_school_id ON public.staff (school_id);

CREATE TABLE IF NOT EXISTS public.teachers (
  id text PRIMARY KEY,
  email text,
  school_id text,
  escola_id text,
  school_name text,
  nome_escola text,
  bi_nif text,
  bi text,
  status text DEFAULT 'Ativo',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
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
  status text DEFAULT 'Ativo',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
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
  status text DEFAULT 'pendente',
  school_id text,
  bi_number text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_users_updated_at ON public.users (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_users_email ON public.users (lower(email));
CREATE INDEX IF NOT EXISTS idx_users_status ON public.users (status);
CREATE INDEX IF NOT EXISTS idx_users_auth_uid ON public.users (auth_uid);

CREATE TABLE IF NOT EXISTS public.admins (
  id text PRIMARY KEY,
  email text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.applications (
  id text PRIMARY KEY,
  user_id text,
  email text,
  bi_number text,
  app_type text,
  school_id text,
  status text DEFAULT 'pendente',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_applications_updated_at ON public.applications (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_applications_status ON public.applications (status);
CREATE INDEX IF NOT EXISTS idx_applications_email ON public.applications (lower(email));

CREATE TABLE IF NOT EXISTS public.quick_requests (
  id text PRIMARY KEY,
  protocol text,
  status text DEFAULT 'PENDENTE',
  target_school_id text,
  school_id text,
  request_type text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_quick_requests_updated_at ON public.quick_requests (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_quick_requests_status ON public.quick_requests (status);
CREATE INDEX IF NOT EXISTS idx_quick_requests_protocol ON public.quick_requests (upper(protocol));
CREATE INDEX IF NOT EXISTS idx_quick_requests_target_school ON public.quick_requests (target_school_id);

CREATE TABLE IF NOT EXISTS public.efectividade (
  id text PRIMARY KEY,
  school_id text,
  teacher_id text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_efectividade_updated_at ON public.efectividade (updated_at DESC);

CREATE TABLE IF NOT EXISTS public.declaracao_servico (
  id text PRIMARY KEY,
  school_id text,
  teacher_id text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_declaracao_servico_updated_at ON public.declaracao_servico (updated_at DESC);

CREATE TABLE IF NOT EXISTS public.grades (
  id text PRIMARY KEY,
  school_id text,
  student_id text,
  teacher_id text,
  turma_id text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_grades_updated_at ON public.grades (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_grades_school_id ON public.grades (school_id);

CREATE TABLE IF NOT EXISTS public.attendance (
  id text PRIMARY KEY,
  school_id text,
  student_id text,
  teacher_id text,
  turma_id text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_attendance_updated_at ON public.attendance (updated_at DESC);

CREATE TABLE IF NOT EXISTS public.announcements (
  id text PRIMARY KEY,
  school_id text,
  status text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_announcements_updated_at ON public.announcements (updated_at DESC);

CREATE TABLE IF NOT EXISTS public.rooms (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_rooms_updated_at ON public.rooms (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_rooms_school_id ON public.rooms (school_id);

CREATE TABLE IF NOT EXISTS public.classes (
  id text PRIMARY KEY,
  school_id text,
  school_name text,
  teacher_id text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_classes_updated_at ON public.classes (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_classes_school_id ON public.classes (school_id);

CREATE TABLE IF NOT EXISTS public.chat_messages (
  id text PRIMARY KEY,
  room_id text,
  sender_id text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_chat_messages_updated_at ON public.chat_messages (updated_at DESC);

CREATE TABLE IF NOT EXISTS public.guias_ferias (
  id text PRIMARY KEY,
  school_id text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_guias_ferias_updated_at ON public.guias_ferias (updated_at DESC);

CREATE TABLE IF NOT EXISTS public.guias_colocacao (
  id text PRIMARY KEY,
  school_id text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_guias_colocacao_updated_at ON public.guias_colocacao (updated_at DESC);

CREATE TABLE IF NOT EXISTS public.fichas_avaliacao (
  id text PRIMARY KEY,
  school_id text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_fichas_avaliacao_updated_at ON public.fichas_avaliacao (updated_at DESC);

CREATE TABLE IF NOT EXISTS public.cadastro_docente (
  id text PRIMARY KEY,
  school_id text,
  bi text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_cadastro_docente_updated_at ON public.cadastro_docente (updated_at DESC);

CREATE TABLE IF NOT EXISTS public.tombstones (
  id text PRIMARY KEY,
  key text,
  col text,
  entity_id text,
  deleted_at timestamptz DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint),
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_tombstones_updated_at ON public.tombstones (updated_at DESC);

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
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON public.audit_logs (timestamp DESC);

CREATE TABLE IF NOT EXISTS public.stats (
  id text PRIMARY KEY,
  updated_at timestamptz NOT NULL DEFAULT now(),
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.meetings (
  id text PRIMARY KEY,
  title text,
  host_name text,
  host_id text,
  school_name text,
  status text DEFAULT 'active',
  participant_count int DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_meetings_updated_at ON public.meetings (updated_at DESC);

CREATE TABLE IF NOT EXISTS public.meeting_participants (
  id text PRIMARY KEY,
  room_id text NOT NULL,
  socket_id text,
  last_seen bigint,
  updated_at timestamptz NOT NULL DEFAULT now(),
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
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_meeting_signals_room_to ON public.meeting_signals (room_id, to_peer_id);

CREATE TABLE IF NOT EXISTS public.meeting_chat (
  id text PRIMARY KEY,
  room_id text NOT NULL,
  created_at_ms bigint,
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_meeting_chat_room ON public.meeting_chat (room_id, created_at_ms ASC);

CREATE TABLE IF NOT EXISTS public.backups (
  id text PRIMARY KEY,
  filename text,
  actor text NOT NULL,
  label text,
  size_bytes bigint DEFAULT 0,
  created_at_ms bigint,
  timestamp timestamptz NOT NULL DEFAULT now(),
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_backups_timestamp ON public.backups (timestamp DESC);

CREATE TABLE IF NOT EXISTS public.rag_documents (
  id text PRIMARY KEY,
  title text NOT NULL,
  category text,
  author text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_rag_documents_created_at ON public.rag_documents (created_at DESC);

-- 3. FUNÇÃO ATÓMICA DE INCREMENTO DE ESTATÍSTICAS DO PAINEL (stats/dashboard)
CREATE OR REPLACE FUNCTION public.sigre_increment_dashboard_stats(deltas jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  current_data jsonb;
  next_data jsonb;
  k text;
  delta_val bigint;
BEGIN
  INSERT INTO public.stats (id, updated_at, data)
  VALUES ('dashboard', now(), '{}'::jsonb)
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
  SET data = next_data, updated_at = now()
  WHERE id = 'dashboard';

  RETURN next_data;
END;
$$;

-- 4. ROW LEVEL SECURITY (RLS) EM TODAS AS TABELAS
DO $$
DECLARE
  tbl text;
  standard_tables text[] := ARRAY[
    'directors', 'dme_staff', 'staff', 'teachers', 'students',
    'users', 'quick_requests', 'efectividade', 'declaracao_servico',
    'grades', 'attendance', 'announcements', 'rooms', 'classes',
    'chat_messages', 'guias_ferias', 'guias_colocacao', 'fichas_avaliacao',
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

    EXECUTE format('CREATE POLICY sigre_select_%I ON public.%I FOR SELECT USING (public.sigre_valid_id(id));', tbl, tbl);
    EXECUTE format('CREATE POLICY sigre_insert_%I ON public.%I FOR INSERT WITH CHECK (public.sigre_valid_id(id) AND public.sigre_bounded_jsonb(data));', tbl, tbl);
    EXECUTE format('CREATE POLICY sigre_update_%I ON public.%I FOR UPDATE USING (public.sigre_valid_id(id)) WITH CHECK (public.sigre_valid_id(id) AND public.sigre_bounded_jsonb(data));', tbl, tbl);
    EXECUTE format('CREATE POLICY sigre_delete_%I ON public.%I FOR DELETE USING (public.sigre_valid_id(id));', tbl, tbl);
  END LOOP;
END $$;

-- Políticas específicas: schools (validação de SVG seguro)
ALTER TABLE public.schools ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sigre_select_schools ON public.schools;
DROP POLICY IF EXISTS sigre_insert_schools ON public.schools;
DROP POLICY IF EXISTS sigre_update_schools ON public.schools;
DROP POLICY IF EXISTS sigre_delete_schools ON public.schools;
CREATE POLICY sigre_select_schools ON public.schools FOR SELECT USING (public.sigre_valid_id(id));
CREATE POLICY sigre_insert_schools ON public.schools FOR INSERT WITH CHECK (public.sigre_valid_id(id) AND public.sigre_safe_school_payload(data));
CREATE POLICY sigre_update_schools ON public.schools FOR UPDATE USING (public.sigre_valid_id(id)) WITH CHECK (public.sigre_valid_id(id) AND public.sigre_safe_school_payload(data));
CREATE POLICY sigre_delete_schools ON public.schools FOR DELETE USING (public.sigre_valid_id(id));

-- Políticas específicas: applications (status permitidos)
ALTER TABLE public.applications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sigre_select_applications ON public.applications;
DROP POLICY IF EXISTS sigre_insert_applications ON public.applications;
DROP POLICY IF EXISTS sigre_update_applications ON public.applications;
DROP POLICY IF EXISTS sigre_delete_applications ON public.applications;
CREATE POLICY sigre_select_applications ON public.applications FOR SELECT USING (public.sigre_valid_id(id));
CREATE POLICY sigre_insert_applications ON public.applications FOR INSERT WITH CHECK (
  public.sigre_valid_id(id)
  AND public.sigre_bounded_jsonb(data)
  AND coalesce(status, 'pendente') IN ('pendente', 'em_analise', 'aprovado', 'rejeitado')
);
CREATE POLICY sigre_update_applications ON public.applications FOR UPDATE USING (public.sigre_valid_id(id)) WITH CHECK (
  public.sigre_valid_id(id)
  AND public.sigre_bounded_jsonb(data)
  AND coalesce(status, 'pendente') IN ('pendente', 'em_analise', 'aprovado', 'rejeitado')
);
CREATE POLICY sigre_delete_applications ON public.applications FOR DELETE USING (public.sigre_valid_id(id));

-- Políticas específicas: admins (protegida)
ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sigre_select_admins ON public.admins;
DROP POLICY IF EXISTS sigre_write_admins ON public.admins;
CREATE POLICY sigre_select_admins ON public.admins FOR SELECT USING (auth.role() = 'authenticated' AND public.sigre_valid_id(id));
CREATE POLICY sigre_write_admins ON public.admins FOR ALL USING (public.sigre_is_admin()) WITH CHECK (public.sigre_is_admin() AND public.sigre_valid_id(id));

-- Políticas específicas: audit_logs (imutável, apenas leitura e criação)
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sigre_select_audit_logs ON public.audit_logs;
DROP POLICY IF EXISTS sigre_insert_audit_logs ON public.audit_logs;
CREATE POLICY sigre_select_audit_logs ON public.audit_logs FOR SELECT USING (public.sigre_valid_id(id));
CREATE POLICY sigre_insert_audit_logs ON public.audit_logs FOR INSERT WITH CHECK (public.sigre_valid_id(id) AND public.sigre_bounded_jsonb(data));

-- Políticas específicas: stats (leitura, criação e atualização, sem remoção)
ALTER TABLE public.stats ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sigre_select_stats ON public.stats;
DROP POLICY IF EXISTS sigre_insert_stats ON public.stats;
DROP POLICY IF EXISTS sigre_update_stats ON public.stats;
CREATE POLICY sigre_select_stats ON public.stats FOR SELECT USING (public.sigre_valid_id(id));
CREATE POLICY sigre_insert_stats ON public.stats FOR INSERT WITH CHECK (public.sigre_valid_id(id) AND public.sigre_bounded_jsonb(data));
CREATE POLICY sigre_update_stats ON public.stats FOR UPDATE USING (public.sigre_valid_id(id)) WITH CHECK (public.sigre_valid_id(id) AND public.sigre_bounded_jsonb(data));

-- Políticas específicas: backups (imutável, apenas leitura e criação)
ALTER TABLE public.backups ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sigre_select_backups ON public.backups;
DROP POLICY IF EXISTS sigre_insert_backups ON public.backups;
CREATE POLICY sigre_select_backups ON public.backups FOR SELECT USING (public.sigre_valid_id(id));
CREATE POLICY sigre_insert_backups ON public.backups FOR INSERT WITH CHECK (
  public.sigre_valid_id(id)
  AND length(actor) <= 180
  AND public.sigre_bounded_jsonb(data)
);

-- Políticas específicas: rag_documents
ALTER TABLE public.rag_documents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sigre_select_rag ON public.rag_documents;
DROP POLICY IF EXISTS sigre_insert_rag ON public.rag_documents;
DROP POLICY IF EXISTS sigre_update_rag ON public.rag_documents;
DROP POLICY IF EXISTS sigre_delete_rag ON public.rag_documents;
CREATE POLICY sigre_select_rag ON public.rag_documents FOR SELECT USING (public.sigre_valid_id(id));
CREATE POLICY sigre_insert_rag ON public.rag_documents FOR INSERT WITH CHECK (
  public.sigre_valid_id(id)
  AND length(title) <= 300
  AND public.sigre_bounded_jsonb(data)
);
CREATE POLICY sigre_update_rag ON public.rag_documents FOR UPDATE USING (public.sigre_valid_id(id)) WITH CHECK (
  public.sigre_valid_id(id)
  AND length(title) <= 300
  AND public.sigre_bounded_jsonb(data)
);
CREATE POLICY sigre_delete_rag ON public.rag_documents FOR DELETE USING (public.sigre_valid_id(id));

-- 5. HABILITAR SUPABASE REALTIME PARA SINCRONIZAÇÃO EM TEMPO REAL
DO $$
DECLARE
  rt_tbl text;
  rt_tables text[] := ARRAY[
    'schools', 'directors', 'dme_staff', 'staff', 'teachers', 'students',
    'users', 'applications', 'quick_requests', 'efectividade',
    'declaracao_servico', 'grades', 'attendance', 'announcements',
    'rooms', 'classes', 'chat_messages', 'guias_ferias',
    'guias_colocacao', 'fichas_avaliacao', 'cadastro_docente',
    'audit_logs', 'tombstones', 'stats', 'meetings',
    'meeting_participants', 'meeting_signals', 'meeting_chat'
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
