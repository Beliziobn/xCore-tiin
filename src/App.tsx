"use client";

import React, { useState, useEffect, useMemo, useRef, useCallback, Suspense } from 'react';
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
  ensureAdminDataSeedLoaded,
} from './data/adminData';
import {
  deleteSchoolAndRelatedData,
  isModeloCentralSchool,
  saveRegisteredSchool,
  saveRegisteredSchoolAsync,
  syncSchoolsFromServer,
  flushPendingSyncNow,
  hasPendingDirtySync,
} from './utils/schoolStorage';
import { subscribeSigreBroadcast } from './utils/realtimeBroadcast';
import {
  showGlobalSaveSpinner,
  hideGlobalSaveSpinner,
  showGlobalSaveToast,
  showGlobalFeedback,
  useSaveFeedback,
} from './components/ui/SaveFeedbackProvider';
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
  invalidateFirestoreReadCache,
  readCachedDashboardStatsSync,
} from './utils/firestoreSync';
import {
  hasActiveSupabaseAuthSession,
  hydrateSupabaseRuntimeConfig,
  isSupabaseConfigured,
  isSupabaseFirebaseJwtEnabled,
} from './supabase';
import {
  ensureSigreSessionReady,
  exchangeFirebaseTokenForSigreSession,
  logoutSigreServerSession,
  refreshSigreServerSession,
  startSigreSessionKeepAlive,
} from './utils/sigreSession';
import { startNativeLiveUpdater } from './utils/nativeLiveUpdater';
import {
  clearReadErrorBackoff,
  flushSigrePendingOutbox,
  rescuePendingOfflineQueueToSupabase,
  subscribeSigreGlobalRealtime,
  attachWindowFocusRevalidation,
  startSupabaseKeepAlive,
  wasEntityRecentlyCloudSynced,
  getSigreFailedOutboxCount,
  getSigrePendingOutboxCountForUser,
  clearSigrePendingOutbox,
  retrySigreFailedOutbox,
  fetchIncrementalRowsSince,
  fetchSigreTableWatermarks,
  SUPABASE_FALLBACK_POLL_MS,
} from './utils/supabaseSync';
import {
  computeCollectionReceiptEtag,
  extractMaxUpdatedAtIso,
  getSyncReceipt,
  isSyncReceiptFresh,
  notifySyncReceiptRealtimeEvent,
  recordSyncReceipt,
} from './utils/syncReceiptStore';
import { ActionProgressDock } from './components/common/ActionProgressDock';
import { OfflineVaultBanner } from './components/common/OfflineVaultBanner';
import { RoleMissionCockpit } from './components/common/RoleMissionCockpit';
import {
  loadAuthPage,
  loadPublicLandingPage,
  loadPendingApprovalPage,
  loadCloudFooter,
  loadSchoolTeamSection,
  loadAboutPlatformPage,
  loadTermsOfUsePage,
  loadPrivacyPolicyPage,
  loadSecurityDataProtectionPage,
  loadMeetingsHubPage,
  loadNotFoundPage,
  loadThankYouPage,
  loadCasesPage,
  loadMapsRoutesPage,
  loadFAQPage,
  loadAdminAuditLogsModal,
  loadExcelExportModal,
  loadBackupManagerModal,
  loadDirectorStatisticsPage,
  loadDirectorTeachersPage,
  loadDirectorStudentsPage,
  loadDirectorRoomsPage,
  loadDirectorClassesPage,
  loadDirectorProfilePage,
  loadDirectorAttendancePage,
  loadDirectorApprovalsPage,
  loadDirectorPautasPage,
  loadAdminStatisticsPage,
  loadAdminSchoolsPage,
  loadAdminTeachersPage,
  loadAdminStudentsPage,
  loadAdminDirectorsPage,
  loadAdminProfilePage,
  loadAdminAnnouncementsPage,
  loadAdminAplicativosPage,
  loadAdminApprovalsPage,
  loadTeacherStatisticsPage,
  loadTeacherClassPage,
  loadTeacherProfilePage,
  loadTeacherAttendancePage,
  loadStudentProfilePage,
  loadDeclaracaoEfectividadePage,
  loadQuickServicesPage,
  loadInideMaterialsPage,
  loadStatDetailModal,
  loadInfoModal,
  loadSessionSettingsModal,
  loadAdminRegistrationModal,
  loadChatHub,
  loadDemoRequestModal,
  loadZoomMeetingModal,
  loadSchoolSecretariatHub,
  loadScopedAuditPanel,
  scheduleRoleIdlePrefetch,
} from './utils/routePrefetch';
import {
  CHAT_REALTIME_CONVERSATIONS_EVENT,
  CHAT_REALTIME_MESSAGE_EVENT,
  CHAT_REALTIME_NOTES_EVENT,
  CHAT_UNREAD_EVENT,
  type ChatCallKind,
  type ChatCallSignalPayload,
  clearChatOutbox,
  fetchConversationsForUser,
  getCachedLocalConversations,
  getPendingChatOutboxCount,
  readLightweightChatUnreadMeta,
  sendInstitutionalMessage,
  subscribeInstitutionalChatRealtime,
  userAccountToChatActor,
} from './services/institutionalChatService';
import { getActorCargoLabel } from './utils/chatHierarchy';
import type { ActiveCallSession } from './components/chat/CallOverlayModal';
import { clearAllSwrCache, getLatestSwrTableSnapshot } from './utils/swrCache';
import { setActiveCacheUid } from './utils/cacheScope';
import { trackRouteSwitch } from './utils/perfMonitor';
import { isExpressApiAvailable } from './utils/apiAvailability';
import { saveStudent, getActiveDirectorSchool, getStoredStudents } from './utils/studentStorage';
import { safeReadLocalStorageArray } from './utils/gradeDataSanitizer';
import {
  getSubdirectorRoleProfile,
  isSameCanonicalTeacher,
  getStoredTeachers,
  getEffectiveTeacherAssignments,
  getTeacherAssignmentTimestamp,
} from './utils/teacherStorage';
import {
  areSchedulesEqual,
  normalizeTeacherSchedule,
} from './utils/teacherSchedule';
import { normalizeClasseName, normalizeTurmaName } from './utils/turmaStudentsService';
import {
  getDisciplinasForClass,
  getStoredMiniPautas,
  calcMT,
  normalizeStudentMatchKey,
  isPassingGradeForClass,
  isZeroDisciplinesMarker,
  roundOfficialUnit,
} from './utils/miniPautaStorage';
import {
  countRealActiveTurmas,
  countRealActiveTeachers,
  computeRealApprovalRate,
} from './utils/networkCounts';
import { initialStudentsData, initialTeacherData, StudentProfile, TeacherData } from './data/teacherData';
import { setActiveNotificationUserId } from './utils/notificationsCenter';
import { initSmoothScroll, scrollToTop, refreshScrollReveals } from './utils/scrollManager';
import type { SchoolMember } from './components/ui/school-team-section';
import { canUserAccessView, getOwnProfileViewForUser } from './utils/authGuard';
import { inferSchoolStaffRole, normalizeUserCargoFields, resolveEffectiveSessionConfig } from './utils/roleCargoService';
import { GlobalErrorBoundary } from './components/common/GlobalErrorBoundary';
import { lazyWithChunkRetry, scheduleIdleLocalStorageWrite } from './utils/runtimeRecovery';
import { logoutGoogle } from './utils/googleAuth';
import { clearInMemoryPasswordCache } from './utils/passwordService';
import { ConfirmDestructiveAction } from './components/ui/SigrePrimitives';
import { X } from 'lucide-react';

// Auth, landing, footer & cookies split into dedicated lazy chunks (so native apps never download site-only chrome)
const AuthPage = lazyWithChunkRetry(loadAuthPage);
const PublicLandingPage = lazyWithChunkRetry(loadPublicLandingPage);
const PendingApprovalPage = lazyWithChunkRetry(loadPendingApprovalPage);
const CloudFooter = lazyWithChunkRetry(loadCloudFooter);
const CookieConsentBanner = lazyWithChunkRetry(() =>
  import('./components/cookies/CookieConsentBanner').then((m) => ({
    default: m.CookieConsentBanner,
  }))
);
const SchoolTeamSection = lazyWithChunkRetry(loadSchoolTeamSection);
const TeacherCompleteProfileCard = lazyWithChunkRetry(() =>
  import('./components/profile/TeacherCompleteProfileCard').then((m) => ({
    default: m.TeacherCompleteProfileCard,
  }))
);
import { MobileFloatingNav } from './components/MobileFloatingNav';
import { ApkPermissionsModal, MobileAppShell, PullToRefresh, SecurityModesModal } from './components/mobile-native';
import { SystemNotificationBridge } from './components/notifications/SystemNotificationBridge';
import { incrementApkOpenCount } from './utils/biometricAuth';
import { DesktopAppShell } from './components/layout/DesktopAppShell';
import { AccessDeniedGuard } from './components/common/AccessDeniedGuard';
import { PreviewEnvironmentSwitcher } from './components/common/PreviewEnvironmentSwitcher';
import { BrandFlameIcon } from './components/ui/BrandFlameIcon';
import { CLOSE_ALL_OVERLAYS_EVENT, closeAllOverlays } from './utils/modalStack';
import { applyAppEnvironmentClasses, isAplicativosPageEnabled, useAppEnvironment } from './utils/appEnvironment';
import { resolveTeacherContact, resolveTeacherPhoto } from './utils/teacherMedia';
import {
  clearPersistentSession,
  isPersistentSessionValid,
  isSessionExpiredByIdle,
  persistLoginSession,
  persistSessionView,
  readRestoredSessionView,
  touchPersistentSession,
} from './utils/sessionMemory';
import {
  ModalLoadingSkeleton,
  PageRouteSkeleton,
  PublicLandingSkeleton,
  TeamSectionSkeleton,
} from './components/common/ViewSkeletons';

// Heavy role & service pages split into dedicated lazy chunks (reusing routePrefetch loaders)
const DirectorStatisticsPage = lazyWithChunkRetry(loadDirectorStatisticsPage);
const DirectorTeachersPage = lazyWithChunkRetry(loadDirectorTeachersPage);
const DirectorStudentsPage = lazyWithChunkRetry(loadDirectorStudentsPage);
const DirectorRoomsPage = lazyWithChunkRetry(loadDirectorRoomsPage);
const DirectorClassesPage = lazyWithChunkRetry(loadDirectorClassesPage);
const DirectorProfilePage = lazyWithChunkRetry(loadDirectorProfilePage);
const DirectorAttendancePage = lazyWithChunkRetry(loadDirectorAttendancePage);
const DirectorApprovalsPage = lazyWithChunkRetry(loadDirectorApprovalsPage);
const DirectorPautasPage = lazyWithChunkRetry(loadDirectorPautasPage);
const SchoolSecretariatHub = lazyWithChunkRetry(loadSchoolSecretariatHub);
const ScopedAuditPanel = lazyWithChunkRetry(loadScopedAuditPanel);

const AdminStatisticsPage = lazyWithChunkRetry(loadAdminStatisticsPage);
const AdminSchoolsPage = lazyWithChunkRetry(loadAdminSchoolsPage);
const AdminTeachersPage = lazyWithChunkRetry(loadAdminTeachersPage);
const AdminStudentsPage = lazyWithChunkRetry(loadAdminStudentsPage);
const AdminDirectorsPage = lazyWithChunkRetry(loadAdminDirectorsPage);
const AdminProfilePage = lazyWithChunkRetry(loadAdminProfilePage);
const AdminAnnouncementsPage = lazyWithChunkRetry(loadAdminAnnouncementsPage);
const AdminAplicativosPage = lazyWithChunkRetry(loadAdminAplicativosPage);
const AdminApprovalsPage = lazyWithChunkRetry(loadAdminApprovalsPage);

const TeacherStatisticsPage = lazyWithChunkRetry(loadTeacherStatisticsPage);
const TeacherClassPage = lazyWithChunkRetry(loadTeacherClassPage);
const TeacherProfilePage = lazyWithChunkRetry(loadTeacherProfilePage);
const TeacherAttendancePage = lazyWithChunkRetry(loadTeacherAttendancePage);
const StudentProfilePage = lazyWithChunkRetry(loadStudentProfilePage);

const DeclaracaoEfectividadePage = lazyWithChunkRetry(loadDeclaracaoEfectividadePage);
const QuickServicesPage = lazyWithChunkRetry(loadQuickServicesPage);
const InideMaterialsPage = lazyWithChunkRetry(loadInideMaterialsPage);
const SchoolAnnouncementsPage = lazyWithChunkRetry(
  () => import('./components/pages/SchoolAnnouncementsPage').then((m) => ({ default: m.SchoolAnnouncementsPage }))
);

// Secondary Institutional & Legal Pages (wrapped with lazyWithChunkRetry + shared routePrefetch loaders)
const AboutPlatformPage = lazyWithChunkRetry(loadAboutPlatformPage);
const TermsOfUsePage = lazyWithChunkRetry(loadTermsOfUsePage);
const PrivacyPolicyPage = lazyWithChunkRetry(loadPrivacyPolicyPage);
const SecurityDataProtectionPage = lazyWithChunkRetry(loadSecurityDataProtectionPage);
const MeetingsHubPage = lazyWithChunkRetry(loadMeetingsHubPage);
const NotFoundPage = lazyWithChunkRetry(loadNotFoundPage);
const ThankYouPage = lazyWithChunkRetry(loadThankYouPage);
const CasesPage = lazyWithChunkRetry(loadCasesPage);
const MapsRoutesPage = lazyWithChunkRetry(loadMapsRoutesPage);
const FAQPage = lazyWithChunkRetry(loadFAQPage);

// Lazy-loaded Heavy Modals (mounted strictly on demand with instant skeleton feedback + automatic chunk recovery)
const StatDetailModal = lazyWithChunkRetry(loadStatDetailModal);
const InfoModal = lazyWithChunkRetry(loadInfoModal);
const SessionSettingsModal = lazyWithChunkRetry(loadSessionSettingsModal);
const AdminRegistrationModal = lazyWithChunkRetry(loadAdminRegistrationModal);
const AdminAuditLogsModal = lazyWithChunkRetry(loadAdminAuditLogsModal);
const ExcelExportModal = lazyWithChunkRetry(loadExcelExportModal);
const ChatHub = lazyWithChunkRetry(loadChatHub);
const GlobalCallOverlayModal = lazyWithChunkRetry(() =>
  import('./components/chat/CallOverlayModal').then((m) => ({
    default: m.CallOverlayModal,
  }))
);
const DemoRequestModal = lazyWithChunkRetry(loadDemoRequestModal);
const ZoomMeetingModal = lazyWithChunkRetry(loadZoomMeetingModal);
const BackupManagerModal = lazyWithChunkRetry(loadBackupManagerModal);

// Route-specific fluid skeletons are provided by PageRouteSkeleton in ./components/common/ViewSkeletons

