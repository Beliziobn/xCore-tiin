import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Bell, X, ArrowRight } from 'lucide-react';
import type { UserAccount } from '../../types';
import {
  SYSTEM_NOTIFICATION_BANNER_EVENT,
  SYSTEM_NOTIFICATION_CLICK_EVENT,
  dispatchSystemNotification,
  ensureNotificationServiceWorker,
  formatNewStudentNotification,
  formatQuickServiceNotification,
  hasAlreadyNotifiedOs,
  saveNotifiedOsId,
  type SystemNotificationBannerEventDetail,
} from '../../utils/systemNotifications';
import { getStoredStudents } from '../../utils/studentStorage';
import { getCachedQuickRequests } from '../../utils/quickServicesStorage';
import { getPendingApplications, schoolsMatch } from '../../utils/authApprovalStorage';
import {
  loadVagaDocenteRecords,
  recordBelongsToProfessor,
} from '../../utils/vagaDocenteStorage';
import { canUserAccessView } from '../../utils/authGuard';

export interface SystemNotificationBridgeProps {
  currentUser: UserAccount | null;
  activeRole?: 'admin' | 'diretor' | 'professor' | null;
  onNavigate: (pageId: string) => void;
}

const BANNER_AUTO_DISMISS_MS = 8500;

export const SystemNotificationBridge: React.FC<SystemNotificationBridgeProps> = React.memo(({
  currentUser,
  activeRole,
  onNavigate,
}) => {
  const [banner, setBanner] = useState<SystemNotificationBannerEventDetail | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const dismissTimerRef = useRef<number | null>(null);

  // Track baseline record IDs so initial hydration never spams old notifications
  const initializedForUserRef = useRef<string>('');
  const seenStudentIdsRef = useRef<Set<string>>(new Set());
  const seenQuickIdsRef = useRef<Set<string>>(new Set());
  const seenAppIdsRef = useRef<Set<string>>(new Set());
  const seenVagaStateRef = useRef<Map<string, string>>(new Map());

  const resolvedRole = (activeRole || currentUser?.role) as
    | 'admin'
    | 'diretor'
    | 'professor'
    | undefined;

  const clearBannerTimer = () => {
    if (dismissTimerRef.current !== null) {
      window.clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
  };

  const handleOpenBanner = useCallback(
    (item: SystemNotificationBannerEventDetail) => {
      clearBannerTimer();
      setBanner(null);
      if (item.targetPage) {
        onNavigate(item.targetPage);
      }
    },
    [onNavigate]
  );

  // Auto-dismiss floating heads-up banner after ~8.5s unless hovered/touched
  useEffect(() => {
    if (!banner || isPaused) {
      clearBannerTimer();
      return;
    }
    clearBannerTimer();
    dismissTimerRef.current = window.setTimeout(() => {
      setBanner(null);
      dismissTimerRef.current = null;
    }, BANNER_AUTO_DISMISS_MS);
    return clearBannerTimer;
  }, [banner, isPaused]);

  // Register Service Worker on Web/PWA origins so OS notifications work cleanly
  useEffect(() => {
    void ensureNotificationServiceWorker();
  }, []);

  // Handle deep-link clicks from Android shade, Windows Toast, Service Worker, or fresh URL param
  useEffect(() => {
    const navigateFromDetail = (detail?: { route?: string; id?: string } | null) => {
      const route = typeof detail?.route === 'string' ? detail.route.trim() : '';
      if (!route) return;
      onNavigate(route);
    };

    // 1. Custom event dispatched by Android APK MainActivity, Web Notification.onclick, or SW message
    const handleNotifClickEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ route?: string; id?: string }>).detail;
      navigateFromDetail(detail);
    };
    window.addEventListener(SYSTEM_NOTIFICATION_CLICK_EVENT, handleNotifClickEvent);

    // 2. Electron Windows EXE IPC click callback
    const desktopBridge = (
      window as unknown as {
        sigreDesktop?: {
          onNotificationClick?: (
            cb: (detail: { id?: string; route?: string }) => void
          ) => () => void;
        };
      }
    ).sigreDesktop;
    const unsubscribeDesktop =
      desktopBridge && typeof desktopBridge.onNotificationClick === 'function'
        ? desktopBridge.onNotificationClick((detail) => navigateFromDetail(detail))
        : undefined;

    // 3. Service Worker postMessage when clicking a browser OS notification
    const handleSwMessage = (ev: MessageEvent) => {
      if (ev?.data?.type === 'sigre-notification-click') {
        navigateFromDetail({ route: ev.data.route, id: ev.data.id });
      }
    };
    if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }

    // 4. Fresh app launch from `?notifRoute=...`
    try {
      const url = new URL(window.location.href);
      const routeParam = url.searchParams.get('notifRoute');
      if (routeParam) {
        url.searchParams.delete('notifRoute');
        url.searchParams.delete('notifId');
        window.history.replaceState(null, '', url.pathname + url.search + url.hash);
        window.setTimeout(() => navigateFromDetail({ route: routeParam }), 350);
      }
    } catch {
      // ignore malformed URL
    }

    return () => {
      window.removeEventListener(SYSTEM_NOTIFICATION_CLICK_EVENT, handleNotifClickEvent);
      unsubscribeDesktop?.();
      if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
    };
  }, [onNavigate]);

  // Listen to floating in-app heads-up top banner events
  useEffect(() => {
    const handleBanner = (ev: Event) => {
      const detail = (ev as CustomEvent<SystemNotificationBannerEventDetail>).detail;
      if (!detail || !detail.title) return;
      setIsPaused(false);
      setBanner(detail);
    };
    window.addEventListener(SYSTEM_NOTIFICATION_BANNER_EVENT, handleBanner);
    return () => {
      window.removeEventListener(SYSTEM_NOTIFICATION_BANNER_EVENT, handleBanner);
    };
  }, []);

  // Forward real workflow push events (mini-pauta, operational alerts, etc.) to OS + top banner
  useEffect(() => {
    if (!currentUser || currentUser.status !== 'ativo') return;

    const handlePush = (ev: Event) => {
      const detail = (ev as CustomEvent<Record<string, unknown>>).detail;
      if (!detail) return;
      const id = String(detail.id || `push-${Date.now()}`);
      if (hasAlreadyNotifiedOs(id)) return;
      const title = String(detail.title || detail.titulo || '').trim();
      const message = String(detail.message || detail.mensagem || '').trim();
      if (!title) return;
      const targetPage =
        typeof detail.targetPage === 'string'
          ? detail.targetPage
          : detail.tipo === 'mini_pauta_devolvida' || detail.tipo === 'mini_pauta_aprovada'
          ? 'minha-turma'
          : detail.tipo
          ? 'diretor-pautas'
          : undefined;
      saveNotifiedOsId(id);
      void dispatchSystemNotification({
        id,
        title,
        message,
        targetPage,
        type: detail.type === 'alert' || detail.tipo === 'mini_pauta_devolvida' ? 'alert' : 'academic',
      });
    };

    window.addEventListener('sigre-push-notification', handlePush);
    return () => window.removeEventListener('sigre-push-notification', handlePush);
  }, [currentUser]);

  // Watch real synced data deltas (new students, declaration requests, homologations, vaga docente)
  useEffect(() => {
    if (!currentUser || currentUser.status !== 'ativo') {
      initializedForUserRef.current = '';
      return;
    }
    const userKey = `${currentUser.id || currentUser.email || 'anon'}::${resolvedRole || ''}`;

    const scanRealEvents = (seedOnly: boolean) => {
      try {
        const userSchool = currentUser.schoolName || '';
        const userSchoolId = currentUser.schoolId;

        // 1. Novos alunos cadastrados (Admin/DME vê todas as escolas; Director vê a sua escola)
        if (resolvedRole === 'admin' || resolvedRole === 'diretor') {
          const students = getStoredStudents();
          const currentStudentIds = new Set<string>();
          for (const st of students) {
            const sid = String((st as any)?.id || '');
            if (!sid) continue;
            currentStudentIds.add(sid);
            if (seedOnly || seenStudentIdsRef.current.has(sid)) continue;

            const stSchool = (st as any)?.schoolName || (st as any)?.nomeEscola || '';
            const stSchoolId = (st as any)?.schoolId;
            if (
              resolvedRole === 'diretor' &&
              userSchool &&
              !schoolsMatch(stSchool, userSchool, stSchoolId, userSchoolId)
            ) {
              continue;
            }
            const osId = `student-new-${sid}`;
            if (hasAlreadyNotifiedOs(osId)) continue;
            saveNotifiedOsId(osId);
            const msg = formatNewStudentNotification({
              name: (st as any)?.fullName || (st as any)?.name || (st as any)?.nomeCompleto,
              schoolName: stSchool,
              grade: (st as any)?.gradeClass || (st as any)?.classe,
            });
            void dispatchSystemNotification({
              id: osId,
              title: msg.title,
              message: msg.message,
              targetPage: resolvedRole === 'admin' ? 'admin-alunos' : 'diretor-alunos',
              type: 'academic',
              actionLabel: 'Ver aluno',
            });
          }
          seenStudentIdsRef.current = currentStudentIds;
        }

        // 2. Novos pedidos de serviços rápidos / declarações (ex.: Declaração de Efectividade)
        if (resolvedRole === 'admin' || resolvedRole === 'diretor') {
          const quickReqs = getCachedQuickRequests();
          const allowedForDirector = [
            'BOLETIM_NOTAS',
            'DECLARACAO_MATRICULA',
            'GUIA_TRANSFERENCIA',
          ];
          const currentQuickIds = new Set<string>();
          for (const req of quickReqs) {
            const qid = String(req?.id || '');
            if (!qid) continue;
            currentQuickIds.add(qid);
            if (seedOnly || seenQuickIdsRef.current.has(qid)) continue;
            if (req.status !== 'PENDENTE' && req.status !== 'EM_ANALISE') continue;

            if (resolvedRole === 'diretor') {
              if (!allowedForDirector.includes(req.serviceType)) continue;
              if (
                userSchool &&
                req.targetSchoolName &&
                !schoolsMatch(req.targetSchoolName, userSchool)
              ) {
                continue;
              }
            }
            const osId = `quick-new-${qid}`;
            if (hasAlreadyNotifiedOs(osId)) continue;
            saveNotifiedOsId(osId);
            const msg = formatQuickServiceNotification({
              serviceType: req.serviceType,
              requesterName: (req as any)?.requesterName || (req as any)?.fullName || (req as any)?.nome,
              targetSchoolName: req.targetSchoolName,
            });
            void dispatchSystemNotification({
              id: osId,
              title: msg.title,
              message: msg.message,
              targetPage: 'servicos-rapidos',
              type: 'alert',
              actionLabel: 'Abrir pedido',
            });
          }
          seenQuickIdsRef.current = currentQuickIds;
        }

        // 3. Novas inscrições / homologações pendentes
        if (
          resolvedRole === 'admin' &&
          canUserAccessView(currentUser, 'admin-aprovacoes').allowed
        ) {
          const apps = getPendingApplications();
          const currentAppIds = new Set<string>();
          for (const app of apps) {
            const aid = String(app?.id || '');
            if (!aid) continue;
            currentAppIds.add(aid);
            if (seedOnly || seenAppIdsRef.current.has(aid)) continue;
            if (String(app.status || 'pendente').toLowerCase() !== 'pendente') continue;
            const osId = `app-new-${aid}`;
            if (hasAlreadyNotifiedOs(osId)) continue;
            saveNotifiedOsId(osId);
            void dispatchSystemNotification({
              id: osId,
              title: 'Nova inscrição para homologação',
              message: `${app.fullName || 'Candidato'} (${app.schoolName || app.roleRequested || 'SIGRE'}) aguarda homologação da DME.`,
              targetPage: 'admin-aprovacoes',
              type: 'alert',
              actionLabel: 'Homologar',
            });
          }
          seenAppIdsRef.current = currentAppIds;
        }

        // 4. Fluxo de pedidos de vaga docente (Professor, Director e DME)
        const vagas = loadVagaDocenteRecords();
        const nextVagaMap = new Map<string, string>();
        for (const r of vagas) {
          const vid = String(r?.id || '');
          const status = String(r?.statusFluxo || '');
          if (!vid) continue;
          nextVagaMap.set(vid, status);
          const prevStatus = seenVagaStateRef.current.get(vid);
          if (seedOnly || prevStatus === status) continue;

          if (resolvedRole === 'admin' && status === 'Encaminhado à Direção Municipal') {
            const osId = `vaga-dme-${vid}-${status}`;
            if (!hasAlreadyNotifiedOs(osId)) {
              saveNotifiedOsId(osId);
              void dispatchSystemNotification({
                id: osId,
                title: 'Pedido de vaga encaminhado à DME',
                message: `${r.encaminhadoPorEscola || r.instAct || 'Escola'} enviou o processo de ${r.nome || 'docente'}.`,
                targetPage: 'cadastro-docente',
                type: 'alert',
                actionLabel: 'Avaliar',
              });
            }
          } else if (resolvedRole === 'diretor' && status === 'Aguardando Direção da Escola') {
            const osId = `vaga-dir-${vid}-${status}`;
            if (
              !hasAlreadyNotifiedOs(osId) &&
              (!userSchool || schoolsMatch(r.escola || r.instAct || '', userSchool))
            ) {
              saveNotifiedOsId(osId);
              void dispatchSystemNotification({
                id: osId,
                title: 'Novo pedido de vaga na escola',
                message: `${r.solicitadoPorNome || r.nome || 'Docente'} submeteu um pedido de vaga.`,
                targetPage: 'cadastro-docente',
                type: 'alert',
                actionLabel: 'Analisar',
              });
            }
          } else if (
            resolvedRole === 'professor' &&
            (status === 'Parecer Favorável' || status === 'Parecer Não Favorável') &&
            recordBelongsToProfessor(r, currentUser)
          ) {
            const osId = `vaga-prof-${vid}-${status}`;
            if (!hasAlreadyNotifiedOs(osId)) {
              saveNotifiedOsId(osId);
              void dispatchSystemNotification({
                id: osId,
                title: `Pedido de vaga: ${status}`,
                message: `A Direcção Municipal emitiu parecer sobre o seu pedido (${r.escola || 'SIGRE'}).`,
                targetPage: 'cadastro-docente',
                type: status === 'Parecer Favorável' ? 'academic' : 'alert',
                actionLabel: 'Ver parecer',
              });
            }
          }
        }
        seenVagaStateRef.current = nextVagaMap;
      } catch {
        // Keep silent if any storage array isn't hydrated yet
      }
    };

    let lastScanFingerprint = '';
    const computeStorageFingerprint = () => {
      try {
        return [
          localStorage.getItem('ucore_pending_applications')?.length ?? 0,
          localStorage.getItem('sigre_quick_services_local_cache')?.length ?? 0,
          localStorage.getItem('cadastro-docente-registos')?.length ?? 0,
          localStorage.getItem('sigre_operational_notifications_v1')?.length ?? 0,
          localStorage.getItem('ucore_pending_applications')?.slice(-64) ?? '',
          localStorage.getItem('sigre_quick_services_local_cache')?.slice(-64) ?? '',
          localStorage.getItem('cadastro-docente-registos')?.slice(-64) ?? '',
        ].join('|');
      } catch {
        return String(Date.now());
      }
    };

    let seedTimer: number | null = null;
    if (initializedForUserRef.current !== userKey) {
      initializedForUserRef.current = userKey;
      seedTimer = window.setTimeout(() => {
        seedTimer = null;
        lastScanFingerprint = computeStorageFingerprint();
        scanRealEvents(true);
      }, 350);
    }

    let debounceTimer: number | null = null;
    const triggerScan = () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null;
        const nextFp = computeStorageFingerprint();
        if (nextFp === lastScanFingerprint) return;
        lastScanFingerprint = nextFp;
        scanRealEvents(false);
      }, 450);
    };

    window.addEventListener('sigre-data-synced', triggerScan);
    window.addEventListener('sigre_quick_request_created', triggerScan);
    window.addEventListener('sigre-vagas-docentes-updated', triggerScan);

    return () => {
      if (seedTimer !== null) window.clearTimeout(seedTimer);
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      window.removeEventListener('sigre-data-synced', triggerScan);
      window.removeEventListener('sigre_quick_request_created', triggerScan);
      window.removeEventListener('sigre-vagas-docentes-updated', triggerScan);
    };
  }, [currentUser, resolvedRole]);

  if (!banner) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onTouchStart={() => setIsPaused(true)}
      onTouchEnd={() => setIsPaused(false)}
      className="fixed top-[max(12px,env(safe-area-inset-top,12px))] left-1/2 -translate-x-1/2 z-[10000] w-[calc(100%-24px)] max-w-[440px] bg-[#FFFFFF] border border-[#E5E5EA] rounded-[16px] shadow-[0_12px_32px_rgba(35,37,41,0.16)] p-3.5 flex items-start gap-3 animate-in fade-in slide-in-from-top-3 duration-200"
    >
      <div
        className={`w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0 ${
          banner.type === 'alert'
            ? 'bg-[#FDECEB] text-[#E05A4F]'
            : 'bg-[#F5F5F7] text-[#232529]'
        }`}
      >
        <Bell className="w-4 h-4" />
      </div>

      <button
        type="button"
        onClick={() => handleOpenBanner(banner)}
        className="flex-1 min-w-0 text-left cursor-pointer"
      >
        <div className="text-[13px] font-semibold text-[#232529] leading-snug truncate">
          {banner.title}
        </div>
        {banner.message && (
          <p className="text-[12px] text-[#6E6E73] leading-snug mt-0.5 line-clamp-2">
            {banner.message}
          </p>
        )}
        {banner.targetPage && (
          <span className="inline-flex items-center gap-1 mt-1.5 text-[11px] font-semibold text-[#E05A4F]">
            <span>{banner.actionLabel}</span>
            <ArrowRight className="w-3 h-3" />
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={() => {
          clearBannerTimer();
          setBanner(null);
        }}
        aria-label="Fechar notificação"
        className="w-7 h-7 rounded-full flex items-center justify-center text-[#6E6E73] hover:text-[#232529] hover:bg-[#F5F5F7] transition-colors shrink-0 cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
});
