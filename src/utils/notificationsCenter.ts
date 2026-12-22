import type { NotificationItem } from '../types';

const MAX_STORED_EVENTS = 25;

function readStorageKey(userId: string): string {
  return `sigre_notifs_read_v1_${userId || 'anon'}`;
}

function eventsStorageKey(userId: string): string {
  return `sigre_notifs_events_v1_${userId || 'anon'}`;
}

function dismissedStorageKey(userId: string): string {
  return `sigre_notifs_dismissed_v1_${userId || 'anon'}`;
}

function safeReadArray(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private mode failures silently.
  }
}

export function getReadNotificationIds(userId: string): Set<string> {
  return new Set(safeReadArray(readStorageKey(userId)));
}

export function markNotificationRead(userId: string, id: string): void {
  const next = getReadNotificationIds(userId);
  next.add(id);
  safeWriteJson(readStorageKey(userId), Array.from(next).slice(-150));
}

export function markManyNotificationsRead(userId: string, ids: string[]): void {
  const next = getReadNotificationIds(userId);
  ids.forEach((id) => next.add(id));
  safeWriteJson(readStorageKey(userId), Array.from(next).slice(-150));
}

export function getDismissedNotificationIds(userId: string): Set<string> {
  return new Set(safeReadArray(dismissedStorageKey(userId)));
}

export function dismissNotifications(userId: string, ids: string[]): void {
  if (ids.length === 0) return;
  const next = getDismissedNotificationIds(userId);
  ids.forEach((id) => next.add(id));
  safeWriteJson(dismissedStorageKey(userId), Array.from(next).slice(-150));
}

export function getStoredActionNotifications(userId: string): NotificationItem[] {
  try {
    const raw = localStorage.getItem(eventsStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is NotificationItem =>
        Boolean(item && typeof item.id === 'string' && typeof item.title === 'string')
    );
  } catch {
    return [];
  }
}

export interface PushNotificationInput {
  id?: string;
  userId?: string;
  title: string;
  message: string;
  type?: 'academic' | 'alert' | 'event';
  targetPage?: string;
  actionLabel?: string;
  actionType?: 'page' | 'chat';
}

export function formatNotificationTimestamp(date: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('pt-AO', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return 'Agora';
  }
}

export function pushAppNotification(input: PushNotificationInput): void {
  if (typeof window === 'undefined') return;
  const uid = input.userId || getActiveNotificationUserId();
  const item: NotificationItem = {
    id: input.id || `evt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: input.title,
    message: input.message,
    time: formatNotificationTimestamp(new Date()),
    read: false,
    type: input.type || 'event',
    targetPage: input.targetPage,
    actionLabel: input.actionLabel,
    actionType: input.actionType || (input.targetPage ? 'page' : undefined),
  };

  try {
    const existing = getStoredActionNotifications(uid).filter((n) => n.id !== item.id);
    const next = [item, ...existing].slice(0, MAX_STORED_EVENTS);
    safeWriteJson(eventsStorageKey(uid), next);
  } catch {
    // ignore
  }

  window.dispatchEvent(new CustomEvent('sigre-push-notification', { detail: item }));
}

let activeUserIdFallback = 'anon';

export function setActiveNotificationUserId(userId?: string | null): void {
  activeUserIdFallback = userId || 'anon';
}

export function getActiveNotificationUserId(): string {
  return activeUserIdFallback;
}
