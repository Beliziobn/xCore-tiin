export interface SystemNotificationPayload {
  id: string;
  title: string;
  message: string;
  targetPage?: string;
  type?: 'academic' | 'alert' | 'event';
  actionLabel?: string;
  skipOs?: boolean;
  skipBanner?: boolean;
}

export interface SystemNotificationBannerEventDetail {
  id: string;
  title: string;
  message: string;
  targetPage?: string;
  type: 'academic' | 'alert' | 'event';
  actionLabel: string;
  timestamp: number;
}

export const SYSTEM_NOTIFICATION_BANNER_EVENT = 'sigre-system-notification-banner';
export const SYSTEM_NOTIFICATION_CLICK_EVENT = 'sigre-notification-click';
const STORAGE_KEY_NOTIFIED_OS_IDS = 'sigre_notified_os_ids_v1';
const MAX_NOTIFIED_IDS = 120;

interface NativeNotificationWindow extends Window {
  SigreNative?: {
    showSystemNotification?: (id: string, title: string, body: string, route: string) => void;
  };
  AndroidInterface?: {
    showSystemNotification?: (id: string, title: string, body: string, route: string) => void;
  };
  sigreDesktop?: {
    showSystemNotification?: (payload: {
      id: string;
      title: string;
      body: string;
      route?: string;
    }) => Promise<{ ok: boolean; error?: string }>;
  };
}

export function loadNotifiedOsIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_NOTIFIED_OS_IDS);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((x) => typeof x === 'string'));
  } catch {
    return new Set();
  }
}

export function saveNotifiedOsId(id: string): void {
  if (typeof window === 'undefined' || !id) return;
  try {
    const set = loadNotifiedOsIds();
    set.add(id);
    window.localStorage.setItem(
      STORAGE_KEY_NOTIFIED_OS_IDS,
      JSON.stringify(Array.from(set).slice(-MAX_NOTIFIED_IDS))
    );
  } catch {
    // ignore storage errors
  }
}

export function hasAlreadyNotifiedOs(id: string): boolean {
  if (!id) return false;
  return loadNotifiedOsIds().has(id);
}

/**
 * Ensures the Service Worker is registered on standard Web/PWA origins so
 * browser OS notifications work reliably on phones and PCs (even in background tabs).
 */
export async function ensureNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return null;
  if (typeof import.meta !== 'undefined' && (import.meta as any).env?.DEV) return null;
  if (!('serviceWorker' in navigator)) return null;
  const protocol = window.location?.protocol || '';
  const host = (window.location?.hostname || '').toLowerCase();
  const win = window as unknown as { __SIGRE_NATIVE__?: string; __SIGRE_STANDALONE_PLATFORM__?: string };
  if (
    win.__SIGRE_NATIVE__ ||
    win.__SIGRE_STANDALONE_PLATFORM__ ||
    protocol === 'sigre-app:' ||
    protocol === 'file:' ||
    host === 'appassets.androidplatform.net' ||
    host.startsWith('ais-dev-')
  ) {
    return null;
  }
  try {
    const existing = await navigator.serviceWorker.getRegistration('/');
    if (existing) return existing;
    return await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  } catch {
    return null;
  }
}

export function dispatchNotificationClick(route?: string, id?: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(SYSTEM_NOTIFICATION_CLICK_EVENT, {
      detail: { id: id || '', route: route || '' },
    })
  );
}

/**
 * Sends a real OS-level notification (Android shade, Windows Toast / Action Center,
 * or Web/Mobile Browser notification) AND emits an in-app heads-up top banner event.
 * Never throws when a device lacks permissions or notification support.
 */