import type { 
  StudentRegistrationData,
  TeacherRegistrationData,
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

const PUBLIC_VIEW_IDS = new Set<string>([
  'sobre',
  'termos',
  'privacidade',
  'seguranca',
  'faq',
  'perguntas',
  'mapas',
  'rotas',
  'mapa',
  'reunioes',
  'reunioes-salas',
  'cases',
  'casos',
  'casos-de-sucesso',
  'sucesso',
  'obrigado',
  'thank-you',
  'agradecimento',
  'confirmacao',
  '404',
  'not-found',
  'erro-404',
  'servicos-rapidos',
  'servicos-sem-login',
  'servicos-cidadao',
  'balcao-rapido',
  'pedidos-rapidos',
]);

export default function App() {
  const appEnv = useAppEnvironment();
  const isNativeAppShell = appEnv.isNativeAppShell;

  useEffect(() => {
    applyAppEnvironmentClasses(appEnv);
  }, [appEnv]);

  const apkOpenRecordedRef = useRef(false);
  useEffect(() => {
    if (isNativeAppShell && appEnv.platformType === 'apk' && !apkOpenRecordedRef.current) {
      apkOpenRecordedRef.current = true;
      incrementApkOpenCount();
    }
  }, [isNativeAppShell, appEnv.platformType]);

  const [currentPage, setCurrentPage] = useState<'home' | 'login' | 'register'>(() => {
    try {
      const hasUser = isPersistentSessionValid();
      if (!hasUser && typeof window !== 'undefined') {
        const hasPendingOAuth = sessionStorage.getItem('sigre_supabase_oauth_pending') === '1';
        const hash = window.location.hash || '';
        const search = window.location.search || '';
        const params = new URLSearchParams(search);
        const requestedView = (params.get('view') || params.get('page') || '').trim().toLowerCase();
        if (requestedView === 'register' || requestedView === 'registar' || requestedView === 'criar-conta' || requestedView === 'registo') {
          return 'register';
        }
        if (
          requestedView === 'login' ||
          requestedView === 'entrar' ||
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
  const [showBootSplash, setShowBootSplash] = useState<boolean>(() => {
    if (!appEnv.isNativeAppShell) return false;
    try {
      return !isPersistentSessionValid();
    } catch {
      return true;
    }
  });

  useEffect(() => {
    if (!isNativeAppShell || !showBootSplash) return;
    const timer = window.setTimeout(() => {
      setShowBootSplash(false);
    }, 420);
    return () => window.clearTimeout(timer);
  }, [isNativeAppShell, showBootSplash]);
  const [currentView, setCurrentView] = useState<string>(() => {
    try {
      const sessionValid = isPersistentSessionValid();

      if (sessionValid) {
        const allowAppsPage = isAplicativosPageEnabled(appEnv);
        if (typeof window !== 'undefined') {
          const rawHash = (window.location.hash || '').trim();
          if (rawHash.startsWith('#/') && !rawHash.includes('access_token=')) {
            const hashView = decodeURIComponent(rawHash.slice(2)).trim();
            if (hashView && hashView !== 'ucore-home' && hashView !== 'ucore-parallax') {
              if (!allowAppsPage && (hashView === 'admin-aplicativos' || hashView === 'aplicativos')) {
                return 'admin-dashboard';
              }
              return hashView;
            }
          }
        }
        const savedSessionView = readRestoredSessionView();
        if (savedSessionView && savedSessionView !== 'ucore-home' && savedSessionView !== 'ucore-parallax') {
          if (!allowAppsPage && (savedSessionView === 'admin-aplicativos' || savedSessionView === 'aplicativos')) {
            return 'admin-dashboard';
          }
          return savedSessionView;
        }
        return 'home';
      }

      // Expired or unauthenticated boot: clear stale session or residual view keys
      if (isSessionExpiredByIdle()) {
        clearPersistentSession();
      } else {
        try {
          sessionStorage.removeItem('ucore_session_view');
          localStorage.removeItem('ucore_session_view');
        } catch {
          // ignore storage errors
        }
      }

      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search || '');
        const explicitView = (params.get('view') || params.get('page') || '').trim().toLowerCase();
        if (explicitView && PUBLIC_VIEW_IDS.has(explicitView)) {
          return explicitView;
        }

        const rawHash = (window.location.hash || '').trim();
        if (rawHash.startsWith('#/') && !rawHash.includes('access_token=')) {
          const hashView = decodeURIComponent(rawHash.slice(2)).trim().toLowerCase();
          const quickServiceAliases = new Set([
            'servicos-rapidos',
            'servicos-sem-login',
            'servicos-cidadao',
            'balcao-rapido',
            'pedidos-rapidos',
          ]);
          if (quickServiceAliases.has(hashView)) {
            try {
              window.history.replaceState(null, '', window.location.pathname + window.location.search);
            } catch {}
            return 'home';
          }
          if (
            hashView &&
            hashView !== 'home' &&
            hashView !== 'ucore-home' &&
            hashView !== 'ucore-parallax' &&
            PUBLIC_VIEW_IDS.has(hashView)
          ) {
            return hashView;
          }
          if (hashView && hashView !== 'home') {
            try {
              window.history.replaceState(null, '', window.location.pathname + window.location.search);
            } catch {}
          }
        }
      }

      return 'home';
    } catch {
      return 'home';
    }
  });
  // Navegação imediata: atualiza estado da página diretamente sem operações síncronas bloqueantes
  const navigateInstant = useCallback(
    (nextView: string, nextPage: 'home' | 'login' | 'register' = 'home') => {
      closeAllOverlays();
      const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
      setCurrentPage(nextPage);
      setCurrentView(nextView);
      if (typeof window !== 'undefined') {
        if (window.scrollY > 0) {
          window.scrollTo({ top: 0, behavior: 'auto' });
        }
        requestAnimationFrame(() => {
          const end = typeof performance !== 'undefined' ? performance.now() : Date.now();
          trackRouteSwitch(`${nextPage}:${nextView}`, end - start);
        });
      }
    },
    []
  );

  // Automatically leave Aplicativos page if running in APK/EXE or switched to APK/EXE preview
  useEffect(() => {
    if (!isAplicativosPageEnabled(appEnv) && (currentView === 'admin-aplicativos' || currentView === 'aplicativos')) {
      navigateInstant('admin-dashboard', 'home');
    }
  }, [appEnv, currentView, navigateInstant]);

  useEffect(() => {
    const handleCustomNavigate = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (detail?.view && typeof detail.view === 'string') {
        const target =
          !isAplicativosPageEnabled(appEnv) &&
          (detail.view === 'admin-aplicativos' || detail.view === 'aplicativos')
            ? 'admin-dashboard'
            : detail.view;
        navigateInstant(target, 'home');
      }
    };
    window.addEventListener('sigre-navigate-view', handleCustomNavigate);
    return () => window.removeEventListener('sigre-navigate-view', handleCustomNavigate);
  }, [navigateInstant]);

  // Synchronize URL hash with currentView / currentPage for shareable routes and browser back/forward
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const rawHash = window.location.hash || '';
    if (rawHash.includes('access_token=') || rawHash.includes('error_description=')) return;
    const targetSlug =
      currentPage === 'login'
        ? 'entrar'
        : currentPage === 'register'
        ? 'registar'
        : currentView && currentView !== 'home'
        ? currentView
        : '';
    const nextHash = targetSlug ? `#/${encodeURIComponent(targetSlug)}` : '';
    let nextSearch = window.location.search;
    if (currentPage === 'home' && currentView === 'home' && nextSearch) {
      try {
        const cleanedParams = new URLSearchParams(nextSearch);
        if (cleanedParams.has('view') || cleanedParams.has('page')) {
          cleanedParams.delete('view');
          cleanedParams.delete('page');
          const serialized = cleanedParams.toString();
          nextSearch = serialized ? `?${serialized}` : '';
        }
      } catch {}
    }
    const nextUrl = `${window.location.pathname}${nextSearch}${nextHash}`;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (currentUrl !== nextUrl) {
      try {
        window.history.replaceState(null, '', nextUrl);
      } catch {}
    }
  }, [currentPage, currentView]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleHashChange = () => {
      const rawHash = (window.location.hash || '').trim();
      if (!rawHash || rawHash === '#' || rawHash === '#/') {
        setCurrentPage('home');
        setCurrentView('home');
        return;
      }
      if (!rawHash.startsWith('#/') || rawHash.includes('access_token=')) return;
      const slug = decodeURIComponent(rawHash.slice(2)).trim();
      if (!slug || slug === 'home') {
        setCurrentPage('home');
        setCurrentView('home');
      } else if (slug === 'entrar' || slug === 'login') {
        setCurrentPage('login');
      } else if (slug === 'registar' || slug === 'register') {
        setCurrentPage('register');
      } else {
        setCurrentPage('home');
        setCurrentView(slug);
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [selectedCard, setSelectedCard] = useState<SessionCard | null>(null);
  const [infoModalType, setInfoModalType] = useState<InfoModalType>(null);
  const [isForceSyncing, setIsForceSyncing] = useState(false);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);
  const [isDemoModalOpen, setIsDemoModalOpen] = useState(false);
  const forceRefreshHandlerRef = useRef<(() => void) | null>(null);
  const lastAutoReauthRefreshAtRef = useRef<number>(0);
  const { showToast: dispatchUnifiedToast, showFeedback } = useSaveFeedback();

  const setCloudWriteErrorBanner = useCallback(
    (msg: string | null) => {
      if (!msg) return;
      const isAuthIssue =
        /sess[aã]o|firebase\s+n[aã]o\s+est[aá]\s+ativ|pgrst301|jwt/i.test(msg) ||
        (isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession());
      if (isAuthIssue && isExpressApiAvailable()) {
        void ensureSigreSessionReady(2000).then((ok) => {
          if (ok) {
            clearReadErrorBackoff();
            setFirestoreReinitTick((t) => t + 1);
            const now = Date.now();
            if (now - lastAutoReauthRefreshAtRef.current > 15_000) {
              lastAutoReauthRefreshAtRef.current = now;
              setTimeout(() => {
                forceRefreshHandlerRef.current?.();
              }, 250);
            }
          }
        });
      }
      const hasFailedOutbox = getSigreFailedOutboxCount() > 0;
      showFeedback({
        variant: 'error',
        title: msg,
        ...(hasFailedOutbox
          ? {
              actionLabel: 'Reenviar pendentes',
              onAction: async () => {
                const res = await retrySigreFailedOutbox();
                if (res.errors.length === 0 && res.remaining === 0) {
                  showFeedback({
                    variant: 'success',
                    title: 'Registos pendentes sincronizados com sucesso no SIGRE.',
                  });
                }
              },
            }
          : {}),
      });
    },
    [showFeedback]
  );

  useEffect(() => {
    const handleGmpQuotaExceeded = () => setGmpQuotaExceeded(true);
    const handleCloudWriteError = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      const baseMsg =
        detail?.message ||
        'Não foi possível concluir o envio agora — os seus dados locais permanecem seguros.';
      const prefixParts: string[] = [];
      if (detail?.collection && !baseMsg.includes(detail.collection)) {
        prefixParts.push(String(detail.collection));
      }
      if (detail?.code && !baseMsg.includes(String(detail.code))) {
        prefixParts.push(String(detail.code));
      }
      const formatted = prefixParts.length > 0 ? `[${prefixParts.join(', ')}] ${baseMsg}` : baseMsg;
      setCloudWriteErrorBanner(formatted);
    };
    const handleStatsUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail as DashboardStats | undefined;
      if (detail && typeof detail === 'object') {
        setDashboardStats((prev) => {
          if (!prev) return detail;
          const authActive = hasActiveSupabaseAuthSession();
          const jwtEnforced = isSupabaseFirebaseJwtEnabled();
          const pick = (nextVal: number, prevVal: number) =>
            !authActive && jwtEnforced && nextVal < prevVal ? prevVal : nextVal;
          return {
            ...detail,
            totalSchools: pick(detail.totalSchools, prev.totalSchools),
            totalTeachers: pick(detail.totalTeachers, prev.totalTeachers),
            totalStudents: pick(detail.totalStudents, prev.totalStudents),
            totalDirectors: pick(detail.totalDirectors, prev.totalDirectors),
            totalStaff: pick(detail.totalStaff, prev.totalStaff),
            totalUsers: pick(detail.totalUsers, prev.totalUsers),
            totalEfectividade: pick(detail.totalEfectividade, prev.totalEfectividade),
            totalDeclaracaoServico: pick(detail.totalDeclaracaoServico, prev.totalDeclaracaoServico),
          };
        });
      }
    };
    const handleForceRefreshEvent = () => {
      if (forceRefreshHandlerRef.current) {
        forceRefreshHandlerRef.current();
      }
    };
    const handleOutboxStatus = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      const msg = detail?.message;
      const status = detail?.status;
      if (!msg) return;
      if (status === 'error') {
        setCloudWriteErrorBanner(msg);
      } else {
        showGlobalFeedback({
          variant: status === 'flushed' ? 'success' : 'offline',
          title: msg,
        });
      }
    };
    window.addEventListener('gmp-quota-exceeded', handleGmpQuotaExceeded);
    window.addEventListener('sigre-cloud-write-error', handleCloudWriteError);
    window.addEventListener('sigre-dashboard-stats-updated', handleStatsUpdated);
    window.addEventListener('sigre-force-refresh', handleForceRefreshEvent);
    window.addEventListener('sigre-outbox-status', handleOutboxStatus);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', handleGmpQuotaExceeded);
      window.removeEventListener('sigre-cloud-write-error', handleCloudWriteError);
      window.removeEventListener('sigre-dashboard-stats-updated', handleStatsUpdated);
      window.removeEventListener('sigre-force-refresh', handleForceRefreshEvent);
      window.removeEventListener('sigre-outbox-status', handleOutboxStatus);
    };
  }, []);
  const [isGlobalBackupModalOpen, setIsGlobalBackupModalOpen] = useState(false);
  const [logoutConfirmState, setLogoutConfirmState] = useState<{
    isOpen: boolean;
    pendingCount: number;
    pendingChatCount: number;
    customToast?: unknown;
  }>({ isOpen: false, pendingCount: 0, pendingChatCount: 0 });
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
      const regList = safeReadLocalStorageArray<any>('ucore_registered_teachers_v2');
      if (regList.length > 0) {
          return regList
            .filter((r: any) => r && !isModeloCentralSchool(r.nomeEscola))
            .map((r: any) => {
              const roleProf = getSubdirectorRoleProfile(r);
              const effAsg = roleProf.isNonTeaching ? [] : getEffectiveTeacherAssignments(r);
              const primaryAsg = effAsg[0];
              return {
                id: r.id,
                name: r.nomeCompleto,
                phone: r.telefone || '',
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
      return initialAdminTeachers.map(sanitizeAdminTeacherItem);
    } catch {
      return initialAdminTeachers;
    }
  });

  const [adminStudents, setAdminStudents] = useState<AdminStudent[]>(() => {
    try {
      const parsed = safeReadLocalStorageArray<AdminStudent>('ucore_admin_students');
      const list = parsed.length > 0 ? parsed : initialAdminStudents;
      if (Array.isArray(list) && list.length > 0) {
        return list.filter(
          (st) =>
            st &&
            st.id !== 'std-1794515948755' &&
            !isBannedSchoolOrEntity(st) &&
            !isModeloCentralSchool(st.schoolName)
        );
      }
      const regList = safeReadLocalStorageArray<any>('ucore_registered_students_v2');
      if (regList.length > 0) {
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
      return initialAdminStudents;
    } catch {
      return initialAdminStudents;
    }
  });

  const [adminDirectors, setAdminDirectors] = useState<AdminDirector[]>(() => {
    try {
      const parsed = safeReadLocalStorageArray<AdminDirector>('ucore_admin_directors');
      const list = parsed.length > 0 ? parsed : initialAdminDirectors;
      return Array.isArray(list) ? list.filter((d) => d && !isModeloCentralSchool(d.schoolName)) : initialAdminDirectors;
    } catch {
      return initialAdminDirectors;
    }
  });

  const isInitialSyncCompleteRef = useRef(false);
  const [dashboardStats, setDashboardStats] = useState<DashboardStats | null>(() =>
    readCachedDashboardStatsSync()
  );

  const [adminModalType, setAdminModalType] = useState<AdminModalType>(null);
  const [isExcelExportModalOpen, setIsExcelExportModalOpen] = useState(false);
  const [isAuditLogsModalOpen, setIsAuditLogsModalOpen] = useState(false);
  const [directorPautaTarget, setDirectorPautaTarget] = useState<{
    classe: string;
    turma: string;
    regimePedagogico?: 'REGIME_REGULAR' | 'MONODOCENCIA_ASSISTIDA';
  }>({
    classe: '4ª Classe',
    turma: 'Turma A',
  });

  // Unified Single Source of Truth — compute full cross-layer merge on ALL dashboards and management views
  const needsUnifiedDataset =
    currentView === 'home' ||
    currentView === 'admin-dashboard' ||
    currentView === 'admin-estatisticas' ||
    currentView === 'admin-escolas' ||
    currentView === 'admin-directores' ||
    currentView === 'admin-professores' ||
    currentView === 'admin-alunos' ||
    currentView === 'diretor-dashboard' ||
    currentView === 'diretor-estatisticas' ||
    currentView === 'diretor-professores' ||
    currentView === 'diretor-alunos';

  const unifiedDataset = useMemo(() => {
    if (!needsUnifiedDataset) {
      return {
        schools: adminSchools,
        teachers: adminTeachers,
        directors: adminDirectors,
        students: adminStudents,
      };
    }
    return getUnifiedSystemDataset({
      schools: adminSchools,
      teachers: adminTeachers,
      directors: adminDirectors,
      students: adminStudents,
    });
  }, [needsUnifiedDataset, adminSchools, adminTeachers, adminDirectors, adminStudents]);

  // Track last synced raw JSON per collection (seeded once on mount to avoid boot echo ping-pong)
  const lastRawSyncRef = useRef<Record<string, string | null>>(
    (() => {
      if (typeof window === 'undefined' || typeof localStorage === 'undefined') return {};
      try {
        return {
          schools: localStorage.getItem('ucore_admin_schools'),
          teachers: localStorage.getItem('ucore_admin_teachers'),
          students: localStorage.getItem('ucore_admin_students'),
          directors: localStorage.getItem('ucore_admin_directors'),
          regTeachers: localStorage.getItem('ucore_registered_teachers_v2'),
          dirTeachers: localStorage.getItem('ucore_director_teachers_v1'),
          registeredUsers: localStorage.getItem('ucore_registered_users'),
          activeUser: localStorage.getItem('ucore_active_user'),
          teacherStudents: localStorage.getItem('ucore_teacher_students'),
          directorStudents: localStorage.getItem('ucore_director_students'),
          miniPautas: localStorage.getItem('sigre_teacher_mini_pautas_v5_blank'),
        };
      } catch {
        return {};
      }
    })()
  );

  // Initialize theme mode, hydrate runtime Supabase credentials, restore SIGRE server session & enable real-time OTA portal sync
  useEffect(() => {
    initTheme();
    void hydrateSupabaseRuntimeConfig();
    if (isExpressApiAvailable()) {
      void refreshSigreServerSession();
    }
    const stopSessionKeepAlive = startSigreSessionKeepAlive();
    const stopNativeLiveUpdater = startNativeLiveUpdater();
    return () => {
      stopSessionKeepAlive();
      stopNativeLiveUpdater();
    };
  }, []);

  // Skip initial-mount re-serialization of data just hydrated from localStorage (prevents 8 simultaneous JSON.stringify bursts on boot)
  const hydratedPersistKeysRef = useRef<Set<string>>(new Set());

  // Persist admin entities via requestIdleCallback with size cap so JSON.stringify NEVER freezes navigation
  useEffect(() => {
    if (!hydratedPersistKeysRef.current.has('ucore_admin_schools')) {
      hydratedPersistKeysRef.current.add('ucore_admin_schools');
      return;
    }
    return scheduleIdleLocalStorageWrite(
      'ucore_admin_schools',
      () => adminSchools,
      (json) => {
        lastRawSyncRef.current.schools = json;
      },
      80
    );
  }, [adminSchools]);

  useEffect(() => {
    if (!hydratedPersistKeysRef.current.has('ucore_admin_teachers')) {
      hydratedPersistKeysRef.current.add('ucore_admin_teachers');
      return;
    }
    return scheduleIdleLocalStorageWrite(
      'ucore_admin_teachers',
      () => adminTeachers,
      (json) => {
        lastRawSyncRef.current.teachers = json;
      },
      100
    );
  }, [adminTeachers]);

  useEffect(() => {
    if (!hydratedPersistKeysRef.current.has('ucore_admin_directors')) {
      hydratedPersistKeysRef.current.add('ucore_admin_directors');
      return;
    }
    return scheduleIdleLocalStorageWrite(
      'ucore_admin_directors',
      () => adminDirectors,
      (json) => {
        lastRawSyncRef.current.directors = json;
      },
      120
    );
  }, [adminDirectors]);

  useEffect(() => {
    if (!hydratedPersistKeysRef.current.has('ucore_admin_students')) {
      hydratedPersistKeysRef.current.add('ucore_admin_students');
      return;
    }
    return scheduleIdleLocalStorageWrite(
      'ucore_admin_students',
      () => adminStudents,
      (json) => {
        lastRawSyncRef.current.students = json;
      },
      140
    );
  }, [adminStudents]);

  const [teacherSyncTick, setTeacherSyncTick] = useState(0);
  const [miniPautaSyncTick, setMiniPautaSyncTick] = useState(0);

  // Listen for sigre-data-synced, ucore-teachers-updated, and cross-tab storage events
  useEffect(() => {
    let syncTimer: ReturnType<typeof setTimeout> | null = null;

    const parseArrayFromRaw = <T,>(raw: string): T[] => {
      try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? (parsed as T[]) : [];
      } catch {
        return [];
      }
    };

    const extractRecordUpdatedMs = (item: any): number => {
      if (!item || typeof item !== 'object') return 0;
      const numTs = Number(item._updatedAt || item.updated_at_ms || 0);
      if (Number.isFinite(numTs) && numTs > 0) return numTs;
      const iso = item.updatedAt || item.updated_at;
      if (typeof iso === 'string' && iso) {
        const parsed = Date.parse(iso);
        if (Number.isFinite(parsed)) return parsed;
      }
      return 0;
    };

    const mergeReactArrayNonDestructive = <T extends Record<string, any>>(
      prev: T[],
      incoming: T[],
      tombstoneCol: string
    ): T[] => {
      if (!Array.isArray(incoming) || incoming.length === 0) return prev;
      if (!Array.isArray(prev) || prev.length === 0) {
        return incoming.filter((item) => {
          const id = String(item?.id || '').trim();
          return !id || !isEntityTombstoned(tombstoneCol, id);
        });
      }
      const byId = new Map<string, T>();
      for (const item of prev) {
        const id = String(item?.id || '').trim();
        if (!id || isEntityTombstoned(tombstoneCol, id)) continue;
        byId.set(id, item);
      }
      for (const item of incoming) {
        const id = String(item?.id || '').trim();
        if (!id || isEntityTombstoned(tombstoneCol, id)) continue;
        const existing = byId.get(id);
        if (!existing) {
          byId.set(id, item);
        } else {
          const prevTs = extractRecordUpdatedMs(existing);
          const incTs = extractRecordUpdatedMs(item);
          byId.set(
            id,
            prevTs > 0 && incTs > 0 && prevTs > incTs
              ? ({ ...item, ...existing } as T)
              : ({ ...existing, ...item } as T)
          );
        }
      }
      return Array.from(byId.values());
    };

    const runSyncNow = () => {
      const savedStudents = localStorage.getItem('ucore_admin_students');
      if (savedStudents && savedStudents !== lastRawSyncRef.current.students) {
        lastRawSyncRef.current.students = savedStudents;
        const parsed = parseArrayFromRaw<AdminStudent>(savedStudents);
        if (parsed.length > 0) {
          setAdminStudents((prev) => mergeReactArrayNonDestructive(prev, parsed, 'students'));
        } else if (savedStudents.trim() === '[]') {
          setAdminStudents((prev) => (prev.length === 0 ? parsed : prev));
        }
      }
      let teacherDataChanged = false;
      const savedTeachers = localStorage.getItem('ucore_admin_teachers');
      if (savedTeachers && savedTeachers !== lastRawSyncRef.current.teachers) {
        lastRawSyncRef.current.teachers = savedTeachers;
        const parsed = parseArrayFromRaw<AdminTeacher>(savedTeachers);
        if (parsed.length > 0) {
          setAdminTeachers((prev) => mergeReactArrayNonDestructive(prev, parsed, 'teachers'));
          teacherDataChanged = true;
        } else if (savedTeachers.trim() === '[]') {
          setAdminTeachers((prev) => (prev.length === 0 ? parsed : prev));
        }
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
      const savedRegisteredUsers = localStorage.getItem('ucore_registered_users');
      if (savedRegisteredUsers !== lastRawSyncRef.current.registeredUsers) {
        lastRawSyncRef.current.registeredUsers = savedRegisteredUsers;
        teacherDataChanged = true;
      }
      if (teacherDataChanged) {
        setTeacherSyncTick((v) => v + 1);
      }
      const savedActiveUser = localStorage.getItem('ucore_active_user');
      if (
        savedActiveUser &&
        savedActiveUser !== lastRawSyncRef.current.activeUser &&
        isPersistentSessionValid()
      ) {
        lastRawSyncRef.current.activeUser = savedActiveUser;
        try {
          const parsedActive = JSON.parse(savedActiveUser);
          if (parsedActive && currentUserRef.current && parsedActive.id === currentUserRef.current.id) {
            setCurrentUser(parsedActive);
            setTeacherSyncTick((v) => v + 1);
          }
        } catch {}
      }
      const savedSchools = localStorage.getItem('ucore_admin_schools');
      if (savedSchools && savedSchools !== lastRawSyncRef.current.schools) {
        const parsed = parseArrayFromRaw<AdminSchool>(savedSchools);
        if (parsed.length > 0) {
          setAdminSchools((prev) => {
            const merged = deduplicateSchoolsCanonical(
              mergeReactArrayNonDestructive(prev, parsed, 'schools')
            );
            lastRawSyncRef.current.schools = JSON.stringify(merged);
            return merged;
          });
        }
      }
      const savedDirectors = localStorage.getItem('ucore_admin_directors');
      if (savedDirectors && savedDirectors !== lastRawSyncRef.current.directors) {
        lastRawSyncRef.current.directors = savedDirectors;
        const parsed = parseArrayFromRaw<AdminDirector>(savedDirectors);
        if (parsed.length > 0) {
          setAdminDirectors((prev) => mergeReactArrayNonDestructive(prev, parsed, 'directors'));
        } else if (savedDirectors.trim() === '[]') {
          setAdminDirectors((prev) => (prev.length === 0 ? parsed : prev));
        }
      }
      const savedTeacherStudents = localStorage.getItem('ucore_teacher_students');
      if (savedTeacherStudents && savedTeacherStudents !== lastRawSyncRef.current.teacherStudents) {
        lastRawSyncRef.current.teacherStudents = savedTeacherStudents;
        const parsed = parseArrayFromRaw<any>(savedTeacherStudents);
        if (parsed.length > 0) {
          setTeacherStudents((prev) => mergeReactArrayNonDestructive(prev, parsed, 'students'));
        } else if (savedTeacherStudents.trim() === '[]') {
          setTeacherStudents((prev) => (prev.length === 0 ? parsed : prev));
        }
      }
    };

    const bumpMiniPautas = () => {
      try {
        lastRawSyncRef.current.miniPautas = localStorage.getItem('sigre_teacher_mini_pautas_v5_blank');
        lastRawSyncRef.current.directorStudents = localStorage.getItem('ucore_director_students');
      } catch {}
      setMiniPautaSyncTick((v) => v + 1);
    };

    const scheduleCoalescedSync = (includeMiniPautas = true) => {
      if (syncTimer) clearTimeout(syncTimer);
      syncTimer = setTimeout(() => {
        syncTimer = null;
        React.startTransition(() => {
          if (includeMiniPautas) {
            let mpChanged = false;
            try {
              const rawMp = localStorage.getItem('sigre_teacher_mini_pautas_v5_blank');
              const rawDirStu = localStorage.getItem('ucore_director_students');
              if (
                rawMp !== lastRawSyncRef.current.miniPautas ||
                rawDirStu !== lastRawSyncRef.current.directorStudents
              ) {
                lastRawSyncRef.current.miniPautas = rawMp;
                lastRawSyncRef.current.directorStudents = rawDirStu;
                mpChanged = true;
              }
            } catch {
              mpChanged = true;
            }
            if (mpChanged) {
              setMiniPautaSyncTick((v) => v + 1);
            }
          }
          runSyncNow();
        });
      }, 48);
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
        scheduleCoalescedSync(true);
      }
    };

    const hasLocalSchoolsBoot = Boolean(
      lastRawSyncRef.current.schools &&
      lastRawSyncRef.current.schools.trim().length > 2 &&
      lastRawSyncRef.current.schools.trim() !== '[]'
    );

    // Se localStorage estiver vazio (ex.: primeira aba ou limpeza de quota), hidrata imediatamente do IndexedDB (~2ms)
    // para que o ecrã mostre logo os últimos dados gravados em cache antes de consultar a rede.
    const hydrateCoreFromIndexedDbIfEmpty = async () => {
      const checkEmpty = (raw: string | null | undefined) => !raw || raw.trim().length <= 2 || raw.trim() === '[]';
      try {
        if (checkEmpty(localStorage.getItem('ucore_admin_schools'))) {
          const cachedSchools = await getLatestSwrTableSnapshot<AdminSchool>('schools');
          if (Array.isArray(cachedSchools) && cachedSchools.length > 0) {
            const clean = deduplicateSchoolsCanonical(cachedSchools.filter((s) => s && !isModeloCentralSchool(s.name)));
            if (clean.length > 0) {
              try {
                const json = JSON.stringify(clean);
                lastRawSyncRef.current.schools = json;
                localStorage.setItem('ucore_admin_schools', json);
              } catch {}
              React.startTransition(() => setAdminSchools((prev) => (prev.length > 0 ? prev : clean)));
            }
          }
        }
        if (checkEmpty(localStorage.getItem('ucore_admin_teachers'))) {
          const cachedTeachers = await getLatestSwrTableSnapshot<AdminTeacher>('teachers');
          if (Array.isArray(cachedTeachers) && cachedTeachers.length > 0) {
            const clean = cachedTeachers.filter((t) => t && !isModeloCentralSchool(t.schoolName));
            if (clean.length > 0) {
              try {
                const json = JSON.stringify(clean);
                lastRawSyncRef.current.teachers = json;
                localStorage.setItem('ucore_admin_teachers', json);
              } catch {}
              React.startTransition(() => setAdminTeachers((prev) => (prev.length > 0 ? prev : clean)));
            }
          }
        }
        if (checkEmpty(localStorage.getItem('ucore_admin_students'))) {
          const cachedStudents = await getLatestSwrTableSnapshot<AdminStudent>('students');
          if (Array.isArray(cachedStudents) && cachedStudents.length > 0) {
            const clean = cachedStudents.filter(
              (st) => st && !isBannedSchoolOrEntity(st) && !isModeloCentralSchool(st.schoolName)
            );
            if (clean.length > 0) {
              try {
                const json = JSON.stringify(clean);
                lastRawSyncRef.current.students = json;
                localStorage.setItem('ucore_admin_students', json);
              } catch {}
              React.startTransition(() => setAdminStudents((prev) => (prev.length > 0 ? prev : clean)));
            }
          }
        }
        if (checkEmpty(localStorage.getItem('ucore_admin_directors'))) {
          const cachedDirectors = await getLatestSwrTableSnapshot<AdminDirector>('directors');
          if (Array.isArray(cachedDirectors) && cachedDirectors.length > 0) {
            const clean = cachedDirectors.filter((d) => d && !isModeloCentralSchool(d.schoolName));
            if (clean.length > 0) {
              try {
                const json = JSON.stringify(clean);
                lastRawSyncRef.current.directors = json;
                localStorage.setItem('ucore_admin_directors', json);
              } catch {}
              React.startTransition(() => setAdminDirectors((prev) => (prev.length > 0 ? prev : clean)));
            }
          }
        }
      } catch {}
    };
    void hydrateCoreFromIndexedDbIfEmpty();

    const shouldSkipExpressSchoolsBoot =
      (isSupabaseConfigured() && hasLocalSchoolsBoot) ||
      (hasLocalSchoolsBoot && isSyncReceiptFresh('schools', 'all'));
    if (isExpressApiAvailable() && !shouldSkipExpressSchoolsBoot) {
      const bootSchoolsSync = hasLocalSchoolsBoot
        ? syncSchoolsFromServer({ force: false })
        : syncSchoolsFromServer({ force: true });
      bootSchoolsSync
        .then((syncedSchools) => {
          isInitialSyncCompleteRef.current = true;
          if (Array.isArray(syncedSchools) && syncedSchools.length > 0) {
            React.startTransition(() =>
              setAdminSchools((prev) => {
                const merged = deduplicateSchoolsCanonical([...prev, ...syncedSchools]);
                lastRawSyncRef.current.schools = JSON.stringify(merged);
                return merged;
              })
            );
          }
          React.startTransition(() => runSyncNow());
        })
        .catch(() => {
          isInitialSyncCompleteRef.current = true;
        });
    } else {
      isInitialSyncCompleteRef.current = true;
    }

    // Quota Shield: Only hydrate schools from Firestore on startup if local cache is empty
    // Classe 1 (Catálogo): só consulta escolas no arranque se não houver cache local ou se o recibo leve UID expirou (30 min).
    const shouldHydrateSchoolsFromFirestore = (() => {
      try {
        if (hasLocalSchoolsBoot && isSyncReceiptFresh('schools', 'all')) {
          return false;
        }
        return true;
      } catch {
        return true;
      }
    })();

    if (shouldHydrateSchoolsFromFirestore) {
      fetchSchoolsFromFirestore()
        .then((cloudSchools) => {
          if (Array.isArray(cloudSchools) && cloudSchools.length > 0) {
            const cursorIso = extractMaxUpdatedAtIso(cloudSchools as any[]) || new Date().toISOString();
            recordSyncReceipt('schools', {
              scopeId: 'all',
              cursorUpdatedAt: cursorIso,
              etag: computeCollectionReceiptEtag(cloudSchools as any[], cursorIso),
              count: cloudSchools.length,
            });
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
          } else {
            const rawLocalSchools = localStorage.getItem('ucore_admin_schools');
            const hasLocalSchools = Boolean(rawLocalSchools && rawLocalSchools.length > 2 && rawLocalSchools.trim() !== '[]');
            if (!hasLocalSchools) {
              void ensureAdminDataSeedLoaded().then(() => {
                if (initialAdminSchools.length > 0) {
                  setAdminSchools((prev) => (prev.length > 0 ? prev : deduplicateSchoolsCanonical(initialAdminSchools)));
                }
              });
            }
          }
        })
        .catch(() => {});
    }

    // Automatic non-destructive recovery from Express server store ONLY when authenticated,
    // once per session, and strictly for missing core collections (prevents downloading ~2MB on every mobile reload).
    let backupHydrationTimer: ReturnType<typeof setTimeout> | null = null;
    if (isExpressApiAvailable() && isPersistentSessionValid()) {
      const alreadyHydratedThisSession = sessionStorage.getItem('sigre_express_hydrated_v1') === '1';
      if (!alreadyHydratedThisSession) {
        const missingCollections: string[] = [];
        const coreCollectionMap: Array<[string, string]> = [
          ['ucore_admin_schools', 'schools'],
          ['ucore_admin_teachers', 'teachers'],
          ['ucore_admin_students', 'students'],
        ];
        for (const [storageKey, colName] of coreCollectionMap) {
          try {
            const raw = localStorage.getItem(storageKey);
            if (!raw || raw.length < 10) {
              missingCollections.push(colName);
            }
          } catch {
            missingCollections.push(colName);
          }
        }

        if (missingCollections.length > 0) {
          backupHydrationTimer = setTimeout(() => {
            try {
              sessionStorage.setItem('sigre_express_hydrated_v1', '1');
            } catch {}
            hydrateAllFromExpressBackup(missingCollections)
              .then((res) => {
                if (res?.ok) {
                  if (Array.isArray(res.schools) && res.schools.length > 0) {
                    setAdminSchools((prev) => {
                      const merged = deduplicateSchoolsCanonical([...prev, ...res.schools!]);
                      lastRawSyncRef.current.schools = JSON.stringify(merged);
                      return merged;
                    });
                  }
                  runSyncNow();
                }
              })
              .catch((err) => console.error('[App] Falha ao hidratar backup:', err));
          }, 1200);
        }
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
    const unsubBroadcast = subscribeSigreBroadcast((ev) => {
      const msgType = ev?.data?.type;
      if (
        msgType === 'TEACHER_ASSIGNMENTS_UPDATED' ||
        msgType === 'CARGO_UPDATED' ||
        msgType === 'SCHOOLS_UPDATED'
      ) {
        scheduleCoalescedSync(true);
      } else if (msgType === 'MINI_PAUTAS_UPDATED') {
        bumpMiniPautas();
      }
    });
    return () => {
      if (backupHydrationTimer) clearTimeout(backupHydrationTimer);
      if (syncTimer) clearTimeout(syncTimer);
      window.removeEventListener('sigre-data-synced', handleSync);
      window.removeEventListener('sigre-minipautas-updated', bumpMiniPautas);
      window.removeEventListener('ucore-teachers-updated', handleStudentsOrMiniPautas);
      window.removeEventListener('ucore-schools-updated', handleStudentsOrMiniPautas);
      window.removeEventListener('sigre-user-cargo-updated', handleStudentsOrMiniPautas);
      window.removeEventListener('ucore-auth-changed', handleStudentsOrMiniPautas);
      window.removeEventListener('ucore-students-updated', handleStudentsOrMiniPautas);
      window.removeEventListener('storage', handleStorageSync);
      unsubBroadcast();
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
    if (!hydratedPersistKeysRef.current.has('ucore_teacher_students')) {
      hydratedPersistKeysRef.current.add('ucore_teacher_students');
      return;
    }
    return scheduleIdleLocalStorageWrite(
      'ucore_teacher_students',
      () => teacherStudents,
      (json) => {
        lastRawSyncRef.current.teacherStudents = json;
      },
      900
    );
  }, [teacherStudents]);

  useEffect(() => {
    if (!hydratedPersistKeysRef.current.has('ucore_teacher_profile')) {
      hydratedPersistKeysRef.current.add('ucore_teacher_profile');
      return;
    }
    return scheduleIdleLocalStorageWrite(
      'ucore_teacher_profile',
      () => teacherProfile,
      undefined,
      600
    );
  }, [teacherProfile]);

  // Restore active user if session is still within the 2-hour idle window; otherwise open on PublicLandingPage
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(() => {
    try {
      if (!isPersistentSessionValid()) {
        if (isSessionExpiredByIdle()) {
          clearPersistentSession();
        }
        return null;
      }
      const saved = localStorage.getItem('ucore_active_user');
      if (!saved) return null;
      const parsedUser: UserAccount = JSON.parse(saved);
      if (
        parsedUser &&
        (String(parsedUser.role || '').toLowerCase() === 'aluno' ||
          isAccountDeleted(parsedUser.id, parsedUser.email, parsedUser.biNumber))
      ) {
        clearPersistentSession();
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
        touchPersistentSession();
        return normalizedParsed;
      }
      return null;
    } catch {
      return null;
    }
  });

  const currentUserRef = useRef<UserAccount | null>(currentUser);
  currentUserRef.current = currentUser;

  // Guardrail 2: sincroniza o namespace de cache/rascunhos pelo UID activo (fallback 'guest') sem tocar no Firebase Auth
  useEffect(() => {
    const uid =
      (currentUser as any)?.uid ||
      (currentUser as any)?.firebaseUid ||
      currentUser?.id ||
      currentUser?.email ||
      null;
    setActiveCacheUid(uid);
  }, [currentUser?.id, currentUser?.email]);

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

  // Deferred one-time idle cleanup to purge banned student std-1794515948755 without blocking initial mobile render
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled) return;
      try {
        if (sessionStorage.getItem('sigre_banned_std_purged_v1') === '1') return;
        sessionStorage.setItem('sigre_banned_std_purged_v1', '1');
        [
          'ucore_admin_students',
          'ucore_registered_students_v2',
          'ucore_director_students',
          'ucore_teacher_students',
        ].forEach((key) => {
          const raw = localStorage.getItem(key);
          if (!raw || !raw.includes('std-1794515948755')) return;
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
          prev.some((st) => !st || st.id === 'std-1794515948755' || isBannedSchoolOrEntity(st))
            ? prev.filter((st) => st && st.id !== 'std-1794515948755' && !isBannedSchoolOrEntity(st))
            : prev
        );
        deleteStudentFromFirestore('std-1794515948755').catch(() => {});
      } catch {}
    }, 2200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  // Immediately terminate active session if revoked/invalidated OR auto-promote if approved on another device
  useEffect(() => {
    const checkActiveAccountStatus = () => {
      const user = currentUserRef.current;
      if (!user) return;
      const emailLow = (user.email || '').trim().toLowerCase();
      if (String(user.role || '').toLowerCase() === 'aluno') {
        setCurrentUser(null);
        setCurrentPage('home');
        setCurrentView('home');
        clearPersistentSession();
        return;
      }
      if (emailLow === 'dmedoquessua@gmail.com') {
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
        clearPersistentSession();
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
        clearPersistentSession();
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

    let lastStatusUsersRaw: string | null = null;
    let lastStatusAppsRaw: string | null = null;
    let statusCheckTimer: ReturnType<typeof setTimeout> | null = null;
    try {
      lastStatusUsersRaw = localStorage.getItem('ucore_registered_users');
      lastStatusAppsRaw = localStorage.getItem('ucore_pending_applications');
    } catch {}

    const handleSyncedStatusCheck = () => {
      if (statusCheckTimer) clearTimeout(statusCheckTimer);
      statusCheckTimer = setTimeout(() => {
        statusCheckTimer = null;
        try {
          const nextUsers = localStorage.getItem('ucore_registered_users');
          const nextApps = localStorage.getItem('ucore_pending_applications');
          if (nextUsers === lastStatusUsersRaw && nextApps === lastStatusAppsRaw) {
            return;
          }
          lastStatusUsersRaw = nextUsers;
          lastStatusAppsRaw = nextApps;
        } catch {}
        checkActiveAccountStatus();
      }, 250);
    };

    const handleCargoStorage = (e: StorageEvent) => {
      if (e.key === 'ucore_active_user' || e.key === 'ucore_registered_users' || e.key === 'ucore_pending_applications') {
        handleSyncedStatusCheck();
      }
    };

    checkActiveAccountStatus();
    window.addEventListener('sigre-account-revoked', checkActiveAccountStatus);
    window.addEventListener('sigre-data-synced', handleSyncedStatusCheck);
    window.addEventListener('sigre-user-cargo-updated', handleCargoEvent);
    window.addEventListener('storage', handleCargoStorage);
    return () => {
      if (statusCheckTimer) clearTimeout(statusCheckTimer);
      window.removeEventListener('sigre-account-revoked', checkActiveAccountStatus);
      window.removeEventListener('sigre-data-synced', handleSyncedStatusCheck);
      window.removeEventListener('sigre-user-cargo-updated', handleCargoEvent);
      window.removeEventListener('storage', handleCargoStorage);
    };
  }, [currentUser?.id, currentUser?.email, currentUser?.biNumber, currentUser?.status]);

  const [firestoreReinitTick, setFirestoreReinitTick] = useState(0);
  const lastAuthReinitUidRef = useRef<string | null>(
    currentUser?.id ? String(currentUser.id) : null
  );

  useEffect(() => {
    const handleFirestoreReinit = () => {
      clearReadErrorBackoff();
      resetRealtimeSyncScopeCache();
      setFirestoreReinitTick((t) => t + 1);
    };
    const handleSigreSessionReady = (ev: Event) => {
      const detailUid = String(
        (ev as CustomEvent)?.detail?.uid || currentUserRef.current?.id || ''
      ).trim();
      clearReadErrorBackoff();
      // Só reinicializar subscrições se ainda não havia utilizador activo ou se o utilizador mudou;
      // renovações silenciosas do mesmo utilizador NÃO devem derrubar subscrições quentes nem causar piscar de dados!
      if (!lastAuthReinitUidRef.current || (detailUid && lastAuthReinitUidRef.current !== detailUid)) {
        lastAuthReinitUidRef.current = detailUid || lastAuthReinitUidRef.current;
        resetRealtimeSyncScopeCache();
        setFirestoreReinitTick((t) => t + 1);
      }
      if (currentUserRef.current?.status === 'ativo') {
        void flushSigrePendingOutbox().catch(() => undefined);
        void refreshDashboardStatsFromServerCounts(true).catch(() => undefined);
      }
    };
    const handleFirebaseAuthChanged = (ev: Event) => {
      const uid = String((ev as CustomEvent)?.detail?.uid || '').trim();
      if (!uid) {
        lastAuthReinitUidRef.current = null;
        return;
      }
      if (isExpressApiAvailable()) {
        void exchangeFirebaseTokenForSigreSession().catch(() => undefined);
      }
      clearReadErrorBackoff();
      // Evitar derrubar subscrições activas quando o Firebase renova o token em segundo plano para o mesmo UID
      if (lastAuthReinitUidRef.current !== uid) {
        lastAuthReinitUidRef.current = uid;
        resetRealtimeSyncScopeCache();
        setFirestoreReinitTick((t) => t + 1);
      }
    };
    window.addEventListener('sigre-firestore-reinitialized', handleFirestoreReinit);
    window.addEventListener('sigre-supabase-ready', handleFirestoreReinit);
    window.addEventListener('sigre-auth-session-ready', handleSigreSessionReady);
    window.addEventListener('sigre-firebase-auth-changed', handleFirebaseAuthChanged);
    return () => {
      window.removeEventListener('sigre-firestore-reinitialized', handleFirestoreReinit);
      window.removeEventListener('sigre-supabase-ready', handleFirestoreReinit);
      window.removeEventListener('sigre-auth-session-ready', handleSigreSessionReady);
      window.removeEventListener('sigre-firebase-auth-changed', handleFirebaseAuthChanged);
    };
  }, []);

  // Cross-device real-time Supabase subscription to the active user's account/cargo document
  useEffect(() => {
    if (!currentUser || currentUser.status !== 'ativo') return;
    const emailLow = String(currentUser.email || '').trim().toLowerCase();
    if (emailLow === 'dmedoquessua@gmail.com') return;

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

    const canonicalUserKey = currentUser.id || emailLow;
    if (!canonicalUserKey) return;
    const unsubUserStatus = subscribeToSingleUserStatus(canonicalUserKey, handleFirestoreUserDoc);
    return () => {
      try {
        unsubUserStatus();
      } catch {}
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

  const readAutoSyncForRole = (roleKey: string): boolean => {
    try {
      const saved = localStorage.getItem('ucore_session_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.[roleKey]?.settings && typeof parsed[roleKey].settings.autoSync === 'boolean') {
          return parsed[roleKey].settings.autoSync;
        }
      }
    } catch {
      // fallback to enabled
    }
    return true;
  };

  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(() =>
    readAutoSyncForRole(activeRole)
  );

  useEffect(() => {
    setAutoSyncEnabled(readAutoSyncForRole(activeRole));
  }, [activeRole]);

  // View-scoped, role-scoped & session-gated real-time Firestore listeners (Rules 1-5):
  // Attaches ONLY listeners needed for the current view/role + single-doc stats/dashboard,
  // Session-level Firestore listeners (dashboard stats, applications, quick requests)
  // Session-level lightweight stats hydration via cached HEAD counts (zero dedicated Realtime channel on stats/dashboard)
  useEffect(() => {
    if (!currentUser || currentUser.status !== 'ativo') {
      resetRealtimeSyncScopeCache();
      return;
    }
    let cancelled = false;
    void refreshDashboardStatsFromServerCounts(false)
      .then((stats) => {
        if (!cancelled && stats) {
          setDashboardStats(stats);
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      resetRealtimeSyncScopeCache();
    };
  }, [currentUser?.id, currentUser?.role, currentUser?.status, firestoreReinitTick]);

  // Lazy-loaded module listeners: deferred 120ms so Frame 1 paints the page before Supabase Realtime attaches
  useEffect(() => {
    if (!currentUser || currentUser.status !== 'ativo') return;
    const viewLow = String(currentView || '').toLowerCase();
    const cleanups: Array<() => void> = [];
    let cancelled = false;

    const timer = setTimeout(() => {
      if (cancelled) return;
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
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      cleanups.forEach((fn) => {
        try {
          fn();
        } catch {}
      });
    };
  }, [currentUser?.id, currentUser?.role, currentUser?.status, currentView, firestoreReinitTick]);

  // View-scoped Supabase listener — deferred after navigation paint settles so page switch never stutters
  useEffect(() => {
    if (!currentUser || currentUser.status !== 'ativo' || !autoSyncEnabled) return;
    let cancelled = false;

    const runViewSync = () => {
      if (cancelled) return;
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
    };

    // Deixa a nova página montar, pintar e responder a cliques antes de sincronizar em segundo plano
    let idleId: number | null = null;
    let syncDelayTimer: ReturnType<typeof setTimeout> | null = null;
    const ric =
      typeof window !== 'undefined'
        ? ((window as any).requestIdleCallback as
            | ((cb: () => void, opts?: { timeout?: number }) => number)
            | undefined)
        : undefined;
    if (typeof ric === 'function') {
      idleId = ric(() => {
        runViewSync();
      }, { timeout: 320 });
    } else {
      syncDelayTimer = setTimeout(() => {
        runViewSync();
      }, 220);
    }

    return () => {
      cancelled = true;
      if (idleId !== null && typeof window !== 'undefined' && typeof (window as any).cancelIdleCallback === 'function') {
        (window as any).cancelIdleCallback(idleId);
      }
      if (syncDelayTimer !== null) clearTimeout(syncDelayTimer);
    };
  }, [currentUser?.id, currentUser?.role, currentUser?.status, currentUser?.schoolId, currentUser?.schoolName, currentView, activeRole, firestoreReinitTick, autoSyncEnabled]);

  // Prefetching em massa no arranque removido: as rotas principais são carregadas estaticamente sem saturar CPU/rede.

  // Canal global cirúrgico Supabase Realtime (`sigre-sync`) + contadores leves (head: true) + fallback 180s
  const globalRealtimeRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const currentViewRef = useRef<string>(currentView);
  useEffect(() => {
    currentViewRef.current = currentView;
  }, [currentView]);
  const lastRealtimeEventIsoRef = useRef<string>(new Date().toISOString());
  const lastReconnectSyncAtRef = useRef<number>(0);

  useEffect(() => {
    if (!currentUser || currentUser.status !== 'ativo' || !autoSyncEnabled) return;

    let cancelled = false;
    let isRefreshingCounts = false;

    // Atualiza APENAS contadores exatos (.select('*', { count: 'exact', head: true })) — ZERO linhas transferidas!
    const refreshLightweightCounts = async (reason: string, force: boolean = false) => {
      if (cancelled || isRefreshingCounts) return;
      isRefreshingCounts = true;
      try {
        const stats = await refreshDashboardStatsFromServerCounts(force);
        if (!cancelled && stats) {
          setDashboardStats(stats);
        }
      } catch (err) {
        console.warn(`[App] Atualização leve de contadores (${reason}) falhou:`, err);
      } finally {
        isRefreshingCounts = false;
      }
    };

    const scheduleLightweightCountsRefresh = (reason: string, delayMs: number = 3_000) => {
      if (globalRealtimeRefreshTimerRef.current) {
        clearTimeout(globalRealtimeRefreshTimerRef.current);
      }
      globalRealtimeRefreshTimerRef.current = setTimeout(() => {
        if (!cancelled) {
          void refreshLightweightCounts(reason, false);
        }
      }, delayMs);
    };

    // 1. Dispara o escoamento da fila pendente, contadores leves e aquecimento sob demanda (>= 10 min cooldown)
    let stopKeepAlive: (() => void) | null = startSupabaseKeepAlive(600_000);
    const startupCountTimer = setTimeout(() => {
      if (cancelled) return;
      void Promise.all([
        rescuePendingOfflineQueueToSupabase().catch(() => undefined),
        refreshLightweightCounts('startup-head-counts'),
      ]);
    }, 0);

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

    const normalizeIncomingRealtimeRow = (table: string, row: any): any => {
      if (!row || typeof row !== 'object') return row;
      if (table === 'students') {
        const name = row.name || row.nomeCompleto || row.registrationData?.nomeCompleto || '';
        const gradeClass = row.gradeClass || row.classe || row.classeEtapaModulo || row.registrationData?.classe || '';
        const schoolName = row.schoolName || row.escola || row.nomeEscola || row.registrationData?.escola || '';
        const guardianName = row.guardianName || row.encarregado || row.registrationData?.encarregado || '';
        const gender = row.gender || row.genero || row.registrationData?.genero || 'F';
        return {
          ...row,
          ...(name ? { name, nomeCompleto: row.nomeCompleto || name } : {}),
          ...(gradeClass ? { gradeClass, classe: row.classe || gradeClass } : {}),
          ...(schoolName ? { schoolName, escola: row.escola || schoolName } : {}),
          ...(guardianName ? { guardianName, encarregado: row.encarregado || guardianName } : {}),
          gender,
        };
      }
      if (table === 'teachers') {
        const name = row.name || row.nomeCompleto || row.registrationData?.nomeCompleto || '';
        const schoolName = row.schoolName || row.nomeEscola || row.registrationData?.nomeEscola || '';
        const schoolId = row.schoolId || row.escolaId || row.registrationData?.escolaId;
        return {
          ...row,
          ...(name ? { name, nomeCompleto: row.nomeCompleto || name } : {}),
          ...(schoolName ? { schoolName, nomeEscola: row.nomeEscola || schoolName } : {}),
          ...(schoolId ? { schoolId, escolaId: row.escolaId || schoolId } : {}),
        };
      }
      if (table === 'directors') {
        const name = row.name || row.nomeCompleto || row.registrationData?.nomeCompleto || '';
        const schoolName = row.schoolName || row.nomeEscola || row.registrationData?.nomeEscola || '';
        return {
          ...row,
          ...(name ? { name, nomeCompleto: row.nomeCompleto || name } : {}),
          ...(schoolName ? { schoolName, nomeEscola: row.nomeEscola || schoolName } : {}),
        };
      }
      return row;
    };

    const TABLE_LOCAL_STORAGE_MIRRORS: Record<string, string[]> = {
      schools: ['ucore_admin_schools', 'ucore_registered_schools_v1'],
      teachers: ['ucore_admin_teachers', 'ucore_registered_teachers_v2', 'ucore_director_teachers_v1'],
      students: ['ucore_admin_students', 'ucore_registered_students_v2', 'ucore_director_students'],
      directors: ['ucore_admin_directors', 'ucore_registered_directors_v2'],
      dme_staff: ['ucore_dme_staff_list'],
      staff: ['ucore_registered_staff_v1'],
      users: ['ucore_registered_users'],
      applications: ['ucore_pending_applications'],
      quick_requests: ['sigre_quick_services_local_cache'],
      efectividade: ['sigre_cadastramento_efectividade_v2'],
      declaracao_servico: ['sigre_declaracao_servico_v1'],
      rooms: ['sigre_real_rooms_v1', 'ucore_director_rooms', 'sigre_director_rooms'],
      classes: ['ucore_director_classes'],
      turmas: ['sigre_real_turmas_v1', 'sigre_turmas_cache_v1', 'ucore_director_classes'],
      grades: ['sigre_teacher_mini_pautas_v5_blank'],
      mini_pautas_trimestrais: ['sigre_minipauta_workflow_v1'],
      notificacoes_operacionais: ['sigre_operational_notifications_v1'],
      announcements: ['ucore_school_announcements_v1'],
      guias_ferias: ['sigre_guias_ferias_records_v1'],
      guias_colocacao: ['sigre_guias_colocacao_records_v1'],
      fichas_avaliacao: ['sigre_fichas_avaliacao_records_v1'],
      cadastro_docente: ['cadastro-docente-registos'],
      student_attendance: ['ucore_student_attendance_records_v2'],
      teacher_attendance: ['ucore_teacher_attendance_records_v2'],
      attendance_notes: ['ucore_attendance_diary_notes'],
      chat_messages: ['ucore_chat_messages'],
      chat_channels: ['ucore_chat_channels_v3'],
    };

    const INIT_WHEN_EMPTY_TABLES = new Set([
      'notificacoes_operacionais',
      'mini_pautas_trimestrais',
      'announcements',
      'chat_messages',
      'chat_channels',
      'attendance',
      'student_attendance',
      'teacher_attendance',
      'attendance_notes',
    ]);

    let syncDispatchTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleMirrorEventDispatch = (eventName: string, detail?: any) => {
      if (eventName === 'sigre-data-synced') {
        if (syncDispatchTimer) clearTimeout(syncDispatchTimer);
        syncDispatchTimer = setTimeout(() => {
          syncDispatchTimer = null;
          if (!cancelled) window.dispatchEvent(new CustomEvent('sigre-data-synced', detail ? { detail } : undefined));
        }, 16);
      } else {
        window.dispatchEvent(new CustomEvent(eventName, detail ? { detail } : undefined));
      }
    };

    const patchLocalStorageMirrorSurgically = (
      table: string,
      eventType: string,
      row?: any,
      oldRow?: any
    ) => {
      const keys =
        table === 'attendance'
          ? [
              row?.attendanceKind === 'teacher' || row?.teacherId || oldRow?.teacherId
                ? 'ucore_teacher_attendance_records_v2'
                : 'ucore_student_attendance_records_v2',
            ]
          : TABLE_LOCAL_STORAGE_MIRRORS[table];
      if (!keys || typeof localStorage === 'undefined') return;
      const prevFlag = Boolean((window as any).__SIGRE_APPLYING_SERVER_STATE);
      (window as any).__SIGRE_APPLYING_SERVER_STATE = true;
      try {
        const normalizedRow = row ? normalizeIncomingRealtimeRow(table, row) : undefined;
        let wroteAny = false;
        for (const key of keys) {
          const raw = localStorage.getItem(key);
          if (!raw && !INIT_WHEN_EMPTY_TABLES.has(table)) continue;
          const parsed = raw ? JSON.parse(raw) : [];
          if (!Array.isArray(parsed)) continue;
          let next: any[] | null = null;
          if ((eventType === 'INSERT' || eventType === 'UPDATE' || eventType === 'UPSERT') && normalizedRow?.id) {
            next = upsertById(parsed, normalizedRow);
          } else if (eventType === 'DELETE' && oldRow?.id) {
            const delId = String(oldRow.id);
            const filtered = parsed.filter((item: any) => String(item?.id || '') !== delId);
            if (filtered.length !== parsed.length) next = filtered;
          }
          if (next) {
            localStorage.setItem(key, JSON.stringify(next));
            wroteAny = true;
          }
        }
        if (!wroteAny && !normalizedRow?.id && !oldRow?.id && (eventType === 'INSERT' || eventType === 'UPDATE' || eventType === 'DELETE')) {
          notifySyncReceiptRealtimeEvent(table, { appliedLocally: false });
        }
        if (table === 'grades' || table === 'mini_pautas_trimestrais' || table === 'mini_pautas_disciplinas') {
          scheduleMirrorEventDispatch('sigre-minipautas-updated', normalizedRow);
          scheduleMirrorEventDispatch('sigre-minipauta-workflow-updated', normalizedRow);
        } else if (table === 'pautas_finais') {
          scheduleMirrorEventDispatch('sigre-minipautas-updated');
          scheduleMirrorEventDispatch('sigre-pautas-finais-updated', { record: normalizedRow });
        } else if (table === 'notificacoes_operacionais') {
          scheduleMirrorEventDispatch('sigre-operational-notifications-updated', normalizedRow);
          if (eventType === 'INSERT' && normalizedRow) {
            scheduleMirrorEventDispatch('sigre-push-notification', normalizedRow);
          }
        } else if (table === 'turmas' || table === 'rooms' || table === 'classes' || table === 'periodos') {
          scheduleMirrorEventDispatch('sigre-school-structure-updated', { table });
          scheduleMirrorEventDispatch('sigre-structure-updated', { table });
        } else if (table === 'applications') {
          scheduleMirrorEventDispatch('ucore_applications_updated');
        } else if (table === 'teachers') {
          scheduleMirrorEventDispatch('ucore-teachers-updated');
        } else if (table === 'students') {
          scheduleMirrorEventDispatch('ucore-students-updated');
        } else if (table === 'users') {
          scheduleMirrorEventDispatch('sigre-users-updated');
        } else if (table === 'efectividade') {
          scheduleMirrorEventDispatch('sigre-efectividade-updated');
        } else if (table === 'declaracao_servico') {
          scheduleMirrorEventDispatch('sigre-declaracao-servico-updated');
        } else if (table === 'attendance' || table === 'student_attendance' || table === 'teacher_attendance') {
          scheduleMirrorEventDispatch('sigre-attendance-updated', { table });
        } else if (table === 'attendance_notes') {
          scheduleMirrorEventDispatch('sigre-absence-reports-updated', normalizedRow);
        } else if (table === 'announcements' || table === 'announcement_receipts') {
          scheduleMirrorEventDispatch('sigre-announcements-updated', normalizedRow);
        }
        scheduleMirrorEventDispatch('sigre-data-synced');
      } catch {
        // Ignora erro de JSON/quota no espelho secundário
      } finally {
        (window as any).__SIGRE_APPLYING_SERVER_STATE = prevFlag;
      }
    };

    const resolveActiveViewReconnectTables = (viewName: string): string[] => {
      const v = String(viewName || '').toLowerCase();
      if (v.includes('presenca') || v.includes('attendance') || v.includes('ponto')) {
        return ['attendance', 'teachers', 'students'];
      }
      if (v.includes('student') || v.includes('aluno') || v.includes('matricula') || v.includes('lista')) {
        return ['students', 'turmas'];
      }
      if (v.includes('teacher') || v.includes('professor') || v.includes('docente') || v.includes('efectiv')) {
        return ['teachers', 'efectividade'];
      }
      if (v.includes('school') || v.includes('escola') || v.includes('director') || v.includes('diretor')) {
        return ['schools', 'directors'];
      }
      if (v.includes('aprovac') || v.includes('approval') || v.includes('inscric')) {
        return ['applications', 'users'];
      }
      if (v.includes('servico') || v.includes('quick') || v.includes('declarac')) {
        return ['quick_requests', 'declaracao_servico'];
      }
      if (v.includes('pauta') || v.includes('nota') || v.includes('grade')) {
        return ['grades', 'mini_pautas_trimestrais'];
      }
      return ['schools', 'notificacoes_operacionais'];
    };

    const unsubGlobalRealtime = subscribeSigreGlobalRealtime(
      (payload) => {
        if (cancelled) return;
        const rowUpdatedIso =
          typeof payload.row?.updatedAt === 'string' && Number.isFinite(Date.parse(payload.row.updatedAt))
            ? payload.row.updatedAt
            : new Date().toISOString();
        if (rowUpdatedIso > lastRealtimeEventIsoRef.current) {
          lastRealtimeEventIsoRef.current = rowUpdatedIso;
        }
        if (payload.table === 'tombstones' && payload.row?.col && payload.row?.entityId) {
          addEntityTombstone(String(payload.row.col), String(payload.row.entityId), true);
          notifySyncReceiptRealtimeEvent(String(payload.row.col), {
            updatedAtIso: rowUpdatedIso,
            appliedLocally: false,
          });
        }

        if ((payload.eventType === 'INSERT' || payload.eventType === 'UPDATE' || payload.eventType === 'UPSERT') && payload.row?.id) {
          const normalizedRow = normalizeIncomingRealtimeRow(payload.table, payload.row) as any;
          if (payload.table === 'schools') {
            setAdminSchools((prev) => upsertById(prev, normalizedRow));
          } else if (payload.table === 'teachers') {
            setAdminTeachers((prev) => upsertById(prev, normalizedRow));
          } else if (payload.table === 'students') {
            setAdminStudents((prev) => upsertById(prev, normalizedRow));
          } else if (payload.table === 'directors') {
            setAdminDirectors((prev) => upsertById(prev, normalizedRow));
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

        const affectedId = String(payload.row?.id || payload.oldRow?.id || '');
        const isSelfEcho = Boolean(affectedId && wasEntityRecentlyCloudSynced(payload.table, affectedId));
        const COUNT_AFFECTING_INSERT_DELETE = new Set([
          'schools',
          'teachers',
          'students',
          'directors',
          'applications',
          'quick_requests',
          'staff',
          'users',
          'efectividade',
          'declaracao_servico',
        ]);
        const COUNT_AFFECTING_UPDATE_STATUS = new Set(['applications', 'quick_requests']);
        const shouldRefreshCounts =
          (COUNT_AFFECTING_INSERT_DELETE.has(payload.table) &&
            (payload.eventType === 'INSERT' || payload.eventType === 'DELETE')) ||
          (COUNT_AFFECTING_UPDATE_STATUS.has(payload.table) &&
            (payload.eventType === 'UPDATE' || payload.eventType === 'UPSERT'));

        if (!isSelfEcho) {
          patchLocalStorageMirrorSurgically(payload.table, payload.eventType, payload.row, payload.oldRow);
          // Marca o recibo leve da tabela afectada (ou avança cursor se o delta foi aplicado cirurgicamente)
          const hasPatchableId = Boolean(payload.row?.id || payload.oldRow?.id);
          notifySyncReceiptRealtimeEvent(payload.table, {
            updatedAtIso: rowUpdatedIso,
            appliedLocally: hasPatchableId || Boolean(TABLE_LOCAL_STORAGE_MIRRORS[payload.table]),
          });
          if (shouldRefreshCounts) {
            notifySyncReceiptRealtimeEvent('stats', { appliedLocally: false });
            // Atualiza contadores leves apenas quando uma tabela que altera totais muda (debounce 12s)
            scheduleLightweightCountsRefresh(`realtime:${payload.table}:${payload.eventType}`, 12_000);
          }
        } else if (shouldRefreshCounts) {
          scheduleLightweightCountsRefresh(`realtime-self:${payload.table}:${payload.eventType}`, 15_000);
        }
      },
      {
        onReconnect: () => {
          if (cancelled) return;
          const now = Date.now();
          const RECONNECT_SYNC_COOLDOWN_MS = 45_000;
          if (now - lastReconnectSyncAtRef.current < RECONNECT_SYNC_COOLDOWN_MS) return;
          lastReconnectSyncAtRef.current = now;

          void rescuePendingOfflineQueueToSupabase().catch(() => undefined);
          void flushPendingSyncNow().catch(() => undefined);

          const sinceIso = lastRealtimeEventIsoRef.current || new Date(now - 5 * 60_000).toISOString();
          const activeTables = resolveActiveViewReconnectTables(currentViewRef.current);

          void Promise.all(
            activeTables.map(async (table) => {
              const delta = await fetchIncrementalRowsSince<any>(table, sinceIso, { limit: 100 });
              if (cancelled || !delta.ok) return;
              if (delta.maxUpdatedAtIso && delta.maxUpdatedAtIso > lastRealtimeEventIsoRef.current) {
                lastRealtimeEventIsoRef.current = delta.maxUpdatedAtIso;
              }
              if (delta.maxUpdatedAtIso) {
                recordSyncReceipt(table, {
                  scopeId: 'all',
                  cursorUpdatedAt: delta.maxUpdatedAtIso,
                });
              }
              for (const item of delta.items) {
                if (!item?.id) continue;
                const normalizedRow = normalizeIncomingRealtimeRow(table, item) as any;
                if (table === 'schools') {
                  setAdminSchools((prev) => upsertById(prev, normalizedRow));
                } else if (table === 'teachers') {
                  setAdminTeachers((prev) => upsertById(prev, normalizedRow));
                } else if (table === 'students') {
                  setAdminStudents((prev) => upsertById(prev, normalizedRow));
                } else if (table === 'directors') {
                  setAdminDirectors((prev) => upsertById(prev, normalizedRow));
                }
                patchLocalStorageMirrorSurgically(table, 'UPDATE', normalizedRow);
              }
            })
          ).catch(() => undefined);

          void refreshLightweightCounts('realtime-reconnect', false);
        },
        onBackgroundPoll: () => {
          if (!cancelled) {
            void rescuePendingOfflineQueueToSupabase().catch(() => undefined);
            void refreshLightweightCounts('background-poll', false);
          }
        },
        pollIntervalMs: SUPABASE_FALLBACK_POLL_MS,
      }
    );

    // 3. Revalidação automática inteligente (1 pedido leve de marcas d'água; cooldown 120s)
    // Garante que novos dados chegam automaticamente sem exigir F5 nem clicar em Sincronizar,
    // e sem sobrecarregar Egress/Logs quando nada mudou no servidor.
    const syncDirtyViewTablesFromWatermarks = async () => {
      if (cancelled) return;
      const scopedSchool = currentUser.role !== 'admin' ? currentUser.schoolId : undefined;
      const watermarks = await fetchSigreTableWatermarks(scopedSchool, { force: false }).catch(() => null);
      if (cancelled || !watermarks) return;
      const activeTables = resolveActiveViewReconnectTables(currentViewRef.current);
      const dirtyTables = activeTables.filter((tbl) => {
        const wm = watermarks[tbl];
        if (!wm?.max_updated_at) return false;
        const receipt = getSyncReceipt(tbl, 'all');
        const wmIso = new Date(Date.parse(wm.max_updated_at)).toISOString();
        return !receipt?.cursorUpdatedAt || wmIso > receipt.cursorUpdatedAt;
      });
      if (dirtyTables.length === 0) return;

      await Promise.all(
        dirtyTables.map(async (table) => {
          const receipt = getSyncReceipt(table, 'all');
          const sinceIso = receipt?.cursorUpdatedAt || lastRealtimeEventIsoRef.current;
          if (!sinceIso) return;
          const delta = await fetchIncrementalRowsSince<any>(table, sinceIso, {
            filters: scopedSchool && (table === 'students' || table === 'teachers' || table === 'turmas')
              ? [{ field: 'schoolId', value: scopedSchool }]
              : undefined,
            limit: 150,
          });
          if (cancelled || !delta.ok) return;
          if (delta.maxUpdatedAtIso) {
            recordSyncReceipt(table, {
              scopeId: 'all',
              cursorUpdatedAt: delta.maxUpdatedAtIso,
            });
          }
          for (const item of delta.items) {
            if (!item?.id) continue;
            const normalizedRow = normalizeIncomingRealtimeRow(table, item) as any;
            if (table === 'schools') {
              setAdminSchools((prev) => upsertById(prev, normalizedRow));
            } else if (table === 'teachers') {
              setAdminTeachers((prev) => upsertById(prev, normalizedRow));
            } else if (table === 'students') {
              setAdminStudents((prev) => upsertById(prev, normalizedRow));
            } else if (table === 'directors') {
              setAdminDirectors((prev) => upsertById(prev, normalizedRow));
            }
            patchLocalStorageMirrorSurgically(table, 'UPDATE', normalizedRow);
          }
        })
      ).catch(() => undefined);
    };

    const unsubFocus = attachWindowFocusRevalidation(() => {
      void rescuePendingOfflineQueueToSupabase().catch(() => undefined);
      void flushPendingSyncNow().catch(() => undefined);
      void syncDirtyViewTablesFromWatermarks();
      void refreshLightweightCounts('focus-visibility', false);
    }, 120_000, 400);

    return () => {
      cancelled = true;
      clearTimeout(startupCountTimer);
      if (syncDispatchTimer) {
        clearTimeout(syncDispatchTimer);
        syncDispatchTimer = null;
      }
      if (globalRealtimeRefreshTimerRef.current) {
        clearTimeout(globalRealtimeRefreshTimerRef.current);
        globalRealtimeRefreshTimerRef.current = null;
      }
      unsubGlobalRealtime();
      unsubFocus();
      if (stopKeepAlive) stopKeepAlive();
    };
  }, [currentUser?.id, currentUser?.role, currentUser?.status, currentUser?.schoolId, currentUser?.schoolName, autoSyncEnabled, firestoreReinitTick]);



  // Persist currentView asynchronously after navigation paint so clicks never block on storage I/O
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        if (currentUser) {
          persistSessionView(currentView);
        } else {
          if (sessionStorage.getItem('ucore_session_view') !== null) {
            sessionStorage.removeItem('ucore_session_view');
          }
          if (localStorage.getItem('ucore_session_view') !== null) {
            localStorage.removeItem('ucore_session_view');
          }
        }
      } catch {
        // ignore
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [currentView, currentUser]);

  // 2-hour idle session memory tracker (Web, APK, EXE) — no passwords stored
  const handleLogoutRef = useRef<(customToast?: unknown, options?: { force?: boolean }) => void>(() => {});
  useEffect(() => {
    if (!currentUser) return;

    let lastTouchMs = 0;
    const TOUCH_THROTTLE_MS = 15_000;

    const recordActivity = (force = false) => {
      const now = Date.now();
      if (!force && now - lastTouchMs < TOUCH_THROTTLE_MS) return;
      lastTouchMs = now;
      touchPersistentSession(now);
    };

    const enforceExpiryIfNeeded = () => {
      if (isSessionExpiredByIdle()) {
        handleLogoutRef.current('A sua sessão expirou após 2 horas de inactividade. Inicie sessão novamente.', { force: true });
        return true;
      }
      return false;
    };

    const onActivity = () => {
      recordActivity(false);
    };

    const onPageClose = () => {
      recordActivity(true);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        recordActivity(true);
      } else if (document.visibilityState === 'visible') {
        if (!enforceExpiryIfNeeded()) {
          recordActivity(true);
        }
      }
    };

    recordActivity(true);

    const activityEvents: Array<keyof WindowEventMap> = [
      'pointerdown',
      'keydown',
      'touchstart',
      'scroll',
      'click',
    ];
    for (const evt of activityEvents) {
      window.addEventListener(evt, onActivity, { passive: true });
    }
    window.addEventListener('pagehide', onPageClose);
    window.addEventListener('beforeunload', onPageClose);
    document.addEventListener('visibilitychange', onVisibilityChange);

    const idleCheckTimer = window.setInterval(() => {
      enforceExpiryIfNeeded();
    }, 60_000);

    return () => {
      for (const evt of activityEvents) {
        window.removeEventListener(evt, onActivity);
      }
      window.removeEventListener('pagehide', onPageClose);
      window.removeEventListener('beforeunload', onPageClose);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.clearInterval(idleCheckTimer);
    };
  }, [currentUser?.id]);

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

  // Strictly use teachers registered in the unified system dataset — computed ONLY when rendering Home to save CPU on inner pages
  const schoolMembers: SchoolMember[] = useMemo(() => {
    if (currentView !== 'home' || !currentUser) return [];

    const isScopedRole =
      (currentUser && currentUser.role !== 'admin') ||
      activeRole === 'diretor' ||
      activeRole === 'professor';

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

    let registeredUsers: UserAccount[] = [];
    try {
      const rawUsers = localStorage.getItem('ucore_registered_users');
      const parsed = rawUsers ? JSON.parse(rawUsers) : [];
      if (Array.isArray(parsed)) registeredUsers = parsed;
    } catch {
      registeredUsers = [];
    }

    let detailedTeachers: TeacherRegistrationData[] = [];
    try {
      detailedTeachers = getStoredTeachers();
    } catch {
      detailedTeachers = [];
    }

    const mediaContext = {
      users: registeredUsers,
      currentUser,
      detailedTeachers,
    };

    return visibleTeachers.map((t) => {
      const photo = resolveTeacherPhoto(t, mediaContext);
      const contact = resolveTeacherContact(t, mediaContext);
      const roleProf = getSubdirectorRoleProfile(t);

      return {
        id: t.id,
        name: t.name,
        role: roleProf.isNonTeaching ? roleProf.cargoLabel : t.category || `Professor(a) de ${t.subject || 'Ensino Geral'}`,
        photo,
        department: roleProf.isNonTeaching ? `${roleProf.gabinete}, ${t.schoolName}` : t.schoolName || 'Corpo Docente',
        schoolName: t.schoolName,
        subject: roleProf.isNonTeaching ? roleProf.cargoLabel : t.subject,
        gradeClass: roleProf.isNonTeaching ? roleProf.areaAtuacao : t.gradeClass,
        turma: roleProf.isNonTeaching ? roleProf.turmaLabel : t.turma,
        room: roleProf.isNonTeaching ? roleProf.gabinete : t.room,
        location: t.location,
        presenceRate: t.presenceRate,
        phone: contact.phone,
        secondaryPhone: contact.secondaryPhone,
        email: contact.email,
        bio: roleProf.isNonTeaching
          ? `${roleProf.cargoLabel} com registo oficial ativo na unidade orgânica ${t.schoolName} (${roleProf.gabinete}). Responsável por ${roleProf.areaAtuacao} — ${roleProf.funcoesResumo}`
          : `Professor(a) com registro oficial ativo no sistema escolar de Quêssua (${t.schoolName}). Leciona ${t.subject} (${t.gradeClass || 'Ensino Regular'} - ${t.turma || 'Turma A'}) na ${t.room || 'Sala de Aula'} (${t.location || 'Bloco Central'}), com taxa de assiduidade pedagógica registada de ${t.presenceRate}%.`,
      };
    });
  }, [currentView, unifiedDataset, currentUser, activeRole, teacherSyncTick]);

  // Resolve the freshest authoritative record & turma assignments for the logged-in professor across all live stores
  const loggedInTeacherScope = useMemo(() => {
    if (!currentUser || currentUser.role !== 'professor') {
      return { record: null as any, assignments: [] as any[], schedule: [] as any[] };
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
    safeReadLocalStorageArray<any>('ucore_director_teachers_v1').forEach((t: any) => {
      if (matchesLoggedTeacher(t)) candidates.push(t);
    });
    safeReadLocalStorageArray<any>('ucore_registered_users').forEach((u: any) => {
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

    if (candidates.length === 0) {
      return { record: null as any, assignments: [] as any[], schedule: [] as any[] };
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

    let bestScheduleRec: any = null;
    let bestScheduleTs = -1;
    for (const cand of candidates) {
      const hasSched = Array.isArray(cand.schedule) || Array.isArray(cand.registrationData?.schedule);
      if (!hasSched) continue;
      const candSchedTs = Math.max(
        Number(cand._scheduleUpdatedAt || 0),
        Number(cand.registrationData?._scheduleUpdatedAt || 0),
        Number(cand._updatedAt || 0)
      );
      const candSchedLen = Array.isArray(cand.schedule)
        ? cand.schedule.length
        : Array.isArray(cand.registrationData?.schedule)
          ? cand.registrationData.schedule.length
          : 0;
      const bestSchedLen = bestScheduleRec
        ? Array.isArray(bestScheduleRec.schedule)
          ? bestScheduleRec.schedule.length
          : Array.isArray(bestScheduleRec.registrationData?.schedule)
            ? bestScheduleRec.registrationData.schedule.length
            : 0
        : 0;
      if (
        !bestScheduleRec ||
        candSchedTs > bestScheduleTs ||
        (candSchedTs === bestScheduleTs && candSchedLen > bestSchedLen)
      ) {
        bestScheduleRec = cand;
        bestScheduleTs = candSchedTs;
      }
    }

    const resolvedSchedule = bestScheduleRec
      ? normalizeTeacherSchedule(
          Array.isArray(bestScheduleRec.schedule)
            ? bestScheduleRec.schedule
            : bestScheduleRec.registrationData?.schedule
        )
      : [];

    return {
      record: bestRec,
      assignments: getEffectiveTeacherAssignments(bestRec),
      schedule: resolvedSchedule,
    };
  }, [currentUser, adminTeachers, teacherSyncTick]);

  // Strictly scope teacherStudents — skipped completely unless active role/view actually needs teacher students, using O(1) indexed maps
  const isTeacherStudentViewActive =
    activeRole === 'professor' ||
    currentUser?.role === 'professor' ||
    currentView === 'professor-turma' ||
    currentView === 'professor-presenca' ||
    currentView === 'professor-estatisticas' ||
    currentView === 'professor-perfil' ||
    currentView === 'aluno-perfil';

  const scopedTeacherStudents: StudentProfile[] = useMemo(() => {
    if (!currentUser || !isTeacherStudentViewActive) return [];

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
    const directorStudentsList = safeReadLocalStorageArray<any>('ucore_director_students');

    // Pre-index mini-pautas by classe::turma for O(1) lookup instead of O(N*M) scans
    const miniPautasByTurma = new Map<string, typeof allMiniPautas>();
    for (const mp of allMiniPautas) {
      const mpSchool = (mp.schoolName || '').trim();
      if (targetSchool.name && mpSchool && !areSameCanonicalSchool({ name: targetSchool.name }, { name: mpSchool })) {
        continue;
      }
      const key = `${normalizeClasseName(mp.classe || '')}::${normalizeTurmaName(mp.turma || '')}`;
      const bucket = miniPautasByTurma.get(key);
      if (bucket) bucket.push(mp);
      else miniPautasByTurma.set(key, [mp]);
    }

    // Pre-index detailedList by id & normalized name for O(1) lookup
    const detailedById = new Map<string, any>();
    const detailedByName = new Map<string, any>();
    for (const d of detailedList) {
      if (!d) continue;
      if (d.id) detailedById.set(d.id, d);
      const nk = normalizeStudentMatchKey(d.nomeCompleto || d.name || '');
      if (nk && !detailedByName.has(nk)) detailedByName.set(nk, d);
    }

    const mergedMap = new Map<string, StudentProfile>();
    const seenIds = new Set<string>();
    const seenNames = new Set<string>();

    const registerMerged = (id: string, stuName: string, profile: StudentProfile) => {
      mergedMap.set(id, profile);
      seenIds.add(id);
      const nk = normalizeStudentMatchKey(stuName);
      if (nk) seenNames.add(nk);
    };

    const buildRealStudentGrades = (
      studentId: string,
      studentName: string,
      stuClasse: string,
      stuTurma: string,
      existingGrades?: StudentProfile['grades']
    ): { disciplinas: string[]; grades: StudentProfile['grades'] } => {
      const officialDiscs = getDisciplinasForClass(stuClasse);
      const key = `${normalizeClasseName(stuClasse)}::${normalizeTurmaName(stuTurma)}`;
      const turmaMiniPautas = miniPautasByTurma.get(key) || [];
      const normName = normalizeStudentMatchKey(studentName);

      const grades: StudentProfile['grades'] = officialDiscs.map((disc) => {
        const discLow = disc.trim().toLowerCase();
        const mp = turmaMiniPautas.find(
          (item) => (item.disciplina || '').trim().toLowerCase() === discLow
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
          (g) => g.subject.trim().toLowerCase() === discLow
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
      const matchingDetailed =
        detailedById.get(ts.id) || detailedByName.get(normalizeStudentMatchKey(ts.name || ''));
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
        const synced = buildRealStudentGrades(ts.id, stuName, stuClasse, stuTurma, ts.grades);
        registerMerged(ts.id, stuName, {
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
      if (!seenIds.has(sId) && !seenNames.has(normStuName)) {
        const hasDocs = d.possuiDocumento ?? (d.tipoDocumento !== 'sem Documento');
        const stuClasse = d.classeEtapaModulo || d.classe || '';
        const stuTurma = d.turma || 'Turma A';
        const synced = buildRealStudentGrades(sId, stuName, stuClasse, stuTurma);
        registerMerged(sId, stuName, {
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
      if (!seenIds.has(sId) && !seenNames.has(normStuName)) {
        const stuClasse = ds.gradeClass || d?.classeEtapaModulo || d?.classe || '';
        const stuTurma = ds.turma || d?.turma || 'Turma A';
        const synced = buildRealStudentGrades(sId, stuName, stuClasse, stuTurma);
        registerMerged(sId, stuName, {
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
      if (!seenIds.has(sId) && !seenNames.has(normStuName)) {
        const d = ast.registrationData;
        const stuClasse = ast.gradeClass || d?.classeEtapaModulo || d?.classe || '';
        const stuTurma = ast.turma || d?.turma || 'Turma A';
        const synced = buildRealStudentGrades(sId, stuName, stuClasse, stuTurma);
        registerMerged(sId, stuName, {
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
      const assignedKeys = new Set(
        loggedInTeacherScope.assignments.map(
          (a) => `${normalizeClasseName(a.gradeClass)}::${normalizeTurmaName(a.turma)}`
        )
      );
      return schoolScoped.filter((s) =>
        assignedKeys.has(`${normalizeClasseName(s.classe || '')}::${normalizeTurmaName(s.turma || '')}`)
      );
    }

    return schoolScoped;
  }, [isTeacherStudentViewActive, teacherStudents, adminStudents, adminSchools, currentUser, loggedInTeacherScope, miniPautaSyncTick]);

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
    const allDiscTokens = loggedInTeacherScope.assignments
      .map((a) => String(a.subject || '').trim())
      .filter((s) => s.length > 0 && !isZeroDisciplinesMarker(s));
    const fallbackDisc = String(rec?.subject || rec?.disciplinas || '').trim();
    const rawSources =
      allDiscTokens.length > 0
        ? allDiscTokens
        : fallbackDisc && !isZeroDisciplinesMarker(fallbackDisc)
          ? [fallbackDisc]
          : [];
    const mergedDisciplinas = Array.from(
      new Set(
        rawSources.flatMap((src) =>
          src
            .split(/[,;|/]+/)
            .map((s) => s.trim())
            .filter((s) => s.length > 0 && !isZeroDisciplinesMarker(s))
        )
      )
    );
    const hasExplicitZero =
      loggedInTeacherScope.assignments.some((a) => isZeroDisciplinesMarker(a.subject)) ||
      (loggedInTeacherScope.assignments.length === 0 && isZeroDisciplinesMarker(fallbackDisc));
    const nextDisciplinas: string[] = hasExplicitZero && mergedDisciplinas.length === 0
      ? []
      : mergedDisciplinas.length > 0
        ? mergedDisciplinas
        : teacherProfile.disciplinas;

    const nextSchedule = Array.isArray((loggedInTeacherScope as any).schedule)
      ? (loggedInTeacherScope as any).schedule
      : [];

    setTeacherProfile((prev) => {
      const sameDisciplinas =
        prev.disciplinas.length === nextDisciplinas.length &&
        prev.disciplinas.every((d, i) => d === nextDisciplinas[i]);
      const sameSchedule = areSchedulesEqual(prev.schedule, nextSchedule);
      if (
        prev.name === resolvedName &&
        prev.email === (currentUser.email || rec?.email || prev.email) &&
        prev.escola === resolvedSchool &&
        prev.classe === nextClasse &&
        prev.turma === nextTurma &&
        prev.sala === nextSala &&
        prev.periodo === nextPeriodo &&
        sameDisciplinas &&
        sameSchedule &&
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
        schedule: nextSchedule,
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
  const [pendingMeetingJoin, setPendingMeetingJoin] = useState<{
    roomId: string;
    roomTitle: string;
  } | null>(null);

  const hasAnyAppOverlayOpenRef = useRef(false);
  hasAnyAppOverlayOpenRef.current = Boolean(
    isDemoModalOpen ||
      selectedCard !== null ||
      settingsModalOpen ||
      adminModalType !== null ||
      infoModalType !== null ||
      isExcelExportModalOpen ||
      isAuditLogsModalOpen ||
      isChatOpen ||
      isGlobalBackupModalOpen ||
      activeMeeting.isOpen
  );

  const closeAllAppOverlayStates = useCallback(() => {
    if (!hasAnyAppOverlayOpenRef.current) return;
    setIsDemoModalOpen(false);
    setSelectedCard(null);
    setSettingsModalOpen(false);
    setAdminModalType(null);
    setInfoModalType(null);
    setIsExcelExportModalOpen(false);
    setIsAuditLogsModalOpen(false);
    setIsChatOpen(false);
    setIsGlobalBackupModalOpen(false);
    setActiveMeeting((prev) => (prev.isOpen ? { ...prev, isOpen: false } : prev));
  }, []);

  useEffect(() => {
    window.addEventListener(CLOSE_ALL_OVERLAYS_EVENT, closeAllAppOverlayStates);
    return () => {
      window.removeEventListener(CLOSE_ALL_OVERLAYS_EVENT, closeAllAppOverlayStates);
    };
  }, [closeAllAppOverlayStates]);

  const handleOpenMeeting = (roomId: string, roomTitle?: string, initialVideo = true, initialAudio = true) => {
    const cleanCode = String(roomId || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (!cleanCode) return;
    if (!currentUser) {
      setPendingMeetingJoin({
        roomId: cleanCode,
        roomTitle: roomTitle || `Reunião ${cleanCode.toUpperCase()}`,
      });
      setCurrentPage('login');
      return;
    }
    closeAllOverlays();
    setActiveMeeting({
      isOpen: true,
      roomId: cleanCode,
      roomTitle: roomTitle || `Reunião ${cleanCode.toUpperCase()}`,
      initialVideo,
      initialAudio,
    });
  };

  const handleCloseMeeting = () => {
    setActiveMeeting((prev) => ({ ...prev, isOpen: false }));
  };

  // Retomar sala solicitada por deep-link (?meet=...) assim que o utilizador autenticar
  useEffect(() => {
    if (currentUser && pendingMeetingJoin) {
      const target = pendingMeetingJoin;
      setPendingMeetingJoin(null);
      closeAllOverlays();
      setActiveMeeting({
        isOpen: true,
        roomId: target.roomId,
        roomTitle: target.roomTitle,
        initialVideo: true,
        initialAudio: true,
      });
    }
  }, [currentUser, pendingMeetingJoin, closeAllOverlays]);

  // Check URL query parameters for direct meeting joins (?meet=id or ?room=id) and direct routing
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const meetCode = params.get('meet') || params.get('room') || params.get('sala');
      if (meetCode) {
        const cleanCode = meetCode.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
        if (cleanCode) {
          if (currentUser) {
            handleOpenMeeting(cleanCode, `Reunião ${cleanCode.toUpperCase()}`, true);
          } else {
            setPendingMeetingJoin({
              roomId: cleanCode,
              roomTitle: `Reunião ${cleanCode.toUpperCase()}`,
            });
            setCurrentPage('login');
          }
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
      } else if (
        pageParam === 'materiais-programas' ||
        pageParam === 'acervo-inide' ||
        pageParam === 'inide' ||
        pageParam === 'materiais' ||
        pageParam === 'programas'
      ) {
        setCurrentView('materiais-programas');
      } else if (!pageParam.includes('.')) {
        // Any unknown SPA route renders the styled 404 recovery page
        setCurrentView('404');
      }
    } catch {
      // ignore
    }
  }, []);
  // Initialize lightweight native scroll manager across all pages
  useEffect(() => {
    const cleanup = initSmoothScroll();
    return cleanup;
  }, []);

  // When switching page or view, flush dirty writes asynchronously after paint and update document.title
  useEffect(() => {
    if (typeof window !== 'undefined' && window.scrollY > 0) {
      scrollToTop(true);
    }
    let dirtyFlushTimer: ReturnType<typeof setTimeout> | null = null;
    if (hasPendingDirtySync()) {
      dirtyFlushTimer = setTimeout(() => {
        void flushPendingSyncNow();
      }, 240);
    }
    const viewTitles: Record<string, string> = {
      home: 'Painel Institucional',
      'admin-dashboard': 'Painel Central da Administração',
      'admin-estatisticas': 'Estatísticas da Rede Escolar',
      'admin-escolas': 'Gestão da Rede de Escolas',
      'admin-directores': 'Corpo Directivo Municipal',
      'admin-professores': 'Quadro Docente Municipal',
      'admin-alunos': 'Registo Geral de Alunos',
      'admin-anuncios': 'Demandas, Circulares e Editais',
      'admin-aplicativos': 'Aplicativos (Admin)',
      aplicativos: 'Aplicativos (Admin)',
      'admin-aprovacoes': 'Central de Homologações',
      'admin-inscricoes': 'Homologação de Inscrições',
      'admin-perfil': 'Perfil do Administrador',
      'admin-auditoria': 'Auditoria',
      'secretaria-escolar': 'Secretaria Escolar',
      'diretor-dashboard': 'Painel da Direcção Escolar',
      'diretor-estatisticas': 'Estatísticas da Unidade Escolar',
      'diretor-professores': 'Corpo Docente da Escola',
      'diretor-presenca': 'Livro de Ponto Docente',
      'diretor-alunos': 'Alunos Matriculados',
      'diretor-salas': 'Gestão de Salas de Aula',
      'diretor-turmas': 'Gestão de Turmas e Horários',
      'diretor-pautas': 'Mini-Pautas e Pauta Final',
      'diretor-secretaria': 'Secretaria Escolar',
      'diretor-auditoria': 'Auditoria',
      'diretor-aprovacoes': 'Aprovação de Inscrições da Escola',
      'diretor-perfil': 'Perfil do Director',
      estatisticas: 'Estatísticas da Turma',
      'minha-turma': 'Diário de Classe e Notas',
      'professor-turma': 'Diário de Classe e Notas',
      'professor-presenca': 'Chamada Diária de Alunos',
      'professor-auditoria': 'Auditoria',
      auditoria: 'Auditoria',
      'perfil-professor': 'Perfil do Docente',
      'aluno-perfil': 'Ficha Individual do Aluno',
      'declaracao-efectividade': 'Declaração de Efectividade Oficial',
      'ficha-avaliacao': 'Ficha de Avaliação de Desempenho Docente',
      'materiais-programas': 'Materiais e Programas — Acervo Curricular INIDE',
      'acervo-inide': 'Acervo Curricular INIDE',
      inide: 'Acervo Curricular INIDE',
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
      if (typeof document !== 'undefined' && document.querySelector('.reveal-up:not(.is-visible)')) {
        refreshScrollReveals();
      }
    }, 120);
    return () => {
      clearTimeout(timer);
      if (dirtyFlushTimer) clearTimeout(dirtyFlushTimer);
    };
  }, [currentPage, currentView]);

  const [institutionalChatUnread, setInstitutionalChatUnread] = useState<number>(() =>
    readLightweightChatUnreadMeta()
  );
  const [globalActiveCall, setGlobalActiveCall] = useState<ActiveCallSession | null>(null);
  const [globalLatestCallSignal, setGlobalLatestCallSignal] =
    useState<ChatCallSignalPayload | null>(null);
  const globalSendCallSignalRef = useRef<((signal: ChatCallSignalPayload) => Promise<void>) | null>(
    null
  );

  const globalChatActor = useMemo(() => {
    if (!currentUser?.id) return null;
    return userAccountToChatActor(currentUser);
  }, [
    currentUser?.id,
    currentUser?.role,
    currentUser?.scope,
    currentUser?.schoolId,
    currentUser?.schoolName,
    currentUser?.firstName,
    currentUser?.lastName,
    currentUser?.email,
    currentUser?.avatarUrl,
    currentUser?.adminRole,
    currentUser?.adminStaffRole,
    currentUser?.schoolRole,
    currentUser?.cargoTitle,
  ]);

  useEffect(() => {
    const onUnreadUpdate = (evt: Event) => {
      const detail = (evt as CustomEvent<{ totalUnread?: number }>).detail;
      if (detail && typeof detail.totalUnread === 'number') {
        const nextVal = Math.max(0, detail.totalUnread);
        setInstitutionalChatUnread((prev) => (prev === nextVal ? prev : nextVal));
      }
    };
    window.addEventListener(CHAT_UNREAD_EVENT, onUnreadUpdate);
    return () => window.removeEventListener(CHAT_UNREAD_EVENT, onUnreadUpdate);
  }, []);

  // Subscritor Realtime global leve em background (activo enquanto o utilizador está autenticado,
  // mesmo com o ChatHub fechado: actualiza badges de não lidas e abre chamadas WebRTC recebidas)
  useEffect(() => {
    if (!globalChatActor?.id) {
      setInstitutionalChatUnread(0);
      setGlobalActiveCall(null);
      globalSendCallSignalRef.current = null;
      return;
    }

    let cancelled = false;
    let refreshTimer: number | null = null;

    const scheduleUnreadRefresh = () => {
      if (cancelled || refreshTimer !== null) return;
      refreshTimer = window.setTimeout(() => {
        refreshTimer = null;
        if (cancelled) return;
        void fetchConversationsForUser(globalChatActor).catch(() => {});
      }, 450);
    };

    // Adia a hidratação inicial de conversas 800ms para não competir com o arranque e cliques iniciais
    const initFetchTimer = window.setTimeout(() => {
      if (!cancelled) {
        void fetchConversationsForUser(globalChatActor).catch(() => {});
      }
    }, 800);

    const sub = subscribeInstitutionalChatRealtime(globalChatActor, {
      onMessageUpsert: (msg) => {
        if (cancelled) return;
        window.dispatchEvent(
          new CustomEvent(CHAT_REALTIME_MESSAGE_EVENT, { detail: { message: msg } })
        );
        if (msg.senderId !== globalChatActor.id) {
          scheduleUnreadRefresh();
        }
      },
      onConversationChange: () => {
        if (cancelled) return;
        window.dispatchEvent(new CustomEvent(CHAT_REALTIME_CONVERSATIONS_EVENT));
        scheduleUnreadRefresh();
      },
      onNoteChange: () => {
        if (cancelled) return;
        window.dispatchEvent(new CustomEvent(CHAT_REALTIME_NOTES_EVENT));
      },
      onIncomingCallSignal: (signal) => {
        if (cancelled) return;
        setGlobalLatestCallSignal(signal);
        if (signal.event === 'call:offer' && signal.toUserId === globalChatActor.id) {
          setGlobalActiveCall((existing) => {
            if (existing) return existing;
            return {
              callId: signal.callId,
              conversationId: signal.conversationId,
              kind: signal.kind,
              phase: 'incoming',
              peer: {
                id: signal.fromUserId,
                name: signal.fromUserName,
                roleLabel: getActorCargoLabel({ roleSnapshot: signal.fromUserRole }),
                avatarUrl: signal.fromAvatarUrl,
              },
              incomingOffer: signal.sdp,
            };
          });
        }
      },
    });

    globalSendCallSignalRef.current = sub.sendCallSignal;

    return () => {
      cancelled = true;
      window.clearTimeout(initFetchTimer);
      if (refreshTimer !== null) {
        window.clearTimeout(refreshTimer);
      }
      globalSendCallSignalRef.current = null;
      sub.unsubscribe();
    };
  }, [globalChatActor]);

  const handleGlobalCallEnded = useCallback(
    async (summary: {
      conversationId: string;
      kind: ChatCallKind;
      status: 'completed' | 'missed' | 'declined' | 'cancelled';
      durationSec: number;
    }) => {
      setGlobalActiveCall(null);
      if (!globalChatActor) return;
      const conv = getCachedLocalConversations(globalChatActor).find(
        (c) => c.id === summary.conversationId
      );
      if (!conv) return;

      const labelKind = summary.kind === 'video' ? 'Chamada de vídeo' : 'Chamada de voz';
      const durMin = Math.floor(summary.durationSec / 60);
      const durSec = summary.durationSec % 60;
      const durStr =
        summary.durationSec > 0
          ? ` (${String(durMin).padStart(2, '0')}:${String(durSec).padStart(2, '0')})`
          : '';
      const statusText =
        summary.status === 'completed'
          ? `${labelKind} terminada${durStr}`
          : summary.status === 'declined'
            ? `${labelKind} recusada`
            : summary.status === 'cancelled'
              ? `${labelKind} cancelada`
              : `${labelKind} não atendida`;

      try {
        const msg = await sendInstitutionalMessage({
          actor: globalChatActor,
          conversation: conv,
          contentType: 'call_log',
          body: statusText,
          mediaMeta: {
            callKind: summary.kind,
            callStatus: summary.status,
            durationSec: summary.durationSec,
          },
        });
        window.dispatchEvent(
          new CustomEvent(CHAT_REALTIME_MESSAGE_EVENT, { detail: { message: msg } })
        );
      } catch {
        // ignore if read-only
      }
    },
    [globalChatActor]
  );

  const unreadChatCount = currentUser ? institutionalChatUnread : 0;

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
    // Skip expensive full-network card KPI recalculations when user is on an inner page (cards only render on 'home')
    if (currentView !== 'home') {
      return currentUser && currentUser.role === activeRole
        ? resolveEffectiveSessionConfig(base, currentUser, activeRole)
        : base;
    }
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
      const uniqueTurmasMap = new Map<string, (typeof assignedTurmasList)[number]>();
      assignedTurmasList.forEach((a) => {
        const key = `${normalizeClasseName(a.gradeClass)}::${normalizeTurmaName(a.turma)}`;
        if (!uniqueTurmasMap.has(key)) {
          uniqueTurmasMap.set(key, a);
        }
      });
      const uniqueTurmasList = Array.from(uniqueTurmasMap.values());
      const primaryAsg = uniqueTurmasList[0] || assignedTurmasList[0];
      const activeTurmaName = primaryAsg?.turma || '---';
      const activeClasseName = primaryAsg?.gradeClass || '';
      const activeTurmaCount = uniqueTurmasList.length;

      const reinforcingCount = scopedTeacherStudents.filter((s) => {
        const validGrades = (s.grades || []).filter((g) => (g?.media || 0) > 0);
        if (validGrades.length === 0) return false;
        const avg = roundOfficialUnit(
          validGrades.reduce((acc, g) => acc + g.media, 0) / validGrades.length
        );
        return !isPassingGradeForClass(avg, s.classe || activeClasseName);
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
              uniqueTurmasList.length === 0
                ? 'Sem turma'
                : uniqueTurmasList.length === 1
                  ? `${activeClasseName}, ${activeTurmaName}`
                  : `${activeClasseName}, ${activeTurmaName} (+${uniqueTurmasList.length - 1})`;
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
  }, [currentView, allSessions, activeRole, currentUser, unifiedDataset, scopedTeacherStudents, loggedInTeacherScope]);

  useEffect(() => {
    setActiveNotificationUserId(currentUser?.id || currentUser?.email || null);
  }, [currentUser?.id, currentUser?.email]);

  const showToast = useCallback(
    (msg: string) => {
      dispatchUnifiedToast(msg);
    },
    [dispatchUnifiedToast]
  );

  const handleForceCloudSync = async () => {
    if (isForceSyncing) return;
    setIsForceSyncing(true);
    setCloudWriteErrorBanner(null);
    clearReadErrorBackoff();
    try {
      if (isExpressApiAvailable() && !hasActiveSupabaseAuthSession()) {
        await ensureSigreSessionReady(3000);
      }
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
      const mergeListById = <T extends { id?: string }>(prev: T[], incoming: T[]): T[] => {
        const map = new Map<string, T>();
        for (const item of prev) {
          const id = String(item?.id || '').trim();
          if (id) map.set(id, item);
        }
        for (const item of incoming) {
          const id = String(item?.id || '').trim();
          if (!id) continue;
          const existing = map.get(id);
          map.set(id, existing ? { ...existing, ...item } : item);
        }
        return Array.from(map.values());
      };
      if (res.counts) {
        setDashboardStats((prev) => {
          if (!prev) return res.counts!;
          const authActive = hasActiveSupabaseAuthSession();
          const jwtEnforced = isSupabaseFirebaseJwtEnabled();
          const pick = (nextVal: number, prevVal: number) =>
            !authActive && jwtEnforced && nextVal < prevVal ? prevVal : nextVal;
          return {
            ...res.counts!,
            totalSchools: pick(res.counts!.totalSchools, prev.totalSchools),
            totalTeachers: pick(res.counts!.totalTeachers, prev.totalTeachers),
            totalStudents: pick(res.counts!.totalStudents, prev.totalStudents),
            totalDirectors: pick(res.counts!.totalDirectors, prev.totalDirectors),
          };
        });
      }
      if (Array.isArray(res.schools) && res.schools.length > 0) {
        setAdminSchools((prev) => deduplicateSchoolsCanonical([...prev, ...res.schools!]));
      }
      if (Array.isArray(res.students) && res.students.length > 0) {
        setAdminStudents((prev) => mergeListById(prev, res.students!));
      }
      if (Array.isArray(res.teachers) && res.teachers.length > 0) {
        setAdminTeachers((prev) => mergeListById(prev, res.teachers!));
      }
      const efecTotal = res.counts?.totalEfectividade ?? res.efectividadeCount ?? 0;
      const stTotal = res.counts?.totalStudents ?? res.students?.length ?? 0;
      showToast(
        `Dados sincronizados com a escola! (${stTotal} alunos, ${efecTotal} declarações de efectividade).`
      );
    } catch (err) {
      console.warn('[App] Falha ao forçar sincronização na nuvem:', err);
      setCloudWriteErrorBanner('Não foi possível actualizar os dados do servidor central agora — os seus dados locais continuam protegidos.');
      showToast('Não foi possível sincronizar agora — os seus dados locais permanecem seguros.');
    } finally {
      setIsForceSyncing(false);
    }
  };
  forceRefreshHandlerRef.current = handleForceCloudSync;

  const handleOpenAuth = (mode: 'login' | 'register' = 'login') => {
    closeAllOverlays();
    setCurrentPage(mode);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLoginSuccess = (user: UserAccount) => {
    setIsAuthLoading(false);
    setAuthLoadingAction(null);
    if (String(user?.role || '').toLowerCase() === 'aluno') {
      clearPersistentSession();
      setCurrentUser(null);
      showToast('Os alunos não possuem contas de sessão no sistema. O acesso é exclusivo para gestores e professores.');
      return;
    }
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
    persistLoginSession(JSON.stringify(normalizedUser), normalizedUser.role);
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
          setAdminSchools((prev) => deduplicateSchoolsCanonical([...prev, ...syncedSchools]));
        }
        const tParsed = safeReadLocalStorageArray<AdminTeacher>('ucore_admin_teachers');
        if (tParsed.length > 0) setAdminTeachers(tParsed);
        const dParsed = safeReadLocalStorageArray<AdminDirector>('ucore_admin_directors');
        if (dParsed.length > 0) setAdminDirectors(dParsed);
        const sRaw = localStorage.getItem('ucore_admin_students');
        if (sRaw) {
          const sParsed = safeReadLocalStorageArray<AdminStudent>('ucore_admin_students');
          lastRawSyncRef.current.students = sRaw;
          setAdminStudents(sParsed);
        }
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

  const executeCleanLogout = async (customToast?: unknown) => {
    setLogoutConfirmState({ isOpen: false, pendingCount: 0, pendingChatCount: 0 });
    try {
      await clearChatOutbox();
    } catch {
      // ignore
    }
    try {
      clearSigrePendingOutbox();
    } catch {
      // ignore
    }
    clearInMemoryPasswordCache();
    setCurrentUser(null);
    setCurrentPage('home');
    setCurrentView('home');
    clearPersistentSession();
    try {
      if (typeof window !== 'undefined') {
        const cleanedParams = new URLSearchParams(window.location.search || '');
        cleanedParams.delete('view');
        cleanedParams.delete('page');
        const serialized = cleanedParams.toString();
        window.history.replaceState(null, '', `${window.location.pathname}${serialized ? `?${serialized}` : ''}`);
      }
    } catch {
      // ignore
    }
    clearAllSwrCache();
    setActiveCacheUid(null);
    logoutSigreServerSession().catch(() => {});
    logoutGoogle().catch(() => {});
    const toastMessage =
      typeof customToast === 'string' && customToast.trim()
        ? customToast
        : 'Sessão encerrada com segurança.';
    showToast(toastMessage);
  };

  const handleLogout = (customToast?: unknown, options?: { force?: boolean }) => {
    if (options?.force) {
      void executeCleanLogout(customToast);
      return;
    }
    const pendingSyncCount = getSigrePendingOutboxCountForUser(
      currentUser?.uid || currentUser?.id || currentUser?.email
    );
    void getPendingChatOutboxCount()
      .catch(() => 0)
      .then((pendingChatCount) => {
        if (pendingSyncCount > 0 || pendingChatCount > 0) {
          setLogoutConfirmState({
            isOpen: true,
            pendingCount: pendingSyncCount,
            pendingChatCount,
            customToast,
          });
          return;
        }
        void executeCleanLogout(customToast);
      });
  };
  handleLogoutRef.current = handleLogout;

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
        cargoTitle: 'Director Municipal da Educação de Quêssua',
        schoolName: 'Direcção Municipal da Educação de Quêssua',
        municipalityOrDepartment: 'Quêssua',
        titlePrefix: 'Dr.',
        greeting: 'Olá Dr. Director Municipal',
        status: 'ativo',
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
        status: 'ativo',
        rememberMe: true,
      };
    } else {
      demoUser = {
        id: 'user-diretor-escola',
        firstName: 'Director(a)',
        lastName: 'Geral',
        email: 'diretor@sigre.edu.ao',
        role: 'diretor',
        scope: 'escola',
        cargoTitle: 'Director(a) Geral da Escola',
        greeting: 'Olá Director(a)',
        status: 'ativo',
        rememberMe: true,
      };
    }
    handleLoginSuccess(demoUser);
  };

  const handleSaveSettings = (updated: SessionSettings) => {
    setAutoSyncEnabled(updated.autoSync !== false);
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
    showToast(`Configurações de ${activeSession.title} guardadas com sucesso!`);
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
      saveUserToFirestore(stampedUser).then((res) => {
        if (!res.ok) {
          console.warn('[App] Falha ao sincronizar perfil do utilizador na nuvem/servidor:', res.error);
        }
      }).catch((err) =>
        console.warn('[App] Erro ao sincronizar perfil do utilizador:', err)
      );
      if (isExpressApiAvailable()) {
        fetch('/api/network/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ users: [stampedUser], preferIncoming: true }),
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
      const parsedTeachers = safeReadLocalStorageArray<AdminTeacher>('ucore_admin_teachers');
      if (parsedTeachers.length > 0) {
        setAdminTeachers(parsedTeachers);
      }
      const parsedSchools = safeReadLocalStorageArray<AdminSchool>('ucore_admin_schools');
      if (parsedSchools.length > 0) {
        setAdminSchools(parsedSchools);
      }
    } catch {
      // ignore
    }
  };

  const handleSelectPageImpl = (pageId: string) => {
    if (pageId === 'home' || pageId === 'diretor-dashboard' || pageId === 'admin-dashboard') {
      navigateInstant('home');
      return;
    }

    // Public Legal & Institutional Pages
    if (
      pageId === 'reunioes' ||
      pageId === 'reunioes-salas' ||
      pageId === 'zoom' ||
      pageId === 'meet'
    ) {
      navigateInstant('reunioes');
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
      navigateInstant(normalizedView);
      return;
    }

    // Success Cases, Thank You & 404 Pages
    if (
      pageId === 'cases' ||
      pageId === 'casos' ||
      pageId === 'casos-de-sucesso' ||
      pageId === 'sucesso'
    ) {
      navigateInstant('cases');
      return;
    }

    if (
      pageId === 'obrigado' ||
      pageId === 'thank-you' ||
      pageId === 'agradecimento' ||
      pageId === 'confirmacao'
    ) {
      navigateInstant('obrigado');
      return;
    }

    if (pageId === '404' || pageId === 'not-found' || pageId === 'erro-404') {
      navigateInstant('404');
      return;
    }

    if (pageId === 'faq' || pageId === 'perguntas') {
      navigateInstant('faq');
      return;
    }

    if (pageId === 'mapas' || pageId === 'rotas' || pageId === 'mapa') {
      navigateInstant('mapas');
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
      if (
        pageId === 'materiais-programas' ||
        pageId === 'acervo-inide' ||
        pageId === 'inide' ||
        pageId === 'materiais' ||
        pageId === 'programas'
      ) {
        targetView = 'materiais-programas';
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
      if (currentUser && canUserAccessView(currentUser, 'cadastro-docente').allowed) {
        navigateInstant('cadastro-docente');
      } else {
        navigateInstant('pedido-vaga');
      }
      return;
    }

    if (
      pageId === 'materiais-programas' ||
      pageId === 'acervo-inide' ||
      pageId === 'inide' ||
      pageId === 'materiais' ||
      pageId === 'programas'
    ) {
      navigateInstant('materiais-programas');
      return;
    }

    // Quick Services & User Requests Routing (Serviços Rápidos & Pedidos de Alunos)
    if (
      pageId === 'admin-servicos-rapidos' ||
      pageId === 'diretor-servicos-rapidos' ||
      pageId === 'servicos-rapidos' ||
      pageId === 'pedidos-rapidos' ||
      pageId === 'pedidos' ||
      pageId === 'servicos-rapidos-efectividade' ||
      pageId === 'pedidos-usuarios'
    ) {
      if (pageId === 'servicos-rapidos') {
        navigateInstant('servicos-rapidos');
      } else if (activeRole === 'admin') {
        navigateInstant('admin-servicos-rapidos');
      } else if (activeRole === 'diretor' && pageId === 'diretor-servicos-rapidos') {
        navigateInstant('diretor-servicos-rapidos');
      } else {
        navigateInstant('servicos-rapidos');
      }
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
      pageId === 'admin-aplicativos' ||
      pageId === 'aplicativos' ||
      pageId === 'admin-aprovacoes' ||
      pageId === 'admin-inscricoes' ||
      pageId === 'admin-perfil'
    ) {
      if (
        (pageId === 'admin-aplicativos' || pageId === 'aplicativos') &&
        !isAplicativosPageEnabled(appEnv)
      ) {
        navigateInstant('admin-dashboard');
        return;
      }
      navigateInstant(pageId === 'aplicativos' ? 'admin-aplicativos' : pageId);
      return;
    }

    if (activeRole === 'admin') {
      if (pageId === 'perfil') { navigateInstant('admin-perfil'); return; }
      if (pageId === 'aprovacoes' || pageId === 'inscricoes' || pageId === 'homologacao' || pageId === 'homologacoes') {
        navigateInstant('admin-aprovacoes'); return;
      }
      if (pageId === 'anuncios' || pageId === 'editais' || pageId === 'demandas') {
        navigateInstant('admin-anuncios'); return;
      }
      if (pageId === 'aplicativos' || pageId === 'apps') {
        navigateInstant(isAplicativosPageEnabled(appEnv) ? 'admin-aplicativos' : 'admin-dashboard');
        return;
      }
      if (pageId === 'escolas') { navigateInstant('admin-escolas'); return; }
      if (pageId === 'directores' || pageId === 'diretores') { navigateInstant('admin-directores'); return; }
      if (pageId === 'professores') { navigateInstant('admin-professores'); return; }
      if (pageId === 'alunos') { navigateInstant('admin-alunos'); return; }
      if (pageId === 'estatisticas') { navigateInstant('admin-estatisticas'); return; }
    }

    if (activeRole === 'professor') {
      if (pageId === 'minha-turma' || pageId === 'turma' || pageId === 'turmas' || pageId === 'alunos') {
        navigateInstant('professor-turma'); return;
      }
      if (pageId === 'professor-presenca' || pageId === 'chamada' || pageId === 'presenca-alunos' || pageId === 'presenca') {
        navigateInstant('professor-presenca'); return;
      }
      if (pageId === 'estatisticas' || pageId === 'professor-estatisticas') {
        navigateInstant('professor-estatisticas'); return;
      }
      if (pageId === 'perfil-professor' || pageId === 'perfil' || pageId === 'professor-perfil') {
        navigateInstant('professor-perfil'); return;
      }
      if (pageId === 'perfil-aluno' || pageId === 'aluno-perfil') {
        navigateInstant('aluno-perfil'); return;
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
      navigateInstant(pageId);
      return;
    }
    if (
      activeRole === 'diretor' &&
      (pageId === 'pautas' || pageId === 'mini-pautas' || pageId === 'pauta-final')
    ) {
      navigateInstant('diretor-pautas');
      return;
    }
    if (activeRole === 'diretor' && (pageId === 'aprovacoes' || pageId === 'inscricoes' || pageId === 'homologacao' || pageId === 'homologacoes')) {
      navigateInstant('diretor-aprovacoes');
      return;
    }
    if (pageId === 'ponto-professores' || pageId === 'presenca-professores' || (pageId === 'presenca' && activeRole === 'diretor')) {
      navigateInstant('diretor-presenca');
      return;
    }
    if (pageId === 'estatisticas') {
      navigateInstant(activeRole === 'diretor' ? 'diretor-estatisticas' : 'professor-estatisticas');
      return;
    }
    if (pageId === 'professores' && activeRole === 'diretor') {
      navigateInstant('diretor-professores');
      return;
    }
    if (pageId === 'alunos' && activeRole === 'diretor') {
      navigateInstant('diretor-alunos');
      return;
    }
    if (pageId === 'minha-turma' || pageId === 'turma' || pageId === 'turmas' || pageId === 'professor-turma') {
      navigateInstant('professor-turma');
      return;
    }
    if (pageId === 'perfil-professor') {
      navigateInstant('professor-perfil');
      return;
    }
    if (pageId === 'perfil-aluno') {
      navigateInstant('aluno-perfil');
      return;
    }
    if (pageId === 'ficha-avaliacao') {
      if (canUserAccessView(currentUser ?? null, 'ficha-avaliacao').allowed) {
        navigateInstant('ficha-avaliacao');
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
        navigateInstant(pageId);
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

  // Referentially stable shell handlers prevent React.memo(Navbar/MobileFloatingNav/CloudFooter) from re-rendering on unrelated App state updates
  const shellActionsRef = useRef({
    handleSelectPageImpl,
    handleOpenAuth,
    handleLogout,
    handleForceCloudSync,
    showToast,
    currentUser,
  });
  shellActionsRef.current = {
    handleSelectPageImpl,
    handleOpenAuth,
    handleLogout,
    handleForceCloudSync,
    showToast,
    currentUser,
  };

  const handleSelectPage = useCallback((pageId: string) => {
    shellActionsRef.current.handleSelectPageImpl(pageId);
  }, []);

  const stableOpenLogin = useCallback(() => shellActionsRef.current.handleOpenAuth('login'), []);
  const stableOpenRegister = useCallback(() => shellActionsRef.current.handleOpenAuth('register'), []);
  const stableOpenAuth = useCallback((mode: 'login' | 'register') => shellActionsRef.current.handleOpenAuth(mode), []);
  const stableNavigateHome = useCallback(() => navigateInstant('home', 'home'), [navigateInstant]);
  const stableOpenAboutModal = useCallback(() => setInfoModalType('about'), []);
  const stableOpenSupportModal = useCallback(() => setInfoModalType('support'), []);
  const stableOpenChat = useCallback(() => setIsChatOpen(true), []);
  const stableOpenProfile = useCallback(() => {
    setProfileInitialTab('visao-geral');
    setProfileFocusZone(false);
    const ownProfile = getOwnProfileViewForUser(shellActionsRef.current.currentUser);
    navigateInstant(ownProfile, 'home');
  }, [navigateInstant]);
  const stableLogout = useCallback(() => shellActionsRef.current.handleLogout(), []);
  const stableOpenSettings = useCallback(() => {
    setProfileInitialTab('configuracoes');
    setProfileFocusZone(true);
    setSettingsTriggerCount((c) => c + 1);
    const ownProfile = getOwnProfileViewForUser(shellActionsRef.current.currentUser);
    navigateInstant(ownProfile, 'home');
    setTimeout(() => {
      const el = document.getElementById('zona-dados-senha');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 220);
  }, [navigateInstant]);
  const stableOpenDemoModal = useCallback(() => {
    closeAllOverlays();
    setIsDemoModalOpen(true);
  }, []);
  const stableOpenBackupManager = useCallback(() => {
    closeAllOverlays();
    setIsGlobalBackupModalOpen(true);
  }, []);
  const stableOpenQuickServices = useCallback(() => navigateInstant('servicos-rapidos', 'home'), [navigateInstant]);
  const stableForceCloudSync = useCallback(() => {
    void shellActionsRef.current.handleForceCloudSync();
  }, []);
  const stableOpenAdminModal = useCallback((type: AdminModalType) => {
    closeAllOverlays();
    setAdminModalType(type);
  }, []);

  const isSessionStarted = Boolean(currentUser);

  // Warm top routes & primary modals for the active role in background idle time
  useEffect(() => {
    return scheduleRoleIdlePrefetch(activeRole, isSessionStarted);
  }, [activeRole, isSessionStarted]);

  // Render view router based on currentView and currentPage
  const renderCurrentView = () => {
    // 0. Dedicated Login and Registration Pages
    if (currentPage === 'login' || currentPage === 'register') {
      return (
        <AuthPage
          initialMode={currentPage}
          onModeChange={(newMode) => setCurrentPage(newMode)}
          schools={adminSchools}
          onLoginSuccess={handleLoginSuccess}
          onBackToHome={() => navigateInstant('home', 'home')}
          onOpenQuickServices={() => navigateInstant('servicos-rapidos', 'home')}
          onNavigateMaps={() => navigateInstant('mapas', 'home')}
          onAuthLoadingChange={(loading, action) => {
            setIsAuthLoading(loading);
            setAuthLoadingAction(loading ? (action || null) : null);
          }}
          isApkMode={isNativeAppShell && appEnv.platformType === 'apk'}
        />
      );
    }

    // 0.1 Unauthenticated Entry:
    // - Site Web mode (`isNativeAppShell === false`): renders PublicLandingPage
    // - Native App mode (`.apk` / `.exe` / `.pwa`): Splash coral flame -> AuthPage directly
    if (!currentUser) {
      const isPublicView = PUBLIC_VIEW_IDS.has(currentView);

      if (!isPublicView) {
        if (!isNativeAppShell) {
          return (
            <Suspense fallback={<PublicLandingSkeleton />}>
              <PublicLandingPage
                onAcessarPlataforma={() => handleOpenAuth('login')}
                onNavigateAuth={(authMode) => handleOpenAuth(authMode)}
                onNavigateMaps={() => navigateInstant('mapas', 'home')}
                onOpenQuickServices={() => navigateInstant('servicos-rapidos', 'home')}
              />
            </Suspense>
          );
        }

        if (showBootSplash) {
          return (
            <div
              id="sigre-boot-splash"
              className="fixed inset-0 z-[200] flex flex-col items-center justify-center bg-[#FFFFFF] animate-in fade-in duration-150"
              aria-label="A iniciar SIGRE"
            >
              <div className="flex flex-col items-center gap-3">
                <div className="animate-pulse">
                  <BrandFlameIcon size={58} flameColor="#E05A4F" />
                </div>
                <span className="text-[20px] font-semibold tracking-[-0.02em] text-[#1F1F1F]">
                  SIGRE
                </span>
              </div>
            </div>
          );
        }
        return (
          <AuthPage
            initialMode="login"
            onModeChange={(newMode) => setCurrentPage(newMode)}
            schools={adminSchools}
            onLoginSuccess={handleLoginSuccess}
            onBackToHome={() => navigateInstant('home', 'home')}
            onOpenQuickServices={() => navigateInstant('servicos-rapidos', 'home')}
            onNavigateMaps={() => navigateInstant('mapas', 'home')}
            onAuthLoadingChange={(loading, action) => {
              setIsAuthLoading(loading);
              setAuthLoadingAction(loading ? (action || null) : null);
            }}
            isApkMode={isNativeAppShell && appEnv.platformType === 'apk'}
          />
        );
      }
    }

    const normalizedUserStatus = String(currentUser?.status || '').toLowerCase();
    const isSuperAdminAccount =
      currentUser?.email?.toLowerCase() === 'dmedoquessua@gmail.com';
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
            navigateInstant(ownProfile);
          }}
          onBackToHome={() => {
            navigateInstant('home');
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
          onOpenAuditLogs={() => setIsAuditLogsModalOpen(true)}
          onOpenRegisterModal={() => setAdminModalType('school')}
          onNavigateToSchools={() => {
            navigateInstant('admin-escolas');
          }}
          onNavigateToTeachers={() => {
            navigateInstant('admin-professores');
          }}
          onNavigateToStudents={() => {
            navigateInstant('admin-alunos');
          }}
          isLoggedIn={isSessionStarted}
        />
      );
    }
    if (currentView === 'admin-escolas') {
      return (
        <AdminSchoolsPage
          onOpenGetStarted={() => handleOpenAuth('login')}
          schools={unifiedDataset.schools}
          teachers={unifiedDataset.teachers}
          students={unifiedDataset.students}
          directors={unifiedDataset.directors}
          onOpenRegisterModal={() => setAdminModalType('school')}
          onUpdateSchool={async (updated, meta) => {
            const nowTs = Date.now();
            const nowIso = new Date(nowTs).toISOString();
            const stampedSchool = { ...updated, updatedAt: nowIso, _updatedAt: nowTs };
            const refreshLinkedReactState = (confirmedSchool: AdminSchool, persistedSchools?: AdminSchool[]) => {
              setAdminSchools((prev) => {
                const storedRaw = localStorage.getItem('ucore_admin_schools');
                let next: AdminSchool[] =
                  persistedSchools && persistedSchools.length > 0
                    ? persistedSchools
                    : [];
                if (next.length === 0 && storedRaw) {
                  try {
                    const parsed = JSON.parse(storedRaw);
                    if (Array.isArray(parsed) && parsed.length > 0) next = parsed;
                  } catch {}
                }
                if (next.length === 0) {
                  next = prev.map((s) => (s.id === confirmedSchool.id ? confirmedSchool : s));
                }
                try {
                  const nextJson = JSON.stringify(next);
                  lastRawSyncRef.current.schools = nextJson;
                  localStorage.setItem('ucore_admin_schools', nextJson);
                } catch {}
                return next;
              });

              try {
                const studentsRaw = localStorage.getItem('ucore_admin_students');
                if (studentsRaw) {
                  const parsed = JSON.parse(studentsRaw);
                  if (Array.isArray(parsed)) {
                    lastRawSyncRef.current.students = studentsRaw;
                    setAdminStudents(parsed);
                  }
                }
                const teachersRaw = localStorage.getItem('ucore_admin_teachers');
                if (teachersRaw) {
                  const parsed = JSON.parse(teachersRaw);
                  if (Array.isArray(parsed)) {
                    lastRawSyncRef.current.teachers = teachersRaw;
                    setAdminTeachers(parsed);
                  }
                }
                const directorsRaw = localStorage.getItem('ucore_admin_directors');
                if (directorsRaw) {
                  const parsed = JSON.parse(directorsRaw);
                  if (Array.isArray(parsed)) {
                    lastRawSyncRef.current.directors = directorsRaw;
                    setAdminDirectors(parsed);
                  }
                }
                const activeUserRaw = localStorage.getItem('ucore_active_user');
                if (activeUserRaw) {
                  const parsedActive = JSON.parse(activeUserRaw);
                  if (parsedActive && typeof parsedActive === 'object') {
                    setCurrentUser((prev) =>
                      prev && prev.id === parsedActive.id && prev.schoolName !== parsedActive.schoolName
                        ? { ...prev, schoolId: parsedActive.schoolId, schoolName: parsedActive.schoolName }
                        : prev
                    );
                  }
                }
              } catch {}
            };

            if (meta?.alreadyPersisted) {
              refreshLinkedReactState(stampedSchool);
              const migratedCount = meta.cascadeReport?.totalUpdated || 0;
              showGlobalSaveToast(
                'success',
                migratedCount > 0
                  ? `Alterações guardadas · ${migratedCount} registos migrados`
                  : 'Alterações guardadas'
              );
              return;
            }

            showGlobalSaveSpinner('A guardar alterações da escola...');
            try {
              const res = await saveRegisteredSchoolAsync(stampedSchool);
              if (!res.ok) {
                const msg = res.error || `Não foi possível guardar "${updated.name}" na base de dados.`;
                setCloudWriteErrorBanner(msg);
                showGlobalSaveToast('error', msg);
                return;
              }
              const confirmedSchool = res.school || stampedSchool;
              refreshLinkedReactState(confirmedSchool, res.schools);
              const migratedCount = res.cascadeReport?.totalUpdated || 0;
              showGlobalSaveToast(
                'success',
                migratedCount > 0
                  ? `Alterações guardadas · ${migratedCount} registos migrados`
                  : 'Alterações guardadas'
              );
            } finally {
              hideGlobalSaveSpinner();
            }
          }}
          onDeleteSchool={(schoolId, schoolName) => {
            const nextSchools = deleteSchoolAndRelatedData(schoolId, schoolName);
            try {
              lastRawSyncRef.current.schools = JSON.stringify(nextSchools);
            } catch {}
            setAdminSchools(nextSchools);
            showGlobalSaveToast('success', `Escola "${schoolName}" removida.`);
          }}
          isLoggedIn={isSessionStarted}
          currentUser={currentUser}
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
          onUpdateDirector={async (updatedDir) => {
            const existingDir = adminDirectors.find((d) => d.id === updatedDir.id);
            const prevTs = Math.max(
              Number((existingDir as any)?._updatedAt || 0),
              Number((updatedDir as any)?._updatedAt || 0),
              Number((updatedDir.registrationData as any)?._updatedAt || 0)
            );
            const nowTs = prevTs > 1_000_000_000_000 ? Math.max(prevTs + 1000, Date.now()) : Date.now();
            const nowIso = new Date(nowTs).toISOString();
            const stampedDir = {
              ...updatedDir,
              updatedAt: nowIso,
              _updatedAt: nowTs,
              ...(updatedDir.registrationData
                ? {
                    registrationData: {
                      ...updatedDir.registrationData,
                      updatedAt: nowIso,
                      atualizadoEm: nowIso,
                      _updatedAt: nowTs,
                    },
                  }
                : {}),
            };
            showGlobalSaveSpinner('A guardar alterações do director...');
            try {
              const res = await saveDirectorToFirestore(stampedDir);
              if (!res.ok) {
                const msg = res.error || `Erro ao actualizar "${updatedDir.name}" na base de dados.`;
                setCloudWriteErrorBanner(msg);
                showGlobalSaveToast('error', msg);
                return;
              }
              const confirmedDir = { ...stampedDir, id: res.id || stampedDir.id };
              setAdminDirectors((prev) => {
                const exists = prev.some((d) => d.id === confirmedDir.id);
                const next = exists
                  ? prev.map((d) => (d.id === confirmedDir.id ? confirmedDir : d))
                  : [confirmedDir, ...prev];
                try {
                  const nextJson = JSON.stringify(next);
                  lastRawSyncRef.current.directors = nextJson;
                  localStorage.setItem('ucore_admin_directors', nextJson);
                } catch {}
                return next;
              });
              window.dispatchEvent(new CustomEvent('sigre-data-synced'));
              showGlobalSaveToast('success', 'Alterações guardadas');
            } finally {
              hideGlobalSaveSpinner();
            }
          }}
          onAddDirector={async (newDir) => {
            const nowTs = Date.now();
            const nowIso = new Date(nowTs).toISOString();
            const stampedDir = { ...newDir, updatedAt: nowIso, _updatedAt: nowTs };
            showGlobalSaveSpinner('A registar director...');
            try {
              const res = await saveDirectorToFirestore(stampedDir);
              if (!res.ok) {
                const msg = res.error || `Erro ao gravar director "${newDir.name}" na base de dados.`;
                setCloudWriteErrorBanner(msg);
                showGlobalSaveToast('error', msg);
                return;
              }
              const confirmedDir = { ...stampedDir, id: res.id || stampedDir.id };
              setAdminDirectors((prev) => {
                const next = [confirmedDir, ...prev.filter((d) => d.id !== confirmedDir.id)];
                try {
                  const nextJson = JSON.stringify(next);
                  lastRawSyncRef.current.directors = nextJson;
                  localStorage.setItem('ucore_admin_directors', nextJson);
                } catch {}
                return next;
              });
              showGlobalSaveToast('success', 'Alteração registada e protegida no SIGRE');
            } finally {
              hideGlobalSaveSpinner();
            }
          }}
          onNavigateToApprovals={() => {
            navigateInstant('admin-aprovacoes');
          }}
          isLoggedIn={isSessionStarted}
          currentUser={currentUser}
        />
      );
    }
    if (currentView === 'admin-professores') {
      return (
        <AdminTeachersPage
          onOpenGetStarted={() => handleOpenAuth('login')}
          teachers={adminTeachers}
          schools={adminSchools}
          onAddTeacherGlobal={async (newTeacher) => {
            let baseList = adminTeachers;
            try {
              const rawLatest = localStorage.getItem('ucore_admin_teachers');
              if (rawLatest) {
                const parsedLatest = JSON.parse(rawLatest);
                if (Array.isArray(parsedLatest) && parsedLatest.length > 0) {
                  baseList = parsedLatest;
                }
              }
            } catch {}
            const existing = baseList.find((t) => isSameCanonicalTeacher(t, newTeacher));
            const prevTeacherTs = Math.max(
              Number((existing as any)?._updatedAt || 0),
              Number((newTeacher as any)?._updatedAt || 0),
              Number((newTeacher.registrationData as any)?._updatedAt || 0)
            );
            const nowTs = prevTeacherTs > 1_000_000_000_000 ? Math.max(prevTeacherTs + 1000, Date.now()) : Date.now();
            const nowIso = new Date(nowTs).toISOString();
            const resolvedSchedule = Array.isArray(newTeacher.schedule)
              ? newTeacher.schedule
              : Array.isArray(existing?.schedule)
                ? existing.schedule
                : [];
            const resolvedScheduleUpdatedAt = Math.max(
              Number(newTeacher._scheduleUpdatedAt || 0),
              Number(newTeacher.registrationData?._scheduleUpdatedAt || 0),
              Number(existing?._scheduleUpdatedAt || 0),
              Number(existing?.registrationData?._scheduleUpdatedAt || 0)
            );
            const mergedReg =
              newTeacher.registrationData || existing?.registrationData
                ? {
                    ...(existing?.registrationData || {}),
                    ...(newTeacher.registrationData || {}),
                    schedule: resolvedSchedule,
                    ...(resolvedScheduleUpdatedAt > 0
                      ? { _scheduleUpdatedAt: resolvedScheduleUpdatedAt }
                      : {}),
                    _updatedAt: nowTs,
                    updatedAt: nowIso,
                    atualizadoEm: nowIso,
                  }
                : undefined;
            const mergedForSync: any = {
              ...(existing || {}),
              ...newTeacher,
              id: existing?.id || newTeacher.id,
              schoolId: newTeacher.schoolId || existing?.schoolId,
              schoolName: newTeacher.schoolName || existing?.schoolName,
              schedule: resolvedSchedule,
              ...(resolvedScheduleUpdatedAt > 0
                ? { _scheduleUpdatedAt: resolvedScheduleUpdatedAt }
                : {}),
              ...(mergedReg ? { registrationData: mergedReg } : {}),
              _updatedAt: nowTs,
              updatedAt: nowIso,
            };
            const res = await saveTeacherToFirestore(mergedForSync);
            if (!res.ok) {
              const msg = res.error || `Erro ao gravar alterações de "${newTeacher.name}" na base de dados.`;
              setCloudWriteErrorBanner(msg);
              showGlobalSaveToast('error', msg);
              return;
            }
            const nextList = [
              mergedForSync,
              ...baseList.filter((t) => !isSameCanonicalTeacher(t, mergedForSync)),
            ];
            try {
              const nextJson = JSON.stringify(nextList);
              lastRawSyncRef.current.teachers = nextJson;
              localStorage.setItem('ucore_admin_teachers', nextJson);
            } catch {}
            setAdminTeachers(nextList);
            setTeacherSyncTick((v) => v + 1);
            showToast(
              existing
                ? `Professor(a) "${newTeacher.name}" actualizado(a) e confirmado(a) na base de dados!`
                : `Professor(a) "${newTeacher.name}" cadastrado(a) na escola "${newTeacher.schoolName}" com sucesso!`
            );
          }}
          onOpenRegisterModal={() => setAdminModalType('teacher')}
          isLoggedIn={isSessionStarted}
          currentUser={currentUser}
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
            const existingSt = adminStudents.find((s) => s.id === student.id);
            const isUpdate = Boolean(existingSt);
            const prevStTs = Math.max(
              Number((existingSt as any)?._updatedAt || 0),
              Number((student as any)?._updatedAt || 0),
              Number((student.registrationData as any)?._updatedAt || 0)
            );
            const nowTs = prevStTs > 1_000_000_000_000 ? Math.max(prevStTs + 1000, Date.now()) : Date.now();
            const nowIso = new Date(nowTs).toISOString();
            const stampedStudent = {
              ...student,
              _updatedAt: nowTs,
              updatedAt: nowIso,
              ...(student.registrationData
                ? { registrationData: { ...student.registrationData, _updatedAt: nowTs, updatedAt: nowIso } }
                : {}),
            };
            const syncStudentsState = (record: AdminStudent) => {
              setAdminStudents((prev) => {
                const next = prev.some((s) => s.id === record.id)
                  ? prev.map((s) => (s.id === record.id ? { ...s, ...record } : s))
                  : [record, ...prev];
                try {
                  const nextJson = JSON.stringify(next);
                  lastRawSyncRef.current.students = nextJson;
                  localStorage.setItem('ucore_admin_students', nextJson);
                } catch {}
                return next;
              });
            };
            showGlobalSaveSpinner(isUpdate ? 'A actualizar matrícula...' : 'A guardar aluno...');
            try {
              const res = await saveStudentToFirestore(stampedStudent);
              if (!res.ok) {
                const msg = res.error || `Erro ao confirmar matrícula de "${student.name}" na base de dados.`;
                setCloudWriteErrorBanner(msg);
                showToast(msg);
                return { ok: false, error: msg };
              }
              syncStudentsState(stampedStudent);
              showToast(
                isUpdate
                  ? `Matrícula de "${student.name}" actualizada e confirmada na base de dados!`
                  : `Aluno(a) "${student.name}" matriculado(a) na escola "${student.schoolName}" e confirmado(a) na base de dados!`
              );
              return { ok: true };
            } finally {
              hideGlobalSaveSpinner();
            }
          }}
          isLoggedIn={isSessionStarted}
          currentUser={currentUser}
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
            navigateInstant('admin-estatisticas');
          }}
          onSelectPage={handleSelectPage}
          isLoggedIn={isSessionStarted}
          currentUser={currentUser}
          onNavigateToOwnProfile={() => {
            const own = getOwnProfileViewForUser(currentUser);
            navigateInstant(own);
          }}
          onBackToHome={() => {
            navigateInstant('home');
          }}
          onLogout={handleLogout}
          onOpenSettings={() => {
            setSettingsModalOpen(true);
          }}
          onOpenExcelExport={() => setIsExcelExportModalOpen(true)}
          onOpenBackupManager={() => setIsGlobalBackupModalOpen(true)}
          onOpenAuditLogs={() => setIsAuditLogsModalOpen(true)}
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
    if (currentView === 'admin-anuncios') {
      return (
        <AdminAnnouncementsPage
          onOpenGetStarted={() => handleOpenAuth('login')}
          isLoggedIn={isSessionStarted}
          availableSchools={adminSchools}
          currentUserEmail={currentUser?.email}
          currentUserName={currentUser?.firstName ? `${currentUser.firstName} ${currentUser.lastName || ''}`.trim() : undefined}
          currentUserRole={currentUser?.role || 'admin'}
          currentUser={currentUser}
          onNavigateToGrades={() => {
            navigateInstant('admin-estatisticas');
          }}
          onNavigateToMatriculas={() => {
            navigateInstant('admin-alunos');
          }}
        />
      );
    }
    if (
      (currentView === 'admin-aplicativos' || currentView === 'aplicativos') &&
      isAplicativosPageEnabled(appEnv)
    ) {
      return (
        <AdminAplicativosPage
          currentUser={currentUser}
          onNavigateView={(viewId) => navigateInstant(viewId)}
          onOpenBackupManager={stableOpenBackupManager}
          onOpenChat={stableOpenChat}
          onOpenSettings={stableOpenSettings}
          onGoHome={() => navigateInstant('admin-dashboard')}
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
            const nowTs = Date.now();
            const nowIso = new Date(nowTs).toISOString();
            const stampedDir = { ...director, _updatedAt: nowTs, updatedAt: nowIso };
            setAdminDirectors((prev) => {
              const dirEmail = (stampedDir.email || '').trim().toLowerCase();
              const filtered = prev.filter(
                (d) =>
                  d.id !== stampedDir.id &&
                  (!dirEmail || (d.email || '').trim().toLowerCase() !== dirEmail)
              );
              const next = [stampedDir, ...filtered];
              try {
                const nextJson = JSON.stringify(next);
                lastRawSyncRef.current.directors = nextJson;
                localStorage.setItem('ucore_admin_directors', nextJson);
              } catch {}
              return next;
            });
            if (stampedDir.schoolName) {
              setAdminSchools((prev) => {
                const next = prev.map((sc) => {
                  if (schoolsMatch(sc.name, stampedDir.schoolName, sc.id)) {
                    return { ...sc, directorName: stampedDir.name };
                  }
                  return sc;
                });
                try {
                  const nextJson = JSON.stringify(next);
                  lastRawSyncRef.current.schools = nextJson;
                  localStorage.setItem('ucore_admin_schools', nextJson);
                } catch {}
                return next;
              });
            }
            showToast(`Director(a) "${director.name}" homologado(a) no Sigre!`);
          }}
          onAddTeacherGlobal={(teacher) => {
            const nowTs = Date.now();
            const nowIso = new Date(nowTs).toISOString();
            let baseList = adminTeachers;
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
            const resolvedSchedule = Array.isArray(teacher.schedule)
              ? teacher.schedule
              : Array.isArray(existing?.schedule)
                ? existing.schedule
                : [];
            const resolvedScheduleUpdatedAt = Math.max(
              Number(teacher._scheduleUpdatedAt || 0),
              Number(teacher.registrationData?._scheduleUpdatedAt || 0),
              Number(existing?._scheduleUpdatedAt || 0),
              Number(existing?.registrationData?._scheduleUpdatedAt || 0)
            );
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
                teacher._assignmentsUpdatedAt || existing?._assignmentsUpdatedAt || nowTs,
              schedule: resolvedSchedule,
              ...(resolvedScheduleUpdatedAt > 0
                ? { _scheduleUpdatedAt: resolvedScheduleUpdatedAt }
                : {}),
              _updatedAt: teacher._updatedAt || nowTs,
              updatedAt: nowIso,
              registrationData: teacher.registrationData || existing?.registrationData,
            };
            const next = [merged, ...baseList.filter((t) => !isSameCanonicalTeacher(t, merged))];
            try {
              const nextJson = JSON.stringify(next);
              lastRawSyncRef.current.teachers = nextJson;
              localStorage.setItem('ucore_admin_teachers', nextJson);
            } catch {}
            setAdminTeachers(next);
            void saveTeacherToFirestore(merged).catch(() => {});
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
          onAddTeacherGlobal={async (teacher) => {
            const targetSchoolId =
              teacher.schoolId ||
              activeDirectorSchool?.id ||
              currentUser?.schoolId ||
              (currentUser?.role === 'admin' ? adminSchools[0]?.id : undefined);
            const targetSchoolName = teacher.schoolName || resolvedApprovalsSchoolName;
            let baseList = adminTeachers;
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
            const prevTeacherTs = Math.max(
              Number((existing as any)?._updatedAt || 0),
              Number((existing as any)?.registrationData?._updatedAt || 0),
              Number((teacher as any)?._updatedAt || 0),
              Number((teacher as any)?.registrationData?._updatedAt || 0)
            );
            const nowTs = Math.max(prevTeacherTs > 0 ? prevTeacherTs + 1000 : 0, Date.now());
            const nowIso = new Date(nowTs).toISOString();
            const resolvedSchedule = Array.isArray(teacher.schedule)
              ? teacher.schedule
              : Array.isArray(existing?.schedule)
                ? existing.schedule
                : [];
            const resolvedScheduleUpdatedAt = Math.max(
              Number(teacher._scheduleUpdatedAt || 0),
              Number(teacher.registrationData?._scheduleUpdatedAt || 0),
              Number(existing?._scheduleUpdatedAt || 0),
              Number(existing?.registrationData?._scheduleUpdatedAt || 0)
            );
            const mergedReg =
              teacher.registrationData || existing?.registrationData
                ? {
                    ...(existing?.registrationData || {}),
                    ...(teacher.registrationData || {}),
                    _updatedAt: nowTs,
                    updatedAt: nowIso,
                    atualizadoEm: nowIso,
                  }
                : undefined;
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
                teacher._assignmentsUpdatedAt || existing?._assignmentsUpdatedAt || nowTs,
              schedule: resolvedSchedule,
              ...(resolvedScheduleUpdatedAt > 0
                ? { _scheduleUpdatedAt: resolvedScheduleUpdatedAt }
                : {}),
              _updatedAt: nowTs,
              updatedAt: nowIso,
              ...(mergedReg ? { registrationData: mergedReg } : {}),
            };
            const next = [merged, ...baseList.filter((t) => !isSameCanonicalTeacher(t, merged))];
            try {
              const nextJson = JSON.stringify(next);
              lastRawSyncRef.current.teachers = nextJson;
              localStorage.setItem('ucore_admin_teachers', nextJson);
            } catch {}
            setAdminTeachers(next);
            const res = await saveTeacherToFirestore(merged);
            if (!res.ok) {
              const msg = res.error || `Erro ao guardar "${teacher.name}" na base de dados.`;
              setCloudWriteErrorBanner(msg);
              showGlobalSaveToast('error', msg);
              return;
            }
            showToast(`Professor(a) "${teacher.name}" integrado(a) e confirmado(a) na base de dados!`);
          }}
          onAddStudentGlobal={async (student) => {
            const existingStudent = adminStudents.find((s) => s.id === student.id);
            const prevStudentTs = Math.max(
              Number((existingStudent as any)?._updatedAt || 0),
              Number((existingStudent as any)?.registrationData?._updatedAt || 0),
              Number((student as any)?._updatedAt || 0),
              Number((student as any)?.registrationData?._updatedAt || 0)
            );
            const nowTs = Math.max(prevStudentTs > 0 ? prevStudentTs + 1000 : 0, Date.now());
            const nowIso = new Date(nowTs).toISOString();
            const stampedStudent = {
              ...student,
              _updatedAt: nowTs,
              updatedAt: nowIso,
              ...(student.registrationData
                ? {
                    registrationData: {
                      ...student.registrationData,
                      _updatedAt: nowTs,
                      updatedAt: nowIso,
                    },
                  }
                : {}),
            };
            const syncStudentsState = (record: AdminStudent) => {
              setAdminStudents((prev) => {
                const next = [record, ...prev.filter((s) => s.id !== record.id)];
                try {
                  const nextJson = JSON.stringify(next);
                  lastRawSyncRef.current.students = nextJson;
                  localStorage.setItem('ucore_admin_students', nextJson);
                } catch {}
                return next;
              });
            };
            showGlobalSaveSpinner('A guardar aluno...');
            try {
              const res = await saveStudentToFirestore(stampedStudent);
              if (!res.ok) {
                const msg = res.error || `Erro ao confirmar matrícula de "${student.name}" na base de dados.`;
                setCloudWriteErrorBanner(msg);
                showToast(msg);
                return { ok: false, error: msg };
              }
              syncStudentsState(stampedStudent);
              showToast(`Aluno(a) "${student.name}" matriculado(a) e confirmado(a) na base de dados!`);
              return { ok: true };
            } finally {
              hideGlobalSaveSpinner();
            }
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
            navigateInstant('diretor-salas');
          }}
          onNavigateToTeachers={() => {
            navigateInstant('diretor-professores');
          }}
          onNavigateToStudents={() => {
            navigateInstant('diretor-alunos');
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
            navigateInstant('diretor-presenca');
          }}
          onNavigateToApprovals={() => {
            navigateInstant('diretor-aprovacoes');
          }}
          onAddTeacherGlobal={async (teacher) => {
            const targetSchoolId =
              teacher.schoolId ||
              activeDirectorSchool?.id ||
              currentUser?.schoolId ||
              (currentUser?.role === 'admin' ? adminSchools[0]?.id : undefined);
            let baseList = adminTeachers;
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
            const prevTeacherTs = Math.max(
              Number((existing as any)?._updatedAt || 0),
              Number((existing as any)?.registrationData?._updatedAt || 0),
              Number((teacher as any)?._updatedAt || 0),
              Number((teacher as any)?.registrationData?._updatedAt || 0)
            );
            const nowTs = Math.max(prevTeacherTs > 0 ? prevTeacherTs + 1000 : 0, Date.now());
            const nowIso = new Date(nowTs).toISOString();
            const resolvedSchedule = Array.isArray(teacher.schedule)
              ? teacher.schedule
              : Array.isArray(existing?.schedule)
                ? existing.schedule
                : [];
            const resolvedScheduleUpdatedAt = Math.max(
              Number(teacher._scheduleUpdatedAt || 0),
              Number(teacher.registrationData?._scheduleUpdatedAt || 0),
              Number(existing?._scheduleUpdatedAt || 0),
              Number(existing?.registrationData?._scheduleUpdatedAt || 0)
            );
            const mergedReg =
              teacher.registrationData || existing?.registrationData
                ? {
                    ...(existing?.registrationData || {}),
                    ...(teacher.registrationData || {}),
                    schedule: resolvedSchedule,
                    ...(resolvedScheduleUpdatedAt > 0
                      ? { _scheduleUpdatedAt: resolvedScheduleUpdatedAt }
                      : {}),
                    _updatedAt: nowTs,
                    updatedAt: nowIso,
                    atualizadoEm: nowIso,
                  }
                : undefined;
            const mergedForSync: any = {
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
                teacher._assignmentsUpdatedAt || existing?._assignmentsUpdatedAt || nowTs,
              schedule: resolvedSchedule,
              ...(resolvedScheduleUpdatedAt > 0
                ? { _scheduleUpdatedAt: resolvedScheduleUpdatedAt }
                : {}),
              _updatedAt: nowTs,
              updatedAt: nowIso,
              ...(mergedReg ? { registrationData: mergedReg } : {}),
            };
            const nextList = [
              mergedForSync,
              ...baseList.filter((t) => !isSameCanonicalTeacher(t, mergedForSync)),
            ];
            try {
              const nextJson = JSON.stringify(nextList);
              lastRawSyncRef.current.teachers = nextJson;
              localStorage.setItem('ucore_admin_teachers', nextJson);
            } catch {}
            setAdminTeachers(nextList);
            setTeacherSyncTick((v) => v + 1);
            const res = await saveTeacherToFirestore(mergedForSync);
            if (!res.ok) {
              const msg = res.error || `Erro ao guardar atribuição de "${teacher.name}" na base de dados.`;
              setCloudWriteErrorBanner(msg);
              showGlobalSaveToast('error', msg);
              return;
            }
            showToast(
              `Professor(a) "${teacher.name}" guardado(a) e confirmado(a) na base de dados!`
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
            const existingStudent = adminStudents.find((s) => s.id === student.id);
            const isUpdate = Boolean(existingStudent);
            const prevStudentTs = Math.max(
              Number((existingStudent as any)?._updatedAt || 0),
              Number((existingStudent as any)?.registrationData?._updatedAt || 0),
              Number((student as any)?._updatedAt || 0),
              Number((student as any)?.registrationData?._updatedAt || 0)
            );
            const nowTs = Math.max(prevStudentTs > 0 ? prevStudentTs + 1000 : 0, Date.now());
            const nowIso = new Date(nowTs).toISOString();
            const stampedStudent = {
              ...student,
              _updatedAt: nowTs,
              updatedAt: nowIso,
              ...(student.registrationData
                ? {
                    registrationData: {
                      ...student.registrationData,
                      _updatedAt: nowTs,
                      updatedAt: nowIso,
                    },
                  }
                : {}),
            };
            const syncStudentsState = (record: AdminStudent) => {
              setAdminStudents((prev) => {
                const next = prev.some((s) => s.id === record.id)
                  ? prev.map((s) => (s.id === record.id ? { ...s, ...record } : s))
                  : [record, ...prev];
                try {
                  const nextJson = JSON.stringify(next);
                  lastRawSyncRef.current.students = nextJson;
                  localStorage.setItem('ucore_admin_students', nextJson);
                } catch {}
                return next;
              });
            };
            showGlobalSaveSpinner(isUpdate ? 'A actualizar matrícula...' : 'A guardar aluno...');
            try {
              const res = await saveStudentToFirestore(stampedStudent);
              if (!res.ok) {
                const msg = res.error || `Erro ao confirmar matrícula de "${student.name}" na base de dados.`;
                setCloudWriteErrorBanner(msg);
                showToast(msg);
                return { ok: false, error: msg };
              }
              syncStudentsState(stampedStudent);
              showToast(
                isUpdate
                  ? `Matrícula de "${student.name}" actualizada pela Direção Escolar e confirmada na base de dados!`
                  : `Aluno(a) "${student.name}" matriculado(a) pela Direção Escolar e confirmado(a) na base de dados!`
              );
              return { ok: true };
            } finally {
              hideGlobalSaveSpinner();
            }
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
          currentUser={currentUser}
          school={activeDirectorSchool}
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
            let baseList = adminTeachers;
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
            const prevTeacherTs = Math.max(
              Number((existing as any)?._updatedAt || 0),
              Number((existing as any)?.registrationData?._updatedAt || 0),
              Number((updatedTeacher as any)?._updatedAt || 0),
              Number((updatedTeacher as any)?.registrationData?._updatedAt || 0)
            );
            const nowTs = Math.max(prevTeacherTs > 0 ? prevTeacherTs + 1000 : 0, Date.now());
            const nowIso = new Date(nowTs).toISOString();
            const resolvedSchedule = Array.isArray(updatedTeacher.schedule)
              ? updatedTeacher.schedule
              : Array.isArray(existing?.schedule)
                ? existing.schedule
                : [];
            const resolvedScheduleUpdatedAt = Math.max(
              Number(updatedTeacher._scheduleUpdatedAt || 0),
              Number(updatedTeacher.registrationData?._scheduleUpdatedAt || 0),
              Number(existing?._scheduleUpdatedAt || 0),
              Number(existing?.registrationData?._scheduleUpdatedAt || 0)
            );
            const mergedReg =
              updatedTeacher.registrationData || existing?.registrationData
                ? {
                    ...(existing?.registrationData || {}),
                    ...(updatedTeacher.registrationData || {}),
                    schedule: resolvedSchedule,
                    ...(resolvedScheduleUpdatedAt > 0
                      ? { _scheduleUpdatedAt: resolvedScheduleUpdatedAt }
                      : {}),
                    _updatedAt: nowTs,
                    updatedAt: nowIso,
                    atualizadoEm: nowIso,
                  }
                : undefined;
            const mergedForSync: any = {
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
                updatedTeacher._assignmentsUpdatedAt || existing?._assignmentsUpdatedAt || nowTs,
              schedule: resolvedSchedule,
              ...(resolvedScheduleUpdatedAt > 0
                ? { _scheduleUpdatedAt: resolvedScheduleUpdatedAt }
                : {}),
              _updatedAt: nowTs,
              updatedAt: nowIso,
              ...(mergedReg ? { registrationData: mergedReg } : {}),
            };
            const nextList = [
              mergedForSync,
              ...baseList.filter((t) => !isSameCanonicalTeacher(t, mergedForSync)),
            ];
            try {
              const nextJson = JSON.stringify(nextList);
              lastRawSyncRef.current.teachers = nextJson;
              localStorage.setItem('ucore_admin_teachers', nextJson);
            } catch {}
            setAdminTeachers(nextList);
            setTeacherSyncTick((v) => v + 1);
            void saveTeacherToFirestore(mergedForSync).then((res) => {
              if (!res.ok) {
                const msg = res.error || `Erro ao gravar atribuição de "${updatedTeacher.name}" na base de dados.`;
                setCloudWriteErrorBanner(msg);
                showGlobalSaveToast('error', msg);
              }
            });
          }}
          onNavigateToPautas={(classe, turma, regimePedagogico) => {
            if (classe || turma) {
              setDirectorPautaTarget({
                classe: classe || '4ª Classe',
                turma: turma || 'Turma A',
                regimePedagogico,
              });
            }
            navigateInstant('diretor-pautas');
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
          initialRegimePedagogico={directorPautaTarget.regimePedagogico}
          currentUser={currentUser}
        />
      );
    }
    if (currentView === 'diretor-secretaria' || currentView === 'secretaria-escolar') {
      const activeDirectorSchool = getActiveDirectorSchool(
        adminSchools,
        currentUser?.schoolName,
        currentUser?.schoolId,
        currentUser?.role !== 'admin'
      );
      const secSchoolName =
        activeDirectorSchool?.name ||
        currentUser?.schoolName ||
        (currentUser?.role === 'admin' ? adminSchools[0]?.name : '') ||
        'Escola Primária do Quêssua';
      const normSchool = secSchoolName.trim().toLowerCase();
      const scopedStudents = (adminStudents || [])
        .filter((s) => {
          if (currentUser?.role === 'admin') return true;
          const stSchool = String(s.schoolName || '').trim().toLowerCase();
          return !stSchool || stSchool === normSchool || (currentUser?.schoolId && s.schoolId === currentUser.schoolId);
        })
        .map((s) => ({
          id: s.id,
          name: s.name,
          gradeClass: s.gradeClass,
          turma: s.turma,
          shift: (s as any).shift || (s as any).turno || 'Manhã',
          gender: s.gender,
          birthDate: (s as any).birthDate || (s as any).dataNascimento,
          fatherName: (s as any).fatherName || (s as any).nomePai,
          motherName: (s as any).motherName || (s as any).nomeMae,
          guardianName: (s as any).guardianName || (s as any).encarregado,
          guardianPhone: (s as any).guardianPhone || (s as any).telefoneEncarregado || s.phone,
          biNumber: (s as any).biNumber || (s as any).numeroBI,
          processNumber: (s as any).processNumber || s.id,
          schoolName: s.schoolName || secSchoolName,
          status: s.status || 'Activo',
        }));

      return (
        <SchoolSecretariatHub
          currentUser={currentUser}
          schoolName={secSchoolName}
          students={scopedStudents}
          directorName={resolveSchoolDirectorName(activeDirectorSchool, secSchoolName)}
          directorSignatureUrl={
            currentUser?.role === 'diretor' ? currentUser.signatureDataUrl : undefined
          }
          directorAutoApplySignature={
            currentUser?.role === 'diretor'
              ? currentUser.autoApplySignatureOnPdf !== false
              : true
          }
          secretarySignatureUrl={
            currentUser?.schoolRole === 'secretario_escolar'
              ? currentUser.signatureDataUrl
              : undefined
          }
          secretaryAutoApplySignature={
            currentUser?.schoolRole === 'secretario_escolar'
              ? currentUser.autoApplySignatureOnPdf !== false
              : true
          }
          onUpdateStudentStatus={(stu, nextStatus) => {
            const label = nextStatus === 'transferido' ? 'Transferido' : nextStatus;
            setAdminStudents((prev) =>
              prev.map((s) => (s.id === stu.id ? { ...s, status: label } : s))
            );
          }}
        />
      );
    }
    if (
      currentView === 'admin-auditoria' ||
      currentView === 'diretor-auditoria' ||
      currentView === 'professor-auditoria' ||
      currentView === 'auditoria'
    ) {
      const auditMode =
        currentUser?.role === 'admin'
          ? 'dmeq'
          : currentUser?.role === 'diretor'
            ? currentUser?.schoolRole === 'subdiretor_pedagogico' ||
              currentUser?.schoolRole === 'subdiretor_administrativo'
              ? 'subdirector'
              : 'director'
            : 'professor';
      return (
        <ScopedAuditPanel
          mode={auditMode}
          currentUser={currentUser}
          schoolNames={adminSchools.map((s) => s.name).filter(Boolean)}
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
            navigateInstant(own);
          }}
          onBackToHome={() => {
            navigateInstant('home');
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
            schoolId={activeDirectorSchool?.id || currentUser?.schoolId}
            directorName={resolveSchoolDirectorName(activeDirectorSchool, attendanceSchoolName)}
            currentUser={currentUser}
            onBackToTeachers={() => {
              navigateInstant('diretor-professores');
            }}
            onNavigateToDashboard={() => {
              navigateInstant('diretor-estatisticas');
            }}
          />
        </div>
      );
    }

    if (
      currentView === 'diretor-comunicados' ||
      currentView === 'professor-comunicados' ||
      currentView === 'comunicados'
    ) {
      const isTeacherViewer = currentUser?.role === 'professor' || currentView === 'professor-comunicados';
      const schoolCargo = currentUser ? inferSchoolStaffRole(currentUser) : 'diretor_geral';
      const canConfirm = !isTeacherViewer && schoolCargo !== 'coordenador_pedagogico';
      return (
        <SchoolAnnouncementsPage
          viewerRole={isTeacherViewer ? 'professor' : 'diretor'}
          schoolId={currentUser?.schoolId}
          schoolName={currentUser?.schoolName}
          userEmail={currentUser?.email}
          currentUserName={currentUser?.name}
          teacherId={currentUser?.id || currentUser?.email}
          canConfirmCompliance={canConfirm}
          onNavigateToSection={(targetView) => navigateInstant(targetView)}
          showToast={showToast}
        />
      );
    }

    // 2. Teacher & Student Pages
    if (currentView === 'professor-estatisticas') {
      const assignedLabel =
        loggedInTeacherScope.assignments.length > 0
          ? loggedInTeacherScope.assignments.map((a) => `${a.gradeClass}, ${a.turma}`).join(', ')
          : '';
      return (
        <div className="w-full">
          <Hero
            onOpenGetStarted={() => handleOpenAuth('login')}
            customTitle="Estatísticas da Turma"
            customSubtitle={assignedLabel || 'Sem turma atribuída'}
            breadcrumbs={[
              { label: 'Início', onClick: () => navigateInstant('home', 'home') },
              { label: 'Estatísticas' },
            ]}
            isLoggedIn={isSessionStarted}
          />
          <TeacherStatisticsPage
            onNavigateToClass={() => {
              navigateInstant('professor-turma');
            }}
            onNavigateToTeacherProfile={() => {
              navigateInstant('professor-perfil');
            }}
            onNavigateToStudent={(studentId) => {
              if (studentId) {
                const found = scopedTeacherStudents.find((s) => s.id === studentId);
                if (found) setSelectedStudent(found);
              }
              navigateInstant('aluno-perfil');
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
          ? loggedInTeacherScope.assignments.map((a) => `${a.gradeClass}, ${a.turma}`).join(', ')
          : '';
      return (
        <div className="w-full">
          <Hero
            onOpenGetStarted={() => handleOpenAuth('login')}
            customTitle="Minha Turma"
            customSubtitle={assignedLabel || 'Sem turma atribuída'}
            breadcrumbs={[
              { label: 'Início', onClick: () => navigateInstant('home', 'home') },
              { label: 'Estatísticas', onClick: () => navigateInstant('professor-estatisticas') },
              { label: 'Minha Turma' },
            ]}
            isLoggedIn={isSessionStarted}
          />
          <TeacherClassPage
            onBackToStats={() => {
              navigateInstant('professor-estatisticas');
            }}
            onNavigateToAttendance={() => {
              navigateInstant('professor-presenca');
            }}
            onSelectStudent={(student) => {
              setSelectedStudent(student);
              navigateInstant('aluno-perfil');
            }}
            onAddStudent={async (newStudentData) => {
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
              const existingTeacherSt = teacherStudents.find((s) => s.id === ensuredId);
              const existingAdminSt = adminStudents.find((s) => s.id === ensuredId);
              const isUpdate = Boolean(existingTeacherSt || existingAdminSt);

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
                    telefone: newStudentData.telefone || '',
                    endereco: newStudentData.endereco || 'Quêssua, Malanje',
                  });

              const nextClasse =
                savedTeacherStudent.classeEtapaModulo || savedTeacherStudent.classe || '4ª Classe';
              const nextDisciplinas = getDisciplinasForClass(nextClasse);
              const preservedGrades =
                existingTeacherSt && existingTeacherSt.grades?.length
                  ? nextClasse === existingTeacherSt.classe
                    ? existingTeacherSt.grades
                    : nextDisciplinas.map((disc) => {
                        const prevGrade = existingTeacherSt.grades.find((g) => g.subject === disc);
                        return (
                          prevGrade || {
                            subject: disc,
                            p1: 0,
                            p2: 0,
                            trabalho: 0,
                            media: 0,
                            status: 'Recuperação' as const,
                          }
                        );
                      })
                  : nextDisciplinas.map((disc) => ({
                      subject: disc,
                      p1: 0,
                      p2: 0,
                      trabalho: 0,
                      media: 0,
                      status: 'Recuperação' as const,
                    }));

              const newStudent: StudentProfile & {
                escola?: string;
                schoolName?: string;
                schoolId?: string;
                registrationData?: any;
              } = {
                ...(existingTeacherSt || {}),
                id: savedTeacherStudent.id || ensuredId,
                name: savedTeacherStudent.nomeCompleto || savedTeacherStudent.name,
                escola: savedTeacherStudent.escola || resolvedSchoolName,
                schoolName: savedTeacherStudent.escola || resolvedSchoolName,
                schoolId: savedTeacherStudent.schoolId || resolvedSchoolId,
                registrationData: savedTeacherStudent,
                numeroChamada: existingTeacherSt?.numeroChamada ?? teacherStudents.length + 1,
                sala: savedTeacherStudent.sala || 'Sala 04',
                turma: savedTeacherStudent.turma || 'Turma 1',
                periodo: (savedTeacherStudent.turno as any) || (savedTeacherStudent.periodo as any) || 'Manhã',
                classe: nextClasse,
                genero: savedTeacherStudent.genero === 'M' ? 'M' : 'F',
                idade: savedTeacherStudent.idade,
                dataNascimento: savedTeacherStudent.dataNascimento,
                albinismo: Boolean(savedTeacherStudent.albinismo),
                temNecessidadesEspeciais: Boolean(savedTeacherStudent.temNecessidadesEspeciais),
                tiposDeficiencia: savedTeacherStudent.tiposDeficiencia,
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
                presencaPercent: existingTeacherSt?.presencaPercent ?? 100,
                faltas: existingTeacherSt?.faltas ?? 0,
                disciplinas: nextDisciplinas,
                grades: preservedGrades,
              };

              const adminStudentPayload: AdminStudent = {
                id: savedTeacherStudent.id!,
                name: savedTeacherStudent.nomeCompleto || savedTeacherStudent.name,
                gender: savedTeacherStudent.genero === 'M' ? 'M' : 'F',
                gradeClass: nextClasse,
                room: savedTeacherStudent.sala || 'Sala 04',
                turma: savedTeacherStudent.turma || 'Turma A',
                guardianName: savedTeacherStudent.encarregado || 'Encarregado de Educação',
                location: savedTeacherStudent.endereco || 'Quêssua, Malanje',
                presenceRate: existingAdminSt?.presenceRate ?? existingTeacherSt?.presencaPercent ?? 100,
                hasDocuments: savedTeacherStudent.tipoDocumento !== 'sem Documento',
                documentType: savedTeacherStudent.tipoDocumento,
                numeroDocumento: savedTeacherStudent.numeroDocumento,
                dataNascimento: savedTeacherStudent.dataNascimento,
                idade: savedTeacherStudent.idade,
                albinismo: Boolean(savedTeacherStudent.albinismo),
                condicaoMatricula: savedTeacherStudent.condicaoMatricula,
                foto: savedTeacherStudent.foto,
                anexoDocumentoNome: savedTeacherStudent.anexoDocumentoNome,
                performanceScore: existingAdminSt?.performanceScore ?? 0,
                schoolName: savedTeacherStudent.escola,
                schoolId: savedTeacherStudent.schoolId,
                schoolType: savedTeacherStudent.naturezaEscola || 'Pública',
                registrationData: savedTeacherStudent,
              };

              showGlobalSaveSpinner(isUpdate ? 'A actualizar matrícula...' : 'A guardar aluno...');
              try {
                const res = await saveStudentToFirestore(adminStudentPayload);
                if (!res.ok) {
                  const msg = res.error || `Erro ao sincronizar matrícula de "${newStudent.name}" na nuvem.`;
                  setCloudWriteErrorBanner(msg);
                  showToast(msg);
                  return;
                }
                setTeacherStudents((prev) =>
                  prev.some((s) => s.id === newStudent.id)
                    ? prev.map((s) => (s.id === newStudent.id ? newStudent : s))
                    : [newStudent, ...prev]
                );
                setSelectedStudent((prev) => (prev && prev.id === newStudent.id ? newStudent : prev));
                setAdminStudents((prev) =>
                  prev.some((s) => s.id === adminStudentPayload.id)
                    ? prev.map((s) => (s.id === adminStudentPayload.id ? { ...s, ...adminStudentPayload } : s))
                    : [adminStudentPayload, ...prev]
                );
                showToast(
                  isUpdate
                    ? `Matrícula de ${newStudent.name} actualizada e sincronizada com sucesso!`
                    : `Aluno(a) ${newStudent.name} matriculado(a) com sucesso!`
                );
              } finally {
                hideGlobalSaveSpinner();
              }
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
            breadcrumbs={[
              { label: 'Início', onClick: () => navigateInstant('home', 'home') },
              { label: 'Minha Turma', onClick: () => navigateInstant('professor-turma') },
              { label: 'Chamada Diária' },
            ]}
            isLoggedIn={isSessionStarted}
            compact={true}
          />
          <TeacherAttendancePage
            onBackToClass={() => {
              navigateInstant('professor-turma');
            }}
            onNavigateToStudent={(studentId) => {
              if (studentId) {
                const found = scopedTeacherStudents.find((s) => s.id === studentId);
                if (found) setSelectedStudent(found);
              }
              navigateInstant('aluno-perfil');
            }}
            students={scopedTeacherStudents}
            teacherName={teacherProfile.name}
            turmaName={teacherProfile.turma}
            schoolName={teacherProfile.escola || currentUser?.schoolName}
            schoolId={currentUser?.schoolId}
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
            breadcrumbs={[
              { label: 'Início', onClick: () => navigateInstant('home', 'home') },
              { label: 'Estatísticas', onClick: () => navigateInstant('professor-estatisticas') },
              { label: 'Perfil do Professor' },
            ]}
            compact={true}
            isLoggedIn={isSessionStarted}
          />
          <TeacherProfilePage
            onBackToStats={() => {
              navigateInstant('professor-estatisticas');
            }}
            onNavigateToClass={() => {
              navigateInstant('professor-turma');
            }}
            teacher={teacherProfile}
            students={scopedTeacherStudents}
            currentUser={currentUser}
            onNavigateToOwnProfile={() => {
              const own = getOwnProfileViewForUser(currentUser);
              navigateInstant(own);
            }}
            onBackToHome={() => {
              navigateInstant('home');
            }}
            onLogout={handleLogout}
            onUpdateTeacher={async (updated) => {
              const nowTs = Date.now();
              const nowIso = new Date(nowTs).toISOString();
              const nextTeacher = { ...teacherProfile, ...updated, updatedAt: nowIso, _updatedAt: nowTs };
              showGlobalSaveSpinner('A guardar alterações...');
              try {
                const res = await saveTeacherToFirestore(nextTeacher as any);
                if (!res.ok) {
                  const msg = res.error || 'Não foi possível confirmar a gravação do docente na base de dados.';
                  setCloudWriteErrorBanner(msg);
                  showGlobalSaveToast('error', msg);
                  return;
                }
                setTeacherProfile(nextTeacher);
                setAdminTeachers((prev) => {
                  const next = prev.map((t) =>
                    t && isSameCanonicalTeacher(t, nextTeacher) ? { ...t, ...nextTeacher } : t
                  );
                  try {
                    const nextJson = JSON.stringify(next);
                    lastRawSyncRef.current.teachers = nextJson;
                    localStorage.setItem('ucore_admin_teachers', nextJson);
                  } catch {}
                  return next;
                });
                try {
                  const rawDirT = localStorage.getItem('ucore_director_teachers_v1');
                  const dirT = rawDirT ? JSON.parse(rawDirT) : [];
                  if (Array.isArray(dirT)) {
                    const updatedDirT = dirT.map((t: any) =>
                      t && isSameCanonicalTeacher(t, nextTeacher) ? { ...t, ...nextTeacher } : t
                    );
                    const nextDirJson = JSON.stringify(updatedDirT);
                    lastRawSyncRef.current.dirTeachers = nextDirJson;
                    localStorage.setItem('ucore_director_teachers_v1', nextDirJson);
                  }
                  window.dispatchEvent(new CustomEvent('ucore-teachers-updated'));
                } catch {}
                showGlobalSaveToast('success', 'Alterações guardadas');
              } finally {
                hideGlobalSaveSpinner();
              }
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
            compact="ultra"
            breadcrumbs={[
              { label: 'Início', onClick: () => navigateInstant('home', 'home') },
              { label: 'Minha Turma', onClick: () => navigateInstant('professor-turma') },
              { label: selectedStudent?.name || 'Aluno' },
            ]}
            isLoggedIn={isSessionStarted}
          />
          <StudentProfilePage
            student={selectedStudent}
            allStudents={scopedTeacherStudents}
            currentUser={currentUser}
            onBack={() => {
              navigateInstant('professor-turma');
            }}
            onSelectAnotherStudent={(st) => {
              setSelectedStudent(st);
            }}
            onSaveStudent={async (updated) => {
              const isProfessorUser = currentUser?.role === 'professor';
              const updatedAny = updated as StudentProfile & {
                escola?: string;
                schoolName?: string;
                schoolId?: string;
                registrationData?: StudentRegistrationData;
              };
              const regData = updatedAny.registrationData;
              const nowTs = Date.now();
              const nowIso = new Date(nowTs).toISOString();

              setTeacherStudents((prev) => {
                const next = prev.map((s) => {
                  if (s.id !== updated.id) return s;
                  return isProfessorUser ? { ...updated, _updatedAt: nowTs, updatedAt: nowIso } : { ...updated, grades: s.grades, _updatedAt: nowTs, updatedAt: nowIso };
                });
                try {
                  const nextJson = JSON.stringify(next);
                  lastRawSyncRef.current.teacherStudents = nextJson;
                  localStorage.setItem('ucore_teacher_students', nextJson);
                } catch {}
                return next;
              });
              setSelectedStudent((prev) =>
                isProfessorUser
                  ? updated
                  : { ...updated, grades: prev?.grades || updated.grades }
              );

              let existingAdmin = adminStudents.find((st) => st.id === updated.id);
              if (!existingAdmin) {
                try {
                  const rawStored = localStorage.getItem('ucore_admin_students');
                  const parsedStored = rawStored ? JSON.parse(rawStored) : [];
                  if (Array.isArray(parsedStored)) {
                    existingAdmin = parsedStored.find((st: any) => st?.id === updated.id);
                  }
                } catch {}
              }

              const resolvedSchoolName =
                regData?.escola ||
                updatedAny.escola ||
                updatedAny.schoolName ||
                existingAdmin?.schoolName ||
                currentUser?.schoolName ||
                'Unidade Escolar';
              const resolvedSchoolId =
                regData?.schoolId || updatedAny.schoolId || existingAdmin?.schoolId || currentUser?.schoolId;

              const mergedReg: StudentRegistrationData = {
                ...(existingAdmin?.registrationData || ({} as StudentRegistrationData)),
                ...(regData || {}),
                id: updated.id,
                name: updated.name || existingAdmin?.name || '',
                nomeCompleto: regData?.nomeCompleto || updated.name || existingAdmin?.name || '',
                genero: updated.genero === 'M' ? 'M' : 'F',
                classeEtapaModulo: regData?.classeEtapaModulo || updated.classe || existingAdmin?.gradeClass || '1.ª Classe',
                classe: updated.classe || existingAdmin?.gradeClass || '1.ª Classe',
                turma: updated.turma || existingAdmin?.turma || 'Turma A',
                sala: updated.sala || existingAdmin?.room || 'Sala 01',
                periodo: (updated.periodo as any) || existingAdmin?.registrationData?.periodo || 'Manhã',
                turno: (updated.periodo as any) || existingAdmin?.registrationData?.turno || 'Manhã',
                tipoDocumento: (updated.tipoDocumento as any) || existingAdmin?.documentType || 'BI',
                numeroDocumento: updated.numeroDocumento ?? existingAdmin?.numeroDocumento,
                dataNascimento: updated.dataNascimento || existingAdmin?.dataNascimento || '2016-05-10',
                idade: updated.idade ?? existingAdmin?.idade ?? 10,
                albinismo: Boolean(updated.albinismo ?? existingAdmin?.albinismo),
                condicaoMatricula: updated.condicaoMatricula || existingAdmin?.condicaoMatricula || 'primeira_vez',
                encarregado: updated.encarregado || existingAdmin?.guardianName || '',
                telefone: updated.telefone || existingAdmin?.registrationData?.telefone || '',
                endereco: updated.endereco || existingAdmin?.location || '',
                foto: updated.foto ?? existingAdmin?.foto,
                anexoDocumentoNome: updated.anexoDocumentoNome ?? existingAdmin?.anexoDocumentoNome,
                escola: resolvedSchoolName,
                schoolId: resolvedSchoolId,
                updatedAt: nowIso,
                ...( { _updatedAt: nowTs } as any ),
              } as StudentRegistrationData;

              const mergedForCloud: AdminStudent & { _updatedAt?: number; updatedAt?: string } = {
                ...(existingAdmin || ({} as AdminStudent)),
                id: updated.id,
                name: updated.name || existingAdmin?.name || '',
                gender: updated.genero === 'M' ? 'M' : 'F',
                gradeClass: updated.classe || existingAdmin?.gradeClass || '1.ª Classe',
                room: updated.sala || existingAdmin?.room || 'Sala 01',
                turma: updated.turma || existingAdmin?.turma || 'Turma A',
                guardianName: updated.encarregado || existingAdmin?.guardianName || '',
                location: updated.endereco || existingAdmin?.location || '',
                presenceRate: existingAdmin?.presenceRate ?? updated.presencaPercent ?? 98,
                performanceScore: existingAdmin?.performanceScore ?? 0,
                hasDocuments:
                  typeof updated.temDocumentos === 'boolean'
                    ? updated.temDocumentos
                    : existingAdmin?.hasDocuments ?? (updated.tipoDocumento !== 'sem Documento'),
                documentType: updated.tipoDocumento || existingAdmin?.documentType || 'BI',
                numeroDocumento: updated.numeroDocumento ?? existingAdmin?.numeroDocumento,
                dataNascimento: updated.dataNascimento || existingAdmin?.dataNascimento,
                idade: updated.idade ?? existingAdmin?.idade,
                albinismo: Boolean(updated.albinismo ?? existingAdmin?.albinismo),
                condicaoMatricula: updated.condicaoMatricula || existingAdmin?.condicaoMatricula,
                foto: updated.foto ?? existingAdmin?.foto,
                anexoDocumentoNome: updated.anexoDocumentoNome ?? existingAdmin?.anexoDocumentoNome,
                schoolName: resolvedSchoolName,
                schoolId: resolvedSchoolId,
                schoolType: regData?.naturezaEscola || existingAdmin?.schoolType || 'Pública',
                registrationData: mergedReg,
                _updatedAt: nowTs,
                updatedAt: nowIso,
              };

              setAdminStudents((prev) => {
                const exists = prev.some((st) => st.id === updated.id);
                const next = exists
                  ? prev.map((st) => (st.id === updated.id ? { ...st, ...mergedForCloud } : st))
                  : [mergedForCloud, ...prev];
                try {
                  const nextJson = JSON.stringify(next);
                  lastRawSyncRef.current.students = nextJson;
                  localStorage.setItem('ucore_admin_students', nextJson);
                } catch {}
                return next;
              });

              try {
                ['ucore_registered_students_v2', 'ucore_admin_students', 'ucore_director_students'].forEach((storageKey) => {
                  const raw = localStorage.getItem(storageKey);
                  const arr = raw ? JSON.parse(raw) : [];
                  if (!Array.isArray(arr)) return;
                  let touched = false;
                  const nextArr = arr.map((item: any) => {
                    if (!item || item.id !== updated.id) return item;
                    touched = true;
                    return {
                      ...item,
                      ...(storageKey === 'ucore_registered_students_v2' ? mergedReg : {}),
                      name: updated.name || item.name,
                      nomeCompleto: mergedReg.nomeCompleto || updated.name || item.nomeCompleto,
                      genero: updated.genero || item.genero,
                      gender: updated.genero === 'M' ? 'M' : 'F',
                      classe: updated.classe || item.classe,
                      classeEtapaModulo: mergedReg.classeEtapaModulo || updated.classe || item.classeEtapaModulo,
                      gradeClass: updated.classe || item.gradeClass,
                      turma: updated.turma || item.turma,
                      sala: updated.sala || item.sala,
                      room: updated.sala || item.room,
                      periodo: updated.periodo || item.periodo,
                      turno: updated.periodo || item.turno,
                      tipoDocumento: updated.tipoDocumento || item.tipoDocumento,
                      documentType: updated.tipoDocumento || item.documentType,
                      numeroDocumento: updated.numeroDocumento ?? item.numeroDocumento,
                      hasDocuments:
                        typeof updated.temDocumentos === 'boolean'
                          ? updated.temDocumentos
                          : item.hasDocuments,
                      dataNascimento: updated.dataNascimento || item.dataNascimento,
                      idade: updated.idade ?? item.idade,
                      albinismo: Boolean(updated.albinismo ?? item.albinismo),
                      condicaoMatricula: updated.condicaoMatricula || item.condicaoMatricula,
                      encarregado: updated.encarregado || item.encarregado,
                      guardianName: updated.encarregado || item.guardianName,
                      telefone: updated.telefone || item.telefone,
                      endereco: updated.endereco || item.endereco,
                      location: updated.endereco || item.location,
                      foto: updated.foto ?? item.foto,
                      anexoDocumentoNome: updated.anexoDocumentoNome ?? item.anexoDocumentoNome,
                      escola: resolvedSchoolName,
                      schoolName: resolvedSchoolName,
                      schoolId: resolvedSchoolId,
                      registrationData: mergedReg,
                      _updatedAt: nowTs,
                      updatedAt: nowIso,
                    };
                  });
                  if (!touched && (storageKey === 'ucore_registered_students_v2' || storageKey === 'ucore_admin_students')) {
                    nextArr.unshift(storageKey === 'ucore_registered_students_v2' ? mergedReg : mergedForCloud);
                    touched = true;
                  }
                  if (touched) {
                    const nextJson = JSON.stringify(nextArr);
                    if (storageKey === 'ucore_admin_students') {
                      lastRawSyncRef.current.students = nextJson;
                    }
                    localStorage.setItem(storageKey, nextJson);
                  }
                });
              } catch {}

              const saveRes = await saveStudentToFirestore(mergedForCloud);
              if (!saveRes.ok) {
                const msg = saveRes.error || `Erro ao guardar alterações de "${updated.name}" na base de dados.`;
                setCloudWriteErrorBanner(msg);
                showGlobalSaveToast('error', msg);
                showToast(msg);
                return;
              }
              showGlobalSaveToast('success', 'Alterações guardadas');
              showToast(`Ficha de ${updated.name} actualizada e sincronizada com sucesso!`);
            }}
          />
        </div>
      );
    }

    // 3. Real-Time Virtual Meetings & Video Conferences (Zoom Style)
    if (currentView === 'reunioes' || currentView === 'reunioes-salas') {
      const meetingsAccessCheck = canUserAccessView(currentUser ?? null, currentView);
      if (!isSessionStarted || !meetingsAccessCheck.allowed) {
        return (
          <AccessDeniedGuard
            currentUser={currentUser}
            attemptedView={currentView}
            reason={
              meetingsAccessCheck.reason ||
              'As Reuniões e Salas Virtuais estão disponíveis apenas para contas institucionais autenticadas.'
            }
            onNavigateToOwnProfile={() => {
              const own = getOwnProfileViewForUser(currentUser);
              navigateInstant(own);
            }}
            onBackToHome={() => {
              navigateInstant('home', 'home');
            }}
            onLogout={handleLogout}
            onNavigateToLogin={() => handleOpenAuth('login')}
          />
        );
      }
      return (
        <MeetingsHubPage
          currentUser={currentUser}
          onJoinMeeting={(roomId, title, initialVideo) => {
            handleOpenMeeting(roomId, title, initialVideo);
          }}
        />
      );
    }

    // Acervo Curricular INIDE (Materiais e Programas)
    if (
      currentView === 'materiais-programas' ||
      currentView === 'acervo-inide' ||
      currentView === 'inide'
    ) {
      const inideAccessCheck = canUserAccessView(currentUser ?? null, 'materiais-programas');
      if (!isSessionStarted || !inideAccessCheck.allowed) {
        return (
          <AccessDeniedGuard
            currentUser={currentUser}
            attemptedView={currentView}
            reason={
              inideAccessCheck.reason ||
              'O Acervo Curricular INIDE (Materiais e Programas) está disponível para utilizadores autenticados da rede.'
            }
            onNavigateToOwnProfile={() => {
              const own = getOwnProfileViewForUser(currentUser);
              navigateInstant(own);
            }}
            onBackToHome={() => {
              navigateInstant('home', 'home');
            }}
            onLogout={handleLogout}
            onNavigateToLogin={() => handleOpenAuth('login')}
          />
        );
      }
      return <InideMaterialsPage currentUser={currentUser} />;
    }

    // Fluxo de Pedido de Vaga: Serviços SIGRE apenas para DME; restantes utilizadores acedem via Serviços Rápidos
    if (
      currentView === 'cadastro-docente' ||
      currentView === 'pedido-vaga' ||
      currentView === 'pedidos-vaga'
    ) {
      const canAccessSigreVagaAdmin = Boolean(
        isSessionStarted &&
          currentUser &&
          canUserAccessView(currentUser, 'cadastro-docente').allowed
      );
      if (canAccessSigreVagaAdmin) {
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
      return (
        <QuickServicesPage
          key="quick-services-page-pedido-vaga"
          currentUser={currentUser}
          initialServiceType="PEDIDO_VAGA"
          initialPageView="form"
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
            onNavigateToOwnProfile={() => {
              const own = getOwnProfileViewForUser(currentUser);
              navigateInstant(own);
            }}
            onBackToHome={() => {
              navigateInstant('home', 'home');
            }}
            onLogout={handleLogout}
            onNavigateToLogin={() => handleOpenAuth('login')}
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
            onNavigateToOwnProfile={() => {
              const own = getOwnProfileViewForUser(currentUser);
              navigateInstant(own);
            }}
            onBackToHome={() => {
              navigateInstant('home', 'home');
            }}
            onLogout={handleLogout}
            onNavigateToLogin={() => handleOpenAuth('login')}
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
            customTitle="Sobre o SIGRE"
            breadcrumbs={[
              { label: 'Início', onClick: () => { setCurrentView('home'); setCurrentPage('home'); window.scrollTo({ top: 0, behavior: 'auto' }); } },
              { label: 'Sobre' },
            ]}
            isLoggedIn={isSessionStarted}
          />
          <AboutPlatformPage
            onNavigateTerms={() => { setCurrentView('termos'); window.scrollTo({ top: 0, behavior: 'auto' }); }}
            onNavigatePrivacy={() => { setCurrentView('privacidade'); window.scrollTo({ top: 0, behavior: 'auto' }); }}
            onNavigateSecurity={() => { setCurrentView('seguranca'); window.scrollTo({ top: 0, behavior: 'auto' }); }}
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
            breadcrumbs={[
              { label: 'Início', onClick: () => { setCurrentView('home'); setCurrentPage('home'); window.scrollTo({ top: 0, behavior: 'auto' }); } },
              { label: 'Termos de Utilização' },
            ]}
            isLoggedIn={isSessionStarted}
          />
          <TermsOfUsePage
            onNavigateHome={() => { setCurrentView('home'); setCurrentPage('home'); window.scrollTo({ top: 0, behavior: 'auto' }); }}
            onNavigateAbout={() => { setCurrentView('sobre'); window.scrollTo({ top: 0, behavior: 'auto' }); }}
            onNavigatePrivacy={() => { setCurrentView('privacidade'); window.scrollTo({ top: 0, behavior: 'auto' }); }}
            onNavigateSecurity={() => { setCurrentView('seguranca'); window.scrollTo({ top: 0, behavior: 'auto' }); }}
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
            breadcrumbs={[
              { label: 'Início', onClick: () => { setCurrentView('home'); setCurrentPage('home'); window.scrollTo({ top: 0, behavior: 'auto' }); } },
              { label: 'Política de Privacidade' },
            ]}
            isLoggedIn={isSessionStarted}
          />
          <PrivacyPolicyPage
            onNavigateHome={() => { setCurrentView('home'); setCurrentPage('home'); window.scrollTo({ top: 0, behavior: 'auto' }); }}
            onNavigateAbout={() => { setCurrentView('sobre'); window.scrollTo({ top: 0, behavior: 'auto' }); }}
            onNavigateTerms={() => { setCurrentView('termos'); window.scrollTo({ top: 0, behavior: 'auto' }); }}
            onNavigateSecurity={() => { setCurrentView('seguranca'); window.scrollTo({ top: 0, behavior: 'auto' }); }}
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
            customTitle="Segurança e Protecção de Dados"
            breadcrumbs={[
              { label: 'Início', onClick: () => { setCurrentView('home'); setCurrentPage('home'); window.scrollTo({ top: 0, behavior: 'auto' }); } },
              { label: 'Segurança' },
            ]}
            isLoggedIn={isSessionStarted}
          />
          <SecurityDataProtectionPage
            onNavigateHome={() => { setCurrentView('home'); setCurrentPage('home'); window.scrollTo({ top: 0, behavior: 'auto' }); }}
            onNavigateAbout={() => { setCurrentView('sobre'); window.scrollTo({ top: 0, behavior: 'auto' }); }}
            onNavigateTerms={() => { setCurrentView('termos'); window.scrollTo({ top: 0, behavior: 'auto' }); }}
            onNavigatePrivacy={() => { setCurrentView('privacidade'); window.scrollTo({ top: 0, behavior: 'auto' }); }}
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
          currentUser={currentUser}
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
    const quickTiles: Array<{ view: string; label: string; icon: string; primary?: boolean }> =
      isSessionStarted && activeRole === 'admin' && currentUser
        ? [
            { view: 'admin-aprovacoes', label: 'Homologações', icon: 'verified', primary: true },
            { view: 'admin-escolas', label: 'Escolas', icon: 'school' },
            { view: 'admin-directores', label: 'Directores', icon: 'badge' },
            { view: 'admin-professores', label: 'Professores', icon: 'groups' },
            { view: 'admin-alunos', label: 'Alunos', icon: 'person' },
            { view: 'admin-estatisticas', label: 'Estatísticas', icon: 'monitoring' },
            { view: 'declaracao-efectividade', label: 'Declarações', icon: 'description' },
            { view: 'admin-anuncios', label: 'Editais', icon: 'campaign' },
          ]
            .filter((item) => canUserAccessView(currentUser, item.view).allowed)
            .slice(0, 6)
        : isSessionStarted && activeRole === 'diretor' && currentUser
        ? [
            { view: 'diretor-presenca', label: 'Livro de Ponto', icon: 'fact_check', primary: true },
            { view: 'diretor-pautas', label: 'Mini-Pautas', icon: 'assignment' },
            { view: 'diretor-professores', label: 'Professores', icon: 'groups' },
            { view: 'diretor-alunos', label: 'Alunos', icon: 'person' },
            { view: 'diretor-salas', label: 'Salas', icon: 'meeting_room' },
            { view: 'diretor-estatisticas', label: 'Estatísticas', icon: 'monitoring' },
          ]
            .filter((item) => canUserAccessView(currentUser, item.view).allowed)
            .slice(0, 6)
        : [
            { view: 'professor-turma', label: 'Minha Turma', icon: 'groups', primary: true },
            { view: 'professor-presenca', label: 'Chamada Diária', icon: 'fact_check' },
            { view: 'professor-estatisticas', label: 'Estatísticas', icon: 'monitoring' },
            { view: 'servicos-rapidos', label: 'Serviços Rápidos', icon: 'bolt' },
            { view: 'pedido-vaga', label: 'Pedido de Vaga', icon: 'person_add' },
            { view: 'professor-perfil', label: 'Meu Perfil', icon: 'account_circle' },
          ];

    const activeRolePillLabel =
      isSessionStarted && currentUser
        ? activeRole === 'admin'
          ? 'Administração'
          : activeRole === 'diretor'
          ? currentUser.cargo || 'Direcção'
          : 'Docente'
        : undefined;
    const activeUnitPillLabel =
      isSessionStarted && currentUser
        ? activeSession.unit || currentUser.schoolName || (activeRole === 'admin' ? 'DME Quêssua' : undefined)
        : undefined;
    const rawUserName =
      isSessionStarted && currentUser
        ? (currentUser.firstName || currentUser.name || '').trim()
        : '';
    const heroGreeting =
      isSessionStarted && rawUserName
        ? `Olá, ${rawUserName.split(/\s+/)[0]}!`
        : isSessionStarted
        ? activeSession.greeting
        : undefined;

    return (
      <>
        {/* Hero Section with Dynamic Native Greeting for the Active Session */}
        <Hero
          onOpenGetStarted={() => handleOpenAuth('login')}
          greeting={heroGreeting}
          roleLabel={activeRolePillLabel}
          unitLabel={activeUnitPillLabel}
          isLoggedIn={isSessionStarted}
          isNativeAppShell={isNativeAppShell}
        />

        {/* Main Content Area — unified --sigre-bg surface across Web, EXE & APK */}
        <main className="flex-1 w-full relative bg-[var(--sigre-bg)]">
          {isSessionStarted && currentUser && (
            <RoleMissionCockpit
              activeRole={activeRole}
              currentUser={currentUser}
              schools={adminSchools}
              teachers={adminTeachers}
              students={adminStudents}
              onOpenTeacherGradeLaunch={() => {
                navigateInstant('professor-turma');
              }}
              onOpenDirectorPauta={(target) => {
                if (target) {
                  setDirectorPautaTarget({
                    classe: target.classe,
                    turma: target.turma,
                  });
                }
                navigateInstant('diretor-pautas');
              }}
              onNavigateView={(view) => {
                navigateInstant(view);
              }}
            />
          )}
          {isSessionStarted && activeRole === 'professor' && currentUser && (
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-2 sm:pt-3">
              <Suspense
                fallback={
                  <div className="h-[74px] w-full rounded-[20px] bg-[var(--sigre-surface)] animate-pulse" />
                }
              >
                <TeacherCompleteProfileCard currentUser={currentUser} compact />
              </Suspense>
            </div>
          )}
          {/* Unified Bento Row 1: KPIs + Acesso Rápido */}
          <StatCards
            session={activeSession}
            quickTiles={quickTiles}
            onNavigateTile={handleSelectPage}
            isNativeAppShell={isNativeAppShell}
            onSelectCard={(card) => {
              if (activeRole === 'admin') {
                let targetAdminView: string | null = null;
                if (card.id.includes('menor') || card.title.toLowerCase().includes('alerta')) {
                  targetAdminView = 'admin-estatisticas';
                } else if (card.id.includes('turma') || card.title.toLowerCase().includes('turma')) {
                  targetAdminView = 'admin-escolas';
                } else if (card.id.includes('escola') || card.title.toLowerCase().includes('escola')) {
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
                    navigateInstant(targetAdminView);
                  } else {
                    setSelectedCard(card);
                  }
                  return;
                }
              }
              if (activeRole === 'diretor') {
                let targetDirectorView: string | null = null;
                if (card.id.includes('turma') || card.title.toLowerCase().includes('turma')) {
                  targetDirectorView = 'diretor-classes';
                } else if (card.id.includes('1') || card.title.toLowerCase().includes('salas')) {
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
                    navigateInstant(targetDirectorView);
                  } else {
                    setSelectedCard(card);
                  }
                  return;
                }
              }
              if (activeRole === 'professor') {
                if (card.id.includes('turma') || card.title.toLowerCase().includes('turma')) {
                  navigateInstant('professor-turma');
                  return;
                }
                if (card.id.includes('classe') || card.title.toLowerCase().includes('classe')) {
                  navigateInstant('professor-turma');
                  return;
                }
                if (card.id.includes('aluno') || card.title.toLowerCase().includes('aluno') || card.id.includes('menor')) {
                  navigateInstant(
                    card.title.toLowerCase().includes('desempenho')
                      ? 'professor-estatisticas'
                      : 'professor-turma'
                  );
                  return;
                }
                if (card.id.includes('desempenho') || card.title.toLowerCase().includes('desempenho') || card.title.toLowerCase().includes('estatística')) {
                  navigateInstant('professor-estatisticas');
                  return;
                }
                if (card.id.includes('horario') || card.title.toLowerCase().includes('horário') || card.title.toLowerCase().includes('perfil')) {
                  navigateInstant('professor-perfil');
                  return;
                }
              }
              setSelectedCard(card);
            }}
          />

          {/* School Team Showcase (Professores Registados no Sistema) - Only on home dashboard when session is started */}
          {currentPage === 'home' && currentView === 'home' && isSessionStarted && (
            <div className="sigre-cv-auto">
              <Suspense fallback={<TeamSectionSkeleton />}>
                <SchoolTeamSection
                  members={schoolMembers}
                  title="Professores Registados na Rede"
                />
              </Suspense>
            </div>
          )}
        </main>
      </>
    );
  };

  const isPublicViewRoute = PUBLIC_VIEW_IDS.has(currentView);
  const isAuthRoute =
    currentPage === 'login' ||
    currentPage === 'register' ||
    (!currentUser && isNativeAppShell && !isPublicViewRoute);
  const isApkMode = isNativeAppShell && appEnv.platformType === 'apk';
  const isExeMode = isNativeAppShell && appEnv.platformType === 'exe';
  // DesktopAppShell is used exclusively in Native App Mode (EXE always, PWA on >=768px).
  // Site Web mode preserves the full institutional top Navbar + CloudFooter.
  const useDesktopRailShell = Boolean(
    isNativeAppShell &&
    !isApkMode &&
    isSessionStarted &&
    currentUser &&
    !isAuthRoute
  );
  // Hide Navbar completely on Auth screens and in EXE desktop app mode (which uses DesktopAppShell exclusively).
  const showNavbar = !isAuthRoute && !(isExeMode && useDesktopRailShell);
  const showBottomNav = !isAuthRoute && !isExeMode;
  const showSiteFooter = !isNativeAppShell && !isAuthRoute;

  const mainContentInner = (
    <div
      id="main-content"
      tabIndex={-1}
      className="w-full flex-1 flex flex-col focus:outline-none pb-0"
    >
      <GlobalErrorBoundary onResetToHome={stableNavigateHome}>
        <Suspense
          fallback={
            <PageRouteSkeleton
              view={currentView}
              page={currentPage}
              isSessionStarted={isSessionStarted}
              isNativeAppShell={isNativeAppShell}
            />
          }
        >
          <div className="sigre-view-enter w-full flex-1 flex flex-col">
            {renderCurrentView()}
          </div>
        </Suspense>
      </GlobalErrorBoundary>

      {/* Institutional Web Footer — rendered exclusively in Site Web mode */}
      {showSiteFooter && (
        <Suspense fallback={null}>
          <CloudFooter
            onOpenAbout={() => navigateInstant('sobre', 'home')}
            onOpenTerms={() => navigateInstant('termos', 'home')}
            onOpenPrivacy={() => navigateInstant('privacidade', 'home')}
            onOpenSecurity={() => navigateInstant('seguranca', 'home')}
            onOpenFAQ={() => navigateInstant('faq', 'home')}
            onOpenMaps={() => navigateInstant('mapas', 'home')}
            onOpenQuickServices={stableOpenQuickServices}
            onOpenSupport={stableOpenSupportModal}
          />
        </Suspense>
      )}
    </div>
  );

  const mainRoutedContent = isNativeAppShell ? (
    <PullToRefresh
      onRefresh={stableForceCloudSync}
      isRefreshing={isForceSyncing}
      disabled={isAuthRoute || !isSessionStarted}
      allowDesktopDrag={appEnv.platformType === 'exe' || appEnv.isNativeAppShell}
    >
      {mainContentInner}
    </PullToRefresh>
  ) : (
    mainContentInner
  );

  const appShellChildren = (
    <>
      {gmpQuotaExceeded && (
        <div className="bg-[#E05A4F]/10 border-b border-[#E05A4F]/20 text-[#232529] px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50">
          <span>
            Limite de utilização do Google Maps atingido. Se for o administrador da plataforma, aceda ao{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-[#E05A4F] hover:opacity-75"
            >
              portal de programadores Google Maps
            </a>{' '}
            para actualizar a conta.
          </span>
        </div>
      )}
      {/* All toast & cloud error feedback is rendered centrally by SaveFeedbackProvider */}

      {/* Persistent Navbar:
          - Site Web mode: full institutional top Navbar
          - Native APK mode: minimal native Top App Bar only
          - Native EXE mode: replaced completely by DesktopAppShell
          - Auth screens: hidden */}
      {showNavbar && (
        <Navbar
          onOpenGetStarted={stableOpenLogin}
          onNavigateToLogin={stableOpenLogin}
          onNavigateToRegister={stableOpenRegister}
          onNavigateToHome={stableNavigateHome}
          currentPage={currentPage}
          currentView={currentView}
          isAuthLoading={isAuthLoading}
          authLoadingAction={authLoadingAction}
          onOpenAbout={stableOpenAboutModal}
          onOpenProfile={stableOpenProfile}
          onOpenSupport={stableOpenSupportModal}
          onOpenChat={stableOpenChat}
          unreadChatCount={unreadChatCount}
          onSelectPage={handleSelectPage}
          currentUser={currentUser}
          onLogout={stableLogout}
          activeRole={activeRole}
          onOpenSettings={stableOpenSettings}
          onOpenDemoModal={stableOpenDemoModal}
          onOpenBackupManager={stableOpenBackupManager}
          onOpenQuickServices={stableOpenQuickServices}
          onForceCloudSync={stableForceCloudSync}
          isForceSyncing={isForceSyncing}
          hideDesktopBar={useDesktopRailShell || isApkMode}
          forceMobileBar={isApkMode}
          isNativeAppShell={isNativeAppShell}
        />
      )}

      {/* Main Routed View — wrapped in DesktopAppShell exclusively in Native App Mode (EXE / desktop PWA) */}
      {useDesktopRailShell && currentUser ? (
        <DesktopAppShell
          currentUser={currentUser}
          activeRole={activeRole}
          currentPage={currentPage}
          currentView={currentView}
          onSelectPage={handleSelectPage}
          onNavigateToHome={stableNavigateHome}
          onOpenProfile={stableOpenProfile}
          onOpenSettings={stableOpenSettings}
          onOpenSupport={stableOpenSupportModal}
          onOpenAbout={stableOpenAboutModal}
          onOpenChat={stableOpenChat}
          unreadChatCount={unreadChatCount}
          onOpenBackupManager={stableOpenBackupManager}
          onOpenQuickServices={stableOpenQuickServices}
          onForceCloudSync={stableForceCloudSync}
          isForceSyncing={isForceSyncing}
          onLogout={stableLogout}
          forceDesktopRail={isExeMode}
        >
          <OfflineVaultBanner stickyOffsetClass="top-[56px] md:top-0" />
          {mainRoutedContent}
        </DesktopAppShell>
      ) : (
        <>
          <OfflineVaultBanner
            stickyOffsetClass={
              isApkMode ? 'top-[56px]' : 'top-[56px] md:top-[72px]'
            }
          />
          {mainRoutedContent}
        </>
      )}

      {/* Lazy-mounted Modals — rendered with instant skeleton feedback while downloading */}
      {isDemoModalOpen && (
        <Suspense fallback={<ModalLoadingSkeleton label="A abrir pedido de demonstração..." />}>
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
              navigateInstant('obrigado');
            }}
          />
        </Suspense>
      )}

      {selectedCard && (
        <Suspense fallback={<ModalLoadingSkeleton label="A abrir detalhes do indicador..." />}>
          <StatDetailModal
            card={selectedCard}
            onClose={() => setSelectedCard(null)}
            roleTitle={activeSession.title}
          />
        </Suspense>
      )}

      {settingsModalOpen && (
        <Suspense fallback={<ModalLoadingSkeleton label="A abrir definições da sessão..." />}>
          <SessionSettingsModal
            isOpen={settingsModalOpen}
            onClose={() => setSettingsModalOpen(false)}
            session={activeSession}
            onSaveSettings={handleSaveSettings}
            onOpenChangePassword={stableOpenSettings}
            onOpenBackupManager={stableOpenBackupManager}
          />
        </Suspense>
      )}

      {adminModalType !== null && (
        <Suspense fallback={<ModalLoadingSkeleton label="A abrir formulário de registo..." />}>
          <AdminRegistrationModal
            type={adminModalType}
            isOpen={adminModalType !== null}
            onClose={() => setAdminModalType(null)}
            onAddSchool={async (newSchool) => {
              showGlobalSaveSpinner('A registar escola...');
              try {
                const res = await saveRegisteredSchoolAsync(newSchool);
                if (!res.ok) {
                  console.warn('[App] Falha ao registar escola:', res.error);
                  const msg =
                    res.error && !/supabase/i.test(res.error)
                      ? res.error
                      : `Não foi possível confirmar o registo da escola "${newSchool.name}" agora — tente novamente em instantes.`;
                  setCloudWriteErrorBanner(msg);
                  showGlobalSaveToast('error', msg);
                  return;
                }
                setAdminSchools(res.schools);
                showGlobalSaveToast('success', 'Alteração registada e protegida no SIGRE');
              } finally {
                hideGlobalSaveSpinner();
              }
            }}
            onAddTeacher={(newTeacher) => {
              const nowTs = Date.now();
              const nowIso = new Date(nowTs).toISOString();
              let baseList = adminTeachers;
              try {
                const rawAdmin = localStorage.getItem('ucore_admin_teachers');
                const parsed = rawAdmin ? JSON.parse(rawAdmin) : [];
                if (Array.isArray(parsed) && parsed.length > 0) {
                  baseList = parsed;
                }
              } catch {}
              const storedMatch = baseList.find((t) => isSameCanonicalTeacher(t, newTeacher));
              const resolvedSchedule = Array.isArray(newTeacher.schedule)
                ? newTeacher.schedule
                : Array.isArray(storedMatch?.schedule)
                  ? storedMatch.schedule
                  : [];
              const resolvedScheduleUpdatedAt = Math.max(
                Number(newTeacher._scheduleUpdatedAt || 0),
                Number(newTeacher.registrationData?._scheduleUpdatedAt || 0),
                Number(storedMatch?._scheduleUpdatedAt || 0),
                Number(storedMatch?.registrationData?._scheduleUpdatedAt || 0)
              );
              const canonicalMerged: any = {
                ...(storedMatch || {}),
                ...newTeacher,
                id: storedMatch?.id || newTeacher.id,
                status: newTeacher.status || storedMatch?.status || 'Ativo',
                schoolId: newTeacher.schoolId || storedMatch?.schoolId,
                assignedTurmas: Array.isArray(newTeacher.assignedTurmas)
                  ? newTeacher.assignedTurmas
                  : newTeacher._clearAssignments
                    ? []
                    : storedMatch?.assignedTurmas || [],
                _clearAssignments:
                  Array.isArray(newTeacher.assignedTurmas)
                    ? newTeacher.assignedTurmas.length === 0
                    : newTeacher._clearAssignments ?? storedMatch?._clearAssignments,
                _assignmentsUpdatedAt:
                  newTeacher._assignmentsUpdatedAt || storedMatch?._assignmentsUpdatedAt || nowTs,
                schedule: resolvedSchedule,
                ...(resolvedScheduleUpdatedAt > 0
                  ? { _scheduleUpdatedAt: resolvedScheduleUpdatedAt }
                  : {}),
                _updatedAt: newTeacher._updatedAt || nowTs,
                updatedAt: nowIso,
                registrationData: newTeacher.registrationData || storedMatch?.registrationData,
              };
              const nextList = [
                canonicalMerged,
                ...baseList.filter((t) => !isSameCanonicalTeacher(t, canonicalMerged)),
              ];
              try {
                const nextJson = JSON.stringify(nextList);
                lastRawSyncRef.current.teachers = nextJson;
                localStorage.setItem('ucore_admin_teachers', nextJson);
              } catch {}
              setAdminTeachers(nextList);
              void saveTeacherToFirestore(canonicalMerged).then((res) => {
                if (!res.ok) {
                  const msg = res.error || `Erro ao guardar docente "${newTeacher.name}" na base de dados.`;
                  setCloudWriteErrorBanner(msg);
                  showGlobalSaveToast('error', msg);
                }
              });
              showToast(
                `Docente "${newTeacher.name}" registado na escola "${newTeacher.schoolName}" com sucesso!`
              );
            }}
            onAddStudent={async (newStudent) => {
              const applyStudentLocally = () => {
                const alreadyExisted = adminStudents.some((s) => s.id === newStudent.id);
                setAdminStudents((prev) => {
                  const existingIdx = prev.findIndex((s) => s.id === newStudent.id);
                  if (existingIdx >= 0) {
                    const copy = [...prev];
                    copy[existingIdx] = newStudent;
                    return copy;
                  }
                  return [newStudent, ...prev];
                });
                if (!alreadyExisted) {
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
                }
                showToast(
                  `Aluno(a) "${newStudent.name}" cadastrado(a) na escola "${newStudent.schoolName}" (${newStudent.registrationData?.tipoEscolaNome || newStudent.gradeClass})!`
                );
              };

              showGlobalSaveSpinner('A guardar aluno...');
              try {
                const res = await saveStudentToFirestore(newStudent);
                if (!res.ok) {
                  const msg = res.error || `Erro ao confirmar matrícula de "${newStudent.name}" na nuvem.`;
                  setCloudWriteErrorBanner(msg);
                  showToast(msg);
                  return;
                }
                applyStudentLocally();
              } finally {
                hideGlobalSaveSpinner();
              }
            }}
            onAddDirector={async (newDirector) => {
              showGlobalSaveSpinner('A guardar director...');
              try {
                const res = await saveDirectorToFirestore(newDirector);
                if (!res.ok) {
                  const msg = res.error || `Erro ao confirmar homologação de "${newDirector.name}" na nuvem.`;
                  setCloudWriteErrorBanner(msg);
                  showToast(msg);
                  return;
                }
                setAdminDirectors((prev) => [newDirector, ...prev.filter((d) => d.id !== newDirector.id)]);
                showToast(`Director(a) "${newDirector.name}" homologado(a) e confirmado(a) na nuvem!`);
              } finally {
                hideGlobalSaveSpinner();
              }
            }}
            availableSchools={adminSchools.map((s) => s.name)}
            schools={adminSchools}
          />
        </Suspense>
      )}

      {infoModalType !== null && (
        <Suspense fallback={<ModalLoadingSkeleton label="A abrir informação..." />}>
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
        <Suspense fallback={<ModalLoadingSkeleton label="A preparar exportação Excel..." />}>
          <ExcelExportModal
            isOpen={isExcelExportModalOpen}
            onClose={() => setIsExcelExportModalOpen(false)}
            schools={adminSchools}
            teachers={adminTeachers}
            directors={adminDirectors}
            students={adminStudents}
            currentUser={currentUser}
            activeRole={activeRole}
          />
        </Suspense>
      )}

      {isAuditLogsModalOpen && (
        <Suspense fallback={<ModalLoadingSkeleton label="A carregar registos de auditoria..." />}>
          <AdminAuditLogsModal
            isOpen={isAuditLogsModalOpen}
            onClose={() => setIsAuditLogsModalOpen(false)}
          />
        </Suspense>
      )}

      {isChatOpen && (
        <Suspense fallback={<ModalLoadingSkeleton label="A abrir Bate-Papo Institucional..." />}>
          <ChatHub
            isOpen={isChatOpen}
            onClose={() => setIsChatOpen(false)}
            currentUser={currentUser}
            activeRole={activeRole}
            externalRealtimeManaged={Boolean(globalChatActor)}
            onRequestStartCall={(session) => setGlobalActiveCall(session)}
          />
        </Suspense>
      )}

      {globalActiveCall && globalChatActor && (
        <Suspense fallback={null}>
          <GlobalCallOverlayModal
            session={globalActiveCall}
            currentActor={globalChatActor}
            incomingSignal={globalLatestCallSignal}
            onSendSignal={async (sig) => {
              if (globalSendCallSignalRef.current) {
                await globalSendCallSignalRef.current(sig);
              }
            }}
            onCallEnded={handleGlobalCallEnded}
          />
        </Suspense>
      )}

      {activeMeeting.isOpen && Boolean(currentUser) && (
        <Suspense fallback={<ModalLoadingSkeleton label="A preparar sala de reunião..." />}>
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

      {isGlobalBackupModalOpen && (
        <Suspense fallback={<ModalLoadingSkeleton label="A abrir gestor de backups..." />}>
          <BackupManagerModal
            isOpen={isGlobalBackupModalOpen}
            onClose={() => setIsGlobalBackupModalOpen(false)}
            currentUser={currentUser}
          />
        </Suspense>
      )}

      {/* Global Action Progress Dock (live visual progress bars for emit, download, export & save actions) */}
      <ActionProgressDock />

      {/* Cookie Consent Banner — rendered exclusively in Site Web mode */}
      {!isNativeAppShell && (
        <Suspense fallback={null}>
          <CookieConsentBanner
            onNavigateToPrivacy={() => navigateInstant('privacidade', 'home')}
            onNavigateToTerms={() => navigateInstant('termos', 'home')}
            onNavigateToSecurity={() => navigateInstant('seguranca', 'home')}
          />
        </Suspense>
      )}

      {/* Floating Native-App Mobile Navigation & Quick Actions (hidden on Auth screens and Windows EXE) */}
      {showBottomNav && (
        <MobileFloatingNav
          currentUser={currentUser}
          activeRole={activeRole}
          currentView={currentView}
          currentPage={currentPage}
          onNavigate={handleSelectPage}
          onOpenAuth={stableOpenAuth}
          onOpenQuickServices={stableOpenQuickServices}
          onOpenAdminModal={stableOpenAdminModal}
          onOpenChat={stableOpenChat}
          unreadChatCount={unreadChatCount}
          forceVisible={isApkMode}
          isNativeAppShell={isNativeAppShell}
        />
      )}

      {/* Real-time OS notifications + fixed top heads-up banner with deep-link navigation (APK, EXE & Web) */}
      <SystemNotificationBridge
        currentUser={currentUser}
        activeRole={activeRole}
        onNavigate={handleSelectPage}
      />

      {/* Device Permissions & Notifications Modal (auto-opens on APK/EXE first open; always accessible via Profile on APK, EXE & Web) */}
      <ApkPermissionsModal
        isApkMode={isApkMode}
        isExeMode={isExeMode}
        isBootSplashVisible={showBootSplash}
      />

      {/* Biometric Security Modes Modal (Fingerprint / Face ID hardware-aware linking & APK onboarding) */}
      <SecurityModesModal
        currentUser={currentUser}
        isApkMode={isApkMode}
        isBootSplashVisible={showBootSplash}
      />

      {/* Confirmação de saída segura quando existem alterações ou mensagens offline pendentes */}
      <ConfirmDestructiveAction
        isOpen={logoutConfirmState.isOpen}
        onClose={() =>
          setLogoutConfirmState({ isOpen: false, pendingCount: 0, pendingChatCount: 0 })
        }
        onConfirm={async () => {
          await executeCleanLogout(logoutConfirmState.customToast);
        }}
        title="Terminar sessão com envios pendentes?"
        description={
          `Existem ${
            logoutConfirmState.pendingCount + logoutConfirmState.pendingChatCount
          } registo(s) ainda não sincronizado(s) neste dispositivo` +
          (logoutConfirmState.pendingCount > 0 && logoutConfirmState.pendingChatCount > 0
            ? ` (${logoutConfirmState.pendingCount} alteração(ões) de dados e ${logoutConfirmState.pendingChatCount} mensagem(ns) do chat).`
            : logoutConfirmState.pendingChatCount > 0
            ? ` (${logoutConfirmState.pendingChatCount} mensagem(ns) do chat).`
            : ` (${logoutConfirmState.pendingCount} alteração(ões) de dados).`) +
          ' Ao terminar sessão, a fila local e os caches sensíveis serão limpos para proteger a sua conta neste dispositivo.'
        }
        confirmLabel="Descartar e sair"
        cancelLabel="Permanecer e sincronizar"
        busyLabel="A limpar sessão..."
        confirmIcon="logout"
      />

      {/* Discrete Dev/Preview Mode Switcher (Site Web | APK | EXE — never shown on production unless ?debug=1) */}
      <PreviewEnvironmentSwitcher />
    </>
  );

  if (isNativeAppShell) {
    return (
      <MobileAppShell bare={isAuthRoute || isExeMode} isNativeAppShell={true}>
        {appShellChildren}
      </MobileAppShell>
    );
  }

  const needsWebBottomSpacer = showBottomNav && !showSiteFooter;

  return (
    <div
      data-web-site-shell="true"
      className={`min-h-screen flex flex-col font-sans selection:bg-[#E05A4F] selection:text-white relative bg-[#F2F2F7] text-[#232529] ${
        needsWebBottomSpacer ? 'max-md:pb-[calc(92px+env(safe-area-inset-bottom,0px))]' : ''
      }`}
    >
      {appShellChildren}
    </div>
  );
}
