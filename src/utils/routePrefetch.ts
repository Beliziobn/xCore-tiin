/**
 * Centralised Route & Sub-Module Prefetch Registry (SIGRE)
 *
 * Fires dynamic `import()` ahead of time on `onPointerEnter` / `onTouchStart` / `onPointerDown` / `onFocus`
 * so the JS chunk is already parsed in memory during the 100–300ms before the click completes.
 * Every loader is shared 1:1 with `React.lazy` across pages and modals
 * so Vite bundles and reuses the exact same chunk promise.
 */

export const loadAuthPage = () =>
  import('../components/pages/AuthPage').then((m) => ({ default: m.AuthPage }));
export const loadPublicLandingPage = () =>
  import('../components/pages/PublicLandingPage').then((m) => ({ default: m.PublicLandingPage }));
export const loadPendingApprovalPage = () =>
  import('../components/pages/PendingApprovalPage').then((m) => ({ default: m.PendingApprovalPage }));
export const loadCloudFooter = () =>
  import('../components/CloudFooter').then((m) => ({ default: m.CloudFooter }));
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
export const loadAdminAplicativosPage = () =>
  import('../components/pages/admin/AdminAplicativosPage').then((m) => ({ default: m.AdminAplicativosPage }));
export const loadAdminApprovalsPage = () =>
  import('../components/pages/admin/AdminApprovalsPage').then((m) => ({ default: m.AdminApprovalsPage }));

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

// Heavy & Core Modals
export const loadExcelExportModal = () =>
  import('../components/modals/ExcelExportModal').then((m) => ({ default: m.ExcelExportModal }));
export const loadBackupManagerModal = () =>
  import('../components/modals/BackupManagerModal').then((m) => ({ default: m.BackupManagerModal }));
export const loadAdminAuditLogsModal = () =>
  import('../components/pages/admin/AdminAuditLogsModal').then((m) => ({ default: m.AdminAuditLogsModal }));
export const loadInideMaterialsPage = () =>
  import('../components/pages/InideMaterialsPage').then((m) => ({ default: m.InideMaterialsPage }));
export const loadAdminRegistrationModal = () =>
  import('../components/pages/admin/AdminRegistrationModal').then((m) => ({ default: m.AdminRegistrationModal }));
export const loadDirectorRegistrationModalWrapper = () =>
  import('../components/pages/director/DirectorRegistrationModal').then((m) => ({ default: m.DirectorRegistrationModal }));

export const loadSchoolDetailModal = () =>
  import('../components/modals/SchoolDetailModal').then((m) => ({ default: m.SchoolDetailModal }));
export const loadSchoolRegistrationModal = () =>
  import('../components/modals/SchoolRegistrationModal').then((m) => ({ default: m.SchoolRegistrationModal }));
export const loadSchoolAdvancedFilterDrawer = () =>
  import('../components/pages/admin/SchoolAdvancedFilterDrawer').then((m) => ({ default: m.SchoolAdvancedFilterDrawer }));

export const loadStudentDetailModal = () =>
  import('../components/modals/StudentDetailModal').then((m) => ({ default: m.StudentDetailModal }));
export const loadStudentRegistrationModal = () =>
  import('../components/modals/StudentRegistrationModal').then((m) => ({ default: m.StudentRegistrationModal }));
export const loadStudentAnalyticalMatrixModal = () =>
  import('../components/modals/StudentAnalyticalMatrixModal').then((m) => ({ default: m.StudentAnalyticalMatrixModal }));
export const loadBoletimMatriculaModal = () =>
  import('../components/modals/BoletimMatriculaModal').then((m) => ({ default: m.BoletimMatriculaModal }));
export const loadTurmaStudentListPdfModal = () =>
  import('../components/modals/TurmaStudentListPdfModal').then((m) => ({ default: m.TurmaStudentListPdfModal }));

export const loadTeacherDetailModal = () =>
  import('../components/modals/TeacherDetailModal').then((m) => ({ default: m.TeacherDetailModal }));
