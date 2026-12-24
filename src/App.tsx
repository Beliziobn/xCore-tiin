"use client";

import React, { useState, useEffect, useMemo, useRef, lazy, Suspense } from 'react';
import { Navbar } from './components/Navbar';
import { Hero } from './components/Hero';
import { StatCards } from './components/StatCards';
import type { InfoModalType } from './components/InfoModal';
import { sessionsData } from './data/sessionsData';
import { initTheme } from './utils/themeService';
import type { AdminModalType } from './components/pages/admin/AdminRegistrationModal';
import {
  initialAdminSchools,
  initialAdminTeachers,
  initialAdminStudents,
  initialAdminDirectors,
} from './data/adminData';
import {
  deleteSchoolAndRelatedData,
  isModeloCentralSchool,
  saveRegisteredSchool,
  syncSchoolsFromServer,
} from './utils/schoolStorage';
import {
  deduplicateSchoolsCanonical,
  resolveCanonicalSchool,
  doesStudentBelongToSchool,
  doesTeacherBelongToSchool,
  areSameCanonicalSchool,
} from './utils/schoolMatcher';
import {
  getUnifiedSystemDataset,
  filterDatasetForSchoolDirector,
} from './utils/systemDataset';
import {
  syncApplicationsFromServer,
  initRealtimeApplicationsSync,
  isAccountDeleted,
  findRegisteredAccountByEmail,
  checkUserApprovalStatus,
  schoolsMatch,
  resolveSchoolDirectorName,
} from './utils/authApprovalStorage';
import { initRealtimeQuickRequestsSync } from './utils/quickServicesStorage';
import {
  initViewScopedRealtimeSync,
  subscribeToDashboardStats,
  fetchSchoolsFromFirestore,
  type DashboardStats,
  resetRealtimeSyncScopeCache,
  saveTeacherToFirestore,
  saveStudentToFirestore,
  deleteStudentFromFirestore,
  saveDirectorToFirestore,
  saveUserToFirestore,
  subscribeToSingleUserStatus,
  forceCloudFullSync,
  refreshDashboardStatsFromServerCounts,
  hydrateAllFromExpressBackup,
  isBannedSchoolOrEntity,
  addEntityTombstone,
  isEntityTombstoned,
} from './utils/firestoreSync';
import {
  rescuePendingOfflineQueueToSupabase,
  subscribeSigreGlobalRealtime,
  attachWindowFocusRevalidation,
  SUPABASE_FALLBACK_POLL_MS,
} from './utils/supabaseSync';
import { isExpressApiAvailable } from './utils/apiAvailability';
import { saveStudent, setActiveDirectorSchoolId, getActiveDirectorSchool, getStoredStudents } from './utils/studentStorage';
import {
  getSubdirectorRoleProfile,
  isSameCanonicalTeacher,
  getStoredTeachers,
  getEffectiveTeacherAssignments,
  getTeacherAssignmentTimestamp,
} from './utils/teacherStorage';
import { normalizeClasseName, normalizeTurmaName } from './utils/turmaStudentsService';
import {
  getDisciplinasForClass,
  getStoredMiniPautas,
  calcMT,
  normalizeStudentMatchKey,
  isPassingGradeForClass,
} from './utils/miniPautaStorage';
import {
  countRealActiveTurmas,
  countRealActiveTeachers,
  computeRealApprovalRate,
} from './utils/networkCounts';
import {
  initialStudentsData,
  initialTeacherData,
  StudentProfile,
  TeacherData,
  defaultDisciplinasList,
} from './data/teacherData';
import { initialChatChannels, initialChatMessages } from './data/chatData';
import { realtimeChat } from './utils/realtimeChat';
import { pushAppNotification, setActiveNotificationUserId } from './utils/notificationsCenter';
import { initSmoothScroll, scrollToTop, refreshScrollReveals } from './utils/scrollManager';
import type { SchoolMember } from './components/ui/school-team-section';
import { AIInputWithLoading } from './components/ui/ai-input-with-loading';
import { canUserAccessView, getOwnProfileViewForUser } from './utils/authGuard';
import {
  normalizeUserCargoFields,
  resolveEffectiveSessionConfig,
  getAdminCargoProfile,
  hasCargoCapability,
} from './utils/roleCargoService';
import { GlobalErrorBoundary } from './components/common/GlobalErrorBoundary';
import { lazyWithChunkRetry } from './utils/runtimeRecovery';
import { logoutGoogle } from './utils/googleAuth';
import { Sparkles, X } from 'lucide-react';

// Core entry & shell components imported statically for instant initial render and unified React pre-bundling
const AuthPage = lazyWithChunkRetry(() => import('./components/pages/AuthPage').then((m) => ({ default: m.AuthPage })));
import { PublicLandingPage } from './components/pages/PublicLandingPage';
import { MobileFloatingNav } from './components/MobileFloatingNav';
import { AccessDeniedGuard } from './components/common/AccessDeniedGuard';
import { CookieConsentBanner } from './components/cookies/CookieConsentBanner';
import {
  PageRouteSkeleton,
  CyanCardsSkeleton,
  TeamSectionSkeleton,
} from './components/common/ViewSkeletons';

// Secondary shell & below-the-fold sections lazy-loaded to lighten initial JS parse and execution
const PendingApprovalPage = lazyWithChunkRetry(() => import('./components/pages/PendingApprovalPage').then((m) => ({ default: m.PendingApprovalPage })));
const CloudFooter = lazyWithChunkRetry(() => import('./components/CloudFooter').then((m) => ({ default: m.CloudFooter })));
const CyanCardsSection = lazyWithChunkRetry(() => import('./components/CyanCardsSection').then((m) => ({ default: m.CyanCardsSection })));
const SchoolTeamSection = lazyWithChunkRetry(() => import('./components/ui/school-team-section'));

// Role Pages code-split on demand (keeps initial bundle ultra-fast by deferring Recharts, jsPDF, ExcelJS, html2canvas & 20k+ lines of role UI)
const loadDirectorStatisticsPage = () => import('./components/pages/director/DirectorStatisticsPage').then((m) => ({ default: m.DirectorStatisticsPage }));
const loadDirectorTeachersPage = () => import('./components/pages/director/DirectorTeachersPage').then((m) => ({ default: m.DirectorTeachersPage }));
const loadDirectorStudentsPage = () => import('./components/pages/director/DirectorStudentsPage').then((m) => ({ default: m.DirectorStudentsPage }));
const loadDirectorRoomsPage = () => import('./components/pages/director/DirectorRoomsPage').then((m) => ({ default: m.DirectorRoomsPage }));
const loadDirectorClassesPage = () => import('./components/pages/director/DirectorClassesPage').then((m) => ({ default: m.DirectorClassesPage }));
const loadDirectorProfilePage = () => import('./components/pages/director/DirectorProfilePage').then((m) => ({ default: m.DirectorProfilePage }));
const loadDirectorAttendancePage = () => import('./components/pages/director/DirectorAttendancePage').then((m) => ({ default: m.DirectorAttendancePage }));
const loadDirectorApprovalsPage = () => import('./components/pages/director/DirectorApprovalsPage').then((m) => ({ default: m.DirectorApprovalsPage }));
const loadDirectorPautasPage = () => import('./components/pages/director/DirectorPautasPage').then((m) => ({ default: m.DirectorPautasPage }));

const loadAdminStatisticsPage = () => import('./components/pages/admin/AdminStatisticsPage').then((m) => ({ default: m.AdminStatisticsPage }));
const loadAdminSchoolsPage = () => import('./components/pages/admin/AdminSchoolsPage').then((m) => ({ default: m.AdminSchoolsPage }));
const loadAdminTeachersPage = () => import('./components/pages/admin/AdminTeachersPage').then((m) => ({ default: m.AdminTeachersPage }));
const loadAdminStudentsPage = () => import('./components/pages/admin/AdminStudentsPage').then((m) => ({ default: m.AdminStudentsPage }));
const loadAdminDirectorsPage = () => import('./components/pages/admin/AdminDirectorsPage').then((m) => ({ default: m.AdminDirectorsPage }));
const loadAdminProfilePage = () => import('./components/pages/admin/AdminProfilePage').then((m) => ({ default: m.AdminProfilePage }));
const loadAdminAnnouncementsPage = () => import('./components/pages/admin/AdminAnnouncementsPage').then((m) => ({ default: m.AdminAnnouncementsPage }));
const loadAdminApprovalsPage = () => import('./components/pages/admin/AdminApprovalsPage').then((m) => ({ default: m.AdminApprovalsPage }));

const loadTeacherStatisticsPage = () => import('./components/pages/TeacherStatisticsPage').then((m) => ({ default: m.TeacherStatisticsPage }));
const loadTeacherClassPage = () => import('./components/pages/TeacherClassPage').then((m) => ({ default: m.TeacherClassPage }));
const loadTeacherProfilePage = () => import('./components/pages/TeacherProfilePage').then((m) => ({ default: m.TeacherProfilePage }));
const loadTeacherAttendancePage = () => import('./components/pages/TeacherAttendancePage').then((m) => ({ default: m.TeacherAttendancePage }));
const loadStudentProfilePage = () => import('./components/pages/StudentProfilePage').then((m) => ({ default: m.StudentProfilePage }));

const loadDeclaracaoEfectividadePage = () => import('./components/pages/DeclaracaoEfectividadePage').then((m) => ({ default: m.DeclaracaoEfectividadePage }));
const loadQuickServicesPage = () => import('./components/pages/QuickServicesPage').then((m) => ({ default: m.QuickServicesPage }));

const DirectorStatisticsPage = lazyWithChunkRetry(loadDirectorStatisticsPage);
const DirectorTeachersPage = lazyWithChunkRetry(loadDirectorTeachersPage);
const DirectorStudentsPage = lazyWithChunkRetry(loadDirectorStudentsPage);
const DirectorRoomsPage = lazyWithChunkRetry(loadDirectorRoomsPage);
const DirectorClassesPage = lazyWithChunkRetry(loadDirectorClassesPage);
const DirectorProfilePage = lazyWithChunkRetry(loadDirectorProfilePage);
const DirectorAttendancePage = lazyWithChunkRetry(loadDirectorAttendancePage);
const DirectorApprovalsPage = lazyWithChunkRetry(loadDirectorApprovalsPage);
const DirectorPautasPage = lazyWithChunkRetry(loadDirectorPautasPage);

const AdminStatisticsPage = lazyWithChunkRetry(loadAdminStatisticsPage);
const AdminSchoolsPage = lazyWithChunkRetry(loadAdminSchoolsPage);
const AdminTeachersPage = lazyWithChunkRetry(loadAdminTeachersPage);
const AdminStudentsPage = lazyWithChunkRetry(loadAdminStudentsPage);
const AdminDirectorsPage = lazyWithChunkRetry(loadAdminDirectorsPage);
const AdminProfilePage = lazyWithChunkRetry(loadAdminProfilePage);
const AdminAnnouncementsPage = lazyWithChunkRetry(loadAdminAnnouncementsPage);
const AdminApprovalsPage = lazyWithChunkRetry(loadAdminApprovalsPage);

const TeacherStatisticsPage = lazyWithChunkRetry(loadTeacherStatisticsPage);
const TeacherClassPage = lazyWithChunkRetry(loadTeacherClassPage);
const TeacherProfilePage = lazyWithChunkRetry(loadTeacherProfilePage);
const TeacherAttendancePage = lazyWithChunkRetry(loadTeacherAttendancePage);
const StudentProfilePage = lazyWithChunkRetry(loadStudentProfilePage);

const DeclaracaoEfectividadePage = lazyWithChunkRetry(loadDeclaracaoEfectividadePage);
const QuickServicesPage = lazyWithChunkRetry(loadQuickServicesPage);

