import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Bell, ChevronDown, User, Menu, X, BookOpen, Users, LogOut, MessageSquare, Megaphone, GraduationCap, Loader2, Settings, ShieldCheck, LayoutDashboard, BarChart3, School, UserCheck, ClipboardCheck, DoorOpen, FileText, Zap, RefreshCw, MapPin, HelpCircle } from 'lucide-react';
import type { NotificationItem, UserAccount } from '../types';
import { getPendingApplications, deduplicateApplicationsList, isSchoolDirectorApproval, schoolsMatch, OFFICIAL_DME_ADMIN_EMAIL } from '../utils/authApprovalStorage';
import { canUserAccessView } from '../utils/authGuard';
import { getMobileDockPinnedViews } from './MobileFloatingNav';
import { getCachedQuickRequests } from '../utils/quickServicesStorage';
import { fetchDashboardStats, type DashboardStats } from '../utils/firestoreSync';
import {
  loadVagaDocenteRecords,
  recordBelongsToDirectorSchool,
  recordBelongsToProfessor,
  formatDateTimePt,
} from '../utils/vagaDocenteStorage';
import {
  getReadNotificationIds,
  markNotificationRead,
  markManyNotificationsRead,
  getDismissedNotificationIds,
  dismissNotifications,
  getStoredActionNotifications,
  setActiveNotificationUserId,
} from '../utils/notificationsCenter';
import { getPrefetchHandlers } from '../utils/routePrefetch';
import { NotificationsModal } from './NotificationsModal';
import { VerifiedBadge, getVerificationStatus } from './ui/VerifiedBadge';
import {
  formatWorkflowDateTime,
  getOperationalNotificationsForUser,
  markOperationalNotificationRead,
  setPendingMiniPautaDeepLink,
  syncOperationalNotificationsFromSupabase,
  type OperationalNotificationRecord,
} from '../services/miniPautaWorkflowService';

let lastNavbarCloudSyncAt = 0;

interface NavbarProps {
  onOpenGetStarted: () => void;
  onNavigateToLogin?: () => void;
  onNavigateToRegister?: () => void;
  onNavigateToHome?: () => void;
  onOpenAbout: () => void;
  onOpenProfile: () => void;
  onOpenSupport: () => void;
  onOpenChat?: () => void;
  onOpenRag?: () => void;
  unreadChatCount?: number;
  onSelectPage: (page: string) => void;
  currentUser?: UserAccount | null;
  onLogout?: () => void;
  activeRole?: string;
  currentPage?: string;
  currentView?: string;
  isAuthLoading?: boolean;
  authLoadingAction?: 'login' | 'register' | null;
  onOpenSettings?: () => void;
  onOpenDemoModal?: () => void;
  onOpenGoogleSheets?: () => void;
  onOpenBackupManager?: () => void;
  onOpenQuickServices?: () => void;
  onForceCloudSync?: () => void;
  isForceSyncing?: boolean;
}

const emptyNotifications: NotificationItem[] = [];


