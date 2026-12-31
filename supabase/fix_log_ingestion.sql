-- SIGRE — Redução imediata de Log Ingestion / WAL / Realtime
-- Execute este script no SQL Editor do Supabase (é seguro e idempotente).
-- Remove tabelas auxiliares/ruidosas da publicação Realtime e troca REPLICA IDENTITY FULL por DEFAULT.

DO $$
DECLARE
  drop_tbl text;
  noisy_tables text[] := ARRAY[
    'audit_logs',
    'system_health',
    'stats',
    'tombstones',
    'backups',
    'rag_documents'
  ];
  rt_tbl text;
  replica_tables text[] := ARRAY[
    'schools', 'directors', 'dme_staff', 'staff', 'teachers', 'students',
    'users', 'applications', 'homologacoes', 'quick_requests', 'efectividade',
    'declaracao_servico', 'grades', 'notas_alunos', 'mini_pautas_trimestrais',
    'mini_pautas_disciplinas', 'pautas_finais', 'attendance', 'student_attendance',
    'teacher_attendance', 'attendance_notes', 'announcements', 'rooms', 'classes',
    'periodos', 'turmas', 'chat_channels', 'chat_messages', 'guias_ferias',
    'guias_colocacao', 'fichas_avaliacao', 'cadastro_docente',
    'meetings', 'meeting_participants', 'meeting_signals', 'meeting_chat',
    'notificacoes_operacionais',
    'audit_logs', 'system_health', 'stats', 'tombstones', 'backups', 'rag_documents'
  ];
BEGIN
  FOREACH drop_tbl IN ARRAY noisy_tables
  LOOP
    BEGIN
      IF to_regclass('public.' || drop_tbl) IS NOT NULL THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime DROP TABLE public.%I;', drop_tbl);
      END IF;
    EXCEPTION
      WHEN undefined_object THEN NULL;
      WHEN OTHERS THEN NULL;
    END;
  END LOOP;

  FOREACH rt_tbl IN ARRAY replica_tables
  LOOP
    BEGIN
      IF to_regclass('public.' || rt_tbl) IS NOT NULL THEN
        EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY DEFAULT;', rt_tbl);
      END IF;
    EXCEPTION
      WHEN OTHERS THEN NULL;
    END;
  END LOOP;
END $$;