export async function dispatchSystemNotification(
  payload: SystemNotificationPayload
): Promise<{ osShown: boolean; bannerShown: boolean }> {
  const result = { osShown: false, bannerShown: false };
  if (typeof window === 'undefined') return result;

  const cleanId = (payload.id || `sigre-${Date.now()}`).trim();
  const cleanTitle = (payload.title || 'SIGRE Quêssua').trim().slice(0, 120);
  const cleanMessage = (payload.message || '').trim().slice(0, 300);
  const cleanRoute = (payload.targetPage || '').trim();
  const cleanType = payload.type || 'event';

  if (!payload.skipBanner) {
    const bannerDetail: SystemNotificationBannerEventDetail = {
      id: cleanId,
      title: cleanTitle,
      message: cleanMessage,
      targetPage: cleanRoute || undefined,
      type: cleanType,
      actionLabel: payload.actionLabel || (cleanRoute ? 'Ver agora' : 'Abrir'),
      timestamp: Date.now(),
    };
    window.dispatchEvent(
      new CustomEvent<SystemNotificationBannerEventDetail>(SYSTEM_NOTIFICATION_BANNER_EVENT, {
        detail: bannerDetail,
      })
    );
    result.bannerShown = true;
  }

  if (payload.skipOs) return result;

  const win = window as unknown as NativeNotificationWindow;

  // 1. Android APK native NotificationChannel (heads-up shade banner + deep-link)
  const androidBridge = win.SigreNative || win.AndroidInterface;
  if (androidBridge && typeof androidBridge.showSystemNotification === 'function') {
    try {
      androidBridge.showSystemNotification(cleanId, cleanTitle, cleanMessage, cleanRoute);
      result.osShown = true;
      return result;
    } catch {
      // fall through to Web Notification API
    }
  }

  // 2. Windows EXE native Electron Notification (Windows Toast / Action Center + deep-link)
  if (win.sigreDesktop && typeof win.sigreDesktop.showSystemNotification === 'function') {
    try {
      const res = await win.sigreDesktop.showSystemNotification({
        id: cleanId,
        title: cleanTitle,
        body: cleanMessage,
        route: cleanRoute,
      });
      if (res?.ok) {
        result.osShown = true;
        return result;
      }
    } catch {
      // fall through to Web Notification API
    }
  }

  // 3. Web / PWA / Mobile Chrome OS Notification (via Service Worker first, then Notification constructor)
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    try {
      const swReg = await ensureNotificationServiceWorker();
      if (swReg && typeof swReg.showNotification === 'function') {
        await swReg.showNotification(cleanTitle, {
          body: cleanMessage,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: cleanId,
          renotify: false,
          data: { id: cleanId, route: cleanRoute },
        } as NotificationOptions);
        result.osShown = true;
        return result;
      }
    } catch {
      // fallback to window Notification
    }

    try {
      const n = new Notification(cleanTitle, {
        body: cleanMessage,
        icon: '/pwa-192x192.png',
        tag: cleanId,
      });
      n.onclick = () => {
        try {
          window.focus();
        } catch {
          // ignore
        }
        dispatchNotificationClick(cleanRoute, cleanId);
        n.close();
      };
      result.osShown = true;
    } catch {
      // ignore restricted notification environments
    }
  }

  return result;
}

/**
 * Formats a clear Portuguese notification message for a newly registered student.
 */
export function formatNewStudentNotification(student: {
  name?: string;
  nome?: string;
  schoolName?: string;
  nomeEscola?: string;
  grade?: string;
  classe?: string;
}): { title: string; message: string } {
  const school = (student.schoolName || student.nomeEscola || 'Uma escola').trim();
  const studentName = (student.name || student.nome || 'Novo aluno').trim();
  const grade = (student.grade || student.classe || '').trim();
  return {
    title: `Novo aluno registado • ${school}`,
    message: grade
      ? `${school} cadastrou ${studentName} (${grade}). Clique para abrir a lista de alunos.`
      : `${school} cadastrou ${studentName}. Clique para abrir a lista de alunos.`,
  };
}

/**
 * Formats a clear Portuguese notification message for a service/declaration request.
 */
export function formatQuickServiceNotification(req: {
  serviceType?: string;
  requesterName?: string;
  fullName?: string;
  nome?: string;
  targetSchoolName?: string;
  schoolName?: string;
}): { title: string; message: string } {
  const rawType = String(req.serviceType || '').toUpperCase();
  const typeLabelMap: Record<string, string> = {
    DECLARACAO_EFECTIVIDADE: 'Declaração de Efectividade',
    DECLARACAO_SERVICO: 'Declaração de Serviço',
    DECLARACAO_MATRICULA: 'Declaração de Matrícula',
    BOLETIM_NOTAS: 'Boletim de Notas',
    GUIA_TRANSFERENCIA: 'Guia de Transferência',
    GUIA_FERIAS: 'Guia de Férias',
    PEDIDO_VAGA: 'Pedido de Vaga',
  };
  const label = typeLabelMap[rawType] || 'Pedido de serviço';
  const requester = (req.requesterName || req.fullName || req.nome || 'Um utilizador').trim();
  const school = (req.targetSchoolName || req.schoolName || '').trim();
  return {
    title: `${label} solicitada`,
    message: school
      ? `${requester} (${school}) pediu ${label}. Clique para ver o pedido.`
      : `${requester} pediu ${label}. Clique para ver o pedido.`,
  };
}