export const loadTeacherRegistrationModal = () =>
  import('../components/modals/TeacherRegistrationModal').then((m) => ({ default: m.TeacherRegistrationModal }));
export const loadTeacherAnalyticalMatrixModal = () =>
  import('../components/modals/TeacherAnalyticalMatrixModal').then((m) => ({ default: m.TeacherAnalyticalMatrixModal }));
export const loadDirectorTeacherEditModal = () =>
  import('../components/modals/DirectorTeacherEditModal').then((m) => ({ default: m.DirectorTeacherEditModal }));
export const loadTeacherApplicationModal = () =>
  import('../components/modals/TeacherApplicationModal').then((m) => ({ default: m.TeacherApplicationModal }));
export const loadTeacherBoletimNotasModal = () =>
  import('../components/modals/TeacherBoletimNotasModal').then((m) => ({ default: m.TeacherBoletimNotasModal }));
export const loadPautaPdfExportModal = () =>
  import('../components/modals/PautaPdfExportModal').then((m) => ({ default: m.PautaPdfExportModal }));

export const loadDirectorDetailModal = () =>
  import('../components/modals/DirectorDetailModal').then((m) => ({ default: m.DirectorDetailModal }));
export const loadDirectorRegistrationModal = () =>
  import('../components/modals/DirectorRegistrationModal').then((m) => ({ default: m.DirectorRegistrationModal }));
export const loadDirectorApplicationModal = () =>
  import('../components/modals/DirectorApplicationModal').then((m) => ({ default: m.DirectorApplicationModal }));
export const loadDirectorTurmaGradeLaunchModal = () =>
  import('../components/modals/DirectorTurmaGradeLaunchModal').then((m) => ({ default: m.DirectorTurmaGradeLaunchModal }));

export const loadRoomRegistrationModal = () =>
  import('../components/modals/RoomRegistrationModal').then((m) => ({ default: m.RoomRegistrationModal }));
export const loadClassMatrixRegistrationModal = () =>
  import('../components/modals/ClassMatrixRegistrationModal').then((m) => ({ default: m.ClassMatrixRegistrationModal }));

export const loadStatDetailModal = () =>
  import('../components/StatDetailModal').then((m) => ({ default: m.StatDetailModal }));
export const loadSessionSettingsModal = () =>
  import('../components/SessionSettingsModal').then((m) => ({ default: m.SessionSettingsModal }));
export const loadInfoModal = () =>
  import('../components/InfoModal').then((m) => ({ default: m.InfoModal }));
export const loadDemoRequestModal = () =>
  import('../components/modals/DemoRequestModal').then((m) => ({ default: m.DemoRequestModal }));
export const loadChatHub = () =>
  import('../components/chat/ChatHub').then((m) => ({ default: m.ChatHub }));
export const loadZoomMeetingModal = () =>
  import('../components/meetings/ZoomMeetingModal').then((m) => ({ default: m.ZoomMeetingModal }));
export const loadSchoolSecretariatHub = () =>
  import('../components/secretaria/SchoolSecretariatHub').then((m) => ({ default: m.SchoolSecretariatHub }));
