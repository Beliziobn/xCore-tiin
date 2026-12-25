/**
 * Centralised Route & Sub-Module Prefetch Registry (SIGRE)
 *
 * Fires dynamic `import()` ahead of time on `onMouseEnter` / `onTouchStart` / `onFocus`
 * so the JS chunk is already parsed in memory during the 200–300ms before the click completes.
 * Every loader is shared 1:1 with `React.lazy` in `App.tsx` and `DeclaracaoEfectividadePage.tsx`
 * so Vite bundles and reuses the exact same chunk promise.
 */

export const loadAuthPage = () =>
  import('../components/pages/AuthPage').then((m) => ({ default: m.AuthPage }));
export const loadPendingApprovalPage = () =>
  import('../components/pages/PendingApprovalPage').then((m) => ({ default: m.PendingApprovalPage }));
export const loadCloudFooter = () =>
  import('../components/CloudFooter').then((m) => ({ default: m.CloudFooter }));
export const loadCyanCardsSection = () =>
  import('../components/CyanCardsSection').then((m) => ({ default: m.CyanCardsSection }));
export const loadSchoolTeamSection = () =>
  import('../components/ui/school-team-section');

// Director pages
export const loadDirectorStatisticsPage = () =>
  import('../components/pages/director/DirectorStatisticsPage').then((m) => ({ default: m.DirectorStatisticsPage }));
export const loadDirectorTeachersPage = () =>
  import('../components/pages/director/DirectorTeachersPage').then((m) => ({ default: m.DirectorTeachersPage }));
export const loadDirectorStudentsPage = () =>
  import('../components/pages/director/DirectorStudentsPage').then((m) => ({ default: m.DirectorStudentsPage }));
export const loadDirectorRoomsPage = () =>
  import('../components/pages/director/DirectorRoomsPage').then((m) => ({ default: m.DirectorRoomsPage }));
export const loadDirectorClassesPage = () =>
  import('../components/pages/director/DirectorClassesPage').then((m) => ({ default: m.DirectorClassesPage }));
export const loadDirectorProfilePage = () =>
  import('../components/pages/director/DirectorProfilePage').then((m) => ({ default: m.DirectorProfilePage }));
export const loadDirectorAttendancePage = () =>
  import('../components/pages/director/DirectorAttendancePage').then((m) => ({ default: m.DirectorAttendancePage }));
export const loadDirectorApprovalsPage = () =>
  import('../components/pages/director/DirectorApprovalsPage').then((m) => ({ default: m.DirectorApprovalsPage }));
export const loadDirectorPautasPage = () =>
  import('../components/pages/director/DirectorPautasPage').then((m) => ({ default: m.DirectorPautasPage }));

// Admin pages
export const loadAdminStatisticsPage = () =>
  import('../components/pages/admin/AdminStatisticsPage').then((m) => ({ default: m.AdminStatisticsPage }));
export const loadAdminSchoolsPage = () =>
  import('../components/pages/admin/AdminSchoolsPage').then((m) => ({ default: m.AdminSchoolsPage }));
export const loadAdminTeachersPage = () =>
  import('../components/pages/admin/AdminTeachersPage').then((m) => ({ default: m.AdminTeachersPage }));
export const loadAdminStudentsPage = () =>
  import('../components/pages/admin/AdminStudentsPage').then((m) => ({ default: m.AdminStudentsPage }));
export const loadAdminDirectorsPage = () =>
  import('../components/pages/admin/AdminDirectorsPage').then((m) => ({ default: m.AdminDirectorsPage }));
export const loadAdminProfilePage = () =>
  import('../components/pages/admin/AdminProfilePage').then((m) => ({ default: m.AdminProfilePage }));
export const loadAdminAnnouncementsPage = () =>
  import('../components/pages/admin/AdminAnnouncementsPage').then((m) => ({ default: m.AdminAnnouncementsPage }));
export const loadAdminApprovalsPage = () =>
  import('../components/pages/admin/AdminApprovalsPage').then((m) => ({ default: m.AdminApprovalsPage }));
export const loadAdminSupabasePage = () =>
  import('../components/pages/admin/AdminSupabasePage').then((m) => ({ default: m.AdminSupabasePage }));

// Teacher & Student pages
export const loadTeacherStatisticsPage = () =>
  import('../components/pages/TeacherStatisticsPage').then((m) => ({ default: m.TeacherStatisticsPage }));
export const loadTeacherClassPage = () =>
  import('../components/pages/TeacherClassPage').then((m) => ({ default: m.TeacherClassPage }));
export const loadTeacherProfilePage = () =>
  import('../components/pages/TeacherProfilePage').then((m) => ({ default: m.TeacherProfilePage }));
export const loadTeacherAttendancePage = () =>
  import('../components/pages/TeacherAttendancePage').then((m) => ({ default: m.TeacherAttendancePage }));