// Secondary Institutional & Legal Pages (wrapped with lazyWithChunkRetry for automatic chunk error recovery after Cloudflare Workers deploys)
const AboutPlatformPage = lazyWithChunkRetry(() => import('./components/pages/legal/AboutPlatformPage').then((m) => ({ default: m.AboutPlatformPage })));
const TermsOfUsePage = lazyWithChunkRetry(() => import('./components/pages/legal/TermsOfUsePage').then((m) => ({ default: m.TermsOfUsePage })));
const PrivacyPolicyPage = lazyWithChunkRetry(() => import('./components/pages/legal/PrivacyPolicyPage').then((m) => ({ default: m.PrivacyPolicyPage })));
const SecurityDataProtectionPage = lazyWithChunkRetry(() => import('./components/pages/legal/SecurityDataProtectionPage').then((m) => ({ default: m.SecurityDataProtectionPage })));
const MeetingsHubPage = lazyWithChunkRetry(() => import('./components/pages/MeetingsHubPage').then((m) => ({ default: m.MeetingsHubPage })));
const NotFoundPage = lazyWithChunkRetry(() => import('./components/pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })));
const ThankYouPage = lazyWithChunkRetry(() => import('./components/pages/ThankYouPage').then((m) => ({ default: m.ThankYouPage })));
const CasesPage = lazyWithChunkRetry(() => import('./components/pages/CasesPage').then((m) => ({ default: m.CasesPage })));
const MapsRoutesPage = lazyWithChunkRetry(() => import('./components/pages/MapsRoutesPage').then((m) => ({ default: m.MapsRoutesPage })));
const FAQPage = lazyWithChunkRetry(() => import('./components/pages/FAQPage').then((m) => ({ default: m.FAQPage })));

// Lazy-loaded Heavy Modals (mounted strictly on demand with zero visual spinner fallback + automatic chunk recovery)
const StatDetailModal = lazyWithChunkRetry(() => import('./components/StatDetailModal').then((m) => ({ default: m.StatDetailModal })));
const ModuleDetailModal = lazyWithChunkRetry(() => import('./components/ModuleDetailModal').then((m) => ({ default: m.ModuleDetailModal })));
const InfoModal = lazyWithChunkRetry(() => import('./components/InfoModal').then((m) => ({ default: m.InfoModal })));
const SessionSettingsModal = lazyWithChunkRetry(() => import('./components/SessionSettingsModal').then((m) => ({ default: m.SessionSettingsModal })));
const AdminRegistrationModal = lazyWithChunkRetry(() => import('./components/pages/admin/AdminRegistrationModal').then((m) => ({ default: m.AdminRegistrationModal })));
const AdminAuditLogsModal = lazyWithChunkRetry(() => import('./components/pages/admin/AdminAuditLogsModal').then((m) => ({ default: m.AdminAuditLogsModal })));
const ExcelExportModal = lazyWithChunkRetry(() => import('./components/modals/ExcelExportModal').then((m) => ({ default: m.ExcelExportModal })));
const GoogleSheetsModal = lazyWithChunkRetry(() => import('./components/modals/GoogleSheetsModal').then((m) => ({ default: m.GoogleSheetsModal })));
const SupportChatModal = lazyWithChunkRetry(() => import('./components/chat/SupportChatModal').then((m) => ({ default: m.SupportChatModal })));
const DemoRequestModal = lazyWithChunkRetry(() => import('./components/modals/DemoRequestModal').then((m) => ({ default: m.DemoRequestModal })));
const ZoomMeetingModal = lazyWithChunkRetry(() => import('./components/meetings/ZoomMeetingModal').then((m) => ({ default: m.ZoomMeetingModal })));
const RagIntelligenceModal = lazyWithChunkRetry(() => import('./components/rag/RagIntelligenceModal').then((m) => ({ default: m.RagIntelligenceModal })));
const BackupManagerModal = lazyWithChunkRetry(() => import('./components/modals/BackupManagerModal').then((m) => ({ default: m.BackupManagerModal })));
const AdminSupabasePage = lazyWithChunkRetry(() => import('./components/pages/admin/AdminSupabasePage').then((m) => ({ default: m.AdminSupabasePage })));

// Route-specific fluid skeletons are provided by PageRouteSkeleton in ./components/common/ViewSkeletons

import type { 
  EducationalModule, 
  StudentRegistrationData,
  UserAccount, 
  SessionProfile, 
  SessionCard, 
  SessionSettings,
  AdminSchool,
  AdminTeacher,
  AdminStudent,
  AdminDirector,
  ChatMessage,
  ChatChannel,
  ChatRole
} from './types';

export default function App() {
  const [currentPage, setCurrentPage] = useState<'home' | 'login' | 'register'>(() => {
    try {
      const hasUser = Boolean(localStorage.getItem('ucore_active_user'));
      if (!hasUser && typeof window !== 'undefined') {
        const hasPendingOAuth = sessionStorage.getItem('sigre_supabase_oauth_pending') === '1';
        const hash = window.location.hash || '';
        const search = window.location.search || '';
        if (
          hasPendingOAuth ||
          hash.includes('access_token=') ||
          (search.includes('code=') && search.includes('state='))
        ) {
          return 'login';
        }
      }
    } catch {}
    return 'home';
  });
  const [isAuthLoading, setIsAuthLoading] = useState(false);
  const [authLoadingAction, setAuthLoadingAction] = useState<'login' | 'register' | null>(null);
  const [currentView, setCurrentView] = useState<string>(() => {
    try {
      const isSessionActive = sessionStorage.getItem('ucore_session_active') === 'true';
      const hasUser = Boolean(localStorage.getItem('ucore_active_user'));
      if (isSessionActive && hasUser) {
        const savedSessionView = sessionStorage.getItem('ucore_session_view');
        if (savedSessionView && savedSessionView !== 'ucore-home' && savedSessionView !== 'ucore-parallax') {
          return savedSessionView;
        }
      }
      return 'home';
    } catch {
      return 'home';
    }
  });
  const [isRouteSkeletonActive, setIsRouteSkeletonActive] = useState(false);
  const lastRenderedRouteRef = useRef<string>(`${currentPage}::${currentView}`);

  useEffect(() => {
    const nextRouteKey = `${currentPage}::${currentView}`;
    if (lastRenderedRouteRef.current === nextRouteKey) return;
    lastRenderedRouteRef.current = nextRouteKey;

    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      setIsRouteSkeletonActive(false);
      return;
    }

    setIsRouteSkeletonActive(true);
    let rafId = 0;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    rafId = window.requestAnimationFrame(() => {
      timerId = setTimeout(() => {
        setIsRouteSkeletonActive(false);
      }, 110);
    });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (timerId) clearTimeout(timerId);
    };
  }, [currentPage, currentView]);

  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [selectedCard, setSelectedCard] = useState<SessionCard | null>(null);
  const [selectedModule, setSelectedModule] = useState<EducationalModule | null>(null);
  const [infoModalType, setInfoModalType] = useState<InfoModalType>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [cloudWriteErrorBanner, setCloudWriteErrorBanner] = useState<string | null>(null);
  const [isForceSyncing, setIsForceSyncing] = useState(false);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);
  const [isDemoModalOpen, setIsDemoModalOpen] = useState(false);

  useEffect(() => {
    const handleGmpQuotaExceeded = () => setGmpQuotaExceeded(true);
    const handleCloudWriteError = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      const msg =
        detail?.message ||
        'Erro ao confirmar gravação na base de dados na nuvem. Verifique a ligação à internet e tente novamente.';
      setCloudWriteErrorBanner(msg);
    };
    const handleStatsUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail as DashboardStats | undefined;
      if (detail && typeof detail === 'object') {
        setDashboardStats(detail);
      }
    };
    window.addEventListener('gmp-quota-exceeded', handleGmpQuotaExceeded);
    window.addEventListener('sigre-cloud-write-error', handleCloudWriteError);
    window.addEventListener('sigre-dashboard-stats-updated', handleStatsUpdated);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', handleGmpQuotaExceeded);
      window.removeEventListener('sigre-cloud-write-error', handleCloudWriteError);
      window.removeEventListener('sigre-dashboard-stats-updated', handleStatsUpdated);
    };
  }, []);
  const [isGlobalBackupModalOpen, setIsGlobalBackupModalOpen] = useState(false);
  const [isQuickServicesModalOpen, setIsQuickServicesModalOpen] = useState(false);
  const [thankYouConfig, setThankYouConfig] = useState<{
    type?: 'enrollment' | 'school-registration' | 'contact' | 'support' | 'general';
    title?: string;
    subtitle?: string;
    referenceCode?: string;
    recipientName?: string;
    userEmail?: string;
    schoolName?: string;
  }>({
    type: 'general',
    title: 'Ação Concluída com Sucesso!',
    subtitle: 'A sua solicitação foi recebida e registada na plataforma Sigre.',
  });

  // Note: purgeModeloCentralData() already runs once at schoolStorage module initialization.

  // Admin dynamic state (hydrated from both admin and detailed registration keys, falling back to canonical seed if empty)
  const [adminSchools, setAdminSchools] = useState<AdminSchool[]>(() => {
    try {
      const saved = localStorage.getItem('ucore_admin_schools');
      const parsed: AdminSchool[] = saved ? JSON.parse(saved) : [];
      const list = Array.isArray(parsed) && parsed.length > 0 ? parsed : initialAdminSchools;
      return deduplicateSchoolsCanonical(
        Array.isArray(list) ? list.filter((s) => s && !isModeloCentralSchool(s.name)) : initialAdminSchools
      );
    } catch {
      return deduplicateSchoolsCanonical(initialAdminSchools);
    }
  });

  const [adminTeachers, setAdminTeachers] = useState<AdminTeacher[]>(() => {
    try {
      const saved = localStorage.getItem('ucore_admin_teachers');
      const parsed: AdminTeacher[] = saved ? JSON.parse(saved) : [];
      const list = Array.isArray(parsed) && parsed.length > 0 ? parsed : initialAdminTeachers;
      const sanitizeAdminTeacherItem = (t: AdminTeacher): AdminTeacher => {
        const roleProf = getSubdirectorRoleProfile(t);
        if (!roleProf.isNonTeaching) return t;
        return {
          ...t,
          gradeClass: roleProf.areaAtuacao,
          room: roleProf.gabinete,
          turma: roleProf.turmaLabel,
          category: roleProf.cargoLabel,
          subject: roleProf.cargoLabel,
          assignedTurmas: [],
        };
      };
      if (Array.isArray(list) && list.length > 0) {
        return list
          .filter((t) => t && !isModeloCentralSchool(t.schoolName))
          .map(sanitizeAdminTeacherItem);
      }
      const savedReg = localStorage.getItem('ucore_registered_teachers_v2');
      if (savedReg) {
        const regList = JSON.parse(savedReg);
        if (Array.isArray(regList) && regList.length > 0) {
          return regList
            .filter((r: any) => r && !isModeloCentralSchool(r.nomeEscola))
            .map((r: any) => {
              const roleProf = getSubdirectorRoleProfile(r);
              const effAsg = roleProf.isNonTeaching ? [] : getEffectiveTeacherAssignments(r);
              const primaryAsg = effAsg[0];
              return {
                id: r.id,
                name: r.nomeCompleto,
                phone: r.telefone || '+244 923 000 000',
                gradeClass: roleProf.isNonTeaching
                  ? roleProf.areaAtuacao
                  : primaryAsg?.gradeClass || 'Sem turma atribuída',
                room: roleProf.isNonTeaching ? roleProf.gabinete : primaryAsg?.room || 'A definir',
                turma: roleProf.isNonTeaching ? roleProf.turmaLabel : primaryAsg?.turma || '---',
                category: roleProf.isNonTeaching ? roleProf.cargoLabel : r.funcaoCategoria || 'Docente / Professor',
                location: `${r.municipioEscola || 'Quêssua'}`,
                schoolName: r.nomeEscola || 'Escola Municipal de Quêssua',
                schoolId: r.escolaId,
                presenceRate: 99,
                subject: roleProf.isNonTeaching
                  ? roleProf.cargoLabel
                  : primaryAsg?.subject || r.disciplinas || 'Língua Portuguesa',
                gender: (r.sexo === 'Feminino' ? 'F' : 'M') as 'M' | 'F',
                qualification: r.nivelAcademico,
                assignedTurmas: effAsg,
                _clearAssignments: roleProf.isNonTeaching ? true : effAsg.length === 0,
                _assignmentsUpdatedAt: r._assignmentsUpdatedAt || r._updatedAt || 0,
                _updatedAt: r._updatedAt || r._assignmentsUpdatedAt || 0,
                registrationData: r,
              };
            });
        }
      }
      return initialAdminTeachers.map(sanitizeAdminTeacherItem);
    } catch {
      return initialAdminTeachers;
    }
  });

  const [adminStudents, setAdminStudents] = useState<AdminStudent[]>(() => {
    try {
      const saved = localStorage.getItem('ucore_admin_students');
      const parsed: AdminStudent[] = saved ? JSON.parse(saved) : [];
      const list = Array.isArray(parsed) && parsed.length > 0 ? parsed : initialAdminStudents;
      if (Array.isArray(list) && list.length > 0) {
        return list.filter(
          (st) =>
            st &&
            st.id !== 'std-1794515948755' &&
            !isBannedSchoolOrEntity(st) &&
            !isModeloCentralSchool(st.schoolName)
        );
      }
      const savedReg = localStorage.getItem('ucore_registered_students_v2');
      if (savedReg) {
        const regList = JSON.parse(savedReg);
        if (Array.isArray(regList) && regList.length > 0) {
          return regList
            .filter(
              (s: any) =>
                s &&
                s.id !== 'std-1794515948755' &&
                !isBannedSchoolOrEntity(s) &&
                !isModeloCentralSchool(s.escola)
            )
            .map((s: any) => ({
              id: s.id,
              name: s.nomeCompleto || s.name,
              gender: (s.genero === 'M' ? 'M' : 'F') as 'M' | 'F',
              gradeClass: s.classeEtapaModulo || s.classe || '1.ª Classe',
              room: s.sala || 'Sala 01',
              turma: s.turma || 'Turma A',
              guardianName: s.encarregado || 'Encarregado de Educação',
              location: s.endereco || 'Quêssua, Malanje',
              presenceRate: 98,
              hasDocuments: s.tipoDocumento !== 'sem Documento',
              documentType: s.tipoDocumento,
              numeroDocumento: s.numeroDocumento,
              dataNascimento: s.dataNascimento,
              idade: s.idade,
              condicaoMatricula: s.condicaoMatricula,
              foto: s.foto,
              anexoDocumentoNome: s.anexoDocumentoNome,
              performanceScore: 0,
              schoolName: s.escola || 'Escola Oficial',
              schoolId: s.schoolId,
              schoolType: s.naturezaEscola || 'Pública',
              registrationData: s,
            }));
        }
      }
      return initialAdminStudents;
    } catch {
      return initialAdminStudents;
    }
  });

  const [adminDirectors, setAdminDirectors] = useState<AdminDirector[]>(() => {
    try {
      const saved = localStorage.getItem('ucore_admin_directors');
      const parsed: AdminDirector[] = saved ? JSON.parse(saved) : [];
      const list = Array.isArray(parsed) && parsed.length > 0 ? parsed : initialAdminDirectors;
      return Array.isArray(list) ? list.filter((d) => d && !isModeloCentralSchool(d.schoolName)) : initialAdminDirectors;
    } catch {
      return initialAdminDirectors;
    }
  });

  const isInitialSyncCompleteRef = useRef(false);
  const [dashboardStats, setDashboardStats] = useState<DashboardStats | null>(null);

  const [adminModalType, setAdminModalType] = useState<AdminModalType>(null);
  const [isExcelExportModalOpen, setIsExcelExportModalOpen] = useState(false);
  const [isGoogleSheetsModalOpen, setIsGoogleSheetsModalOpen] = useState(false);
  const [isAuditLogsModalOpen, setIsAuditLogsModalOpen] = useState(false);
  const [isRagModalOpen, setIsRagModalOpen] = useState(false);
  const [ragInitialQuery, setRagInitialQuery] = useState('');
  const [homeAIResponse, setHomeAIResponse] = useState<string | null>(null);
  const [directorPautaTarget, setDirectorPautaTarget] = useState<{ classe: string; turma: string }>({
    classe: '4ª Classe',
    turma: 'Turma A',
  });

  // Unified Single Source of Truth across all storage layers so the main Home tab matches Statistics, Teachers, Students, and Schools pages 100%
  const unifiedDataset = useMemo(() => {
    return getUnifiedSystemDataset({
      schools: adminSchools,
      teachers: adminTeachers,
      directors: adminDirectors,
      students: adminStudents,
    });
  }, [adminSchools, adminTeachers, adminDirectors, adminStudents]);

  const handleHomeAICommand = (prompt: string) => {
    if (!prompt.trim()) return;
    const p = prompt.toLowerCase();
    const isScopedDirector = activeRole === 'diretor' || (currentUser && currentUser.role !== 'admin');
    const activeDirectorSchool = isScopedDirector
      ? getActiveDirectorSchool(
          unifiedDataset.schools,
          currentUser?.schoolName,
          currentUser?.schoolId,
          Boolean(currentUser && currentUser.role !== 'admin')
        )
      : undefined;
    const targetDataset = isScopedDirector
      ? filterDatasetForSchoolDirector(
          unifiedDataset,
          activeDirectorSchool?.id || currentUser?.schoolId,
          activeDirectorSchool?.name || currentUser?.schoolName
        )
      : unifiedDataset;

    const totalTeachersCount = targetDataset.teachers.filter(
      (t) => !getSubdirectorRoleProfile(t).isNonTeaching
    ).length;
    const totalStudentsCount = targetDataset.students.length;
    const totalSchoolsCount = targetDataset.schools.length;
    const scopeName = isScopedDirector
      ? activeDirectorSchool?.name || currentUser?.schoolName || 'sua Unidade Escolar'
      : 'toda a rede municipal de Quêssua';

    if (p.includes('ponto') || p.includes('presen') || p.includes('falta') || p.includes('docente') || p.includes('professor')) {
      setHomeAIResponse(
        `📊 Análise de Presenças (Livro de Ponto Docente — ${scopeName}):\n• Total de Professores Cadastrados: ${totalTeachersCount} docentes.\n• Presentes: ${totalTeachersCount} docentes.\n• Falta Justificada: 0 docentes.\n• O quadro docente encontra-se sincronizado em tempo real.`
      );
    } else if (p.includes('turma') || p.includes('aluno') || p.includes('sala')) {
      setHomeAIResponse(
        `🎓 Panorama Discente & Turmas (${scopeName}):\n• ${totalStudentsCount} alunos cadastrados em ${totalSchoolsCount} ${totalSchoolsCount === 1 ? 'unidade escolar ativa' : 'escolas ativas'}.\n• Todos os registos estão reconciliados com as pautas e fichas matriciais.`
      );
    } else {
      setHomeAIResponse(
        `✨ Parecer Institucional Inteligente Sigre (${scopeName}):\nRecebido: "${prompt}".\nAtualmente constam ${totalSchoolsCount} ${totalSchoolsCount === 1 ? 'escola' : 'escolas'}, ${totalTeachersCount} docentes e ${totalStudentsCount} alunos ativos no ano lectivo 2026/2027.`
      );
    }
  };

  // Track last synced raw JSON per collection to avoid redundant JSON.parse/stringify thrashing and stale-state overwrite races
  const lastRawSyncRef = useRef<Record<string, string | null>>({
    schools: typeof window !== 'undefined' ? localStorage.getItem('ucore_admin_schools') : null,
    teachers: typeof window !== 'undefined' ? localStorage.getItem('ucore_admin_teachers') : null,
    directors: typeof window !== 'undefined' ? localStorage.getItem('ucore_admin_directors') : null,
    students: typeof window !== 'undefined' ? localStorage.getItem('ucore_admin_students') : null,
    teacherStudents: typeof window !== 'undefined' ? localStorage.getItem('ucore_teacher_students') : null,
  });

  // Initialize theme mode once on mount
  useEffect(() => {
    initTheme();
  }, []);

  // Persist admin entities on change (skipping redundant writes when raw value already matches)
  useEffect(() => {
    try {
      const nextJson = JSON.stringify(adminSchools);
      if (lastRawSyncRef.current.schools !== nextJson && localStorage.getItem('ucore_admin_schools') !== nextJson) {
        lastRawSyncRef.current.schools = nextJson;
        localStorage.setItem('ucore_admin_schools', nextJson);
      }
    } catch {
      // ignore
    }
  }, [adminSchools]);

  useEffect(() => {
    try {
      const nextJson = JSON.stringify(adminTeachers);
      if (lastRawSyncRef.current.teachers !== nextJson && localStorage.getItem('ucore_admin_teachers') !== nextJson) {
        lastRawSyncRef.current.teachers = nextJson;
        localStorage.setItem('ucore_admin_teachers', nextJson);
      }
    } catch {
      // ignore
    }
  }, [adminTeachers]);

  useEffect(() => {
    try {
      const nextJson = JSON.stringify(adminDirectors);
      if (lastRawSyncRef.current.directors !== nextJson && localStorage.getItem('ucore_admin_directors') !== nextJson) {
        lastRawSyncRef.current.directors = nextJson;
        localStorage.setItem('ucore_admin_directors', nextJson);
      }
    } catch {
      // ignore
    }
  }, [adminDirectors]);

  useEffect(() => {
    try {
      const nextJson = JSON.stringify(adminStudents);
      if (lastRawSyncRef.current.students !== nextJson && localStorage.getItem('ucore_admin_students') !== nextJson) {
        lastRawSyncRef.current.students = nextJson;
        localStorage.setItem('ucore_admin_students', nextJson);
      }
    } catch {
      // ignore
    }
  }, [adminStudents]);

  const [teacherSyncTick, setTeacherSyncTick] = useState(0);
  const [miniPautaSyncTick, setMiniPautaSyncTick] = useState(0);

  // Listen for sigre-data-synced, ucore-teachers-updated, and cross-tab storage events
  useEffect(() => {
    let syncTimer: ReturnType<typeof setTimeout> | null = null;

    const runSyncNow = () => {
      try {
        const savedStudents = localStorage.getItem('ucore_admin_students');
        if (savedStudents && savedStudents !== lastRawSyncRef.current.students) {
          lastRawSyncRef.current.students = savedStudents;
          const parsed = JSON.parse(savedStudents);
          if (Array.isArray(parsed)) setAdminStudents(parsed);
        }
        let teacherDataChanged = false;
        const savedTeachers = localStorage.getItem('ucore_admin_teachers');
        if (savedTeachers && savedTeachers !== lastRawSyncRef.current.teachers) {
          lastRawSyncRef.current.teachers = savedTeachers;
          const parsed = JSON.parse(savedTeachers);
          if (Array.isArray(parsed)) setAdminTeachers(parsed);
          teacherDataChanged = true;
        }
        const savedRegTeachers = localStorage.getItem('ucore_registered_teachers_v2');
        if (savedRegTeachers !== lastRawSyncRef.current.regTeachers) {
          lastRawSyncRef.current.regTeachers = savedRegTeachers;
          teacherDataChanged = true;
        }
        const savedDirTeachers = localStorage.getItem('ucore_director_teachers_v1');
        if (savedDirTeachers !== lastRawSyncRef.current.dirTeachers) {
          lastRawSyncRef.current.dirTeachers = savedDirTeachers;
          teacherDataChanged = true;
        }
        if (teacherDataChanged) {
          setTeacherSyncTick((v) => v + 1);
        }
        const savedActiveUser = localStorage.getItem('ucore_active_user');
        if (savedActiveUser && sessionStorage.getItem('ucore_session_active') === 'true') {
          try {
            const parsedActive = JSON.parse(savedActiveUser);
            if (
              parsedActive &&
              currentUserRef.current &&
              parsedActive.id === currentUserRef.current.id &&
              JSON.stringify(parsedActive) !== JSON.stringify(currentUserRef.current)
            ) {
              setCurrentUser(parsedActive);
              setTeacherSyncTick((v) => v + 1);
            }
          } catch {}
        }
        const savedSchools = localStorage.getItem('ucore_admin_schools');
        if (savedSchools && savedSchools !== lastRawSyncRef.current.schools) {
          const parsed = JSON.parse(savedSchools);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const cleanSchools = deduplicateSchoolsCanonical(parsed);
            const cleanJson = JSON.stringify(cleanSchools);
            lastRawSyncRef.current.schools = cleanJson;
            setAdminSchools(cleanSchools);
          }
        }
        const savedDirectors = localStorage.getItem('ucore_admin_directors');
        if (savedDirectors && savedDirectors !== lastRawSyncRef.current.directors) {
          lastRawSyncRef.current.directors = savedDirectors;
          const parsed = JSON.parse(savedDirectors);
          if (Array.isArray(parsed)) setAdminDirectors(parsed);
        }
        const savedTeacherStudents = localStorage.getItem('ucore_teacher_students');
        if (savedTeacherStudents && savedTeacherStudents !== lastRawSyncRef.current.teacherStudents) {
          lastRawSyncRef.current.teacherStudents = savedTeacherStudents;
          const parsed = JSON.parse(savedTeacherStudents);
          if (Array.isArray(parsed)) setTeacherStudents(parsed);
        }
        const savedChatMessages = localStorage.getItem('ucore_chat_messages');
        if (savedChatMessages && savedChatMessages !== lastRawSyncRef.current.chatMessages) {
          lastRawSyncRef.current.chatMessages = savedChatMessages;
          const parsed = JSON.parse(savedChatMessages);
          if (Array.isArray(parsed) && parsed.length > 0) setChatMessages(parsed);
        }
        const savedChatChannels = localStorage.getItem('ucore_chat_channels_v3');
        if (savedChatChannels && savedChatChannels !== lastRawSyncRef.current.chatChannels) {
          lastRawSyncRef.current.chatChannels = savedChatChannels;
          const parsed = JSON.parse(savedChatChannels);
          if (Array.isArray(parsed) && parsed.length > 0) setChatChannels(parsed);
        }
      } catch {
        // ignore
      }
    };

    const bumpMiniPautas = () => {
      setMiniPautaSyncTick((v) => v + 1);
    };

    const scheduleCoalescedSync = (includeMiniPautas = true) => {
      if (syncTimer) clearTimeout(syncTimer);
      syncTimer = setTimeout(() => {
        syncTimer = null;
        if (includeMiniPautas) {
          bumpMiniPautas();
        }
        runSyncNow();
      }, 140);
    };

    const handleSync = () => {
      scheduleCoalescedSync(true);
    };

    const handleStorageSync = (e: StorageEvent) => {
      if (e.key === 'sigre_teacher_mini_pautas_v5_blank') {
        bumpMiniPautas();
      }
      if (
        !e.key ||
        e.key === 'ucore_admin_teachers' ||
        e.key === 'ucore_director_teachers_v1' ||
        e.key === 'ucore_registered_teachers_v2' ||
        e.key === 'ucore_teachers_sync_ping' ||
        e.key === 'ucore_director_classes' ||
        e.key === 'ucore_admin_students' ||
        e.key === 'ucore_teacher_students' ||
        e.key === 'ucore_admin_schools' ||
        e.key === 'ucore_registered_schools_v1' ||
        e.key === 'ucore_admin_directors' ||
        e.key === 'ucore_registered_directors_v2' ||
        e.key === 'ucore_registered_staff_v1' ||
        e.key === 'ucore_registered_users' ||
        e.key === 'ucore_pending_applications' ||
        e.key === 'ucore_active_user'
      ) {
        bumpMiniPautas();
        runSyncNow();
      }
    };

    syncSchoolsFromServer()
      .then((syncedSchools) => {
        isInitialSyncCompleteRef.current = true;
        if (Array.isArray(syncedSchools) && syncedSchools.length > 0) {
          lastRawSyncRef.current.schools = JSON.stringify(syncedSchools);
          setAdminSchools(syncedSchools);
        }
        runSyncNow();
      })
      .catch((err) => {
        console.error('[App] Erro ao sincronizar escolas na inicialização:', err);
        isInitialSyncCompleteRef.current = true;
      });

    // Quota Shield: Only hydrate schools from Firestore on startup if local cache is empty
    // or last Firestore hydration was > 10 minutes ago (avoids ~60 reads on every reload).
    const shouldHydrateSchoolsFromFirestore = (() => {
      try {
        const cachedSchoolsRaw = localStorage.getItem('ucore_admin_schools');
        const hasCachedSchools = Boolean(cachedSchoolsRaw && JSON.parse(cachedSchoolsRaw).length > 0);
        const lastHydratedAt = Number(sessionStorage.getItem('sigre_schools_fs_hydrated_at') || '0');
        return !hasCachedSchools || Date.now() - lastHydratedAt > 10 * 60_000;
      } catch {
        return true;
      }
    })();

    if (shouldHydrateSchoolsFromFirestore) {
      fetchSchoolsFromFirestore()
        .then((cloudSchools) => {
          try {
            sessionStorage.setItem('sigre_schools_fs_hydrated_at', String(Date.now()));
          } catch {}
          if (Array.isArray(cloudSchools) && cloudSchools.length > 0) {
            setAdminSchools((prev) => {
              const merged = deduplicateSchoolsCanonical([...prev, ...cloudSchools]);
              if (merged.length > 0) {
                try {
                  const nextJson = JSON.stringify(merged);
                  lastRawSyncRef.current.schools = nextJson;
                  localStorage.setItem('ucore_admin_schools', nextJson);
                } catch {}
                return merged;
              }
              return prev;
            });
          }
        })
        .catch(() => {});
    }

    // Automatic non-destructive recovery from Express server store when Firestore daily read quota
    // is exhausted or any core SIGRE localStorage cache is empty (e.g., fresh browser / cleared cache).
    if (isExpressApiAvailable()) {
      const hasMissingCoreCache = (() => {
        const coreKeys = [
          'sigre_cadastramento_efectividade_v2',
          'sigre_declaracao_servico_v1',
          'sigre_guias_ferias_records_v1',
          'cadastro-docente-registos',
          'ucore_admin_schools',
          'ucore_admin_teachers',
          'ucore_pending_applications',
        ];
        return coreKeys.some((key) => {
          try {
            const raw = localStorage.getItem(key);
            if (!raw) return true;
            const parsed = JSON.parse(raw);
            return !Array.isArray(parsed) || parsed.length === 0;
          } catch {
            return true;
          }
        });
      })();

      if (hasMissingCoreCache) {
        hydrateAllFromExpressBackup()
          .then((res) => {
            if (res?.ok) {
              if (Array.isArray(res.schools) && res.schools.length > 0) {
                lastRawSyncRef.current.schools = JSON.stringify(res.schools);
                setAdminSchools(res.schools);
              }
              runSyncNow();
            }
          })
          .catch((err) => console.error('[App] Falha ao hidratar backup:', err));
      }
    }

    const handleStudentsOrMiniPautas = () => {
      scheduleCoalescedSync(true);
    };

    window.addEventListener('sigre-data-synced', handleSync);
    window.addEventListener('sigre-minipautas-updated', bumpMiniPautas);
    window.addEventListener('ucore-teachers-updated', handleStudentsOrMiniPautas);
    window.addEventListener('ucore-schools-updated', handleStudentsOrMiniPautas);
    window.addEventListener('sigre-user-cargo-updated', handleStudentsOrMiniPautas);
    window.addEventListener('ucore-auth-changed', handleStudentsOrMiniPautas);
    window.addEventListener('ucore-students-updated', handleStudentsOrMiniPautas);
    window.addEventListener('storage', handleStorageSync);
    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel('sigre_realtime_channel');
        bc.onmessage = (ev) => {
          const msgType = ev?.data?.type;
          if (
            msgType === 'TEACHER_ASSIGNMENTS_UPDATED' ||
            msgType === 'CARGO_UPDATED' ||
            msgType === 'SCHOOLS_UPDATED'
          ) {
            bumpMiniPautas();
            runSyncNow();
          } else if (msgType === 'MINI_PAUTAS_UPDATED') {
            bumpMiniPautas();
          }
        };
      } catch {}
    }
    return () => {
      if (syncTimer) clearTimeout(syncTimer);
      window.removeEventListener('sigre-data-synced', handleSync);
      window.removeEventListener('sigre-minipautas-updated', bumpMiniPautas);
      window.removeEventListener('ucore-teachers-updated', handleStudentsOrMiniPautas);
      window.removeEventListener('ucore-schools-updated', handleStudentsOrMiniPautas);
      window.removeEventListener('sigre-user-cargo-updated', handleStudentsOrMiniPautas);
      window.removeEventListener('ucore-auth-changed', handleStudentsOrMiniPautas);
      window.removeEventListener('ucore-students-updated', handleStudentsOrMiniPautas);
      window.removeEventListener('storage', handleStorageSync);
      if (bc) {
        try {
          bc.close();
        } catch {}
      }
    };
  }, []);

  // Teacher dynamic state
  const [teacherStudents, setTeacherStudents] = useState<StudentProfile[]>(() => {
    try {
      const saved = localStorage.getItem('ucore_teacher_students');
      return saved ? JSON.parse(saved) : initialStudentsData;
    } catch {
      return initialStudentsData;
    }
  });

  const [selectedStudent, setSelectedStudent] = useState<StudentProfile>(() => {
    return teacherStudents[0] || initialStudentsData[0];
  });

  const [teacherProfile, setTeacherProfile] = useState<TeacherData>(() => {
    try {
      const saved = localStorage.getItem('ucore_teacher_profile');
      return saved ? JSON.parse(saved) : initialTeacherData;
    } catch {
      return initialTeacherData;
    }
  });

  useEffect(() => {
    try {
      const nextJson = JSON.stringify(teacherStudents);
      if (
        lastRawSyncRef.current.teacherStudents !== nextJson &&
        localStorage.getItem('ucore_teacher_students') !== nextJson
      ) {
        lastRawSyncRef.current.teacherStudents = nextJson;
        localStorage.setItem('ucore_teacher_students', nextJson);
      }
    } catch {
      // ignore
    }
  }, [teacherStudents]);

  useEffect(() => {
    try {
      localStorage.setItem('ucore_teacher_profile', JSON.stringify(teacherProfile));
    } catch {
      // ignore
    }
  }, [teacherProfile]);

  // Restore active user if session was already started; otherwise open on PublicLandingPage
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(() => {
    try {
      const isSessionActive = sessionStorage.getItem('ucore_session_active') === 'true';
      if (!isSessionActive) {
        return null;
      }
      const saved = localStorage.getItem('ucore_active_user');
      if (!saved) return null;
      const parsedUser: UserAccount = JSON.parse(saved);
      if (
        parsedUser &&
        isAccountDeleted(parsedUser.id, parsedUser.email, parsedUser.biNumber)
      ) {
        localStorage.removeItem('ucore_active_user');
        sessionStorage.removeItem('ucore_session_active');
        sessionStorage.removeItem('ucore_session_view');
        return null;
      }
      if (parsedUser) {
        const normalizedParsed = normalizeUserCargoFields(parsedUser);
        if (
          normalizedParsed.role !== parsedUser.role ||
          normalizedParsed.adminRole !== parsedUser.adminRole ||
          normalizedParsed.adminStaffRole !== parsedUser.adminStaffRole ||
          normalizedParsed.schoolRole !== parsedUser.schoolRole ||
          normalizedParsed.cargoTitle !== parsedUser.cargoTitle
        ) {
          try {
            localStorage.setItem('ucore_active_user', JSON.stringify(normalizedParsed));
            localStorage.setItem('ucore_active_role', normalizedParsed.role);
          } catch {}
        }
        return normalizedParsed;
      }
      return null;
    } catch {
      return null;
    }
  });

  const currentUserRef = useRef<UserAccount | null>(currentUser);
  currentUserRef.current = currentUser;

  // Self-heal active session if currentUser.schoolId and currentUser.schoolName were previously out of sync
  useEffect(() => {
    if (!currentUser || currentUser.role === 'admin' || adminSchools.length === 0) return;
    if (!currentUser.schoolName && !currentUser.schoolId) return;
    const canonical = resolveCanonicalSchool(adminSchools, {
      schoolId: currentUser.schoolId,
      schoolName: currentUser.schoolName,
    });
    if (canonical && (currentUser.schoolId !== canonical.id || currentUser.schoolName !== canonical.name)) {
      const healedUser: UserAccount = {
        ...currentUser,
        schoolId: canonical.id,
        schoolName: canonical.name,
      };
      setCurrentUser(healedUser);
      try {
        localStorage.setItem('ucore_active_user', JSON.stringify(healedUser));
      } catch {}
    }
  }, [currentUser, adminSchools]);

  // One-time cleanup on mount to purge banned student std-1794515948755 from all local storages and Firestore
  useEffect(() => {
    try {
      [
        'ucore_admin_students',
        'ucore_registered_students_v2',
        'ucore_director_students',
        'ucore_teacher_students',
      ].forEach((key) => {
        const raw = localStorage.getItem(key);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const cleaned = parsed.filter(
            (st: any) => st && st.id !== 'std-1794515948755' && !isBannedSchoolOrEntity(st)
          );
          if (cleaned.length !== parsed.length) {
            localStorage.setItem(key, JSON.stringify(cleaned));
          }
        }
      });
      setAdminStudents((prev) =>
        prev.filter((st) => st && st.id !== 'std-1794515948755' && !isBannedSchoolOrEntity(st))
      );
      deleteStudentFromFirestore('std-1794515948755').catch(() => {});
    } catch {}
  }, []);

  // Immediately terminate active session if revoked/invalidated OR auto-promote if approved on another device
  useEffect(() => {
    const checkActiveAccountStatus = () => {
      const user = currentUserRef.current;
      if (!user) return;
      const emailLow = (user.email || '').trim().toLowerCase();
      if (emailLow === 'dmedoquessua@gmail.com' || emailLow === 'beliziodos20@gmail.com') {
        return;
      }
      const lookup = emailLow ? findRegisteredAccountByEmail(emailLow) : { exists: true };
      if (
        isAccountDeleted(user.id, user.email, user.biNumber) ||
        lookup.wasDeletedByAdmin
      ) {
        setCurrentUser(null);
        setCurrentPage('login');
        setCurrentView('home');
        try {
          sessionStorage.removeItem('ucore_session_active');
          sessionStorage.removeItem('ucore_session_view');
          localStorage.removeItem('ucore_active_user');
        } catch {}
        showToast(
          'A sua conta foi apagada pela Administração do Sistema. As suas credenciais foram revogadas e a sessão foi encerrada.'
        );
        return;
      }

      const approvalCheck = checkUserApprovalStatus(user.id, user.email, user.biNumber);

      // If homologation was invalidated ('rejeitado'), immediately log out and deactivate session
      if (
        approvalCheck.status === 'rejeitado' ||
        user.status === 'rejeitado' ||
        (lookup.registeredUser?.status === 'rejeitado' && approvalCheck.status !== 'ativo')
      ) {
        const reason =
          approvalCheck.app?.rejectionReason ||
          lookup.registeredUser?.rejectionReason ||
          user.rejectionReason ||
          'Homologação invalidada pela Administração Municipal.';
        setCurrentUser(null);
        setCurrentPage('login');
        setCurrentView('home');
        try {
          sessionStorage.removeItem('ucore_session_active');
          sessionStorage.removeItem('ucore_session_view');
          localStorage.removeItem('ucore_active_user');
        } catch {}
        showToast(
          `A sua homologação foi invalidada (${reason}). A sua conta encontra-se agora inativa até nova validação pela Administração.`
        );
        return;
      }

      // If this session is still marked 'pendente' but the application is now 'aprovado', promote immediately!
      if (user.status === 'pendente' && approvalCheck.status === 'ativo') {
        const promotedUser: UserAccount = {
          ...user,
          status: 'ativo',
          rejectionReason: '',
          approvedAt: approvalCheck.app?.approvedAt || user.approvedAt || new Date().toLocaleString('pt-AO'),
          approvedBy: approvalCheck.app?.approvedBy || user.approvedBy || 'Director Municipal da Educação (dmedoquessua@gmail.com)',
        };
        setCurrentUser(promotedUser);
        try {
          localStorage.setItem('ucore_active_user', JSON.stringify(promotedUser));
        } catch {}
        saveUserToFirestore(promotedUser).catch((err) =>
          console.error('[App] Erro ao atualizar utilizador homologado no Firestore:', err)
        );
        showToast(`Conta homologada com sucesso! Bem-vindo(a) à plataforma Sigre, ${promotedUser.firstName}.`);
      }

      // Live cargo/role synchronization from local registered users, approved apps, or cross-tab ucore_active_user
      const applyRemoteCargoIfChanged = (candidate: Partial<UserAccount> | null | undefined) => {
        if (!candidate) return;
        const curr = currentUserRef.current;
        if (!curr) return;
        const candidateNormalized = normalizeUserCargoFields({
          ...curr,
          ...candidate,
          firstName: candidate.firstName || curr.firstName,
          lastName: candidate.lastName || curr.lastName,
        } as UserAccount);

        const changed =
          candidateNormalized.role !== curr.role ||
          candidateNormalized.scope !== curr.scope ||
          candidateNormalized.adminRole !== curr.adminRole ||
          candidateNormalized.adminStaffRole !== curr.adminStaffRole ||
          candidateNormalized.schoolRole !== curr.schoolRole ||
          candidateNormalized.cargoTitle !== curr.cargoTitle ||
          candidateNormalized.schoolName !== curr.schoolName ||
          candidateNormalized.schoolId !== curr.schoolId ||
          candidateNormalized.titlePrefix !== curr.titlePrefix;

        if (!changed) return;

        setCurrentUser(candidateNormalized);
        if (
          candidateNormalized.role === 'admin' ||
          candidateNormalized.role === 'diretor' ||
          candidateNormalized.role === 'professor'
        ) {
          setActiveRole(candidateNormalized.role);
        }
        try {
          localStorage.setItem('ucore_active_user', JSON.stringify(candidateNormalized));
          localStorage.setItem('ucore_active_role', candidateNormalized.role);
        } catch {}

        setCurrentView((prevView) => {
          if (!canUserAccessView(candidateNormalized, prevView).allowed) {
            return 'home';
          }
          return prevView;
        });
        showToast(
          `Cargo atualizado pela Administração: ${candidateNormalized.cargoTitle || candidateNormalized.role}. Sessão sincronizada.`
        );
      };

      const regUser = lookup.registeredUser;
      const appCandidate =
        approvalCheck.app && approvalCheck.app.status === 'aprovado'
          ? ({
              role:
                approvalCheck.app.scope === 'administracao' ||
                approvalCheck.app.type === 'membro_dme' ||
                Boolean(approvalCheck.app.adminRole)
                  ? 'admin'
                  : approvalCheck.app.type === 'professor' || approvalCheck.app.schoolRole === 'professor'
                  ? 'professor'
                  : 'diretor',
              scope: approvalCheck.app.scope || (approvalCheck.app.adminRole ? 'administracao' : 'escola'),
              adminRole: approvalCheck.app.adminRole,
              adminStaffRole: approvalCheck.app.adminRole,
              schoolRole: approvalCheck.app.schoolRole,
              cargoTitle: approvalCheck.app.roleRequested,
              schoolName: approvalCheck.app.schoolName,
              schoolId: approvalCheck.app.schoolId,
              _cargoUpdatedAt: approvalCheck.app._updatedAt,
            } as Partial<UserAccount>)
          : null;

      const bestCandidate =
        regUser && (!appCandidate || (regUser._cargoUpdatedAt || 0) >= (appCandidate._cargoUpdatedAt || 0))
          ? regUser
          : appCandidate || regUser;

      if (bestCandidate && (bestCandidate._cargoUpdatedAt || 0) >= (user._cargoUpdatedAt || 0)) {
        applyRemoteCargoIfChanged(bestCandidate);
      }
    };

    const handleCargoEvent = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      const user = currentUserRef.current;
      if (!user) return;
      if (detail?.user) {
        const targetEmailLow = String(detail.user.email || '').trim().toLowerCase();
        const myEmailLow = String(user.email || '').trim().toLowerCase();
        if (detail.user.id === user.id || (targetEmailLow && targetEmailLow === myEmailLow)) {
          const next = normalizeUserCargoFields({ ...user, ...detail.user });
          setCurrentUser(next);
          if (next.role === 'admin' || next.role === 'diretor' || next.role === 'professor') {
            setActiveRole(next.role);
          }
          setCurrentView((prevView) => (!canUserAccessView(next, prevView).allowed ? 'home' : prevView));
          showToast(`Cargo atualizado para ${next.cargoTitle || next.role}. Permissões sincronizadas.`);
          return;
        }
      }
      checkActiveAccountStatus();
    };

    const handleCargoStorage = (e: StorageEvent) => {
      if (e.key === 'ucore_active_user' || e.key === 'ucore_registered_users' || e.key === 'ucore_pending_applications') {
        checkActiveAccountStatus();
      }
    };

    checkActiveAccountStatus();
    window.addEventListener('sigre-account-revoked', checkActiveAccountStatus);
    window.addEventListener('sigre-data-synced', checkActiveAccountStatus);
    window.addEventListener('sigre-user-cargo-updated', handleCargoEvent);
    window.addEventListener('storage', handleCargoStorage);
    return () => {
      window.removeEventListener('sigre-account-revoked', checkActiveAccountStatus);
      window.removeEventListener('sigre-data-synced', checkActiveAccountStatus);
      window.removeEventListener('sigre-user-cargo-updated', handleCargoEvent);
      window.removeEventListener('storage', handleCargoStorage);
    };
  }, [currentUser?.id, currentUser?.email, currentUser?.biNumber, currentUser?.status]);

  const [firestoreReinitTick, setFirestoreReinitTick] = useState(0);

  useEffect(() => {
    const handleFirestoreReinit = () => {
      resetRealtimeSyncScopeCache();
      setFirestoreReinitTick((t) => t + 1);
    };
    window.addEventListener('sigre-firestore-reinitialized', handleFirestoreReinit);
    return () => {
      window.removeEventListener('sigre-firestore-reinitialized', handleFirestoreReinit);
    };
  }, []);

  // Cross-device real-time Supabase subscription to the active user's account/cargo document
  useEffect(() => {
    if (!currentUser || currentUser.status !== 'ativo') return;
    const emailLow = String(currentUser.email || '').trim().toLowerCase();
    if (emailLow === 'dmedoquessua@gmail.com' || emailLow === 'beliziodos20@gmail.com') return;

    const handleFirestoreUserDoc = (remoteUser: UserAccount) => {
      const curr = currentUserRef.current;
      if (!curr || !remoteUser) return;
      if (remoteUser.status === 'rejeitado' || isAccountDeleted(remoteUser.id, remoteUser.email, remoteUser.biNumber)) {
        window.dispatchEvent(new CustomEvent('sigre-account-revoked'));
        return;
      }
      if ((remoteUser._cargoUpdatedAt || 0) <= (curr._cargoUpdatedAt || 0)) {
        // Still apply if role/cargo differs and curr has no timestamp yet
        const sameCargo =
          remoteUser.role === curr.role &&
          remoteUser.scope === curr.scope &&
          (remoteUser.adminRole || remoteUser.adminStaffRole) === (curr.adminRole || curr.adminStaffRole) &&
          remoteUser.schoolRole === curr.schoolRole &&
          remoteUser.cargoTitle === curr.cargoTitle;
        if (sameCargo) return;
      }
      const next = normalizeUserCargoFields({
        ...curr,
        role: remoteUser.role || curr.role,
        scope: remoteUser.scope || curr.scope,
        adminRole: remoteUser.adminRole || remoteUser.adminStaffRole,
        adminStaffRole: remoteUser.adminStaffRole || remoteUser.adminRole,
        schoolRole: remoteUser.schoolRole,
        cargoTitle: remoteUser.cargoTitle || curr.cargoTitle,
        schoolName: remoteUser.schoolName || curr.schoolName,
        schoolId: remoteUser.schoolId,
        titlePrefix: remoteUser.titlePrefix || curr.titlePrefix,
        _cargoUpdatedAt: remoteUser._cargoUpdatedAt || Date.now(),
      });
      const changed =
        next.role !== curr.role ||
        next.scope !== curr.scope ||
        next.adminRole !== curr.adminRole ||
        next.adminStaffRole !== curr.adminStaffRole ||
        next.schoolRole !== curr.schoolRole ||
        next.cargoTitle !== curr.cargoTitle ||
        next.schoolName !== curr.schoolName;
      if (!changed) return;

      setCurrentUser(next);
      if (next.role === 'admin' || next.role === 'diretor' || next.role === 'professor') {
        setActiveRole(next.role);
      }
      try {
        localStorage.setItem('ucore_active_user', JSON.stringify(next));
        localStorage.setItem('ucore_active_role', next.role);
      } catch {}
      setCurrentView((prevView) => (!canUserAccessView(next, prevView).allowed ? 'home' : prevView));
      showToast(`Cargo atualizado em tempo real: ${next.cargoTitle || next.role}.`);
    };

    const unsubs: Array<() => void> = [];
    if (emailLow) {
      unsubs.push(subscribeToSingleUserStatus(emailLow, handleFirestoreUserDoc));
    }
    if (currentUser.id && currentUser.id.toLowerCase() !== emailLow) {
      unsubs.push(subscribeToSingleUserStatus(currentUser.id, handleFirestoreUserDoc));
    }
    return () => {
      unsubs.forEach((fn) => {
        try {
          fn();
        } catch {}
      });
    };
  }, [currentUser?.id, currentUser?.email, currentUser?.status, firestoreReinitTick]);

  // Active Role and session configuration state
  const [activeRole, setActiveRole] = useState<'admin' | 'diretor' | 'professor'>(() => {
    try {
      const savedRole = localStorage.getItem('ucore_active_role');
      if (savedRole === 'admin' || savedRole === 'diretor' || savedRole === 'professor') {
        return savedRole;
      }
    } catch {
      // ignore
    }
    if (currentUser?.role === 'admin' || currentUser?.role === 'diretor' || currentUser?.role === 'professor') {
      return currentUser.role;
    }
    return 'diretor'; // default to diretor as requested by user
  });

  // View-scoped, role-scoped & session-gated real-time Firestore listeners (Rules 1-5):
  // Attaches ONLY listeners needed for the current view/role + single-doc stats/dashboard,
  // Session-level Firestore listeners (dashboard stats, applications, quick requests)
  // Session-level lightweight stats listener ONLY (no full-table listeners on Dashboard boot)
  useEffect(() => {
    if (!currentUser || currentUser.status !== 'ativo') {
      resetRealtimeSyncScopeCache();
      return;
    }
    const unsubStats = subscribeToDashboardStats(
      (stats) => {
        setDashboardStats(stats);
      },
      (err) => {
        console.warn('[App] Aviso na subscrição Supabase de stats/dashboard:', err);
      }
    );

    return () => {
      try {
        unsubStats();
      } catch {}
      resetRealtimeSyncScopeCache();
    };
  }, [currentUser?.id, currentUser?.role, currentUser?.status, firestoreReinitTick]);

  // Lazy-loaded module listeners: attach applications / quick-requests Realtime ONLY while inside those views
  useEffect(() => {
    if (!currentUser || currentUser.status !== 'ativo') return;
    const viewLow = String(currentView || '').toLowerCase();
    const cleanups: Array<() => void> = [];

    if (
      currentUser.role === 'admin' &&
      (viewLow.includes('aprovac') || viewLow.includes('approval') || viewLow.includes('inscric'))
    ) {
      const unsubApps = initRealtimeApplicationsSync(undefined, (err) => {
        console.warn('[App] Aviso na subscrição Supabase de candidaturas:', err);
      });
      if (typeof unsubApps === 'function') cleanups.push(unsubApps);
    }

    if (
      (currentUser.role === 'admin' || currentUser.role === 'diretor') &&
      (viewLow.includes('servico') || viewLow.includes('quick'))
    ) {
      const unsubQuick = initRealtimeQuickRequestsSync(undefined, (err) => {
        console.warn('[App] Aviso na subscrição Supabase de serviços rápidos:', err);
      });
      if (typeof unsubQuick === 'function') cleanups.push(unsubQuick);
    }

    return () => {
      cleanups.forEach((fn) => {
        try {
          fn();
        } catch {}
      });
    };
  }, [currentUser?.id, currentUser?.role, currentUser?.status, currentView, firestoreReinitTick]);

  // View-scoped Supabase listener — reuses live subscriptions whenever the collection set is unchanged
  useEffect(() => {
    if (!currentUser || currentUser.status !== 'ativo') return;

    const resolvedSyncSchool =
      currentUser.role !== 'admin'
        ? { schoolId: currentUser.schoolId, schoolName: currentUser.schoolName }
        : activeRole !== 'admin'
        ? (() => {
            const activeDirSc = getActiveDirectorSchool(adminSchools, undefined, undefined, false);
            return activeDirSc
              ? { schoolId: activeDirSc.id, schoolName: activeDirSc.name }
              : { schoolId: undefined, schoolName: undefined };
          })()
        : { schoolId: undefined, schoolName: undefined };

    initViewScopedRealtimeSync(
      {
        view: currentView,
        role: activeRole,
        schoolId: resolvedSyncSchool.schoolId,
        schoolName: resolvedSyncSchool.schoolName,
      },
      (err) => {
        console.warn('[App] Aviso na sincronização Supabase da vista atual:', err);
      }
    );
  }, [currentUser?.id, currentUser?.role, currentUser?.status, currentUser?.schoolId, currentUser?.schoolName, currentView, activeRole, firestoreReinitTick]);

  // Idle prefetch of the 2–3 most common pages for the authenticated role so tab navigation feels instantaneous
  useEffect(() => {
    if (!currentUser || currentUser.status !== 'ativo') return;
    const rolePrefetchers: Array<() => Promise<unknown>> =
      activeRole === 'admin'
        ? [loadAdminSchoolsPage, loadAdminTeachersPage, loadAdminApprovalsPage]
        : activeRole === 'diretor'
        ? [loadDirectorTeachersPage, loadDirectorStudentsPage, loadDirectorClassesPage]
        : [loadTeacherClassPage, loadTeacherAttendancePage, loadTeacherProfilePage];

    const runPrefetch = () => {
      rolePrefetchers.forEach((loader) => {
        loader().catch(() => {});
      });
    };

    const ric = (window as any).requestIdleCallback;
    if (typeof ric === 'function') {
      const id = ric(runPrefetch, { timeout: 2500 });
      return () => {
        if (typeof (window as any).cancelIdleCallback === 'function') {
          (window as any).cancelIdleCallback(id);
        }
      };
    }
    const timer = setTimeout(runPrefetch, 1200);
    return () => clearTimeout(timer);
  }, [currentUser?.id, currentUser?.status, activeRole]);

  // Canal global cirúrgico Supabase Realtime (`sigre-sync`) + contadores leves (head: true) + fallback 60s
  const globalRealtimeRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!currentUser || currentUser.status !== 'ativo') return;

    let cancelled = false;
    let isRefreshingCounts = false;

    // Atualiza APENAS contadores exatos (.select('*', { count: 'exact', head: true })) — ZERO linhas transferidas!
    const refreshLightweightCounts = async (reason: string) => {
      if (cancelled || isRefreshingCounts) return;
      isRefreshingCounts = true;
      try {
        const stats = await refreshDashboardStatsFromServerCounts(true);
        if (!cancelled && stats) {
          setDashboardStats(stats);
        }
      } catch (err) {
        console.warn(`[App] Atualização leve de contadores (${reason}) falhou:`, err);
      } finally {
        isRefreshingCounts = false;
      }
    };

    const scheduleLightweightCountsRefresh = (reason: string, delayMs: number = 2500) => {
      if (globalRealtimeRefreshTimerRef.current) {
        clearTimeout(globalRealtimeRefreshTimerRef.current);
      }
      globalRealtimeRefreshTimerRef.current = setTimeout(() => {
        if (!cancelled) {
          void refreshLightweightCounts(reason);
        }
      }, delayMs);
    };

    // 1. Arranque ultrarrápido: apenas contadores exatos (head: true) + resgate offline só se existir fila legada
    void (async () => {
      await rescuePendingOfflineQueueToSupabase();
      if (!cancelled) {
        await refreshLightweightCounts('startup-head-counts');
      }
    })();

    // 2. Atualização cirúrgica direta em memória (INSERT, UPDATE, DELETE) — ZERO fetchAllRows em massa!
    const upsertById = <T extends { id: string }>(prev: T[], incoming: T): T[] => {
      const idx = prev.findIndex((item) => item.id === incoming.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...prev[idx], ...incoming };
        return next;
      }
      return [incoming, ...prev];
    };

    const TABLE_LOCAL_STORAGE_MIRRORS: Record<string, string[]> = {
      schools: ['ucore_admin_schools', 'ucore_registered_schools_v1'],
      teachers: ['ucore_admin_teachers', 'ucore_registered_teachers_v2', 'ucore_director_teachers_v1'],
      students: ['ucore_admin_students', 'ucore_registered_students_v2', 'ucore_director_students'],
      directors: ['ucore_admin_directors'],
      applications: ['ucore_pending_applications'],
      quick_requests: ['sigre_quick_services_local_cache'],
      efectividade: ['sigre_cadastramento_efectividade_v2'],
      declaracao_servico: ['sigre_declaracao_servico_v1'],
      rooms: ['ucore_director_rooms'],
      classes: ['ucore_director_classes'],
      grades: ['sigre_teacher_mini_pautas_v5_blank'],
      announcements: ['ucore_school_announcements_v1'],
      guias_ferias: ['sigre_guias_ferias_records_v1'],
      guias_colocacao: ['sigre_guias_colocacao_records_v1'],
      fichas_avaliacao: ['sigre_fichas_avaliacao_records_v1'],
      cadastro_docente: ['cadastro-docente-registos'],
    };

    const patchLocalStorageMirrorSurgically = (
      table: string,
      eventType: string,
      row?: any,
      oldRow?: any
    ) => {
      const keys = TABLE_LOCAL_STORAGE_MIRRORS[table];
      if (!keys || typeof localStorage === 'undefined') return;
      const prevFlag = Boolean((window as any).__SIGRE_APPLYING_SERVER_STATE);
      (window as any).__SIGRE_APPLYING_SERVER_STATE = true;
      try {
        for (const key of keys) {
          const raw = localStorage.getItem(key);
          if (!raw) continue;
          const parsed = JSON.parse(raw);
          if (!Array.isArray(parsed)) continue;
          let next: any[] | null = null;
          if ((eventType === 'INSERT' || eventType === 'UPDATE') && row?.id) {
            next = upsertById(parsed, row);
          } else if (eventType === 'DELETE' && oldRow?.id) {
            const delId = String(oldRow.id);
            const filtered = parsed.filter((item: any) => String(item?.id || '') !== delId);
            if (filtered.length !== parsed.length) next = filtered;
          }
          if (next) {
            localStorage.setItem(key, JSON.stringify(next));
          }
        }
        if (table === 'grades' || table === 'mini_pautas_trimestrais' || table === 'mini_pautas_disciplinas' || table === 'pautas_finais') {
          window.dispatchEvent(new CustomEvent('sigre-minipautas-updated'));
        } else if (table === 'efectividade') {
          window.dispatchEvent(new CustomEvent('sigre-efectividade-updated'));
        } else if (table === 'declaracao_servico') {
          window.dispatchEvent(new CustomEvent('sigre-declaracao-servico-updated'));
        } else {
          window.dispatchEvent(new CustomEvent('sigre-data-synced'));
        }
      } catch {
        // Ignora erro de JSON/quota no espelho secundário
      } finally {
        (window as any).__SIGRE_APPLYING_SERVER_STATE = prevFlag;
      }
    };

    const unsubGlobalRealtime = subscribeSigreGlobalRealtime(
      (payload) => {
        if (cancelled) return;
        if (payload.table === 'tombstones' && payload.row?.col && payload.row?.entityId) {
          addEntityTombstone(String(payload.row.col), String(payload.row.entityId), true);
        }

        if (payload.eventType === 'INSERT' && payload.row?.id) {
          const inserted = payload.row as any;
          if (payload.table === 'schools') {
            setAdminSchools((prev) => upsertById(prev, inserted));
          } else if (payload.table === 'teachers') {
            setAdminTeachers((prev) => upsertById(prev, inserted));
          } else if (payload.table === 'students') {
            setAdminStudents((prev) => upsertById(prev, inserted));
          } else if (payload.table === 'directors') {
            setAdminDirectors((prev) => upsertById(prev, inserted));
          }
        } else if (payload.eventType === 'UPDATE' && payload.row?.id) {
          const updated = payload.row as any;
          if (payload.table === 'schools') {
            setAdminSchools((prev) => upsertById(prev, updated));
          } else if (payload.table === 'teachers') {
            setAdminTeachers((prev) => upsertById(prev, updated));
          } else if (payload.table === 'students') {
            setAdminStudents((prev) => upsertById(prev, updated));
          } else if (payload.table === 'directors') {
            setAdminDirectors((prev) => upsertById(prev, updated));
          }
        } else if (payload.eventType === 'DELETE' && payload.oldRow?.id) {
          const deletedId = String(payload.oldRow.id);
          if (payload.table === 'schools') {
            setAdminSchools((prev) => prev.filter((s) => s.id !== deletedId));
          } else if (payload.table === 'teachers') {
            setAdminTeachers((prev) => prev.filter((t) => t.id !== deletedId));
          } else if (payload.table === 'students') {
            setAdminStudents((prev) => prev.filter((s) => s.id !== deletedId));
          } else if (payload.table === 'directors') {
            setAdminDirectors((prev) => prev.filter((d) => d.id !== deletedId));
          }
        }

        patchLocalStorageMirrorSurgically(payload.table, payload.eventType, payload.row, payload.oldRow);
        // Atualiza apenas contadores leves (head: true) com debounce de 2.5s — sem refetch da tabela inteira!
        scheduleLightweightCountsRefresh(`realtime:${payload.table}:${payload.eventType}`, 2500);
      },
      {
        onReconnect: () => {
          if (!cancelled) {
            resetRealtimeSyncScopeCache();
            setFirestoreReinitTick((t) => t + 1);
            void refreshLightweightCounts('realtime-reconnect');
          }
        },
        onBackgroundPoll: () => {
          if (!cancelled) {
            void refreshLightweightCounts('background-poll-60s');
          }
        },
        pollIntervalMs: SUPABASE_FALLBACK_POLL_MS,
      }
    );

    // 3. Revalidação leve com debounce de 2.5s (minInterval 15s) ao regressar ao separador
    const unsubFocus = attachWindowFocusRevalidation(() => {
      void refreshLightweightCounts('focus-visibility');
    }, 15_000, 2_500);

    return () => {
      cancelled = true;
      if (globalRealtimeRefreshTimerRef.current) {
        clearTimeout(globalRealtimeRefreshTimerRef.current);
        globalRealtimeRefreshTimerRef.current = null;
      }
      unsubGlobalRealtime();
      unsubFocus();
    };
  }, [currentUser?.id, currentUser?.role, currentUser?.status, currentUser?.schoolId, currentUser?.schoolName]);



  // Persist currentView in sessionStorage only while a session is active
  useEffect(() => {
    try {
      if (currentUser) {
        sessionStorage.setItem('ucore_session_view', currentView);
      } else {
        sessionStorage.removeItem('ucore_session_view');
      }
    } catch {
      // ignore
    }
  }, [currentView, currentUser]);

  useEffect(() => {
    try {
      localStorage.setItem('ucore_active_role', activeRole);
    } catch {
      // ignore
    }
  }, [activeRole]);

  // Profile view states for direct navigation to general vs settings/password zone
  const [profileInitialTab, setProfileInitialTab] = useState<'visao-geral' | 'configuracoes'>('visao-geral');
  const [profileFocusZone, setProfileFocusZone] = useState(false);
  const [settingsTriggerCount, setSettingsTriggerCount] = useState(0);

  // Curated faculty portraits assigned consistently to registered teachers (compact WebP)
  const TEACHER_PORTRAITS: string[] = [
    'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?q=70&w=180&fm=webp&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1534528741775-53994a69daeb?q=70&w=180&fm=webp&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?q=70&w=180&fm=webp&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1580894732444-8ecded7900cd?q=70&w=180&fm=webp&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?q=70&w=180&fm=webp&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1573497019940-1c28c88b4f3e?q=70&w=180&fm=webp&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?q=70&w=180&fm=webp&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1567532939604-b6b5b0db2604?q=70&w=180&fm=webp&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?q=70&w=180&fm=webp&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1544005313-94ddf0286df2?q=70&w=180&fm=webp&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?q=70&w=180&fm=webp&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1531746020798-e6953c6e8e04?q=70&w=180&fm=webp&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1560250097-0b93528c311a?q=70&w=180&fm=webp&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1573496799652-408c2ac9fe98?q=70&w=180&fm=webp&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1548142813-c348350df52b?q=70&w=180&fm=webp&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1522075469751-3a6694fb2f61?q=70&w=180&fm=webp&auto=format&fit=crop',
  ];

  // Strictly use teachers registered in the unified system dataset, scoped to the user's school when not in global Admin mode
  const schoolMembers: SchoolMember[] = useMemo(() => {
    const isScopedRole =
      (currentUser && currentUser.role !== 'admin') ||
      activeRole === 'diretor' ||
      activeRole === 'professor' ||
      activeRole === 'aluno';

    const resolvedSchool = isScopedRole
      ? getActiveDirectorSchool(
          unifiedDataset.schools,
          currentUser?.schoolName,
          currentUser?.schoolId,
          Boolean(currentUser && currentUser.role !== 'admin')
        )
      : undefined;

    const targetSchool: AdminSchool | undefined =
      resolvedSchool ||
      (isScopedRole && (currentUser?.schoolName || currentUser?.schoolId)
        ? ({
            id: currentUser?.schoolId || 'scoped-school',
            name: currentUser?.schoolName || '',
          } as AdminSchool)
        : undefined);

    const visibleTeachers = isScopedRole
      ? targetSchool
        ? unifiedDataset.teachers.filter((t) =>
            doesTeacherBelongToSchool(t, targetSchool, unifiedDataset.schools)
          )
        : []
      : unifiedDataset.teachers;

    return visibleTeachers.map((t, idx) => {
      const emailSlug = t.name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '.')
        .replace(/\.+/g, '.');

      const photo = TEACHER_PORTRAITS[idx % TEACHER_PORTRAITS.length];

      const roleProf = getSubdirectorRoleProfile(t);

      return {
        id: t.id,
        name: t.name,
        role: roleProf.isNonTeaching ? roleProf.cargoLabel : t.category || `Professor(a) de ${t.subject || 'Ensino Geral'}`,
        photo,
        department: roleProf.isNonTeaching ? `${roleProf.gabinete} • ${t.schoolName}` : t.schoolName || 'Corpo Docente',
        schoolName: t.schoolName,
        subject: roleProf.isNonTeaching ? roleProf.cargoLabel : t.subject,
        gradeClass: roleProf.isNonTeaching ? roleProf.areaAtuacao : t.gradeClass,
        turma: roleProf.isNonTeaching ? roleProf.turmaLabel : t.turma,
        room: roleProf.isNonTeaching ? roleProf.gabinete : t.room,
        location: t.location,
        presenceRate: t.presenceRate,
        phone: t.phone,
        email: `${emailSlug}@educacao.gov.ao`,
        bio: roleProf.isNonTeaching
          ? `${roleProf.cargoLabel} com registo oficial ativo na unidade orgânica ${t.schoolName} (${roleProf.gabinete}). Responsável por ${roleProf.areaAtuacao} — ${roleProf.funcoesResumo}`
          : `Professor(a) com registro oficial ativo no sistema escolar de Quêssua (${t.schoolName}). Leciona ${t.subject} (${t.gradeClass || 'Ensino Regular'} - ${t.turma || 'Turma A'}) na ${t.room || 'Sala de Aula'} (${t.location || 'Bloco Central'}), com taxa de assiduidade pedagógica registada de ${t.presenceRate}%.`,
      };
    });
  }, [unifiedDataset, currentUser, activeRole]);

  // Resolve the freshest authoritative record & turma assignments for the logged-in professor across all live stores
  const loggedInTeacherScope = useMemo(() => {
    if (!currentUser || currentUser.role !== 'professor') {
      return { record: null as any, assignments: [] as any[] };
    }
    const uEmail = (currentUser.email || '').trim().toLowerCase();
    const uName = `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim();
    const uSchool = (currentUser.schoolName || '').trim();
    const userCand = {
      id: currentUser.id,
      biNif: currentUser.biNumber,
      email: uEmail,
      name: uName,
      schoolId: currentUser.schoolId,
      schoolName: uSchool,
    };
    const matchesLoggedTeacher = (cand: any) => {
      if (!cand || typeof cand !== 'object') return false;
      return isSameCanonicalTeacher(cand, userCand);
    };

    const candidates: any[] = [];
    if (
      Array.isArray((currentUser as any).assignedTurmas) ||
      typeof (currentUser as any)._clearAssignments === 'boolean'
    ) {
      candidates.push(currentUser);
    }
    adminTeachers.forEach((t) => {
      if (matchesLoggedTeacher(t)) candidates.push(t);
    });
    try {
      getStoredTeachers().forEach((t) => {
        if (matchesLoggedTeacher(t)) candidates.push(t);
      });
    } catch {}
    try {
      const rawDir = localStorage.getItem('ucore_director_teachers_v1');
      if (rawDir) {
        const parsedDir = JSON.parse(rawDir);
        if (Array.isArray(parsedDir)) {
          parsedDir.forEach((t: any) => {
            if (matchesLoggedTeacher(t)) candidates.push(t);
          });
        }
      }
    } catch {}
    try {
      const rawUsers = localStorage.getItem('ucore_registered_users');
      if (rawUsers) {
        const parsedUsers = JSON.parse(rawUsers);
        if (Array.isArray(parsedUsers)) {
          parsedUsers.forEach((u: any) => {
            if (
              u &&
              (Array.isArray(u.assignedTurmas) || typeof u._clearAssignments === 'boolean') &&
              matchesLoggedTeacher({
                ...u,
                biNif: u.biNumber || u.biNif,
                name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.name,
              })
            ) {
              candidates.push(u);
            }
          });
        }
      }
    } catch {}

    if (candidates.length === 0) {
      return { record: null as any, assignments: [] as any[] };
    }

    let bestRec = candidates[0];
    let bestTs = getTeacherAssignmentTimestamp(bestRec);
    for (let i = 1; i < candidates.length; i++) {
      const cand = candidates[i];
      const candTs = getTeacherAssignmentTimestamp(cand);
      if (candTs > bestTs) {
        bestRec = cand;
        bestTs = candTs;
      } else if (candTs === bestTs) {
        const candAsg = getEffectiveTeacherAssignments(cand);
        const bestAsg = getEffectiveTeacherAssignments(bestRec);
        if (cand._clearAssignments && !bestRec._clearAssignments && bestAsg.length === 0) {
          bestRec = cand;
        } else if (candAsg.length > 0 && bestAsg.length === 0 && !bestRec._clearAssignments) {
          bestRec = cand;
        }
      }
    }

    return {
      record: bestRec,
      assignments: getEffectiveTeacherAssignments(bestRec),
    };
  }, [currentUser, adminTeachers, teacherSyncTick]);

  // Strictly scope teacherStudents to the logged-in teacher's / director's school AND (for professors) exclusively to their assigned turmas
  const scopedTeacherStudents: StudentProfile[] = useMemo(() => {
    const isNonAdmin = Boolean(currentUser && currentUser.role !== 'admin');
    const resolvedSchool = getActiveDirectorSchool(
      adminSchools,
      currentUser?.schoolName,
      currentUser?.schoolId,
      isNonAdmin
    );
    const targetSchool: AdminSchool | undefined =
      resolvedSchool ||
      (isNonAdmin && (currentUser?.schoolName || currentUser?.schoolId)
        ? ({
            id: currentUser?.schoolId || 'scoped-school',
            name: currentUser?.schoolName || '',
          } as AdminSchool)
        : undefined);
    if (!targetSchool) return isNonAdmin ? [] : teacherStudents;

    if (currentUser?.role === 'professor' && loggedInTeacherScope.assignments.length === 0) {
      return [];
    }

    const detailedList = getStoredStudents();
    const allMiniPautas = getStoredMiniPautas();
    const directorStudentsList: any[] = (() => {
      try {
        const raw = localStorage.getItem('ucore_director_students');
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    })();
    const mergedMap = new Map<string, StudentProfile>();

    const buildRealStudentGrades = (
      studentId: string,
      studentName: string,
      stuClasse: string,
      stuTurma: string,
      stuSchool: string,
      existingGrades?: StudentProfile['grades']
    ): { disciplinas: string[]; grades: StudentProfile['grades'] } => {
      const officialDiscs = getDisciplinasForClass(stuClasse);
      const normC = normalizeClasseName(stuClasse);
      const normT = normalizeTurmaName(stuTurma);
      const normName = normalizeStudentMatchKey(studentName);

      const turmaMiniPautas = allMiniPautas.filter((mp) => {
        if (normalizeClasseName(mp.classe || '') !== normC) return false;
        if (normalizeTurmaName(mp.turma || '') !== normT) return false;
        const mpSchool = (mp.schoolName || '').trim();
        if (stuSchool && mpSchool) {
          return areSameCanonicalSchool({ name: stuSchool }, { name: mpSchool });
        }
        return true;
      });

      const grades: StudentProfile['grades'] = officialDiscs.map((disc) => {
        const mp = turmaMiniPautas.find(
          (item) => (item.disciplina || '').trim().toLowerCase() === disc.trim().toLowerCase()
        );
        const mpRow = mp?.rows?.find(
          (st) => st.studentId === studentId || normalizeStudentMatchKey(st.nomeCompleto) === normName
        );
        if (mpRow) {
          const hasT3 = (mpRow.t3?.mac || 0) > 0 || (mpRow.t3?.nt ?? mpRow.t3?.npt ?? 0) > 0 || (mpRow.t3?.mt || 0) > 0;
          const hasT2 = (mpRow.t2?.mac || 0) > 0 || (mpRow.t2?.nt ?? mpRow.t2?.npt ?? 0) > 0 || (mpRow.t2?.mt || 0) > 0;
          const hasT1 = (mpRow.t1?.mac || 0) > 0 || (mpRow.t1?.nt ?? mpRow.t1?.npt ?? 0) > 0 || (mpRow.t1?.mt || 0) > 0;
          const activeTri = hasT3 ? mpRow.t3 : hasT2 ? mpRow.t2 : hasT1 ? mpRow.t1 : null;
          if (activeTri) {
            const p1 = Number(activeTri.mac || 0);
            const trabalho = Number(activeTri.nt ?? activeTri.npt ?? 0);
            const computedMt = p1 > 0 || trabalho > 0 ? calcMT(p1, trabalho) : Number(activeTri.mt || 0);
            const media = mpRow.mfd > 0 ? Number(mpRow.mfd) : computedMt;
            const status: 'Aprovado' | 'Recuperação' | 'Reprovado' =
              media > 0 ? (isPassingGradeForClass(media, stuClasse) ? 'Aprovado' : 'Recuperação') : 'Recuperação';
            return {
              subject: disc,
              p1,
              p2: 0,
              trabalho,
              media,
              status,
            };
          }
        }

        const prev = existingGrades?.find(
          (g) => g.subject.trim().toLowerCase() === disc.trim().toLowerCase()
        );
        if (prev && (prev.p1 > 0 || prev.trabalho > 0 || prev.media > 0)) {
          return prev;
        }

        return {
          subject: disc,
          p1: 0,
          p2: 0,
          trabalho: 0,
          media: 0,
          status: 'Recuperação' as const,
        };
      });

      return { disciplinas: officialDiscs, grades };
    };

    teacherStudents.forEach((ts) => {
      if (isBannedSchoolOrEntity({ id: ts.id, name: ts.name }) || isEntityTombstoned('students', ts.id)) {
        return;
      }
      const matchingDetailed = detailedList.find(
        (d) =>
          d.id === ts.id ||
          normalizeStudentMatchKey(d.nomeCompleto || d.name || '') === normalizeStudentMatchKey(ts.name || '')
      );
      if (
        matchingDetailed &&
        !isBannedSchoolOrEntity({ id: matchingDetailed.id, name: matchingDetailed.nomeCompleto || matchingDetailed.name, schoolName: matchingDetailed.escola }) &&
        !isEntityTombstoned('students', matchingDetailed.id) &&
        doesStudentBelongToSchool(matchingDetailed, targetSchool, adminSchools)
      ) {
        const stuName = matchingDetailed.nomeCompleto || matchingDetailed.name || ts.name;
        const stuClasse = matchingDetailed.classeEtapaModulo || matchingDetailed.classe || ts.classe || '';
        const stuTurma = matchingDetailed.turma || ts.turma || 'Turma A';
        const stuSala = matchingDetailed.sala || ts.sala || 'Sala 01';
        const synced = buildRealStudentGrades(
          ts.id,
          stuName,
          stuClasse,
          stuTurma,
          targetSchool.name || '',
          ts.grades
        );
        mergedMap.set(ts.id, {
          ...ts,
          name: stuName,
          classe: stuClasse,
          turma: stuTurma,
          sala: stuSala,
          disciplinas: synced.disciplinas,
          grades: synced.grades,
        });
      }
    });

    detailedList.forEach((d) => {
      if (!d) return;
      const stuName = d.nomeCompleto || d.name || '';
      if (!stuName) return;
      const sId = d.id || `std-${stuName}`;
      if (
        isBannedSchoolOrEntity({ id: sId, name: stuName, schoolName: d.escola }) ||
        isEntityTombstoned('students', sId)
      ) {
        return;
      }
      if (!doesStudentBelongToSchool(d, targetSchool, adminSchools)) return;
      const normStuName = normalizeStudentMatchKey(stuName);
      const alreadyByName = Array.from(mergedMap.values()).some(
        (existing) => existing.id === sId || normalizeStudentMatchKey(existing.name || '') === normStuName
      );
      if (!alreadyByName) {
        const hasDocs = d.possuiDocumento ?? (d.tipoDocumento !== 'sem Documento');
        const stuClasse = d.classeEtapaModulo || d.classe || '';
        const stuTurma = d.turma || 'Turma A';
        const synced = buildRealStudentGrades(sId, stuName, stuClasse, stuTurma, targetSchool.name || '');
        mergedMap.set(sId, {
          id: sId,
          name: stuName,
          numeroChamada: mergedMap.size + 1,
          sala: d.sala || 'Sala 01',
          turma: stuTurma,
          periodo: d.periodo || d.turno || 'Manhã',
          classe: stuClasse,
          genero: d.genero === 'M' ? 'M' : 'F',
          idade: d.idadeCalculada ?? d.idade ?? 10,
          dataNascimento: d.dataNascimento,
          condicaoMatricula: d.condicaoMatricula,
          foto: d.foto,
          tipoDocumento: d.tipoDocumento as any,
          numeroDocumento: d.numeroDocumento,
          anexoDocumentoNome: d.anexoDocumentoNome,
          temDocumentos: hasDocs,
          nomePai: d.nomePai,
          nomeMae: d.nomeMae,
          encarregado: d.encarregado,
          parentescoEncarregado: d.parentescoEncarregado,
          telefone: d.telefone,
          telefoneAlternativo: d.telefoneAlternativo,
          endereco: d.endereco,
          observacoes: d.observacoes,
          presencaPercent: d.attendanceRate ?? 100,
          faltas: 0,
          disciplinas: synced.disciplinas,
          grades: synced.grades,
        });
      }
    });

    // Ingest ucore_director_students belonging to targetSchool
    directorStudentsList.forEach((ds) => {
      if (!ds) return;
      const d = ds.registrationData;
      const stuName = ds.name || d?.nomeCompleto || d?.name || '';
      if (!stuName) return;
      const sId = ds.id || `std-${stuName}`;
      if (
        isBannedSchoolOrEntity({ id: sId, name: stuName, schoolName: ds.escola || ds.schoolName || d?.escola }) ||
        isEntityTombstoned('students', sId)
      ) {
        return;
      }
      if (!doesStudentBelongToSchool(ds, targetSchool, adminSchools)) return;
      const normStuName = normalizeStudentMatchKey(stuName);
      const alreadyByName = Array.from(mergedMap.values()).some(
        (existing) => existing.id === sId || normalizeStudentMatchKey(existing.name || '') === normStuName
      );
      if (!alreadyByName) {
        const stuClasse = ds.gradeClass || d?.classeEtapaModulo || d?.classe || '';
        const stuTurma = ds.turma || d?.turma || 'Turma A';
        const synced = buildRealStudentGrades(sId, stuName, stuClasse, stuTurma, targetSchool.name || '');
        mergedMap.set(sId, {
          id: sId,
          name: stuName,
          numeroChamada: mergedMap.size + 1,
          sala: ds.room || d?.sala || 'Sala 01',
          turma: stuTurma,
          periodo: d?.periodo || d?.turno || 'Manhã',
          classe: stuClasse,
          genero: (ds.gender === 'M' || d?.genero === 'M') ? 'M' : 'F',
          idade: ds.idade ?? d?.idade ?? 10,
          dataNascimento: ds.dataNascimento || d?.dataNascimento,
          condicaoMatricula: ds.condicaoMatricula || d?.condicaoMatricula,
          foto: ds.foto || d?.foto,
          tipoDocumento: (ds.documentType || d?.tipoDocumento) as any,
          numeroDocumento: ds.numeroDocumento || d?.numeroDocumento,
          anexoDocumentoNome: ds.anexoDocumentoNome || d?.anexoDocumentoNome,
          temDocumentos: Boolean(ds.hasDocuments),
          encarregado: ds.guardianName || d?.encarregado,
          telefone: d?.telefone,
          endereco: ds.location || d?.endereco,
          presencaPercent: ds.presenceRate ?? 100,
          faltas: 0,
          disciplinas: synced.disciplinas,
          grades: synced.grades,
        });
      }
    });

    // Ensure 100% parity with adminStudents belonging to targetSchool
    adminStudents.forEach((ast) => {
      if (!ast) return;
      const stuName = ast.name || ast.registrationData?.nomeCompleto || '';
      if (!stuName) return;
      const sId = ast.id || `std-${stuName}`;
      if (
        isBannedSchoolOrEntity({ id: sId, name: stuName, schoolName: ast.schoolName || ast.registrationData?.escola }) ||
        isEntityTombstoned('students', sId)
      ) {
        return;
      }
      if (!doesStudentBelongToSchool(ast, targetSchool, adminSchools)) return;
      const normStuName = normalizeStudentMatchKey(stuName);
      const alreadyByName = Array.from(mergedMap.values()).some(
        (existing) => existing.id === sId || normalizeStudentMatchKey(existing.name || '') === normStuName
      );
      if (!alreadyByName) {
        const d = ast.registrationData;
        const stuClasse = ast.gradeClass || d?.classeEtapaModulo || d?.classe || '';
        const stuTurma = ast.turma || d?.turma || 'Turma A';
        const synced = buildRealStudentGrades(sId, stuName, stuClasse, stuTurma, targetSchool.name || '');
        mergedMap.set(sId, {
          id: sId,
          name: stuName,
          numeroChamada: mergedMap.size + 1,
          sala: ast.room || d?.sala || 'Sala 01',
          turma: stuTurma,
          periodo: d?.periodo || d?.turno || 'Manhã',
          classe: stuClasse,
          genero: ast.gender === 'M' ? 'M' : 'F',
          idade: ast.idade ?? d?.idade ?? 10,
          dataNascimento: ast.dataNascimento || d?.dataNascimento,
          condicaoMatricula: ast.condicaoMatricula || d?.condicaoMatricula,
          foto: ast.foto || d?.foto,
          tipoDocumento: (ast.documentType || d?.tipoDocumento) as any,
          numeroDocumento: ast.numeroDocumento || d?.numeroDocumento,
          anexoDocumentoNome: ast.anexoDocumentoNome || d?.anexoDocumentoNome,
          temDocumentos: ast.hasDocuments,
          encarregado: ast.guardianName || d?.encarregado,
          telefone: d?.telefone,
          endereco: ast.location || d?.endereco,
          presencaPercent: ast.presenceRate ?? 100,
          faltas: 0,
          disciplinas: synced.disciplinas,
          grades: synced.grades,
        });
      }
    });

    const schoolScoped = Array.from(mergedMap.values());
    if (currentUser?.role === 'professor') {
      const assignedPairs = loggedInTeacherScope.assignments.map((a) => ({
        classe: normalizeClasseName(a.gradeClass),
        turma: normalizeTurmaName(a.turma),
      }));
      return schoolScoped.filter((s) =>
        assignedPairs.some(
          (pair) =>
            normalizeClasseName(s.classe || '') === pair.classe &&
            normalizeTurmaName(s.turma || '') === pair.turma
        )
      );
    }

    return schoolScoped;
  }, [teacherStudents, adminStudents, adminSchools, currentUser, loggedInTeacherScope, miniPautaSyncTick]);

  // Keep teacherProfile immediately synchronized with the Director/Subdirector's latest turma assignment
  useEffect(() => {
    if (!currentUser || currentUser.role !== 'professor') return;
    const rec = loggedInTeacherScope.record;
    const primaryAsg = loggedInTeacherScope.assignments[0];
    const resolvedName =
      `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() ||
      rec?.name ||
      rec?.nomeCompleto ||
      teacherProfile.name;
    const resolvedSchool =
      currentUser.schoolName ||
      rec?.schoolName ||
      rec?.nomeEscola ||
      teacherProfile.escola;
    const nextClasse = primaryAsg ? primaryAsg.gradeClass : 'Sem turma atribuída';
    const nextTurma = primaryAsg ? primaryAsg.turma : '---';
    const nextSala = primaryAsg ? primaryAsg.room : 'A definir';
    const nextPeriodo = primaryAsg?.shift || rec?.shift || rec?.primaryShift || 'Manhã';
    const rawDisc = String(primaryAsg?.subject || rec?.subject || rec?.disciplinas || '').trim();
    const nextDisciplinas: string[] = rawDisc
      ? rawDisc
          .split(/[,;/]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      : teacherProfile.disciplinas;

    setTeacherProfile((prev) => {
      const sameDisciplinas =
        prev.disciplinas.length === nextDisciplinas.length &&
        prev.disciplinas.every((d, i) => d === nextDisciplinas[i]);
      if (
        prev.name === resolvedName &&
        prev.email === (currentUser.email || rec?.email || prev.email) &&
        prev.escola === resolvedSchool &&
        prev.classe === nextClasse &&
        prev.turma === nextTurma &&
        prev.sala === nextSala &&
        prev.periodo === nextPeriodo &&
        sameDisciplinas &&
        prev.totalAlunos === scopedTeacherStudents.length
      ) {
        return prev;
      }
      return {
        ...prev,
        name: resolvedName,
        email: currentUser.email || rec?.email || prev.email,
        telefone: currentUser.phone || rec?.phone || rec?.telefone || prev.telefone,
        escola: resolvedSchool,
        classe: nextClasse,
        turma: nextTurma,
        sala: nextSala,
        periodo: nextPeriodo,
        disciplinas: nextDisciplinas,
        totalAlunos: scopedTeacherStudents.length,
      };
    });
  }, [currentUser, loggedInTeacherScope, scopedTeacherStudents.length]);

  // Chat System Dynamic State
  const [isChatOpen, setIsChatOpen] = useState(false);

  // Real-Time Zoom-style Video Meeting State
  const [activeMeeting, setActiveMeeting] = useState<{
    isOpen: boolean;
    roomId: string;
    roomTitle: string;
    initialVideo: boolean;
    initialAudio: boolean;
  }>({
    isOpen: false,
    roomId: '',
    roomTitle: '',
    initialVideo: true,
    initialAudio: true,
  });

  const handleOpenMeeting = (roomId: string, roomTitle?: string, initialVideo = true, initialAudio = true) => {
    setActiveMeeting({
      isOpen: true,
      roomId,
      roomTitle: roomTitle || `Reunião ${roomId.toUpperCase()}`,
      initialVideo,
      initialAudio,
    });
  };

  const handleCloseMeeting = () => {
    setActiveMeeting((prev) => ({ ...prev, isOpen: false }));
  };

  // Check URL query parameters for direct meeting joins (?meet=id or ?room=id) and direct routing
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const meetCode = params.get('meet') || params.get('room') || params.get('sala');
      if (meetCode) {
        const cleanCode = meetCode.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
        if (cleanCode) {
          handleOpenMeeting(cleanCode, `Reunião ${cleanCode.toUpperCase()}`, true);
        }
      }

      const path = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
      const pageParam = (params.get('view') || params.get('page') || path).toLowerCase().trim();

      if (!pageParam || pageParam === 'home' || pageParam === 'inicio') {
        // default home
      } else if (pageParam === 'login' || pageParam === 'entrar') {
        setCurrentPage('login');
      } else if (pageParam === 'register' || pageParam === 'criar-conta' || pageParam === 'registo') {
        setCurrentPage('register');
      } else if (pageParam === 'faq' || pageParam === 'perguntas') {
        setCurrentView('faq');
      } else if (pageParam === 'mapas' || pageParam === 'rotas' || pageParam === 'mapa') {
        setCurrentView('mapas');
      } else if (pageParam === 'sobre' || pageParam === 'about') {
        setCurrentView('sobre');
      } else if (pageParam === 'termos' || pageParam === 'terms') {
        setCurrentView('termos');
      } else if (pageParam === 'privacidade' || pageParam === 'privacy') {
        setCurrentView('privacidade');
      } else if (pageParam === 'seguranca' || pageParam === 'security') {
        setCurrentView('seguranca');
      } else if (pageParam === 'reunioes' || pageParam === 'reunioes-salas') {
        setCurrentView('reunioes');
      } else if (
        pageParam === 'cases' ||
        pageParam === 'casos' ||
        pageParam === 'casos-de-sucesso' ||
        pageParam === 'sucesso'
      ) {
        setCurrentView('cases');
      } else if (
        pageParam === 'obrigado' ||
        pageParam === 'thank-you' ||
        pageParam === 'agradecimento' ||
        pageParam === 'confirmacao'
      ) {
        setCurrentView('obrigado');
      } else if (pageParam === '404' || pageParam === 'not-found' || pageParam === 'erro-404') {
        setCurrentView('404');
      } else if (
        pageParam === 'servicos-rapidos' ||
        pageParam === 'servicos-sem-login' ||
        pageParam === 'servicos' ||
        pageParam === 'servicos-cidadao' ||
        pageParam === 'balcao-rapido' ||
        pageParam === 'pedidos-rapidos'
      ) {
        setCurrentView('servicos-rapidos');
      } else if (!pageParam.includes('.')) {
        // Any unknown SPA route renders the styled 404 recovery page
        setCurrentView('404');
      }
    } catch {
      // ignore
    }
  }, []);
  const [chatChannels, setChatChannels] = useState<ChatChannel[]>(() => {
    try {
      const saved = localStorage.getItem('ucore_chat_channels_v3');
      if (saved) return JSON.parse(saved);

      const oldSaved = localStorage.getItem('ucore_chat_channels');
      if (oldSaved) {
        const parsed = JSON.parse(oldSaved);
        if (Array.isArray(parsed) && parsed.length > 0 && parsed.every((c: ChatChannel) => typeof c.schoolName === 'string' && c.schoolName.length > 0)) {
          return parsed;
        }
      }
      return initialChatChannels;
    } catch {
      return initialChatChannels;
    }
  });

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() => {
    try {
      const saved = localStorage.getItem('ucore_chat_messages');
      return saved ? JSON.parse(saved) : initialChatMessages;
    } catch {
      return initialChatMessages;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('ucore_chat_messages', JSON.stringify(chatMessages));
    } catch {
      // ignore
    }
  }, [chatMessages]);

  useEffect(() => {
    try {
      localStorage.setItem('ucore_chat_channels_v3', JSON.stringify(chatChannels));
      localStorage.setItem('ucore_chat_channels', JSON.stringify(chatChannels));
    } catch {
      // ignore
    }
  }, [chatChannels]);

  // Session-gated real-time chat synchronization (Rule 3: never subscribe before login)
  useEffect(() => {
    if (!currentUser || currentUser.status !== 'ativo') {
      realtimeChat.stopCloudSync();
      return;
    }
    const unsub = realtimeChat.subscribeMessages((newMsg) => {
      setChatMessages((prev) => {
        if (prev.some((m) => m.id === newMsg.id)) return prev;
        return [...prev, newMsg];
      });

      setChatChannels((prev) =>
        prev.map((c) =>
          c.id === newMsg.channelId
            ? {
                ...c,
                lastMessageSnippet: `${newMsg.senderName.split(' ')[0]}: ${newMsg.content}`,
                lastMessageTime: 'Agora',
              }
            : c
        )
      );
    });

    return () => {
      unsub();
      realtimeChat.stopCloudSync();
    };
  }, [currentUser?.id, currentUser?.status]);

  // Initialize Lenis global smooth scrolling and scroll reveals across all pages
  useEffect(() => {
    const cleanup = initSmoothScroll();
    return cleanup;
  }, []);

  // When switching page or view, smoothly reset scroll to top, refresh reveals, and update document.title (Prompt Mestre v4 Seção 15.1 & 23.1)
  useEffect(() => {
    scrollToTop(true);
    const viewTitles: Record<string, string> = {
      home: 'Painel Institucional',
      'admin-dashboard': 'Painel Central da Administração',
      'admin-estatisticas': 'Estatísticas da Rede Escolar',
      'admin-escolas': 'Gestão da Rede de Escolas',
      'admin-directores': 'Corpo Directivo Municipal',
      'admin-professores': 'Quadro Docente Municipal',
      'admin-alunos': 'Registo Geral de Alunos',
      'admin-anuncios': 'Demandas, Circulares e Editais',
      'admin-aprovacoes': 'Central de Homologações',
      'admin-inscricoes': 'Homologação de Inscrições',
      'admin-perfil': 'Perfil do Administrador',
      'admin-supabase': 'Supabase',
      supabase: 'Supabase',
      'diretor-dashboard': 'Painel da Direcção Escolar',
      'diretor-estatisticas': 'Estatísticas da Unidade Escolar',
      'diretor-professores': 'Corpo Docente da Escola',
      'diretor-presenca': 'Livro de Ponto Docente',
      'diretor-alunos': 'Alunos Matriculados',
      'diretor-salas': 'Gestão de Salas de Aula',
      'diretor-turmas': 'Gestão de Turmas e Horários',
      'diretor-pautas': 'Mini-Pautas e Pauta Final',
      'diretor-aprovacoes': 'Aprovação de Inscrições da Escola',
      'diretor-perfil': 'Perfil do Director',
      estatisticas: 'Estatísticas da Turma',
      'minha-turma': 'Diário de Classe e Notas',
      'professor-turma': 'Diário de Classe e Notas',
      'professor-presenca': 'Chamada Diária de Alunos',
      'perfil-professor': 'Perfil do Docente',
      'aluno-perfil': 'Ficha Individual do Aluno',
      'declaracao-efectividade': 'Declaração de Efectividade Oficial',
      'ficha-avaliacao': 'Ficha de Avaliação de Desempenho Docente',
      efectividade: 'Declaração de Efectividade Oficial',
      sobre: 'Sobre a Plataforma Sigre',
      termos: 'Termos de Utilização',
      privacidade: 'Política de Privacidade',
      seguranca: 'Segurança e Proteção de Dados',
      cases: 'Casos de Sucesso',
      obrigado: 'Confirmação de Solicitação',
      'servicos-rapidos': 'Serviços Rápidos ao Cidadão (Sem Login)',
      'servicos-sem-login': 'Serviços Rápidos ao Cidadão (Sem Login)',
      'servicos-cidadao': 'Serviços Rápidos ao Cidadão (Sem Login)',
    };
    const pageTitle =
      currentPage === 'login'
        ? 'Iniciar Sessão'
        : currentPage === 'register'
        ? 'Criar Conta Institucional'
        : viewTitles[currentView] || 'Sistema Integrado de Gestão Escolar';
    document.title = `${pageTitle} | Sigre Angola`;

    const timer = setTimeout(() => {
      refreshScrollReveals();
    }, 60);
    return () => clearTimeout(timer);
  }, [currentPage, currentView]);

  // Prompt Mestre v4 Seção 18.4: Fecho previsível de modais informativos via tecla Escape
  useEffect(() => {
    const handleGlobalEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedCard) setSelectedCard(null);
        else if (selectedModule) setSelectedModule(null);
        else if (infoModalType) setInfoModalType(null);
        else if (settingsModalOpen) setSettingsModalOpen(false);
        else if (isDemoModalOpen) setIsDemoModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleGlobalEscape);
    return () => window.removeEventListener('keydown', handleGlobalEscape);
  }, [selectedCard, selectedModule, infoModalType, settingsModalOpen, isDemoModalOpen]);

  const unreadChatCount = useMemo(() => {
    return chatChannels.reduce((acc, c) => acc + (c.unreadCount || 0), 0);
  }, [chatChannels]);

  const handleSendMessage = (
    channelId: string,
    content: string,
    senderRole: ChatRole,
    senderName: string,
    schoolName?: string,
    attachment?: {
      name: string;
      size: string;
      type: 'image' | 'pdf' | 'document' | 'other';
      url: string;
    }
  ) => {
    const newMsg: ChatMessage = {
      id: `msg-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      channelId,
      senderId: currentUser?.id || `user-${senderName.toLowerCase().replace(/\s+/g, '-')}`,
      senderName,
      senderRole,
      schoolName,
      content,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      status: 'sent',
      attachmentName: attachment?.name,
      attachmentSize: attachment?.size,
      attachmentType: attachment?.type,
      attachmentUrl: attachment?.url,
    };

    setChatMessages((prev) => {
      if (prev.some((m) => m.id === newMsg.id)) return prev;
      return [...prev, newMsg];
    });
    realtimeChat.sendMessage(newMsg);

    setChatChannels((prev) =>
      prev.map((c) =>
        c.id === channelId
          ? {
              ...c,
              lastMessageSnippet: `${senderName.split(' ')[0]}: ${content || (attachment ? `[${attachment.name}]` : '')}`,
              lastMessageTime: 'Agora',
              unreadCount: 0,
            }
          : c
      )
    );
  };

  const [allSessions, setAllSessions] = useState<Record<string, SessionProfile>>(() => {
    try {
      const saved = localStorage.getItem('ucore_session_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          admin: {
            ...sessionsData.admin,
            ...parsed.admin,
            settings: { ...sessionsData.admin.settings, ...(parsed.admin?.settings || {}) },
          },
          diretor: {
            ...sessionsData.diretor,
            ...parsed.diretor,
            settings: { ...sessionsData.diretor.settings, ...(parsed.diretor?.settings || {}) },
          },
          professor: {
            ...sessionsData.professor,
            ...parsed.professor,
            settings: { ...sessionsData.professor.settings, ...(parsed.professor?.settings || {}) },
          },
        };
      }
    } catch {
      // fallback
    }
    return sessionsData;
  });

  const activeSession = useMemo(() => {
    const base = allSessions[activeRole] || allSessions.diretor;
    let computedBase = { ...base };

    // 1. Dynamic real data reflection for Admin session cards (100% consistent with AdminSchoolsPage, AdminTeachersPage, AdminStudentsPage & AdminStatisticsPage)
    if (activeRole === 'admin') {
      const totalSchoolsVal = unifiedDataset.schools.length;
      const totalTeachers = countRealActiveTeachers(unifiedDataset.teachers);
      const totalStudents = unifiedDataset.students.length;
      const turmasInfo = countRealActiveTurmas(
        unifiedDataset.teachers,
        unifiedDataset.students,
        { schools: unifiedDataset.schools }
      );
      const totalTurmas = turmasInfo.activeTurmasCount;
      const declaredTurmas = turmasInfo.declaredTurmasCount;
      const avgPerf = computeRealApprovalRate(unifiedDataset.students, unifiedDataset.schools);
      const schoolsWithPerf = unifiedDataset.schools.filter((s) => Number(s.performanceRate) > 0);
      const lowPerfCount = schoolsWithPerf.filter((s) => Number(s.performanceRate) < 70).length;
      const lowPerfPct =
        schoolsWithPerf.length > 0
          ? Math.round((lowPerfCount / schoolsWithPerf.length) * 100)
          : 0;

      computedBase = {
        ...base,
        cards: base.cards.map((c) => {
          if (c.id === 'admin-escolas' || (c.id.includes('escola') && !c.id.includes('desempenho'))) {
            return { ...c, value: String(totalSchoolsVal) };
          }
          if (c.id === 'admin-professores' || c.id.includes('professor')) {
            return { ...c, value: String(totalTeachers) };
          }
          if (c.id === 'admin-alunos' || c.id.includes('aluno')) {
            return { ...c, value: String(totalStudents) };
          }
          if (c.id === 'admin-turmas' || c.id.includes('turma')) {
            return {
              ...c,
              value: String(totalTurmas),
              subtitle:
                declaredTurmas > 0
                  ? `Activas com registo (Previstas SIGE: ${declaredTurmas})`
                  : 'Turmas activas registadas',
            };
          }
          if (c.id === 'admin-desempenho-escolas') {
            return { ...c, value: `${avgPerf}%` };
          }
          if (c.id === 'admin-menor-desempenho') {
            return { ...c, value: `${lowPerfPct}%` };
          }
          return c;
        }),
      };
    }

    // 2. Dynamic real data reflection for Director session cards (strictly scoped to the Director's school & 100% consistent with Director pages)
    if (activeRole === 'diretor') {
      const activeDirectorSchool = getActiveDirectorSchool(
        unifiedDataset.schools,
        currentUser?.schoolName,
        currentUser?.schoolId,
        currentUser?.role !== 'admin'
      );
      const schoolDataset = filterDatasetForSchoolDirector(
        unifiedDataset,
        activeDirectorSchool?.id || currentUser?.schoolId,
        activeDirectorSchool?.name || currentUser?.schoolName
      );
      const dirStudentsCount = schoolDataset.students.length;
      const dirTeachersCount = countRealActiveTeachers(schoolDataset.teachers);
      const dirTurmasInfo = countRealActiveTurmas(
        schoolDataset.teachers,
        schoolDataset.students,
        { schools: schoolDataset.schools, allKnownSchools: unifiedDataset.schools }
      );
      const dirTurmasCount = dirTurmasInfo.activeTurmasCount;
      const dirDeclaredTurmas = dirTurmasInfo.declaredTurmasCount;

      let dirSalasCount = schoolDataset.schools.reduce((acc, s) => acc + (Number(s.roomsCount) || 0), 0);
      if (dirSalasCount === 0) {
        const roomsSet = new Set<string>();
        schoolDataset.students.forEach((st) => {
          if (st.room) roomsSet.add(st.room.trim().toLowerCase());
        });
        schoolDataset.teachers.forEach((t) => {
          const roleProf = getSubdirectorRoleProfile(t);
          if (!roleProf.isNonTeaching && t.room) {
            roomsSet.add(t.room.trim().toLowerCase());
          }
        });
        dirSalasCount = roomsSet.size;
      }

      const dirPerf = computeRealApprovalRate(schoolDataset.students, schoolDataset.schools);

      computedBase = {
        ...base,
        unit: activeDirectorSchool?.name || currentUser?.schoolName || base.unit,
        cards: base.cards
          .map((c) => {
            if (c.id === 'diretor-alunos' || c.id.includes('aluno')) {
              return { ...c, value: String(dirStudentsCount) };
            }
            if (c.id === 'diretor-turmas' || c.id.includes('turma')) {
              return {
                ...c,
                value: String(dirTurmasCount),
                subtitle:
                  dirDeclaredTurmas > 0
                    ? `Activas (Previstas SIGE: ${dirDeclaredTurmas})`
                    : 'Turmas activas na unidade',
              };
            }
            if (c.id === 'diretor-salas' || c.id.includes('sala')) {
              return { ...c, value: String(dirSalasCount) };
            }
            if (c.id === 'diretor-professores' || c.id.includes('professor')) {
              return { ...c, value: String(dirTeachersCount) };
            }
            if (c.id === 'diretor-desempenho-escola' || c.id.includes('desempenho')) {
              return { ...c, value: `${dirPerf}%` };
            }
            return c;
          })
          .filter((c) => {
            if (!currentUser) return true;
            const titleLower = c.title.toLowerCase();
            if (c.id.includes('1') || titleLower.includes('salas')) {
              return canUserAccessView(currentUser, 'diretor-salas').allowed;
            }
            if (c.id.includes('2') || titleLower.includes('professores')) {
              return canUserAccessView(currentUser, 'diretor-professores').allowed;
            }
            if (c.id.includes('3') || titleLower.includes('alunos')) {
              return canUserAccessView(currentUser, 'diretor-alunos').allowed;
            }
            if (c.id.includes('4') || titleLower.includes('desempenho')) {
              return canUserAccessView(currentUser, 'diretor-estatisticas').allowed;
            }
            if (c.id.includes('turma')) {
              return canUserAccessView(currentUser, 'diretor-classes').allowed;
            }
            return true;
          }),
      };
    }

    // 3. Dynamic real data reflection for Teacher session cards (strictly using loggedInTeacherScope & scopedTeacherStudents)
    if (activeRole === 'professor') {
      const matchedTeacher = loggedInTeacherScope.record;
      const assignedTurmasList = loggedInTeacherScope.assignments;
      const primaryAsg = assignedTurmasList[0];
      const activeTurmaName = primaryAsg?.turma || '---';
      const activeClasseName = primaryAsg?.gradeClass || '';
      const activeTurmaCount = assignedTurmasList.length;

      const reinforcingCount = scopedTeacherStudents.filter((s) => {
        if (!s.grades || s.grades.length === 0) return false;
        const avg = s.grades.reduce((acc, g) => acc + g.media, 0) / s.grades.length;
        return avg < 10;
      }).length;

      const approvalPct =
        scopedTeacherStudents.length > 0
          ? Math.round(
              ((scopedTeacherStudents.length - reinforcingCount) / scopedTeacherStudents.length) * 100
            )
          : 0;

      computedBase = {
        ...base,
        unit: currentUser?.schoolName || matchedTeacher?.schoolName || matchedTeacher?.nomeEscola || base.unit,
        cards: base.cards.map((c) => {
          if (c.id === 'prof-alunos' || (c.id.includes('aluno') && !c.id.includes('desempenho'))) {
            return { ...c, value: String(scopedTeacherStudents.length) };
          }
          if (c.id === 'prof-turmas') {
            return { ...c, value: String(activeTurmaCount) };
          }
          if (c.id === 'prof-minha-turma') {
            const label =
              assignedTurmasList.length === 0
                ? 'Sem turma'
                : assignedTurmasList.length === 1
                  ? `${activeClasseName} • ${activeTurmaName}`
                  : `${activeClasseName} • ${activeTurmaName} (+${assignedTurmasList.length - 1})`;
            return {
              ...c,
              value: label,
            };
          }
          if (c.id === 'prof-desempenho-alunos') {
            return { ...c, value: `${approvalPct}%` };
          }
          if (c.id === 'prof-menor-desempenho') {
            return { ...c, value: String(reinforcingCount) };
          }
          return c;
        }),
      };
    }

    // Project active user's assigned cargo (title, greeting, unit, capabilities, cards, pages)
    if (currentUser && currentUser.role === activeRole) {
      return resolveEffectiveSessionConfig(computedBase, currentUser, activeRole);
    }
    return computedBase;
  }, [allSessions, activeRole, currentUser, unifiedDataset, scopedTeacherStudents, loggedInTeacherScope]);

  const toastTimerRef = useRef<any>(null);

  useEffect(() => {
    setActiveNotificationUserId(currentUser?.id || currentUser?.email || null);
  }, [currentUser?.id, currentUser?.email]);

  const showToast = (msg: string) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToastMessage(msg);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 4000);

    const normalized = msg.trim();
    const isRoutineNoise =
      !normalized ||
      normalized.includes('Interface e configurações carregadas') ||
      normalized.includes('Sessão encerrada');

    if (!isRoutineNoise) {
      const lower = normalized.toLowerCase();
      const isErr = lower.includes('erro') || lower.includes('falha') || lower.includes('não foi possível');
      const isRestricted = lower.includes('acesso restrito');
      const isHomolog = lower.includes('homolog') || lower.includes('ativada');
      const isSchool = lower.includes('escola');
      const isStudent = lower.includes('aluno') || lower.includes('matricul');
      const isTeacher = lower.includes('professor') || lower.includes('docente');

      let title = 'Atualização do sistema';
      let type: 'academic' | 'alert' | 'event' = 'event';
      let targetPage: string | undefined;
      let actionLabel: string | undefined;

      if (isErr || isRestricted) {
        title = isRestricted ? 'Acesso restrito' : 'Aviso do sistema';
        type = 'alert';
      } else if (isHomolog) {
        title = 'Homologação registada';
        type = 'academic';
        targetPage = currentUser?.role === 'admin' ? 'admin-aprovacoes' : currentUser?.role === 'diretor' ? 'diretor-aprovacoes' : undefined;
        actionLabel = targetPage ? 'Abrir homologações' : undefined;
      } else if (isStudent) {
        title = 'Registo de aluno';
        type = 'academic';
        targetPage = currentUser?.role === 'admin' ? 'admin-alunos' : currentUser?.role === 'diretor' ? 'diretor-alunos' : undefined;
        actionLabel = targetPage ? 'Ver alunos' : undefined;
      } else if (isTeacher) {
        title = 'Quadro docente';
        type = 'academic';
        targetPage = currentUser?.role === 'admin' ? 'admin-professores' : currentUser?.role === 'diretor' ? 'diretor-professores' : undefined;
        actionLabel = targetPage ? 'Ver docentes' : undefined;
      } else if (isSchool) {
        title = 'Unidade escolar';
        type = 'event';
        targetPage = currentUser?.role === 'admin' ? 'admin-escolas' : undefined;
        actionLabel = targetPage ? 'Ver escolas' : undefined;
      } else if (lower.includes('sincroniz')) {
        title = 'Sincronização concluída';
        type = 'event';
      }

      pushAppNotification({
        title,
        message: normalized,
        type,
        targetPage,
        actionLabel,
      });
    }
  };

  const handleForceCloudSync = async () => {
    if (isForceSyncing) return;
    setIsForceSyncing(true);
    setCloudWriteErrorBanner(null);
    try {
      const res = await forceCloudFullSync({
        role: currentUser?.role || activeRole,
        schoolId: currentUser?.schoolId,
        schoolName: currentUser?.schoolName,
      });
      if (!res.ok) {
        const errMsg = res.error || 'Não foi possível sincronizar dados frescos com o servidor na nuvem.';
        setCloudWriteErrorBanner(errMsg);
        showToast(errMsg);
        return;
      }
      if (res.counts) {
        setDashboardStats(res.counts);
      }
      if (Array.isArray(res.schools)) {
        setAdminSchools(res.schools);
      }
      if (Array.isArray(res.students)) {
        setAdminStudents(res.students);
      }
      if (Array.isArray(res.teachers)) {
        setAdminTeachers(res.teachers);
      }
      const efecTotal = res.counts?.totalEfectividade ?? res.efectividadeCount ?? 0;
      const stTotal = res.counts?.totalStudents ?? res.students?.length ?? 0;
      showToast(
        `Dados sincronizados com o Supabase! (${stTotal} alunos, ${efecTotal} declarações de efectividade).`
      );
    } catch (err) {
      console.error('[App] Falha ao forçar sincronização na nuvem:', err);
      setCloudWriteErrorBanner('Falha ao obter dados frescos do servidor na nuvem. Verifique a sua ligação.');
      showToast('Erro ao sincronizar com o servidor.');
    } finally {
      setIsForceSyncing(false);
    }
  };

  const handleOpenAuth = (mode: 'login' | 'register' = 'login') => {
    setInfoModalType(null);
    setSelectedModule(null);
    setSelectedCard(null);
    setSettingsModalOpen(false);
    setCurrentPage(mode);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLoginSuccess = (user: UserAccount) => {
    setIsAuthLoading(false);
    setAuthLoadingAction(null);
    const approvalCheck = checkUserApprovalStatus(user.id, user.email, user.biNumber);
    const wasPromotedOnLogin = user.status === 'pendente' && approvalCheck.status === 'ativo';
    const isLeadershipSchoolRole =
      user.schoolRole === 'subdiretor_administrativo' ||
      user.schoolRole === 'subdiretor_pedagogico' ||
      user.schoolRole === 'secretario_escolar' ||
      user.schoolRole === 'coordenador_pedagogico' ||
      user.schoolRole === 'diretor_geral';
    const enforcedRole: UserAccount['role'] =
      isLeadershipSchoolRole && user.role !== 'admin' ? 'diretor' : user.role;
    const normalizedUser: UserAccount = normalizeUserCargoFields(
      wasPromotedOnLogin
        ? {
            ...user,
            role: enforcedRole,
            status: 'ativo',
            approvedAt: approvalCheck.app?.approvedAt || user.approvedAt,
            approvedBy: approvalCheck.app?.approvedBy || user.approvedBy,
          }
        : {
            ...user,
            role: enforcedRole,
          }
    );
    try {
      sessionStorage.setItem('ucore_session_active', 'true');
      localStorage.setItem('ucore_active_user', JSON.stringify(normalizedUser));
      localStorage.setItem('ucore_active_role', normalizedUser.role);
    } catch {
      // ignore
    }
    setCurrentUser(normalizedUser);
    if (wasPromotedOnLogin) {
      saveUserToFirestore(normalizedUser).catch((err) =>
        console.warn('[App] Erro ao gravar utilizador homologado após login:', err)
      );
    }
    if (normalizedUser.role === 'admin' || normalizedUser.role === 'diretor' || normalizedUser.role === 'professor') {
      setActiveRole(normalizedUser.role);
    }
    // Immediately synchronize all network collections upon login so any device sees the latest shared data
    syncApplicationsFromServer(true).catch((err) =>
      console.error('[App] Erro ao sincronizar candidaturas após login:', err)
    );
    syncSchoolsFromServer()
      .then((syncedSchools) => {
        if (Array.isArray(syncedSchools) && syncedSchools.length > 0) {
          setAdminSchools(syncedSchools);
        }
        try {
          const tRaw = localStorage.getItem('ucore_admin_teachers');
          if (tRaw) {
            const tParsed = JSON.parse(tRaw);
            if (Array.isArray(tParsed) && tParsed.length > 0) setAdminTeachers(tParsed);
          }
          const dRaw = localStorage.getItem('ucore_admin_directors');
          if (dRaw) {
            const dParsed = JSON.parse(dRaw);
            if (Array.isArray(dParsed) && dParsed.length > 0) setAdminDirectors(dParsed);
          }
          const sRaw = localStorage.getItem('ucore_admin_students');
          if (sRaw) {
            const sParsed = JSON.parse(sRaw);
            if (Array.isArray(sParsed)) {
              lastRawSyncRef.current.students = sRaw;
              setAdminStudents(sParsed);
            }
          }
        } catch {}
        window.dispatchEvent(new CustomEvent('sigre-data-synced'));
        window.dispatchEvent(new CustomEvent('ucore-teachers-updated'));
        window.dispatchEvent(new CustomEvent('ucore-students-updated'));
      })
      .catch((err) =>
        console.error('[App] Erro ao sincronizar escolas após login:', err)
      );
    setCurrentPage('home');
    setCurrentView('home');
    showToast(`${user.greeting || 'Olá ' + user.firstName}! Interface e configurações carregadas.`);
  };

  const handleLogout = () => {
    setCurrentUser(null);
    setCurrentPage('home');
    setCurrentView('home');
    try {
      sessionStorage.removeItem('ucore_session_active');
      sessionStorage.removeItem('ucore_session_view');
      sessionStorage.removeItem('sigre_supabase_oauth_pending');
      localStorage.removeItem('ucore_active_user');
      localStorage.removeItem('ucore_active_director_school_id');
    } catch {
      // ignore
    }
    logoutGoogle().catch(() => {});
    showToast('Sessão encerrada com sucesso.');
  };

  const handleDirectDemoLogin = (role: 'admin' | 'diretor' | 'professor' = 'diretor') => {
    let demoUser: UserAccount;
    if (role === 'admin') {
      demoUser = {
        id: 'usr-dir-municipal-quessua',
        firstName: 'Director Municipal',
        lastName: 'da Educação',
        email: 'dmedoquessua@gmail.com',
        role: 'admin',
        scope: 'administracao',
        adminRole: 'diretor_municipal',
        cargoTitle: 'Director Municipal da Educação de Quessua',
        schoolName: 'Direcção Municipal da Educação de Quessua',
        municipalityOrDepartment: 'Quessua',
        titlePrefix: 'Dr.',
        greeting: 'Olá Dr. Director Municipal',
        rememberMe: true,
      };
    } else if (role === 'professor') {
      demoUser = {
        id: 'user-docente',
        firstName: 'Professor(a)',
        lastName: 'Docente',
        email: 'professor@sigre.edu.ao',
        role: 'professor',
        scope: 'escola',
        cargoTitle: 'Professor(a) Titular',
        greeting: 'Olá Professor(a)',
        rememberMe: true,
      };
    } else {
      demoUser = {
        id: 'user-diretor-escola',
        firstName: 'Diretor(a)',
        lastName: 'Geral',
        email: 'diretor@sigre.edu.ao',
        role: 'diretor',
        scope: 'escola',
        cargoTitle: 'Diretor(a) Geral da Escola',
        greeting: 'Olá Diretor(a)',
        rememberMe: true,
      };
    }
    handleLoginSuccess(demoUser);
  };

  const handleSaveSettings = (updated: SessionSettings) => {
    setAllSessions((prev) => {
      const updatedSessions = {
        ...prev,
        [activeRole]: {
          ...prev[activeRole],
          settings: updated,
        },
      };
      try {
        localStorage.setItem('ucore_session_settings', JSON.stringify(updatedSessions));
      } catch {
        // ignore
      }
      return updatedSessions;
    });
    showToast(`Configurações de ${activeSession.title} salvas com sucesso!`);
  };

  const handleUpdateCurrentUser = (updated: Partial<UserAccount>) => {
    const nowTs = Date.now();
    const nowIso = new Date(nowTs).toISOString();
    setCurrentUser((prev) => {
      if (!prev) return prev;
      const nextUser: UserAccount = {
        ...prev,
        ...updated,
        greeting: updated.firstName
          ? `Olá ${prev.titlePrefix ? prev.titlePrefix + ' ' : ''}${updated.firstName}`
          : prev.greeting,
        updatedAt: nowIso,
      };
      const stampedUser = { ...nextUser, _updatedAt: nowTs, updatedAt: nowIso };
      try {
        localStorage.setItem('ucore_active_user', JSON.stringify(stampedUser));
        // Mirror edit into ucore_registered_users so refresh/hydration never reverts it
        const rawUsers = localStorage.getItem('ucore_registered_users');
        const usersList = rawUsers ? JSON.parse(rawUsers) : [];
        const safeUsers = Array.isArray(usersList) ? [...usersList] : [];
        const prevEmail = String(prev.email || '').trim().toLowerCase();
        const prevId = String(prev.id || '').trim().toLowerCase();
        const idx = safeUsers.findIndex(
          (u: any) =>
            (prevId && String(u?.id || '').trim().toLowerCase() === prevId) ||
            (prevEmail && String(u?.email || '').trim().toLowerCase() === prevEmail)
        );
        if (idx >= 0) {
          safeUsers[idx] = { ...safeUsers[idx], ...stampedUser };
        } else {
          safeUsers.unshift(stampedUser);
        }
        localStorage.setItem('ucore_registered_users', JSON.stringify(safeUsers));
        window.dispatchEvent(new CustomEvent('sigre-users-updated'));
      } catch {
        // ignore
      }
      saveUserToFirestore(stampedUser).catch((err) =>
        console.warn('[App] Erro ao sincronizar perfil do utilizador no Firestore:', err)
      );
      if (isExpressApiAvailable()) {
        fetch('/api/network/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ users: [stampedUser] }),
          keepalive: true,
        }).catch(() => {});
      }
      return nextUser;
    });

    // Also refresh local state rosters if they were updated in localStorage
    try {
      const rawDirs = localStorage.getItem('sigre_admin_directors') || localStorage.getItem('ucore_admin_directors');
      if (rawDirs) {
        const parsedDirs = JSON.parse(rawDirs);
        if (Array.isArray(parsedDirs) && parsedDirs.length > 0) {
          setAdminDirectors(parsedDirs);
        }
      }
      const rawTeachers = localStorage.getItem('ucore_admin_teachers');
      if (rawTeachers) {
        const parsedTeachers = JSON.parse(rawTeachers);
        if (Array.isArray(parsedTeachers) && parsedTeachers.length > 0) {
          setAdminTeachers(parsedTeachers);
        }
      }
      const rawSchools = localStorage.getItem('ucore_admin_schools');
      if (rawSchools) {
        const parsedSchools = JSON.parse(rawSchools);
        if (Array.isArray(parsedSchools) && parsedSchools.length > 0) {
          setAdminSchools(parsedSchools);
        }
      }
    } catch {
      // ignore
    }
  };

  const handleSelectPage = (pageId: string) => {
    setCurrentPage('home');
    if (pageId === 'home' || pageId === 'diretor-dashboard' || pageId === 'admin-dashboard') {
      setCurrentView('home');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    // Public Legal & Institutional Pages
    if (
      pageId === 'reunioes' ||
      pageId === 'reunioes-salas' ||
      pageId === 'zoom' ||
      pageId === 'meet'
    ) {
      setCurrentView('reunioes');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (
      pageId === 'sobre' ||
      pageId === 'about' ||
      pageId === 'termos' ||
      pageId === 'terms' ||
      pageId === 'privacidade' ||
      pageId === 'privacy' ||
      pageId === 'seguranca' ||
      pageId === 'security'
    ) {
      const normalizedView =
        pageId === 'about'
          ? 'sobre'
          : pageId === 'terms'
          ? 'termos'
          : pageId === 'privacy'
          ? 'privacidade'
          : pageId === 'security'
          ? 'seguranca'
          : pageId;
      setCurrentView(normalizedView);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    // Success Cases, Thank You & 404 Pages
    if (
      pageId === 'cases' ||
      pageId === 'casos' ||
      pageId === 'casos-de-sucesso' ||
      pageId === 'sucesso'
    ) {
      setCurrentView('cases');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (
      pageId === 'obrigado' ||
      pageId === 'thank-you' ||
      pageId === 'agradecimento' ||
      pageId === 'confirmacao'
    ) {
      setCurrentView('obrigado');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (pageId === '404' || pageId === 'not-found' || pageId === 'erro-404') {
      setCurrentView('404');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (pageId === 'rag' || pageId === 'rag-inteligente' || pageId === 'pareceres') {
      setRagInitialQuery('');
      setIsRagModalOpen(true);
      return;
    }

    // 1. Strict Authorization Guard: A user can never and must never enter or tamper with someone else's profile
    if (currentUser) {
      let targetView = pageId;
      if (pageId === 'perfil-professor') targetView = 'professor-perfil';
      if (pageId === 'perfil') targetView = getOwnProfileViewForUser(currentUser);
      if (pageId === 'perfil-aluno') targetView = 'aluno-perfil';
      if (pageId === 'minha-turma' || pageId === 'turma' || pageId === 'turmas' || (activeRole === 'professor' && pageId === 'alunos')) {
        targetView = 'professor-turma';
      }
      if (activeRole === 'professor' && (pageId === 'chamada' || pageId === 'presenca' || pageId === 'presenca-alunos')) {
        targetView = 'professor-presenca';
      }
      if (activeRole === 'professor' && pageId === 'estatisticas') {
        targetView = 'professor-estatisticas';
      }
      if (
        pageId === 'cadastro-docente' ||
        pageId === 'pedido-vaga' ||
        pageId === 'pedidos-vaga'
      ) {
        targetView = 'cadastro-docente';
      }

      const accessCheck = canUserAccessView(currentUser, targetView);
      if (!accessCheck.allowed) {
        showToast(
          accessCheck.reason ||
            'Acesso negado: Política de segurança Sigre proíbe entrar ou alterar o perfil de outros utilizadores.'
        );
        return;
      }
    }

    if (
      pageId === 'cadastro-docente' ||
      pageId === 'pedido-vaga' ||
      pageId === 'pedidos-vaga'
    ) {
      setCurrentView('cadastro-docente');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    // Quick Services & User Requests Routing (Serviços Rápidos & Efectividade)
    if (
      pageId === 'admin-servicos-rapidos' ||
      pageId === 'diretor-servicos-rapidos' ||
      pageId === 'servicos-rapidos' ||
      pageId === 'pedidos-rapidos' ||
      pageId === 'pedidos' ||
      pageId === 'servicos-rapidos-efectividade' ||
      pageId === 'pedidos-usuarios'
    ) {
      if (activeRole === 'admin') {
        setCurrentView('admin-servicos-rapidos');
      } else if (activeRole === 'diretor') {
        setCurrentView('diretor-servicos-rapidos');
      } else {
        setCurrentView('servicos-rapidos');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    // Admin Views Routing
    if (
      pageId === 'admin-estatisticas' ||
      pageId === 'admin-escolas' ||
      pageId === 'admin-directores' ||
      pageId === 'admin-professores' ||
      pageId === 'admin-alunos' ||
      pageId === 'admin-anuncios' ||
      pageId === 'admin-aprovacoes' ||
      pageId === 'admin-inscricoes' ||
      pageId === 'admin-perfil' ||
      pageId === 'admin-supabase' ||
      pageId === 'supabase'
    ) {
      setCurrentView(pageId === 'supabase' ? 'admin-supabase' : pageId);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (activeRole === 'admin') {
      if (pageId === 'supabase') {
        setCurrentView('admin-supabase');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (pageId === 'perfil') {
        setCurrentView('admin-perfil');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (pageId === 'aprovacoes' || pageId === 'inscricoes' || pageId === 'homologacao' || pageId === 'homologacoes') {
        setCurrentView('admin-aprovacoes');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (pageId === 'anuncios' || pageId === 'editais' || pageId === 'demandas') {
        setCurrentView('admin-anuncios');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (pageId === 'escolas') {
        setCurrentView('admin-escolas');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (pageId === 'directores' || pageId === 'diretores') {
        setCurrentView('admin-directores');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (pageId === 'professores') {
        setCurrentView('admin-professores');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (pageId === 'alunos') {
        setCurrentView('admin-alunos');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (pageId === 'estatisticas') {
        setCurrentView('admin-estatisticas');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    }

    if (activeRole === 'professor') {
      if (pageId === 'minha-turma' || pageId === 'turma' || pageId === 'turmas' || pageId === 'alunos') {
        setCurrentView('professor-turma');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (pageId === 'professor-presenca' || pageId === 'chamada' || pageId === 'presenca-alunos' || pageId === 'presenca') {
        setCurrentView('professor-presenca');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (pageId === 'estatisticas' || pageId === 'professor-estatisticas') {
        setCurrentView('professor-estatisticas');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (pageId === 'perfil-professor' || pageId === 'perfil' || pageId === 'professor-perfil') {
        setCurrentView('professor-perfil');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (pageId === 'perfil-aluno' || pageId === 'aluno-perfil') {
        setCurrentView('aluno-perfil');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    }

    // Director Views Routing
    if (
      pageId === 'diretor-estatisticas' ||
      pageId === 'diretor-professores' ||
      pageId === 'diretor-alunos' ||
      pageId === 'diretor-salas' ||
      pageId === 'diretor-classes' ||
      pageId === 'diretor-pautas' ||
      pageId === 'diretor-aprovacoes' ||
      pageId === 'diretor-inscricoes' ||
      pageId === 'diretor-perfil' ||
      pageId === 'diretor-presenca'
    ) {
      setCurrentView(pageId);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (
      activeRole === 'diretor' &&
      (pageId === 'pautas' || pageId === 'mini-pautas' || pageId === 'pauta-final')
    ) {
      setCurrentView('diretor-pautas');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (activeRole === 'diretor' && (pageId === 'aprovacoes' || pageId === 'inscricoes' || pageId === 'homologacao' || pageId === 'homologacoes')) {
      setCurrentView('diretor-aprovacoes');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (pageId === 'ponto-professores' || pageId === 'presenca-professores' || (pageId === 'presenca' && activeRole === 'diretor')) {
      setCurrentView('diretor-presenca');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (pageId === 'estatisticas') {
      if (activeRole === 'diretor') {
        setCurrentView('diretor-estatisticas');
      } else {
        setCurrentView('professor-estatisticas');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (pageId === 'professores' && activeRole === 'diretor') {
      setCurrentView('diretor-professores');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (pageId === 'alunos' && activeRole === 'diretor') {
      setCurrentView('diretor-alunos');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (pageId === 'minha-turma' || pageId === 'turma' || pageId === 'turmas' || pageId === 'professor-turma') {
      setCurrentView('professor-turma');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (pageId === 'perfil-professor') {
      setCurrentView('professor-perfil');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (pageId === 'perfil-aluno') {
      setCurrentView('aluno-perfil');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (pageId === 'ficha-avaliacao') {
      if (canUserAccessView(currentUser ?? null, 'ficha-avaliacao').allowed) {
        setCurrentView('ficha-avaliacao');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }
    if (
      pageId === 'declaracao-efectividade' ||
      pageId === 'servicos-sigre' ||
      pageId === 'sigre-servicos' ||
      pageId === 'efectividade' ||
      pageId === 'mapa-efectividade' ||
      pageId === 'efectividade-branco' ||
      pageId === 'declaracao-servico' ||
      pageId === 'declaracao-de-servico' ||
      pageId === 'servico' ||
      pageId === 'guia-ferias' ||
      pageId === 'guia-de-ferias' ||
      pageId === 'guia-colocacao'
    ) {
      if (canUserAccessView(currentUser ?? null, pageId).allowed) {
        setCurrentView(pageId);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        showToast('Acesso restrito: O seu cargo não inclui competência de Recursos Humanos / Efectividade.');
      }
      return;
    }

    // fallback
    const card = activeSession.cards.find((c) => c.id.includes(pageId) || pageId.includes(c.icon));
    if (card) {
      setSelectedCard(card);
    } else {
      const el = document.getElementById('stats-section');
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const isSessionStarted = Boolean(currentUser);

  // Render view router based on currentView and currentPage
  const renderCurrentView = () => {
    // 0. Dedicated Login and Registration Pages (shares the global Navbar)
    if (currentPage === 'login' || currentPage === 'register') {
      return (
        <AuthPage
          initialMode={currentPage}
          onModeChange={(newMode) => setCurrentPage(newMode)}
          schools={adminSchools}
          onLoginSuccess={handleLoginSuccess}
          onBackToHome={() => {
            setCurrentPage('home');
            setCurrentView('home');
          }}
          hideHeader={true}
          onAuthLoadingChange={(loading, action) => {
            setIsAuthLoading(loading);
            setAuthLoadingAction(loading ? (action || null) : null);
          }}
        />
      );
    }

    // 0.1 Public Pre-contact / Pre-session Landing Page
    // "antes do usario entrar contacto com o nosso sistema devemos exibir uma pagina, assim que ele iniciar a sessão poderá ver"
    if (!currentUser) {
      const isPublicView =
        currentView === 'sobre' ||
        currentView === 'termos' ||
        currentView === 'privacidade' ||
        currentView === 'seguranca' ||
        currentView === 'faq' ||
        currentView === 'perguntas' ||
        currentView === 'mapas' ||
        currentView === 'rotas' ||
        currentView === 'mapa' ||
        currentView === 'reunioes' ||
        currentView === 'reunioes-salas' ||
        currentView === 'cases' ||
        currentView === 'casos' ||
        currentView === 'casos-de-sucesso' ||
        currentView === 'sucesso' ||
        currentView === 'obrigado' ||
        currentView === 'thank-you' ||
        currentView === 'agradecimento' ||
        currentView === 'confirmacao' ||
        currentView === '404' ||
        currentView === 'not-found' ||
        currentView === 'erro-404' ||
        currentView === 'servicos-rapidos' ||
        currentView === 'servicos-sem-login' ||
        currentView === 'servicos-cidadao' ||
        currentView === 'balcao-rapido' ||
        currentView === 'pedidos-rapidos';

      if (!isPublicView) {
        return (
          <PublicLandingPage
            onAcessarPlataforma={() => handleOpenAuth('login')}
            onOpenDemoModal={() => setIsDemoModalOpen(true)}
            onDirectLogin={() => handleOpenAuth('login')}
            onOpenAbout={() => setInfoModalType('about')}
            onOpenSupport={() => setInfoModalType('support')}
            onOpenQuickServices={() => {
              setCurrentView('servicos-rapidos');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        );
      }
    }

    const normalizedUserStatus = String(currentUser?.status || '').toLowerCase();
    const isSuperAdminAccount =
      currentUser?.email?.toLowerCase() === 'dmedoquessua@gmail.com' ||
      currentUser?.role === 'superadmin';
    if (
      currentUser &&
      !isSuperAdminAccount &&
      normalizedUserStatus !== 'ativo' &&
      normalizedUserStatus !== 'aprovado' &&
      normalizedUserStatus !== 'homologado'
    ) {
      return (
        <PendingApprovalPage
          currentUser={currentUser}
          onLogout={handleLogout}
          onApprovalConfirmed={(updatedUser) => {
            const activated: UserAccount = { ...updatedUser, status: 'ativo' };
            setCurrentUser(activated);
            try {
              localStorage.setItem('ucore_active_user', JSON.stringify(activated));
              const rawUsers = localStorage.getItem('ucore_registered_users');
              const parsed = rawUsers ? JSON.parse(rawUsers) : [];
              if (Array.isArray(parsed)) {
                const emailLow = (activated.email || '').trim().toLowerCase();
                let updatedExisting = false;
                const next = parsed.map((u: any) => {
                  if (u && (u.id === activated.id || (emailLow && String(u.email || '').trim().toLowerCase() === emailLow))) {
                    updatedExisting = true;
                    return { ...u, ...activated, status: 'ativo' };
                  }
                  return u;
                });
                if (!updatedExisting && emailLow) next.push(activated);
                localStorage.setItem('ucore_registered_users', JSON.stringify(next));
              }
            } catch {}
            saveUserToFirestore(activated).catch((err) =>
              console.warn('[App] Erro ao gravar ativação de conta no Firestore:', err)
            );
            showToast(`Conta ativada com sucesso! Bem-vindo(a) à plataforma Sigre, ${activated.firstName}.`);
          }}
          showToast={showToast}
          onOpenSupport={() => setInfoModalType('support')}
        />
      );
    }

    // 0.3 Strict Privacy & Identity Protection Guard:
    // "um usuario nunca pode e nem deve mexer e nem entrar no perfil dos outros"
    const accessCheck = canUserAccessView(currentUser, currentView);
    if (!accessCheck.allowed) {
      return (
        <AccessDeniedGuard
          currentUser={currentUser}
          attemptedView={currentView}
          reason={accessCheck.reason}
          onNavigateToOwnProfile={() => {
            const ownProfile = getOwnProfileViewForUser(currentUser);
            setCurrentView(ownProfile);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onBackToHome={() => {
            setCurrentView('home');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onLogout={handleLogout}
          onNavigateToLogin={() => handleOpenAuth('login')}
        />
      );
    }

    // 1. Admin Pages
    if (currentView === 'admin-estatisticas') {
      return (
        <AdminStatisticsPage
          onOpenGetStarted={() => handleOpenAuth('login')}
          schools={unifiedDataset.schools}
          teachers={unifiedDataset.teachers}
          students={unifiedDataset.students}
          directors={unifiedDataset.directors}
          dashboardStats={dashboardStats}
          onOpenExcelExport={() => setIsExcelExportModalOpen(true)}
          onOpenGoogleSheets={() => setIsGoogleSheetsModalOpen(true)}
          onOpenAuditLogs={() => setIsAuditLogsModalOpen(true)}
          onOpenRegisterModal={() => setAdminModalType('school')}
          onNavigateToSchools={() => {
            setCurrentView('admin-escolas');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onNavigateToTeachers={() => {
            setCurrentView('admin-professores');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onNavigateToStudents={() => {
            setCurrentView('admin-alunos');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          isLoggedIn={isSessionStarted}
        />
      );
    }
    if (currentView === 'admin-escolas') {
      return (
        <AdminSchoolsPage
          onOpenGetStarted={() => handleOpenAuth('login')}
          schools={adminSchools}
          teachers={unifiedDataset.teachers}
          students={unifiedDataset.students}
          onOpenRegisterModal={() => setAdminModalType('school')}
          onUpdateSchool={(updated) => {
            const nextSchools = saveRegisteredSchool(updated);
            setAdminSchools(nextSchools.length > 0 ? nextSchools : (prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
            showToast(`Dados da escola "${updated.name}" atualizados com sucesso!`);
          }}
          onDeleteSchool={(schoolId, schoolName) => {
            const nextSchools = deleteSchoolAndRelatedData(schoolId, schoolName);
            setAdminSchools(nextSchools);
            showToast(`Escola "${schoolName}" e todos os dados relacionados foram apagados com sucesso!`);
          }}
          isLoggedIn={isSessionStarted}
        />
      );
    }
    if (currentView === 'admin-directores') {
      return (
        <AdminDirectorsPage
          onOpenGetStarted={() => handleOpenAuth('login')}
          directors={adminDirectors}
          schools={adminSchools}
          onOpenRegisterModal={() => setAdminModalType('director')}
          onUpdateDirector={(updatedDir) => {
            const nowTs = Date.now();
            const nowIso = new Date(nowTs).toISOString();
            const stampedDir = { ...updatedDir, updatedAt: nowIso, _updatedAt: nowTs };
            setAdminDirectors((prev) => {
              const exists = prev.some((d) => d.id === stampedDir.id);
              const next = exists
                ? prev.map((d) => (d.id === stampedDir.id ? stampedDir : d))
                : [stampedDir, ...prev];
              try {
                const nextJson = JSON.stringify(next);
                lastRawSyncRef.current.directors = nextJson;
                localStorage.setItem('ucore_admin_directors', nextJson);
              } catch {}
              return next;
            });
            saveDirectorToFirestore(stampedDir).catch(() => {});
            if (isExpressApiAvailable()) {
              fetch('/api/network/sync', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ directors: [stampedDir] }),
                keepalive: true,
              }).catch(() => {});
            }
            window.dispatchEvent(new CustomEvent('sigre-data-synced'));
            showToast(`Ficha do Director(a) "${updatedDir.name}" atualizada com sucesso!`);
          }}
          onAddDirector={async (newDir) => {
            const res = await saveDirectorToFirestore(newDir);
            if (!res.ok) {
              const msg = res.error || `Erro ao gravar director(a) "${newDir.name}" na nuvem.`;
              setCloudWriteErrorBanner(msg);
              showToast(msg);
              return;
            }
            setAdminDirectors((prev) => [newDir, ...prev.filter((d) => d.id !== newDir.id)]);
            showToast(`Diretor(a) "${newDir.name}" homologado(a) e confirmado(a) na nuvem!`);
          }}
          onNavigateToApprovals={() => {
            setCurrentView('admin-aprovacoes');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          isLoggedIn={isSessionStarted}
        />
      );
    }
    if (currentView === 'admin-professores') {
      return (
        <AdminTeachersPage
          onOpenGetStarted={() => handleOpenAuth('login')}
          teachers={adminTeachers}
          schools={adminSchools}
          onAddTeacherGlobal={(newTeacher) => {
            setAdminTeachers((prev) => {
              const existing = prev.find((t) => isSameCanonicalTeacher(t, newTeacher));
              const merged = {
                ...(existing || {}),
                ...newTeacher,
                id: existing?.id || newTeacher.id,
                schoolId: newTeacher.schoolId || existing?.schoolId,
                schoolName: newTeacher.schoolName || existing?.schoolName,
              };
              return [merged, ...prev.filter((t) => !isSameCanonicalTeacher(t, merged))];
            });
            showToast(
              `Professor(a) "${newTeacher.name}" cadastrado(a) na escola "${newTeacher.schoolName}" com sucesso!`
            );
          }}
          onOpenRegisterModal={() => setAdminModalType('teacher')}
          isLoggedIn={isSessionStarted}
        />
      );
    }
    if (currentView === 'admin-alunos') {
      return (
        <AdminStudentsPage
          onOpenGetStarted={() => handleOpenAuth('login')}
          students={adminStudents}
          schools={adminSchools}
          onAddStudentGlobal={async (student) => {
            const res = await saveStudentToFirestore(student);
            if (!res.ok) {
              const msg = res.error || `Erro ao confirmar matrícula de "${student.name}" na nuvem.`;
              setCloudWriteErrorBanner(msg);
              showToast(msg);
              return;
            }
            setAdminStudents((prev) => {
              const next = [student, ...prev.filter((s) => s.id !== student.id)];
              try {
                const nextJson = JSON.stringify(next);
                lastRawSyncRef.current.students = nextJson;
                localStorage.setItem('ucore_admin_students', nextJson);
              } catch {}
              return next;
            });
            showToast(
              `Aluno(a) "${student.name}" matriculado(a) na escola "${student.schoolName}" e confirmado(a) na nuvem!`
            );
          }}
          onSwitchToDirectorStudents={(schoolId, schoolName) => {
            if (schoolId) {
              setActiveDirectorSchoolId(schoolId);
            }
            setActiveRole('diretor');
            setCurrentView('diretor-alunos');
            if (schoolName) {
              showToast(`Alternado para a Direção da escola "${schoolName}" para cadastro de alunos.`);
            } else {
              showToast('Alternado para o Painel do Director de Escola (Cadastro de Alunos).');
            }
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          isLoggedIn={isSessionStarted}
        />
      );
    }
    if (currentView === 'admin-perfil') {
      return (
        <AdminProfilePage
          onOpenGetStarted={() => handleOpenAuth('login')}
          schools={adminSchools}
          directors={adminDirectors}
          teachers={adminTeachers}
          students={adminStudents}
          onNavigateToStatistics={() => {
            setCurrentView('admin-estatisticas');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onSelectPage={handleSelectPage}
          isLoggedIn={isSessionStarted}
          currentUser={currentUser}
          onNavigateToOwnProfile={() => {
            const own = getOwnProfileViewForUser(currentUser);
            setCurrentView(own);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onBackToHome={() => {
            setCurrentView('home');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onLogout={handleLogout}
          onOpenSettings={() => {
            setSettingsModalOpen(true);
          }}
          onOpenExcelExport={() => setIsExcelExportModalOpen(true)}
          onOpenGoogleSheets={() => setIsGoogleSheetsModalOpen(true)}
          onOpenBackupManager={() => setIsGlobalBackupModalOpen(true)}
          onOpenAuditLogs={() => setIsAuditLogsModalOpen(true)}
          onOpenRag={() => {
            setRagInitialQuery('');
            setIsRagModalOpen(true);
          }}
          onOpenRegisterModal={(type) => setAdminModalType(type)}
          sessionSettings={activeSession.settings}
          onSaveSessionSettings={handleSaveSettings}
          onUpdateCurrentUser={handleUpdateCurrentUser}
          initialTab={profileInitialTab}
          focusZone={profileFocusZone}
          settingsTrigger={settingsTriggerCount}
        />
      );
    }
    if (currentView === 'admin-supabase' || currentView === 'supabase') {
      return (
        <AdminSupabasePage
          currentUser={currentUser}
          onBackToHome={() => {
            setCurrentView('home');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onOpenBackupManager={() => setIsGlobalBackupModalOpen(true)}
        />
      );
    }
    if (currentView === 'admin-anuncios') {
      return (
        <AdminAnnouncementsPage
          onOpenGetStarted={() => handleOpenAuth('login')}
          isLoggedIn={isSessionStarted}
          onNavigateToGrades={() => {
            setActiveRole('professor');
            setCurrentView('aluno-perfil');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onNavigateToMatriculas={() => {
            setActiveRole('diretor');
            setCurrentView('diretor-alunos');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      );
    }
    if (currentView === 'admin-aprovacoes' || currentView === 'admin-inscricoes') {
      return (
        <AdminApprovalsPage
          onOpenGetStarted={() => handleOpenAuth('login')}
          isLoggedIn={isSessionStarted}
          adminName={currentUser?.firstName ? `${currentUser.firstName} ${currentUser.lastName || ''}` : 'Administrador Municipal Sigre'}
          directors={adminDirectors}
          schools={adminSchools}
          onAddDirectorGlobal={(director) => {
            setAdminDirectors((prev) => {
              const dirEmail = (director.email || '').trim().toLowerCase();
              const filtered = prev.filter(
                (d) =>
                  d.id !== director.id &&
                  (!dirEmail || (d.email || '').trim().toLowerCase() !== dirEmail)
              );
              return [director, ...filtered];
            });
            if (director.schoolName) {
              setAdminSchools((prev) =>
                prev.map((sc) => {
                  if (schoolsMatch(sc.name, director.schoolName, sc.id)) {
                    return { ...sc, directorName: director.name };
                  }
                  return sc;
                })
              );
            }
            showToast(`Diretor(a) "${director.name}" homologado(a) no Sigre!`);
          }}
          onAddTeacherGlobal={(teacher) => {
            setAdminTeachers((prev) => {
              const existing = prev.find((t) => isSameCanonicalTeacher(t, teacher));
              const merged = {
                ...(existing || {}),
                ...teacher,
                id: existing?.id || teacher.id,
                status: teacher.status || 'Ativo',
                assignedTurmas: Array.isArray(teacher.assignedTurmas)
                  ? teacher.assignedTurmas
                  : teacher._clearAssignments
                    ? []
                    : existing?.assignedTurmas ?? [],
                _clearAssignments:
                  Array.isArray(teacher.assignedTurmas)
                    ? teacher.assignedTurmas.length === 0
                    : teacher._clearAssignments ?? existing?._clearAssignments,
                _assignmentsUpdatedAt:
                  teacher._assignmentsUpdatedAt || existing?._assignmentsUpdatedAt || Date.now(),
                _updatedAt: teacher._updatedAt || Date.now(),
                registrationData: teacher.registrationData || existing?.registrationData,
              };
              return [merged, ...prev.filter((t) => !isSameCanonicalTeacher(t, merged))];
            });
            showToast(`Professor(a) "${teacher.name}" homologado(a) no Sigre!`);
          }}
          showToast={showToast}
        />
      );
    }

    // Quick Requests Internal Management Views for Admin and Director (Inside Serviços SIGRE tab)
    if (
      currentView === 'admin-servicos-rapidos' ||
      currentView === 'diretor-servicos-rapidos' ||
      (currentView === 'pedidos-rapidos' && Boolean(currentUser && (currentUser.role === 'admin' || currentUser.role === 'diretor')))
    ) {
      return (
        <DeclaracaoEfectividadePage
          onOpenGetStarted={() => handleOpenAuth('login')}
          isLoggedIn={isSessionStarted}
          currentUser={currentUser}
          initialTab="pedidos"
          onNavigateHome={() => {
            setCurrentView('home');
            setCurrentPage('home');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      );
    }

    // 1. Director Pages
    if (currentView === 'diretor-aprovacoes' || currentView === 'diretor-inscricoes') {
      const activeDirectorSchool = getActiveDirectorSchool(
        adminSchools,
        currentUser?.schoolName,
        currentUser?.schoolId,
        currentUser?.role !== 'admin'
      );
      const resolvedApprovalsSchoolName =
        activeDirectorSchool?.name ||
        currentUser?.schoolName ||
        (currentUser?.role === 'admin' ? adminSchools[0]?.name : '') ||
        '';
      return (
        <DirectorApprovalsPage
          onOpenGetStarted={() => handleOpenAuth('login')}
          isLoggedIn={isSessionStarted}
          directorName={resolveSchoolDirectorName(activeDirectorSchool, resolvedApprovalsSchoolName)}
          schoolName={resolvedApprovalsSchoolName}
          schoolId={
            activeDirectorSchool?.id ||
            currentUser?.schoolId ||
            (currentUser?.role === 'admin' ? adminSchools[0]?.id : undefined)
          }
          onAddTeacherGlobal={(teacher) => {
            const targetSchoolId =
              teacher.schoolId ||
              activeDirectorSchool?.id ||
              currentUser?.schoolId ||
              (currentUser?.role === 'admin' ? adminSchools[0]?.id : undefined);
            const targetSchoolName = teacher.schoolName || resolvedApprovalsSchoolName;
            setAdminTeachers((prev) => {
              const existing = prev.find((t) => isSameCanonicalTeacher(t, teacher));
              const merged = {
                ...(existing || {}),
                ...teacher,
                id: existing?.id || teacher.id,
                schoolId: targetSchoolId || existing?.schoolId,
                schoolName: targetSchoolName || existing?.schoolName || '',
                status: teacher.status || 'Ativo',
                assignedTurmas: Array.isArray(teacher.assignedTurmas)
                  ? teacher.assignedTurmas
                  : teacher._clearAssignments
                    ? []
                    : existing?.assignedTurmas ?? [],
                _clearAssignments:
                  Array.isArray(teacher.assignedTurmas)
                    ? teacher.assignedTurmas.length === 0
                    : teacher._clearAssignments ?? existing?._clearAssignments,
                _assignmentsUpdatedAt:
                  teacher._assignmentsUpdatedAt || existing?._assignmentsUpdatedAt || Date.now(),
                _updatedAt: teacher._updatedAt || Date.now(),
                registrationData: teacher.registrationData || existing?.registrationData,
              };
              return [merged, ...prev.filter((t) => !isSameCanonicalTeacher(t, merged))];
            });
            showToast(`Professor(a) "${teacher.name}" integrado(a) no quadro docente!`);
          }}
          onAddStudentGlobal={async (student) => {
            const res = await saveStudentToFirestore(student);
            if (!res.ok) {
              const msg = res.error || `Erro ao confirmar matrícula de "${student.name}" na nuvem.`;
              setCloudWriteErrorBanner(msg);
              showToast(msg);
              return;
            }
            setAdminStudents((prev) => [student, ...prev.filter((s) => s.id !== student.id)]);
            showToast(`Aluno(a) "${student.name}" matriculado(a) e confirmado(a) na nuvem!`);
          }}
          showToast={showToast}
        />
      );
    }
    if (currentView === 'diretor-estatisticas') {
      return (
        <DirectorStatisticsPage
          onOpenGetStarted={() => handleOpenAuth('login')}
          isLoggedIn={isSessionStarted}
          currentUser={currentUser}
          schools={unifiedDataset.schools}
          teachers={unifiedDataset.teachers}
          students={unifiedDataset.students}
          onOpenExcelExport={() => setIsExcelExportModalOpen(true)}
          onNavigateToRooms={() => {
            setCurrentView('diretor-salas');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onNavigateToTeachers={() => {
            setCurrentView('diretor-professores');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onNavigateToStudents={() => {
            setCurrentView('diretor-alunos');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      );
    }
    if (currentView === 'diretor-professores') {
      const activeDirectorSchool = getActiveDirectorSchool(
        adminSchools,
        currentUser?.schoolName,
        currentUser?.schoolId,
        currentUser?.role !== 'admin'
      );
      const directorSchoolName =
        activeDirectorSchool?.name ||
        currentUser?.schoolName ||
        (currentUser?.role === 'admin' ? adminSchools[0]?.name : '') ||
        '';
      const directorFullName = resolveSchoolDirectorName(activeDirectorSchool, directorSchoolName);
      return (
        <DirectorTeachersPage
          onOpenGetStarted={() => handleOpenAuth('login')}
          isLoggedIn={isSessionStarted}
          schoolName={directorSchoolName}
          schoolId={activeDirectorSchool?.id || currentUser?.schoolId}
          schools={adminSchools}
          currentUser={currentUser}
          directorName={directorFullName}
          globalTeachers={adminTeachers}
          onOpenExcelExport={() => setIsExcelExportModalOpen(true)}
          onNavigateToAttendance={() => {
            setCurrentView('diretor-presenca');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onNavigateToApprovals={() => {
            setCurrentView('diretor-aprovacoes');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onAddTeacherGlobal={(teacher) => {
            const targetSchoolId =
              teacher.schoolId ||
              activeDirectorSchool?.id ||
              currentUser?.schoolId ||
              (currentUser?.role === 'admin' ? adminSchools[0]?.id : undefined);
            let mergedForSync: any = null;
            setAdminTeachers((prev) => {
              let baseList = prev;
              try {
                const rawLatest = localStorage.getItem('ucore_admin_teachers');
                if (rawLatest) {
                  const parsedLatest = JSON.parse(rawLatest);
                  if (Array.isArray(parsedLatest) && parsedLatest.length > 0) {
                    baseList = parsedLatest;
                  }
                }
              } catch {}
              const existing = baseList.find((t) => isSameCanonicalTeacher(t, teacher));
              const enrichedTeacher = {
                ...(existing || {}),
                ...teacher,
                id: existing?.id || teacher.id,
                schoolId: targetSchoolId || existing?.schoolId,
                school: teacher.school || existing?.school || directorSchoolName,
                schoolName: teacher.schoolName || existing?.schoolName || directorSchoolName,
                status: teacher.status || 'Ativo',
                assignedTurmas: Array.isArray(teacher.assignedTurmas)
                  ? teacher.assignedTurmas
                  : teacher._clearAssignments
                    ? []
                    : existing?.assignedTurmas ?? [],
                _clearAssignments:
                  Array.isArray(teacher.assignedTurmas)
                    ? teacher.assignedTurmas.length === 0
                    : teacher._clearAssignments ?? existing?._clearAssignments,
                _assignmentsUpdatedAt:
                  teacher._assignmentsUpdatedAt || existing?._assignmentsUpdatedAt || Date.now(),
                _updatedAt: teacher._updatedAt || Date.now(),
                registrationData: teacher.registrationData || existing?.registrationData,
              };
              mergedForSync = enrichedTeacher;
              const nextList = [
                enrichedTeacher,
                ...baseList.filter((t) => !isSameCanonicalTeacher(t, enrichedTeacher)),
              ];
              try {
                const nextJson = JSON.stringify(nextList);
                lastRawSyncRef.current.teachers = nextJson;
                localStorage.setItem('ucore_admin_teachers', nextJson);
              } catch {}
              return nextList;
            });
            setTeacherSyncTick((v) => v + 1);
            if (mergedForSync) {
              void saveTeacherToFirestore(mergedForSync);
            }
            showToast(
              `Professor(a) "${teacher.name}" sincronizado(a) no relatório SIGE da escola e da Direção Municipal!`
            );
          }}
        />
      );
    }
    if (currentView === 'diretor-alunos') {
      return (
        <DirectorStudentsPage
          onOpenGetStarted={() => handleOpenAuth('login')}
          isLoggedIn={isSessionStarted}
          schools={adminSchools}
          allStudents={adminStudents}
          currentUser={currentUser}
          onAddStudentGlobal={async (student) => {
            const res = await saveStudentToFirestore(student);
            if (!res.ok) {
              const msg = res.error || `Erro ao confirmar matrícula de "${student.name}" na nuvem.`;
              setCloudWriteErrorBanner(msg);
              showToast(msg);
              return;
            }
            setAdminStudents((prev) => {
              const next = [student, ...prev.filter((s) => s.id !== student.id)];
              try {
                const nextJson = JSON.stringify(next);
                lastRawSyncRef.current.students = nextJson;
                localStorage.setItem('ucore_admin_students', nextJson);
              } catch {}
              return next;
            });
            showToast(`Aluno(a) "${student.name}" matriculado(a) pela Direção Escolar e confirmado(a) na nuvem!`);
          }}
        />
      );
    }
    if (currentView === 'diretor-salas') {
      const activeDirectorSchool = getActiveDirectorSchool(
        adminSchools,
        currentUser?.schoolName,
        currentUser?.schoolId,
        currentUser?.role !== 'admin'
      );
      const roomsSchoolName =
        activeDirectorSchool?.name ||
        currentUser?.schoolName ||
        (currentUser?.role === 'admin' ? adminSchools[0]?.name : '') ||
        '';
      const roomsSchoolId =
        activeDirectorSchool?.id ||
        currentUser?.schoolId ||
        '';
      return (
        <DirectorRoomsPage
          onOpenGetStarted={() => handleOpenAuth('login')}
          isLoggedIn={isSessionStarted}
          schoolName={roomsSchoolName}
          schoolId={roomsSchoolId}
        />
      );
    }
    if (currentView === 'diretor-classes') {
      const activeDirectorSchool = getActiveDirectorSchool(
        adminSchools,
        currentUser?.schoolName,
        currentUser?.schoolId,
        currentUser?.role !== 'admin'
      );
      const classesSchoolName =
        activeDirectorSchool?.name ||
        currentUser?.schoolName ||
        (currentUser?.role === 'admin' ? adminSchools[0]?.name : '') ||
        '';
      return (
        <DirectorClassesPage
          onOpenGetStarted={() => handleOpenAuth('login')}
          isLoggedIn={isSessionStarted}
          schoolName={classesSchoolName}
          currentUser={currentUser}
          onTeacherUpdated={(updatedTeacher) => {
            const targetSchoolId =
              updatedTeacher.schoolId ||
              activeDirectorSchool?.id ||
              currentUser?.schoolId ||
              (currentUser?.role === 'admin' ? adminSchools[0]?.id : undefined);
            let mergedForSync: any = null;
            setAdminTeachers((prev) => {
              let baseList = prev;
              try {
                const rawLatest = localStorage.getItem('ucore_admin_teachers');
                if (rawLatest) {
                  const parsedLatest = JSON.parse(rawLatest);
                  if (Array.isArray(parsedLatest) && parsedLatest.length > 0) {
                    baseList = parsedLatest;
                  }
                }
              } catch {}
              const existing = baseList.find((t) => isSameCanonicalTeacher(t, updatedTeacher));
              const enrichedTeacher = {
                ...(existing || {}),
                ...updatedTeacher,
                id: existing?.id || updatedTeacher.id,
                schoolId: targetSchoolId || existing?.schoolId,
                school: updatedTeacher.school || existing?.school || classesSchoolName,
                schoolName: updatedTeacher.schoolName || existing?.schoolName || classesSchoolName,
                status: updatedTeacher.status || existing?.status || 'Ativo',
                assignedTurmas: Array.isArray(updatedTeacher.assignedTurmas)
                  ? updatedTeacher.assignedTurmas
                  : updatedTeacher._clearAssignments
                    ? []
                    : existing?.assignedTurmas ?? [],
                _clearAssignments:
                  Array.isArray(updatedTeacher.assignedTurmas)
                    ? updatedTeacher.assignedTurmas.length === 0
                    : updatedTeacher._clearAssignments ?? existing?._clearAssignments,
                _assignmentsUpdatedAt:
                  updatedTeacher._assignmentsUpdatedAt || existing?._assignmentsUpdatedAt || Date.now(),
                _updatedAt: updatedTeacher._updatedAt || Date.now(),
                registrationData: updatedTeacher.registrationData || existing?.registrationData,
              };
              mergedForSync = enrichedTeacher;
              const nextList = [
                enrichedTeacher,
                ...baseList.filter((t) => !isSameCanonicalTeacher(t, enrichedTeacher)),
              ];
              try {
                const nextJson = JSON.stringify(nextList);
                lastRawSyncRef.current.teachers = nextJson;
                localStorage.setItem('ucore_admin_teachers', nextJson);
              } catch {}
              return nextList;
            });
            setTeacherSyncTick((v) => v + 1);
            if (mergedForSync) {
              void saveTeacherToFirestore(mergedForSync);
            }
          }}
          onNavigateToPautas={(classe, turma) => {
            if (classe || turma) {
              setDirectorPautaTarget({
                classe: classe || '4ª Classe',
                turma: turma || 'Turma A',
              });
            }
            setCurrentView('diretor-pautas');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      );
    }
    if (currentView === 'diretor-pautas') {
      const activeDirectorSchool = getActiveDirectorSchool(
        adminSchools,
        currentUser?.schoolName,
        currentUser?.schoolId,
        currentUser?.role !== 'admin'
      );
      const pautasSchoolName =
        activeDirectorSchool?.name ||
        currentUser?.schoolName ||
        (currentUser?.role === 'admin' ? adminSchools[0]?.name : '') ||
        '';
      return (
        <DirectorPautasPage
          onOpenGetStarted={() => handleOpenAuth('login')}
          isLoggedIn={isSessionStarted}
          schoolName={pautasSchoolName}
          directorName={resolveSchoolDirectorName(activeDirectorSchool, pautasSchoolName)}
          initialClasse={directorPautaTarget.classe}
          initialTurma={directorPautaTarget.turma}
          currentUser={currentUser}
        />
      );
    }
    if (currentView === 'diretor-perfil') {
      return (
        <DirectorProfilePage
          onOpenGetStarted={() => handleOpenAuth('login')}
          isLoggedIn={isSessionStarted}
          currentUser={currentUser}
          onNavigateToOwnProfile={() => {
            const own = getOwnProfileViewForUser(currentUser);
            setCurrentView(own);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onBackToHome={() => {
            setCurrentView('home');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onLogout={handleLogout}
          onOpenSettings={() => {
            setProfileInitialTab('configuracoes');
            setProfileFocusZone(true);
            setSettingsTriggerCount((c) => c + 1);
          }}
          onUpdateCurrentUser={handleUpdateCurrentUser}
          initialTab={profileInitialTab}
          focusZone={profileFocusZone}
          settingsTrigger={settingsTriggerCount}
        />
      );
    }
    if (currentView === 'diretor-presenca') {
      const activeDirectorSchool = getActiveDirectorSchool(
        adminSchools,
        currentUser?.schoolName,
        currentUser?.schoolId,
        currentUser?.role !== 'admin'
      );
      const attendanceSchoolName =
        activeDirectorSchool?.name ||
        currentUser?.schoolName ||
        (currentUser?.role === 'admin' ? adminSchools[0]?.name : '') ||
        '';
      return (
        <div className="w-full">
          <Hero
            onOpenGetStarted={() => handleOpenAuth('login')}
            customTitle="Livro de Ponto dos Professores"
            isLoggedIn={isSessionStarted}
          />
          <DirectorAttendancePage
            schoolName={attendanceSchoolName}
            directorName={resolveSchoolDirectorName(activeDirectorSchool, attendanceSchoolName)}
            onBackToTeachers={() => {
              setCurrentView('diretor-professores');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onNavigateToDashboard={() => {
              setCurrentView('diretor-estatisticas');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        </div>
      );
    }

    // 2. Teacher & Student Pages
    if (currentView === 'professor-estatisticas') {
      const assignedLabel =
        loggedInTeacherScope.assignments.length > 0
          ? loggedInTeacherScope.assignments.map((a) => `${a.gradeClass} • ${a.turma}`).join(', ')
          : '';
      return (
        <div className="w-full">
          <Hero
            onOpenGetStarted={() => handleOpenAuth('login')}
            customTitle="Analisa as suas estatísticas"
            customSubtitle={
              assignedLabel
                ? `Desempenho acadêmico, assiduidade e notas dos alunos (${assignedLabel}).`
                : 'Nenhuma turma atribuída no momento — aguarde a distribuição pela Direção da Escola.'
            }
            badge="Corpo Docente"
            breadcrumbs={[
              { label: 'Início', onClick: () => { setCurrentView('home'); setCurrentPage('home'); window.scrollTo({ top: 0, behavior: 'smooth' }); } },
              { label: 'Estatísticas' },
            ]}
            isLoggedIn={isSessionStarted}
          />
          <TeacherStatisticsPage
            onNavigateToClass={() => {
              setCurrentView('professor-turma');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onNavigateToTeacherProfile={() => {
              setCurrentView('professor-perfil');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onNavigateToStudent={(studentId) => {
              if (studentId) {
                const found = scopedTeacherStudents.find((s) => s.id === studentId);
                if (found) setSelectedStudent(found);
              }
              setCurrentView('aluno-perfil');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            students={scopedTeacherStudents}
            assignedTurmas={loggedInTeacherScope.assignments}
            teacher={teacherProfile}
          />
        </div>
      );
    }
    if (currentView === 'professor-turma' || currentView === 'minha-turma' || currentView === 'turma') {
      const assignedLabel =
        loggedInTeacherScope.assignments.length > 0
          ? loggedInTeacherScope.assignments.map((a) => `${a.gradeClass} • ${a.turma}`).join(', ')
          : '';
      return (
        <div className="w-full">
          <Hero
            onOpenGetStarted={() => handleOpenAuth('login')}
            customTitle="Minha Turma"
            customSubtitle={
              assignedLabel
                ? `Gestão acadêmica, fichas cadastrais e acompanhamento pedagógico (${assignedLabel}).`
                : 'Nenhuma turma atribuída no momento — aguarde a distribuição pela Direção da Escola.'
            }
            badge="Corpo Docente"
            breadcrumbs={[
              { label: 'Início', onClick: () => { setCurrentView('home'); setCurrentPage('home'); window.scrollTo({ top: 0, behavior: 'smooth' }); } },
              { label: 'Estatísticas', onClick: () => { setCurrentView('professor-estatisticas'); window.scrollTo({ top: 0, behavior: 'smooth' }); } },
              { label: 'Minha Turma' },
            ]}
            isLoggedIn={isSessionStarted}
          />
          <TeacherClassPage
            onBackToStats={() => {
              setCurrentView('professor-estatisticas');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onNavigateToAttendance={() => {
              setCurrentView('professor-presenca');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onSelectStudent={(student) => {
              setSelectedStudent(student);
              setCurrentView('aluno-perfil');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onAddStudent={(newStudentData) => {
              const hasDocs = newStudentData.tipoDocumento !== 'sem Documento';
              const resolvedSchool = resolveCanonicalSchool(adminSchools, {
                schoolId: newStudentData.schoolId || currentUser?.schoolId,
                schoolName:
                  newStudentData.escola ||
                  currentUser?.schoolName ||
                  (currentUser?.role === 'admin' ? adminSchools[0]?.name : ''),
              });
              const resolvedSchoolName =
                resolvedSchool?.name ||
                newStudentData.escola ||
                currentUser?.schoolName ||
                (currentUser?.role === 'admin' ? adminSchools[0]?.name : '') ||
                '';
              const resolvedSchoolId =
                resolvedSchool?.id ||
                newStudentData.schoolId ||
                currentUser?.schoolId;

              const ensuredId = newStudentData.id || `std-${Date.now()}`;
              const displayName = newStudentData.nomeCompleto || newStudentData.name;
              const alreadySavedExact = Boolean(
                newStudentData.id &&
                  newStudentData.escola === resolvedSchoolName &&
                  (!resolvedSchoolId || newStudentData.schoolId === resolvedSchoolId) &&
                  getStoredStudents().some(
                    (st) =>
                      st.id === newStudentData.id &&
                      st.escola === resolvedSchoolName &&
                      (!resolvedSchoolId || st.schoolId === resolvedSchoolId)
                  )
              );
              const savedTeacherStudent: StudentRegistrationData = alreadySavedExact
                ? {
                    ...newStudentData,
                    id: ensuredId,
                    name: displayName,
                    nomeCompleto: displayName,
                    escola: resolvedSchoolName,
                    schoolId: resolvedSchoolId,
                  }
                : saveStudent({
                    ...newStudentData,
                    id: ensuredId,
                    name: displayName,
                    nomeCompleto: displayName,
                    genero:
                      (newStudentData.genero as string) === 'Masculino' || newStudentData.genero === 'M'
                        ? 'M'
                        : 'F',
                    dataNascimento: newStudentData.dataNascimento || '2016-05-10',
                    idade: newStudentData.idade || 10,
                    tipoDocumento:
                      (newStudentData.tipoDocumento as any) || (hasDocs ? 'BI' : 'sem Documento'),
                    numeroDocumento: newStudentData.numeroDocumento,
                    naturezaEscola: newStudentData.naturezaEscola || 'Pública',
                    tipoEscolaModalidade: newStudentData.tipoEscolaModalidade || 'primario_regular',
                    classeEtapaModulo: newStudentData.classeEtapaModulo || newStudentData.classe || '4.ª Classe',
                    classe: newStudentData.classe || newStudentData.classeEtapaModulo || '4ª Classe',
                    turma: newStudentData.turma || 'Turma A',
                    sala: newStudentData.sala || 'Sala 04',
                    periodo: (newStudentData.periodo as any) || 'Manhã',
                    turno: (newStudentData.turno as any) || (newStudentData.periodo as any) || 'Manhã',
                    escola: resolvedSchoolName,
                    schoolId: resolvedSchoolId,
                    condicaoMatricula: (newStudentData.condicaoMatricula as any) || 'primeira_vez',
                    alunoRepetente: newStudentData.condicaoMatricula === 'repetente',
                    encarregado: newStudentData.encarregado || 'Encarregado de Educação',
                    telefone: newStudentData.telefone || '+244 923 000 000',
                    endereco: newStudentData.endereco || 'Quêssua, Malanje',
                  });

              const newStudent: StudentProfile & {
                escola?: string;
                schoolName?: string;
                schoolId?: string;
                registrationData?: any;
              } = {
                id: savedTeacherStudent.id || ensuredId,
                name: savedTeacherStudent.nomeCompleto || savedTeacherStudent.name,
                escola: savedTeacherStudent.escola || resolvedSchoolName,
                schoolName: savedTeacherStudent.escola || resolvedSchoolName,
                schoolId: savedTeacherStudent.schoolId || resolvedSchoolId,
                registrationData: savedTeacherStudent,
                numeroChamada: teacherStudents.length + 1,
                sala: savedTeacherStudent.sala || 'Sala 04',
                turma: savedTeacherStudent.turma || 'Turma 1',
                periodo: (savedTeacherStudent.periodo as any) || 'Manhã',
                classe: savedTeacherStudent.classeEtapaModulo || savedTeacherStudent.classe || '4ª Classe',
                genero: newStudentData.genero,
                idade: savedTeacherStudent.idade,
                dataNascimento: savedTeacherStudent.dataNascimento,
                condicaoMatricula: savedTeacherStudent.condicaoMatricula,
                foto: savedTeacherStudent.foto,
                tipoDocumento: (newStudentData.tipoDocumento || savedTeacherStudent.tipoDocumento) as StudentProfile['tipoDocumento'],
                numeroDocumento: savedTeacherStudent.numeroDocumento,
                anexoDocumentoNome: savedTeacherStudent.anexoDocumentoNome,
                temDocumentos: hasDocs,
                nomePai: savedTeacherStudent.nomePai,
                nomeMae: savedTeacherStudent.nomeMae,
                encarregado: savedTeacherStudent.encarregado,
                parentescoEncarregado: savedTeacherStudent.parentescoEncarregado,
                telefone: savedTeacherStudent.telefone,
                telefoneAlternativo: savedTeacherStudent.telefoneAlternativo,
                endereco: savedTeacherStudent.endereco,
                observacoes: savedTeacherStudent.observacoes,
                presencaPercent: 100,
                faltas: 0,
                disciplinas: getDisciplinasForClass(
                  savedTeacherStudent.classeEtapaModulo || savedTeacherStudent.classe || '4ª Classe'
                ),
                grades: getDisciplinasForClass(
                  savedTeacherStudent.classeEtapaModulo || savedTeacherStudent.classe || '4ª Classe'
                ).map((disc) => ({
                  subject: disc,
                  p1: 0,
                  p2: 0,
                  trabalho: 0,
                  media: 0,
                  status: 'Recuperação' as const,
                })),
              };
              setTeacherStudents((prev) => [newStudent, ...prev.filter((s) => s.id !== newStudent.id)]);
              setAdminStudents((prev) => [
                {
                  id: savedTeacherStudent.id!,
                  name: savedTeacherStudent.nomeCompleto || savedTeacherStudent.name,
                  gender: savedTeacherStudent.genero === 'M' ? 'M' : 'F',
                  gradeClass: savedTeacherStudent.classeEtapaModulo || savedTeacherStudent.classe || '4ª Classe',
                  room: savedTeacherStudent.sala || 'Sala 04',
                  turma: savedTeacherStudent.turma || 'Turma A',
                  guardianName: savedTeacherStudent.encarregado || 'Encarregado de Educação',
                  location: savedTeacherStudent.endereco || 'Quêssua, Malanje',
                  presenceRate: 100,
                  hasDocuments: savedTeacherStudent.tipoDocumento !== 'sem Documento',
                  documentType: savedTeacherStudent.tipoDocumento,
                  numeroDocumento: savedTeacherStudent.numeroDocumento,
                  dataNascimento: savedTeacherStudent.dataNascimento,
                  idade: savedTeacherStudent.idade,
                  albinismo: Boolean(savedTeacherStudent.albinismo),
                  condicaoMatricula: savedTeacherStudent.condicaoMatricula,
                  foto: savedTeacherStudent.foto,
                  anexoDocumentoNome: savedTeacherStudent.anexoDocumentoNome,
                  performanceScore: 0,
                  schoolName: savedTeacherStudent.escola,
                  schoolId: savedTeacherStudent.schoolId,
                  schoolType: savedTeacherStudent.naturezaEscola || 'Pública',
                  registrationData: savedTeacherStudent,
                },
                ...prev.filter((s) => s.id !== savedTeacherStudent.id),
              ]);
              showToast(`Aluno(a) ${newStudent.name} matriculado(a) com sucesso!`);
            }}
            students={scopedTeacherStudents}
            currentUser={currentUser}
            schoolName={
              resolveCanonicalSchool(adminSchools, {
                schoolId: currentUser?.schoolId,
                schoolName: currentUser?.schoolName,
              })?.name ||
              currentUser?.schoolName ||
              (currentUser?.role === 'admin' ? adminSchools[0]?.name : '') ||
              ''
            }
            schoolId={
              resolveCanonicalSchool(adminSchools, {
                schoolId: currentUser?.schoolId,
                schoolName: currentUser?.schoolName,
              })?.id || currentUser?.schoolId
            }
            schools={adminSchools}
          />
        </div>
      );
    }
    if (currentView === 'professor-presenca') {
      return (
        <div className="w-full">
          <Hero
            onOpenGetStarted={() => handleOpenAuth('login')}
            customTitle="Presença dos Alunos"
            customSubtitle="Chamada eletrônica diária com validação biométrica e controle de faltas da turma."
            badge="Corpo Docente"
            breadcrumbs={[
              { label: 'Início', onClick: () => { setCurrentView('home'); setCurrentPage('home'); window.scrollTo({ top: 0, behavior: 'smooth' }); } },
              { label: 'Minha Turma', onClick: () => { setCurrentView('professor-turma'); window.scrollTo({ top: 0, behavior: 'smooth' }); } },
              { label: 'Chamada Diária' },
            ]}
            isLoggedIn={isSessionStarted}
            compact={true}
          />
          <TeacherAttendancePage
            onBackToClass={() => {
              setCurrentView('professor-turma');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onNavigateToStudent={(studentId) => {
              if (studentId) {
                const found = scopedTeacherStudents.find((s) => s.id === studentId);
                if (found) setSelectedStudent(found);
              }
              setCurrentView('aluno-perfil');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            students={scopedTeacherStudents}
            teacherName={teacherProfile.name}
            turmaName={teacherProfile.turma}
          />
        </div>
      );
    }
    if (currentView === 'professor-perfil') {
      return (
        <div className="w-full">
          <Hero
            onOpenGetStarted={() => handleOpenAuth('login')}
            customTitle="Perfil do Professor"
            customSubtitle="Identificação profissional, turma atribuída, horário letivo e definições de conta."
            badge="Corpo Docente"
            breadcrumbs={[
              { label: 'Início', onClick: () => { setCurrentView('home'); setCurrentPage('home'); window.scrollTo({ top: 0, behavior: 'smooth' }); } },
              { label: 'Estatísticas', onClick: () => { setCurrentView('professor-estatisticas'); window.scrollTo({ top: 0, behavior: 'smooth' }); } },
              { label: 'Perfil do Professor' },
            ]}
            compact={true}
            isLoggedIn={isSessionStarted}
          />
          <TeacherProfilePage
            onBackToStats={() => {
              setCurrentView('professor-estatisticas');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onNavigateToClass={() => {
              setCurrentView('professor-turma');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            teacher={teacherProfile}
            students={scopedTeacherStudents}
            currentUser={currentUser}
            onNavigateToOwnProfile={() => {
              const own = getOwnProfileViewForUser(currentUser);
              setCurrentView(own);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onBackToHome={() => {
              setCurrentView('home');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onLogout={handleLogout}
            onUpdateTeacher={(updated) => {
              const nowTs = Date.now();
              const nowIso = new Date(nowTs).toISOString();
              setTeacherProfile((prev) => {
                const nextTeacher = { ...prev, ...updated, updatedAt: nowIso, _updatedAt: nowTs };
                try {
                  const rawAdminT = localStorage.getItem('ucore_admin_teachers');
                  const adminT = rawAdminT ? JSON.parse(rawAdminT) : [];
                  if (Array.isArray(adminT)) {
                    const updatedAdminT = adminT.map((t: any) =>
                      t && isSameCanonicalTeacher(t, nextTeacher) ? { ...t, ...nextTeacher } : t
                    );
                    localStorage.setItem('ucore_admin_teachers', JSON.stringify(updatedAdminT));
                  }
                  const rawDirT = localStorage.getItem('ucore_director_teachers_v1');
                  const dirT = rawDirT ? JSON.parse(rawDirT) : [];
                  if (Array.isArray(dirT)) {
                    const updatedDirT = dirT.map((t: any) =>
                      t && isSameCanonicalTeacher(t, nextTeacher) ? { ...t, ...nextTeacher } : t
                    );
                    localStorage.setItem('ucore_director_teachers_v1', JSON.stringify(updatedDirT));
                  }
                  window.dispatchEvent(new CustomEvent('ucore-teachers-updated'));
                } catch {}
                saveTeacherToFirestore(nextTeacher as any).catch(() => {});
                if (isExpressApiAvailable()) {
                  fetch('/api/network/sync', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ teachers: [nextTeacher] }),
                    keepalive: true,
                  }).catch(() => {});
                }
                return nextTeacher;
              });
            }}
            onUpdateCurrentUser={handleUpdateCurrentUser}
            initialTab={profileInitialTab}
            focusZone={profileFocusZone}
            settingsTrigger={settingsTriggerCount}
          />
        </div>
      );
    }
    if (currentView === 'aluno-perfil') {
      return (
        <div className="w-full">
          <Hero
            onOpenGetStarted={() => handleOpenAuth('login')}
            customTitle="Perfil do Aluno"
            customSubtitle="Identificação cadastral, indicadores acadêmicos e pauta curricular."
            compact="ultra"
            badge="Ficha do Aluno"
            breadcrumbs={[
              { label: 'Início', onClick: () => { setCurrentView('home'); setCurrentPage('home'); window.scrollTo({ top: 0, behavior: 'smooth' }); } },
              { label: 'Minha Turma', onClick: () => { setCurrentView('professor-turma'); window.scrollTo({ top: 0, behavior: 'smooth' }); } },
              { label: selectedStudent?.name || 'Aluno' },
            ]}
            isLoggedIn={isSessionStarted}
          />
          <StudentProfilePage
            student={selectedStudent}
            allStudents={scopedTeacherStudents}
            currentUser={currentUser}
            onBack={() => {
              setCurrentView('professor-turma');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onSelectAnotherStudent={(st) => {
              setSelectedStudent(st);
            }}
            onSaveStudent={(updated) => {
              const isProfessorUser = currentUser?.role === 'professor';
              setTeacherStudents((prev) =>
                prev.map((s) => {
                  if (s.id !== updated.id) return s;
                  return isProfessorUser ? updated : { ...updated, grades: s.grades };
                })
              );
              setSelectedStudent((prev) =>
                isProfessorUser
                  ? updated
                  : { ...updated, grades: prev?.grades || updated.grades }
              );
              setAdminStudents((prev) => {
                const idx = prev.findIndex((st) => st.id === updated.id);
                if (idx === -1) return prev;
                const copy = [...prev];
                const mergedAdminStudent = {
                  ...copy[idx],
                  guardianName: updated.encarregado || copy[idx].guardianName,
                  foto: updated.foto || copy[idx].foto,
                  registrationData: copy[idx].registrationData
                    ? {
                        ...copy[idx].registrationData,
                        encarregado: updated.encarregado || copy[idx].registrationData.encarregado,
                        telefone: updated.telefone || copy[idx].registrationData.telefone,
                        foto: updated.foto || copy[idx].registrationData.foto,
                      }
                    : copy[idx].registrationData,
                  _updatedAt: Date.now(),
                };
                copy[idx] = mergedAdminStudent;
                saveStudentToFirestore(mergedAdminStudent).catch(() => {});
                return copy;
              });
              try {
                ['ucore_registered_students_v2', 'ucore_admin_students', 'ucore_director_students'].forEach((storageKey) => {
                  const raw = localStorage.getItem(storageKey);
                  if (!raw) return;
                  const arr = JSON.parse(raw);
                  if (!Array.isArray(arr)) return;
                  let touched = false;
                  const nextArr = arr.map((item: any) => {
                    if (!item || item.id !== updated.id) return item;
                    touched = true;
                    return {
                      ...item,
                      encarregado: updated.encarregado || item.encarregado,
                      guardianName: updated.encarregado || item.guardianName,
                      telefone: updated.telefone || item.telefone,
                      foto: updated.foto || item.foto,
                      _updatedAt: Date.now(),
                    };
                  });
                  if (touched) {
                    localStorage.setItem(storageKey, JSON.stringify(nextArr));
                  }
                });
              } catch {}
              showToast(`Ficha de ${updated.name} atualizada e sincronizada com sucesso!`);
            }}
          />
        </div>
      );
    }

    // 3. Real-Time Virtual Meetings & Video Conferences (Zoom Style)
    if (currentView === 'reunioes' || currentView === 'reunioes-salas') {
      return (
        <MeetingsHubPage
          currentUser={currentUser}
          onJoinMeeting={(roomId, title, initialVideo) => {
            handleOpenMeeting(roomId, title, initialVideo);
          }}
        />
      );
    }

    // Fluxo de Solicitação e Aprovação de Vagas (Cadastro Docente & Vagas)
    if (
      currentView === 'cadastro-docente' ||
      currentView === 'pedido-vaga' ||
      currentView === 'pedidos-vaga'
    ) {
      return (
        <DeclaracaoEfectividadePage
          onOpenGetStarted={() => handleOpenAuth('login')}
          isLoggedIn={isSessionStarted}
          currentUser={currentUser}
          initialTab="cadastro-docente"
          onNavigateHome={() => {
            setCurrentView('home');
            setCurrentPage('home');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      );
    }

    // Ficha de Avaliação de Desempenho Docente (Serviço SIGRE permitido à Direção Escolar e Admin)
    if (currentView === 'ficha-avaliacao') {
      const accessCheck = canUserAccessView(currentUser ?? null, 'ficha-avaliacao');
      if (!accessCheck.allowed) {
        return (
          <AccessDeniedGuard
            currentUser={currentUser}
            attemptedView={currentView}
            reason={
              accessCheck.reason ||
              'A Ficha de Avaliação de Desempenho Docente é acessível apenas à Direção Escolar e à Direcção Municipal da Educação.'
            }
            onReturnToAllowedArea={() => {
              const own = getOwnProfileViewForUser(currentUser);
              setCurrentView(own);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onReturnHome={() => {
              setCurrentView('home');
              setCurrentPage('home');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        );
      }

      return (
        <DeclaracaoEfectividadePage
          onOpenGetStarted={() => handleOpenAuth('login')}
          isLoggedIn={isSessionStarted}
          currentUser={currentUser}
          initialTab="ficha-avaliacao"
          onNavigateHome={() => {
            setCurrentView('home');
            setCurrentPage('home');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      );
    }

    // Declaração de Efectividade / Serviços SIGRE Municipais (Exclusivo para Administração Municipal)
    if (
      currentView === 'declaracao-efectividade' ||
      currentView === 'servicos-sigre' ||
      currentView === 'sigre-servicos' ||
      currentView === 'efectividade' ||
      currentView === 'mapa-efectividade' ||
      currentView === 'guia-ferias' ||
      currentView === 'guia-de-ferias' ||
      currentView === 'declaracao-servico' ||
      currentView === 'declaracao-de-servico' ||
      currentView === 'servico' ||
      currentView === 'guia-colocacao'
    ) {
      const hrAccessCheck = canUserAccessView(currentUser ?? null, currentView);

      if (!isSessionStarted || !hrAccessCheck.allowed) {
        return (
          <AccessDeniedGuard
            currentUser={currentUser}
            attemptedView={currentView}
            reason={
              hrAccessCheck.reason ||
              'Os Serviços SIGRE de Recursos Humanos (Declaração de Efectividade, Declaração de Serviço, Guia de Férias e Guia de Colocação) são restritos aos cargos competentes da Direcção Municipal da Educação.'
            }
            onReturnToAllowedArea={() => {
              const own = getOwnProfileViewForUser(currentUser);
              setCurrentView(own);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onReturnHome={() => {
              setCurrentView('home');
              setCurrentPage('home');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        );
      }

      const requestedInitialTab =
        currentView === 'guia-ferias' || currentView === 'guia-de-ferias'
          ? 'guia-ferias'
          : currentView === 'declaracao-servico' ||
            currentView === 'declaracao-de-servico' ||
            currentView === 'servico'
          ? 'declaracao-servico'
          : currentView === 'guia-colocacao'
          ? 'guia-colocacao'
          : 'form';

      return (
        <DeclaracaoEfectividadePage
          onOpenGetStarted={() => handleOpenAuth('login')}
          isLoggedIn={isSessionStarted}
          currentUser={currentUser}
          initialTab={requestedInitialTab}
          onNavigateHome={() => {
            setCurrentView('home');
            setCurrentPage('home');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      );
    }

    // 4. Dedicated Legal & Institutional Pages
    if (currentView === 'sobre') {
      return (
        <div className="w-full">
          <Hero
            onOpenGetStarted={() => handleOpenAuth('login')}
            customTitle="Sobre a Plataforma Sigre"
            customSubtitle="Inovação e modernização da gestão escolar em Angola, unificando directores, docentes e alunos."
            badge="Institucional"
            breadcrumbs={[
              { label: 'Início', onClick: () => { setCurrentView('home'); setCurrentPage('home'); window.scrollTo({ top: 0, behavior: 'smooth' }); } },
              { label: 'Sobre a Plataforma' },
            ]}
            isLoggedIn={isSessionStarted}
          />
          <AboutPlatformPage
            onNavigateHome={() => { setCurrentView('home'); setCurrentPage('home'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
            onNavigateTerms={() => { setCurrentView('termos'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
            onNavigatePrivacy={() => { setCurrentView('privacidade'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
            onNavigateSecurity={() => { setCurrentView('seguranca'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
            onOpenSupport={() => setInfoModalType('support')}
            onOpenGetStarted={() => handleOpenAuth('login')}
            isLoggedIn={isSessionStarted}
          />
        </div>
      );
    }

    if (currentView === 'termos') {
      return (
        <div className="w-full">
          <Hero
            onOpenGetStarted={() => handleOpenAuth('login')}
            customTitle="Termos de Utilização"
            customSubtitle="Normas legais de uso institucional, sigilo de credenciais e validade do Livro de Ponto eletrónico."
            badge="Regulamentar"
            breadcrumbs={[
              { label: 'Início', onClick: () => { setCurrentView('home'); setCurrentPage('home'); window.scrollTo({ top: 0, behavior: 'smooth' }); } },
              { label: 'Termos de Utilização' },
            ]}
            isLoggedIn={isSessionStarted}
          />
          <TermsOfUsePage
            onNavigateHome={() => { setCurrentView('home'); setCurrentPage('home'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
            onNavigateAbout={() => { setCurrentView('sobre'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
            onNavigatePrivacy={() => { setCurrentView('privacidade'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
            onNavigateSecurity={() => { setCurrentView('seguranca'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
            onOpenSupport={() => setInfoModalType('support')}
          />
        </div>
      );
    }

    if (currentView === 'privacidade') {
      return (
        <div className="w-full">
          <Hero
            onOpenGetStarted={() => handleOpenAuth('login')}
            customTitle="Política de Privacidade"
            customSubtitle="Proteção integral dos dados pessoais e académicos de menores e docentes conforme a Lei 22/11 da APD Angola."
            badge="Privacidade"
            breadcrumbs={[
              { label: 'Início', onClick: () => { setCurrentView('home'); setCurrentPage('home'); window.scrollTo({ top: 0, behavior: 'smooth' }); } },
              { label: 'Política de Privacidade' },
            ]}
            isLoggedIn={isSessionStarted}
          />
          <PrivacyPolicyPage
            onNavigateHome={() => { setCurrentView('home'); setCurrentPage('home'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
            onNavigateAbout={() => { setCurrentView('sobre'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
            onNavigateTerms={() => { setCurrentView('termos'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
            onNavigateSecurity={() => { setCurrentView('seguranca'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
            onOpenSupport={() => setInfoModalType('support')}
          />
        </div>
      );
    }

    if (currentView === 'seguranca') {
      return (
        <div className="w-full">
          <Hero
            onOpenGetStarted={() => handleOpenAuth('login')}
            customTitle="Segurança e Proteção de Dados"
            customSubtitle="Criptografia militar AES-256, isolamento de permissões (RBAC) e auditoria digital forense."
            badge="Cibersegurança"
            breadcrumbs={[
              { label: 'Início', onClick: () => { setCurrentView('home'); setCurrentPage('home'); window.scrollTo({ top: 0, behavior: 'smooth' }); } },
              { label: 'Segurança & Proteção' },
            ]}
            isLoggedIn={isSessionStarted}
          />
          <SecurityDataProtectionPage
            onNavigateHome={() => { setCurrentView('home'); setCurrentPage('home'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
            onNavigateAbout={() => { setCurrentView('sobre'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
            onNavigateTerms={() => { setCurrentView('termos'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
            onNavigatePrivacy={() => { setCurrentView('privacidade'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
            onOpenSupport={() => setInfoModalType('support')}
            currentUserRole={currentUser?.role || 'convidado'}
          />
        </div>
      );
    }

    // 5. Success Cases Page (Casos de Sucesso Escolar)
    if (
      currentView === 'cases' ||
      currentView === 'casos' ||
      currentView === 'casos-de-sucesso' ||
      currentView === 'sucesso'
    ) {
      return (
        <CasesPage
          onNavigateHome={() => {
            setCurrentView('home');
            setCurrentPage('home');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onNavigateThankYou={(name) => {
            setThankYouConfig({
              type: 'school-registration',
              title: 'Candidatura de Adesão Submetida!',
              subtitle: 'A manifestação de interesse da sua instituição foi acolhida no portal Sigre Angola. Em breve a equipa técnica entrará em contacto.',
              schoolName: name || 'Complexo Escolar Solicitante',
              referenceCode: `CASO-${Math.floor(100000 + Math.random() * 900000)}`,
            });
            setCurrentView('obrigado');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onNavigateMeetings={() => {
            setCurrentView('reunioes');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onOpenGetStarted={() => handleOpenAuth('login')}
        />
      );
    }

    // 6. Thank You / Confirmation Page (Página de Obrigado)
    if (
      currentView === 'obrigado' ||
      currentView === 'thank-you' ||
      currentView === 'agradecimento' ||
      currentView === 'confirmacao'
    ) {
      return (
        <ThankYouPage
          onNavigateHome={() => {
            setCurrentView('home');
            setCurrentPage('home');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onNavigateCases={() => {
            setCurrentView('cases');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onNavigateMeetings={() => {
            setCurrentView('reunioes');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          type={thankYouConfig.type}
          title={thankYouConfig.title}
          subtitle={thankYouConfig.subtitle}
          referenceCode={thankYouConfig.referenceCode}
          recipientName={thankYouConfig.recipientName || (currentUser ? `${currentUser.firstName} ${currentUser.lastName}` : undefined)}
          userEmail={thankYouConfig.userEmail || currentUser?.email}
          schoolName={thankYouConfig.schoolName}
        />
      );
    }

    // 7. Not Found 404 Page (Página Não Encontrada)
    if (
      currentView === '404' ||
      currentView === 'not-found' ||
      currentView === 'erro-404'
    ) {
      return (
        <NotFoundPage
          onNavigateHome={() => {
            setCurrentView('home');
            setCurrentPage('home');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onNavigateMeetings={() => {
            setCurrentView('reunioes');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onNavigateAbout={() => {
            setCurrentView('sobre');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onNavigateCases={() => {
            setCurrentView('cases');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onNavigateSupport={() => setInfoModalType('support')}
          requestedPath={window.location.pathname !== '/' ? window.location.pathname : undefined}
          isLoggedIn={isSessionStarted}
        />
      );
    }

    // 8. Dedicated Full-Page Public Citizen Self-Service (Serviços Rápidos Sem Login)
    if (
      currentView === 'servicos-rapidos' ||
      currentView === 'servicos-sem-login' ||
      currentView === 'servicos-cidadao' ||
      currentView === 'balcao-rapido' ||
      currentView === 'pedidos-rapidos'
    ) {
      return (
        <QuickServicesPage
          key="quick-services-page-catalog"
          initialPageView="catalog"
          onNavigateHome={() => {
            setCurrentView('home');
            setCurrentPage('home');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onNavigateToLogin={() => handleOpenAuth('login')}
          availableSchools={adminSchools}
        />
      );
    }

    // 9. Interactive School Network Map & Route Planner (Google Maps Platform)
    if (currentView === 'mapas' || currentView === 'rotas' || currentView === 'mapa') {
      return (
        <MapsRoutesPage
          schools={adminSchools}
          onNavigateHome={() => {
            setCurrentView('home');
            setCurrentPage('home');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onNavigateCases={() => {
            setCurrentView('cases');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onNavigateMeetings={() => {
            setCurrentView('reunioes');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onOpenDemoRequest={() => setIsDemoModalOpen(true)}
        />
      );
    }

    // 10. Perguntas Frequentes (FAQ Oficial SIGRE)
    if (currentView === 'faq' || currentView === 'perguntas') {
      return (
        <FAQPage
          onNavigateHome={() => {
            setCurrentView('home');
            setCurrentPage('home');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onNavigateMeetings={() => {
            setCurrentView('reunioes');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onNavigateMaps={() => {
            setCurrentView('mapas');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onNavigateCases={() => {
            setCurrentView('cases');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onOpenDemoRequest={() => setIsDemoModalOpen(true)}
          onOpenSupportModal={() => setInfoModalType('support')}
        />
      );
    }

    // Default: Dashboard / Home View matching 4.png for Director or 8.png / 6.png
    return (
      <>
        {/* Hero Section with Dynamic Greeting for the Active Session */}
        <Hero
          onOpenGetStarted={() => handleOpenAuth('login')}
          greeting={isSessionStarted ? activeSession.greeting : undefined}
          isLoggedIn={isSessionStarted}
          cargoBadge={isSessionStarted ? activeSession.title : undefined}
          cargoUnit={isSessionStarted ? activeSession.unit : undefined}
        />

        {/* Main Content Area */}
        <main className="flex-1 w-full bg-[#FAFAFA] relative">
          {/* Dynamic Stat Cards Grid with distinct clickable vs non-clickable designs */}
          <StatCards
            session={activeSession}
            onSelectCard={(card) => {
              if (card.isClickable === false) {
                return;
              }
              if (activeRole === 'admin') {
                let targetAdminView: string | null = null;
                if (card.id.includes('escola') || card.title.toLowerCase().includes('escola')) {
                  targetAdminView = card.title.toLowerCase().includes('desempenho')
                    ? 'admin-estatisticas'
                    : 'admin-escolas';
                } else if (card.id.includes('professor') || card.title.toLowerCase().includes('professor')) {
                  targetAdminView = 'admin-professores';
                } else if (card.id.includes('aluno') || card.title.toLowerCase().includes('aluno')) {
                  targetAdminView = 'admin-alunos';
                }
                if (targetAdminView) {
                  if (canUserAccessView(currentUser ?? null, targetAdminView).allowed) {
                    setCurrentView(targetAdminView);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  } else {
                    setSelectedCard(card);
                  }
                  return;
                }
              }
              if (activeRole === 'diretor') {
                let targetDirectorView: string | null = null;
                if (card.id.includes('1') || card.title.toLowerCase().includes('salas')) {
                  targetDirectorView = 'diretor-salas';
                } else if (card.id.includes('2') || card.title.toLowerCase().includes('professores')) {
                  targetDirectorView = 'diretor-professores';
                } else if (card.id.includes('3') || card.title.toLowerCase().includes('alunos')) {
                  targetDirectorView = 'diretor-alunos';
                } else if (card.id.includes('4') || card.title.toLowerCase().includes('desempenho')) {
                  targetDirectorView = 'diretor-estatisticas';
                }
                if (targetDirectorView) {
                  if (canUserAccessView(currentUser ?? null, targetDirectorView).allowed) {
                    setCurrentView(targetDirectorView);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  } else {
                    setSelectedCard(card);
                  }
                  return;
                }
              }
              if (activeRole === 'professor') {
                if (card.id.includes('turma') || card.title.toLowerCase().includes('turma')) {
                  setCurrentView('professor-turma');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                  return;
                }
                if (card.id.includes('classe') || card.title.toLowerCase().includes('classe')) {
                  setCurrentView('professor-turma');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                  return;
                }
                if (card.id.includes('aluno') || card.title.toLowerCase().includes('aluno')) {
                  if (card.title.toLowerCase().includes('desempenho')) {
                    setCurrentView('professor-estatisticas');
                  } else {
                    setCurrentView('professor-turma');
                  }
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                  return;
                }
                if (card.id.includes('desempenho') || card.title.toLowerCase().includes('desempenho') || card.title.toLowerCase().includes('estatística')) {
                  setCurrentView('professor-estatisticas');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                  return;
                }
                if (card.id.includes('horario') || card.title.toLowerCase().includes('horário') || card.title.toLowerCase().includes('perfil')) {
                  setCurrentView('professor-perfil');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                  return;
                }
              }
              setSelectedCard(card);
            }}
            onOpenSettings={() => setSettingsModalOpen(true)}
            isLoggedIn={isSessionStarted}
            onChangeRole={(role) => {
              setActiveRole(role);
              setCurrentView('home');
              showToast(`Alternado para sessão: ${role.toUpperCase()}`);
            }}
          />

          {/* Painel Operacional Exclusivo por Cargo da Direcção Municipal da Educação (DME) */}
          {isSessionStarted && activeRole === 'admin' && currentUser && (() => {
            const adminCargo = getAdminCargoProfile(currentUser);
            const quickActions: Array<{ view: string; label: string; primary?: boolean }> = [
              { view: 'admin-aprovacoes', label: 'Homologações & Cargos', primary: true },
              { view: 'declaracao-efectividade', label: 'Declarações de Efectividade', primary: !hasCargoCapability(currentUser, 'canApproveAccounts') },
              { view: 'admin-estatisticas', label: 'Estatísticas & Censo SIGE', primary: adminCargo.id === 'tecnico_estatistica' },
              { view: 'admin-escolas', label: 'Escolas da Rede' },
              { view: 'admin-directores', label: 'Corpo Directivo' },
              { view: 'admin-professores', label: 'Quadro Docente' },
              { view: 'admin-alunos', label: 'Censo de Alunos' },
              { view: 'ficha-avaliacao', label: 'Ficha de Avaliação Docente' },
              { view: 'cadastro-docente', label: 'Vagas Docentes' },
              { view: 'admin-anuncios', label: 'Demandas & Editais' },
              { view: 'admin-servicos-rapidos', label: 'Serviços Rápidos DME' },
              ...(
                ['dmedoquessua@gmail.com', 'beliziodos20@gmail.com', 'socienciadaeduca2018@gmail.com'].includes(
                  (currentUser.email || '').toLowerCase().trim()
                )
                  ? [{ view: 'admin-supabase', label: 'Supabase' }]
                  : []
              ),
              { view: 'admin-perfil', label: 'Perfil & Quadro DME' },
            ].filter((item) => canUserAccessView(currentUser, item.view).allowed);

            return (
              <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mb-10">
                <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6">
                  <div className="pb-4 mb-5 border-b border-slate-200">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      {adminCargo.badge} • {adminCargo.department}
                    </span>
                    <h2 className="mt-1 text-lg sm:text-xl font-semibold text-[#002133]">
                      {currentUser.cargoTitle || adminCargo.label}
                    </h2>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {quickActions.map((act) => (
                      <button
                        key={act.view}
                        type="button"
                        onClick={() => {
                          setCurrentView(act.view);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                          act.primary
                            ? 'bg-[#002133] hover:bg-slate-800 text-white'
                            : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200'
                        }`}
                      >
                        {act.label}
                      </button>
                    ))}
                  </div>
                </div>
              </section>
            );
          })()}

          {/* Painel Operacional Exclusivo por Função da Direcção Escolar */}
          {isSessionStarted && activeRole === 'diretor' && currentUser && (() => {
            const canPresenca = canUserAccessView(currentUser, 'diretor-presenca').allowed;
            const canProfessores = canUserAccessView(currentUser, 'diretor-professores').allowed;
            const canAprovacoes = canUserAccessView(currentUser, 'diretor-aprovacoes').allowed;
            const showPilar1 = canPresenca || canProfessores || canAprovacoes;

            const canAlunos = canUserAccessView(currentUser, 'diretor-alunos').allowed;
            const canServicosEscola = canUserAccessView(currentUser, 'diretor-servicos-rapidos').allowed;
            const canPautas = canUserAccessView(currentUser, 'diretor-pautas').allowed;
            const showPilar2 = canAlunos || canServicosEscola || canPautas;

            const canSalas = canUserAccessView(currentUser, 'diretor-salas').allowed;
            const canClasses = canUserAccessView(currentUser, 'diretor-classes').allowed;
            const canEstatisticas = canUserAccessView(currentUser, 'diretor-estatisticas').allowed;
            const showPilar3 = canSalas || canClasses || canEstatisticas;

            if (!showPilar1 && !showPilar2 && !showPilar3) return null;

            const visiblePillarsCount = [showPilar1, showPilar2, showPilar3].filter(Boolean).length;

            return (
              <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mb-10">
                <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6">
                  <div className="pb-4 mb-5 border-b border-slate-200 flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        {currentUser.schoolRole === 'subdiretor_administrativo'
                          ? 'Subdirecção Administrativa & Financeira'
                          : currentUser.schoolRole === 'subdiretor_pedagogico'
                          ? 'Subdirecção Pedagógica'
                          : currentUser.schoolRole === 'secretario_escolar'
                          ? 'Secretaria Escolar'
                          : currentUser.schoolRole === 'coordenador_pedagogico'
                          ? 'Coordenação Pedagógica'
                          : 'Direcção Geral da Unidade Escolar'}
                      </span>
                      <h2 className="mt-1 text-lg sm:text-xl font-semibold text-[#002133]">
                        {currentUser.schoolRole === 'subdiretor_pedagogico'
                          ? 'Central de Operações Pedagógicas'
                          : currentUser.schoolRole === 'secretario_escolar'
                          ? 'Central de Operações da Secretaria Escolar'
                          : currentUser.schoolRole === 'subdiretor_administrativo'
                          ? 'Central de Operações do Subdirector Administrativo'
                          : currentUser.schoolRole === 'coordenador_pedagogico'
                          ? 'Central de Operações da Coordenação Pedagógica'
                          : 'Central de Operações da Direcção Escolar'}
                      </h2>
                    </div>
                    {currentUser.schoolName && (
                      <span className="text-xs font-medium text-slate-500">{currentUser.schoolName}</span>
                    )}
                  </div>

                  <div
                    className={`grid grid-cols-1 divide-y md:divide-y-0 md:divide-x divide-slate-200 ${
                      visiblePillarsCount === 3
                        ? 'md:grid-cols-3'
                        : visiblePillarsCount === 2
                        ? 'md:grid-cols-2'
                        : 'md:grid-cols-1'
                    }`}
                  >
                    {showPilar1 && (
                      <div className="py-4 md:py-0 md:pr-5 flex flex-col justify-between gap-4">
                        <h3 className="text-sm font-semibold text-[#002133]">
                          Quadro Docente & Livro de Ponto
                        </h3>
                        <div className="flex flex-wrap gap-2">
                          {canPresenca && (
                            <button
                              type="button"
                              onClick={() => {
                                setCurrentView('diretor-presenca');
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className="px-3 py-2 rounded-lg bg-[#002133] hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
                            >
                              Livro de Ponto Diário
                            </button>
                          )}
                          {canProfessores && (
                            <button
                              type="button"
                              onClick={() => {
                                setCurrentView('diretor-professores');
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className="px-3 py-2 rounded-lg bg-white hover:bg-slate-50 text-[#002133] border border-slate-200 text-xs font-medium transition-colors cursor-pointer"
                            >
                              Quadro Docente
                            </button>
                          )}
                          {canAprovacoes && (
                            <button
                              type="button"
                              onClick={() => {
                                setCurrentView('diretor-aprovacoes');
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className="px-3 py-2 rounded-lg bg-white hover:bg-slate-50 text-[#002133] border border-slate-200 text-xs font-medium transition-colors cursor-pointer"
                            >
                              Homologar Equipa
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {showPilar2 && (
                      <div className={`py-4 md:py-0 ${showPilar1 ? 'md:px-5' : 'md:pr-5'} flex flex-col justify-between gap-4`}>
                        <h3 className="text-sm font-semibold text-[#002133]">
                          Matrículas & Documentos Escolares
                        </h3>
                        <div className="flex flex-wrap gap-2">
                          {canAlunos && (
                            <button
                              type="button"
                              onClick={() => {
                                setCurrentView('diretor-alunos');
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className="px-3 py-2 rounded-lg bg-[#002133] hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
                            >
                              Matrículas & Alunos
                            </button>
                          )}
                          {canServicosEscola && (
                            <button
                              type="button"
                              onClick={() => {
                                setCurrentView('diretor-servicos-rapidos');
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className="px-3 py-2 rounded-lg bg-white hover:bg-slate-50 text-[#002133] border border-slate-200 text-xs font-medium transition-colors cursor-pointer"
                            >
                              Atendimento Escolar
                            </button>
                          )}
                          {canPautas && (
                            <button
                              type="button"
                              onClick={() => {
                                setCurrentView('diretor-pautas');
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className="px-3 py-2 rounded-lg bg-white hover:bg-slate-50 text-[#002133] border border-slate-200 text-xs font-medium transition-colors cursor-pointer"
                            >
                              Pautas & Boletins
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {showPilar3 && (
                      <div className={`py-4 md:py-0 ${showPilar1 || showPilar2 ? 'md:pl-5' : ''} flex flex-col justify-between gap-4`}>
                        <h3 className="text-sm font-semibold text-[#002133]">
                          Salas de Aula, Turnos & Estatísticas
                        </h3>
                        <div className="flex flex-wrap gap-2">
                          {canSalas && (
                            <button
                              type="button"
                              onClick={() => {
                                setCurrentView('diretor-salas');
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className="px-3 py-2 rounded-lg bg-[#002133] hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
                            >
                              Património & Salas
                            </button>
                          )}
                          {canClasses && (
                            <button
                              type="button"
                              onClick={() => {
                                setCurrentView('diretor-classes');
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className="px-3 py-2 rounded-lg bg-white hover:bg-slate-50 text-[#002133] border border-slate-200 text-xs font-medium transition-colors cursor-pointer"
                            >
                              Classes & Turnos
                            </button>
                          )}
                          {canEstatisticas && (
                            <button
                              type="button"
                              onClick={() => {
                                setCurrentView('diretor-estatisticas');
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className="px-3 py-2 rounded-lg bg-white hover:bg-slate-50 text-[#002133] border border-slate-200 text-xs font-medium transition-colors cursor-pointer"
                            >
                              Estatísticas
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </section>
            );
          })()}

          {/* Seção Principal: Assistente Inteligente IA & Central com AIInputWithLoading (Política Visual Dieter Rams) */}
          <section className="max-w-4xl mx-auto px-4 sm:px-6 mb-12">
            <div className="rams-card text-center relative overflow-hidden">
              <h2 className="text-xl sm:text-2xl font-bold text-[#1D1D1F] mb-6">
                Central de Pareceres & Análises Rápidas
              </h2>

              <div className="w-full flex justify-center">
                <AIInputWithLoading
                  placeholder="Pergunte sobre presenças docentes, turmas ou digite uma ocorrência..."
                  onSubmit={handleHomeAICommand}
                />
              </div>

              {/* Sugestões de cliques rápidos */}
              <div className="mt-4 flex overflow-x-auto sm:flex-wrap sm:justify-center items-center gap-2 pb-1">
                <button
                  type="button"
                  onClick={() => {
                    setRagInitialQuery('Como é calculada a nota trimestral (MT) e qual o peso da MAC no Ensino Geral?');
                    setIsRagModalOpen(true);
                  }}
                  className="shrink-0 text-xs font-semibold bg-white hover:bg-[#F5F5F7] text-[#1D1D1F] px-3.5 py-2 rounded-[10px] border border-[#E5E5EA] transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#1D1D1F]" />
                  <span>Pareceres MED</span>
                </button>
                {activeRole === 'diretor' && currentUser && canUserAccessView(currentUser, 'diretor-pautas').allowed && (
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentView('diretor-pautas');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="shrink-0 text-xs font-semibold bg-[#1D1D1F] hover:bg-black text-white px-3.5 py-2 rounded-[10px] border border-[#1D1D1F] transition-colors cursor-pointer"
                  >
                    Mini-Pautas
                  </button>
                )}
                {currentUser && canUserAccessView(currentUser, 'diretor-presenca').allowed && (
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentView('diretor-presenca');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="shrink-0 text-xs font-semibold bg-white hover:bg-[#F5F5F7] text-[#1D1D1F] px-3.5 py-2 rounded-[10px] border border-[#E5E5EA] transition-colors cursor-pointer"
                  >
                    Livro de Ponto
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleHomeAICommand('Resumo de presenças dos professores')}
                  className="shrink-0 text-xs font-semibold bg-white hover:bg-[#F5F5F7] text-[#1D1D1F] px-3.5 py-2 rounded-[10px] border border-[#E5E5EA] transition-colors cursor-pointer"
                >
                  Presenças
                </button>
                <button
                  type="button"
                  onClick={() => handleHomeAICommand('Panorama de turmas e alunos')}
                  className="shrink-0 text-xs font-semibold bg-white hover:bg-[#F5F5F7] text-[#1D1D1F] px-3.5 py-2 rounded-[10px] border border-[#E5E5EA] transition-colors cursor-pointer"
                >
                  Alunos
                </button>
              </div>

              {homeAIResponse && (
                <div className="mt-6 text-left p-4 sm:p-5 bg-[#F5F5F7] rounded-[14px] border border-[#E5E5EA] animate-in fade-in slide-in-from-bottom-2">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#1D1D1F]">
                      <span className="w-2 h-2 rounded-full bg-[#1D1D1F]" />
                      <span>Resposta do Assistente Sigre:</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setRagInitialQuery('Consultar base normativa e regulamentar oficial');
                        setIsRagModalOpen(true);
                      }}
                      className="text-xs font-semibold text-[#002133] hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-[#002133]" />
                      <span>Abrir Parecer RAG →</span>
                    </button>
                  </div>
                  <p className="text-xs sm:text-sm text-[#1D1D1F] whitespace-pre-line leading-relaxed">
                    {homeAIResponse}
                  </p>
                </div>
              )}
            </div>
          </section>

          {/* Optional Academic Modules Section */}
          <div className="sigre-cv-auto">
            <Suspense fallback={<CyanCardsSkeleton />}>
              <CyanCardsSection onSelectModule={(module) => setSelectedModule(module)} />
            </Suspense>
          </div>

          {/* School Team Showcase (Professores Cadastrados no Sistema) - Only on home dashboard when session is started */}
          {currentPage === 'home' && currentView === 'home' && isSessionStarted && (
            <div className="sigre-cv-auto">
              <Suspense fallback={<TeamSectionSkeleton />}>
                <SchoolTeamSection
                  members={schoolMembers}
                  title="Professores Cadastrados no Sistema"
                />
              </Suspense>
            </div>
          )}
        </main>
      </>
    );
  };

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#1D1D1F] flex flex-col font-sans selection:bg-[#1D1D1F] selection:text-white relative">
      {gmpQuotaExceeded && (
        <div className="bg-slate-100 border-b border-slate-200 text-slate-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-[#002133] hover:text-slate-700"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}
      {cloudWriteErrorBanner && (
        <div
          id="cloud-write-error-alert"
          role="alert"
          className="fixed top-[72px] left-3 right-3 sm:left-1/2 sm:-translate-x-1/2 sm:max-w-xl z-[60] bg-red-600 text-white px-4 py-3 rounded-2xl shadow-xl border border-red-400/50 text-xs sm:text-sm font-medium flex items-center justify-between gap-3"
        >
          <span className="leading-snug">{cloudWriteErrorBanner}</span>
          <button
            type="button"
            onClick={() => setCloudWriteErrorBanner(null)}
            className="p-1 rounded-lg hover:bg-white/15 shrink-0 cursor-pointer"
            aria-label="Fechar alerta de erro na nuvem"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Toast Alert Notification (Posicionado no canto inferior direito com região viva acessível WCAG 4.1.3) */}
      {toastMessage && (
        <div 
          id="system-toast-notification"
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="fixed bottom-[76px] left-3 right-3 sm:left-auto sm:bottom-6 sm:right-6 z-50 sm:max-w-sm bg-[#002133]/95 backdrop-blur-md text-white pl-4 pr-3 py-3 rounded-2xl shadow-[0_12px_36px_rgba(0,0,0,0.3)] border border-white/20 text-xs font-medium tracking-wide animate-in fade-in slide-in-from-bottom-5 flex items-center justify-between gap-3 pointer-events-auto"
        >
          <div className="flex items-center gap-2.5">
            <span className="w-2 h-2 rounded-full bg-[#f75142] shrink-0" aria-hidden="true" />
            <span className="leading-snug">{toastMessage}</span>
          </div>
          <button
            id="btn-dismiss-toast"
            type="button"
            onClick={() => setToastMessage(null)}
            className="p-1 text-white/60 hover:text-white rounded-lg hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
            title="Fechar notificação"
            aria-label="Fechar notificação"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Persistent Floating Navbar across all views */}
      <Navbar
        onOpenGetStarted={() => handleOpenAuth('login')}
        onNavigateToLogin={() => handleOpenAuth('login')}
        onNavigateToRegister={() => handleOpenAuth('register')}
        onNavigateToHome={() => {
          setCurrentPage('home');
          setCurrentView('home');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        currentPage={currentPage}
        currentView={currentView}
        isAuthLoading={isAuthLoading}
        authLoadingAction={authLoadingAction}
        onOpenAbout={() => setInfoModalType('about')}
        onOpenProfile={() => {
          setCurrentPage('home');
          setProfileInitialTab('visao-geral');
          setProfileFocusZone(false);
          const ownProfile = getOwnProfileViewForUser(currentUser);
          setCurrentView(ownProfile);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenSupport={() => setInfoModalType('support')}
        onOpenChat={() => setIsChatOpen(true)}
        onOpenRag={() => {
          setRagInitialQuery('');
          setIsRagModalOpen(true);
        }}
        unreadChatCount={unreadChatCount}
        onSelectPage={handleSelectPage}
        currentUser={currentUser}
        onLogout={handleLogout}
        activeRole={activeRole}
        onSwitchRole={(newRole) => {
          if (currentUser) {
            showToast(
              `Operação bloqueada: A sua conta está autenticada como ${currentUser.firstName} (${currentUser.role.toUpperCase()}). Por segurança, encerre a sessão para aceder com outro utilizador.`
            );
            return;
          }
          setActiveRole(newRole);
          setCurrentView('home');
          setCurrentPage('home');
          showToast(
            `Perfil alternado para: ${
              newRole === 'admin'
                ? 'Administração Central'
                : newRole === 'diretor'
                ? 'Direção Escolar'
                : 'Corpo Docente'
            }`
          );
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenSettings={() => {
          setCurrentPage('home');
          setProfileInitialTab('configuracoes');
          setProfileFocusZone(true);
          setSettingsTriggerCount((c) => c + 1);
          const ownProfile = getOwnProfileViewForUser(currentUser);
          setCurrentView(ownProfile);
          setTimeout(() => {
            const el = document.getElementById('zona-dados-senha');
            if (el) {
              el.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
          }, 250);
        }}
        onOpenDemoModal={() => setIsDemoModalOpen(true)}
        onOpenGoogleSheets={() => setIsGoogleSheetsModalOpen(true)}
        onOpenBackupManager={() => setIsGlobalBackupModalOpen(true)}
        onOpenQuickServices={() => {
          setCurrentView('servicos-rapidos');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onForceCloudSync={() => void handleForceCloudSync()}
        isForceSyncing={isForceSyncing}
      />

      {/* Main Routed View — paints structure-faithful fluid skeleton immediately on navigation to keep INP < 16ms and avoid main-thread freezes */}
      <div
        id="main-content"
        tabIndex={-1}
        key={
          !currentUser
            ? `public-${currentView}-${currentPage}`
            : currentPage === 'login' || currentPage === 'register'
            ? `auth-${currentPage}`
            : currentView === 'aluno-perfil'
            ? `aluno-perfil-${selectedStudent?.id || 'current'}`
            : `${activeRole}-${currentView}`
        }
        className="w-full flex-1 flex flex-col focus:outline-none sigre-scene-enter pb-24 md:pb-0"
      >
        <GlobalErrorBoundary
          onResetToHome={() => {
            setCurrentPage('home');
            setCurrentView('home');
          }}
        >
          {isRouteSkeletonActive ? (
            <PageRouteSkeleton
              view={currentView}
              page={currentPage}
              isSessionStarted={isSessionStarted}
            />
          ) : (
            <Suspense
              fallback={
                <PageRouteSkeleton
                  view={currentView}
                  page={currentPage}
                  isSessionStarted={isSessionStarted}
                />
              }
            >
              {renderCurrentView()}
            </Suspense>
          )}
        </GlobalErrorBoundary>
      </div>

      {/* Organic Cloud Wave Footer (only visible when session is started) */}
      {isSessionStarted && (
        <Suspense fallback={null}>
          <CloudFooter
            onOpenAbout={() => {
              setCurrentView('sobre');
              scrollToTop(true);
            }}
            onOpenTerms={() => {
              setCurrentView('termos');
              scrollToTop(true);
            }}
            onOpenPrivacy={() => {
              setCurrentView('privacidade');
              scrollToTop(true);
            }}
            onOpenSecurity={() => {
              setCurrentView('seguranca');
              scrollToTop(true);
            }}
            onOpenCases={() => {
              setCurrentView('cases');
              scrollToTop(true);
            }}
            onOpenMaps={() => {
              setCurrentView('mapas');
              scrollToTop(true);
            }}
            onOpenCookieSettings={() => window.dispatchEvent(new CustomEvent('open-ucore-cookie-preferences'))}
            onOpenSupport={() => setInfoModalType('support')}
          />
        </Suspense>
      )}

      {/* Cookie Consent Banner & Preferences Modal */}
      <Suspense fallback={null}>
        <CookieConsentBanner
          onNavigateToPrivacy={() => {
            setCurrentView('privacidade');
            scrollToTop(true);
          }}
          onNavigateToTerms={() => {
            setCurrentView('termos');
            scrollToTop(true);
          }}
          onNavigateToSecurity={() => {
            setCurrentView('seguranca');
            scrollToTop(true);
          }}
        />
      </Suspense>

      {/* Lazy-mounted Modals — rendered & bundled strictly when opened */}
      {isDemoModalOpen && (
        <Suspense fallback={null}>
          <DemoRequestModal
            isOpen={isDemoModalOpen}
            onClose={() => setIsDemoModalOpen(false)}
            onStartDemoSession={() => handleOpenAuth('login')}
            onOpenThankYouPage={(details) => {
              setThankYouConfig({
                type: 'school-registration',
                title: 'Solicitação de Demonstração Recebida!',
                subtitle: `Agradecemos o interesse, ${details.recipientName}. A equipa Sigre entrará em contacto para o agendamento da sessão experimental.`,
                recipientName: details.recipientName,
                schoolName: details.schoolName,
                userEmail: details.userEmail,
                referenceCode: details.referenceCode,
              });
              setCurrentView('obrigado');
              scrollToTop(true);
            }}
          />
        </Suspense>
      )}

      {selectedCard && (
        <Suspense fallback={null}>
          <StatDetailModal
            card={selectedCard}
            onClose={() => setSelectedCard(null)}
            roleTitle={activeSession.title}
          />
        </Suspense>
      )}

      {settingsModalOpen && (
        <Suspense fallback={null}>
          <SessionSettingsModal
            isOpen={settingsModalOpen}
            onClose={() => setSettingsModalOpen(false)}
            session={activeSession}
            onSaveSettings={handleSaveSettings}
          />
        </Suspense>
      )}

      {selectedModule && (
        <Suspense fallback={null}>
          <ModuleDetailModal
            module={selectedModule}
            onClose={() => setSelectedModule(null)}
            onOpenGetStarted={() => handleOpenAuth('login')}
            isLoggedIn={isSessionStarted}
          />
        </Suspense>
      )}

      {adminModalType !== null && (
        <Suspense fallback={null}>
          <AdminRegistrationModal
            type={adminModalType}
            isOpen={adminModalType !== null}
            onClose={() => setAdminModalType(null)}
            onAddSchool={(newSchool) => {
              const next = saveRegisteredSchool(newSchool);
              setAdminSchools(next);
              showToast(`Escola "${newSchool.name}" cadastrada na rede com sucesso!`);
            }}
            onAddTeacher={(newTeacher) => {
              setAdminTeachers((prev) => {
                let storedMatch: any = null;
                try {
                  const rawAdmin = localStorage.getItem('ucore_admin_teachers');
                  const parsed = rawAdmin ? JSON.parse(rawAdmin) : [];
                  if (Array.isArray(parsed)) {
                    storedMatch = parsed.find((t) => isSameCanonicalTeacher(t, newTeacher));
                  }
                } catch {}
                const existing = prev.find((t) => isSameCanonicalTeacher(t, newTeacher));
                const canonicalMerged = {
                  ...(existing || {}),
                  ...(storedMatch || {}),
                  ...newTeacher,
                  id: storedMatch?.id || existing?.id || newTeacher.id,
                  status: newTeacher.status || storedMatch?.status || 'Ativo',
                  schoolId: newTeacher.schoolId || storedMatch?.schoolId || existing?.schoolId,
                  assignedTurmas: Array.isArray(newTeacher.assignedTurmas)
                    ? newTeacher.assignedTurmas
                    : newTeacher._clearAssignments
                      ? []
                      : storedMatch?.assignedTurmas || existing?.assignedTurmas || [],
                  _clearAssignments:
                    Array.isArray(newTeacher.assignedTurmas)
                      ? newTeacher.assignedTurmas.length === 0
                      : newTeacher._clearAssignments ?? storedMatch?._clearAssignments ?? existing?._clearAssignments,
                  _assignmentsUpdatedAt:
                    newTeacher._assignmentsUpdatedAt || storedMatch?._assignmentsUpdatedAt || existing?._assignmentsUpdatedAt || Date.now(),
                  _updatedAt: newTeacher._updatedAt || Date.now(),
                  registrationData:
                    newTeacher.registrationData || storedMatch?.registrationData || existing?.registrationData,
                };
                return [canonicalMerged, ...prev.filter((t) => !isSameCanonicalTeacher(t, canonicalMerged))];
              });
              showToast(
                `Docente "${newTeacher.name}" registrado na escola "${newTeacher.schoolName}" com sucesso!`
              );
            }}
            onAddStudent={async (newStudent) => {
              const res = await saveStudentToFirestore(newStudent);
              if (!res.ok) {
                const msg = res.error || `Erro ao confirmar matrícula de "${newStudent.name}" na nuvem.`;
                setCloudWriteErrorBanner(msg);
                showToast(msg);
                return;
              }
              setAdminStudents((prev) => {
                const existingIdx = prev.findIndex((s) => s.id === newStudent.id);
                if (existingIdx >= 0) {
                  const copy = [...prev];
                  copy[existingIdx] = newStudent;
                  return copy;
                }
                return [newStudent, ...prev];
              });
              setAdminSchools((prevSchools) =>
                prevSchools.map((sc) => {
                  const isMatch = doesStudentBelongToSchool(newStudent, sc, prevSchools);
                  if (isMatch) {
                    return {
                      ...sc,
                      studentsWithDocs: sc.studentsWithDocs + (newStudent.hasDocuments ? 1 : 0),
                      studentsWithoutDocs: sc.studentsWithoutDocs + (newStudent.hasDocuments ? 0 : 1),
                    };
                  }
                  return sc;
                })
              );
              showToast(
                `Aluno(a) "${newStudent.name}" cadastrado(a) na escola "${newStudent.schoolName}" (${newStudent.registrationData?.tipoEscolaNome || newStudent.gradeClass}) e confirmado(a) na nuvem!`
              );
            }}
            onAddDirector={async (newDirector) => {
              const res = await saveDirectorToFirestore(newDirector);
              if (!res.ok) {
                const msg = res.error || `Erro ao confirmar homologação de "${newDirector.name}" na nuvem.`;
                setCloudWriteErrorBanner(msg);
                showToast(msg);
                return;
              }
              setAdminDirectors((prev) => [newDirector, ...prev.filter((d) => d.id !== newDirector.id)]);
              showToast(`Diretor(a) "${newDirector.name}" homologado(a) e confirmado(a) na nuvem!`);
            }}
            availableSchools={adminSchools.map((s) => s.name)}
            schools={adminSchools}
          />
        </Suspense>
      )}

      {infoModalType !== null && (
        <Suspense fallback={null}>
          <InfoModal
            type={infoModalType}
            onClose={() => setInfoModalType(null)}
            currentUser={currentUser}
            onLogout={handleLogout}
            onOpenGetStarted={() => handleOpenAuth('login')}
            onOpenChat={() => {
              setInfoModalType(null);
              setIsChatOpen(true);
            }}
          />
        </Suspense>
      )}

      {isExcelExportModalOpen && (
        <Suspense fallback={null}>
          <ExcelExportModal
            isOpen={isExcelExportModalOpen}
            onClose={() => setIsExcelExportModalOpen(false)}
            schools={adminSchools}
            teachers={adminTeachers}
            directors={adminDirectors}
            students={adminStudents}
            currentUser={currentUser}
            activeRole={activeRole}
            onOpenGoogleSheets={() => setIsGoogleSheetsModalOpen(true)}
          />
        </Suspense>
      )}

      {isGoogleSheetsModalOpen && (
        <Suspense fallback={null}>
          <GoogleSheetsModal
            isOpen={isGoogleSheetsModalOpen}
            onClose={() => setIsGoogleSheetsModalOpen(false)}
            schools={adminSchools}
            teachers={adminTeachers}
            directors={adminDirectors}
            students={adminStudents}
          />
        </Suspense>
      )}

      {isAuditLogsModalOpen && (
        <Suspense fallback={null}>
          <AdminAuditLogsModal
            isOpen={isAuditLogsModalOpen}
            onClose={() => setIsAuditLogsModalOpen(false)}
          />
        </Suspense>
      )}

      {isChatOpen && (
        <Suspense fallback={null}>
          <SupportChatModal
            isOpen={isChatOpen}
            onClose={() => setIsChatOpen(false)}
            currentUser={currentUser}
            activeRole={activeRole}
            channels={chatChannels}
            messages={chatMessages}
            onSendMessage={handleSendMessage}
            onStartCall={(roomId, title, isVideo) => {
              handleOpenMeeting(roomId, title, isVideo);
            }}
          />
        </Suspense>
      )}

      {activeMeeting.isOpen && (
        <Suspense fallback={null}>
          <ZoomMeetingModal
            isOpen={activeMeeting.isOpen}
            onClose={handleCloseMeeting}
            roomId={activeMeeting.roomId}
            roomTitle={activeMeeting.roomTitle}
            currentUser={currentUser}
            initialVideo={activeMeeting.initialVideo}
            initialAudio={activeMeeting.initialAudio}
          />
        </Suspense>
      )}

      {isRagModalOpen && (
        <Suspense fallback={null}>
          <RagIntelligenceModal
            isOpen={isRagModalOpen}
            onClose={() => setIsRagModalOpen(false)}
            currentUser={currentUser}
            activeRole={activeRole}
            initialQuery={ragInitialQuery}
          />
        </Suspense>
      )}

      {isGlobalBackupModalOpen && (
        <Suspense fallback={null}>
          <BackupManagerModal
            isOpen={isGlobalBackupModalOpen}
            onClose={() => setIsGlobalBackupModalOpen(false)}
            currentUser={currentUser}
            onOpenSupabasePage={() => {
              setIsGlobalBackupModalOpen(false);
              setCurrentView('admin-supabase');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        </Suspense>
      )}

      {/* Floating Native-App Mobile Navigation & Quick Actions */}
      <MobileFloatingNav
        currentUser={currentUser}
        activeRole={activeRole}
        currentView={currentView}
        currentPage={currentPage}
        onNavigate={handleSelectPage}
        onOpenAuth={(mode) => handleOpenAuth(mode)}
        onOpenQuickServices={() => {
          setCurrentPage('home');
          setCurrentView('servicos-rapidos');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenAdminModal={(type) => setAdminModalType(type)}
      />
    </div>
  );
}