export const loadScopedAuditPanel = () =>
  import('../components/shared/ScopedAuditPanel').then((m) => ({ default: m.ScopedAuditPanel }));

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
  'admin-auditoria': loadScopedAuditPanel,
  'admin-anuncios': loadAdminAnnouncementsPage,
  'admin-aplicativos': loadAdminAplicativosPage,
  aplicativos: loadAdminAplicativosPage,
  'admin-aprovacoes': loadAdminApprovalsPage,
  'admin-servicos-rapidos': loadQuickServicesPage,

  // Director
  'diretor-estatisticas': loadDirectorStatisticsPage,
  'diretor-professores': loadDirectorTeachersPage,
  'diretor-alunos': loadDirectorStudentsPage,
  'diretor-salas': loadDirectorRoomsPage,
  'diretor-classes': loadDirectorClassesPage,
  'diretor-perfil': loadDirectorProfilePage,
  'diretor-secretaria': loadSchoolSecretariatHub,
  'secretaria-escolar': loadSchoolSecretariatHub,
  'diretor-auditoria': loadScopedAuditPanel,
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
  'professor-auditoria': loadScopedAuditPanel,
  auditoria: loadScopedAuditPanel,
  'professor-presenca': loadTeacherAttendancePage,
  'aluno-perfil': loadStudentProfilePage,

  // RH & Services
  'declaracao-efectividade': loadDeclaracaoEfectividadePage,
  'declaracao-servico': loadDeclaracaoEfectividadePage,
  'guia-ferias': loadDeclaracaoEfectividadePage,
  'guia-colocacao': loadDeclaracaoEfectividadePage,
  'ficha-avaliacao': loadDeclaracaoEfectividadePage,
  'cadastro-docente': loadDeclaracaoEfectividadePage,
  'materiais-programas': loadInideMaterialsPage,
  'acervo-inide': loadInideMaterialsPage,
  inide: loadInideMaterialsPage,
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

  // Modals & Drawers
  'modal-excel': loadExcelExportModal,
  'modal-backup': loadBackupManagerModal,
  'modal-audit': loadAdminAuditLogsModal,
  'modal-admin-registration': loadAdminRegistrationModal,
  'modal-director-registration-wrapper': loadDirectorRegistrationModalWrapper,

  'modal-school-detail': loadSchoolDetailModal,
  'modal-school-registration': loadSchoolRegistrationModal,
  'modal-school-filter': loadSchoolAdvancedFilterDrawer,

  'modal-student-detail': loadStudentDetailModal,
  'modal-student-registration': loadStudentRegistrationModal,
  'modal-student-matrix': loadStudentAnalyticalMatrixModal,
  'modal-boletim': loadBoletimMatriculaModal,
  'modal-turma-pdf': loadTurmaStudentListPdfModal,

  'modal-teacher-detail': loadTeacherDetailModal,
  'modal-teacher-registration': loadTeacherRegistrationModal,
  'modal-teacher-matrix': loadTeacherAnalyticalMatrixModal,
  'modal-director-teacher-edit': loadDirectorTeacherEditModal,
  'modal-teacher-application': loadTeacherApplicationModal,
  'modal-teacher-boletim': loadTeacherBoletimNotasModal,
  'modal-pauta-pdf': loadPautaPdfExportModal,

  'modal-director-detail': loadDirectorDetailModal,
  'modal-director-registration': loadDirectorRegistrationModal,
  'modal-director-application': loadDirectorApplicationModal,
  'modal-director-grade-launch': loadDirectorTurmaGradeLaunchModal,

  'modal-room-registration': loadRoomRegistrationModal,
  'modal-class-matrix': loadClassMatrixRegistrationModal,

  'modal-stat-detail': loadStatDetailModal,
  'modal-settings': loadSessionSettingsModal,
  'modal-info': loadInfoModal,
  'modal-demo': loadDemoRequestModal,
  'modal-chat': loadChatHub,
  'modal-meeting': loadZoomMeetingModal,
};

const prefetchedRoutes = new Set<string>();

/**
 * Prefetches the JS chunk for a route or modal once on hover/touch/focus without saturating the network.
 */
export function prefetchRoute(viewId: string | undefined | null): void {
  if (!viewId) return;
  const key = String(viewId).trim().toLowerCase();
  if (!key || prefetchedRoutes.has(key)) return;
  const loader = ROUTE_LOADER_MAP[key];
  if (!loader) return;
  prefetchedRoutes.add(key);
  try {
    void loader().catch(() => {
      prefetchedRoutes.delete(key);
    });
  } catch {
    prefetchedRoutes.delete(key);
  }
}

export const prefetchModal = prefetchRoute;

type PrefetchHandlers = {
  onPointerEnter?: () => void;
  onPointerDown?: () => void;
  onTouchStart?: () => void;
  onFocus?: () => void;
};

const handlerCache = new Map<string, PrefetchHandlers>();