export const loadStudentProfilePage = () =>
  import('../components/pages/StudentProfilePage').then((m) => ({ default: m.StudentProfilePage }));

// Shared Services & RH Documents
export const loadDeclaracaoEfectividadePage = () =>
  import('../components/pages/DeclaracaoEfectividadePage').then((m) => ({ default: m.DeclaracaoEfectividadePage }));
export const loadQuickServicesPage = () =>
  import('../components/pages/QuickServicesPage').then((m) => ({ default: m.QuickServicesPage }));
export const loadDeclaracaoServicoSection = () =>
  import('../components/pages/DeclaracaoServicoSection').then((m) => ({ default: m.DeclaracaoServicoSection }));
export const loadGuiaFeriasSection = () =>
  import('../components/pages/GuiaFeriasSection').then((m) => ({ default: m.GuiaFeriasSection }));
export const loadGuiaColocacaoSection = () =>
  import('../components/pages/GuiaColocacaoSection').then((m) => ({ default: m.GuiaColocacaoSection }));
export const loadFichaAvaliacaoSection = () =>
  import('../components/pages/FichaAvaliacaoSection').then((m) => ({ default: m.FichaAvaliacaoSection }));
export const loadCadastroDocenteVagaSection = () =>
  import('../components/pages/CadastroDocenteVagaSection').then((m) => ({ default: m.CadastroDocenteVagaSection }));
export const loadQuickRequestsManagementView = () =>
  import('../components/quick-services/QuickRequestsManagementView').then((m) => ({ default: m.QuickRequestsManagementView }));

// Institutional & Legal pages
export const loadAboutPlatformPage = () =>
  import('../components/pages/legal/AboutPlatformPage').then((m) => ({ default: m.AboutPlatformPage }));
export const loadTermsOfUsePage = () =>
  import('../components/pages/legal/TermsOfUsePage').then((m) => ({ default: m.TermsOfUsePage }));
export const loadPrivacyPolicyPage = () =>
  import('../components/pages/legal/PrivacyPolicyPage').then((m) => ({ default: m.PrivacyPolicyPage }));
export const loadSecurityDataProtectionPage = () =>
  import('../components/pages/legal/SecurityDataProtectionPage').then((m) => ({ default: m.SecurityDataProtectionPage }));
export const loadMeetingsHubPage = () =>
  import('../components/pages/MeetingsHubPage').then((m) => ({ default: m.MeetingsHubPage }));
export const loadCasesPage = () =>
  import('../components/pages/CasesPage').then((m) => ({ default: m.CasesPage }));
export const loadMapsRoutesPage = () =>
  import('../components/pages/MapsRoutesPage').then((m) => ({ default: m.MapsRoutesPage }));
export const loadFAQPage = () =>
  import('../components/pages/FAQPage').then((m) => ({ default: m.FAQPage }));
export const loadThankYouPage = () =>
  import('../components/pages/ThankYouPage').then((m) => ({ default: m.ThankYouPage }));
