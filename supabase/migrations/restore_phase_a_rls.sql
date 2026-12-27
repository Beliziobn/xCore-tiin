-- ============================================================================
-- SIGRE Angola (Município de Quêssua) — Restauro Seguro para FASE A (RLS)
-- Ficheiro: supabase/migrations/restore_phase_a_rls.sql
--
-- USE ESTE SCRIPT para resolver imediatamente os erros:
--   42501: permission denied for table tombstones / declaracao_servico / guias_ferias (role: anon)
--
-- Por que acontece:
--   A FASE B revogou acesso da role `anon`. No SIGRE, apenas o login com Google
--   gera sessão Firebase Auth (`auth.currentUser`); utilizadores que entram com
--   credenciais institucionais (ou pedidos antes do login) chegam como `anon`.
--
-- O que este script faz (SEM remover a segurança da FASE A):
--   1. Restaura privilégios e políticas validadas da FASE A nas 41 tabelas
--      operacionais (ID válido + limite de tamanho JSONB + validações).
--   2. MANTÉM bloqueados:
--        - `admins` (sem escrita/leitura anónima)
--        - `audit_logs` e `backups` (imutáveis: sem UPDATE/DELETE/TRUNCATE)
--        - `stats` e `system_health` (sem DELETE/TRUNCATE)
--   3. MANTÉM as validações de payload em `applications` e `schools`.
-- ============================================================================

DO $$
DECLARE
  tbl text;
  op_tables text[] := ARRAY[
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
BEGIN
  FOREACH tbl IN ARRAY op_tables
  LOOP
    IF to_regclass('public.' || tbl) IS NULL THEN
      CONTINUE;
    END IF;

    -- Restaurar privilégios operacionais compatíveis com login institucional e Google
    IF tbl IN ('stats', 'system_health') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE public.%I TO anon, authenticated;', tbl);
      EXECUTE format('REVOKE DELETE, TRUNCATE ON TABLE public.%I FROM anon, authenticated;', tbl);
    ELSE
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO anon, authenticated;', tbl);
    END IF;

    EXECUTE format('DROP POLICY IF EXISTS sigre_global_select_%I ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_global_insert_%I ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_global_update_%I ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS sigre_global_delete_%I ON public.%I;', tbl, tbl);

    EXECUTE format(
      'CREATE POLICY sigre_global_select_%I ON public.%I FOR SELECT USING (public.sigre_valid_id(id));',
      tbl, tbl
    );

    IF tbl = 'applications' THEN
      EXECUTE format(
        'CREATE POLICY sigre_global_insert_%I ON public.%I FOR INSERT WITH CHECK (public.sigre_valid_id(id) AND public.sigre_valid_application_payload(data, status));',
        tbl, tbl
      );
      EXECUTE format(
        'CREATE POLICY sigre_global_update_%I ON public.%I FOR UPDATE USING (public.sigre_valid_id(id)) WITH CHECK (public.sigre_valid_id(id) AND public.sigre_valid_application_payload(data, status));',
        tbl, tbl
      );
    ELSIF tbl = 'schools' THEN
      EXECUTE format(
        'CREATE POLICY sigre_global_insert_%I ON public.%I FOR INSERT WITH CHECK (public.sigre_valid_id(id) AND public.sigre_safe_school_payload(data));',
        tbl, tbl
      );
      EXECUTE format(
        'CREATE POLICY sigre_global_update_%I ON public.%I FOR UPDATE USING (public.sigre_valid_id(id)) WITH CHECK (public.sigre_valid_id(id) AND public.sigre_safe_school_payload(data));',
        tbl, tbl
      );
    ELSE
      EXECUTE format(
        'CREATE POLICY sigre_global_insert_%I ON public.%I FOR INSERT WITH CHECK (public.sigre_valid_id(id) AND public.sigre_bounded_jsonb(data));',
        tbl, tbl
      );
      EXECUTE format(
        'CREATE POLICY sigre_global_update_%I ON public.%I FOR UPDATE USING (public.sigre_valid_id(id)) WITH CHECK (public.sigre_valid_id(id) AND public.sigre_bounded_jsonb(data));',
        tbl, tbl
      );
    END IF;

    IF tbl NOT IN ('stats', 'system_health') THEN
      EXECUTE format(
        'CREATE POLICY sigre_global_delete_%I ON public.%I FOR DELETE USING (public.sigre_valid_id(id));',
        tbl, tbl
      );
    END IF;
  END LOOP;

  -- Auditoria e Backups: leitura + inserção permitidas, mas IMUTÁVEIS (sem UPDATE/DELETE)
  IF to_regclass('public.audit_logs') IS NOT NULL THEN
    GRANT SELECT, INSERT ON TABLE public.audit_logs TO anon, authenticated;
    REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs FROM anon, authenticated;
    DROP POLICY IF EXISTS sigre_global_select_audit_logs ON public.audit_logs;
    DROP POLICY IF EXISTS sigre_global_insert_audit_logs ON public.audit_logs;
    CREATE POLICY sigre_global_select_audit_logs ON public.audit_logs
      FOR SELECT USING (public.sigre_valid_id(id));
    CREATE POLICY sigre_global_insert_audit_logs ON public.audit_logs
      FOR INSERT WITH CHECK (public.sigre_valid_id(id) AND public.sigre_bounded_jsonb(data));
  END IF;

  IF to_regclass('public.backups') IS NOT NULL THEN
    GRANT SELECT, INSERT ON TABLE public.backups TO anon, authenticated;
    REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.backups FROM anon, authenticated;
    DROP POLICY IF EXISTS sigre_global_select_backups ON public.backups;
    DROP POLICY IF EXISTS sigre_global_insert_backups ON public.backups;
    CREATE POLICY sigre_global_select_backups ON public.backups
      FOR SELECT USING (public.sigre_valid_id(id));
    CREATE POLICY sigre_global_insert_backups ON public.backups
      FOR INSERT WITH CHECK (public.sigre_valid_id(id) AND public.sigre_bounded_jsonb(data));
  END IF;

  -- Tabela `admins`: continua 100% bloqueada para `anon`
  IF to_regclass('public.admins') IS NOT NULL THEN
    REVOKE ALL ON TABLE public.admins FROM anon;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