/**
 * Returns memoized hover/touch/pointerdown/focus prefetch handlers so buttons never re-allocate closures.
 * On mobile touch devices, `onTouchStart` and `onPointerDown` fire 80–150ms before `click`,
 * eliminating perceived chunk-fetch lag when opening views or modals.
 */
export function getPrefetchHandlers(
  viewId: string | undefined | null
): PrefetchHandlers {
  if (!viewId) return {};
  const key = String(viewId).trim().toLowerCase();
  if (!key || !ROUTE_LOADER_MAP[key]) return {};
  let cached = handlerCache.get(key);
  if (!cached) {
    const run = () => prefetchRoute(key);
    cached = {
      onPointerEnter: run,
      onPointerDown: run,
      onTouchStart: run,
      onFocus: run,
    };
    handlerCache.set(key, cached);
  }
  return cached;
}

const warmedRoles = new Set<string>();

/**
 * Silently preloads primary routes for the active role during browser idle time so menu clicks render instantly.
 * Excludes multi-hundred-KB document exporters (`vendor-pdf`, `vendor-excel`) and respects Save-Data mode.
 */
export function scheduleRoleIdlePrefetch(role: string, isSessionStarted: boolean): () => void {
  if (typeof window === 'undefined') return () => {};

  const cacheKey = `${role}::${isSessionStarted ? '1' : '0'}`;
  if (warmedRoles.has(cacheKey)) return () => {};

  const conn = (navigator as any)?.connection;
  const isSaveData = Boolean(
    conn?.saveData || conn?.effectiveType === '2g' || conn?.effectiveType === 'slow-2g'
  );
  if (isSaveData) return () => {};

  const isDev = Boolean((import.meta as any)?.env?.DEV);

  // Aquece em segundo plano (idle) todas as vistas principais do perfil activo para abertura instantânea ao clicar.
  const fullTargets: string[] = !isSessionStarted
    ? ['auth', 'servicos-rapidos']
    : role === 'admin'
      ? [
          'admin-escolas',
          'admin-alunos',
          'admin-professores',
          'admin-directores',
          'admin-aprovacoes',
          'admin-estatisticas',
          'admin-anuncios',
          'declaracao-efectividade',
        ]
      : role === 'diretor'
        ? [
            'diretor-alunos',
            'diretor-professores',
            'diretor-presenca',
            'diretor-pautas',
            'diretor-classes',
            'diretor-salas',
            'diretor-estatisticas',
            'diretor-aprovacoes',
            'declaracao-efectividade',
          ]
        : [
            'professor-turma',
            'professor-presenca',
            'professor-estatisticas',
            'professor-perfil',
            'declaracao-efectividade',
            'servicos-rapidos',
          ];

  // Em modo dev aquece apenas as 4 vistas mais usadas para manter HMR/servidor ligeiro
  const targets = isDev ? fullTargets.slice(0, 4) : fullTargets;

  let cancelled = false;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let idleId: number | null = null;
  const childTimers: Array<ReturnType<typeof setTimeout>> = [];

  const runBatch = () => {
    if (cancelled) return;
    warmedRoles.add(cacheKey);
    const staggerMs = isDev ? 450 : 280;
    targets.forEach((target, idx) => {
      const child = setTimeout(() => {
        if (!cancelled) prefetchRoute(target);
      }, idx * staggerMs);
      childTimers.push(child);
    });
  };

  const ric = (window as any).requestIdleCallback as
    | ((cb: () => void, opts?: { timeout?: number }) => number)
    | undefined;

  if (typeof ric === 'function') {
    idleId = ric(runBatch, { timeout: 1400 });
  } else {
    timerId = setTimeout(runBatch, 900);
  }

  return () => {
    cancelled = true;
    if (timerId !== null) clearTimeout(timerId);
    for (const child of childTimers) clearTimeout(child);
    if (idleId !== null && typeof (window as any).cancelIdleCallback === 'function') {
      (window as any).cancelIdleCallback(idleId);
    }
  };
}
