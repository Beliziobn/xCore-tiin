import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Bell, ChevronDown, User, Menu, X, BookOpen, Users, LogOut, MessageSquare, Megaphone, GraduationCap, Loader2, Settings, ShieldCheck, LayoutDashboard, LayoutGrid, BarChart3, School, UserCheck, ClipboardCheck, DoorOpen, FileText, FolderOpen, Zap, RefreshCw, MapPin, HelpCircle, ArrowLeft } from 'lucide-react';
import { BrandFlameIcon } from './ui/BrandFlameIcon';
import { GroupedActionList, NativeActionButton, type GroupedActionItem } from './mobile-native';
import { acquireModalBodyScrollLock } from './ui/SigrePrimitives';
import { CLOSE_ALL_OVERLAYS_EVENT, useModalStackEntry } from '../utils/modalStack';
import type { NotificationItem, PendingApplication, UserAccount } from '../types';
import { getPendingApplications, isSchoolDirectorApproval, schoolsMatch, OFFICIAL_DME_ADMIN_EMAIL } from '../utils/authApprovalStorage';
import { canUserAccessView } from '../utils/authGuard';
import { isAplicativosPageEnabled, useAppEnvironment } from '../utils/appEnvironment';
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
import { getPrefetchHandlers, prefetchRoute } from '../utils/routePrefetch';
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
  onOpenBackupManager?: () => void;
  onOpenQuickServices?: () => void;
  onForceCloudSync?: () => void;
  isForceSyncing?: boolean;
  hideDesktopBar?: boolean;
  forceMobileBar?: boolean;
  isNativeAppShell?: boolean;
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
  onOpenBackupManager,
  onOpenQuickServices,
  onForceCloudSync,
  isForceSyncing = false,
  hideDesktopBar = false,
  forceMobileBar = false,
  isNativeAppShell = false,
}) => {
  const appEnv = useAppEnvironment();
  const showAplicativosPage = isAplicativosPageEnabled(appEnv);
  const isNativeMobileBar = forceMobileBar || isNativeAppShell;
  const [showPagesDropdown, setShowPagesDropdown] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { zIndex: mobileMenuStackZ } = useModalStackEntry({
    isOpen: mobileMenuOpen,
    onClose: () => setMobileMenuOpen(false),
    baseZIndex: 115,
  });
  const [notifications, setNotifications] = useState<NotificationItem[]>(emptyNotifications);
  const [notifFilter, setNotifFilter] = useState<'all' | 'unread'>('all');
  const [isScrolled, setIsScrolled] = useState(false);
  const scrollProgressRef = useRef<HTMLDivElement>(null);
  const notifBellRef = useRef<HTMLButtonElement>(null);
  const mobileNotifBellRef = useRef<HTMLButtonElement>(null);
  const externalNotifBellRef = useRef<HTMLButtonElement | null>(null);
  const [notifAnchorTarget, setNotifAnchorTarget] = useState<'desktop' | 'mobile' | 'external'>('desktop');
  const pagesDropdownRef = useRef<HTMLDivElement>(null);
  const [navLoadingAction, setNavLoadingAction] = useState<'login' | 'register' | null>(null);
  const [pendingAppsCount, setPendingAppsCount] = useState({ director: 0, admin: 0 });
  const [pendingQuickRequestsCount, setPendingQuickRequestsCount] = useState(0);
  const [vagasBadgeCount, setVagasBadgeCount] = useState(0);
  const [currentUserVerification, setCurrentUserVerification] = useState(() =>
    currentUser ? getVerificationStatus(currentUser) : null
  );
  const currentUserVerifyRef = useRef(currentUser);
  currentUserVerifyRef.current = currentUser;

  useEffect(() => {
    const next = currentUser ? getVerificationStatus(currentUser) : null;
    setCurrentUserVerification((prev) => {
      if (prev?.isVerified === next?.isVerified && prev?.tooltip === next?.tooltip) {
        return prev;
      }
      return next;
    });
  }, [currentUser]);

  useEffect(() => {
    let verifyTimer: ReturnType<typeof setTimeout> | null = null;
    const bump = () => {
      if (verifyTimer) clearTimeout(verifyTimer);
      verifyTimer = setTimeout(() => {
        verifyTimer = null;
        const user = currentUserVerifyRef.current;
        const next = user ? getVerificationStatus(user) : null;
        setCurrentUserVerification((prev) => {
          if (prev?.isVerified === next?.isVerified && prev?.tooltip === next?.tooltip) {
            return prev;
          }
          return next;
        });
      }, 280);
    };
    window.addEventListener('ucore-teachers-updated', bump);
    window.addEventListener('sigre-data-synced', bump);
    return () => {
      if (verifyTimer) clearTimeout(verifyTimer);
      window.removeEventListener('ucore-teachers-updated', bump);
      window.removeEventListener('sigre-data-synced', bump);
    };
  }, []);
  const dockPinnedViews = useMemo<Set<string>>(
    () => new Set<string>(getMobileDockPinnedViews(currentUser ?? null, activeRole || 'admin')),
    [currentUser, activeRole]
  );

  const mobileHeaderMeta = useMemo(() => {
    if (currentPage === 'login') return { title: 'Iniciar Sessão', isSubScreen: true };
    if (currentPage === 'register') return { title: 'Criar Conta', isSubScreen: true };

    const MOBILE_TITLES: Record<string, string> = {
      home: 'Início',
      'admin-dashboard': 'Início',
      'diretor-dashboard': 'Início',
      'admin-escolas': 'Escolas',
      'admin-alunos': 'Alunos',
      'admin-professores': 'Docentes',
      'admin-directores': 'Directores',
      'admin-aprovacoes': 'Homologações',
      'admin-inscricoes': 'Homologações',
      'admin-estatisticas': 'Estatísticas',
      'admin-anuncios': 'Editais',
      'admin-aplicativos': 'Aplicativos',
      aplicativos: 'Aplicativos',
      'admin-perfil': 'Meu Perfil',
      'admin-auditoria': 'Auditoria',
      'secretaria-escolar': 'Secretaria',
      'diretor-secretaria': 'Secretaria',
      'diretor-auditoria': 'Auditoria',
      'professor-auditoria': 'Auditoria',
      auditoria: 'Auditoria',
      'diretor-alunos': 'Alunos',
      'diretor-professores': 'Docentes',
      'diretor-presenca': 'Livro de Ponto',
      'diretor-pautas': 'Pautas',
      'diretor-salas': 'Salas',
      'diretor-classes': 'Classes',
      'diretor-turmas': 'Turmas',
      'diretor-aprovacoes': 'Inscrições',
      'diretor-estatisticas': 'Estatísticas',
      'diretor-servicos-rapidos': 'Serviços',
      'diretor-perfil': 'Meu Perfil',
      'professor-turma': 'Turmas',
      'minha-turma': 'Turmas',
      'professor-presenca': 'Chamada',
      'professor-estatisticas': 'Estatísticas',
      estatisticas: 'Estatísticas',
      'professor-perfil': 'Meu Perfil',
      'perfil-professor': 'Meu Perfil',
      'aluno-perfil': 'Meu Perfil',
      'cadastro-docente': 'Pedido de Vaga',
      'declaracao-efectividade': 'Serviços SIGRE',
      'servicos-sigre': 'Serviços SIGRE',
      'ficha-avaliacao': 'Ficha de Avaliação',
      'materiais-programas': 'Materiais e Programas',
      'acervo-inide': 'Acervo Curricular INIDE',
      'inide': 'Acervo Curricular INIDE',
      'servicos-rapidos': 'Serviços',
      'servicos-sem-login': 'Serviços',
      'servicos-cidadao': 'Serviços',
      mapas: 'Escolas',
      rotas: 'Escolas',
      mapa: 'Escolas',
      faq: 'Ajuda',
      sobre: 'Sobre o SIGRE',
      termos: 'Termos',
      privacidade: 'Privacidade',
      seguranca: 'Segurança',
      reunioes: 'Reuniões',
    };

    const rootViews = new Set<string>([
      'home',
      'admin-dashboard',
      'diretor-dashboard',
    ]);
    dockPinnedViews.forEach((viewId) => {
      rootViews.add(viewId);
    });

    return {
      title: MOBILE_TITLES[currentView] || 'SIGRE',
      isSubScreen: !rootViews.has(currentView),
    };
  }, [currentPage, currentView, dockPinnedViews]);

  const userAvatarSrc = currentUser?.avatarUrl || currentUser?.avatar || '';
  const userInitials = useMemo(() => {
    const raw = (currentUser?.name || currentUser?.firstName || currentUser?.email || 'U').trim();
    const parts = raw.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return raw.slice(0, 2).toUpperCase() || 'U';
  }, [currentUser?.name, currentUser?.firstName, currentUser?.email]);

  useEffect(() => {
    const uid = currentUser?.id || currentUser?.email || 'anon';
    setActiveNotificationUserId(uid);

    const buildUnifiedNotifications = (
      appsCount: number,
      quickCount: number
    ) => {
      if (!currentUser) {
        setVagasBadgeCount(0);
        setNotifications([]);
        return;
      }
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

        // 2. Homologações pendentes (exclusivo da Administração Municipal)
        if (role === 'admin' && appsCount > 0 && canUserAccessView(currentUser, 'admin-aprovacoes').allowed) {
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
        } else if (role === 'diretor' && canUserAccessView(currentUser, 'diretor-aprovacoes').allowed) {
          const allApps = getPendingApplications();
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

        // 5. Notificações operacionais persistentes (Mini-Pautas e Comunicados DME)
        const opNotifs = getOperationalNotificationsForUser(currentUser);
        opNotifs.slice(0, 15).forEach((op: OperationalNotificationRecord) => {
          let targetPage = 'diretor-pautas';
          let actionLabel = 'Abrir mini-pauta';
          let notifType: NotificationItem['type'] = op.tipo === 'mini_pauta_devolvida' ? 'alert' : 'academic';

          if (op.tipo === 'comunicado_dme') {
            targetPage = op.roleDestino === 'professor' ? 'professor-comunicados' : 'diretor-comunicados';
            actionLabel = 'Ler comunicado';
            notifType = 'alert';
          } else if (op.tipo === 'comunicado_cumprido') {
            targetPage = 'admin-anuncios';
            actionLabel = 'Ver cumprimento';
            notifType = 'academic';
          } else if (op.tipo === 'mini_pauta_devolvida' || op.tipo === 'mini_pauta_aprovada') {
            targetPage = 'minha-turma';
          }

          const opItem: NotificationItem & { operationalRecord?: OperationalNotificationRecord } = {
            id: `op-notif-${op.id}`,
            title: op.titulo,
            message: op.mensagem,
            time: formatWorkflowDateTime(op.createdAt),
            read: Boolean(op.lida),
            type: notifType,
            targetPage,
            actionLabel,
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

        setNotifications((prev) => {
          if (
            prev.length === merged.length &&
            prev.every(
              (item, idx) =>
                item.id === merged[idx].id &&
                item.read === merged[idx].read &&
                item.message === merged[idx].message &&
                item.title === merged[idx].title
            )
          ) {
            return prev;
          }
          return merged;
        });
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
    let notifRebuildTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleNotifRebuild = () => {
      if (notifRebuildTimer) clearTimeout(notifRebuildTimer);
      notifRebuildTimer = setTimeout(() => {
        notifRebuildTimer = null;
        buildUnifiedNotifications(latestAppsCount, latestQuickCount);
      }, 80);
    };

    const updateQuickRequests = () => {
      latestQuickCount = getQuickPendingCount();
      setPendingQuickRequestsCount(latestQuickCount);
      scheduleNotifRebuild();
    };

    const updateVagasWorkflow = () => {
      scheduleNotifRebuild();
    };

    let livePendingUpdatedAt = 0;

    const computeDirectorPendingCount = (dedupedApps?: PendingApplication[]): number => {
      try {
        const deduped = dedupedApps || getPendingApplications();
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
      if (!stats || !currentUser) return;
      const isFreshLive = Date.now() - livePendingUpdatedAt < 120000;
      const dirPending = activeRole === 'diretor' || currentUser?.role === 'diretor'
        ? computeDirectorPendingCount()
        : 0;
      if (typeof stats.pendingApplications === 'number' && !isFreshLive) {
        latestAppsCount = stats.pendingApplications;
        setPendingAppsCount((prev) =>
          prev.director === dirPending && prev.admin === stats.pendingApplications
            ? prev
            : { director: dirPending, admin: stats.pendingApplications! }
        );
      } else {
        setPendingAppsCount((prev) =>
          prev.director === dirPending ? prev : { ...prev, director: dirPending }
        );
      }
      if (
        (activeRole === 'admin' || currentUser?.role === 'admin') &&
        typeof stats.pendingQuickRequests === 'number'
      ) {
        latestQuickCount = stats.pendingQuickRequests;
        setPendingQuickRequestsCount(stats.pendingQuickRequests);
      }
      scheduleNotifRebuild();
    };

    let lastLocalCountsFp = '';
    const computeLocalCountsFp = () => {
      try {
        return [
          localStorage.getItem('ucore_pending_applications')?.length || 0,
          localStorage.getItem('sigre_quick_services_local_cache')?.length || 0,
          localStorage.getItem('cadastro-docente-registos')?.length || 0,
          localStorage.getItem('sigre_operational_notifications_v1')?.length || 0,
          localStorage.getItem('sigre_minipauta_workflow_v1')?.length || 0,
        ].join('|');
      } catch {
        return '';
      }
    };

    const refreshCountsFromLocal = (force = false) => {
      if (!currentUser) {
        lastLocalCountsFp = '';
        latestQuickCount = 0;
        latestAppsCount = 0;
        setPendingQuickRequestsCount(0);
        setPendingAppsCount((prev) =>
          prev.director === 0 && prev.admin === 0 ? prev : { director: 0, admin: 0 }
        );
        setVagasBadgeCount(0);
        setNotifications((prev) => (prev.length === 0 ? prev : emptyNotifications));
        return;
      }
      if (!force) {
        const nextFp = computeLocalCountsFp();
        if (nextFp && nextFp === lastLocalCountsFp) {
          return;
        }
        lastLocalCountsFp = nextFp;
      } else {
        lastLocalCountsFp = computeLocalCountsFp();
      }
      latestQuickCount = getQuickPendingCount();
      setPendingQuickRequestsCount((prev) => (prev === latestQuickCount ? prev : latestQuickCount));
      try {
        const all = getPendingApplications();
        const admPending = all.filter((a) => String(a.status || 'pendente').toLowerCase() === 'pendente').length;
        const dirPending = computeDirectorPendingCount(all);
        latestAppsCount = admPending;
        setPendingAppsCount((prev) =>
          prev.director === dirPending && prev.admin === admPending
            ? prev
            : { director: dirPending, admin: admPending }
        );
      } catch {}
      scheduleNotifRebuild();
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
            .catch(() => undefined);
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
      scheduleNotifRebuild();
    };
    const handlePendingUpdated = (ev: Event) => {
      const pending = (ev as CustomEvent<{ pending?: number }>).detail?.pending;
      if (typeof pending === 'number') {
        livePendingUpdatedAt = Date.now();
        latestAppsCount = pending;
        const dirPending = computeDirectorPendingCount();
        setPendingAppsCount({ director: dirPending, admin: pending });
        scheduleNotifRebuild();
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
    window.addEventListener('sigre-announcements-updated', scheduleNotifRebuild);
    if (currentUser?.id) {
      void syncOperationalNotificationsFromSupabase().then(() => {
        scheduleNotifRebuild();
      });
    }
    return () => {
      if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
      if (notifRebuildTimer) clearTimeout(notifRebuildTimer);
      window.removeEventListener('sigre-data-synced', handleSync);
      window.removeEventListener('sigre-dashboard-stats-updated', handleStatsUpdated);
      window.removeEventListener('sigre-pending-apps-count-updated', handlePendingUpdated);
      window.removeEventListener('sigre-vagas-docentes-updated', updateVagasWorkflow);
      window.removeEventListener('sigre_quick_request_created', updateQuickRequests);
      window.removeEventListener('sigre_quick_request_updated', updateQuickRequests);
      window.removeEventListener('sigre-push-notification', handlePushNotif);
      window.removeEventListener('sigre-operational-notifications-updated', updateVagasWorkflow);
      window.removeEventListener('sigre-minipauta-workflow-updated', updateVagasWorkflow);
      window.removeEventListener('sigre-announcements-updated', scheduleNotifRebuild);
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
    let cachedDocHeight = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    let lastHeightCheckAt = 0;
    const recomputeDocHeight = () => {
      cachedDocHeight = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      lastHeightCheckAt = performance.now();
    };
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
        const now = performance.now();
        if (now - lastHeightCheckAt > 800 || cachedDocHeight <= 0) {
          recomputeDocHeight();
        }
        const ratio = cachedDocHeight > 0 ? Math.min(1, Math.max(0, scrollY / cachedDocHeight)) : 0;
        bar.style.transform = `scaleX(${ratio})`;
      }
    };
    const handleScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(updateScrollUi);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', recomputeDocHeight, { passive: true });
    updateScrollUi();
    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', recomputeDocHeight);
    };
  }, []);

  const overlayOpenStateRef = useRef({
    showPagesDropdown,
    showNotifications,
    mobileMenuOpen,
  });
  overlayOpenStateRef.current = { showPagesDropdown, showNotifications, mobileMenuOpen };

  // Prompt Mestre v4 Seção 18.4 & 18.5: Fecho previsível de menus e popovers com tecla Escape e coordenação com MobileFloatingNav
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !overlayOpenStateRef.current.mobileMenuOpen) {
        if (overlayOpenStateRef.current.showPagesDropdown) setShowPagesDropdown(false);
        if (overlayOpenStateRef.current.showNotifications) setShowNotifications(false);
      }
    };
    const handleToggleMobileMenu = () => {
      if (overlayOpenStateRef.current.showNotifications) setShowNotifications(false);
      setMobileMenuOpen((prev) => !prev);
    };
    const handleCloseMobileMenu = () => {
      if (overlayOpenStateRef.current.mobileMenuOpen) setMobileMenuOpen(false);
      if (overlayOpenStateRef.current.showNotifications) setShowNotifications(false);
    };
    const handleCloseAllOverlays = () => {
      const st = overlayOpenStateRef.current;
      if (!st.mobileMenuOpen && !st.showNotifications && !st.showPagesDropdown) return;
      if (st.mobileMenuOpen) setMobileMenuOpen(false);
      if (st.showNotifications) setShowNotifications(false);
      if (st.showPagesDropdown) setShowPagesDropdown(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('sigre-toggle-mobile-menu', handleToggleMobileMenu);
    window.addEventListener('sigre-close-mobile-menu', handleCloseMobileMenu);
    window.addEventListener(CLOSE_ALL_OVERLAYS_EVENT, handleCloseAllOverlays);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('sigre-toggle-mobile-menu', handleToggleMobileMenu);
      window.removeEventListener('sigre-close-mobile-menu', handleCloseMobileMenu);
      window.removeEventListener(CLOSE_ALL_OVERLAYS_EVENT, handleCloseAllOverlays);
    };
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen || typeof document === 'undefined') return;
    return acquireModalBodyScrollLock();
  }, [mobileMenuOpen]);

  useEffect(() => {
    if (!showPagesDropdown) return;
    const handlePointerDownOutside = (e: MouseEvent) => {
      if (
        pagesDropdownRef.current &&
        !pagesDropdownRef.current.contains(e.target as Node)
      ) {
        setShowPagesDropdown(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDownOutside);
    return () => document.removeEventListener('mousedown', handlePointerDownOutside);
  }, [showPagesDropdown]);

  useEffect(() => {
    const st = overlayOpenStateRef.current;
    if (st.mobileMenuOpen) setMobileMenuOpen(false);
    if (st.showNotifications) setShowNotifications(false);
    if (st.showPagesDropdown) setShowPagesDropdown(false);
  }, [currentView, currentPage]);

  const notifUserId = currentUser?.id || currentUser?.email || 'anon';
  const unreadCount = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);

  const navBadgesRef = useRef({
    unreadNotifs: unreadCount,
    adminPending: pendingAppsCount.admin,
    directorPending: pendingAppsCount.director,
    quickPending: pendingQuickRequestsCount,
    vagasPending: vagasBadgeCount,
  });
  navBadgesRef.current = {
    unreadNotifs: unreadCount,
    adminPending: pendingAppsCount.admin,
    directorPending: pendingAppsCount.director,
    quickPending: pendingQuickRequestsCount,
    vagasPending: vagasBadgeCount,
  };

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('sigre-nav-badges-updated', { detail: navBadgesRef.current })
    );
  }, [unreadCount, pendingAppsCount.admin, pendingAppsCount.director, pendingQuickRequestsCount, vagasBadgeCount]);

  useEffect(() => {
    const handleRequestBadges = () => {
      window.dispatchEvent(
        new CustomEvent('sigre-nav-badges-updated', { detail: navBadgesRef.current })
      );
    };
    const handleToggleExternalNotifs = (ev: Event) => {
      const anchorEl = (ev as CustomEvent<{ anchorEl?: HTMLButtonElement | null }>).detail?.anchorEl;
      if (anchorEl) {
        externalNotifBellRef.current = anchorEl;
        setNotifAnchorTarget('external');
      } else {
        setNotifAnchorTarget('desktop');
      }
      if (overlayOpenStateRef.current.mobileMenuOpen) setMobileMenuOpen(false);
      window.dispatchEvent(new CustomEvent('sigre-close-overlays'));
      setShowNotifications((prev) => !prev);
    };
    window.addEventListener('sigre-request-nav-badges', handleRequestBadges);
    window.addEventListener('sigre-toggle-notifications', handleToggleExternalNotifs);
    return () => {
      window.removeEventListener('sigre-request-nav-badges', handleRequestBadges);
      window.removeEventListener('sigre-toggle-notifications', handleToggleExternalNotifs);
    };
  }, []);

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
      if (opRec.classe && opRec.turma) {
        setPendingMiniPautaDeepLink({
          miniPautaId: opRec.entidadeId,
          classe: opRec.classe,
          turma: opRec.turma,
          disciplina: opRec.disciplina,
          trimestre: opRec.trimestre,
          schoolName: opRec.schoolName,
        });
      }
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

  const navigateAndCloseMobile = (page: string) => {
    setMobileMenuOpen(false);
    onSelectPage(page);
  };

  const isDesktopPageActive = (...views: string[]) =>
    currentPage === 'home' && views.includes(currentView);

  const pagesMenuItemClass = (...views: string[]) =>
    `w-full text-left px-3 py-2 rounded-[12px] text-[13px] transition-colors cursor-pointer flex items-center justify-between gap-2.5 ${
      isDesktopPageActive(...views)
        ? 'bg-[#E05A4F]/10 text-[#E05A4F] font-semibold'
        : 'text-[#383B42] hover:bg-[#F3F5F8] hover:text-[#232529] font-medium'
    }`;

  const pagesMenuIconClass = (...views: string[]) =>
    `w-4 h-4 shrink-0 ${isDesktopPageActive(...views) ? 'text-[#E05A4F]' : 'text-[#6E6E73]'}`;

  const pagesTotalBadgeCount = useMemo(() => {
    if (!currentUser) return 0;
    if (activeRole === 'admin') {
      return (
        (canUserAccessView(currentUser, 'admin-aprovacoes').allowed ? pendingAppsCount.admin : 0) +
        (canUserAccessView(currentUser, 'cadastro-docente').allowed ? vagasBadgeCount : 0) +
        (currentUser.role === 'admin' && canUserAccessView(currentUser, 'declaracao-efectividade').allowed
          ? pendingQuickRequestsCount
          : 0)
      );
    }
    if (activeRole === 'diretor') {
      return (
        (canUserAccessView(currentUser, 'diretor-aprovacoes').allowed ? pendingAppsCount.director : 0) +
        (canUserAccessView(currentUser, 'cadastro-docente').allowed ? vagasBadgeCount : 0) +
        (canUserAccessView(currentUser, 'diretor-servicos-rapidos').allowed ? pendingQuickRequestsCount : 0)
      );
    }
    if (activeRole === 'professor') {
      return canUserAccessView(currentUser, 'cadastro-docente').allowed ? vagasBadgeCount : 0;
    }
    return 0;
  }, [currentUser, activeRole, pendingAppsCount, vagasBadgeCount, pendingQuickRequestsCount]);

  return (
    <>
      <a href="#main-content" className="skip-to-content-link">
        Saltar para o conteúdo principal
      </a>
      {isScrolled && !hideDesktopBar && !forceMobileBar && (
        <div className="no-print print:hidden hidden md:block w-full h-[72px]" aria-hidden="true" />
      )}
      <header
        id="siteHeader"
        className={`no-print print:hidden site-header w-full ${
          forceMobileBar
            ? 'sticky top-0 z-30 bg-[var(--sigre-accent)] border-b ' + (isScrolled ? 'border-white/15 shadow-[0_6px_20px_rgba(224,90,79,0.28)]' : 'border-[var(--sigre-accent)]')
            : `${hideDesktopBar ? 'md:hidden' : 'md:bg-[var(--sigre-accent)]'} transition-all duration-200 max-md:sticky max-md:top-0 max-md:z-30 max-md:bg-[var(--sigre-accent)] max-md:border-b ${
                isScrolled
                  ? 'max-md:border-white/15 max-md:shadow-[0_6px_20px_rgba(224,90,79,0.28)] md:fixed md:top-0 md:left-0 md:right-0 md:z-30 md:border-b md:border-white/15 md:shadow-[0_6px_24px_rgba(224,90,79,0.28)] is-scrolled'
                  : 'max-md:border-[var(--sigre-accent)] md:relative md:z-30 md:border-b md:border-[var(--sigre-accent)]'
              }`
        }`}
      >
        {/* Mobile Top App Bar (< 768px) — unified institutional accent var(--sigre-accent) across Web, EXE, and APK */}
        <div
          id="mobile-top-app-bar"
          className={`${forceMobileBar ? 'flex' : 'md:hidden flex'} h-[56px] w-full max-w-full overflow-hidden px-3 sm:px-4 items-center justify-between gap-2 sm:gap-3 bg-[var(--sigre-accent)] text-white`}
        >
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
            {mobileHeaderMeta.isSubScreen ? (
              <button
                type="button"
                onClick={() => {
                  if (onNavigateToHome) onNavigateToHome();
                  else onSelectPage('home');
                }}
                aria-label="Voltar ao início"
                className="w-10 h-10 -ml-1.5 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 text-white hover:bg-white/15"
              >
                <ArrowLeft className="w-5 h-5" strokeWidth={2.2} />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (onNavigateToHome) onNavigateToHome();
                  else onSelectPage('home');
                }}
                aria-label="Ir para o início"
                className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer hover:bg-white/10 transition-colors"
              >
                <BrandFlameIcon size={26} flameColor="#FFFFFF" />
              </button>
            )}
            <h1 className="text-[17px] sm:text-[18px] font-semibold leading-tight tracking-tight truncate text-white">
              {mobileHeaderMeta.title}
            </h1>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {currentUser ? (
              <>
                {onOpenChat && (
                  <button
                    id="mobile-chat-btn"
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setShowNotifications(false);
                      window.dispatchEvent(new CustomEvent('sigre-close-overlays'));
                      onOpenChat();
                    }}
                    aria-label={unreadChatCount > 0 ? `Chat Institucional (${unreadChatCount} não lidas)` : 'Chat Institucional'}
                    title="Chat Institucional"
                    className="relative w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 text-white hover:bg-white/15"
                  >
                    <MessageSquare className="w-5 h-5" strokeWidth={2} />
                    {unreadChatCount > 0 && (
                      <span className="absolute top-1 right-1 min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-semibold flex items-center justify-center ring-2 tabular-nums leading-none bg-white text-[var(--sigre-accent)] ring-[var(--sigre-accent)]">
                        {unreadChatCount > 9 ? '9+' : unreadChatCount}
                      </span>
                    )}
                  </button>
                )}

                <button
                  ref={mobileNotifBellRef}
                  id="mobile-notification-bell-btn"
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    window.dispatchEvent(new CustomEvent('sigre-close-overlays'));
                    setNotifAnchorTarget('mobile');
                    setShowNotifications((prev) => !prev);
                  }}
                  aria-expanded={showNotifications}
                  aria-haspopup="dialog"
                  aria-label={unreadCount > 0 ? `Notificações (${unreadCount} não lidas)` : 'Notificações'}
                  className="relative w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 text-white hover:bg-white/15"
                >
                  <Bell className="w-5 h-5" strokeWidth={2} />
                  {unreadCount > 0 && (
                    <span className="absolute top-1 right-1 min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-semibold flex items-center justify-center ring-2 tabular-nums leading-none bg-white text-[var(--sigre-accent)] ring-[var(--sigre-accent)]">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </button>

                <button
                  id="mobile-menu-toggle-avatar"
                  type="button"
                  aria-expanded={mobileMenuOpen}
                  aria-label={mobileMenuOpen ? 'Fechar menu e perfil' : 'Abrir menu e perfil'}
                  onClick={() => {
                    setShowNotifications(false);
                    window.dispatchEvent(new CustomEvent('sigre-close-overlays'));
                    setMobileMenuOpen((prev) => !prev);
                  }}
                  className="relative w-10 h-10 rounded-full overflow-hidden flex items-center justify-center text-[13px] font-semibold uppercase cursor-pointer shrink-0 bg-white text-[var(--sigre-accent)] ring-2 ring-white/40"
                >
                  {userAvatarSrc ? (
                    <img
                      src={userAvatarSrc}
                      alt={currentUser.firstName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span>{userInitials}</span>
                  )}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleLoginClick}
                  disabled={isLoginLoading || isRegisterLoading}
                  className="min-h-[40px] h-10 px-4 rounded-full text-[13px] font-semibold whitespace-nowrap cursor-pointer transition-colors bg-white text-[var(--sigre-accent)] hover:bg-white/90"
                >
                  {isLoginLoading ? 'A entrar...' : 'Entrar'}
                </button>
                <button
                  id="mobile-menu-toggle-guest"
                  type="button"
                  aria-expanded={mobileMenuOpen}
                  aria-label={mobileMenuOpen ? 'Fechar menu de navegação' : 'Abrir menu de navegação'}
                  onClick={() => {
                    setShowNotifications(false);
                    window.dispatchEvent(new CustomEvent('sigre-close-overlays'));
                    setMobileMenuOpen((prev) => !prev);
                  }}
                  className="w-10 h-10 rounded-full flex items-center justify-center cursor-pointer shrink-0 transition-colors text-white hover:bg-white/15"
                >
                  {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Desktop Header Bar (>= 768px — hidden in APK/Native mode) */}
        <nav
          id="sigre-navbar"
          aria-label="Navegação principal"
          className={`${forceMobileBar || hideDesktopBar ? 'hidden' : 'hidden md:flex'} w-full max-w-7xl mx-auto px-6 lg:px-8 h-[72px] items-center justify-between gap-3`}
        >
        {/* Dynamic Scroll Progress Bar (GPU scaleX via ref — zero React re-renders) */}
        <div
          id="navbar-scroll-progress"
          ref={scrollProgressRef}
          aria-hidden="true"
          className="absolute bottom-0 left-0 w-full h-[2px] bg-white/85 origin-left will-change-transform"
          style={{ transform: 'scaleX(0)' }}
        />

        {/* Zona Esquerda: Marca Institucional + Botão "Páginas" (ou links públicos quando sem sessão) */}
        {currentUser ? (
          <div className="hidden md:flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (onNavigateToHome) onNavigateToHome();
                else onSelectPage('home');
              }}
              className="inline-flex items-center gap-2 text-white hover:opacity-90 transition-opacity cursor-pointer shrink-0"
              aria-label="Ir para o painel inicial SIGRE"
            >
              <BrandFlameIcon size={28} flameColor="#FFFFFF" />
              <span className="text-[16px] font-bold tracking-[-0.02em] leading-none whitespace-nowrap">
                SIGRE
              </span>
            </button>

            <div ref={pagesDropdownRef} className="flex items-center relative shrink-0">
              <button
                id="nav-paginas-dropdown"
                type="button"
                aria-expanded={showPagesDropdown}
                aria-haspopup="menu"
                aria-controls="nav-paginas-menu"
                onClick={() => {
                  setShowNotifications(false);
                  setShowPagesDropdown((prev) => !prev);
                }}
                className={`inline-flex items-center gap-2 h-9 rounded-full px-3.5 text-[13.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  showPagesDropdown
                    ? 'bg-white text-[var(--sigre-accent)] shadow-[0_2px_10px_rgba(35,37,41,0.12)]'
                    : 'bg-white/16 hover:bg-white/24 text-white border border-white/20'
                }`}
              >
                <LayoutDashboard className="w-4 h-4 shrink-0" strokeWidth={2} />
                <span>Páginas</span>
                {pagesTotalBadgeCount > 0 && (
                  <span
                    className={`min-w-[18px] h-[18px] px-1.5 rounded-full text-[11px] font-bold leading-none inline-flex items-center justify-center tabular-nums ${
                      showPagesDropdown
                        ? 'bg-[var(--sigre-accent)] text-white'
                        : 'bg-white text-[var(--sigre-accent)]'
                    }`}
                  >
                    {pagesTotalBadgeCount > 99 ? '99+' : pagesTotalBadgeCount}
                  </span>
                )}
                <ChevronDown
                  aria-hidden="true"
                  className={`w-3.5 h-3.5 transition-transform duration-200 ${
                    showPagesDropdown ? 'rotate-180 text-[var(--sigre-accent)]' : 'text-white/85'
                  }`}
                />
              </button>

            {showPagesDropdown && (
              <div
                id="nav-paginas-menu"
                role="menu"
                aria-label="Menu de páginas do sistema"
                className="absolute top-full left-0 mt-2.5 w-[288px] max-w-[calc(100vw-24px)] max-h-[calc(100dvh-88px)] overflow-y-auto overscroll-contain bg-white rounded-[20px] shadow-[0_16px_40px_rgba(35,37,41,0.16)] border border-[#E8E8ED] p-1.5 z-50 sigre-popover-in"
              >
                {activeRole === 'admin' && (
                  <>
                    <div className="px-3 pt-1.5 pb-1 text-[11px] font-semibold text-[#6E6E73]">
                      Gestão da Rede
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onSelectPage('admin-dashboard');
                        setShowPagesDropdown(false);
                      }}
                      className={pagesMenuItemClass('admin-dashboard', 'home')}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <LayoutDashboard className={pagesMenuIconClass('admin-dashboard', 'home')} strokeWidth={2} />
                        <span className="truncate">Painel Central</span>
                      </span>
                    </button>
                    {canUserAccessView(currentUser, 'admin-estatisticas').allowed && (
                      <button
                        type="button"
                        role="menuitem"
                        {...getPrefetchHandlers('admin-estatisticas')}
                        onClick={() => {
                          onSelectPage('admin-estatisticas');
                          setShowPagesDropdown(false);
                        }}
                        className={pagesMenuItemClass('admin-estatisticas')}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <BarChart3 className={pagesMenuIconClass('admin-estatisticas')} strokeWidth={2} />
                          <span className="truncate">Estatísticas da Rede</span>
                        </span>
                      </button>
                    )}
                    {canUserAccessView(currentUser, 'admin-escolas').allowed && (
                      <button
                        type="button"
                        role="menuitem"
                        {...getPrefetchHandlers('admin-escolas')}
                        onClick={() => {
                          onSelectPage('admin-escolas');
                          setShowPagesDropdown(false);
                        }}
                        className={pagesMenuItemClass('admin-escolas')}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <School className={pagesMenuIconClass('admin-escolas')} strokeWidth={2} />
                          <span className="truncate">Minhas Escolas</span>
                        </span>
                      </button>
                    )}
                    {canUserAccessView(currentUser, 'admin-directores').allowed && (
                      <button
                        type="button"
                        role="menuitem"
                        {...getPrefetchHandlers('admin-directores')}
                        onClick={() => {
                          onSelectPage('admin-directores');
                          setShowPagesDropdown(false);
                        }}
                        className={pagesMenuItemClass('admin-directores')}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <UserCheck className={pagesMenuIconClass('admin-directores')} strokeWidth={2} />
                          <span className="truncate">Meus Directores</span>
                        </span>
                      </button>
                    )}
                    {canUserAccessView(currentUser, 'admin-professores').allowed && (
                      <button
                        type="button"
                        role="menuitem"
                        {...getPrefetchHandlers('admin-professores')}
                        onClick={() => {
                          onSelectPage('admin-professores');
                          setShowPagesDropdown(false);
                        }}
                        className={pagesMenuItemClass('admin-professores')}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <GraduationCap className={pagesMenuIconClass('admin-professores')} strokeWidth={2} />
                          <span className="truncate">Meus Professores</span>
                        </span>
                      </button>
                    )}
                    {canUserAccessView(currentUser, 'admin-alunos').allowed && (
                      <button
                        type="button"
                        role="menuitem"
                        {...getPrefetchHandlers('admin-alunos')}
                        onClick={() => {
                          onSelectPage('admin-alunos');
                          setShowPagesDropdown(false);
                        }}
                        className={pagesMenuItemClass('admin-alunos')}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Users className={pagesMenuIconClass('admin-alunos')} strokeWidth={2} />
                          <span className="truncate">Meus Alunos</span>
                        </span>
                      </button>
                    )}
                    {canUserAccessView(currentUser, 'admin-anuncios').allowed && (
                      <button
                        type="button"
                        role="menuitem"
                        {...getPrefetchHandlers('admin-anuncios')}
                        onClick={() => {
                          onSelectPage('admin-anuncios');
                          setShowPagesDropdown(false);
                        }}
                        className={pagesMenuItemClass('admin-anuncios')}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Megaphone className={pagesMenuIconClass('admin-anuncios')} strokeWidth={2} />
                          <span className="truncate">Anúncios e Comunicados</span>
                        </span>
                      </button>
                    )}
                    {showAplicativosPage &&
                      String(currentUser.email || '').trim().toLowerCase() === 'dmedoquessua@gmail.com' &&
                      canUserAccessView(currentUser, 'admin-aplicativos').allowed && (
                        <button
                          id="navbar-admin-aplicativos-btn"
                          type="button"
                          role="menuitem"
                          {...getPrefetchHandlers('admin-aplicativos')}
                          onClick={() => {
                            onSelectPage('admin-aplicativos');
                            setShowPagesDropdown(false);
                          }}
                          className={pagesMenuItemClass('admin-aplicativos', 'aplicativos')}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <LayoutGrid className={pagesMenuIconClass('admin-aplicativos', 'aplicativos')} strokeWidth={2} />
                            <span className="truncate">Aplicativos</span>
                          </span>
                        </button>
                      )}

                    {(canUserAccessView(currentUser, 'admin-aprovacoes').allowed ||
                      canUserAccessView(currentUser, 'cadastro-docente').allowed ||
                      (currentUser.role === 'admin' && canUserAccessView(currentUser, 'declaracao-efectividade').allowed) ||
                      (!canUserAccessView(currentUser, 'declaracao-efectividade').allowed &&
                        canUserAccessView(currentUser, 'ficha-avaliacao').allowed)) && (
                      <>
                        <div className="my-1.5 border-t border-[#E8E8ED]" />
                        <div className="px-3 pt-0.5 pb-1 text-[11px] font-semibold text-[#6E6E73]">
                          Processos e Serviços
                        </div>
                      </>
                    )}

                    {canUserAccessView(currentUser, 'admin-aprovacoes').allowed && (
                      <button
                        id="navbar-admin-quick-approvals-btn"
                        type="button"
                        role="menuitem"
                        {...getPrefetchHandlers('admin-aprovacoes')}
                        onClick={() => {
                          onSelectPage('admin-aprovacoes');
                          setShowPagesDropdown(false);
                        }}
                        title={`Central de Homologações (${OFFICIAL_DME_ADMIN_EMAIL})`}
                        className={pagesMenuItemClass('admin-aprovacoes', 'admin-inscricoes')}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <ShieldCheck className={pagesMenuIconClass('admin-aprovacoes', 'admin-inscricoes')} strokeWidth={2} />
                          <span className="truncate">Homologações</span>
                        </span>
                        {pendingAppsCount.admin > 0 && (
                          <span className="text-[11px] bg-[#E05A4F] text-white font-semibold px-1.5 py-0.5 rounded-full tabular-nums shrink-0">
                            {pendingAppsCount.admin}
                          </span>
                        )}
                      </button>
                    )}

                    {canUserAccessView(currentUser, 'materiais-programas').allowed && (
                      <button
                        id="dropdown-materiais-programas-admin-btn"
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onSelectPage('materiais-programas');
                          setShowPagesDropdown(false);
                        }}
                        className={pagesMenuItemClass('materiais-programas', 'acervo-inide', 'inide')}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <FolderOpen className={pagesMenuIconClass('materiais-programas', 'acervo-inide', 'inide')} strokeWidth={2} />
                          <span className="truncate">Materiais e Programas</span>
                        </span>
                      </button>
                    )}

                    {currentUser.role === 'admin' &&
                      (canUserAccessView(currentUser, 'declaracao-efectividade').allowed ||
                        canUserAccessView(currentUser, 'cadastro-docente').allowed) && (
                        <button
                          id="dropdown-servicos-sigre-btn"
                          type="button"
                          role="menuitem"
                          {...getPrefetchHandlers('declaracao-efectividade')}
                          onClick={() => {
                            const target = canUserAccessView(currentUser, 'declaracao-efectividade').allowed
                              ? 'declaracao-efectividade'
                              : 'cadastro-docente';
                            onSelectPage(target);
                            setShowPagesDropdown(false);
                          }}
                          className={pagesMenuItemClass(
                            'declaracao-efectividade',
                            'servicos-sigre',
                            'declaracao-servico',
                            'guia-ferias',
                            'guia-colocacao',
                            'cadastro-docente',
                            'pedido-vaga'
                          )}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <FileText
                              className={pagesMenuIconClass(
                                'declaracao-efectividade',
                                'servicos-sigre',
                                'declaracao-servico',
                                'guia-ferias',
                                'guia-colocacao',
                                'cadastro-docente',
                                'pedido-vaga'
                              )}
                              strokeWidth={2}
                            />
                            <span className="truncate">Serviços SIGRE</span>
                          </span>
                          {pendingQuickRequestsCount + vagasBadgeCount > 0 && (
                            <span className="text-[11px] bg-[#E05A4F] text-white font-semibold px-1.5 py-0.5 rounded-full tabular-nums shrink-0">
                              {pendingQuickRequestsCount + vagasBadgeCount}
                            </span>
                          )}
                        </button>
                      )}

                    {!canUserAccessView(currentUser, 'declaracao-efectividade').allowed &&
                      canUserAccessView(currentUser, 'ficha-avaliacao').allowed && (
                        <button
                          id="dropdown-sigre-ficha-avaliacao-btn"
                          type="button"
                          role="menuitem"
                          {...getPrefetchHandlers('ficha-avaliacao')}
                          onClick={() => {
                            onSelectPage('ficha-avaliacao');
                            setShowPagesDropdown(false);
                          }}
                          className={pagesMenuItemClass('ficha-avaliacao')}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <ClipboardCheck className={pagesMenuIconClass('ficha-avaliacao')} strokeWidth={2} />
                            <span className="truncate">Ficha de Avaliação</span>
                          </span>
                        </button>
                      )}
                  </>
                )}

                {activeRole === 'diretor' && (
                  <>
                    <div className="px-3 pt-1.5 pb-1 text-[11px] font-semibold text-[#6E6E73]">
                      Gestão Escolar
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onSelectPage('diretor-dashboard');
                        setShowPagesDropdown(false);
                      }}
                      className={pagesMenuItemClass('diretor-dashboard', 'home')}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <LayoutDashboard className={pagesMenuIconClass('diretor-dashboard', 'home')} strokeWidth={2} />
                        <span className="truncate">
                          {currentUser?.schoolRole === 'subdiretor_administrativo'
                            ? 'Painel Administrativo'
                            : currentUser?.schoolRole === 'subdiretor_pedagogico'
                            ? 'Painel Pedagógico'
                            : currentUser?.schoolRole === 'secretario_escolar'
                            ? 'Painel da Secretaria'
                            : currentUser?.schoolRole === 'coordenador_pedagogico'
                            ? 'Painel da Coordenação'
                            : 'Painel do Director'}
                        </span>
                      </span>
                    </button>

                    {canUserAccessView(currentUser, 'diretor-estatisticas').allowed && (
                      <button
                        type="button"
                        role="menuitem"
                        {...getPrefetchHandlers('diretor-estatisticas')}
                        onClick={() => {
                          onSelectPage('diretor-estatisticas');
                          setShowPagesDropdown(false);
                        }}
                        className={pagesMenuItemClass('diretor-estatisticas')}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <BarChart3 className={pagesMenuIconClass('diretor-estatisticas')} strokeWidth={2} />
                          <span className="truncate">Estatísticas</span>
                        </span>
                      </button>
                    )}

                    {canUserAccessView(currentUser, 'diretor-professores').allowed && (
                      <button
                        type="button"
                        role="menuitem"
                        {...getPrefetchHandlers('diretor-professores')}
                        onClick={() => {
                          onSelectPage('diretor-professores');
                          setShowPagesDropdown(false);
                        }}
                        className={pagesMenuItemClass('diretor-professores')}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <GraduationCap className={pagesMenuIconClass('diretor-professores')} strokeWidth={2} />
                          <span className="truncate">
                            {currentUser?.schoolRole === 'subdiretor_administrativo'
                              ? 'Quadro Docente'
                              : 'Professores'}
                          </span>
                        </span>
                      </button>
                    )}

                    {canUserAccessView(currentUser, 'diretor-presenca').allowed && (
                      <button
                        type="button"
                        role="menuitem"
                        {...getPrefetchHandlers('diretor-presenca')}
                        onClick={() => {
                          onSelectPage('diretor-presenca');
                          setShowPagesDropdown(false);
                        }}
                        className={pagesMenuItemClass('diretor-presenca')}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <ClipboardCheck className={pagesMenuIconClass('diretor-presenca')} strokeWidth={2} />
                          <span className="truncate">Livro de Ponto</span>
                        </span>
                      </button>
                    )}

                    {canUserAccessView(currentUser, 'diretor-alunos').allowed && (
                      <button
                        type="button"
                        role="menuitem"
                        {...getPrefetchHandlers('diretor-alunos')}
                        onClick={() => {
                          onSelectPage('diretor-alunos');
                          setShowPagesDropdown(false);
                        }}
                        className={pagesMenuItemClass('diretor-alunos')}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Users className={pagesMenuIconClass('diretor-alunos')} strokeWidth={2} />
                          <span className="truncate">
                            {currentUser?.schoolRole === 'subdiretor_administrativo' ||
                            currentUser?.schoolRole === 'secretario_escolar'
                              ? 'Matrículas e Alunos'
                              : 'Alunos'}
                          </span>
                        </span>
                      </button>
                    )}

                    {canUserAccessView(currentUser, 'diretor-salas').allowed && (
                      <button
                        type="button"
                        role="menuitem"
                        {...getPrefetchHandlers('diretor-salas')}
                        onClick={() => {
                          onSelectPage('diretor-salas');
                          setShowPagesDropdown(false);
                        }}
                        className={pagesMenuItemClass('diretor-salas')}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <DoorOpen className={pagesMenuIconClass('diretor-salas')} strokeWidth={2} />
                          <span className="truncate">
                            {currentUser?.schoolRole === 'subdiretor_administrativo'
                              ? 'Património e Salas'
                              : 'Minhas Salas'}
                          </span>
                        </span>
                      </button>
                    )}

                    {canUserAccessView(currentUser, 'diretor-classes').allowed && (
                      <button
                        type="button"
                        role="menuitem"
                        {...getPrefetchHandlers('diretor-classes')}
                        onClick={() => {
                          onSelectPage('diretor-classes');
                          setShowPagesDropdown(false);
                        }}
                        className={pagesMenuItemClass('diretor-classes')}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <BookOpen className={pagesMenuIconClass('diretor-classes')} strokeWidth={2} />
                          <span className="truncate">Minhas Classes</span>
                        </span>
                      </button>
                    )}

                    {canUserAccessView(currentUser, 'diretor-pautas').allowed && (
                      <button
                        type="button"
                        role="menuitem"
                        {...getPrefetchHandlers('diretor-pautas')}
                        onClick={() => {
                          onSelectPage('diretor-pautas');
                          setShowPagesDropdown(false);
                        }}
                        className={pagesMenuItemClass('diretor-pautas')}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <ClipboardCheck className={pagesMenuIconClass('diretor-pautas')} strokeWidth={2} />
                          <span className="truncate">Mini-Pautas e Pauta Final</span>
                        </span>
                      </button>
                    )}

                    {(canUserAccessView(currentUser, 'diretor-aprovacoes').allowed ||
                      canUserAccessView(currentUser, 'cadastro-docente').allowed ||
                      canUserAccessView(currentUser, 'diretor-servicos-rapidos').allowed ||
                      canUserAccessView(currentUser, 'ficha-avaliacao').allowed) && (
                      <>
                        <div className="my-1.5 border-t border-[#E8E8ED]" />
                        <div className="px-3 pt-0.5 pb-1 text-[11px] font-semibold text-[#6E6E73]">
                          Processos e Serviços
                        </div>
                      </>
                    )}

                    {canUserAccessView(currentUser, 'diretor-aprovacoes').allowed && (
                      <button
                        id="navbar-director-quick-approvals-btn"
                        type="button"
                        role="menuitem"
                        {...getPrefetchHandlers('diretor-aprovacoes')}
                        onClick={() => {
                          onSelectPage('diretor-aprovacoes');
                          setShowPagesDropdown(false);
                        }}
                        className={pagesMenuItemClass('diretor-aprovacoes', 'diretor-inscricoes')}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <ShieldCheck className={pagesMenuIconClass('diretor-aprovacoes', 'diretor-inscricoes')} strokeWidth={2} />
                          <span className="truncate">Inscrições da Escola</span>
                        </span>
                        {pendingAppsCount.director > 0 && (
                          <span className="text-[11px] bg-[#E05A4F] text-white font-semibold px-1.5 py-0.5 rounded-full tabular-nums shrink-0">
                            {pendingAppsCount.director}
                          </span>
                        )}
                      </button>
                    )}

                    {canUserAccessView(currentUser, 'diretor-comunicados').allowed && (
                      <button
                        id="dropdown-comunicados-dir-btn"
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onSelectPage('diretor-comunicados');
                          setShowPagesDropdown(false);
                        }}
                        className={pagesMenuItemClass('diretor-comunicados', 'comunicados')}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Megaphone className={pagesMenuIconClass('diretor-comunicados', 'comunicados')} strokeWidth={2} />
                          <span className="truncate">Comunicados e Circulares</span>
                        </span>
                      </button>
                    )}

                    {canUserAccessView(currentUser, 'materiais-programas').allowed && (
                      <button
                        id="dropdown-materiais-programas-dir-btn"
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onSelectPage('materiais-programas');
                          setShowPagesDropdown(false);
                        }}
                        className={pagesMenuItemClass('materiais-programas', 'acervo-inide', 'inide')}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <FolderOpen className={pagesMenuIconClass('materiais-programas', 'acervo-inide', 'inide')} strokeWidth={2} />
                          <span className="truncate">Materiais e Programas</span>
                        </span>
                      </button>
                    )}

                    {canUserAccessView(currentUser, 'cadastro-docente').allowed && (
                      <button
                        id="dropdown-servicos-sigre-dir-btn"
                        type="button"
                        role="menuitem"
                        {...getPrefetchHandlers('cadastro-docente')}
                        onClick={() => {
                          onSelectPage('cadastro-docente');
                          setShowPagesDropdown(false);
                        }}
                        className={pagesMenuItemClass('cadastro-docente', 'pedido-vaga', 'servicos-sigre')}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <FileText className={pagesMenuIconClass('cadastro-docente', 'pedido-vaga', 'servicos-sigre')} strokeWidth={2} />
                          <span className="truncate">Serviços SIGRE</span>
                        </span>
                        {vagasBadgeCount > 0 && (
                          <span className="text-[11px] bg-[#E05A4F] text-white font-semibold px-1.5 py-0.5 rounded-full tabular-nums shrink-0">
                            {vagasBadgeCount}
                          </span>
                        )}
                      </button>
                    )}

                    <button
                      id="dropdown-diretor-servicos-rapidos-dme-btn"
                      type="button"
                      role="menuitem"
                      {...getPrefetchHandlers('servicos-rapidos')}
                      onClick={() => {
                        onSelectPage('servicos-rapidos');
                        setShowPagesDropdown(false);
                      }}
                      className={pagesMenuItemClass('servicos-rapidos', 'pedido-vaga')}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Zap className={pagesMenuIconClass('servicos-rapidos', 'pedido-vaga')} strokeWidth={2} />
                        <span className="truncate">Serviços Rápidos</span>
                      </span>
                    </button>

                    {canUserAccessView(currentUser, 'diretor-servicos-rapidos').allowed && (
                      <button
                        id="dropdown-servicos-rapidos-btn"
                        type="button"
                        role="menuitem"
                        {...getPrefetchHandlers('diretor-servicos-rapidos')}
                        onClick={() => {
                          onSelectPage('diretor-servicos-rapidos');
                          setShowPagesDropdown(false);
                        }}
                        className={pagesMenuItemClass('diretor-servicos-rapidos')}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Zap className={pagesMenuIconClass('diretor-servicos-rapidos')} strokeWidth={2} />
                          <span className="truncate">Pedidos de Alunos (Escola)</span>
                        </span>
                        {pendingQuickRequestsCount > 0 && (
                          <span className="text-[11px] bg-[#E05A4F] text-white font-semibold px-1.5 py-0.5 rounded-full tabular-nums shrink-0">
                            {pendingQuickRequestsCount}
                          </span>
                        )}
                      </button>
                    )}

                    {canUserAccessView(currentUser, 'ficha-avaliacao').allowed && (
                      <button
                        id="dropdown-sigre-ficha-avaliacao-btn"
                        type="button"
                        role="menuitem"
                        {...getPrefetchHandlers('ficha-avaliacao')}
                        onClick={() => {
                          onSelectPage('ficha-avaliacao');
                          setShowPagesDropdown(false);
                        }}
                        className={pagesMenuItemClass('ficha-avaliacao')}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <FileText className={pagesMenuIconClass('ficha-avaliacao')} strokeWidth={2} />
                          <span className="truncate">Ficha de Avaliação</span>
                        </span>
                      </button>
                    )}
                  </>
                )}

                {activeRole === 'professor' && (
                  <>
                    <div className="px-3 pt-1.5 pb-1 text-[11px] font-semibold text-[#6E6E73]">
                      Actividade Docente
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      {...getPrefetchHandlers('minha-turma')}
                      onClick={() => {
                        onSelectPage('minha-turma');
                        setShowPagesDropdown(false);
                      }}
                      className={pagesMenuItemClass('minha-turma', 'professor-turma')}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <BookOpen className={pagesMenuIconClass('minha-turma', 'professor-turma')} strokeWidth={2} />
                        <span className="truncate">
                          {currentUser?.assignedClasse
                            ? `Minha Turma (${currentUser.assignedClasse})`
                            : 'Turmas e Mini-Pautas'}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      {...getPrefetchHandlers('professor-presenca')}
                      onClick={() => {
                        onSelectPage('professor-presenca');
                        setShowPagesDropdown(false);
                      }}
                      className={pagesMenuItemClass('professor-presenca')}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <ClipboardCheck className={pagesMenuIconClass('professor-presenca')} strokeWidth={2} />
                        <span className="truncate">Chamada Diária</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      {...getPrefetchHandlers('estatisticas')}
                      onClick={() => {
                        onSelectPage('estatisticas');
                        setShowPagesDropdown(false);
                      }}
                      className={pagesMenuItemClass('estatisticas', 'professor-estatisticas')}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <BarChart3 className={pagesMenuIconClass('estatisticas', 'professor-estatisticas')} strokeWidth={2} />
                        <span className="truncate">Estatísticas</span>
                      </span>
                    </button>

                    <div className="my-1.5 border-t border-[#E8E8ED]" />
                    <div className="px-3 pt-0.5 pb-1 text-[11px] font-semibold text-[#6E6E73]">
                      Processos e Serviços
                    </div>

                    {canUserAccessView(currentUser, 'professor-comunicados').allowed && (
                      <button
                        id="dropdown-comunicados-prof-btn"
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onSelectPage('professor-comunicados');
                          setShowPagesDropdown(false);
                        }}
                        className={pagesMenuItemClass('professor-comunicados', 'comunicados')}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Megaphone className={pagesMenuIconClass('professor-comunicados', 'comunicados')} strokeWidth={2} />
                          <span className="truncate">Comunicados e Circulares</span>
                        </span>
                      </button>
                    )}

                    {canUserAccessView(currentUser, 'materiais-programas').allowed && (
                      <button
                        id="dropdown-materiais-programas-prof-btn"
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onSelectPage('materiais-programas');
                          setShowPagesDropdown(false);
                        }}
                        className={pagesMenuItemClass('materiais-programas', 'acervo-inide', 'inide')}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <FolderOpen className={pagesMenuIconClass('materiais-programas', 'acervo-inide', 'inide')} strokeWidth={2} />
                          <span className="truncate">Materiais e Programas</span>
                        </span>
                      </button>
                    )}

                    {canUserAccessView(currentUser, 'cadastro-docente').allowed && (
                      <button
                        id="dropdown-servicos-sigre-prof-btn"
                        type="button"
                        role="menuitem"
                        {...getPrefetchHandlers('cadastro-docente')}
                        onClick={() => {
                          onSelectPage('cadastro-docente');
                          setShowPagesDropdown(false);
                        }}
                        className={pagesMenuItemClass('cadastro-docente', 'pedido-vaga', 'servicos-sigre')}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <FileText className={pagesMenuIconClass('cadastro-docente', 'pedido-vaga', 'servicos-sigre')} strokeWidth={2} />
                          <span className="truncate">Serviços SIGRE</span>
                        </span>
                        {vagasBadgeCount > 0 && (
                          <span className="text-[11px] bg-[#E05A4F] text-white font-semibold px-1.5 py-0.5 rounded-full tabular-nums shrink-0">
                            {vagasBadgeCount}
                          </span>
                        )}
                      </button>
                    )}

                    <button
                      id="dropdown-servicos-rapidos-btn"
                      type="button"
                      role="menuitem"
                      {...getPrefetchHandlers('servicos-rapidos')}
                      onClick={() => {
                        onSelectPage('servicos-rapidos');
                        setShowPagesDropdown(false);
                      }}
                      className={pagesMenuItemClass('servicos-rapidos')}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Zap className={pagesMenuIconClass('servicos-rapidos')} strokeWidth={2} />
                        <span className="truncate">Serviços Rápidos</span>
                      </span>
                    </button>
                  </>
                )}
              </div>
            )}
            </div>
          </div>
        ) : (
          <div className="hidden md:flex items-center gap-2 lg:gap-4 min-w-0">
            <button
              id="navbar-brand-home-btn"
              type="button"
              onClick={() => {
                if (onNavigateToHome) onNavigateToHome();
                else onSelectPage('home');
              }}
              className="inline-flex items-center gap-2 text-white hover:opacity-90 transition-opacity cursor-pointer shrink-0 mr-1"
              aria-label="SIGRE Quêssua — Início"
            >
              <BrandFlameIcon size={28} flameColor="#FFFFFF" />
              <span className="text-[16px] font-bold tracking-[-0.02em] leading-none whitespace-nowrap">
                SIGRE
              </span>
            </button>
          </div>
        )}

        {/* Zona Direita: Utilitários essenciais e Perfil (sem botões duplicados) */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {currentUser && (
            <>
              {/* Force Cloud Sync Trigger (icon-only, compacto) */}
              {onForceCloudSync && (
                <button
                  id="navbar-force-cloud-sync-btn"
                  type="button"
                  onClick={onForceCloudSync}
                  disabled={isForceSyncing}
                  className="hidden sm:inline-flex items-center justify-center p-2 min-w-[40px] min-h-[40px] rounded-full text-white/95 hover:bg-white/15 hover:text-white disabled:opacity-60 transition-colors cursor-pointer shrink-0"
                  title={isForceSyncing ? 'A sincronizar dados da nuvem...' : 'Sincronizar dados da nuvem'}
                  aria-label="Sincronizar dados da nuvem"
                >
                  <RefreshCw className={`w-[18px] h-[18px] ${isForceSyncing ? 'animate-spin' : ''}`} />
                </button>
              )}

              {/* Institutional Chat Trigger (preserves all DME/School privacy & hierarchy rules) */}
              {onOpenChat && (
                <button
                  id="navbar-chat-btn"
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setShowNotifications(false);
                    window.dispatchEvent(new CustomEvent('sigre-close-overlays'));
                    onOpenChat();
                  }}
                  className="relative p-2 min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-full text-white hover:bg-white/15 transition-colors cursor-pointer focus:outline-none shrink-0"
                  title="Chat Institucional"
                  aria-label={unreadChatCount > 0 ? `Chat Institucional (${unreadChatCount} não lidas)` : 'Chat Institucional'}
                >
                  <MessageSquare className="w-5 h-5" strokeWidth={2} />
                  {unreadChatCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-white text-[#E05A4F] text-[11px] font-semibold flex items-center justify-center ring-2 ring-[#E05A4F] tabular-nums">
                      {unreadChatCount > 9 ? '9+' : unreadChatCount}
                    </span>
                  )}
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
                    setNotifAnchorTarget('desktop');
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
                    <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-white text-[#E05A4F] text-[11px] font-semibold flex items-center justify-center ring-2 ring-[#E05A4F] tabular-nums">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </button>

                <NotificationsModal
                  isOpen={showNotifications}
                  onClose={() => setShowNotifications(false)}
                  anchorRef={
                    notifAnchorTarget === 'mobile'
                      ? mobileNotifBellRef
                      : notifAnchorTarget === 'external'
                      ? externalNotifBellRef
                      : notifBellRef
                  }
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
                <div className="w-7 h-7 rounded-full bg-white text-[#E05A4F] flex items-center justify-center text-xs font-semibold uppercase shrink-0">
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
                className={`inline-flex items-center justify-center gap-1.5 text-[var(--sigre-accent)] font-semibold text-xs sm:text-sm px-4 sm:px-5 py-2 min-h-[38px] rounded-full transition-colors cursor-pointer whitespace-nowrap bg-white hover:bg-white/90 ${
                  isLoginLoading || isRegisterLoading ? 'opacity-75 cursor-wait' : ''
                } ${
                  currentPage === 'register'
                    ? 'ring-2 ring-white/40'
                    : ''
                }`}
              >
                {isRegisterLoading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--sigre-accent)] shrink-0" />
                    <span>A carregar...</span>
                  </>
                ) : (
                  <span>Inscrever-se</span>
                )}
              </button>
            </div>
          )}

        </div>
      </nav>
    </header>

    {/* Mobile Pure-White Grouped Drawer Menu rendered via Portal outside <header> stacking context */}
    {mobileMenuOpen &&
      typeof document !== 'undefined' &&
      createPortal(
        (() => {
          const openMobileItem = (viewId: string) => {
            prefetchRoute(viewId);
            navigateAndCloseMobile(viewId);
          };

          const pedagogicalItems: GroupedActionItem[] = [];
          const hrServicesItems: GroupedActionItem[] = [];
          const adminSystemItems: GroupedActionItem[] = [];
          const accountSupportItems: GroupedActionItem[] = [];

          if (currentUser) {
            if (activeRole === 'admin') {
              if (!dockPinnedViews.has('admin-dashboard')) {
                pedagogicalItems.push({
                  id: 'm-admin-dashboard',
                  title: 'Painel Central',
                  icon: <LayoutDashboard className="w-5 h-5" />,
                  tone: isMobileNavActive('home', 'admin-dashboard') ? 'accent' : 'default',
                  onClick: () => openMobileItem('admin-dashboard'),
                });
              }
              if (!dockPinnedViews.has('admin-estatisticas') && canUserAccessView(currentUser, 'admin-estatisticas').allowed) {
                pedagogicalItems.push({
                  id: 'm-admin-estatisticas',
                  title: 'Estatísticas da Rede',
                  icon: <BarChart3 className="w-5 h-5" />,
                  tone: isMobileNavActive('admin-estatisticas') ? 'accent' : 'default',
                  onClick: () => openMobileItem('admin-estatisticas'),
                });
              }
              if (!dockPinnedViews.has('admin-escolas') && canUserAccessView(currentUser, 'admin-escolas').allowed) {
                pedagogicalItems.push({
                  id: 'm-admin-escolas',
                  title: 'Escolas',
                  icon: <School className="w-5 h-5" />,
                  tone: isMobileNavActive('admin-escolas') ? 'accent' : 'default',
                  onClick: () => openMobileItem('admin-escolas'),
                });
              }
              if (!dockPinnedViews.has('admin-directores') && canUserAccessView(currentUser, 'admin-directores').allowed) {
                pedagogicalItems.push({
                  id: 'm-admin-directores',
                  title: 'Directores',
                  icon: <UserCheck className="w-5 h-5" />,
                  tone: isMobileNavActive('admin-directores') ? 'accent' : 'default',
                  onClick: () => openMobileItem('admin-directores'),
                });
              }
              if (!dockPinnedViews.has('admin-professores') && canUserAccessView(currentUser, 'admin-professores').allowed) {
                pedagogicalItems.push({
                  id: 'm-admin-professores',
                  title: 'Professores',
                  icon: <GraduationCap className="w-5 h-5" />,
                  tone: isMobileNavActive('admin-professores') ? 'accent' : 'default',
                  onClick: () => openMobileItem('admin-professores'),
                });
              }
              if (!dockPinnedViews.has('admin-alunos') && canUserAccessView(currentUser, 'admin-alunos').allowed) {
                pedagogicalItems.push({
                  id: 'm-admin-alunos',
                  title: 'Alunos',
                  icon: <Users className="w-5 h-5" />,
                  tone: isMobileNavActive('admin-alunos') ? 'accent' : 'default',
                  onClick: () => openMobileItem('admin-alunos'),
                });
              }
              if (!dockPinnedViews.has('admin-anuncios') && canUserAccessView(currentUser, 'admin-anuncios').allowed) {
                pedagogicalItems.push({
                  id: 'm-admin-anuncios',
                  title: 'Demandas e Editais',
                  icon: <Megaphone className="w-5 h-5" />,
                  tone: isMobileNavActive('admin-anuncios') ? 'accent' : 'default',
                  onClick: () => openMobileItem('admin-anuncios'),
                });
              }
              if (
                showAplicativosPage &&
                String(currentUser.email || '').trim().toLowerCase() === 'dmedoquessua@gmail.com' &&
                !dockPinnedViews.has('admin-aplicativos') &&
                canUserAccessView(currentUser, 'admin-aplicativos').allowed
              ) {
                pedagogicalItems.push({
                  id: 'm-admin-aplicativos',
                  title: 'Aplicativos',
                  icon: <LayoutGrid className="w-5 h-5" />,
                  tone: isMobileNavActive('admin-aplicativos', 'aplicativos') ? 'accent' : 'default',
                  onClick: () => openMobileItem('admin-aplicativos'),
                });
              }
              if (!dockPinnedViews.has('admin-aprovacoes') && canUserAccessView(currentUser, 'admin-aprovacoes').allowed) {
                hrServicesItems.push({
                  id: 'm-admin-aprovacoes',
                  title: 'Homologações',
                  icon: <ShieldCheck className="w-5 h-5" />,
                  badge: pendingAppsCount.admin > 0 ? pendingAppsCount.admin : undefined,
                  tone: isMobileNavActive('admin-aprovacoes', 'admin-inscricoes') ? 'accent' : 'default',
                  onClick: () => openMobileItem('admin-aprovacoes'),
                });
              }
            } else if (activeRole === 'diretor') {
              if (!dockPinnedViews.has('diretor-dashboard')) {
                pedagogicalItems.push({
                  id: 'm-diretor-dashboard',
                  title: 'Painel da Escola',
                  icon: <LayoutDashboard className="w-5 h-5" />,
                  tone: isMobileNavActive('home', 'diretor-dashboard') ? 'accent' : 'default',
                  onClick: () => openMobileItem('diretor-dashboard'),
                });
              }
              if (!dockPinnedViews.has('diretor-pautas') && canUserAccessView(currentUser, 'diretor-pautas').allowed) {
                pedagogicalItems.push({
                  id: 'm-diretor-pautas',
                  title: 'Mini-Pautas e Pauta Final',
                  icon: <FileText className="w-5 h-5" />,
                  tone: isMobileNavActive('diretor-pautas') ? 'accent' : 'default',
                  onClick: () => {
                    setShowPagesDropdown(false);
                    openMobileItem('diretor-pautas');
                  },
                });
              }
              if (!dockPinnedViews.has('diretor-classes') && canUserAccessView(currentUser, 'diretor-classes').allowed) {
                pedagogicalItems.push({
                  id: 'm-diretor-classes',
                  title: 'Classes e Turmas',
                  icon: <BookOpen className="w-5 h-5" />,
                  tone: isMobileNavActive('diretor-classes') ? 'accent' : 'default',
                  onClick: () => openMobileItem('diretor-classes'),
                });
              }
              if (!dockPinnedViews.has('diretor-salas') && canUserAccessView(currentUser, 'diretor-salas').allowed) {
                pedagogicalItems.push({
                  id: 'm-diretor-salas',
                  title: 'Salas',
                  icon: <DoorOpen className="w-5 h-5" />,
                  tone: isMobileNavActive('diretor-salas') ? 'accent' : 'default',
                  onClick: () => openMobileItem('diretor-salas'),
                });
              }
              if (!dockPinnedViews.has('diretor-alunos') && canUserAccessView(currentUser, 'diretor-alunos').allowed) {
                pedagogicalItems.push({
                  id: 'm-diretor-alunos',
                  title: 'Alunos',
                  icon: <Users className="w-5 h-5" />,
                  tone: isMobileNavActive('diretor-alunos') ? 'accent' : 'default',
                  onClick: () => openMobileItem('diretor-alunos'),
                });
              }
              if (!dockPinnedViews.has('diretor-professores') && canUserAccessView(currentUser, 'diretor-professores').allowed) {
                pedagogicalItems.push({
                  id: 'm-diretor-professores',
                  title: currentUser?.schoolRole === 'subdiretor_administrativo' ? 'Quadro Docente' : 'Professores',
                  icon: <GraduationCap className="w-5 h-5" />,
                  tone: isMobileNavActive('diretor-professores') ? 'accent' : 'default',
                  onClick: () => openMobileItem('diretor-professores'),
                });
              }
              if (!dockPinnedViews.has('diretor-presenca') && canUserAccessView(currentUser, 'diretor-presenca').allowed) {
                pedagogicalItems.push({
                  id: 'm-diretor-presenca',
                  title: 'Livro de Ponto',
                  icon: <ClipboardCheck className="w-5 h-5" />,
                  tone: isMobileNavActive('diretor-presenca') ? 'accent' : 'default',
                  onClick: () => openMobileItem('diretor-presenca'),
                });
              }
              if (!dockPinnedViews.has('diretor-estatisticas') && canUserAccessView(currentUser, 'diretor-estatisticas').allowed) {
                pedagogicalItems.push({
                  id: 'm-diretor-estatisticas',
                  title: 'Estatísticas',
                  icon: <BarChart3 className="w-5 h-5" />,
                  tone: isMobileNavActive('diretor-estatisticas') ? 'accent' : 'default',
                  onClick: () => openMobileItem('diretor-estatisticas'),
                });
              }
              if (!dockPinnedViews.has('diretor-aprovacoes') && canUserAccessView(currentUser, 'diretor-aprovacoes').allowed) {
                hrServicesItems.push({
                  id: 'm-diretor-aprovacoes',
                  title: 'Inscrições da Escola',
                  icon: <ShieldCheck className="w-5 h-5" />,
                  badge: pendingAppsCount.director > 0 ? pendingAppsCount.director : undefined,
                  tone: isMobileNavActive('diretor-aprovacoes', 'diretor-inscricoes') ? 'accent' : 'default',
                  onClick: () => openMobileItem('diretor-aprovacoes'),
                });
              }
            } else if (activeRole === 'professor') {
              if (!dockPinnedViews.has('professor-turma') && !dockPinnedViews.has('minha-turma')) {
                pedagogicalItems.push({
                  id: 'm-prof-turma',
                  title: currentUser?.assignedClasse ? `Turma (${currentUser.assignedClasse})` : 'Turmas e Mini-Pautas',
                  icon: <Users className="w-5 h-5" />,
                  tone: isMobileNavActive('professor-turma', 'minha-turma') ? 'accent' : 'default',
                  onClick: () => openMobileItem('minha-turma'),
                });
              }
              if (!dockPinnedViews.has('professor-presenca')) {
                pedagogicalItems.push({
                  id: 'm-prof-presenca',
                  title: 'Chamada Diária',
                  icon: <ClipboardCheck className="w-5 h-5" />,
                  tone: isMobileNavActive('professor-presenca') ? 'accent' : 'default',
                  onClick: () => openMobileItem('professor-presenca'),
                });
              }
              if (!dockPinnedViews.has('estatisticas')) {
                pedagogicalItems.push({
                  id: 'm-prof-estatisticas',
                  title: 'Estatísticas',
                  icon: <BarChart3 className="w-5 h-5" />,
                  tone: isMobileNavActive('professor-estatisticas', 'estatisticas') ? 'accent' : 'default',
                  onClick: () => openMobileItem('estatisticas'),
                });
              }
            }

            if (canUserAccessView(currentUser, 'materiais-programas').allowed && !dockPinnedViews.has('materiais-programas')) {
              hrServicesItems.push({
                id: 'm-materiais-programas',
                title: 'Materiais e Programas',
                icon: <FolderOpen className="w-5 h-5" />,
                tone: isMobileNavActive('materiais-programas', 'acervo-inide', 'inide') ? 'accent' : 'default',
                onClick: () => openMobileItem('materiais-programas'),
              });
            }

            if (
              (currentUser.role === 'admin' &&
                activeRole === 'admin' &&
                (canUserAccessView(currentUser, 'declaracao-efectividade').allowed ||
                  canUserAccessView(currentUser, 'cadastro-docente').allowed)) ||
              (activeRole !== 'admin' && canUserAccessView(currentUser, 'cadastro-docente').allowed)
            ) {
              const targetView =
                activeRole === 'admin' && canUserAccessView(currentUser, 'declaracao-efectividade').allowed
                  ? 'declaracao-efectividade'
                  : 'cadastro-docente';
              const combinedBadge =
                activeRole === 'admin' ? pendingQuickRequestsCount + vagasBadgeCount : vagasBadgeCount;
              hrServicesItems.push({
                id: 'm-servicos-sigre',
                title: 'Serviços SIGRE',
                icon: <FileText className="w-5 h-5" />,
                badge: combinedBadge > 0 ? combinedBadge : undefined,
                tone: isMobileNavActive('declaracao-efectividade', 'servicos-sigre', 'declaracao-servico', 'guia-ferias', 'guia-colocacao', 'cadastro-docente', 'pedido-vaga')
                  ? 'accent'
                  : 'default',
                onClick: () => openMobileItem(targetView),
              });
            }

            if (
              (activeRole === 'diretor' ||
                (activeRole === 'admin' && !canUserAccessView(currentUser, 'declaracao-efectividade').allowed)) &&
              canUserAccessView(currentUser, 'ficha-avaliacao').allowed
            ) {
              hrServicesItems.push({
                id: 'm-ficha-avaliacao',
                title: 'Ficha de Avaliação',
                icon: <ClipboardCheck className="w-5 h-5" />,
                tone: isMobileNavActive('ficha-avaliacao') ? 'accent' : 'default',
                onClick: () => openMobileItem('ficha-avaliacao'),
              });
            }

            if (activeRole !== 'admin' || currentUser.role !== 'admin') {
              if (!dockPinnedViews.has('servicos-rapidos')) {
                hrServicesItems.push({
                  id: 'm-servicos-rapidos',
                  title: 'Serviços Rápidos',
                  icon: <Zap className="w-5 h-5" />,
                  tone: isMobileNavActive('servicos-rapidos', 'pedido-vaga') ? 'accent' : 'default',
                  onClick: () => openMobileItem('servicos-rapidos'),
                });
              }
              if (
                activeRole === 'diretor' &&
                canUserAccessView(currentUser, 'diretor-servicos-rapidos').allowed &&
                !dockPinnedViews.has('diretor-servicos-rapidos')
              ) {
                hrServicesItems.push({
                  id: 'm-diretor-pedidos-alunos',
                  title: 'Pedidos de Alunos',
                  icon: <FileText className="w-5 h-5" />,
                  badge: pendingQuickRequestsCount > 0 ? pendingQuickRequestsCount : undefined,
                  tone: isMobileNavActive('diretor-servicos-rapidos') ? 'accent' : 'default',
                  onClick: () => openMobileItem('diretor-servicos-rapidos'),
                });
              }
            }

            if (currentPage === 'home' && currentView === 'home') {
              adminSystemItems.push({
                id: 'm-equipa-escolar',
                title: 'Equipa Escolar',
                icon: <GraduationCap className="w-5 h-5" />,
                onClick: () => {
                  setMobileMenuOpen(false);
                  document.getElementById('equipa')?.scrollIntoView({ behavior: 'smooth' });
                },
              });
            }
            if (onOpenSettings) {
              adminSystemItems.push({
                id: 'm-settings',
                title: 'Definições e Palavra-passe',
                icon: <Settings className="w-5 h-5" />,
                onClick: () => {
                  onOpenSettings();
                  setMobileMenuOpen(false);
                },
              });
            }
            if (onForceCloudSync) {
              adminSystemItems.push({
                id: 'm-cloud-sync',
                title: isForceSyncing ? 'A sincronizar dados...' : 'Sincronizar dados na nuvem',
                icon: <RefreshCw className={`w-5 h-5 ${isForceSyncing ? 'animate-spin' : ''}`} />,
                disabled: isForceSyncing,
                onClick: () => {
                  onForceCloudSync();
                  setMobileMenuOpen(false);
                },
              });
            }

            accountSupportItems.push({
              id: 'm-perfil',
              title: 'Meu Perfil',
              subtitle: currentUser.schoolName || currentUser.email,
              icon: <User className="w-5 h-5" />,
              onClick: () => {
                setMobileMenuOpen(false);
                onOpenProfile();
              },
            });
            if (onOpenChat) {
              accountSupportItems.push({
                id: 'm-chat',
                title: 'Chat de Suporte',
                icon: <MessageSquare className="w-5 h-5" />,
                badge: unreadChatCount > 0 ? unreadChatCount : undefined,
                onClick: () => {
                  onOpenChat();
                  setMobileMenuOpen(false);
                },
              });
            }
            accountSupportItems.push({
              id: 'm-suporte',
              title: 'Suporte e Contacto',
              icon: <Bell className="w-5 h-5" />,
              onClick: () => {
                onOpenSupport();
                setMobileMenuOpen(false);
              },
            });
            if (onLogout) {
              accountSupportItems.push({
                id: 'm-logout',
                title: `Sair da Conta (${currentUser.firstName})`,
                icon: <LogOut className="w-5 h-5" />,
                tone: 'danger',
                onClick: () => {
                  onLogout();
                  setMobileMenuOpen(false);
                },
              });
            }
          } else {
            pedagogicalItems.push(
              {
                id: 'm-guest-mapas',
                title: 'Mapa de Escolas e Rotas',
                icon: <MapPin className="w-5 h-5" />,
                tone: isMobileNavActive('mapas', 'rotas', 'mapa') ? 'accent' : 'default',
                onClick: () => navigateAndCloseMobile('mapas'),
              },
              {
                id: 'm-guest-faq',
                title: 'Perguntas Frequentes',
                icon: <HelpCircle className="w-5 h-5" />,
                tone: isMobileNavActive('faq', 'perguntas') ? 'accent' : 'default',
                onClick: () => navigateAndCloseMobile('faq'),
              },
              {
                id: 'm-guest-about',
                title: 'Sobre o SIGRE',
                icon: <BookOpen className="w-5 h-5" />,
                onClick: () => {
                  setMobileMenuOpen(false);
                  onOpenAbout();
                },
              },
              {
                id: 'm-guest-support',
                title: 'Suporte e Contacto',
                icon: <Bell className="w-5 h-5" />,
                onClick: () => {
                  onOpenSupport();
                  setMobileMenuOpen(false);
                },
              }
            );
          }

          return (
            <div
              data-native-sheet="true"
              data-no-sheet="true"
              className="md:hidden fixed inset-0 z-[115] no-print print:hidden"
              style={{ zIndex: mobileMenuStackZ }}
            >
              <div
                data-native-sheet="true"
                data-no-sheet="true"
                className="fixed inset-0 bg-black/45 animate-in fade-in duration-150"
                onClick={() => setMobileMenuOpen(false)}
                aria-hidden="true"
              />
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Menu de navegação móvel"
                className="fixed top-[62px] left-3 right-3 max-h-[calc(100dvh-6.25rem-env(safe-area-inset-bottom,0px))] overflow-y-auto overscroll-contain rounded-[24px] shadow-[0_18px_44px_rgba(31,31,31,0.18)] border px-4 pb-5 pt-2 flex flex-col gap-4 animate-in fade-in slide-in-from-top-3 duration-200 bg-white border-[#E5E5EA] text-[#232529]"
              >
                {/* Sticky Drawer Header */}
                <div className="flex items-center justify-between py-2.5 border-b sticky top-0 z-10 border-[#E5E5EA] bg-white">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {currentUser ? (
                      <>
                        <div className="w-9 h-9 rounded-full overflow-hidden bg-[var(--sigre-accent-soft)] text-[var(--sigre-accent)] flex items-center justify-center text-[13px] font-semibold uppercase shrink-0">
                          {userAvatarSrc ? (
                            <img src={userAvatarSrc} alt={currentUser.firstName} className="w-full h-full object-cover" />
                          ) : (
                            <span>{userInitials}</span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1 min-w-0">
                            <span className="text-[14px] font-semibold text-[#232529] truncate">
                              {currentUser.name || currentUser.firstName}
                            </span>
                            {currentUserVerification?.isVerified && (
                              <VerifiedBadge verified size={14} tooltip={currentUserVerification.tooltip} />
                            )}
                          </div>
                          <p className="text-[12px] text-[#6E6E73] truncate">
                            {currentUser.schoolName || currentUser.email}
                          </p>
                        </div>
                      </>
                    ) : (
                      <div className="flex items-center gap-2">
                        <BrandFlameIcon size={24} flameColor="#E05A4F" />
                        <span className="text-[15px] font-semibold text-[#232529]">
                          SIGRE Quêssua
                        </span>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    aria-label="Fechar menu"
                    className="w-10 h-10 rounded-full inline-flex items-center justify-center cursor-pointer shrink-0 bg-[#F2F2F7] text-[#232529] hover:bg-[#E5E5EA]"
                  >
                    <X className="w-4.5 h-4.5" />
                  </button>
                </div>

                {pedagogicalItems.length > 0 && (
                  <GroupedActionList
                    heading={currentUser ? 'Pedagógico' : 'Explorar Plataforma'}
                    items={pedagogicalItems}
                  />
                )}

                {hrServicesItems.length > 0 && (
                  <GroupedActionList heading="Pessoal / RH e Serviços" items={hrServicesItems} />
                )}

                {adminSystemItems.length > 0 && (
                  <GroupedActionList heading="Administração e Sistema" items={adminSystemItems} />
                )}

                {accountSupportItems.length > 0 && (
                  <GroupedActionList heading="Conta e Suporte" items={accountSupportItems} />
                )}

                {!currentUser && (
                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    <NativeActionButton
                      id="mobile-entrar-btn"
                      variant="outlined"
                      disabled={isLoginLoading || isRegisterLoading}
                      busy={isLoginLoading}
                      busyLabel="A entrar..."
                      onClick={() => {
                        handleLoginClick();
                        setMobileMenuOpen(false);
                      }}
                    >
                      Entrar
                    </NativeActionButton>
                    <NativeActionButton
                      id="mobile-comecar-btn"
                      variant="primary"
                      disabled={isLoginLoading || isRegisterLoading}
                      busy={isRegisterLoading}
                      busyLabel="A carregar..."
                      onClick={() => {
                        handleRegisterClick();
                        setMobileMenuOpen(false);
                      }}
                    >
                      Inscrever-se
                    </NativeActionButton>
                  </div>
                )}
              </div>
            </div>
          );
        })(),
        document.body
      )}
    </>
  );
});
Navbar.displayName = 'Navbar';