export const loadNotFoundPage = () =>
  import('../components/pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage }));

// Heavy Modals
export const loadExcelExportModal = () =>
  import('../components/modals/ExcelExportModal').then((m) => ({ default: m.ExcelExportModal }));
export const loadBackupManagerModal = () =>
  import('../components/modals/BackupManagerModal').then((m) => ({ default: m.BackupManagerModal }));
export const loadGoogleSheetsModal = () =>
  import('../components/modals/GoogleSheetsModal').then((m) => ({ default: m.GoogleSheetsModal }));
export const loadAdminAuditLogsModal = () =>
  import('../components/pages/admin/AdminAuditLogsModal').then((m) => ({ default: m.AdminAuditLogsModal }));
export const loadRagIntelligenceModal = () =>
  import('../components/rag/RagIntelligenceModal').then((m) => ({ default: m.RagIntelligenceModal }));

const ROUTE_LOADER_MAP: Record<string, () => Promise<unknown>> = {
  // Auth
  login: loadAuthPage,
  register: loadAuthPage,
  auth: loadAuthPage,

  // Admin
  'admin-estatisticas': loadAdminStatisticsPage,
  'admin-escolas': loadAdminSchoolsPage,
  escolas: loadAdminSchoolsPage,
  'admin-professores': loadAdminTeachersPage,
  professores: loadAdminTeachersPage,
  'admin-alunos': loadAdminStudentsPage,
  alunos: loadAdminStudentsPage,
  'admin-directores': loadAdminDirectorsPage,
  'admin-perfil': loadAdminProfilePage,
  'admin-anuncios': loadAdminAnnouncementsPage,
  'admin-aprovacoes': loadAdminApprovalsPage,
  'admin-supabase': loadAdminSupabasePage,
  supabase: loadAdminSupabasePage,
  'admin-servicos-rapidos': loadQuickServicesPage,

  // Director
  'diretor-estatisticas': loadDirectorStatisticsPage,
  'diretor-professores': loadDirectorTeachersPage,
  'diretor-alunos': loadDirectorStudentsPage,
  'diretor-salas': loadDirectorRoomsPage,
  'diretor-classes': loadDirectorClassesPage,
  'diretor-perfil': loadDirectorProfilePage,
  'diretor-presenca': loadDirectorAttendancePage,
  'diretor-aprovacoes': loadDirectorApprovalsPage,
  'diretor-pautas': loadDirectorPautasPage,
  'diretor-servicos-rapidos': loadQuickServicesPage,

  // Teacher & Student
  'professor-estatisticas': loadTeacherStatisticsPage,
  estatisticas: loadTeacherStatisticsPage,
  'professor-turma': loadTeacherClassPage,
  'minha-turma': loadTeacherClassPage,
  'professor-perfil': loadTeacherProfilePage,
  'perfil-professor': loadTeacherProfilePage,
  'professor-presenca': loadTeacherAttendancePage,
  'aluno-perfil': loadStudentProfilePage,

  // RH & Services
  'declaracao-efectividade': loadDeclaracaoEfectividadePage,
  'declaracao-servico': loadDeclaracaoEfectividadePage,
  'guia-ferias': loadDeclaracaoEfectividadePage,
  'guia-colocacao': loadDeclaracaoEfectividadePage,
  'ficha-avaliacao': loadDeclaracaoEfectividadePage,
  'cadastro-docente': loadDeclaracaoEfectividadePage,
  'servicos-rapidos': loadQuickServicesPage,
  'servicos-sem-login': loadQuickServicesPage,
  'servicos-cidadao': loadQuickServicesPage,

  // Declaracao sub-tabs
  'tab-declaracao-servico': loadDeclaracaoServicoSection,
  'tab-guia-ferias': loadGuiaFeriasSection,
  'tab-guia-colocacao': loadGuiaColocacaoSection,
  'tab-ficha-avaliacao': loadFichaAvaliacaoSection,
  'tab-cadastro-docente': loadCadastroDocenteVagaSection,
  'tab-servicos-rapidos': loadQuickRequestsManagementView,

  // Institutional / Legal
  sobre: loadAboutPlatformPage,
  termos: loadTermsOfUsePage,
  privacidade: loadPrivacyPolicyPage,
  seguranca: loadSecurityDataProtectionPage,
  reunioes: loadMeetingsHubPage,
  cases: loadCasesPage,
  mapas: loadMapsRoutesPage,
  faq: loadFAQPage,
  obrigado: loadThankYouPage,

  // Modals
  'modal-excel': loadExcelExportModal,
  'modal-backup': loadBackupManagerModal,
  'modal-sheets': loadGoogleSheetsModal,
  'modal-audit': loadAdminAuditLogsModal,
  'modal-rag': loadRagIntelligenceModal,
};

const prefetchedKeys = new Set<string>();

/**
 * Triggers a single deduplicated dynamic import for the target view or sub-tab.
 * Safe to invoke rapidly from `onMouseEnter`, `onTouchStart`, or `onFocus`.
 */
export function prefetchRoute(viewId: string | undefined | null): void {
  if (!viewId || typeof window === 'undefined') return;
  const key = String(viewId).trim().toLowerCase();
  if (!key || prefetchedKeys.has(key)) return;

  const loader = ROUTE_LOADER_MAP[key];
  if (!loader) return;

  prefetchedKeys.add(key);
  try {
    void loader().catch(() => {
      // Allow retry later if offline/transient failure occurred
      prefetchedKeys.delete(key);
    });
  } catch {
    prefetchedKeys.delete(key);
  }

  // Secondary sub-tab warm-up for RH document shortcuts
  if (key === 'ficha-avaliacao') {
    prefetchRoute('tab-ficha-avaliacao');
  } else if (key === 'cadastro-docente') {
    prefetchRoute('tab-cadastro-docente');
  } else if (key === 'declaracao-servico') {
    prefetchRoute('tab-declaracao-servico');
  } else if (key === 'guia-ferias') {
    prefetchRoute('tab-guia-ferias');
  } else if (key === 'guia-colocacao') {
    prefetchRoute('tab-guia-colocacao');
  }
}

/**
 * Convenience helper returning event handlers to spread on any button/link.
 */
export function getPrefetchHandlers(viewId: string | undefined | null): {
  onMouseEnter: () => void;
  onTouchStart: () => void;
  onFocus: () => void;
} {
  const trigger = () => prefetchRoute(viewId);
  return {
    onMouseEnter: trigger,
    onTouchStart: trigger,
    onFocus: trigger,
  };
}