export const Navbar: React.FC<NavbarProps> = React.memo(({
  onOpenGetStarted,
  onNavigateToLogin,
  onNavigateToRegister,
  onNavigateToHome,
  onOpenAbout,
  onOpenProfile,
  onOpenSupport,
  onOpenChat,
  onOpenRag,
  unreadChatCount = 0,
  onSelectPage,
  currentUser,
  onLogout,
  activeRole,
  currentPage = 'home',
  currentView = 'home',
  isAuthLoading = false,
  authLoadingAction = null,
  onOpenSettings,
  onOpenDemoModal,
  onOpenGoogleSheets,
  onOpenBackupManager,
  onOpenQuickServices,
  onForceCloudSync,
  isForceSyncing = false,
}) => {
  const [showPagesDropdown, setShowPagesDropdown] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>(emptyNotifications);
  const [notifFilter, setNotifFilter] = useState<'all' | 'unread'>('all');
  const [isScrolled, setIsScrolled] = useState(false);
  const scrollProgressRef = useRef<HTMLDivElement>(null);
  const notifBellRef = useRef<HTMLButtonElement>(null);
  const [navLoadingAction, setNavLoadingAction] = useState<'login' | 'register' | null>(null);
  const [pendingAppsCount, setPendingAppsCount] = useState({ director: 0, admin: 0 });
  const [pendingQuickRequestsCount, setPendingQuickRequestsCount] = useState(0);
  const [vagasBadgeCount, setVagasBadgeCount] = useState(0);
  const [verificationTick, setVerificationTick] = useState(0);
  useEffect(() => {
    const bump = () => setVerificationTick((t) => t + 1);
    window.addEventListener('ucore-teachers-updated', bump);
    window.addEventListener('sigre-data-synced', bump);
    return () => {
      window.removeEventListener('ucore-teachers-updated', bump);
      window.removeEventListener('sigre-data-synced', bump);
    };
  }, []);
  const currentUserVerification = useMemo(
    () => (currentUser ? getVerificationStatus(currentUser) : null),
    [currentUser, verificationTick]
  );
  const dockPinnedViews = useMemo(
    () => new Set(getMobileDockPinnedViews(currentUser ?? null, activeRole || 'admin')),
    [currentUser, activeRole]
  );

  useEffect(() => {
    const uid = currentUser?.id || currentUser?.email || 'anon';
    setActiveNotificationUserId(uid);

    const buildUnifiedNotifications = (
      appsCount: number,
      quickCount: number
    ) => {
      try {
        const allVagas = loadVagaDocenteRecords();
        const role = (activeRole || currentUser?.role) as 'admin' | 'diretor' | 'professor' | undefined;
        const readIds = getReadNotificationIds(uid);
        const dismissedIds = getDismissedNotificationIds(uid);
        const dynamicNotifs: NotificationItem[] = [];

        // 1. Mensagens de chat não lidas
        if (unreadChatCount > 0) {
          dynamicNotifs.push({
            id: `chat-unread-${unreadChatCount}`,
            title: unreadChatCount === 1 ? 'Nova mensagem no chat' : `${unreadChatCount} mensagens no chat`,
            message: 'Abra as conversas para responder imediatamente.',
            time: 'Agora',
            read: false,
            type: 'event',
            actionType: 'chat',
            actionLabel: 'Abrir chat',
          });
        }

        // 2. Homologações pendentes
        if (role === 'admin' && appsCount > 0) {
          dynamicNotifs.push({
            id: `apps-pending-admin-${appsCount}`,
            title: appsCount === 1 ? '1 homologação pendente' : `${appsCount} homologações pendentes`,
            message: 'Existem inscrições à espera de validação municipal.',
            time: 'Pendente',
            read: false,
            type: 'alert',
            targetPage: 'admin-aprovacoes',
            actionLabel: 'Ver homologações',
          });
        } else if (role === 'diretor') {
          const allApps = deduplicateApplicationsList(getPendingApplications());
          const userSchool = currentUser?.schoolName || '';
          const userSchoolId = currentUser?.schoolId;
          const dirPending = allApps.filter((a) => {
            if (String(a.status || 'pendente').toLowerCase() !== 'pendente') return false;
            if (!isSchoolDirectorApproval(a)) return false;
            if (!userSchool && !userSchoolId) return true;
            return schoolsMatch(a.schoolName, userSchool, a.schoolId, userSchoolId);
          }).length;
          if (dirPending > 0) {
            dynamicNotifs.push({
              id: `apps-pending-dir-${dirPending}`,
              title: dirPending === 1 ? '1 inscrição da escola por validar' : `${dirPending} inscrições da escola por validar`,
              message: 'Analise os dossiês submetidos para a sua escola.',
              time: 'Pendente',
              read: false,
              type: 'alert',
              targetPage: 'diretor-aprovacoes',
              actionLabel: 'Validar',
            });
          }
        }

        // 3. Serviços rápidos pendentes
        if ((role === 'admin' || role === 'diretor') && quickCount > 0) {
          dynamicNotifs.push({
            id: `quick-pending-${role}-${quickCount}`,
            title: quickCount === 1 ? '1 pedido de serviço pendente' : `${quickCount} pedidos de serviço pendentes`,
            message: 'Existem pedidos aguardando resposta ou despacho.',
            time: 'Pendente',
            read: false,
            type: 'academic',
            targetPage: 'servicos-rapidos',
            actionLabel: 'Abrir pedidos',
          });
        }

        // 4. Fluxo de pedidos de vaga docente
        if (role === 'professor') {
          const myVagas = allVagas.filter((r) => recordBelongsToProfessor(r, currentUser));
          const decidedOrForwarded = myVagas.filter(
            (r) =>
              r.statusFluxo === 'Parecer Favorável' ||
              r.statusFluxo === 'Parecer Não Favorável' ||
              r.statusFluxo === 'Encaminhado à Direção Municipal'
          );
          setVagasBadgeCount(
            myVagas.filter((r) => r.statusFluxo === 'Parecer Favorável' || r.statusFluxo === 'Parecer Não Favorável').length
          );
          decidedOrForwarded.slice(0, 6).forEach((r) => {
            if (r.statusFluxo === 'Parecer Favorável') {
              dynamicNotifs.push({
                id: `vaga-notif-prof-${r.id}-fav`,
                title: 'Parecer favorável na Direção Municipal',
                message: `Pedido de vaga (${r.disciplina || r.tipoSolicitacao || 'Docente'}) para ${r.escola} aprovado.`,
                time: formatDateTimePt(r.avaliadoEm || r.criado),
                read: false,
                type: 'academic',
                targetPage: 'cadastro-docente',
                actionLabel: 'Ver processo',
              });
            } else if (r.statusFluxo === 'Parecer Não Favorável') {
              dynamicNotifs.push({
                id: `vaga-notif-prof-${r.id}-desfav`,
                title: 'Parecer não favorável na Direção Municipal',
                message: `Pedido de vaga (${r.disciplina || 'Docente'}) indeferido. ${r.justificativaParecer || 'Consulte o processo.'}`,
                time: formatDateTimePt(r.avaliadoEm || r.criado),
                read: false,
                type: 'alert',
                targetPage: 'cadastro-docente',
                actionLabel: 'Ver motivo',
              });
            } else if (r.statusFluxo === 'Encaminhado à Direção Municipal') {
              dynamicNotifs.push({
                id: `vaga-notif-prof-${r.id}-enc`,
                title: 'Pedido encaminhado à Direção Municipal',
                message: `${r.encaminhadoPorNome || 'A direção da escola'} encaminhou o seu pedido de vaga (${r.escola}).`,
                time: formatDateTimePt(r.encaminhadoEm || r.criado),
                read: false,
                type: 'academic',
                targetPage: 'cadastro-docente',
                actionLabel: 'Acompanhar',
              });
            }
          });
        } else if (role === 'diretor') {
          const schoolVagas = allVagas.filter((r) => recordBelongsToDirectorSchool(r, currentUser));
          const awaitingTriage = schoolVagas.filter((r) => r.statusFluxo === 'Aguardando Direção da Escola');
          setVagasBadgeCount(awaitingTriage.length);

          awaitingTriage.slice(0, 5).forEach((r) => {
            dynamicNotifs.push({
              id: `vaga-notif-dir-${r.id}-pend`,
              title: 'Novo pedido de vaga por triar',
              message: `${r.solicitadoPorNome || r.nome} submeteu pedido de vaga (${r.disciplina || r.tipoSolicitacao || 'Docente'}).`,
              time: formatDateTimePt(r.solicitadoEm || r.criado),
              read: false,
              type: 'alert',
              targetPage: 'cadastro-docente',
              actionLabel: 'Analisar',
            });
          });

          schoolVagas
            .filter((r) => r.statusFluxo === 'Parecer Favorável' || r.statusFluxo === 'Parecer Não Favorável')
            .slice(0, 4)
            .forEach((r) => {
              dynamicNotifs.push({
                id: `vaga-notif-dir-${r.id}-dec`,
                title: `${r.statusFluxo} da DME`,
                message: `Parecer emitido para ${r.nome} (${r.disciplina || 'Docente'}).`,
                time: formatDateTimePt(r.avaliadoEm || r.criado),
                read: false,
                type: 'academic',
                targetPage: 'cadastro-docente',
                actionLabel: 'Ver parecer',
              });
            });
        } else if (role === 'admin') {
          const forwardedToDme = allVagas.filter((r) => r.statusFluxo === 'Encaminhado à Direção Municipal');
          setVagasBadgeCount(forwardedToDme.length);

          forwardedToDme.slice(0, 6).forEach((r) => {
            dynamicNotifs.push({
              id: `vaga-notif-dme-${r.id}-enc`,
              title: 'Pedido de vaga encaminhado',
              message: `${r.encaminhadoPorEscola || r.instAct} enviou pedido de ${r.nome} para parecer.`,
              time: formatDateTimePt(r.encaminhadoEm || r.criado),
              read: false,
              type: 'alert',
              targetPage: 'cadastro-docente',
              actionLabel: 'Avaliar',
            });
          });
        } else {
          setVagasBadgeCount(0);
        }

        // 5. Notificações operacionais persistentes (fluxo de Mini-Pautas)
        const opNotifs = getOperationalNotificationsForUser(currentUser);
        opNotifs.slice(0, 15).forEach((op: OperationalNotificationRecord) => {
          const targetPage =
            op.tipo === 'mini_pauta_devolvida' || op.tipo === 'mini_pauta_aprovada'
              ? 'minha-turma'
              : 'diretor-pautas';
          const opItem: NotificationItem & { operationalRecord?: OperationalNotificationRecord } = {
            id: `op-notif-${op.id}`,
            title: op.titulo,
            message: op.mensagem,
            time: formatWorkflowDateTime(op.createdAt),
            read: Boolean(op.lida),
            type: op.tipo === 'mini_pauta_devolvida' ? 'alert' : 'academic',
            targetPage,
            actionLabel: 'Abrir mini-pauta',
            operationalRecord: op,
          };
          if (!dynamicNotifs.some((d) => d.id === opItem.id)) {
            dynamicNotifs.push(opItem);
          }
        });

        // 6. Eventos recentes disparados pelas acções do utilizador
        const storedEvents = getStoredActionNotifications(uid);
        storedEvents.forEach((evt) => {
          if (!dynamicNotifs.some((d) => d.id === evt.id)) {
            dynamicNotifs.push(evt);
          }
        });

        const merged = dynamicNotifs
          .filter((n) => !dismissedIds.has(n.id))
          .map((n) => ({
            ...n,
            read: Boolean(n.read || readIds.has(n.id)),
          }));

        setNotifications(merged);
      } catch {}
    };

    const getQuickPendingCount = (): number => {
      try {
        const reqs = getCachedQuickRequests();
        const isDir = activeRole === 'diretor' || currentUser?.role === 'diretor';
        const allowedForDirector = ['BOLETIM_NOTAS', 'DECLARACAO_MATRICULA', 'GUIA_TRANSFERENCIA'];
        const userSchool = currentUser?.schoolName?.trim().toLowerCase();
        return reqs.filter((r) => {
          if (r.status !== 'PENDENTE' && r.status !== 'EM_ANALISE') return false;
          if (isDir) {
            if (!allowedForDirector.includes(r.serviceType)) return false;
            if (userSchool && r.targetSchoolName) {
              const target = r.targetSchoolName.trim().toLowerCase();
              return target.includes(userSchool) || userSchool.includes(target);
            }
          }
          return true;
        }).length;
      } catch {
        return 0;
      }
    };

    let latestAppsCount = 0;
    let latestQuickCount = 0;

    const updateQuickRequests = () => {
      latestQuickCount = getQuickPendingCount();
      setPendingQuickRequestsCount(latestQuickCount);
      buildUnifiedNotifications(latestAppsCount, latestQuickCount);
    };

    const updateVagasWorkflow = () => {
      buildUnifiedNotifications(latestAppsCount, latestQuickCount);
    };

    let livePendingUpdatedAt = 0;

    const computeDirectorPendingCount = (appsList = getPendingApplications()): number => {
      try {
        const deduped = deduplicateApplicationsList(appsList);
        const userSchool = currentUser?.schoolName || '';
        const userSchoolId = currentUser?.schoolId;
        return deduped.filter((a) => {
          if (String(a.status || 'pendente').toLowerCase() !== 'pendente') return false;
          if (!isSchoolDirectorApproval(a)) return false;
          if (!userSchool && !userSchoolId) return true;
          return schoolsMatch(a.schoolName, userSchool, a.schoolId, userSchoolId);
        }).length;
      } catch {
        return 0;
      }
    };

    const applyDashboardStats = (stats?: DashboardStats | null) => {
      if (!stats) return;
      const isFreshLive = Date.now() - livePendingUpdatedAt < 120000;
      const dirPending = computeDirectorPendingCount();
      if (typeof stats.pendingApplications === 'number' && !isFreshLive) {
        latestAppsCount = stats.pendingApplications;
        setPendingAppsCount({ director: dirPending, admin: stats.pendingApplications });
      } else {
        setPendingAppsCount((prev) => ({ ...prev, director: dirPending }));
      }
      if (
        (activeRole === 'admin' || currentUser?.role === 'admin') &&
        typeof stats.pendingQuickRequests === 'number'
      ) {
        latestQuickCount = stats.pendingQuickRequests;
        setPendingQuickRequestsCount(stats.pendingQuickRequests);
      }
      buildUnifiedNotifications(latestAppsCount, latestQuickCount);
    };

    const refreshCountsFromLocal = () => {
      latestQuickCount = getQuickPendingCount();
      setPendingQuickRequestsCount(latestQuickCount);
      try {
        const all = deduplicateApplicationsList(getPendingApplications());
        const admPending = all.filter((a) => String(a.status || 'pendente').toLowerCase() === 'pendente').length;
        const dirPending = computeDirectorPendingCount(all);
        latestAppsCount = admPending;
        setPendingAppsCount({
          director: dirPending,
          admin: admPending,
        });
      } catch {}
      buildUnifiedNotifications(latestAppsCount, latestQuickCount);
    };

    const updateCounts = () => {
      refreshCountsFromLocal();
      if (!currentUser || currentUser.status !== 'ativo') {
        return;
      }
      const now = Date.now();
      if (now - lastNavbarCloudSyncAt > 60000) {
        lastNavbarCloudSyncAt = now;
        if (currentUser.role === 'admin') {
          fetchDashboardStats()
            .then((stats) => applyDashboardStats(stats))
            .catch((err) => console.error('[Navbar] Erro ao obter estatísticas do dashboard:', err));
        }
      }
    };

    updateCounts();
    let syncDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    const handleSync = () => {
      if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
      syncDebounceTimer = setTimeout(() => {
        syncDebounceTimer = null;
        refreshCountsFromLocal();
      }, 150);
    };
    const handleStatsUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<any>).detail;
      const resolvedStats = (detail?.stats ?? (typeof detail?.totalSchools === 'number' ? detail : null)) as DashboardStats | null;
      if (resolvedStats) applyDashboardStats(resolvedStats);
    };
    const handlePushNotif = () => {
      buildUnifiedNotifications(latestAppsCount, latestQuickCount);
    };
    const handlePendingUpdated = (ev: Event) => {
      const pending = (ev as CustomEvent<{ pending?: number }>).detail?.pending;
      if (typeof pending === 'number') {
        livePendingUpdatedAt = Date.now();
        latestAppsCount = pending;
        const dirPending = computeDirectorPendingCount();
        setPendingAppsCount({ director: dirPending, admin: pending });
        buildUnifiedNotifications(pending, latestQuickCount);
      }
    };
    window.addEventListener('sigre-data-synced', handleSync);
    window.addEventListener('sigre-dashboard-stats-updated', handleStatsUpdated);
    window.addEventListener('sigre-pending-apps-count-updated', handlePendingUpdated);
    window.addEventListener('sigre-vagas-docentes-updated', updateVagasWorkflow);
    window.addEventListener('sigre_quick_request_created', updateQuickRequests);
    window.addEventListener('sigre_quick_request_updated', updateQuickRequests);
    window.addEventListener('sigre-push-notification', handlePushNotif);
    window.addEventListener('sigre-operational-notifications-updated', updateVagasWorkflow);
    window.addEventListener('sigre-minipauta-workflow-updated', updateVagasWorkflow);
    if (currentUser?.id) {
      void syncOperationalNotificationsFromSupabase().then(() => {
        buildUnifiedNotifications(latestAppsCount, latestQuickCount);
      });
    }
    return () => {
      if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
      window.removeEventListener('sigre-data-synced', handleSync);
      window.removeEventListener('sigre-dashboard-stats-updated', handleStatsUpdated);
      window.removeEventListener('sigre-pending-apps-count-updated', handlePendingUpdated);
      window.removeEventListener('sigre-vagas-docentes-updated', updateVagasWorkflow);
      window.removeEventListener('sigre_quick_request_created', updateQuickRequests);
      window.removeEventListener('sigre_quick_request_updated', updateQuickRequests);
      window.removeEventListener('sigre-push-notification', handlePushNotif);
      window.removeEventListener('sigre-operational-notifications-updated', updateVagasWorkflow);
      window.removeEventListener('sigre-minipauta-workflow-updated', updateVagasWorkflow);
    };
  }, [activeRole, unreadChatCount, currentUser?.id, currentUser?.email, currentUser?.role, currentUser?.status, currentUser?.schoolName, currentUser?.schoolId]);

  const isLoginLoading = (isAuthLoading && authLoadingAction === 'login') || navLoadingAction === 'login';
  const isRegisterLoading = (isAuthLoading && authLoadingAction === 'register') || navLoadingAction === 'register';

  const handleLoginClick = () => {
    if (onNavigateToLogin) {
      onNavigateToLogin();
    } else {
      onOpenGetStarted();
    }
  };

  const handleRegisterClick = () => {
    if (onNavigateToRegister) {
      onNavigateToRegister();
    } else {
      onOpenGetStarted();
    }
  };

  useEffect(() => {
    let ticking = false;
    let lastScrolled = window.scrollY > 20;
    const updateScrollUi = () => {
      ticking = false;
      const scrollY = window.scrollY;
      const nextScrolled = scrollY > 20;
      if (nextScrolled !== lastScrolled) {
        lastScrolled = nextScrolled;
        setIsScrolled(nextScrolled);
      }
      const bar = scrollProgressRef.current;
      if (bar) {
        const docHeight = document.documentElement.scrollHeight - window.innerHeight;
        const ratio = docHeight > 0 ? Math.min(1, Math.max(0, scrollY / docHeight)) : 0;
        bar.style.transform = `scaleX(${ratio})`;
      }
    };
    const handleScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(updateScrollUi);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    updateScrollUi();
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Prompt Mestre v4 Seção 18.4 & 18.5: Fecho previsível de menus e popovers com tecla Escape e coordenação com MobileFloatingNav
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showPagesDropdown) setShowPagesDropdown(false);
        if (showNotifications) setShowNotifications(false);
        if (mobileMenuOpen) setMobileMenuOpen(false);
      }
    };
    const handleToggleMobileMenu = () => {
      setShowNotifications(false);
      setMobileMenuOpen((prev) => !prev);
    };
    const handleCloseMobileMenu = () => {
      setMobileMenuOpen(false);
      setShowNotifications(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('sigre-toggle-mobile-menu', handleToggleMobileMenu);
    window.addEventListener('sigre-close-mobile-menu', handleCloseMobileMenu);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('sigre-toggle-mobile-menu', handleToggleMobileMenu);
      window.removeEventListener('sigre-close-mobile-menu', handleCloseMobileMenu);
    };
  }, [showPagesDropdown, showNotifications, mobileMenuOpen]);

  useEffect(() => {
    if (!mobileMenuOpen || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    setMobileMenuOpen(false);
    setShowNotifications(false);
    setShowPagesDropdown(false);
  }, [currentView, currentPage]);

  const notifUserId = currentUser?.id || currentUser?.email || 'anon';
  const unreadCount = notifications.filter((n) => !n.read).length;

  const markSingleAsRead = (id: string) => {
    markNotificationRead(notifUserId, id);
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n))
    );
  };

  const dismissSingleNotification = (id: string) => {
    dismissNotifications(notifUserId, [id]);
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  };

  const markAllAsRead = () => {
    markManyNotificationsRead(
      notifUserId,
      notifications.map((n) => n.id)
    );
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const handleClearRead = () => {
    const readIds = notifications.filter((n) => n.read).map((n) => n.id);
    if (readIds.length === 0) return;
    dismissNotifications(notifUserId, readIds);
    setNotifications((prev) => prev.filter((n) => !n.read));
  };

  const handleOpenNotification = (item: NotificationItem) => {
    markNotificationRead(notifUserId, item.id);
    const opRec = (item as any).operationalRecord as OperationalNotificationRecord | undefined;
    if (opRec) {
      void markOperationalNotificationRead(opRec.id);
      setPendingMiniPautaDeepLink({
        miniPautaId: opRec.entidadeId,
        classe: opRec.classe,
        turma: opRec.turma,
        disciplina: opRec.disciplina,
        trimestre: opRec.trimestre,
        schoolName: opRec.schoolName,
      });
    }
    setNotifications((prev) =>
      prev.map((n) => (n.id === item.id ? { ...n, read: true } : n))
    );
    setShowNotifications(false);
    if (item.actionType === 'chat' && onOpenChat) {
      onOpenChat();
    } else if (item.targetPage) {
      onSelectPage(item.targetPage);
    }
  };

  const isMobileNavActive = (...views: string[]) =>
    currentPage === 'home' && views.includes(currentView);

  const mobileNavBtnClass = (...views: string[]) =>
    `sigre-icon-btn text-left min-h-[44px] py-2.5 px-3 rounded-[12px] text-[13px] cursor-pointer flex items-center gap-2.5 transition-colors ${
      isMobileNavActive(...views)
        ? 'bg-[#f75142]/10 text-[#f75142] font-semibold'
        : 'text-[#232529] hover:bg-[#F2F2F7] font-medium'
    }`;

  const mobileNavBadgeBtnClass = (...views: string[]) =>
    `sigre-icon-btn text-left min-h-[44px] py-2.5 px-3 rounded-[12px] text-[13px] cursor-pointer flex items-center justify-between gap-2 transition-colors ${
      isMobileNavActive(...views)
        ? 'bg-[#f75142]/10 text-[#f75142] font-semibold'
        : 'text-[#232529] hover:bg-[#F2F2F7] font-medium'
    }`;

  const navigateAndCloseMobile = (page: string) => {
    setMobileMenuOpen(false);
    onSelectPage(page);
  };

  return (
    <>
      <a href="#main-content" className="skip-to-content-link">
        Saltar para o conteúdo principal
      </a>
      {isScrolled && <div className="no-print print:hidden w-full h-14 sm:h-[72px]" aria-hidden="true" />}
      <header
        id="siteHeader"
        className={`no-print print:hidden site-header w-full bg-[#f75142] transition-all duration-200 ${
          isScrolled
            ? 'fixed top-0 left-0 right-0 z-30 border-b border-white/15 shadow-[0_6px_24px_rgba(247,81,66,0.28)] is-scrolled'
            : 'relative z-30 border-b border-[#f75142]'
        }`}
      >
        <nav
          id="sigre-navbar"
          aria-label="Navegação principal"
          className="w-full max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-14 sm:h-[72px] flex items-center justify-between gap-2 sm:gap-3"
        >
        {/* Dynamic Scroll Progress Bar (GPU scaleX via ref — zero React re-renders) */}
        <div
          id="navbar-scroll-progress"
          ref={scrollProgressRef}
          aria-hidden="true"
          className="absolute bottom-0 left-0 w-full h-[2px] bg-white/85 origin-left will-change-transform"
          style={{ transform: 'scaleX(0)' }}
        />

        {/* Navegação Principal Directa (1 clique) + Menu Mais */}
        {currentUser ? (
          <div className="hidden md:flex items-center gap-1 min-w-0">
            {activeRole === 'admin' && (
              <>
                <button
                  type="button"
                  onClick={() => onSelectPage('admin-dashboard')}
                  className={`inline-flex items-center gap-1.5 h-9 px-2.5 lg:px-3 rounded-full text-[13px] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    currentView === 'admin-dashboard' || currentView === 'home'
                      ? 'bg-white text-[#f75142] font-semibold'
                      : 'text-white/95 hover:bg-white/15 hover:text-white font-medium'
                  }`}
                >
                  <LayoutDashboard className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                  <span>Início</span>
                </button>
                {canUserAccessView(currentUser ?? null, 'admin-escolas').allowed && (
                  <button
                    type="button"
                    {...getPrefetchHandlers('admin-escolas')}
                    onClick={() => onSelectPage('admin-escolas')}
                    className={`inline-flex items-center gap-1.5 h-9 px-2.5 lg:px-3 rounded-full text-[13px] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      currentView === 'admin-escolas'
                        ? 'bg-white text-[#f75142] font-semibold'
                        : 'text-white/95 hover:bg-white/15 hover:text-white font-medium'
                    }`}
                  >
                    <School className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                    <span>Escolas</span>
                  </button>
                )}
                {canUserAccessView(currentUser ?? null, 'admin-directores').allowed && (
                  <button
                    type="button"
                    {...getPrefetchHandlers('admin-directores')}
                    onClick={() => onSelectPage('admin-directores')}
                    className={`hidden lg:inline-flex items-center gap-1.5 h-9 px-3 rounded-full text-[13px] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      currentView === 'admin-directores'
                        ? 'bg-white text-[#f75142] font-semibold'
                        : 'text-white/95 hover:bg-white/15 hover:text-white font-medium'
                    }`}
                  >
                    <UserCheck className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                    <span>Directores</span>
                  </button>
                )}
                {canUserAccessView(currentUser ?? null, 'admin-professores').allowed && (
                  <button
                    type="button"
                    {...getPrefetchHandlers('admin-professores')}
                    onClick={() => onSelectPage('admin-professores')}
                    className={`inline-flex items-center gap-1.5 h-9 px-2.5 lg:px-3 rounded-full text-[13px] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      currentView === 'admin-professores'
                        ? 'bg-white text-[#f75142] font-semibold'
                        : 'text-white/95 hover:bg-white/15 hover:text-white font-medium'
                    }`}
                  >
                    <GraduationCap className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                    <span>Professores</span>
                  </button>
                )}
                {canUserAccessView(currentUser ?? null, 'admin-alunos').allowed && (
                  <button
                    type="button"
                    {...getPrefetchHandlers('admin-alunos')}
                    onClick={() => onSelectPage('admin-alunos')}
                    className={`inline-flex items-center gap-1.5 h-9 px-2.5 lg:px-3 rounded-full text-[13px] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      currentView === 'admin-alunos'
                        ? 'bg-white text-[#f75142] font-semibold'
                        : 'text-white/95 hover:bg-white/15 hover:text-white font-medium'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                    <span>Alunos</span>
                  </button>
                )}
              </>
            )}

            {activeRole === 'diretor' && (
              <>
                <button
                  type="button"
                  onClick={() => onSelectPage('diretor-dashboard')}
                  className={`inline-flex items-center gap-1.5 h-9 px-2.5 lg:px-3 rounded-full text-[13px] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    currentView === 'diretor-dashboard' || currentView === 'home'
                      ? 'bg-white text-[#f75142] font-semibold'
                      : 'text-white/95 hover:bg-white/15 hover:text-white font-medium'
                  }`}
                >
                  <LayoutDashboard className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                  <span>Início</span>
                </button>
                {canUserAccessView(currentUser ?? null, 'diretor-alunos').allowed && (
                  <button
                    type="button"
                    {...getPrefetchHandlers('diretor-alunos')}
                    onClick={() => onSelectPage('diretor-alunos')}
                    className={`inline-flex items-center gap-1.5 h-9 px-2.5 lg:px-3 rounded-full text-[13px] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      currentView === 'diretor-alunos'
                        ? 'bg-white text-[#f75142] font-semibold'
                        : 'text-white/95 hover:bg-white/15 hover:text-white font-medium'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                    <span>Alunos</span>
                  </button>
                )}
                {canUserAccessView(currentUser ?? null, 'diretor-professores').allowed && (
                  <button
                    type="button"
                    {...getPrefetchHandlers('diretor-professores')}
                    onClick={() => onSelectPage('diretor-professores')}
                    className={`inline-flex items-center gap-1.5 h-9 px-2.5 lg:px-3 rounded-full text-[13px] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      currentView === 'diretor-professores'
                        ? 'bg-white text-[#f75142] font-semibold'
                        : 'text-white/95 hover:bg-white/15 hover:text-white font-medium'
                    }`}
                  >
                    <GraduationCap className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                    <span>Professores</span>
                  </button>
                )}
                {canUserAccessView(currentUser ?? null, 'diretor-salas').allowed && (
                  <button
                    type="button"
                    {...getPrefetchHandlers('diretor-salas')}
                    onClick={() => onSelectPage('diretor-salas')}
                    className={`hidden lg:inline-flex items-center gap-1.5 h-9 px-3 rounded-full text-[13px] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      currentView === 'diretor-salas'
                        ? 'bg-white text-[#f75142] font-semibold'
                        : 'text-white/95 hover:bg-white/15 hover:text-white font-medium'
                    }`}
                  >
                    <DoorOpen className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                    <span>Salas</span>
                  </button>
                )}
                {canUserAccessView(currentUser ?? null, 'diretor-pautas').allowed && (
                  <button
                    type="button"
                    {...getPrefetchHandlers('diretor-pautas')}
                    onClick={() => onSelectPage('diretor-pautas')}
                    className={`inline-flex items-center gap-1.5 h-9 px-2.5 lg:px-3 rounded-full text-[13px] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      currentView === 'diretor-pautas'
                        ? 'bg-white text-[#f75142] font-semibold'
                        : 'text-white/95 hover:bg-white/15 hover:text-white font-medium'
                    }`}
                  >
                    <ClipboardCheck className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                    <span>Pautas</span>
                  </button>
                )}
              </>
            )}

            {activeRole === 'professor' && (
              <>
                <button
                  type="button"
                  {...getPrefetchHandlers('minha-turma')}
                  onClick={() => onSelectPage('minha-turma')}
                  className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-full text-[13px] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    currentView === 'minha-turma'
                      ? 'bg-white text-[#f75142] font-semibold'
                      : 'text-white/95 hover:bg-white/15 hover:text-white font-medium'
                  }`}
                >
                  <BookOpen className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                  <span>Minha Turma</span>
                </button>
                <button
                  type="button"
                  {...getPrefetchHandlers('professor-presenca')}
                  onClick={() => onSelectPage('professor-presenca')}
                  className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-full text-[13px] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    currentView === 'professor-presenca'
                      ? 'bg-white text-[#f75142] font-semibold'
                      : 'text-white/95 hover:bg-white/15 hover:text-white font-medium'
                  }`}
                >
                  <ClipboardCheck className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                  <span>Chamada</span>
                </button>
                <button
                  type="button"
                  {...getPrefetchHandlers('estatisticas')}
                  onClick={() => onSelectPage('estatisticas')}
                  className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-full text-[13px] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    currentView === 'estatisticas'
                      ? 'bg-white text-[#f75142] font-semibold'
                      : 'text-white/95 hover:bg-white/15 hover:text-white font-medium'
                  }`}
                >
                  <BarChart3 className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                  <span>Estatísticas</span>
                </button>
              </>
            )}

            {/* Menu Mais (acesso completo a todos os módulos) */}
            <div className="relative">
              <button
                id="nav-paginas-dropdown"
                type="button"
                aria-expanded={showPagesDropdown}
                aria-haspopup="menu"
                aria-controls="nav-paginas-menu"
                onClick={() => setShowPagesDropdown((prev) => !prev)}
                onBlur={() => setTimeout(() => setShowPagesDropdown(false), 200)}
                className={`inline-flex items-center gap-1 h-9 rounded-full px-3 text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  showPagesDropdown
                    ? 'bg-white/20 text-white'
                    : 'text-white/95 hover:bg-white/15 hover:text-white'
                }`}
              >
                <span>Mais</span>
                <ChevronDown
                  aria-hidden="true"
                  className={`w-3.5 h-3.5 text-white/85 transition-transform duration-200 ${
                    showPagesDropdown ? 'rotate-180 text-white' : ''
                  }`}
                />
              </button>

              {showPagesDropdown && (
                <div
                  id="nav-paginas-menu"
                  role="menu"
                  aria-label="Menu de páginas do sistema"
                  className="absolute top-full left-0 mt-2.5 w-[272px] max-w-[calc(100vw-24px)] max-h-[calc(100dvh-88px)] overflow-y-auto bg-white rounded-[20px] shadow-[0_12px_32px_rgba(35,37,41,0.12)] border border-[#E8E8ED] p-1.5 z-50 animate-in fade-in zoom-in-95 duration-150"
                >
                  {activeRole === 'admin' ? (
                    <>
                      <button
                        onClick={() => {
                          onSelectPage('admin-dashboard');
                          setShowPagesDropdown(false);
                        }}
                        className="w-full text-left px-3 py-2 rounded-[12px] text-[13px] font-medium text-[#383B42] hover:bg-[#F2F2F7] hover:text-[#232529] transition-colors cursor-pointer flex items-center gap-2.5"
                      >
                        <LayoutDashboard className="w-4 h-4 text-[#6E6E73]" strokeWidth={2} />
                        <span>Painel Central Admin</span>
                      </button>
                      {canUserAccessView(currentUser ?? null, 'admin-estatisticas').allowed && (
                        <button
                          {...getPrefetchHandlers('admin-estatisticas')}
                          onClick={() => {
                            onSelectPage('admin-estatisticas');
                            setShowPagesDropdown(false);
                          }}
                          className="w-full text-left px-3 py-2 rounded-[12px] text-[13px] font-medium text-[#383B42] hover:bg-[#F2F2F7] hover:text-[#232529] transition-colors cursor-pointer flex items-center gap-2.5"
                        >
                          <BarChart3 className="w-4 h-4 text-[#6E6E73]" strokeWidth={2} />
                          <span>Estatísticas da Rede</span>
                        </button>
                      )}
                      {canUserAccessView(currentUser ?? null, 'admin-escolas').allowed && (
                        <button
                          {...getPrefetchHandlers('admin-escolas')}
                          onClick={() => {
                            onSelectPage('admin-escolas');
                            setShowPagesDropdown(false);
                          }}
                          className="w-full text-left px-3 py-2 rounded-[12px] text-[13px] font-medium text-[#383B42] hover:bg-[#F2F2F7] hover:text-[#232529] transition-colors cursor-pointer flex items-center gap-2.5"
                        >
                          <School className="w-4 h-4 text-[#6E6E73]" strokeWidth={2} />
                          <span>Minhas Escolas</span>
                        </button>
                      )}
                      {canUserAccessView(currentUser ?? null, 'admin-directores').allowed && (
                        <button
                          {...getPrefetchHandlers('admin-directores')}
                          onClick={() => {
                            onSelectPage('admin-directores');
                            setShowPagesDropdown(false);
                          }}
                          className="w-full text-left px-3 py-2 rounded-[12px] text-[13px] font-medium text-[#383B42] hover:bg-[#F2F2F7] hover:text-[#232529] transition-colors cursor-pointer flex items-center gap-2.5"
                        >
                          <UserCheck className="w-4 h-4 text-[#6E6E73]" strokeWidth={2} />
                          <span>Meus Directores</span>
                        </button>
                      )}
                      {canUserAccessView(currentUser ?? null, 'admin-professores').allowed && (
                        <button
                          {...getPrefetchHandlers('admin-professores')}
                          onClick={() => {
                            onSelectPage('admin-professores');
                            setShowPagesDropdown(false);
                          }}
                          className="w-full text-left px-3 py-2 rounded-[12px] text-[13px] font-medium text-[#383B42] hover:bg-[#F2F2F7] hover:text-[#232529] transition-colors cursor-pointer flex items-center gap-2.5"
                        >
                          <GraduationCap className="w-4 h-4 text-[#6E6E73]" strokeWidth={2} />
                          <span>Meus Professores</span>
                        </button>
                      )}
                      {canUserAccessView(currentUser ?? null, 'admin-alunos').allowed && (
                        <button
                          {...getPrefetchHandlers('admin-alunos')}
                          onClick={() => {
                            onSelectPage('admin-alunos');
                            setShowPagesDropdown(false);
                          }}
                          className="w-full text-left px-3 py-2 rounded-[12px] text-[13px] font-medium text-[#383B42] hover:bg-[#F2F2F7] hover:text-[#232529] transition-colors cursor-pointer flex items-center gap-2.5"
                        >
                          <Users className="w-4 h-4 text-[#6E6E73]" strokeWidth={2} />
                          <span>Meus Alunos</span>
                        </button>
                      )}
                      {canUserAccessView(currentUser ?? null, 'admin-anuncios').allowed && (
                        <button
                          {...getPrefetchHandlers('admin-anuncios')}
                          onClick={() => {
                            onSelectPage('admin-anuncios');
                            setShowPagesDropdown(false);
                          }}
                          className="w-full text-left px-3 py-2 rounded-[12px] text-[13px] font-medium text-[#383B42] hover:bg-[#F2F2F7] hover:text-[#232529] transition-colors cursor-pointer flex items-center gap-2.5"
                        >
                          <Megaphone className="w-4 h-4 text-[#6E6E73]" strokeWidth={2} />
                          <span>Demandas e Editais</span>
                        </button>
                      )}
                      <div className="my-1 border-t border-[#E8E8ED]" />
                      <button
                        {...getPrefetchHandlers('admin-perfil')}
                        onClick={() => {
                          onSelectPage('admin-perfil');
                          setShowPagesDropdown(false);
                        }}
                        className="w-full text-left px-3 py-2 rounded-[12px] text-[13px] font-medium text-[#383B42] hover:bg-[#F2F2F7] hover:text-[#232529] transition-colors cursor-pointer flex items-center gap-2.5"
                      >
                        <User className="w-4 h-4 text-[#6E6E73]" strokeWidth={2} />
                        <span>
                          {(currentUser?.adminRole || currentUser?.adminStaffRole) &&
                          (currentUser?.adminRole || currentUser?.adminStaffRole) !== 'diretor_municipal' &&
                          (currentUser?.adminRole || currentUser?.adminStaffRole) !== 'admin_sistema'
                            ? `Perfil (${currentUser?.cargoTitle || 'Quadro da DME'})`
                            : 'Perfil do Administrador'}
                        </span>
                      </button>
                    </>
                  ) : activeRole === 'diretor' ? (
                    <>
                      <button
                        onClick={() => {
                          onSelectPage('diretor-dashboard');
                          setShowPagesDropdown(false);
                        }}
                        className="w-full text-left px-3 py-2 rounded-[12px] text-[13px] font-medium text-[#383B42] hover:bg-[#F2F2F7] hover:text-[#232529] transition-colors cursor-pointer flex items-center gap-2.5"
                      >
                        <LayoutDashboard className="w-4 h-4 text-[#6E6E73]" strokeWidth={2} />
                        <span>
                          {currentUser?.schoolRole === 'subdiretor_administrativo'
                            ? 'Painel do Director Administrativo'
                            : currentUser?.schoolRole === 'subdiretor_pedagogico'
                            ? 'Painel do Subdirector Pedagógico'
                            : currentUser?.schoolRole === 'secretario_escolar'
                            ? 'Painel da Secretaria Escolar'
                            : currentUser?.schoolRole === 'coordenador_pedagogico'
                            ? 'Painel da Coordenação Pedagógica'
                            : 'Painel do Director'}
                        </span>
                      </button>

                      {canUserAccessView(currentUser ?? null, 'diretor-estatisticas').allowed && (
                        <button
                          {...getPrefetchHandlers('diretor-estatisticas')}
                          onClick={() => {
                            onSelectPage('diretor-estatisticas');
                            setShowPagesDropdown(false);
                          }}
                          className="w-full text-left px-3 py-2 rounded-[12px] text-[13px] font-medium text-[#383B42] hover:bg-[#F2F2F7] hover:text-[#232529] transition-colors cursor-pointer flex items-center gap-2.5"
                        >
                          <BarChart3 className="w-4 h-4 text-[#6E6E73]" strokeWidth={2} />
                          <span>Estatísticas</span>
                        </button>
                      )}
                      {canUserAccessView(currentUser ?? null, 'diretor-professores').allowed && (
                        <button
                          {...getPrefetchHandlers('diretor-professores')}
                          onClick={() => {
                            onSelectPage('diretor-professores');
                            setShowPagesDropdown(false);
                          }}
                          className="w-full text-left px-3 py-2 rounded-[12px] text-[13px] font-medium text-[#383B42] hover:bg-[#F2F2F7] hover:text-[#232529] transition-colors cursor-pointer flex items-center gap-2.5"
                        >
                          <GraduationCap className="w-4 h-4 text-[#6E6E73]" strokeWidth={2} />
                          <span>
                            {currentUser?.schoolRole === 'subdiretor_administrativo'
                              ? 'Quadro Docente'
                              : 'Professores'}
                          </span>
                        </button>
                      )}
                      {canUserAccessView(currentUser ?? null, 'diretor-presenca').allowed && (
                        <button
                          {...getPrefetchHandlers('diretor-presenca')}
                          onClick={() => {
                            onSelectPage('diretor-presenca');
                            setShowPagesDropdown(false);
                          }}
                          className="w-full text-left px-3 py-2 rounded-[12px] text-[13px] font-medium text-[#383B42] hover:bg-[#F2F2F7] hover:text-[#232529] transition-colors cursor-pointer flex items-center gap-2.5"
                        >
                          <ClipboardCheck className="w-4 h-4 text-[#6E6E73]" strokeWidth={2} />
                          <span>Livro de Ponto</span>
                        </button>
                      )}
                      {canUserAccessView(currentUser ?? null, 'diretor-alunos').allowed && (
                        <button
                          {...getPrefetchHandlers('diretor-alunos')}
                          onClick={() => {
                            onSelectPage('diretor-alunos');
                            setShowPagesDropdown(false);
                          }}
                          className="w-full text-left px-3 py-2 rounded-[12px] text-[13px] font-medium text-[#383B42] hover:bg-[#F2F2F7] hover:text-[#232529] transition-colors cursor-pointer flex items-center gap-2.5"
                        >
                          <Users className="w-4 h-4 text-[#6E6E73]" strokeWidth={2} />
                          <span>
                            {currentUser?.schoolRole === 'subdiretor_administrativo' ||
                            currentUser?.schoolRole === 'secretario_escolar'
                              ? 'Matrículas e Alunos'
                              : 'Alunos'}
                          </span>
                        </button>
                      )}
                      {canUserAccessView(currentUser ?? null, 'diretor-servicos-rapidos').allowed && (
                        <button
                          {...getPrefetchHandlers('diretor-servicos-rapidos')}
                          onClick={() => {
                            onSelectPage('diretor-servicos-rapidos');
                            setShowPagesDropdown(false);
                          }}
                          className="w-full text-left px-3 py-2 rounded-[12px] text-[13px] font-medium text-[#383B42] hover:bg-[#F2F2F7] hover:text-[#232529] transition-colors cursor-pointer flex items-center gap-2.5"
                        >
                          <FileText className="w-4 h-4 text-[#6E6E73]" strokeWidth={2} />
                          <span>Expediente e Declarações</span>
                        </button>
                      )}
                      {canUserAccessView(currentUser ?? null, 'diretor-salas').allowed && (
                        <button
                          {...getPrefetchHandlers('diretor-salas')}
                          onClick={() => {
                            onSelectPage('diretor-salas');
                            setShowPagesDropdown(false);
                          }}
                          className="w-full text-left px-3 py-2 rounded-[12px] text-[13px] font-medium text-[#383B42] hover:bg-[#F2F2F7] hover:text-[#232529] transition-colors cursor-pointer flex items-center gap-2.5"
                        >
                          <DoorOpen className="w-4 h-4 text-[#6E6E73]" strokeWidth={2} />
                          <span>
                            {currentUser?.schoolRole === 'subdiretor_administrativo'
                              ? 'Património e Salas'
                              : 'Minhas Salas'}
                          </span>
                        </button>
                      )}
                      {canUserAccessView(currentUser ?? null, 'diretor-classes').allowed && (
                        <button
                          {...getPrefetchHandlers('diretor-classes')}
                          onClick={() => {
                            onSelectPage('diretor-classes');
                            setShowPagesDropdown(false);
                          }}
                          className="w-full text-left px-3 py-2 rounded-[12px] text-[13px] font-medium text-[#383B42] hover:bg-[#F2F2F7] hover:text-[#232529] transition-colors cursor-pointer flex items-center gap-2.5"
                        >
                          <BookOpen className="w-4 h-4 text-[#6E6E73]" strokeWidth={2} />
                          <span>Minhas Classes</span>
                        </button>
                      )}
                      {canUserAccessView(currentUser ?? null, 'diretor-pautas').allowed && (
                        <button
                          {...getPrefetchHandlers('diretor-pautas')}
                          onClick={() => {
                            onSelectPage('diretor-pautas');
                            setShowPagesDropdown(false);
                          }}
                          className="w-full text-left px-3 py-2 rounded-[12px] text-[13px] font-medium text-[#232529] bg-[#FBFBFD] hover:bg-[#F2F2F7] transition-colors cursor-pointer flex items-center gap-2.5"
                        >
                          <ClipboardCheck className="w-4 h-4 text-[#f75142]" strokeWidth={2} />
                          <span>Mini-Pautas e Pauta Final</span>
                        </button>
                      )}

                      <div className="my-1 border-t border-[#E8E8ED]" />
                      <button
                        {...getPrefetchHandlers('diretor-perfil')}
                        onClick={() => {
                          onSelectPage('diretor-perfil');
                          setShowPagesDropdown(false);
                        }}
                        className="w-full text-left px-3 py-2 rounded-[12px] text-[13px] font-medium text-[#383B42] hover:bg-[#F2F2F7] hover:text-[#232529] transition-colors cursor-pointer flex items-center gap-2.5"
                      >
                        <User className="w-4 h-4 text-[#6E6E73]" strokeWidth={2} />
                        <span>
                          {currentUser?.schoolRole === 'subdiretor_administrativo'
                            ? 'Perfil do Director Administrativo'
                            : currentUser?.schoolRole === 'subdiretor_pedagogico'
                            ? 'Perfil do Subdirector Pedagógico'
                            : currentUser?.schoolRole === 'secretario_escolar'
                            ? 'Perfil da Secretaria Escolar'
                            : currentUser?.schoolRole === 'coordenador_pedagogico'
                            ? 'Perfil da Coordenação Pedagógica'
                            : 'Perfil do Director'}
                        </span>
                      </button>
                    </>
                  ) : activeRole === 'professor' ? (
                    <>
                      <button
                        {...getPrefetchHandlers('estatisticas')}
                        onClick={() => {
                          onSelectPage('estatisticas');
                          setShowPagesDropdown(false);
                        }}
                        className="w-full text-left px-3 py-2 rounded-[12px] text-[13px] font-medium text-[#383B42] hover:bg-[#F2F2F7] hover:text-[#232529] transition-colors cursor-pointer flex items-center gap-2.5"
                      >
                        <BarChart3 className="w-4 h-4 text-[#6E6E73]" strokeWidth={2} />
                        <span>Estatísticas</span>
                      </button>
                      <button
                        {...getPrefetchHandlers('minha-turma')}
                        onClick={() => {
                          onSelectPage('minha-turma');
                          setShowPagesDropdown(false);
                        }}
                        className="w-full text-left px-3 py-2 rounded-[12px] text-[13px] font-medium text-[#383B42] hover:bg-[#F2F2F7] hover:text-[#232529] transition-colors cursor-pointer flex items-center gap-2.5"
                      >
                        <BookOpen className="w-4 h-4 text-[#6E6E73]" strokeWidth={2} />
                        <span>
                          {currentUser?.assignedClasse
                            ? `Turma (${currentUser.assignedClasse})`
                            : 'Turmas e Mini-Pautas'}
                        </span>
                      </button>
                      <button
                        {...getPrefetchHandlers('professor-presenca')}
                        onClick={() => {
                          onSelectPage('professor-presenca');
                          setShowPagesDropdown(false);
                        }}
                        className="w-full text-left px-3 py-2 rounded-[12px] text-[13px] font-medium text-[#383B42] hover:bg-[#F2F2F7] hover:text-[#232529] transition-colors cursor-pointer flex items-center justify-between"
                      >
                        <span className="flex items-center gap-2.5">
                          <ClipboardCheck className="w-4 h-4 text-[#6E6E73]" strokeWidth={2} />
                          <span>Chamada Diária</span>
                        </span>
                      </button>
                      <div className="my-1 border-t border-[#E8E8ED]" />
                      <button
                        {...getPrefetchHandlers('perfil-professor')}
                        onClick={() => {
                          onSelectPage('perfil-professor');
                          setShowPagesDropdown(false);
                        }}
                        className="w-full text-left px-3 py-2 rounded-[12px] text-[13px] font-medium text-[#383B42] hover:bg-[#F2F2F7] hover:text-[#232529] transition-colors cursor-pointer flex items-center gap-2.5"
                      >
                        <User className="w-4 h-4 text-[#6E6E73]" strokeWidth={2} />
                        <span>Perfil do Docente</span>
                      </button>
                    </>
                  ) : null}

                  {/* Fluxo de Solicitação e Aprovação de Vagas (Professor / Director Geral / Direcção Municipal) */}
                  {currentUser && canUserAccessView(currentUser, 'cadastro-docente').allowed && (
                    <>
                      <div className="my-1 border-t border-[#E8E8ED]" />
                      <button
                        id="dropdown-pedido-vaga-docente-btn"
                        {...getPrefetchHandlers('cadastro-docente')}
                        onClick={() => {
                          onSelectPage('cadastro-docente');
                          setShowPagesDropdown(false);
                        }}
                        className="w-full text-left px-3 py-2 rounded-[12px] text-[13px] font-medium text-[#232529] hover:bg-[#F2F2F7] transition-colors cursor-pointer flex items-center justify-between"
                      >
                        <span className="flex items-center gap-2.5">
                          <UserCheck className="w-4 h-4 text-[#6E6E73]" />
                          <span>
                            {activeRole === 'professor'
                              ? 'Pedido de Vaga Docente'
                              : activeRole === 'diretor'
                              ? 'Triagem de Vagas Docentes'
                              : 'Avaliação e Parecer de Vagas'}
                          </span>
                        </span>
                        {vagasBadgeCount > 0 && (
                          <span className="text-[11px] bg-[#f75142] text-white font-semibold px-1.5 py-0.5 rounded-full tabular-nums">
                            {vagasBadgeCount}
                          </span>
                        )}
                      </button>
                    </>
                  )}

                  {/* Serviços SIGRE Oficial (Administração Municipal com competência de RH/Efectividade) */}
                  {currentUser &&
                    currentUser.role === 'admin' &&
                    activeRole === 'admin' &&
                    canUserAccessView(currentUser, 'declaracao-efectividade').allowed && (
                      <>
                        <div className="my-1 border-t border-[#E8E8ED]" />
                        <button
                          id="dropdown-servicos-sigre-btn"
                          {...getPrefetchHandlers('declaracao-efectividade')}
                          onClick={() => {
                            onSelectPage('declaracao-efectividade');
                            setShowPagesDropdown(false);
                          }}
                          className="w-full text-left px-3 py-2 rounded-[12px] text-[13px] font-medium text-[#232529] hover:bg-[#F2F2F7] transition-colors cursor-pointer flex items-center justify-between"
                        >
                          <span className="flex items-center gap-2.5">
                            <FileText className="w-4 h-4 text-[#6E6E73]" />
                            <span>Serviços SIGRE</span>
                          </span>
                          {pendingQuickRequestsCount > 0 && (
                            <span className="text-[11px] bg-[#f75142] text-white font-semibold px-1.5 py-0.5 rounded-full tabular-nums">
                              {pendingQuickRequestsCount}
                            </span>
                          )}
                        </button>
                      </>
                    )}

                  {/* Serviço SIGRE: Ficha de Avaliação de Desempenho */}
                  {currentUser &&
                    (activeRole === 'diretor' ||
                      (activeRole === 'admin' &&
                        !canUserAccessView(currentUser, 'declaracao-efectividade').allowed)) &&
                    canUserAccessView(currentUser, 'ficha-avaliacao').allowed && (
                      <>
                        <div className="my-1 border-t border-[#E8E8ED]" />
                        <button
                          id="dropdown-sigre-ficha-avaliacao-btn"
                          {...getPrefetchHandlers('ficha-avaliacao')}
                          onClick={() => {
                            onSelectPage('ficha-avaliacao');
                            setShowPagesDropdown(false);
                          }}
                          className="w-full text-left px-3 py-2 rounded-[12px] text-[13px] font-medium text-[#232529] hover:bg-[#F2F2F7] transition-colors cursor-pointer flex items-center justify-between"
                        >
                          <span className="flex items-center gap-2.5">
                            <ClipboardCheck className="w-4 h-4 text-[#6E6E73]" />
                            <span>Ficha de Avaliação</span>
                          </span>
                        </button>
                      </>
                    )}

                  {/* Serviços Rápidos (Para Directores, Subdirectores, Professores e outros órgãos escolares) */}
                  {(!currentUser || activeRole !== 'admin' || currentUser.role !== 'admin') && (
                    <>
                      <div className="my-1 border-t border-[#E8E8ED]" />
                      <button
                        id="dropdown-servicos-rapidos-btn"
                        {...getPrefetchHandlers(activeRole === 'diretor' ? 'diretor-servicos-rapidos' : 'servicos-rapidos')}
                        onClick={() => {
                          onSelectPage(activeRole === 'diretor' ? 'diretor-servicos-rapidos' : 'servicos-rapidos');
                          setShowPagesDropdown(false);
                        }}
                        className="w-full text-left px-3 py-2 rounded-[12px] text-[13px] font-medium text-[#232529] hover:bg-[#F2F2F7] transition-colors cursor-pointer flex items-center justify-between"
                      >
                        <span className="flex items-center gap-2.5">
                          <Zap className="w-4 h-4 text-[#6E6E73]" />
                          <span>Serviços Rápidos</span>
                        </span>
                        {currentUser && activeRole === 'diretor' && pendingQuickRequestsCount > 0 && (
                          <span className="text-[11px] bg-[#f75142] text-white font-semibold px-1.5 py-0.5 rounded-full tabular-nums">
                            {pendingQuickRequestsCount}
                          </span>
                        )}
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div aria-hidden="true" />
        )}

        {/* Zona Direita: Utilitários e Perfil */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {currentUser && (
            <>
              {/* Quick Approvals Button for Director */}
              {activeRole === 'diretor' && (
                <>
                  {canUserAccessView(currentUser ?? null, 'diretor-aprovacoes').allowed && (
                    <button
                      id="navbar-director-quick-approvals-btn"
                      {...getPrefetchHandlers('diretor-aprovacoes')}
                      onClick={() => onSelectPage('diretor-aprovacoes')}
                      className={`hidden sm:inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        currentView === 'diretor-aprovacoes' || currentView === 'diretor-inscricoes'
                          ? 'bg-white text-[#f75142]'
                          : 'bg-white/15 hover:bg-white/25 text-white'
                      }`}
                      title="Aprovação de Inscrições da Escola"
                    >
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>Inscrições</span>
                      {pendingAppsCount.director > 0 && (
                        <span
                          className={`text-[11px] font-semibold px-1.5 py-0.5 rounded-full leading-none tabular-nums ${
                            currentView === 'diretor-aprovacoes' || currentView === 'diretor-inscricoes'
                              ? 'bg-[#f75142] text-white'
                              : 'bg-white text-[#f75142]'
                          }`}
                        >
                          {pendingAppsCount.director}
                        </span>
                      )}
                    </button>
                  )}

                  {canUserAccessView(currentUser ?? null, 'diretor-servicos-rapidos').allowed && (
                    <button
                      id="navbar-director-quick-services-btn"
                      {...getPrefetchHandlers('diretor-servicos-rapidos')}
                      onClick={() => onSelectPage('diretor-servicos-rapidos')}
                      className={`hidden xl:inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        currentView === 'diretor-servicos-rapidos'
                          ? 'bg-white text-[#f75142]'
                          : 'bg-white/15 hover:bg-white/25 text-white'
                      }`}
                      title="Serviços Rápidos: Boletins de Notas, Matrículas, Frequências e Transferências"
                    >
                      <Zap className="w-4 h-4 shrink-0" />
                      <span>Serviços Rápidos</span>
                    </button>
                  )}
                </>
              )}

              {/* Quick Approvals Button for Admin */}
              {activeRole === 'admin' && canUserAccessView(currentUser ?? null, 'admin-aprovacoes').allowed && (
                <button
                  id="navbar-admin-quick-approvals-btn"
                  {...getPrefetchHandlers('admin-aprovacoes')}
                  onClick={() => onSelectPage('admin-aprovacoes')}
                  className={`hidden sm:inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    currentView === 'admin-aprovacoes' || currentView === 'admin-inscricoes'
                      ? 'bg-white text-[#f75142]'
                      : 'bg-white/15 hover:bg-white/25 text-white'
                  }`}
                  title={`Central de Homologações (${OFFICIAL_DME_ADMIN_EMAIL})`}
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>Homologações</span>
                  {pendingAppsCount.admin > 0 && (
                    <span
                      className={`text-[11px] font-semibold px-1.5 py-0.5 rounded-full leading-none tabular-nums ${
                        currentView === 'admin-aprovacoes' || currentView === 'admin-inscricoes'
                          ? 'bg-[#f75142] text-white'
                          : 'bg-white text-[#f75142]'
                      }`}
                    >
                      {pendingAppsCount.admin}
                    </span>
                  )}
                </button>
              )}

              {/* Force Cloud Sync Trigger */}
              {onForceCloudSync && (
                <button
                  id="navbar-force-cloud-sync-btn"
                  type="button"
                  onClick={onForceCloudSync}
                  disabled={isForceSyncing}
                  className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-full text-white/95 hover:bg-white/15 hover:text-white disabled:opacity-60 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
                  title="Limpar cache local e sincronizar dados frescos da nuvem"
                >
                  <RefreshCw className={`w-4 h-4 ${isForceSyncing ? 'animate-spin' : ''}`} />
                  <span className="hidden lg:inline">{isForceSyncing ? 'A sincronizar...' : 'Sincronizar'}</span>
                </button>
              )}

              {/* Notification Bell */}
              <div className="relative">
                <button
                  ref={notifBellRef}
                  id="notification-bell-btn"
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    window.dispatchEvent(new CustomEvent('sigre-close-overlays'));
                    setShowNotifications((prev) => !prev);
                  }}
                  aria-expanded={showNotifications}
                  aria-haspopup="dialog"
                  className="relative p-2 min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-full text-white hover:bg-white/15 transition-colors cursor-pointer focus:outline-none"
                  title="Notificações"
                  aria-label={unreadCount > 0 ? `Notificações (${unreadCount} não lidas)` : 'Notificações'}
                >
                  <Bell className="w-5 h-5" strokeWidth={2} />
                  {unreadCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-white text-[#f75142] text-[11px] font-semibold flex items-center justify-center ring-2 ring-[#f75142] tabular-nums">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </button>

                <NotificationsModal
                  isOpen={showNotifications}
                  onClose={() => setShowNotifications(false)}
                  anchorRef={notifBellRef}
                  notifications={notifications}
                  filter={notifFilter}
                  onFilterChange={setNotifFilter}
                  onOpenItem={handleOpenNotification}
                  onMarkItemRead={markSingleAsRead}
                  onDismissItem={dismissSingleNotification}
                  onMarkAllRead={markAllAsRead}
                  onClearRead={handleClearRead}
                />
              </div>

              {/* Direct Settings Trigger Icon */}
              {onOpenSettings && (
                <button
                  id="navbar-settings-btn"
                  type="button"
                  onClick={onOpenSettings}
                  className="hidden sm:inline-flex items-center justify-center p-2 min-w-[40px] min-h-[40px] text-white/95 hover:bg-white/15 hover:text-white rounded-full transition-colors cursor-pointer shrink-0"
                  title="Configurações do Perfil"
                  aria-label="Configurações do Perfil"
                >
                  <Settings className="w-5 h-5" strokeWidth={2} />
                </button>
              )}
            </>
          )}

          {/* Logged-in User Profile Pill or Guest Actions */}
          {currentUser ? (
            <div className="flex items-center gap-1.5">
              <button
                id="navbar-user-profile-btn"
                type="button"
                onClick={onOpenProfile}
                className="flex items-center gap-2 rounded-full bg-white/16 hover:bg-white/24 border border-white/25 p-1 sm:pl-1.5 sm:pr-3.5 sm:py-1 min-h-[38px] min-w-[38px] justify-center transition-colors cursor-pointer shrink-0"
                title="Meu Perfil"
                aria-label={`Meu Perfil (${currentUser.firstName})`}
              >
                <div className="w-7 h-7 rounded-full bg-white text-[#f75142] flex items-center justify-center text-xs font-semibold uppercase shrink-0">
                  {currentUser.firstName.charAt(0)}
                </div>
                <span className="text-sm font-medium text-white hidden sm:inline-flex items-center gap-1 max-w-[155px]">
                  <span className="truncate">{currentUser.firstName}</span>
                  {currentUserVerification?.isVerified && (
                    <VerifiedBadge
                      verified
                      onBrand
                      size={15}
                      tooltip={currentUserVerification.tooltip}
                    />
                  )}
                </span>
              </button>
              {onLogout && (
                <button
                  id="navbar-logout-btn"
                  type="button"
                  onClick={onLogout}
                  className="hidden sm:inline-flex items-center justify-center p-2 min-w-[40px] min-h-[40px] text-white/85 hover:text-white hover:bg-white/15 rounded-full transition-colors cursor-pointer shrink-0"
                  title="Encerrar sessão"
                  aria-label="Encerrar sessão"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                id="navbar-entrar-btn"
                type="button"
                onClick={handleLoginClick}
                disabled={isLoginLoading || isRegisterLoading}
                aria-busy={isLoginLoading}
                className={`inline-flex items-center justify-center gap-1.5 font-medium text-xs sm:text-sm px-3.5 sm:px-4 py-2 min-h-[38px] rounded-full transition-colors cursor-pointer whitespace-nowrap ${
                  isLoginLoading || isRegisterLoading ? 'opacity-75 cursor-wait' : ''
                } ${
                  currentPage === 'login'
                    ? 'bg-white/20 text-white'
                    : 'text-white hover:bg-white/15'
                }`}
              >
                {isLoginLoading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-current shrink-0" />
                    <span className="hidden sm:inline">A entrar...</span>
                  </>
                ) : (
                  <span>Entrar</span>
                )}
              </button>
              <button
                id="navbar-comecar-btn"
                type="button"
                onClick={handleRegisterClick}
                disabled={isLoginLoading || isRegisterLoading}
                aria-busy={isRegisterLoading}
                className={`inline-flex items-center justify-center gap-1.5 text-[#f75142] font-semibold text-xs sm:text-sm px-4 sm:px-5 py-2 min-h-[38px] rounded-full transition-colors cursor-pointer whitespace-nowrap bg-white hover:bg-white/90 ${
                  isLoginLoading || isRegisterLoading ? 'opacity-75 cursor-wait' : ''
                } ${
                  currentPage === 'register'
                    ? 'ring-2 ring-white/40'
                    : ''
                }`}
              >
                {isRegisterLoading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#f75142] shrink-0" />
                    <span>A carregar...</span>
                  </>
                ) : (
                  <span>Inscrever-se</span>
                )}
              </button>
            </div>
          )}

          {/* Mobile menu hamburger */}
          <button
            id="mobile-menu-toggle"
            type="button"
            aria-expanded={mobileMenuOpen}
            aria-label={mobileMenuOpen ? 'Fechar menu de navegação' : 'Abrir menu de navegação'}
            onClick={() => {
              setShowNotifications(false);
              window.dispatchEvent(new CustomEvent('sigre-close-overlays'));
              setMobileMenuOpen((prev) => !prev);
            }}
            className="md:hidden p-2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-white hover:bg-white/15 rounded-full focus:outline-none cursor-pointer shrink-0"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </nav>
    </header>

    {/* Mobile Drawer Menu rendered via Portal outside <header> z-30 stacking context */}
    {mobileMenuOpen &&
      typeof document !== 'undefined' &&
      createPortal(
        <div data-no-sheet="true" className="md:hidden fixed inset-0 z-[115] no-print print:hidden">
          <div
            data-no-sheet="true"
            className="fixed inset-0 bg-[#232529]/45 animate-in fade-in duration-150"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Menu de navegação móvel"
            className="fixed top-[62px] left-3 right-3 max-h-[calc(100dvh-5.5rem-env(safe-area-inset-bottom,0px))] overflow-y-auto overscroll-contain bg-white rounded-[24px] shadow-[0_18px_44px_rgba(35,37,41,0.18)] border border-[#E8E8ED] px-4 pb-4 pt-2 flex flex-col gap-1 animate-in fade-in slide-in-from-top-3 duration-200 text-[#232529]"
          >
            <div className="flex items-center justify-between py-2.5 mb-1 border-b border-[#E8E8ED] sticky top-0 bg-white z-10">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs font-semibold text-[#6E6E73] uppercase tracking-wider">
                  Navegação
                </span>
                {currentUser && (
                  <span className="text-xs font-medium text-[#232529] truncate">
                    · {currentUser.firstName}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Fechar menu"
                className="sigre-icon-btn text-[#383B42] hover:text-[#232529] min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Role Page Links in Mobile Menu — STRICTLY excluding views already pinned in the floating dock */}
            {currentUser && (
              activeRole === 'admin' ? (
                <>
                  {!dockPinnedViews.has('admin-dashboard') && (
                    <button
                      type="button"
                      onClick={() => navigateAndCloseMobile('admin-dashboard')}
                      className={mobileNavBtnClass('home', 'admin-dashboard')}
                    >
                      <LayoutDashboard className="w-4 h-4 shrink-0 opacity-80" />
                      <span>Painel Central</span>
                    </button>
                  )}
                  {!dockPinnedViews.has('admin-estatisticas') && canUserAccessView(currentUser ?? null, 'admin-estatisticas').allowed && (
                    <button
                      type="button"
                      {...getPrefetchHandlers('admin-estatisticas')}
                      onClick={() => navigateAndCloseMobile('admin-estatisticas')}
                      className={mobileNavBtnClass('admin-estatisticas')}
                    >
                      <BarChart3 className="w-4 h-4 shrink-0 opacity-80" />
                      <span>Estatísticas da Rede</span>
                    </button>
                  )}
                  {!dockPinnedViews.has('admin-escolas') && canUserAccessView(currentUser ?? null, 'admin-escolas').allowed && (
                    <button
                      type="button"
                      {...getPrefetchHandlers('admin-escolas')}
                      onClick={() => navigateAndCloseMobile('admin-escolas')}
                      className={mobileNavBtnClass('admin-escolas')}
                    >
                      <School className="w-4 h-4 shrink-0 opacity-80" />
                      <span>Escolas</span>
                    </button>
                  )}
                  {!dockPinnedViews.has('admin-directores') && canUserAccessView(currentUser ?? null, 'admin-directores').allowed && (
                    <button
                      type="button"
                      {...getPrefetchHandlers('admin-directores')}
                      onClick={() => navigateAndCloseMobile('admin-directores')}
                      className={mobileNavBtnClass('admin-directores')}
                    >
                      <UserCheck className="w-4 h-4 shrink-0 opacity-80" />
                      <span>Directores</span>
                    </button>
                  )}
                  {!dockPinnedViews.has('admin-professores') && canUserAccessView(currentUser ?? null, 'admin-professores').allowed && (
                    <button
                      type="button"
                      {...getPrefetchHandlers('admin-professores')}
                      onClick={() => navigateAndCloseMobile('admin-professores')}
                      className={mobileNavBtnClass('admin-professores')}
                    >
                      <GraduationCap className="w-4 h-4 shrink-0 opacity-80" />
                      <span>Professores</span>
                    </button>
                  )}
                  {!dockPinnedViews.has('admin-alunos') && canUserAccessView(currentUser ?? null, 'admin-alunos').allowed && (
                    <button
                      type="button"
                      {...getPrefetchHandlers('admin-alunos')}
                      onClick={() => navigateAndCloseMobile('admin-alunos')}
                      className={mobileNavBtnClass('admin-alunos')}
                    >
                      <Users className="w-4 h-4 shrink-0 opacity-80" />
                      <span>Alunos</span>
                    </button>
                  )}
                  {!dockPinnedViews.has('admin-anuncios') && canUserAccessView(currentUser ?? null, 'admin-anuncios').allowed && (
                    <button
                      type="button"
                      {...getPrefetchHandlers('admin-anuncios')}
                      onClick={() => navigateAndCloseMobile('admin-anuncios')}
                      className={mobileNavBtnClass('admin-anuncios')}
                    >
                      <Megaphone className="w-4 h-4 shrink-0 opacity-80" />
                      <span>Demandas e Editais</span>
                    </button>
                  )}
                  {!dockPinnedViews.has('admin-aprovacoes') && canUserAccessView(currentUser ?? null, 'admin-aprovacoes').allowed && (
                    <button
                      type="button"
                      {...getPrefetchHandlers('admin-aprovacoes')}
                      onClick={() => navigateAndCloseMobile('admin-aprovacoes')}
                      className={mobileNavBadgeBtnClass('admin-aprovacoes', 'admin-inscricoes')}
                    >
                      <span className="flex items-center gap-2.5">
                        <ShieldCheck className="w-4 h-4 shrink-0 opacity-80" />
                        <span>Homologações</span>
                      </span>
                      {pendingAppsCount.admin > 0 && (
                        <span className="text-[11px] bg-[#f75142] text-white font-semibold px-1.5 py-0.5 rounded-full tabular-nums">
                          {pendingAppsCount.admin}
                        </span>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    {...getPrefetchHandlers('admin-perfil')}
                    onClick={() => navigateAndCloseMobile('admin-perfil')}
                    className={mobileNavBtnClass('admin-perfil')}
                  >
                    <User className="w-4 h-4 shrink-0 opacity-80" />
                    <span>Meu Perfil</span>
                  </button>
                </>
              ) : activeRole === 'diretor' ? (
                <>
                  {!dockPinnedViews.has('diretor-dashboard') && (
                    <button
                      type="button"
                      onClick={() => navigateAndCloseMobile('diretor-dashboard')}
                      className={mobileNavBtnClass('home', 'diretor-dashboard')}
                    >
                      <LayoutDashboard className="w-4 h-4 shrink-0 opacity-80" />
                      <span>Painel da Escola</span>
                    </button>
                  )}
                  {!dockPinnedViews.has('diretor-aprovacoes') && canUserAccessView(currentUser ?? null, 'diretor-aprovacoes').allowed && (
                    <button
                      type="button"
                      {...getPrefetchHandlers('diretor-aprovacoes')}
                      onClick={() => navigateAndCloseMobile('diretor-aprovacoes')}
                      className={mobileNavBadgeBtnClass('diretor-aprovacoes', 'diretor-inscricoes')}
                    >
                      <span className="flex items-center gap-2.5">
                        <ShieldCheck className="w-4 h-4 shrink-0 opacity-80" />
                        <span>Inscrições</span>
                      </span>
                      {pendingAppsCount.director > 0 && (
                        <span className="text-[11px] bg-[#f75142] text-white font-semibold px-1.5 py-0.5 rounded-full tabular-nums">
                          {pendingAppsCount.director}
                        </span>
                      )}
                    </button>
                  )}
                  {!dockPinnedViews.has('diretor-estatisticas') && canUserAccessView(currentUser ?? null, 'diretor-estatisticas').allowed && (
                    <button
                      type="button"
                      {...getPrefetchHandlers('diretor-estatisticas')}
                      onClick={() => navigateAndCloseMobile('diretor-estatisticas')}
                      className={mobileNavBtnClass('diretor-estatisticas')}
                    >
                      <BarChart3 className="w-4 h-4 shrink-0 opacity-80" />
                      <span>Estatísticas</span>
                    </button>
                  )}
                  {!dockPinnedViews.has('diretor-professores') && canUserAccessView(currentUser ?? null, 'diretor-professores').allowed && (
                    <button
                      type="button"
                      {...getPrefetchHandlers('diretor-professores')}
                      onClick={() => navigateAndCloseMobile('diretor-professores')}
                      className={mobileNavBtnClass('diretor-professores')}
                    >
                      <GraduationCap className="w-4 h-4 shrink-0 opacity-80" />
                      <span>{currentUser?.schoolRole === 'subdiretor_administrativo' ? 'Quadro Docente' : 'Professores'}</span>
                    </button>
                  )}
                  {!dockPinnedViews.has('diretor-presenca') && canUserAccessView(currentUser ?? null, 'diretor-presenca').allowed && (
                    <button
                      type="button"
                      {...getPrefetchHandlers('diretor-presenca')}
                      onClick={() => navigateAndCloseMobile('diretor-presenca')}
                      className={mobileNavBtnClass('diretor-presenca')}
                    >
                      <ClipboardCheck className="w-4 h-4 shrink-0 opacity-80" />
                      <span>Livro de Ponto</span>
                    </button>
                  )}
                  {!dockPinnedViews.has('diretor-alunos') && canUserAccessView(currentUser ?? null, 'diretor-alunos').allowed && (
                    <button
                      type="button"
                      {...getPrefetchHandlers('diretor-alunos')}
                      onClick={() => navigateAndCloseMobile('diretor-alunos')}
                      className={mobileNavBtnClass('diretor-alunos')}
                    >
                      <Users className="w-4 h-4 shrink-0 opacity-80" />
                      <span>Alunos</span>
                    </button>
                  )}
                  {!dockPinnedViews.has('diretor-salas') && canUserAccessView(currentUser ?? null, 'diretor-salas').allowed && (
                    <button
                      type="button"
                      {...getPrefetchHandlers('diretor-salas')}
                      onClick={() => navigateAndCloseMobile('diretor-salas')}
                      className={mobileNavBtnClass('diretor-salas')}
                    >
                      <DoorOpen className="w-4 h-4 shrink-0 opacity-80" />
                      <span>Salas</span>
                    </button>
                  )}
                  {!dockPinnedViews.has('diretor-classes') && canUserAccessView(currentUser ?? null, 'diretor-classes').allowed && (
                    <button
                      type="button"
                      {...getPrefetchHandlers('diretor-classes')}
                      onClick={() => navigateAndCloseMobile('diretor-classes')}
                      className={mobileNavBtnClass('diretor-classes')}
                    >
                      <BookOpen className="w-4 h-4 shrink-0 opacity-80" />
                      <span>Classes e Turmas</span>
                    </button>
                  )}
                  {!dockPinnedViews.has('diretor-pautas') && canUserAccessView(currentUser ?? null, 'diretor-pautas').allowed && (
                    <button
                      type="button"
                      {...getPrefetchHandlers('diretor-pautas')}
                      onClick={() => {
                        setShowPagesDropdown(false);
                        navigateAndCloseMobile('diretor-pautas');
                      }}
                      className={mobileNavBtnClass('diretor-pautas')}
                    >
                      <FileText className="w-4 h-4 shrink-0 opacity-80" />
                      <span>Mini-Pautas e Pauta Final</span>
                    </button>
                  )}
                  <button
                    type="button"
                    {...getPrefetchHandlers('diretor-perfil')}
                    onClick={() => navigateAndCloseMobile('diretor-perfil')}
                    className={mobileNavBtnClass('diretor-perfil')}
                  >
                    <User className="w-4 h-4 shrink-0 opacity-80" />
                    <span>Meu Perfil</span>
                  </button>
                </>
              ) : activeRole === 'professor' ? (
                <>
                  {!dockPinnedViews.has('estatisticas') && (
                    <button
                      type="button"
                      {...getPrefetchHandlers('estatisticas')}
                      onClick={() => navigateAndCloseMobile('estatisticas')}
                      className={mobileNavBtnClass('professor-estatisticas', 'estatisticas')}
                    >
                      <BarChart3 className="w-4 h-4 shrink-0 opacity-80" />
                      <span>Estatísticas</span>
                    </button>
                  )}
                  {!dockPinnedViews.has('professor-turma') && !dockPinnedViews.has('minha-turma') && (
                    <button
                      type="button"
                      {...getPrefetchHandlers('minha-turma')}
                      onClick={() => navigateAndCloseMobile('minha-turma')}
                      className={mobileNavBtnClass('professor-turma', 'minha-turma')}
                    >
                      <Users className="w-4 h-4 shrink-0 opacity-80" />
                      <span>
                        {currentUser?.assignedClasse
                          ? `Turma (${currentUser.assignedClasse})`
                          : 'Turmas e Mini-Pautas'}
                      </span>
                    </button>
                  )}
                  {!dockPinnedViews.has('professor-presenca') && (
                    <button
                      type="button"
                      {...getPrefetchHandlers('professor-presenca')}
                      onClick={() => navigateAndCloseMobile('professor-presenca')}
                      className={mobileNavBtnClass('professor-presenca')}
                    >
                      <ClipboardCheck className="w-4 h-4 shrink-0 opacity-80" />
                      <span>Chamada Diária</span>
                    </button>
                  )}
                  <button
                    type="button"
                    {...getPrefetchHandlers('perfil-professor')}
                    onClick={() => navigateAndCloseMobile('perfil-professor')}
                    className={mobileNavBtnClass('professor-perfil', 'perfil-professor')}
                  >
                    <User className="w-4 h-4 shrink-0 opacity-80" />
                    <span>Meu Perfil</span>
                  </button>
                </>
              ) : null
            )}

            {!currentUser && (
              <>
                <button
                  type="button"
                  onClick={() => navigateAndCloseMobile('mapas')}
                  className={mobileNavBtnClass('mapas', 'rotas', 'mapa')}
                >
                  <MapPin className="w-4 h-4 shrink-0 opacity-80" />
                  <span>Mapa de Escolas e Rotas</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigateAndCloseMobile('faq')}
                  className={mobileNavBtnClass('faq', 'perguntas')}
                >
                  <HelpCircle className="w-4 h-4 shrink-0 opacity-80" />
                  <span>Perguntas Frequentes</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenAbout();
                  }}
                  className="sigre-icon-btn text-left min-h-[44px] py-2.5 px-3 text-[#383B42] hover:bg-[#F2F2F7] rounded-[12px] text-[13px] font-medium cursor-pointer flex items-center gap-2.5"
                >
                  <BookOpen className="w-4 h-4 text-[#6E6E73] shrink-0" />
                  <span>Sobre o SIGRE</span>
                </button>
              </>
            )}

            {currentUser && currentPage === 'home' && currentView === 'home' && (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  document.getElementById('equipa')?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="sigre-icon-btn text-left min-h-[44px] py-2.5 px-3 text-[#383B42] hover:bg-[#F2F2F7] rounded-[12px] text-[13px] font-medium cursor-pointer flex items-center gap-2.5"
              >
                <GraduationCap className="w-4 h-4 text-[#6E6E73] shrink-0" />
                <span>Equipa Escolar</span>
              </button>
            )}
            {currentUser && onOpenSettings && (
              <button
                type="button"
                onClick={() => {
                  onOpenSettings();
                  setMobileMenuOpen(false);
                }}
                className="sigre-icon-btn text-left min-h-[44px] py-2.5 px-3 text-[#383B42] hover:bg-[#F2F2F7] rounded-[12px] text-[13px] font-medium cursor-pointer flex items-center gap-2.5"
              >
                <Settings className="w-4 h-4 text-[#6E6E73] shrink-0" />
                <span>Definições e Palavra-passe</span>
              </button>
            )}
            {currentUser && canUserAccessView(currentUser, 'cadastro-docente').allowed && !dockPinnedViews.has('cadastro-docente') && (
              <button
                id="mobile-menu-pedido-vaga-btn"
                type="button"
                {...getPrefetchHandlers('cadastro-docente')}
                onClick={() => navigateAndCloseMobile('cadastro-docente')}
                className={mobileNavBadgeBtnClass('cadastro-docente')}
              >
                <span className="flex items-center gap-2.5">
                  <UserCheck className="w-4 h-4 shrink-0 opacity-80" />
                  <span>
                    {activeRole === 'professor'
                      ? 'Pedido de Vaga'
                      : activeRole === 'diretor'
                      ? 'Triagem de Vagas'
                      : 'Parecer de Vagas'}
                  </span>
                </span>
                {vagasBadgeCount > 0 && (
                  <span className="text-[11px] bg-[#f75142] text-white font-semibold px-1.5 py-0.5 rounded-full tabular-nums">
                    {vagasBadgeCount}
                  </span>
                )}
              </button>
            )}
            {currentUser &&
              currentUser.role === 'admin' &&
              activeRole === 'admin' &&
              canUserAccessView(currentUser, 'declaracao-efectividade').allowed && (
                <button
                  id="mobile-menu-servicos-sigre-btn"
                  type="button"
                  {...getPrefetchHandlers('declaracao-efectividade')}
                  onClick={() => navigateAndCloseMobile('declaracao-efectividade')}
                  className={mobileNavBadgeBtnClass('declaracao-efectividade', 'servicos-sigre', 'declaracao-servico', 'guia-ferias', 'guia-colocacao')}
                >
                  <span className="flex items-center gap-2.5">
                    <FileText className="w-4 h-4 shrink-0 opacity-80" />
                    <span>Serviços SIGRE</span>
                  </span>
                  {pendingQuickRequestsCount > 0 && (
                    <span className="text-[11px] bg-[#f75142] text-white font-semibold px-1.5 py-0.5 rounded-full tabular-nums">
                      {pendingQuickRequestsCount}
                    </span>
                  )}
                </button>
              )}
            {currentUser &&
              (activeRole === 'diretor' ||
                (activeRole === 'admin' &&
                  !canUserAccessView(currentUser, 'declaracao-efectividade').allowed)) &&
              canUserAccessView(currentUser, 'ficha-avaliacao').allowed && (
                <button
                  id="mobile-menu-sigre-ficha-avaliacao-btn"
                  type="button"
                  {...getPrefetchHandlers('ficha-avaliacao')}
                  onClick={() => navigateAndCloseMobile('ficha-avaliacao')}
                  className={mobileNavBtnClass('ficha-avaliacao')}
                >
                  <ClipboardCheck className="w-4 h-4 shrink-0 opacity-80" />
                  <span>Ficha de Avaliação</span>
                </button>
              )}

            {currentUser &&
              (activeRole !== 'admin' || currentUser.role !== 'admin') &&
              !dockPinnedViews.has(activeRole === 'diretor' ? 'diretor-servicos-rapidos' : 'servicos-rapidos') && (
                <button
                  id="mobile-menu-servicos-rapidos-btn"
                  type="button"
                  {...getPrefetchHandlers(activeRole === 'diretor' ? 'diretor-servicos-rapidos' : 'servicos-rapidos')}
                  onClick={() =>
                    navigateAndCloseMobile(
                      activeRole === 'diretor' ? 'diretor-servicos-rapidos' : 'servicos-rapidos'
                    )
                  }
                  className={mobileNavBadgeBtnClass('diretor-servicos-rapidos', 'servicos-rapidos')}
                >
                  <span className="flex items-center gap-2.5">
                    <Zap className="w-4 h-4 shrink-0 opacity-80" />
                    <span>Serviços Rápidos</span>
                  </span>
                  {activeRole === 'diretor' && pendingQuickRequestsCount > 0 && (
                    <span className="text-[11px] bg-[#f75142] text-white font-semibold px-1.5 py-0.5 rounded-full tabular-nums">
                      {pendingQuickRequestsCount}
                    </span>
                  )}
                </button>
              )}
            {currentUser && onForceCloudSync && (
              <button
                type="button"
                onClick={() => {
                  onForceCloudSync();
                  setMobileMenuOpen(false);
                }}
                disabled={isForceSyncing}
                className="sigre-icon-btn text-left min-h-[44px] py-2.5 px-3 text-[#383B42] hover:bg-[#F2F2F7] disabled:opacity-60 rounded-[12px] text-[13px] font-medium cursor-pointer flex items-center gap-2.5"
              >
                <RefreshCw className={`w-4 h-4 text-[#6E6E73] shrink-0 ${isForceSyncing ? 'animate-spin' : ''}`} />
                <span>{isForceSyncing ? 'A sincronizar dados...' : 'Sincronizar dados na nuvem'}</span>
              </button>
            )}
            {onOpenChat && (
              <button
                type="button"
                onClick={() => {
                  onOpenChat();
                  setMobileMenuOpen(false);
                }}
                className="sigre-icon-btn text-left min-h-[44px] py-2.5 px-3 text-[#232529] hover:bg-[#F2F2F7] rounded-[12px] text-[13px] font-medium cursor-pointer flex items-center justify-between"
              >
                <span className="flex items-center gap-2.5">
                  <MessageSquare className="w-4 h-4 text-[#f75142] shrink-0" />
                  <span>Chat de Suporte</span>
                </span>
                {unreadChatCount > 0 && (
                  <span className="text-[11px] bg-[#f75142] text-white font-semibold px-1.5 py-0.5 rounded-full tabular-nums">
                    {unreadChatCount}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onOpenSupport();
                setMobileMenuOpen(false);
              }}
              className="sigre-icon-btn text-left min-h-[44px] py-2.5 px-3 text-[#383B42] hover:bg-[#F2F2F7] rounded-[12px] text-[13px] font-medium cursor-pointer flex items-center gap-2.5"
            >
              <Bell className="w-4 h-4 text-[#6E6E73] shrink-0" />
              <span>Suporte e Contacto</span>
            </button>
            <div className="pt-2.5 mt-1 border-t border-[#E8E8ED]">
              {currentUser ? (
                <button
                  type="button"
                  onClick={() => {
                    onLogout?.();
                    setMobileMenuOpen(false);
                  }}
                  className="w-full min-h-[44px] bg-[#f75142]/10 hover:bg-[#f75142]/15 text-[#f75142] font-semibold text-xs py-3 rounded-full text-center transition-colors cursor-pointer flex items-center justify-center gap-2"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sair da Conta ({currentUser.firstName})</span>
                </button>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    id="mobile-entrar-btn"
                    type="button"
                    onClick={() => {
                      handleLoginClick();
                      setMobileMenuOpen(false);
                    }}
                    disabled={isLoginLoading || isRegisterLoading}
                    aria-busy={isLoginLoading}
                    className={`w-full min-h-[44px] bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] font-semibold text-xs py-3 rounded-full text-center transition-colors cursor-pointer border border-[#E8E8ED] flex items-center justify-center gap-2 ${
                      isLoginLoading || isRegisterLoading ? 'opacity-75 cursor-wait' : ''
                    }`}
                  >
                    {isLoginLoading ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#232529] shrink-0" />
                        <span>A entrar...</span>
                      </>
                    ) : (
                      <span>Entrar</span>
                    )}
                  </button>
                  <button
                    id="mobile-comecar-btn"
                    type="button"
                    onClick={() => {
                      handleRegisterClick();
                      setMobileMenuOpen(false);
                    }}
                    disabled={isLoginLoading || isRegisterLoading}
                    aria-busy={isRegisterLoading}
                    className={`w-full min-h-[44px] bg-[#f75142] hover:brightness-95 text-white font-semibold text-xs py-3 rounded-full text-center transition-colors cursor-pointer flex items-center justify-center gap-2 ${
                      isLoginLoading || isRegisterLoading ? 'opacity-75 cursor-wait' : ''
                    }`}
                  >
                    {isRegisterLoading ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-white shrink-0" />
                        <span>A carregar...</span>
                      </>
                    ) : (
                      <span>Inscrever-se</span>
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
});
Navbar.displayName = 'Navbar';
