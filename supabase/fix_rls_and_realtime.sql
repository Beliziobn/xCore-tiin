-- ============================================================================
-- SIGRE Quêssua — Correção de Permissões Globais (RLS) e Realtime no Supabase
-- Execute este script completo no SQL Editor do Supabase (é seguro reexecutar).
-- ============================================================================

-- 1. Garantir que o esquema e as funções auxiliares existem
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
    AND pg_column_size(payload) <= 1048576;
$$;

-- Garantir que a trigger sigre_set_updated_at nunca falha por falta de updated_at_ms (erro 42703)
CREATE OR REPLACE FUNCTION public.sigre_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

ALTER TABLE IF EXISTS public.stats
  ADD COLUMN IF NOT EXISTS updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint);
ALTER TABLE IF EXISTS public.audit_logs
  ADD COLUMN IF NOT EXISTS updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint);
ALTER TABLE IF EXISTS public.backups
  ADD COLUMN IF NOT EXISTS updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint);
ALTER TABLE IF EXISTS public.system_health
  ADD COLUMN IF NOT EXISTS updated_at_ms bigint NOT NULL DEFAULT ((extract(epoch from now()) * 1000)::bigint);

-- 2. Garantir acesso global SELECT, INSERT e UPDATE (e DELETE onde aplicável)
--    para todos os utilizadores autorizados/autenticados do SIGRE em TODAS
--    as tabelas operacionais — sem restringir a leitura ao criador do registo.
DO $$
DECLARE
  tbl text;
  operational_tables text[] := ARRAY[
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
  FOREACH tbl IN ARRAY operational_tables
  LOOP
    IF to_regclass('public.' || tbl) IS NULL THEN
      CONTINUE;
    END IF;

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO anon, authenticated;', tbl);

    -- Remove políticas antigas (incluindo eventuais filtros por criador/owner)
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
  END LOOP;

  -- Tabelas de auditoria/backups (leitura e inserção globais; sem UPDATE/DELETE)
  FOREACH tbl IN ARRAY append_only_tables
  LOOP
    IF to_regclass('public.' || tbl) IS NULL THEN
      CONTINUE;
    END IF;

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
  END LOOP;
END $$;

-- 3. Ativar REPLICA IDENTITY FULL e Supabase Realtime em todas as tabelas principais
--    (REPLICA IDENTITY FULL garante que payload.old envia id e dados completos em eventos DELETE)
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

-- 4. Confirmar tabelas publicadas no Realtime e contagens exactas
SELECT tablename
FROM pg_publication_tables
WHERE pubname = 'supabase_realtime'
ORDER BY tablename;
