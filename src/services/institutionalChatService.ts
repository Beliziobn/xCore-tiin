import type { RealtimeChannel } from '@supabase/supabase-js';
import {
  getSupabaseClient,
  hasActiveSupabaseAuthSession,
  isSupabaseConfigured,
  isSupabaseFirebaseJwtEnabled,
} from '../supabase';
import {
  ensureRelaySessionIfExpress,
  executeSupabaseRpc,
  isAnonOrJwtAuthError,
  relaySupabaseRawDelete,
  relaySupabaseRawQuery,
  relaySupabaseRawWrite,
  shouldRelayViaSigreServer,
} from '../utils/supabaseSync';
import { compressImageFileToDataUrl } from '../utils/imageCompressor';
import { normalizeSchoolText } from '../utils/schoolMatcher';
import { buildIdbKey, idbGet, idbGetSync, idbSet } from './idbCache';
import {
  clearSignedUrlCache,
  formatStorageReference,
  parseStorageReference,
  resolveSignedStorageUrl,
  validateUploadFileStrict,
} from '../utils/supabaseStorageHelper';
import {
  BROADCAST_CHANNEL_TITLE,
  BROADCAST_CONVERSATION_ID,
  type ChatActorProfile,
  type ChatConversationAccessContext,
  type ChatConversationType,
  SUPPORT_CHANNEL_TITLE,
  canInitiateCall,
  canInitiateConversation,
  canViewUserQuickNote,
  classifyChatActor,
  evaluateConversationReplyPermission,
  filterVisibleDirectoryContacts,
  getDirectConversationId,
  getSupportConversationId,
  resolveActorRoleSnapshot,
} from '../utils/chatHierarchy';
import type { UserAccount } from '../types';

export type ChatMessageContentType = 'text' | 'audio' | 'image' | 'document' | 'call_log';

export interface ChatMediaMeta {
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  durationSec?: number;
  width?: number;
  height?: number;
  storagePath?: string;
  storageBucket?: string;
  callKind?: 'voice' | 'video';
  callStatus?: 'completed' | 'missed' | 'declined' | 'cancelled';
}

export interface ChatParticipantRecord {
  conversationId: string;
  userId: string;
  roleSnapshot: string;
  displayName: string;
  schoolId?: string;
  schoolName?: string;
  avatarUrl?: string;
  unreadCount: number;
  muted: boolean;
  lastReadAt?: string | null;
}

export interface ChatConversationRecord {
  id: string;
  type: ChatConversationType;
  schoolId?: string | null;
  initiatedByDme: boolean;
  title: string;
  status: 'open' | 'resolved' | 'archived';
  createdBy?: string | null;
  lastMessagePreview?: string;
  lastMessageAt: string;
  createdAt: string;
  participants: ChatParticipantRecord[];
  unreadCount: number;
  otherParticipant?: ChatActorProfile | null;
}

export interface ChatMessageRecord {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  replyToId?: string | null;
  contentType: ChatMessageContentType;
  body: string;
  mediaUrl?: string | null;
  mediaMeta?: ChatMediaMeta;
  reactions: Record<string, string>;
  readAt?: string | null;
  createdAt: string;
  pending?: boolean;
}

export interface ChatNoteRecord {
  id: string;
  userId: string;
  schoolId?: string | null;
  authorName: string;
  authorRole: string;
  avatarUrl?: string | null;
  text: string;
  expiresAt: string;
  createdAt: string;
}

export type ChatCallKind = 'voice' | 'video';

export interface ChatCallSignalPayload {
  callId: string;
  conversationId: string;
  kind: ChatCallKind;
  fromUserId: string;
  fromUserName: string;
  fromUserRole: string;
  fromAvatarUrl?: string;
  toUserId: string;
  event: 'call:offer' | 'call:answer' | 'call:ice' | 'call:reject' | 'call:hangup' | 'call:ringing';
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  reason?: string;
  timestamp: string;
}

export const CHAT_QUICK_REACTIONS = ['❤️', '👍', '😂', '😮', '😢'] as const;
export const CHAT_MAX_MEDIA_BYTES = 10 * 1024 * 1024; // 10 MB
export const CHAT_MAX_NOTE_CHARS = 60;
export const CHAT_UNREAD_EVENT = 'sigre-chat-unread-updated';
export const CHAT_REALTIME_MESSAGE_EVENT = 'sigre-chat-realtime-message';
export const CHAT_REALTIME_CONVERSATIONS_EVENT = 'sigre-chat-realtime-conversations';
export const CHAT_REALTIME_NOTES_EVENT = 'sigre-chat-realtime-notes';
export const CHAT_OUTBOX_UPDATED_EVENT = 'sigre-chat-outbox-updated';
export const CHAT_PRESENCE_PREF_KEY = 'sigre_chat_online_visible_v1';

// Metadados ultraleves (< 256 bytes) no localStorage; arrays pesados vivem exclusivamente em memória + IndexedDB
const CHAT_LIGHT_META_KEY = 'sigre_chat_meta_v2';
const LEGACY_HEAVY_STORAGE_KEYS = [
  'sigre_inst_chat_conversations_v1',
  'sigre_inst_chat_messages_v1',
  'sigre_inst_chat_notes_v1',
] as const;

const IDB_SCOPE_CONVERSATIONS = 'chat_conversations';
const IDB_SCOPE_MESSAGES = 'chat_messages';
const IDB_SCOPE_NOTES = 'chat_notes';
const IDB_SCOPE_DIRECTORY = 'chat_directory';

export const CHAT_OUTBOX_DB_NAME = 'sigre_chat_outbox';
const CHAT_OUTBOX_DB_VERSION = 1;
const CHAT_OUTBOX_STORE = 'outbox';

const DIRECTORY_FRESH_TTL_MS = 5 * 60 * 1000; // 5 min SWR fresh window
const DIRECTORY_MAX_AGE_MS = 30 * 60 * 1000; // 30 min max offline cache
const CHAT_IDB_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24h local SWR snapshot

const CHAT_MEDIA_BUCKET = 'chat-media';
const CALL_SIGNAL_CHANNEL = 'sigre-chat-call-signal';

// Retry automático com backoff suave (substitui a trava permanente remoteTablesMissing = true)
const REMOTE_BACKOFF_SCHEDULE_MS = [5_000, 15_000, 30_000, 60_000, 120_000];
let remoteRetryAfterMs = 0;
let remoteBackoffAttempts = 0;

function isMissingTableError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

function isRecursivePolicyError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  const code = String(e.code || '').toUpperCase();
  const msg = String(e.message || '').toLowerCase();
  return code === '42P17' || msg.includes('infinite recursion');
}

export function canQueryRemoteChat(): boolean {
  if (!isSupabaseConfigured()) return false;
  return Date.now() >= remoteRetryAfterMs;
}

export function noteRemoteChatFailure(err?: unknown): void {
  const stepIdx = Math.min(remoteBackoffAttempts, REMOTE_BACKOFF_SCHEDULE_MS.length - 1);
  const baseDelay = REMOTE_BACKOFF_SCHEDULE_MS[stepIdx];
  const delay = isRecursivePolicyError(err)
    ? 30 * 60_000
    : isMissingTableError(err)
      ? baseDelay
      : Math.min(baseDelay, 60_000);
  remoteBackoffAttempts = Math.min(remoteBackoffAttempts + 1, REMOTE_BACKOFF_SCHEDULE_MS.length);
  remoteRetryAfterMs = Date.now() + delay;
}

export function noteRemoteChatSuccess(): void {
  remoteBackoffAttempts = 0;
  remoteRetryAfterMs = 0;
}

export function resetRemoteChatBackoff(): void {
  remoteBackoffAttempts = 0;
  remoteRetryAfterMs = 0;
}

export function getRemoteChatBackoffState(): {
  attempts: number;
  retryAfterMs: number;
  canQueryNow: boolean;
} {
  return {
    attempts: remoteBackoffAttempts,
    retryAfterMs: remoteRetryAfterMs,
    canQueryNow: Date.now() >= remoteRetryAfterMs,
  };
}

// Caches em memória para acesso síncrono instantâneo (hidratados via IndexedDB)
const memoryConversationsById = new Map<string, ChatConversationRecord>();
const memoryMessagesByConv = new Map<string, ChatMessageRecord[]>();
let memoryNotesList: ChatNoteRecord[] = [];
const memoryDirectoryByActor = new Map<string, { contacts: ChatActorProfile[]; fetchedAt: number }>();
let legacyStoragePurged = false;

function purgeLegacyHeavyChatLocalStorage(): void {
  if (legacyStoragePurged || typeof window === 'undefined' || !window.localStorage) return;
  legacyStoragePurged = true;
  for (const key of LEGACY_HEAVY_STORAGE_KEYS) {
    try {
      if (window.localStorage.getItem(key) !== null) {
        window.localStorage.removeItem(key);
      }
    } catch {
      // ignore storage restrictions
    }
  }
}

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLightweightChatMeta(totalUnread: number): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    purgeLegacyHeavyChatLocalStorage();
    window.localStorage.setItem(
      CHAT_LIGHT_META_KEY,
      JSON.stringify({
        totalUnread: Math.max(0, Math.floor(totalUnread)),
        updatedAt: Date.now(),
      })
    );
  } catch {
    // ignore quota errors
  }
}

export function readLightweightChatUnreadMeta(): number {
  const meta = safeReadJson<{ totalUnread?: number }>(CHAT_LIGHT_META_KEY, {});
  return typeof meta.totalUnread === 'number' && Number.isFinite(meta.totalUnread)
    ? Math.max(0, meta.totalUnread)
    : 0;
}

/**
 * Remove qualquer payload Base64 (`data:...`) antes de gravar metadados de mensagem em cache local.
 */
function sanitizeMessageForCache(msg: ChatMessageRecord): ChatMessageRecord {
  if (msg.mediaUrl && msg.mediaUrl.startsWith('data:')) {
    return { ...msg, mediaUrl: null };
  }
  return msg;
}

export function isSafeMediaUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://') || trimmed.startsWith('blob:')) {
    return true;
  }
  if (
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('data:audio/') ||
    trimmed.startsWith('data:application/pdf') ||
    trimmed.startsWith('data:application/vnd.openxmlformats-officedocument') ||
    trimmed.startsWith('data:application/msword') ||
    trimmed.startsWith('data:application/vnd.ms-excel')
  ) {
    return true;
  }
  return false;
}

/**
 * Converte uma URL de mídia do chat para uma referência durável (`storage://chat-media/<path>`)
 * antes de gravar no PostgreSQL, impedindo que signed URLs de 1h fiquem expiradas no banco.
 */
export function buildPersistedChatMediaUrl(
  mediaUrl?: string | null,
  mediaMeta?: ChatMediaMeta
): string | null {
  if (mediaMeta?.storagePath) {
    const bucket = mediaMeta.storageBucket || CHAT_MEDIA_BUCKET;
    const ref = formatStorageReference(bucket, mediaMeta.storagePath);
    if (ref) return ref;
  }
  if (!mediaUrl || typeof mediaUrl !== 'string') return null;
  const trimmed = mediaUrl.trim();
  if (!trimmed || trimmed.startsWith('blob:')) return null;
  const parsed = parseStorageReference(trimmed);
  if (parsed) {
    return formatStorageReference(parsed.bucket, parsed.path);
  }
  return trimmed;
}

/**
 * Regenera signed URLs (cache em memória de 50 min) para mensagens que guardam
 * `storagePath` ou referência `storage://` (incluindo signed URLs antigas do Supabase).
 */
export async function hydrateChatMessagesSignedUrls(
  messages: ChatMessageRecord[],
  clientOverride?: Parameters<typeof resolveSignedStorageUrl>[0] | null
): Promise<ChatMessageRecord[]> {
  if (!Array.isArray(messages) || messages.length === 0) return messages;
  const client =
    clientOverride !== undefined
      ? clientOverride
      : !isNavigatorOffline() && isSupabaseConfigured()
      ? getSupabaseClient()
      : null;
  if (!client) return messages;

  return Promise.all(
    messages.map(async (msg) => {
      if (msg.pending || (msg.mediaUrl && msg.mediaUrl.startsWith('blob:'))) {
        return msg;
      }
      const explicitPath = msg.mediaMeta?.storagePath?.trim().replace(/^\/+/, '');
      const parsed = !explicitPath ? parseStorageReference(msg.mediaUrl) : null;
      const bucket = explicitPath
        ? msg.mediaMeta?.storageBucket || CHAT_MEDIA_BUCKET
        : parsed?.bucket;
      const storagePath = explicitPath || parsed?.path;
      if (!bucket || !storagePath) return msg;

      const freshSignedUrl = await resolveSignedStorageUrl(client, bucket, storagePath);
      if (!freshSignedUrl) return msg;
      return {
        ...msg,
        mediaUrl: freshSignedUrl,
        mediaMeta: {
          ...(msg.mediaMeta || {}),
          storagePath,
          storageBucket: bucket,
        },
      };
    })
  );
}

export function getOnlineStatusVisibility(): boolean {
  try {
    if (typeof window === 'undefined') return true;
    const raw = window.localStorage.getItem(CHAT_PRESENCE_PREF_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

export function setOnlineStatusVisibility(visible: boolean): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(CHAT_PRESENCE_PREF_KEY, visible ? '1' : '0');
  } catch {
    // ignore
  }
}

// Metadados ultraleves da Etapa 2 (< 500 bytes no localStorage — nunca arrays de mensagens nem Base64)
const CHAT_PREFS_KEY = 'sigre_chat_prefs_v1';
const CHAT_ARCHIVED_IDS_PREFIX = 'sigre_chat_archived_ids_v1_';
const CHAT_QR_SEED_PREFIX = 'sigre_chat_qr_seed_v1_';
const CHAT_SAVED_MSGS_PREFIX = 'sigre_chat_saved_ids_v1_';

export function getSavedChatMessageIds(userId: string, conversationId: string): string[] {
  if (!userId || !conversationId) return [];
  const raw = safeReadJson<unknown>(`${CHAT_SAVED_MSGS_PREFIX}${userId}_${conversationId}`, []);
  if (!Array.isArray(raw)) return [];
  return raw.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 100);
}

export function toggleSavedChatMessageId(
  userId: string,
  conversationId: string,
  messageId: string
): string[] {
  if (!userId || !conversationId || !messageId) return [];
  const key = `${CHAT_SAVED_MSGS_PREFIX}${userId}_${conversationId}`;
  const current = new Set(getSavedChatMessageIds(userId, conversationId));
  if (current.has(messageId)) {
    current.delete(messageId);
  } else {
    current.add(messageId);
  }
  const next = Array.from(current).slice(0, 100);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, JSON.stringify(next));
    }
  } catch {
    // ignore
  }
  return next;
}

export interface ChatNotificationPrefs {
  notificationsEnabled: boolean;
  soundEnabled: boolean;
}

export function getChatNotificationPrefs(): ChatNotificationPrefs {
  const saved = safeReadJson<Partial<ChatNotificationPrefs>>(CHAT_PREFS_KEY, {});
  return {
    notificationsEnabled: saved.notificationsEnabled !== false,
    soundEnabled: saved.soundEnabled !== false,
  };
}

export function setChatNotificationPrefs(prefs: ChatNotificationPrefs): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(
      CHAT_PREFS_KEY,
      JSON.stringify({
        notificationsEnabled: Boolean(prefs.notificationsEnabled),
        soundEnabled: Boolean(prefs.soundEnabled),
      })
    );
  } catch {
    // ignore
  }
}

export function getArchivedConversationIds(userId: string): string[] {
  if (!userId) return [];
  const raw = safeReadJson<unknown>(`${CHAT_ARCHIVED_IDS_PREFIX}${userId}`, []);
  if (!Array.isArray(raw)) return [];
  return raw.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 120);
}

export function toggleArchiveConversationId(userId: string, conversationId: string): string[] {
  if (!userId || !conversationId) return getArchivedConversationIds(userId);
  const current = new Set(getArchivedConversationIds(userId));
  if (current.has(conversationId)) {
    current.delete(conversationId);
  } else {
    current.add(conversationId);
  }
  const next = Array.from(current).slice(0, 120);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(`${CHAT_ARCHIVED_IDS_PREFIX}${userId}`, JSON.stringify(next));
    }
  } catch {
    // ignore
  }
  return next;
}

export function getChatQrSeed(userId: string): string {
  const key = `${CHAT_QR_SEED_PREFIX}${userId || 'guest'}`;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const existing = window.localStorage.getItem(key);
      if (existing && existing.trim().length >= 4) return existing.trim();
      const initial = 'v1';
      window.localStorage.setItem(key, initial);
      return initial;
    }
  } catch {
    // ignore
  }
  return 'v1';
}

export function resetChatQrSeed(userId: string): string {
  const nextSeed = `qr${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const key = `${CHAT_QR_SEED_PREFIX}${userId || 'guest'}`;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, nextSeed);
    }
  } catch {
    // ignore
  }
  return nextSeed;
}

export interface ChatCallLogSummary {
  id: string;
  conversationId: string;
  peerName: string;
  peerAvatarUrl?: string;
  callKind: ChatCallKind;
  callStatus: 'completed' | 'missed' | 'declined' | 'cancelled';
  durationSec: number;
  body: string;
  createdAt: string;
  isIncoming: boolean;
}

export function collectRecentCallLogs(
  actorId: string,
  conversations: ChatConversationRecord[],
  liveMessagesByConv?: Record<string, ChatMessageRecord[]>
): ChatCallLogSummary[] {
  const convById = new Map<string, ChatConversationRecord>();
  for (const c of conversations) convById.set(c.id, c);

  const seenMsgIds = new Set<string>();
  const logs: ChatCallLogSummary[] = [];

  const inspectList = (convId: string, list: ChatMessageRecord[]) => {
    const conv = convById.get(convId);
    for (const m of list) {
      if (m.contentType !== 'call_log' || seenMsgIds.has(m.id)) continue;
      seenMsgIds.add(m.id);
      const callKind: ChatCallKind = m.mediaMeta?.callKind === 'video' ? 'video' : 'voice';
      const callStatus = m.mediaMeta?.callStatus || 'completed';
      logs.push({
        id: m.id,
        conversationId: convId,
        peerName: conv?.title || m.senderName || 'Contacto SIGRE',
        peerAvatarUrl: conv?.otherParticipant?.avatarUrl,
        callKind,
        callStatus,
        durationSec: Number(m.mediaMeta?.durationSec || 0),
        body: m.body || (callKind === 'video' ? 'Chamada de vídeo' : 'Chamada de voz'),
        createdAt: m.createdAt,
        isIncoming: m.senderId !== actorId,
      });
    }
  };

  if (liveMessagesByConv) {
    for (const [cid, list] of Object.entries(liveMessagesByConv)) {
      if (Array.isArray(list)) inspectList(cid, list);
    }
  }
  for (const [cid, list] of memoryMessagesByConv.entries()) {
    inspectList(cid, list);
  }

  return logs
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 30);
}

export function userAccountToChatActor(
  user: Partial<UserAccount> | null | undefined,
  fallbackId = 'guest'
): ChatActorProfile {
  const fullName =
    `${user?.firstName || ''} ${user?.lastName || ''}`.trim() ||
    user?.email ||
    'Utilizador SIGRE';
  return {
    id: String(user?.id || user?.email || fallbackId).trim(),
    name: fullName,
    email: user?.email,
    role: user?.role,
    scope: user?.scope,
    adminRole: user?.adminRole,
    adminStaffRole: user?.adminStaffRole,
    schoolRole: user?.schoolRole,
    cargoTitle: user?.cargoTitle,
    roleSnapshot: resolveActorRoleSnapshot(user),
    schoolId: user?.schoolId,
    schoolName: user?.schoolName,
    avatarUrl: (user as any)?.photoUrl || (user as any)?.avatarUrl || (user as any)?.avatar,
    online: true,
  };
}

interface SchoolIndex {
  nameById: Map<string, string>;
  idByNormName: Map<string, string>;
}

function buildSchoolIndex(rows: Array<{ id?: string; name?: string; data?: any }>): SchoolIndex {
  const nameById = new Map<string, string>();
  const idByNormName = new Map<string, string>();
  for (const row of rows) {
    const data = row?.data && typeof row.data === 'object' ? row.data : row;
    const id = String(row?.id || data?.id || '').trim();
    const name = String(row?.name || data?.name || data?.nome || '').trim();
    if (id && name) {
      nameById.set(id.toLowerCase(), name);
      const norm = normalizeSchoolText(name);
      if (norm) idByNormName.set(norm, id);
    }
  }
  return { nameById, idByNormName };
}

function enrichActorSchool(
  candidate: ChatActorProfile,
  schoolIdx: SchoolIndex
): ChatActorProfile {
  let schoolId = candidate.schoolId ? String(candidate.schoolId).trim() : undefined;
  let schoolName = candidate.schoolName ? String(candidate.schoolName).trim() : undefined;

  if (schoolId && !schoolName) {
    const matchedName = schoolIdx.nameById.get(schoolId.toLowerCase());
    if (matchedName) schoolName = matchedName;
  }
  if (!schoolId && schoolName) {
    const matchedId = schoolIdx.idByNormName.get(normalizeSchoolText(schoolName));
    if (matchedId) schoolId = matchedId;
  }
  return {
    ...candidate,
    schoolId,
    schoolName,
  };
}

function collectLocalFallbackDirectoryPool(schoolIdx: SchoolIndex): ChatActorProfile[] {
  const pool: ChatActorProfile[] = [];

  const localSchools = safeReadJson<any[]>('ucore_admin_schools', []);
  for (const sc of localSchools) {
    const id = String(sc?.id || '').trim();
    const name = String(sc?.name || sc?.nome || '').trim();
    if (id && name) {
      if (!schoolIdx.nameById.has(id.toLowerCase())) schoolIdx.nameById.set(id.toLowerCase(), name);
      const norm = normalizeSchoolText(name);
      if (norm && !schoolIdx.idByNormName.has(norm)) schoolIdx.idByNormName.set(norm, id);
    }
  }

  // 1. Contas registadas/aprovadas (cache local)
  const registeredUsers = safeReadJson<UserAccount[]>('ucore_registered_users', []);
  for (const u of registeredUsers) {
    if (!u || u.status === 'rejeitado') continue;
    pool.push(enrichActorSchool(userAccountToChatActor(u), schoolIdx));
  }

  // 2. Pessoal DME (filtrado depois pela blindagem da hierarquia)
  const dmeStaff = safeReadJson<any[]>('ucore_dme_staff_list', []);
  for (const s of dmeStaff) {
    if (!s) continue;
    const id = String(s.id || s.email || '').trim();
    if (!id) continue;
    pool.push({
      id,
      name: String(s.name || `${s.firstName || ''} ${s.lastName || ''}`).trim() || s.email || 'Quadro DME',
      email: s.email,
      role: 'admin',
      scope: 'administracao',
      adminRole: s.adminRole || s.adminStaffRole || s.roleKey,
      cargoTitle: s.cargoTitle || s.cargo || 'Quadro Técnico DME',
      roleSnapshot: resolveActorRoleSnapshot({
        role: 'admin',
        email: s.email,
        adminRole: s.adminRole || s.adminStaffRole,
        cargoTitle: s.cargoTitle || s.cargo,
      }),
      schoolName: 'Direcção Municipal da Educação de Quêssua',
      avatarUrl: s.photoUrl || s.avatar,
    });
  }

  // 3. Directores e Subdirectores escolares
  const directors = safeReadJson<any[]>('ucore_admin_directors', []);
  for (const d of directors) {
    if (!d) continue;
    const id = String(d.userId || d.id || d.email || '').trim();
    if (!id) continue;
    const cargo = d.cargo || d.cargoTitle || 'Director Geral';
    pool.push(
      enrichActorSchool(
        {
          id,
          name: String(d.name || d.nomeCompleto || '').trim() || d.email || 'Director Escolar',
          email: d.email,
          role: 'diretor',
          scope: 'escola',
          schoolRole: d.schoolRole,
          cargoTitle: cargo,
          roleSnapshot: resolveActorRoleSnapshot({
            role: 'diretor',
            schoolRole: d.schoolRole,
            cargoTitle: cargo,
          }),
          schoolId: d.schoolId,
          schoolName: d.school || d.schoolName || d.escola,
          avatarUrl: d.photoUrl || d.foto,
        },
        schoolIdx
      )
    );
  }

  // 4. Professores da rede
  const teachersA = safeReadJson<any[]>('ucore_admin_teachers', []);
  const teachersB = safeReadJson<any[]>('ucore_registered_teachers_v2', []);
  for (const t of [...teachersA, ...teachersB]) {
    if (!t) continue;
    const id = String(t.userId || t.id || t.email || '').trim();
    if (!id) continue;
    pool.push(
      enrichActorSchool(
        {
          id,
          name: String(t.name || t.nomeCompleto || '').trim() || t.email || 'Professor(a)',
          email: t.email,
          role: 'professor',
          scope: 'escola',
          schoolRole: 'professor',
          cargoTitle: t.disciplina ? `Professor(a), ${t.disciplina}` : 'Professor(a)',
          roleSnapshot: 'professor',
          schoolId: t.schoolId || t.escolaId,
          schoolName: t.school || t.schoolName || t.escola || t.nomeEscola,
          avatarUrl: t.photoUrl || t.foto,
        },
        schoolIdx
      )
    );
  }

  return pool;
}

function deduplicateAndFilterDirectory(
  actor: ChatActorProfile,
  candidates: ChatActorProfile[]
): ChatActorProfile[] {
  const byKey = new Map<string, ChatActorProfile>();
  const idByEmail = new Map<string, string>();
  const selfIdKey = actor.id.trim().toLowerCase();
  const selfEmailKey = (actor.email || '').trim().toLowerCase();

  for (const candidate of candidates) {
    if (!candidate || !candidate.id || !candidate.name) continue;
    const idKey = candidate.id.trim().toLowerCase();
    const emailKey = (candidate.email || '').trim().toLowerCase();
    if (idKey === selfIdKey) continue;
    if (emailKey && selfEmailKey && emailKey === selfEmailKey) continue;

    const existingKey = (emailKey && idByEmail.get(emailKey)) || (byKey.has(idKey) ? idKey : null);
    if (existingKey) {
      const prev = byKey.get(existingKey)!;
      byKey.set(existingKey, {
        ...prev,
        name: prev.name && prev.name !== prev.email ? prev.name : candidate.name,
        email: prev.email || candidate.email,
        schoolId: prev.schoolId || candidate.schoolId,
        schoolName: prev.schoolName || candidate.schoolName,
        cargoTitle: prev.cargoTitle || candidate.cargoTitle,
        avatarUrl: prev.avatarUrl || candidate.avatarUrl,
        schoolRole: prev.schoolRole || candidate.schoolRole,
        adminRole: prev.adminRole || candidate.adminRole,
      });
    } else {
      byKey.set(idKey, candidate);
      if (emailKey) idByEmail.set(emailKey, idKey);
    }
  }

  return filterVisibleDirectoryContacts(actor, Array.from(byKey.values())).sort((a, b) =>
    a.name.localeCompare(b.name, 'pt')
  );
}

/**
 * Devolve imediatamente o melhor snapshot síncrono disponível do directório
 * (cache em memória / IndexedDB SWR hidratado do Supabase + fallback local).
 */
export function buildInstitutionalDirectory(actor: ChatActorProfile): ChatActorProfile[] {
  purgeLegacyHeavyChatLocalStorage();

  const memEntry = memoryDirectoryByActor.get(actor.id);
  if (memEntry && memEntry.contacts.length > 0) {
    return memEntry.contacts;
  }

  const idbSync = idbGetSync<ChatActorProfile[]>(
    buildIdbKey(IDB_SCOPE_DIRECTORY, actor.id),
    DIRECTORY_MAX_AGE_MS
  );
  if (Array.isArray(idbSync) && idbSync.length > 0) {
    const filtered = deduplicateAndFilterDirectory(actor, idbSync);
    memoryDirectoryByActor.set(actor.id, { contacts: filtered, fetchedAt: Date.now() });
    return filtered;
  }

  const schoolIdx = buildSchoolIndex([]);
  const localPool = collectLocalFallbackDirectoryPool(schoolIdx);
  return deduplicateAndFilterDirectory(actor, localPool);
}

/**
 * Busca o directório institucional real directamente das tabelas do Supabase
 * (`schools`, `users`, `directors`, `teachers` e `dme_staff` apenas para DME),
 * normalizando `schoolId`/`schoolName` e guardando o snapshot leve em memória + IndexedDB (SWR).
 */
export async function fetchInstitutionalDirectory(
  actor: ChatActorProfile,
  options?: { force?: boolean }
): Promise<ChatActorProfile[]> {
  purgeLegacyHeavyChatLocalStorage();
  const force = Boolean(options?.force);

  const memEntry = memoryDirectoryByActor.get(actor.id);
  if (!force && memEntry && Date.now() - memEntry.fetchedAt < DIRECTORY_FRESH_TTL_MS) {
    return memEntry.contacts;
  }

  const idbKey = buildIdbKey(IDB_SCOPE_DIRECTORY, actor.id);
  if (!force && !memEntry) {
    const idbHit = await idbGet<ChatActorProfile[]>(idbKey, DIRECTORY_FRESH_TTL_MS);
    if (Array.isArray(idbHit) && idbHit.length > 0) {
      const filtered = deduplicateAndFilterDirectory(actor, idbHit);
      memoryDirectoryByActor.set(actor.id, { contacts: filtered, fetchedAt: Date.now() });
      return filtered;
    }
  }

  await ensureRelaySessionIfExpress(2000);
  const client = isSupabaseConfigured() ? getSupabaseClient() : null;
  const useRelay = shouldRelayViaSigreServer();
  if ((!client && !useRelay) || (!useRelay && isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession())) {
    return buildInstitutionalDirectory(actor);
  }

  try {
    const actorTier = classifyChatActor(actor);
    const runDirQuery = async (
      table: string,
      select: string,
      limit: number
    ): Promise<{ data?: any[]; error?: any }> => {
      if (useRelay || !client) {
        return relaySupabaseRawQuery<any[]>({ table, select, limit });
      }
      const res = await client.from(table).select(select).limit(limit);
      if (res.error && isAnonOrJwtAuthError(res.error)) {
        return relaySupabaseRawQuery<any[]>({ table, select, limit });
      }
      return { data: res.data ?? undefined, error: res.error };
    };

    const queries: PromiseLike<{ data?: any[]; error?: any }>[] =
      useRelay || !client
        ? [
            runDirQuery('schools', 'id, name, data', 300),
            runDirQuery('users', 'id, user_id, email, role, status, school_id, data', 600),
            runDirQuery('directors', 'id, email, school_id, school_name, status, data', 300),
            runDirQuery('teachers', 'id, email, school_id, escola_id, school_name, nome_escola, status, data', 800),
          ]
        : [
            client.from('schools').select('id, name, data').limit(300),
            client.from('users').select('id, user_id, email, role, status, school_id, data').limit(600),
            client.from('directors').select('id, email, school_id, school_name, status, data').limit(300),
            client.from('teachers').select('id, email, school_id, escola_id, school_name, nome_escola, status, data').limit(800),
          ];
    if (actorTier === 'dme') {
      queries.push(
        useRelay || !client
          ? runDirQuery('dme_staff', 'id, email, role, status, data', 150)
          : client.from('dme_staff').select('id, email, role, status, data').limit(150)
      );
    }

    const settled = await Promise.allSettled(queries);
    const getRows = (idx: number): any[] => {
      const res = settled[idx];
      if (!res || res.status !== 'fulfilled') return [];
      const val = res.value as { data?: any[]; error?: any };
      return Array.isArray(val?.data) ? val.data : [];
    };

    const schoolRows = getRows(0);
    const userRows = getRows(1);
    const directorRows = getRows(2);
    const teacherRows = getRows(3);
    const dmeStaffRows = actorTier === 'dme' ? getRows(4) : [];

    const schoolIdx = buildSchoolIndex(schoolRows);
    const remotePool: ChatActorProfile[] = [];

    // 1. Utilizadores registados (Supabase `users`)
    for (const row of userRows) {
      const d = row?.data && typeof row.data === 'object' ? row.data : {};
      const statusLow = String(row?.status || d.status || '').trim().toLowerCase();
      if (statusLow === 'rejeitado' || statusLow === 'rejected') continue;
      const mergedUser: Partial<UserAccount> = {
        ...d,
        id: String(row?.user_id || d.id || row?.id || '').trim(),
        email: row?.email || d.email,
        role: row?.role || d.role,
        schoolId: row?.school_id || d.schoolId || d.school_id,
        schoolName: d.schoolName || d.school_name || d.escola,
      };
      if (!mergedUser.id) continue;
      remotePool.push(enrichActorSchool(userAccountToChatActor(mergedUser), schoolIdx));
    }

    // 2. Directores e Subdirectores (Supabase `directors`)
    for (const row of directorRows) {
      const d = row?.data && typeof row.data === 'object' ? row.data : {};
      const statusLow = String(row?.status || d.status || '').trim().toLowerCase();
      if (statusLow === 'inativo' || statusLow === 'rejeitado') continue;
      const id = String(d.userId || d.id || row?.id || row?.email || '').trim();
      if (!id) continue;
      const cargo = d.cargo || d.cargoTitle || 'Director Geral';
      remotePool.push(
        enrichActorSchool(
          {
            id,
            name:
              String(d.name || d.nomeCompleto || `${d.firstName || ''} ${d.lastName || ''}`).trim() ||
              row?.email ||
              d.email ||
              'Director Escolar',
            email: row?.email || d.email,
            role: 'diretor',
            scope: 'escola',
            schoolRole: d.schoolRole,
            cargoTitle: cargo,
            roleSnapshot: resolveActorRoleSnapshot({
              role: 'diretor',
              schoolRole: d.schoolRole,
              cargoTitle: cargo,
            }),
            schoolId: row?.school_id || d.schoolId || d.school_id,
            schoolName: row?.school_name || d.schoolName || d.school || d.escola,
            avatarUrl: d.photoUrl || d.avatarUrl || d.foto,
          },
          schoolIdx
        )
      );
    }

    // 3. Professores (Supabase `teachers`)
    for (const row of teacherRows) {
      const d = row?.data && typeof row.data === 'object' ? row.data : {};
      const statusLow = String(row?.status || d.status || '').trim().toLowerCase();
      if (statusLow === 'inativo' || statusLow === 'rejeitado') continue;
      const id = String(d.userId || d.id || row?.id || row?.email || '').trim();
      if (!id) continue;
      remotePool.push(
        enrichActorSchool(
          {
            id,
            name:
              String(d.name || d.nomeCompleto || `${d.firstName || ''} ${d.lastName || ''}`).trim() ||
              row?.email ||
              d.email ||
              'Professor(a)',
            email: row?.email || d.email,
            role: 'professor',
            scope: 'escola',
            schoolRole: d.schoolRole || 'professor',
            cargoTitle: d.disciplina ? `Professor(a), ${d.disciplina}` : d.cargoTitle || 'Professor(a)',
            roleSnapshot: resolveActorRoleSnapshot({
              role: 'professor',
              schoolRole: d.schoolRole || 'professor',
              cargoTitle: d.cargoTitle,
            }),
            schoolId: row?.school_id || row?.escola_id || d.schoolId || d.escolaId,
            schoolName:
              row?.school_name || row?.nome_escola || d.schoolName || d.nomeEscola || d.school || d.escola,
            avatarUrl: d.photoUrl || d.avatarUrl || d.foto,
          },
          schoolIdx
        )
      );
    }

    // 4. Pessoal DME (apenas consultado quando o actor pertence à DME)
    for (const row of dmeStaffRows) {
      const d = row?.data && typeof row.data === 'object' ? row.data : {};
      const id = String(d.userId || d.id || row?.id || row?.email || '').trim();
      if (!id) continue;
      remotePool.push({
        id,
        name:
          String(d.name || `${d.firstName || ''} ${d.lastName || ''}`).trim() ||
          row?.email ||
          d.email ||
          'Quadro DME',
        email: row?.email || d.email,
        role: 'admin',
        scope: 'administracao',
        adminRole: d.adminRole || d.adminStaffRole || row?.role || d.roleKey,
        cargoTitle: d.cargoTitle || d.cargo || 'Quadro Técnico DME',
        roleSnapshot: resolveActorRoleSnapshot({
          role: 'admin',
          email: row?.email || d.email,
          adminRole: d.adminRole || d.adminStaffRole || row?.role,
          cargoTitle: d.cargoTitle || d.cargo,
        }),
        schoolName: 'Direcção Municipal da Educação de Quêssua',
        avatarUrl: d.photoUrl || d.avatarUrl || d.avatar,
      });
    }

    // Mescla com fallback local (nunca apaga registos locais se alguma tabela estiver vazia)
    const enrichedActor = enrichActorSchool(actor, schoolIdx);
    const localPool = collectLocalFallbackDirectoryPool(schoolIdx);
    const combined = deduplicateAndFilterDirectory(enrichedActor, [...remotePool, ...localPool]);

    memoryDirectoryByActor.set(actor.id, { contacts: combined, fetchedAt: Date.now() });
    void idbSet(IDB_SCOPE_DIRECTORY, actor.id, combined);
    return combined;
  } catch {
    return buildInstitutionalDirectory(actor);
  }
}

function buildPinnedSupportConversation(actor: ChatActorProfile): ChatConversationRecord {
  const convId = getSupportConversationId(actor.id);
  const now = new Date().toISOString();
  return {
    id: convId,
    type: 'support',
    schoolId: actor.schoolId || null,
    initiatedByDme: false,
    title: SUPPORT_CHANNEL_TITLE,
    status: 'open',
    createdBy: actor.id,
    lastMessagePreview: 'Canal oficial de apoio técnico SIGRE, Envie texto, foto, áudio ou documento',
    lastMessageAt: now,
    createdAt: now,
    participants: [
      {
        conversationId: convId,
        userId: actor.id,
        roleSnapshot: resolveActorRoleSnapshot(actor),
        displayName: actor.name,
        schoolId: actor.schoolId,
        schoolName: actor.schoolName,
        avatarUrl: actor.avatarUrl,
        unreadCount: 0,
        muted: false,
      },
    ],
    unreadCount: 0,
    otherParticipant: {
      id: 'sigre-support-desk',
      name: SUPPORT_CHANNEL_TITLE,
      role: 'admin',
      cargoTitle: 'Equipa Técnica DME, Atendimento Oficial',
      roleSnapshot: 'dme_staff',
      schoolName: 'Direcção Municipal da Educação de Quêssua',
      online: true,
    },
  };
}

function buildPinnedBroadcastConversation(actor: ChatActorProfile): ChatConversationRecord {
  const now = new Date().toISOString();
  return {
    id: BROADCAST_CONVERSATION_ID,
    type: 'broadcast',
    schoolId: null,
    initiatedByDme: true,
    title: BROADCAST_CHANNEL_TITLE,
    status: 'open',
    createdBy: 'dme-quessua',
    lastMessagePreview: 'Canal oficial de comunicados e editais da Direcção Municipal da Educação',
    lastMessageAt: now,
    createdAt: now,
    participants: [
      {
        conversationId: BROADCAST_CONVERSATION_ID,
        userId: actor.id,
        roleSnapshot: resolveActorRoleSnapshot(actor),
        displayName: actor.name,
        schoolId: actor.schoolId,
        schoolName: actor.schoolName,
        avatarUrl: actor.avatarUrl,
        unreadCount: 0,
        muted: false,
      },
    ],
    unreadCount: 0,
    otherParticipant: {
      id: 'dme-quessua-broadcast',
      name: BROADCAST_CHANNEL_TITLE,
      role: 'admin',
      cargoTitle: 'Direcção Municipal da Educação de Quêssua',
      roleSnapshot: 'dme_staff',
      schoolName: 'Direcção Municipal da Educação de Quêssua',
      online: true,
    },
  };
}

function mapSupabaseConversationRow(
  row: any,
  participants: ChatParticipantRecord[],
  actor: ChatActorProfile
): ChatConversationRecord {
  const selfPart = participants.find((p) => p.userId === actor.id);
  const otherPart = participants.find((p) => p.userId !== actor.id);
  const type = (row.type || 'direct') as ChatConversationType;

  let otherActor: ChatActorProfile | null = null;
  if (type === 'broadcast') {
    otherActor = {
      id: 'dme-quessua-broadcast',
      name: row.title || BROADCAST_CHANNEL_TITLE,
      role: 'admin',
      cargoTitle: 'Direcção Municipal da Educação de Quêssua',
      roleSnapshot: 'dme_staff',
      schoolName: 'Direcção Municipal da Educação de Quêssua',
      online: true,
    };
  } else if (type === 'support') {
    const actorTier = classifyChatActor(actor);
    if (actorTier === 'dme' && otherPart) {
      otherActor = {
        id: otherPart.userId,
        name: otherPart.displayName || 'Utilizador SIGRE',
        roleSnapshot: otherPart.roleSnapshot,
        schoolId: otherPart.schoolId,
        schoolName: otherPart.schoolName,
        avatarUrl: otherPart.avatarUrl,
      };
    } else {
      otherActor = {
        id: 'sigre-support-desk',
        name: SUPPORT_CHANNEL_TITLE,
        role: 'admin',
        cargoTitle: 'Equipa Técnica DME, Atendimento Oficial',
        roleSnapshot: 'dme_staff',
        schoolName: 'Direcção Municipal da Educação de Quêssua',
        online: true,
      };
    }
  } else if (otherPart) {
    otherActor = {
      id: otherPart.userId,
      name: otherPart.displayName || row.title || 'Contacto SIGRE',
      roleSnapshot: otherPart.roleSnapshot,
      schoolId: otherPart.schoolId,
      schoolName: otherPart.schoolName,
      avatarUrl: otherPart.avatarUrl,
    };
  }

  const displayTitle =
    type === 'broadcast'
      ? row.title || BROADCAST_CHANNEL_TITLE
      : type === 'support'
        ? classifyChatActor(actor) === 'dme' && otherPart
          ? `${otherPart.displayName || 'Utilizador'}, Suporte`
          : SUPPORT_CHANNEL_TITLE
        : otherPart?.displayName || row.title || 'Conversa Institucional';

  return {
    id: String(row.id),
    type,
    schoolId: row.school_id ?? null,
    initiatedByDme: Boolean(row.initiated_by_dme),
    title: displayTitle,
    status: (row.status || 'open') as 'open' | 'resolved' | 'archived',
    createdBy: row.created_by ?? null,
    lastMessagePreview: row.last_message_preview || '',
    lastMessageAt: row.last_message_at || row.created_at || new Date().toISOString(),
    createdAt: row.created_at || new Date().toISOString(),
    participants,
    unreadCount: selfPart?.unreadCount ?? 0,
    otherParticipant: otherActor,
  };
}

function mapSupabaseMessageRow(row: any): ChatMessageRecord {
  return {
    id: String(row.id),
    conversationId: String(row.conversation_id),
    senderId: String(row.sender_id),
    senderName: String(row.sender_name || 'Utilizador'),
    senderRole: String(row.sender_role || 'professor'),
    replyToId: row.reply_to_id ?? null,
    contentType: (row.content_type || 'text') as ChatMessageContentType,
    body: String(row.body || ''),
    mediaUrl: row.media_url ?? null,
    mediaMeta: (row.media_meta && typeof row.media_meta === 'object' ? row.media_meta : {}) as ChatMediaMeta,
    reactions:
      row.reactions && typeof row.reactions === 'object' && !Array.isArray(row.reactions)
        ? (row.reactions as Record<string, string>)
        : {},
    readAt: row.read_at ?? null,
    createdAt: row.created_at || new Date().toISOString(),
  };
}

function mapSupabaseNoteRow(row: any): ChatNoteRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    schoolId: row.school_id ?? null,
    authorName: String(row.author_name || 'Utilizador SIGRE'),
    authorRole: String(row.author_role || 'professor'),
    avatarUrl: row.avatar_url ?? null,
    text: String(row.text || '').slice(0, CHAT_MAX_NOTE_CHARS),
    expiresAt: row.expires_at,
    createdAt: row.created_at || new Date().toISOString(),
  };
}

function emitUnreadCount(conversations: ChatConversationRecord[]): void {
  const totalUnread = conversations.reduce((sum, c) => sum + Math.max(0, c.unreadCount || 0), 0);
  writeLightweightChatMeta(totalUnread);
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(CHAT_UNREAD_EVENT, { detail: { totalUnread } }));
}

function getAllCachedConversations(): ChatConversationRecord[] {
  if (memoryConversationsById.size === 0) {
    const idbSync = idbGetSync<ChatConversationRecord[]>(
      buildIdbKey(IDB_SCOPE_CONVERSATIONS, 'all'),
      CHAT_IDB_MAX_AGE_MS
    );
    if (Array.isArray(idbSync)) {
      for (const c of idbSync) memoryConversationsById.set(c.id, c);
    }
  }
  return Array.from(memoryConversationsById.values());
}

export function getCachedLocalConversations(actor: ChatActorProfile): ChatConversationRecord[] {
  purgeLegacyHeavyChatLocalStorage();
  const all = getAllCachedConversations();
  const actorTier = classifyChatActor(actor);

  const visible = all.filter((c) => {
    if (c.type === 'broadcast') {
      return true;
    }
    if (c.type === 'support') {
      return actorTier === 'dme' || c.id === getSupportConversationId(actor.id);
    }
    return c.participants?.some((p) => p.userId === actor.id) || c.createdBy === actor.id;
  });

  if (!visible.some((c) => c.id === BROADCAST_CONVERSATION_ID)) {
    visible.unshift(buildPinnedBroadcastConversation(actor));
  }

  const ownSupportId = getSupportConversationId(actor.id);
  if (!visible.some((c) => c.id === ownSupportId)) {
    visible.unshift(buildPinnedSupportConversation(actor));
  }

  return sortConversationsForUser(visible, actor);
}

function mergeConversationsById(
  localList: ChatConversationRecord[],
  remoteList: ChatConversationRecord[],
  actor: ChatActorProfile
): ChatConversationRecord[] {
  const map = new Map<string, ChatConversationRecord>();
  for (const item of localList) {
    map.set(item.id, item);
  }
  for (const item of remoteList) {
    const prev = map.get(item.id);
    if (!prev) {
      map.set(item.id, item);
    } else {
      map.set(item.id, {
        ...prev,
        ...item,
        lastMessagePreview: item.lastMessagePreview || prev.lastMessagePreview,
        participants: item.participants.length > 0 ? item.participants : prev.participants,
        otherParticipant: item.otherParticipant || prev.otherParticipant,
      });
    }
  }
  const ownSupportId = getSupportConversationId(actor.id);
  if (!map.has(ownSupportId)) {
    map.set(ownSupportId, buildPinnedSupportConversation(actor));
  }
  if (!map.has(BROADCAST_CONVERSATION_ID)) {
    map.set(BROADCAST_CONVERSATION_ID, buildPinnedBroadcastConversation(actor));
  }
  const merged = sortConversationsForUser(Array.from(map.values()), actor);
  saveConversationsLocally(merged);
  emitUnreadCount(merged);
  return merged;
}

function saveConversationsLocally(list: ChatConversationRecord[]): void {
  for (const c of list) {
    memoryConversationsById.set(c.id, c);
  }
  const snapshot = Array.from(memoryConversationsById.values()).slice(0, 120);
  void idbSet(IDB_SCOPE_CONVERSATIONS, 'all', snapshot);
}

export function sortConversationsForUser(
  list: ChatConversationRecord[],
  actor: ChatActorProfile
): ChatConversationRecord[] {
  const ownSupportId = getSupportConversationId(actor.id);
  return [...list].sort((a, b) => {
    // Canais oficiais fixados: Suporte Técnico SIGRE -> Comunicados Oficiais DME -> restantes
    const aPinRank = a.id === ownSupportId ? 2 : a.id === BROADCAST_CONVERSATION_ID ? 1 : 0;
    const bPinRank = b.id === ownSupportId ? 2 : b.id === BROADCAST_CONVERSATION_ID ? 1 : 0;
    if (aPinRank !== bPinRank) return bPinRank - aPinRank;
    return new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime();
  });
}

export async function fetchConversationsForUser(
  actor: ChatActorProfile
): Promise<ChatConversationRecord[]> {
  // Hidrata memória a partir do IndexedDB caso seja a primeira leitura da sessão
  if (memoryConversationsById.size === 0) {
    const idbConvs = await idbGet<ChatConversationRecord[]>(
      buildIdbKey(IDB_SCOPE_CONVERSATIONS, 'all'),
      CHAT_IDB_MAX_AGE_MS
    );
    if (Array.isArray(idbConvs)) {
      for (const c of idbConvs) memoryConversationsById.set(c.id, c);
    }
  }

  const localSnap = getCachedLocalConversations(actor);
  await ensureRelaySessionIfExpress(2000);
  const client = canQueryRemoteChat() ? getSupabaseClient() : null;
  const useRelay = canQueryRemoteChat() && shouldRelayViaSigreServer();
  if ((!client && !useRelay) || (!useRelay && isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession())) {
    emitUnreadCount(localSnap);
    return localSnap;
  }

  const runChatQuery = async (req: Parameters<typeof relaySupabaseRawQuery>[0], directFn: () => PromiseLike<any>) => {
    if (useRelay || !client) {
      return relaySupabaseRawQuery<any[]>(req);
    }
    const res = await directFn();
    if (res?.error && isAnonOrJwtAuthError(res.error)) {
      return relaySupabaseRawQuery<any[]>(req);
    }
    return res;
  };

  try {
    const actorTier = classifyChatActor(actor);

    // 1. Buscar participações, canal Broadcast e (se DME) suporte em paralelo
    const [myPartRes, broadcastRes, supportRes] = await Promise.all([
      runChatQuery(
        {
          table: 'chat_participants',
          select: 'conversation_id',
          filters: [{ col: 'user_id', value: actor.id }],
          limit: 120,
        },
        () => client!.from('chat_participants').select('conversation_id').eq('user_id', actor.id).limit(120)
      ),
      runChatQuery(
        {
          table: 'chat_conversations',
          select: '*',
          filters: [{ col: 'type', value: 'broadcast' }],
          order: [{ col: 'last_message_at', ascending: false }],
          limit: 10,
        },
        () =>
          client!
            .from('chat_conversations')
            .select('*')
            .eq('type', 'broadcast')
            .order('last_message_at', { ascending: false })
            .limit(10)
      ),
      actorTier === 'dme'
        ? runChatQuery(
            {
              table: 'chat_conversations',
              select: '*',
              filters: [{ col: 'type', value: 'support' }],
              order: [{ col: 'last_message_at', ascending: false }],
              limit: 80,
            },
            () =>
              client!
                .from('chat_conversations')
                .select('*')
                .eq('type', 'support')
                .order('last_message_at', { ascending: false })
                .limit(80)
          )
        : Promise.resolve({ data: null as any[] | null }),
    ]);

    const { data: myPartRows, error: partErr } = myPartRes;
    if (partErr) {
      noteRemoteChatFailure(partErr);
      emitUnreadCount(localSnap);
      return localSnap;
    }

    const convIds = new Set<string>((myPartRows || []).map((r: any) => String(r.conversation_id)));
    convIds.add(getSupportConversationId(actor.id));
    convIds.add(BROADCAST_CONVERSATION_ID);

    // Canal Broadcast oficial e, se DME, tickets de suporte
    let convRows: any[] = [];
    const broadcastRows = broadcastRes?.data;
    if (broadcastRows) {
      convRows.push(...broadcastRows);
      broadcastRows.forEach((r: any) => convIds.add(String(r.id)));
    }

    if (actorTier === 'dme' && supportRes?.data) {
      const seen = new Set(convRows.map((c) => String(c.id)));
      supportRes.data.forEach((r: any) => {
        if (!seen.has(String(r.id))) convRows.push(r);
        convIds.add(String(r.id));
      });
    }

    const idArray = Array.from(convIds);
    if (idArray.length > 0) {
      const { data: memberConvs, error: convErr } = await runChatQuery(
        {
          table: 'chat_conversations',
          select: '*',
          filters: [{ col: 'id', op: 'in', value: idArray }],
          order: [{ col: 'last_message_at', ascending: false }],
          limit: 120,
        },
        () =>
          client!
            .from('chat_conversations')
            .select('*')
            .in('id', idArray)
            .order('last_message_at', { ascending: false })
            .limit(120)
      );

      if (convErr) {
        noteRemoteChatFailure(convErr);
        emitUnreadCount(localSnap);
        return localSnap;
      }
      if (memberConvs) {
        const seen = new Set(convRows.map((c) => String(c.id)));
        for (const r of memberConvs) {
          if (!seen.has(String(r.id))) convRows.push(r);
        }
      }
    }

    const allIds = convRows.map((c) => String(c.id));
    let allPartRows: any[] = [];
    if (allIds.length > 0) {
      const { data: parts } = await runChatQuery(
        {
          table: 'chat_participants',
          select: '*',
          filters: [{ col: 'conversation_id', op: 'in', value: allIds }],
          limit: 400,
        },
        () => client!.from('chat_participants').select('*').in('conversation_id', allIds)
      );
      allPartRows = parts || [];
    }

    const partsByConv = new Map<string, ChatParticipantRecord[]>();
    for (const p of allPartRows) {
      const cid = String(p.conversation_id);
      const arr = partsByConv.get(cid) || [];
      arr.push({
        conversationId: cid,
        userId: String(p.user_id),
        roleSnapshot: String(p.role_snapshot || 'professor'),
        displayName: String(p.display_name || 'Utilizador'),
        schoolId: p.school_id ?? undefined,
        schoolName: p.school_name ?? undefined,
        avatarUrl: p.avatar_url ?? undefined,
        unreadCount: Number(p.unread_count || 0),
        muted: Boolean(p.muted),
        lastReadAt: p.last_read_at ?? null,
      });
      partsByConv.set(cid, arr);
    }

    noteRemoteChatSuccess();
    const mapped = convRows.map((r) =>
      mapSupabaseConversationRow(r, partsByConv.get(String(r.id)) || [], actor)
    );
    return mergeConversationsById(localSnap, mapped, actor);
  } catch (err) {
    noteRemoteChatFailure(err);
    emitUnreadCount(localSnap);
    return localSnap;
  }
}

export function getCachedMessagesForConversation(conversationId: string): ChatMessageRecord[] {
  const mem = memoryMessagesByConv.get(conversationId);
  if (mem) {
    return [...mem].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
  }
  const idbSync = idbGetSync<ChatMessageRecord[]>(
    buildIdbKey(IDB_SCOPE_MESSAGES, conversationId),
    CHAT_IDB_MAX_AGE_MS
  );
  if (Array.isArray(idbSync)) {
    memoryMessagesByConv.set(conversationId, idbSync);
    return [...idbSync].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
  }
  return [];
}

function saveMessagesLocally(conversationId: string, messages: ChatMessageRecord[]): void {
  const existing = memoryMessagesByConv.get(conversationId) || [];
  const byId = new Map<string, ChatMessageRecord>();
  for (const m of existing) byId.set(m.id, m);
  for (const m of messages) byId.set(m.id, m);
  const merged = Array.from(byId.values())
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    .slice(-150);
  memoryMessagesByConv.set(conversationId, merged);

  // Grava apenas metadados seguros em IndexedDB (nunca Base64 nem arrays no localStorage)
  const sanitized = merged.map(sanitizeMessageForCache);
  void idbSet(IDB_SCOPE_MESSAGES, conversationId, sanitized);
}

export async function fetchMessagesForConversation(
  conversationId: string
): Promise<ChatMessageRecord[]> {
  if (!memoryMessagesByConv.has(conversationId)) {
    const idbMsgs = await idbGet<ChatMessageRecord[]>(
      buildIdbKey(IDB_SCOPE_MESSAGES, conversationId),
      CHAT_IDB_MAX_AGE_MS
    );
    if (Array.isArray(idbMsgs) && idbMsgs.length > 0) {
      memoryMessagesByConv.set(conversationId, idbMsgs);
    }
  }

  const outboxForConv = (await getChatOutboxItems()).filter(
    (item) => item.conversationId === conversationId && !pendingDeletesByMsgId.has(item.msgId)
  );
  const outboxMsgIds = new Set(outboxForConv.map((o) => o.msgId));

  const hydratePendingMedia = (msgs: ChatMessageRecord[]): ChatMessageRecord[] => {
    const visible = msgs.filter((m) => !pendingDeletesByMsgId.has(m.id));
    if (outboxForConv.length === 0) return visible;
    const outboxById = new Map(outboxForConv.map((o) => [o.msgId, o]));
    return visible.map((m) => {
      const queued = outboxById.get(m.id);
      if (!queued) return m;
      let resolvedUrl = m.mediaUrl;
      if (
        queued.attachment?.blob &&
        (!resolvedUrl || (!resolvedUrl.startsWith('blob:') && !resolvedUrl.startsWith('http')))
      ) {
        resolvedUrl = getOrCreateObjectUrlForMsg(m.id, queued.attachment.blob) || resolvedUrl;
      }
      return {
        ...m,
        mediaUrl: resolvedUrl ?? null,
        pending: true,
      };
    });
  };

  const local = hydratePendingMedia(getCachedMessagesForConversation(conversationId));
  await ensureRelaySessionIfExpress(2000);
  const client = canQueryRemoteChat() ? getSupabaseClient() : null;
  const useRelay = canQueryRemoteChat() && shouldRelayViaSigreServer();
  if ((!client && !useRelay) || (!useRelay && isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession())) return local;

  try {
    let data: any[] | null = null;
    let error: any = null;
    if (useRelay || !client) {
      const res = await relaySupabaseRawQuery<any[]>({
        table: 'chat_messages',
        select: '*',
        filters: [{ col: 'conversation_id', value: conversationId }],
        order: [{ col: 'created_at', ascending: true }],
        limit: 150,
      });
      data = Array.isArray(res.data) ? res.data : null;
      error = res.error;
    } else {
      const res = await client
        .from('chat_messages')
        .select('*')
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: true })
        .limit(150);
      data = res.data;
      error = res.error;
      if (error && isAnonOrJwtAuthError(error)) {
        const r2 = await relaySupabaseRawQuery<any[]>({
          table: 'chat_messages',
          select: '*',
          filters: [{ col: 'conversation_id', value: conversationId }],
          order: [{ col: 'created_at', ascending: true }],
          limit: 150,
        });
        data = Array.isArray(r2.data) ? r2.data : null;
        error = r2.error;
      }
    }

    if (error) {
      noteRemoteChatFailure(error);
      return local;
    }

    noteRemoteChatSuccess();
    const remote = (data || [])
      .map(mapSupabaseMessageRow)
      .filter((m) => !pendingDeletesByMsgId.has(m.id));
    const byId = new Map<string, ChatMessageRecord>();
    for (const m of local) byId.set(m.id, m);
    for (const m of remote) {
      const isQueued = outboxMsgIds.has(m.id);
      byId.set(m.id, { ...m, pending: isQueued });
    }
    for (const queued of outboxForConv) {
      if (!byId.has(queued.msgId)) {
        const localUrl = queued.attachment?.blob
          ? getOrCreateObjectUrlForMsg(queued.msgId, queued.attachment.blob) || queued.mediaUrl || null
          : queued.mediaUrl || null;
        byId.set(queued.msgId, {
          id: queued.msgId,
          conversationId: queued.conversationId,
          senderId: queued.actor.id,
          senderName: queued.actor.name,
          senderRole: resolveActorRoleSnapshot(queued.actor),
          replyToId: queued.replyToId || null,
          contentType: queued.contentType,
          body: queued.body,
          mediaUrl: localUrl,
          mediaMeta: queued.mediaMeta || {},
          reactions: {},
          readAt: null,
          createdAt: queued.createdAt,
          pending: true,
        });
      }
    }
    const merged = Array.from(byId.values()).sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    const hydratedMerged = await hydrateChatMessagesSignedUrls(merged, client);
    saveMessagesLocally(conversationId, hydratedMerged);
    return hydratedMerged;
  } catch (err) {
    noteRemoteChatFailure(err);
    return await hydrateChatMessagesSignedUrls(local, client);
  }
}

/**
 * Abre ou cria uma conversa directa respeitando rigorosamente a hierarquia institucional.
 */
export async function ensureDirectConversation(
  actor: ChatActorProfile,
  target: ChatActorProfile
): Promise<ChatConversationRecord> {
  if (!canInitiateConversation(actor, target)) {
    throw new Error(
      'A hierarquia institucional do SIGRE não permite iniciar conversa directa com este contacto.'
    );
  }

  const actorTier = classifyChatActor(actor);
  const initiatedByDme = actorTier === 'dme';
  const convId = getDirectConversationId(actor.id, target.id);
  const now = new Date().toISOString();

  const participants: ChatParticipantRecord[] = [
    {
      conversationId: convId,
      userId: actor.id,
      roleSnapshot: resolveActorRoleSnapshot(actor),
      displayName: actor.name,
      schoolId: actor.schoolId,
      schoolName: actor.schoolName,
      avatarUrl: actor.avatarUrl,
      unreadCount: 0,
      muted: false,
    },
    {
      conversationId: convId,
      userId: target.id,
      roleSnapshot: resolveActorRoleSnapshot(target),
      displayName: target.name,
      schoolId: target.schoolId,
      schoolName: target.schoolName,
      avatarUrl: target.avatarUrl,
      unreadCount: 0,
      muted: false,
    },
  ];

  const conv: ChatConversationRecord = {
    id: convId,
    type: 'direct',
    schoolId: target.schoolId || actor.schoolId || null,
    initiatedByDme,
    title: target.name,
    status: 'open',
    createdBy: actor.id,
    lastMessagePreview: '',
    lastMessageAt: now,
    createdAt: now,
    participants,
    unreadCount: 0,
    otherParticipant: target,
  };

  saveConversationsLocally([conv]);

  await ensureRelaySessionIfExpress(2000);
  const client = canQueryRemoteChat() ? getSupabaseClient() : null;
  const useRelay = canQueryRemoteChat() && shouldRelayViaSigreServer();
  if ((client || useRelay) && (useRelay || !isSupabaseFirebaseJwtEnabled() || hasActiveSupabaseAuthSession())) {
    try {
      const convRow = {
        id: convId,
        type: 'direct',
        school_id: conv.schoolId,
        initiated_by_dme: initiatedByDme,
        title: target.name,
        status: 'open',
        created_by: actor.id,
        last_message_at: now,
      };
      const partRows = participants.map((p) => ({
        conversation_id: p.conversationId,
        user_id: p.userId,
        role_snapshot: p.roleSnapshot,
        display_name: p.displayName,
        school_id: p.schoolId || null,
        school_name: p.schoolName || null,
        avatar_url: p.avatarUrl || null,
      }));
      let convErr: any = null;
      if (useRelay || !client) {
        convErr = (await relaySupabaseRawWrite({ table: 'chat_conversations', mode: 'upsert', id: convId, row: convRow, ignoreDuplicates: true })).error;
      } else {
        convErr = (await client.from('chat_conversations').upsert(convRow, { onConflict: 'id', ignoreDuplicates: true })).error;
        if (convErr && isAnonOrJwtAuthError(convErr)) {
          convErr = (await relaySupabaseRawWrite({ table: 'chat_conversations', mode: 'upsert', id: convId, row: convRow, ignoreDuplicates: true })).error;
        }
      }
      if (convErr) {
        noteRemoteChatFailure(convErr);
      } else {
        noteRemoteChatSuccess();
        if (useRelay || !client) {
          await relaySupabaseRawWrite({ table: 'chat_participants', rows: partRows, onConflict: 'conversation_id,user_id', ignoreDuplicates: true });
        } else {
          await client.from('chat_participants').upsert(partRows, { onConflict: 'conversation_id,user_id', ignoreDuplicates: true });
        }
      }
    } catch (err) {
      noteRemoteChatFailure(err);
    }
  }

  return conv;
}

export async function ensureSupportConversationInDb(
  actor: ChatActorProfile,
  existingConv?: ChatConversationRecord
): Promise<ChatConversationRecord> {
  const conv = existingConv || buildPinnedSupportConversation(actor);
  saveConversationsLocally([conv]);

  await ensureRelaySessionIfExpress(2000);
  const client = canQueryRemoteChat() ? getSupabaseClient() : null;
  const useRelay = canQueryRemoteChat() && shouldRelayViaSigreServer();
  if ((client || useRelay) && (useRelay || !isSupabaseFirebaseJwtEnabled() || hasActiveSupabaseAuthSession())) {
    try {
      const convRow = {
        id: conv.id,
        type: 'support',
        school_id: actor.schoolId || null,
        initiated_by_dme: false,
        title: SUPPORT_CHANNEL_TITLE,
        status: conv.status || 'open',
        created_by: conv.createdBy || actor.id,
        last_message_at: conv.lastMessageAt,
      };
      const partRow = {
        conversation_id: conv.id,
        user_id: actor.id,
        role_snapshot: resolveActorRoleSnapshot(actor),
        display_name: actor.name,
        school_id: actor.schoolId || null,
        school_name: actor.schoolName || null,
        avatar_url: actor.avatarUrl || null,
      };
      let error: any = null;
      if (useRelay || !client) {
        error = (await relaySupabaseRawWrite({ table: 'chat_conversations', mode: 'upsert', id: conv.id, row: convRow, ignoreDuplicates: true })).error;
      } else {
        error = (await client.from('chat_conversations').upsert(convRow, { onConflict: 'id', ignoreDuplicates: true })).error;
        if (error && isAnonOrJwtAuthError(error)) {
          error = (await relaySupabaseRawWrite({ table: 'chat_conversations', mode: 'upsert', id: conv.id, row: convRow, ignoreDuplicates: true })).error;
        }
      }
      if (error) {
        noteRemoteChatFailure(error);
      } else {
        noteRemoteChatSuccess();
        if (useRelay || !client) {
          await relaySupabaseRawWrite({ table: 'chat_participants', mode: 'upsert', row: partRow, onConflict: 'conversation_id,user_id', ignoreDuplicates: true });
        } else {
          await client.from('chat_participants').upsert(partRow, { onConflict: 'conversation_id,user_id', ignoreDuplicates: true });
        }
      }
    } catch (err) {
      noteRemoteChatFailure(err);
    }
  }
  return conv;
}

export async function ensureBroadcastConversationInDb(
  actor: ChatActorProfile,
  existingConv?: ChatConversationRecord
): Promise<ChatConversationRecord> {
  const conv = existingConv || buildPinnedBroadcastConversation(actor);
  saveConversationsLocally([conv]);

  await ensureRelaySessionIfExpress(2000);
  const client = canQueryRemoteChat() ? getSupabaseClient() : null;
  const useRelay = canQueryRemoteChat() && shouldRelayViaSigreServer();
  if ((client || useRelay) && (useRelay || !isSupabaseFirebaseJwtEnabled() || hasActiveSupabaseAuthSession())) {
    try {
      const convRow = {
        id: conv.id,
        type: 'broadcast',
        school_id: null,
        initiated_by_dme: true,
        title: BROADCAST_CHANNEL_TITLE,
        status: 'open',
        created_by: conv.createdBy || actor.id,
        last_message_at: conv.lastMessageAt,
      };
      let error: any = null;
      if (useRelay || !client) {
        error = (await relaySupabaseRawWrite({ table: 'chat_conversations', mode: 'upsert', id: conv.id, row: convRow, ignoreDuplicates: false })).error;
      } else {
        error = (await client.from('chat_conversations').upsert(convRow, { onConflict: 'id', ignoreDuplicates: false })).error;
        if (error && isAnonOrJwtAuthError(error)) {
          error = (await relaySupabaseRawWrite({ table: 'chat_conversations', mode: 'upsert', id: conv.id, row: convRow, ignoreDuplicates: false })).error;
        }
      }
      if (error) {
        noteRemoteChatFailure(error);
      } else {
        noteRemoteChatSuccess();
      }
    } catch (err) {
      noteRemoteChatFailure(err);
    }
  }
  return conv;
}

export async function publishOfficialBroadcastAnnouncement(params: {
  actor: ChatActorProfile;
  title: string;
  referenceCode?: string;
  kind?: 'demanda' | 'edital';
  dueDate?: string;
  priority?: string;
  targetSchoolsLabel?: string;
  body: string;
}): Promise<ChatMessageRecord | null> {
  const { actor, title, referenceCode, kind, dueDate, priority, targetSchoolsLabel, body } = params;
  if (classifyChatActor(actor) !== 'dme') {
    return null;
  }

  const conv = await ensureBroadcastConversationInDb(actor);
  const headerPrefix = kind === 'edital' ? 'EDITAL OFICIAL DME' : 'COMUNICADO OFICIAL DME';
  const refPart = referenceCode ? ` (${referenceCode})` : '';
  const duePart = dueDate ? `\nPrazo: ${dueDate}` : '';
  const scopePart = targetSchoolsLabel ? `\nDestinatários: ${targetSchoolsLabel}` : '';
  const urgencyPart = priority === 'urgente' ? '\nPrioridade: Carácter Urgente' : '';
  const trimmedDesc = body.trim();
  const formattedBody = `[${headerPrefix}${refPart}]\n${title.trim()}${scopePart}${duePart}${urgencyPart}\n\n${trimmedDesc}`.trim();

  return sendInstitutionalMessage({
    actor,
    conversation: conv,
    contentType: 'text',
    body: formattedBody,
  });
}

// ============================================================================
// FILA OFFLINE PERSISTENTE EM INDEXEDDB (`sigre_chat_outbox`) + DRENAGEM AUTOMÁTICA
// ============================================================================

export interface ChatOutboxMediaAttachment {
  blob: Blob;
  kind: 'audio' | 'image' | 'document';
  fileName: string;
  mimeType: string;
  durationSec?: number;
}

export interface ChatOutboxRecord {
  msgId: string;
  conversationId: string;
  senderId: string;
  actor: ChatActorProfile;
  conversation: ChatConversationRecord;
  contentType: ChatMessageContentType;
  body: string;
  replyToId?: string | null;
  mediaUrl?: string | null;
  mediaMeta?: ChatMediaMeta;
  attachment?: ChatOutboxMediaAttachment | null;
  createdAt: string;
  attempts: number;
  lastError?: string | null;
}

const memoryOutboxByMsgId = new Map<string, ChatOutboxRecord>();
const pendingMediaByObjectUrl = new Map<string, ChatOutboxMediaAttachment>();
const pendingMediaByMsgId = new Map<string, ChatOutboxMediaAttachment>();
const objectUrlByMsgId = new Map<string, string>();

interface PendingDeferredDeleteEntry {
  message: ChatMessageRecord;
  actorId: string;
  outboxItem: ChatOutboxRecord | null;
  timer: ReturnType<typeof setTimeout> | null;
}

const pendingDeletesByMsgId = new Map<string, PendingDeferredDeleteEntry>();
let outboxDbPromise: Promise<IDBDatabase | null> | null = null;
let outboxIdbBlocked = false;
let drainOutboxPromise: Promise<{ sentCount: number; remainingCount: number }> | null = null;
let onlineAutoDrainListenerAttached = false;

function isNavigatorOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function createSafeObjectUrl(blob: Blob): string {
  try {
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      return URL.createObjectURL(blob);
    }
  } catch {
    // ignore in restricted environments
  }
  return '';
}

function safeRevokeObjectUrl(url?: string | null): void {
  if (!url || !url.startsWith('blob:')) return;
  try {
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url);
    }
  } catch {
    // ignore
  }
}

function getOrCreateObjectUrlForMsg(msgId: string, blob: Blob): string {
  const existing = objectUrlByMsgId.get(msgId);
  if (existing) return existing;
  const created = createSafeObjectUrl(blob);
  if (created) {
    objectUrlByMsgId.set(msgId, created);
  }
  return created;
}

function revokeObjectUrlForMsg(msgId: string, replacementUrl?: string | null): void {
  const existing = objectUrlByMsgId.get(msgId);
  if (existing && existing !== replacementUrl) {
    safeRevokeObjectUrl(existing);
    pendingMediaByObjectUrl.delete(existing);
    objectUrlByMsgId.delete(msgId);
  }
}

function openOutboxDb(): Promise<IDBDatabase | null> {
  const idbFactory =
    typeof globalThis !== 'undefined'
      ? (globalThis as unknown as { indexedDB?: IDBFactory }).indexedDB
      : undefined;
  if (outboxIdbBlocked || !idbFactory) {
    return Promise.resolve(null);
  }
  if (outboxDbPromise) return outboxDbPromise;

  outboxDbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = idbFactory.open(CHAT_OUTBOX_DB_NAME, CHAT_OUTBOX_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(CHAT_OUTBOX_STORE)) {
          const store = db.createObjectStore(CHAT_OUTBOX_STORE, { keyPath: 'msgId' });
          store.createIndex('by_createdAt', 'createdAt', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        outboxIdbBlocked = true;
        resolve(null);
      };
      req.onblocked = () => resolve(null);
    } catch {
      outboxIdbBlocked = true;
      resolve(null);
    }
  });
  return outboxDbPromise;
}

function emitOutboxUpdated(items: ChatOutboxRecord[]): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(CHAT_OUTBOX_UPDATED_EVENT, {
      detail: { count: items.length, msgIds: items.map((i) => i.msgId) },
    })
  );
}

export async function enqueueChatOutboxItem(item: ChatOutboxRecord): Promise<void> {
  memoryOutboxByMsgId.set(item.msgId, item);
  const db = await openOutboxDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(CHAT_OUTBOX_STORE, 'readwrite');
        tx.objectStore(CHAT_OUTBOX_STORE).put(item);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  emitOutboxUpdated(Array.from(memoryOutboxByMsgId.values()));
}

export async function getChatOutboxItems(): Promise<ChatOutboxRecord[]> {
  const db = await openOutboxDb();
  if (db) {
    const dbItems = await new Promise<ChatOutboxRecord[] | null>((resolve) => {
      try {
        const tx = db.transaction(CHAT_OUTBOX_STORE, 'readonly');
        const req = tx.objectStore(CHAT_OUTBOX_STORE).getAll();
        req.onsuccess = () => {
          resolve(Array.isArray(req.result) ? (req.result as ChatOutboxRecord[]) : []);
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (dbItems) {
      for (const item of dbItems) {
        if (!memoryOutboxByMsgId.has(item.msgId)) {
          memoryOutboxByMsgId.set(item.msgId, item);
        }
      }
    }
  }
  return Array.from(memoryOutboxByMsgId.values()).sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
}

export async function removeChatOutboxItem(
  msgId: string,
  options?: { preserveObjectUrl?: boolean }
): Promise<void> {
  memoryOutboxByMsgId.delete(msgId);
  pendingMediaByMsgId.delete(msgId);
  if (!options?.preserveObjectUrl) {
    revokeObjectUrlForMsg(msgId);
  }
  const db = await openOutboxDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(CHAT_OUTBOX_STORE, 'readwrite');
        tx.objectStore(CHAT_OUTBOX_STORE).delete(msgId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  emitOutboxUpdated(Array.from(memoryOutboxByMsgId.values()));
}

export async function getPendingChatOutboxCount(): Promise<number> {
  const items = await getChatOutboxItems();
  return items.length;
}

export async function clearChatOutbox(): Promise<void> {
  memoryOutboxByMsgId.clear();
  pendingMediaByMsgId.clear();
  pendingMediaByObjectUrl.clear();
  for (const url of objectUrlByMsgId.values()) {
    safeRevokeObjectUrl(url);
  }
  objectUrlByMsgId.clear();
  clearSignedUrlCache();
  const db = await openOutboxDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(CHAT_OUTBOX_STORE, 'readwrite');
        tx.objectStore(CHAT_OUTBOX_STORE).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  emitOutboxUpdated([]);
}

/**
 * Permite testar/resetar caches do outbox em memória (uso exclusivo em testes unitários).
 */
export function _resetChatOutboxRuntimeForTests(): void {
  memoryOutboxByMsgId.clear();
  pendingMediaByMsgId.clear();
  pendingMediaByObjectUrl.clear();
  for (const url of objectUrlByMsgId.values()) {
    safeRevokeObjectUrl(url);
  }
  objectUrlByMsgId.clear();
  for (const entry of pendingDeletesByMsgId.values()) {
    if (entry.timer) clearTimeout(entry.timer);
  }
  pendingDeletesByMsgId.clear();
  outboxDbPromise = null;
  outboxIdbBlocked = false;
  drainOutboxPromise = null;
}

function buildMessagePreview(
  contentType: ChatMessageContentType,
  body: string,
  mediaMeta?: ChatMediaMeta
): string {
  if (contentType === 'audio') return 'Mensagem de voz';
  if (contentType === 'image') return 'Fotografia';
  if (contentType === 'document') return mediaMeta?.fileName || 'Documento';
  return body.slice(0, 120);
}

function updateLocalMessageConfirmation(confirmedMsg: ChatMessageRecord): void {
  revokeObjectUrlForMsg(confirmedMsg.id, confirmedMsg.mediaUrl);
  const existing = getCachedMessagesForConversation(confirmedMsg.conversationId);
  const idx = existing.findIndex((m) => m.id === confirmedMsg.id);
  const nextList =
    idx >= 0
      ? existing.map((m, i) => (i === idx ? confirmedMsg : m))
      : [...existing, confirmedMsg];
  saveMessagesLocally(confirmedMsg.conversationId, nextList);

  const preview = buildMessagePreview(
    confirmedMsg.contentType,
    confirmedMsg.body,
    confirmedMsg.mediaMeta
  );
  broadcastLocalChatEvent({ type: 'message', message: confirmedMsg, preview });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(CHAT_REALTIME_MESSAGE_EVENT, { detail: { message: confirmedMsg } })
    );
  }
}

async function uploadPendingAttachmentBlob(
  item: ChatOutboxRecord
): Promise<{ mediaUrl: string; mediaMeta: ChatMediaMeta } | null> {
  const att = item.attachment;
  if (!att?.blob) {
    return item.mediaUrl && !item.mediaUrl.startsWith('blob:')
      ? { mediaUrl: item.mediaUrl, mediaMeta: item.mediaMeta || {} }
      : null;
  }

  const client = isSupabaseConfigured() ? getSupabaseClient() : null;
  if (!client || isNavigatorOffline()) return null;

  const validation = validateUploadFileStrict({
    file: att.blob,
    fileName: att.fileName,
    kind: att.kind,
    maxBytes: CHAT_MAX_MEDIA_BYTES,
  });
  if (!validation.ok) return null;

  const safeName = (att.fileName || `media-${Date.now()}.${validation.extension || 'bin'}`)
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 80);
  const storagePath = `${item.conversationId}/${Date.now()}_${safeName}`.replace(/^\/+/, '');
  const mediaMeta: ChatMediaMeta = {
    ...(item.mediaMeta || {}),
    fileName: att.fileName,
    fileSize: att.blob.size,
    mimeType: validation.mimeType,
    storagePath,
    storageBucket: CHAT_MEDIA_BUCKET,
    ...(typeof att.durationSec === 'number' ? { durationSec: att.durationSec } : {}),
  };

  try {
    const { error } = await client.storage.from(CHAT_MEDIA_BUCKET).upload(storagePath, att.blob, {
      contentType: validation.mimeType,
      upsert: false,
    });
    if (error) return null;
    const signedUrl = await resolveSignedStorageUrl(client, CHAT_MEDIA_BUCKET, storagePath);
    if (!signedUrl) return null;
    return { mediaUrl: signedUrl, mediaMeta };
  } catch {
    return null;
  }
}

const MAX_CHAT_OUTBOX_ATTEMPTS = 6;
const STALE_CHAT_OUTBOX_AGE_MS = 24 * 60 * 60 * 1000; // 24h

function isDuplicateKeyChatError(err: any): boolean {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return code === '23505' || msg.includes('duplicate key') || msg.includes('already exists');
}

function isPermanentChatOutboxError(err: any): boolean {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === '22P02' ||
    code === '23514' ||
    code === '23502' ||
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('invalid input syntax') ||
    msg.includes('violates check constraint') ||
    msg.includes('could not find the')
  );
}

async function ensureConversationRowForOutboxItem(
  item: ChatOutboxRecord,
  client: ReturnType<typeof getSupabaseClient>,
  useRelay: boolean
): Promise<void> {
  if (item.conversation.type === 'support') {
    await ensureSupportConversationInDb(item.actor, item.conversation);
    return;
  }
  if (item.conversation.type === 'broadcast') {
    await ensureBroadcastConversationInDb(item.actor, item.conversation);
    return;
  }
  // Ensure direct conversation row exists so FK `chat_messages.conversation_id -> chat_conversations.id` never fails
  const convRow = {
    id: item.conversationId,
    type: 'direct',
    school_id: item.conversation.schoolId || item.actor.schoolId || null,
    initiated_by_dme: Boolean(item.conversation.initiatedByDme),
    title: item.conversation.title || item.actor.name || 'Conversa',
    status: item.conversation.status || 'open',
    created_by: item.conversation.createdBy || item.senderId,
    last_message_at: item.createdAt,
  };
  try {
    if (useRelay || !client) {
      await relaySupabaseRawWrite({
        table: 'chat_conversations',
        mode: 'upsert',
        id: item.conversationId,
        row: convRow,
        ignoreDuplicates: true,
      });
    } else {
      const { error } = await client
        .from('chat_conversations')
        .upsert(convRow, { onConflict: 'id', ignoreDuplicates: true });
      if (error && isAnonOrJwtAuthError(error)) {
        await relaySupabaseRawWrite({
          table: 'chat_conversations',
          mode: 'upsert',
          id: item.conversationId,
          row: convRow,
          ignoreDuplicates: true,
        });
      }
    }
  } catch {
    // Best-effort parent creation; message upsert will report any residual issue
  }
}

export async function drainChatOutbox(options?: {
  onDrainItem?: (item: ChatOutboxRecord) => Promise<{ ok: boolean; mediaUrl?: string | null }>;
}): Promise<{ sentCount: number; remainingCount: number }> {
  if (drainOutboxPromise) return drainOutboxPromise;

  drainOutboxPromise = (async () => {
    const items = await getChatOutboxItems();
    if (items.length === 0) return { sentCount: 0, remainingCount: 0 };
    if (isNavigatorOffline()) {
      return { sentCount: 0, remainingCount: items.length };
    }

    let sentCount = 0;
    const blockedConvs = new Set<string>();
    const nowMs = Date.now();

    for (const item of items) {
      if (isNavigatorOffline()) break;
      if (pendingDeletesByMsgId.has(item.msgId)) continue;
      if (blockedConvs.has(item.conversationId)) continue;

      // Auto-evict stale/poisoned outbox entries that already exhausted retries or are older than 24h with failures
      const createdMs = Date.parse(item.createdAt || '') || nowMs;
      const isStalePoisoned =
        !options?.onDrainItem &&
        ((item.attempts >= MAX_CHAT_OUTBOX_ATTEMPTS) ||
          (item.attempts >= 3 && nowMs - createdMs > STALE_CHAT_OUTBOX_AGE_MS));
      if (isStalePoisoned) {
        await removeChatOutboxItem(item.msgId);
        updateLocalMessageConfirmation({
          id: item.msgId,
          conversationId: item.conversationId,
          senderId: item.senderId,
          senderName: item.actor.name,
          senderRole: resolveActorRoleSnapshot(item.actor),
          replyToId: item.replyToId || null,
          contentType: item.contentType,
          body: item.body,
          mediaUrl: item.mediaUrl?.startsWith('blob:') ? null : item.mediaUrl ?? null,
          mediaMeta: item.mediaMeta || {},
          reactions: {},
          readAt: null,
          createdAt: item.createdAt,
          pending: false,
        });
        continue;
      }

      if (options?.onDrainItem) {
        try {
          const customRes = await options.onDrainItem(item);
          if (!customRes.ok) {
            await enqueueChatOutboxItem({ ...item, attempts: item.attempts + 1 });
            blockedConvs.add(item.conversationId);
            continue;
          }
          const finalUrl = customRes.mediaUrl ?? item.mediaUrl ?? null;
          await removeChatOutboxItem(item.msgId);
          updateLocalMessageConfirmation({
            id: item.msgId,
            conversationId: item.conversationId,
            senderId: item.senderId,
            senderName: item.actor.name,
            senderRole: resolveActorRoleSnapshot(item.actor),
            replyToId: item.replyToId || null,
            contentType: item.contentType,
            body: item.body,
            mediaUrl: finalUrl,
            mediaMeta: item.mediaMeta || {},
            reactions: {},
            readAt: null,
            createdAt: item.createdAt,
            pending: false,
          });
          sentCount += 1;
          continue;
        } catch (err) {
          await enqueueChatOutboxItem({
            ...item,
            attempts: item.attempts + 1,
            lastError: err instanceof Error ? err.message : 'Falha de reenvio',
          });
          blockedConvs.add(item.conversationId);
          continue;
        }
      }

      await ensureRelaySessionIfExpress(2000);
      const client = isSupabaseConfigured() ? getSupabaseClient() : null;
      const useRelay = shouldRelayViaSigreServer();
      if ((!client && !useRelay) || (!useRelay && isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession())) break;

      try {
        let finalMediaUrl = item.mediaUrl ?? null;
        let finalMediaMeta = item.mediaMeta || {};

        if (item.attachment?.blob || (finalMediaUrl && finalMediaUrl.startsWith('blob:'))) {
          const hasRecoverableBlob = Boolean(
            item.attachment?.blob ||
              pendingMediaByMsgId.get(item.msgId)?.blob ||
              (finalMediaUrl ? pendingMediaByObjectUrl.get(finalMediaUrl)?.blob : null)
          );
          if (!hasRecoverableBlob) {
            // Dead blob: URL from an earlier page session — cannot be uploaded again
            if (!item.body || !item.body.trim()) {
              await removeChatOutboxItem(item.msgId);
              continue;
            }
            finalMediaUrl = null;
          } else {
            const uploaded = await uploadPendingAttachmentBlob(item);
            if (!uploaded) {
              const nextAttempts = item.attempts + 1;
              if (nextAttempts >= MAX_CHAT_OUTBOX_ATTEMPTS) {
                await removeChatOutboxItem(item.msgId);
                continue;
              }
              await enqueueChatOutboxItem({
                ...item,
                attempts: nextAttempts,
                lastError: 'Upload pendente de rede',
              });
              blockedConvs.add(item.conversationId);
              continue;
            }
            finalMediaUrl = uploaded.mediaUrl;
            finalMediaMeta = uploaded.mediaMeta;
          }
        }

        await ensureConversationRowForOutboxItem(item, client, useRelay);

        const msgRow = {
          id: item.msgId,
          conversation_id: item.conversationId,
          sender_id: item.senderId,
          sender_name: item.actor.name,
          sender_role: resolveActorRoleSnapshot(item.actor),
          reply_to_id: item.replyToId || null,
          content_type: item.contentType,
          body: item.body,
          media_url: buildPersistedChatMediaUrl(finalMediaUrl, finalMediaMeta),
          media_meta: finalMediaMeta,
          reactions: {},
          created_at: item.createdAt,
        };
        let error: any = null;
        if (useRelay || !client) {
          error = (await relaySupabaseRawWrite({ table: 'chat_messages', mode: 'upsert', id: item.msgId, row: msgRow })).error;
        } else {
          error = (await client.from('chat_messages').upsert(msgRow, { onConflict: 'id' })).error;
          if (error && isAnonOrJwtAuthError(error)) {
            error = (await relaySupabaseRawWrite({ table: 'chat_messages', mode: 'upsert', id: item.msgId, row: msgRow })).error;
          }
        }

        if (error && !isDuplicateKeyChatError(error)) {
          noteRemoteChatFailure(error);
          const nextAttempts = item.attempts + 1;
          const permanent = isPermanentChatOutboxError(error);
          if (nextAttempts >= MAX_CHAT_OUTBOX_ATTEMPTS || (permanent && nextAttempts >= 2)) {
            // Stop poisoning the outbox forever; unblocks subsequent valid messages
            await removeChatOutboxItem(item.msgId);
            updateLocalMessageConfirmation({
              id: item.msgId,
              conversationId: item.conversationId,
              senderId: item.senderId,
              senderName: item.actor.name,
              senderRole: resolveActorRoleSnapshot(item.actor),
              replyToId: item.replyToId || null,
              contentType: item.contentType,
              body: item.body,
              mediaUrl: finalMediaUrl,
              mediaMeta: finalMediaMeta,
              reactions: {},
              readAt: null,
              createdAt: item.createdAt,
              pending: false,
            });
            continue;
          }
          await enqueueChatOutboxItem({
            ...item,
            attempts: nextAttempts,
            lastError: error.message,
          });
          if (!permanent) {
            blockedConvs.add(item.conversationId);
          }
          continue;
        }

        noteRemoteChatSuccess();
        await removeChatOutboxItem(item.msgId);
        updateLocalMessageConfirmation({
          id: item.msgId,
          conversationId: item.conversationId,
          senderId: item.senderId,
          senderName: item.actor.name,
          senderRole: resolveActorRoleSnapshot(item.actor),
          replyToId: item.replyToId || null,
          contentType: item.contentType,
          body: item.body,
          mediaUrl: finalMediaUrl,
          mediaMeta: finalMediaMeta,
          reactions: {},
          readAt: null,
          createdAt: item.createdAt,
          pending: false,
        });
        sentCount += 1;
      } catch (err) {
        noteRemoteChatFailure(err);
        const nextAttempts = item.attempts + 1;
        if (nextAttempts >= MAX_CHAT_OUTBOX_ATTEMPTS) {
          await removeChatOutboxItem(item.msgId);
          continue;
        }
        await enqueueChatOutboxItem({
          ...item,
          attempts: nextAttempts,
          lastError: err instanceof Error ? err.message : 'Falha de rede',
        });
        blockedConvs.add(item.conversationId);
      }
    }

    const remaining = await getChatOutboxItems();
    return { sentCount, remainingCount: remaining.length };
  })().finally(() => {
    drainOutboxPromise = null;
  });

  return drainOutboxPromise;
}

export function ensureChatOutboxAutoDrain(): void {
  if (typeof window === 'undefined' || onlineAutoDrainListenerAttached) return;
  onlineAutoDrainListenerAttached = true;
  const triggerDrain = () => {
    resetRemoteChatBackoff();
    void drainChatOutbox();
  };
  window.addEventListener('online', triggerDrain);
  window.addEventListener('sigre-network-reconnected', triggerDrain);
  window.addEventListener('sigre-supabase-ready', triggerDrain);
  window.addEventListener('pagehide', () => {
    // Garante que eliminações pendentes além do ciclo de Undo são executadas ao fechar a aba
    for (const [msgId, entry] of pendingDeletesByMsgId.entries()) {
      if (entry.timer) clearTimeout(entry.timer);
      pendingDeletesByMsgId.delete(msgId);
      void commitRemoteChatDelete(msgId, entry.actorId);
    }
  });
  if (!isNavigatorOffline()) {
    window.setTimeout(() => {
      if (!isNavigatorOffline()) {
        void drainChatOutbox();
      }
    }, 1200);
  }
}

ensureChatOutboxAutoDrain();

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:([^;]+);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binary = atob(base64 || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

/**
 * Valida, comprime (no caso de fotos) e faz upload seguro de áudio, foto ou documento
 * para o bucket `chat-media` do Supabase Storage (limite rigoroso de 10 MB).
 * Em modo offline ou falha de rede, mantém o `Blob` original em memória/IndexedDB (`sigre_chat_outbox`),
 * devolvendo `{ mediaUrl, mediaMeta, pending: true, pendingBlob }` para reprodução local imediata
 * e reenvio automático assim que a ligação regressar.
 */
export async function uploadChatMedia(params: {
  file: File | Blob;
  kind: 'audio' | 'image' | 'document';
  conversationId: string;
  senderId: string;
  msgId?: string;
  fileName?: string;
  durationSec?: number;
  quality?: 'standard' | 'hd';
}): Promise<{ mediaUrl: string; mediaMeta: ChatMediaMeta; pending: boolean; pendingBlob?: Blob }> {
  const { kind, conversationId, senderId, msgId, durationSec, quality = 'standard' } = params;
  const originalFile = params.file;
  const rawName =
    params.fileName ||
    (originalFile instanceof File ? originalFile.name : '') ||
    (kind === 'audio' ? `audio-${Date.now()}.webm` : kind === 'image' ? `foto-${Date.now()}.jpg` : `doc-${Date.now()}.pdf`);

  if (originalFile.size > CHAT_MAX_MEDIA_BYTES) {
    throw new Error('O ficheiro ultrapassa o limite máximo de 10 MB.');
  }

  const initialValidation = validateUploadFileStrict({
    file: originalFile,
    fileName: rawName,
    kind,
    maxBytes: CHAT_MAX_MEDIA_BYTES,
  });
  if (!initialValidation.ok) {
    throw new Error(initialValidation.error || 'Formato de ficheiro inválido.');
  }

  let uploadBlob: Blob = originalFile;
  let mimeType = initialValidation.mimeType;
  let effectiveName = rawName;

  if (kind === 'image' && originalFile instanceof File) {
    const isHd = quality === 'hd';
    const compressedDataUrl = await compressImageFileToDataUrl(originalFile, {
      maxWidth: isHd ? 2048 : 1280,
      maxHeight: isHd ? 2048 : 1280,
      quality: isHd ? 0.9 : 0.78,
      maxBytes: isHd ? 1500 * 1024 : 420 * 1024,
      maxBase64Chars: isHd ? 2_100_000 : 600_000,
      mimeType: 'image/jpeg',
    });
    uploadBlob = dataUrlToBlob(compressedDataUrl);
    mimeType = 'image/jpeg';
    if (!/\.(jpg|jpeg)$/i.test(effectiveName)) {
      effectiveName = `${effectiveName.replace(/\.[^.]+$/, '')}.jpg`;
    }
  }

  const safeName = effectiveName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  const storagePath = `${conversationId}/${Date.now()}_${safeName}`.replace(/^\/+/, '');
  const mediaMeta: ChatMediaMeta = {
    fileName: effectiveName,
    fileSize: uploadBlob.size,
    mimeType: mimeType || 'application/octet-stream',
    storagePath,
    storageBucket: CHAT_MEDIA_BUCKET,
    ...(typeof durationSec === 'number' ? { durationSec } : {}),
  };

  const client = !isNavigatorOffline() && isSupabaseConfigured() ? getSupabaseClient() : null;
  if (client) {
    try {
      const { error } = await client.storage.from(CHAT_MEDIA_BUCKET).upload(storagePath, uploadBlob, {
        contentType: mediaMeta.mimeType,
        upsert: false,
      });
      if (!error) {
        const signedUrl = await resolveSignedStorageUrl(client, CHAT_MEDIA_BUCKET, storagePath);
        if (signedUrl) {
          return { mediaUrl: signedUrl, mediaMeta, pending: false };
        }
      }
    } catch {
      // Fallback persistente em sigre_chat_outbox com Object URL local
    }
  }

  const transientObjectUrl = msgId
    ? getOrCreateObjectUrlForMsg(msgId, uploadBlob)
    : createSafeObjectUrl(uploadBlob);
  const attachment: ChatOutboxMediaAttachment = {
    blob: uploadBlob,
    kind,
    fileName: rawName,
    mimeType: mediaMeta.mimeType || 'application/octet-stream',
    ...(typeof durationSec === 'number' ? { durationSec } : {}),
  };
  if (transientObjectUrl) {
    pendingMediaByObjectUrl.set(transientObjectUrl, attachment);
  }
  if (msgId) {
    pendingMediaByMsgId.set(msgId, attachment);
    await enqueueChatOutboxItem({
      msgId,
      conversationId,
      senderId,
      actor: { id: senderId, name: senderId },
      conversation: {
        id: conversationId,
        type: 'direct',
        initiatedByDme: false,
        title: '',
        status: 'open',
        lastMessageAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        participants: [],
        unreadCount: 0,
      },
      contentType: kind,
      body: kind === 'audio' ? 'Mensagem de voz' : rawName,
      mediaUrl: transientObjectUrl || null,
      mediaMeta,
      attachment,
      createdAt: new Date().toISOString(),
      attempts: 0,
    });
  }

  return {
    mediaUrl: transientObjectUrl,
    mediaMeta,
    pending: true,
    pendingBlob: uploadBlob,
  };
}

export async function sendInstitutionalMessage(params: {
  id?: string;
  actor: ChatActorProfile;
  conversation: ChatConversationRecord;
  contentType: ChatMessageContentType;
  body: string;
  replyToId?: string | null;
  mediaUrl?: string | null;
  mediaMeta?: ChatMediaMeta;
  pendingBlob?: Blob | null;
  mediaPending?: boolean;
}): Promise<ChatMessageRecord> {
  const {
    id,
    actor,
    conversation,
    contentType,
    body,
    replyToId,
    mediaUrl,
    mediaMeta,
    pendingBlob,
    mediaPending,
  } = params;

  const accessCtx: ChatConversationAccessContext = {
    id: conversation.id,
    type: conversation.type,
    initiatedByDme: conversation.initiatedByDme,
    schoolId: conversation.schoolId,
    status: conversation.status,
    otherParticipant: conversation.otherParticipant,
  };
  const perm = evaluateConversationReplyPermission(actor, accessCtx);
  if (!perm.allowed) {
    throw new Error(perm.blockedReason || 'Sem permissão para enviar mensagem nesta conversa.');
  }

  if (mediaUrl && !isSafeMediaUrl(mediaUrl)) {
    throw new Error('URL de anexo inválida ou não permitida.');
  }

  const trimmedBody = body.trim();
  if (contentType === 'text' && !trimmedBody) {
    throw new Error('Escreva uma mensagem antes de enviar.');
  }

  const offlineNow = isNavigatorOffline();
  if (!offlineNow) {
    if (conversation.type === 'support') {
      await ensureSupportConversationInDb(actor, conversation);
    } else if (conversation.type === 'broadcast') {
      await ensureBroadcastConversationInDb(actor, conversation);
    }
  }

  const now = new Date().toISOString();
  const msgId = id || `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const roleSnapshot = resolveActorRoleSnapshot(actor);

  const cachedAttachment =
    (mediaUrl ? pendingMediaByObjectUrl.get(mediaUrl) : undefined) ||
    pendingMediaByMsgId.get(msgId) ||
    (pendingBlob && (contentType === 'audio' || contentType === 'image' || contentType === 'document')
      ? {
          blob: pendingBlob,
          kind: contentType,
          fileName: mediaMeta?.fileName || `${contentType}-${Date.now()}`,
          mimeType: mediaMeta?.mimeType || pendingBlob.type || 'application/octet-stream',
          durationSec: mediaMeta?.durationSec,
        }
      : null);

  if (mediaUrl) {
    pendingMediaByObjectUrl.delete(mediaUrl);
  }

  const hasPendingMedia = Boolean(
    mediaPending || cachedAttachment || (mediaUrl && mediaUrl.startsWith('blob:'))
  );
  await ensureRelaySessionIfExpress(2000);
  const client = !offlineNow && canQueryRemoteChat() ? getSupabaseClient() : null;
  const useRelay = !offlineNow && canQueryRemoteChat() && shouldRelayViaSigreServer();
  const canSendRemote = Boolean(useRelay || (client && (!isSupabaseFirebaseJwtEnabled() || hasActiveSupabaseAuthSession())));
  let shouldQueueOffline = offlineNow || hasPendingMedia || (!canSendRemote && isSupabaseConfigured());

  let newMsg: ChatMessageRecord = {
    id: msgId,
    conversationId: conversation.id,
    senderId: actor.id,
    senderName: actor.name,
    senderRole: roleSnapshot,
    replyToId: replyToId || null,
    contentType,
    body: trimmedBody,
    mediaUrl: mediaUrl || null,
    mediaMeta: mediaMeta || {},
    reactions: {},
    readAt: null,
    createdAt: now,
    pending: shouldQueueOffline,
  };

  if (!shouldQueueOffline && (client || useRelay)) {
    try {
      const persistedMediaUrl = buildPersistedChatMediaUrl(newMsg.mediaUrl, newMsg.mediaMeta);
      const msgRow = {
        id: newMsg.id,
        conversation_id: newMsg.conversationId,
        sender_id: newMsg.senderId,
        sender_name: newMsg.senderName,
        sender_role: newMsg.senderRole,
        reply_to_id: newMsg.replyToId,
        content_type: newMsg.contentType,
        body: newMsg.body,
        media_url: persistedMediaUrl,
        media_meta: newMsg.mediaMeta,
        reactions: {},
        created_at: newMsg.createdAt,
      };
      let error: any = null;
      if (useRelay || !client) {
        error = (await relaySupabaseRawWrite({ table: 'chat_messages', mode: 'insert', id: newMsg.id, row: msgRow })).error;
      } else {
        error = (await client.from('chat_messages').insert(msgRow)).error;
        if (error && isAnonOrJwtAuthError(error)) {
          error = (await relaySupabaseRawWrite({ table: 'chat_messages', mode: 'insert', id: newMsg.id, row: msgRow })).error;
        }
      }
      if (error) {
        noteRemoteChatFailure(error);
        shouldQueueOffline = true;
        newMsg = { ...newMsg, pending: true };
      } else {
        noteRemoteChatSuccess();
      }
    } catch (err) {
      noteRemoteChatFailure(err);
      shouldQueueOffline = true;
      newMsg = { ...newMsg, pending: true };
    }
  }

  if (shouldQueueOffline) {
    if (newMsg.mediaUrl && newMsg.mediaUrl.startsWith('blob:')) {
      objectUrlByMsgId.set(newMsg.id, newMsg.mediaUrl);
    }
    await enqueueChatOutboxItem({
      msgId: newMsg.id,
      conversationId: conversation.id,
      senderId: actor.id,
      actor,
      conversation,
      contentType,
      body: trimmedBody,
      replyToId: replyToId || null,
      mediaUrl: newMsg.mediaUrl,
      mediaMeta: newMsg.mediaMeta,
      attachment: cachedAttachment,
      createdAt: now,
      attempts: 0,
    });
  }

  saveMessagesLocally(conversation.id, [newMsg]);

  const preview = buildMessagePreview(contentType, trimmedBody, mediaMeta);

  saveConversationsLocally([
    {
      ...conversation,
      lastMessagePreview: preview,
      lastMessageAt: now,
    },
  ]);

  broadcastLocalChatEvent({ type: 'message', message: newMsg, preview });

  return newMsg;
}

async function commitRemoteChatDelete(messageId: string, actorId: string): Promise<void> {
  await ensureRelaySessionIfExpress(2000);
  const client = !isNavigatorOffline() && canQueryRemoteChat() ? getSupabaseClient() : null;
  const useRelay = !isNavigatorOffline() && canQueryRemoteChat() && shouldRelayViaSigreServer();
  if ((!client && !useRelay) || (!useRelay && isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession())) return;
  try {
    let error: any = null;
    if (useRelay || !client) {
      error = (
        await relaySupabaseRawDelete({
          table: 'chat_messages',
          filters: [
            { col: 'id', value: messageId },
            { col: 'sender_id', value: actorId },
          ],
          recordTombstone: false,
        })
      ).error;
    } else {
      error = (await client.from('chat_messages').delete().eq('id', messageId).eq('sender_id', actorId)).error;
      if (error && isAnonOrJwtAuthError(error)) {
        error = (
          await relaySupabaseRawDelete({
            table: 'chat_messages',
            filters: [
              { col: 'id', value: messageId },
              { col: 'sender_id', value: actorId },
            ],
            recordTombstone: false,
          })
        ).error;
      }
    }
    if (error) {
      noteRemoteChatFailure(error);
    } else {
      noteRemoteChatSuccess();
    }
  } catch (err) {
    noteRemoteChatFailure(err);
  }
}

export async function deleteOwnChatMessage(params: {
  conversationId: string;
  messageId: string;
  actorId: string;
  deferRemoteMs?: number;
}): Promise<ChatMessageRecord[]> {
  const { conversationId, messageId, actorId, deferRemoteMs = 0 } = params;
  const current = getCachedMessagesForConversation(conversationId);
  const target = current.find((m) => m.id === messageId);
  if (target && target.senderId !== actorId) {
    throw new Error('Apenas pode eliminar as suas próprias mensagens.');
  }

  const outboxItems = await getChatOutboxItems();
  const stashedOutbox = outboxItems.find((i) => i.msgId === messageId) || null;

  const remaining = current.filter((m) => m.id !== messageId);
  memoryMessagesByConv.set(conversationId, remaining);
  void idbSet(IDB_SCOPE_MESSAGES, conversationId, remaining.map(sanitizeMessageForCache));

  await removeChatOutboxItem(messageId, { preserveObjectUrl: deferRemoteMs > 0 });
  broadcastLocalChatEvent({ type: 'message-delete', conversationId, messageId });

  const latest = remaining[remaining.length - 1];
  const allConvs = getAllCachedConversations();
  const nextConvs = allConvs.map((c) =>
    c.id === conversationId
      ? {
          ...c,
          lastMessagePreview: latest
            ? buildMessagePreview(latest.contentType, latest.body, latest.mediaMeta)
            : '',
          lastMessageAt: latest ? latest.createdAt : c.lastMessageAt,
        }
      : c
  );
  saveConversationsLocally(nextConvs);

  if (deferRemoteMs > 0) {
    const existingEntry = pendingDeletesByMsgId.get(messageId);
    if (existingEntry?.timer) clearTimeout(existingEntry.timer);
    const timer = setTimeout(() => {
      pendingDeletesByMsgId.delete(messageId);
      revokeObjectUrlForMsg(messageId);
      void commitRemoteChatDelete(messageId, actorId);
    }, deferRemoteMs);
    pendingDeletesByMsgId.set(messageId, {
      message: target || {
        id: messageId,
        conversationId,
        senderId: actorId,
        senderName: actorId,
        senderRole: 'professor',
        contentType: 'text',
        body: '',
        reactions: {},
        createdAt: new Date().toISOString(),
      },
      actorId,
      outboxItem: stashedOutbox,
      timer,
    });
  } else {
    revokeObjectUrlForMsg(messageId);
    await commitRemoteChatDelete(messageId, actorId);
  }

  return remaining;
}

export async function restoreDeletedChatMessage(params: {
  actor: ChatActorProfile;
  conversation: ChatConversationRecord;
  message: ChatMessageRecord;
}): Promise<ChatMessageRecord> {
  const { actor, conversation, message } = params;
  const pendingEntry = pendingDeletesByMsgId.get(message.id);
  const wasDeferredRemote = Boolean(pendingEntry);
  if (pendingEntry) {
    if (pendingEntry.timer) clearTimeout(pendingEntry.timer);
    pendingDeletesByMsgId.delete(message.id);
  }

  const offlineNow = isNavigatorOffline();
  const restored: ChatMessageRecord = {
    ...message,
    pending: offlineNow || Boolean(pendingEntry?.outboxItem) || Boolean(message.pending),
  };

  saveMessagesLocally(conversation.id, [restored]);
  const cachedSorted = getCachedMessagesForConversation(conversation.id);
  const latest = cachedSorted[cachedSorted.length - 1] || restored;
  const preview = buildMessagePreview(latest.contentType, latest.body, latest.mediaMeta);
  saveConversationsLocally([
    {
      ...conversation,
      lastMessagePreview: preview,
      lastMessageAt: latest.createdAt,
    },
  ]);
  broadcastLocalChatEvent({ type: 'message', message: restored, preview });

  if (pendingEntry?.outboxItem) {
    await enqueueChatOutboxItem(pendingEntry.outboxItem);
    return restored;
  }

  await ensureRelaySessionIfExpress(2000);
  const client = !offlineNow && canQueryRemoteChat() ? getSupabaseClient() : null;
  const useRelay = !offlineNow && canQueryRemoteChat() && shouldRelayViaSigreServer();
  if ((useRelay || (client && (!isSupabaseFirebaseJwtEnabled() || hasActiveSupabaseAuthSession()))) && !restored.pending && !wasDeferredRemote) {
    try {
      const persistedMediaUrl =
        restored.mediaUrl && restored.mediaUrl.startsWith('blob:') ? null : restored.mediaUrl;
      const msgRow = {
        id: restored.id,
        conversation_id: restored.conversationId,
        sender_id: restored.senderId,
        sender_name: restored.senderName,
        sender_role: restored.senderRole,
        reply_to_id: restored.replyToId || null,
        content_type: restored.contentType,
        body: restored.body,
        media_url: persistedMediaUrl,
        media_meta: restored.mediaMeta || {},
        reactions: restored.reactions || {},
        created_at: restored.createdAt,
      };
      let error: any = null;
      if (useRelay || !client) {
        error = (await relaySupabaseRawWrite({ table: 'chat_messages', mode: 'upsert', id: restored.id, row: msgRow })).error;
      } else {
        error = (await client.from('chat_messages').upsert(msgRow, { onConflict: 'id' })).error;
        if (error && isAnonOrJwtAuthError(error)) {
          error = (await relaySupabaseRawWrite({ table: 'chat_messages', mode: 'upsert', id: restored.id, row: msgRow })).error;
        }
      }
      if (error) {
        noteRemoteChatFailure(error);
      } else {
        noteRemoteChatSuccess();
      }
    } catch (err) {
      noteRemoteChatFailure(err);
    }
  } else if (offlineNow) {
    await enqueueChatOutboxItem({
      msgId: restored.id,
      conversationId: conversation.id,
      senderId: actor.id,
      actor,
      conversation,
      contentType: restored.contentType,
      body: restored.body,
      replyToId: restored.replyToId || null,
      mediaUrl: restored.mediaUrl,
      mediaMeta: restored.mediaMeta,
      attachment: null,
      createdAt: restored.createdAt,
      attempts: 0,
    });
  }

  return restored;
}

export async function toggleMessageReaction(params: {
  conversationId: string;
  messageId: string;
  userId: string;
  emoji: string;
}): Promise<Record<string, string>> {
  const { conversationId, messageId, userId, emoji } = params;
  const local = getCachedMessagesForConversation(conversationId);
  let nextReactions: Record<string, string> = {};

  const updated = local.map((m) => {
    if (m.id !== messageId) return m;
    const copy = { ...(m.reactions || {}) };
    if (copy[userId] === emoji) {
      delete copy[userId];
    } else {
      copy[userId] = emoji;
    }
    nextReactions = copy;
    return { ...m, reactions: copy };
  });

  saveMessagesLocally(conversationId, updated);
  broadcastLocalChatEvent({
    type: 'reaction',
    conversationId,
    messageId,
    reactions: nextReactions,
  });

  await ensureRelaySessionIfExpress(2000);
  const client = canQueryRemoteChat() ? getSupabaseClient() : null;
  const useRelay = canQueryRemoteChat() && shouldRelayViaSigreServer();
  if ((client || useRelay) && (useRelay || !isSupabaseFirebaseJwtEnabled() || hasActiveSupabaseAuthSession())) {
    try {
      const { error } =
        useRelay || !client
          ? await executeSupabaseRpc('sigre_chat_toggle_reaction', {
              p_message_id: messageId,
              p_emoji: emoji,
            })
          : await client.rpc('sigre_chat_toggle_reaction', {
              p_message_id: messageId,
              p_emoji: emoji,
            });
      if (error) {
        const errCode = String((error as any)?.code || '');
        const errMsg = String(error.message || '').toLowerCase();
        const isMissingRpc =
          errCode === 'PGRST202' ||
          errCode === '42883' ||
          errMsg.includes('could not find the function');
        if (isMissingTableError(error) || !isMissingRpc) {
          noteRemoteChatFailure(error);
        } else {
          // Fallback direct update ONLY when RPC truly does not exist in schema
          if (useRelay || !client) {
            await relaySupabaseRawWrite({
              table: 'chat_messages',
              mode: 'update',
              id: messageId,
              row: { id: messageId, reactions: nextReactions, updated_at: new Date().toISOString() },
            });
          } else {
            await client
              .from('chat_messages')
              .update({ reactions: nextReactions, updated_at: new Date().toISOString() })
              .eq('id', messageId);
          }
        }
      } else {
        noteRemoteChatSuccess();
      }
    } catch (err) {
      noteRemoteChatFailure(err);
    }
  }

  return nextReactions;
}

export async function markConversationAsRead(
  conversationId: string,
  userId: string
): Promise<void> {
  const all = getAllCachedConversations();
  const next = all.map((c) =>
    c.id === conversationId
      ? {
          ...c,
          unreadCount: 0,
          participants: (c.participants || []).map((p) =>
            p.userId === userId
              ? { ...p, unreadCount: 0, lastReadAt: new Date().toISOString() }
              : p
          ),
        }
      : c
  );
  saveConversationsLocally(next);
  emitUnreadCount(next);

  await ensureRelaySessionIfExpress(2000);
  const client = canQueryRemoteChat() ? getSupabaseClient() : null;
  const useRelay = canQueryRemoteChat() && shouldRelayViaSigreServer();
  if ((client || useRelay) && (useRelay || !isSupabaseFirebaseJwtEnabled() || hasActiveSupabaseAuthSession())) {
    try {
      const { error } =
        useRelay || !client
          ? await executeSupabaseRpc('sigre_chat_mark_conversation_read', {
              p_conversation_id: conversationId,
            })
          : await client.rpc('sigre_chat_mark_conversation_read', {
              p_conversation_id: conversationId,
            });
      if (error) {
        noteRemoteChatFailure(error);
      } else {
        noteRemoteChatSuccess();
      }
    } catch (err) {
      noteRemoteChatFailure(err);
    }
  }
}

export async function toggleSupportConversationStatus(
  conversationId: string,
  nextStatus: 'open' | 'resolved'
): Promise<void> {
  const all = getAllCachedConversations();
  const updated = all.map((c) => (c.id === conversationId ? { ...c, status: nextStatus } : c));
  saveConversationsLocally(updated);

  await ensureRelaySessionIfExpress(2000);
  const client = canQueryRemoteChat() ? getSupabaseClient() : null;
  const useRelay = canQueryRemoteChat() && shouldRelayViaSigreServer();
  if ((client || useRelay) && (useRelay || !isSupabaseFirebaseJwtEnabled() || hasActiveSupabaseAuthSession())) {
    try {
      const patch = { id: conversationId, status: nextStatus, updated_at: new Date().toISOString() };
      let error: any = null;
      if (useRelay || !client) {
        error = (await relaySupabaseRawWrite({ table: 'chat_conversations', mode: 'update', id: conversationId, row: patch })).error;
      } else {
        error = (
          await client
            .from('chat_conversations')
            .update({ status: nextStatus, updated_at: patch.updated_at })
            .eq('id', conversationId)
        ).error;
        if (error && isAnonOrJwtAuthError(error)) {
          error = (await relaySupabaseRawWrite({ table: 'chat_conversations', mode: 'update', id: conversationId, row: patch })).error;
        }
      }
      if (error) {
        noteRemoteChatFailure(error);
      } else {
        noteRemoteChatSuccess();
      }
    } catch (err) {
      noteRemoteChatFailure(err);
    }
  }
}

// ============================================================================
// NOTAS RÁPIDAS 24H (ESTILO MESSENGER)
// ============================================================================
function saveNotesLocally(notes: ChatNoteRecord[]): void {
  memoryNotesList = notes;
  void idbSet(IDB_SCOPE_NOTES, 'all', notes);
}

export function getCachedActiveNotes(actor: ChatActorProfile): ChatNoteRecord[] {
  const now = Date.now();
  if (memoryNotesList.length === 0) {
    const idbSync = idbGetSync<ChatNoteRecord[]>(
      buildIdbKey(IDB_SCOPE_NOTES, 'all'),
      CHAT_IDB_MAX_AGE_MS
    );
    if (Array.isArray(idbSync)) memoryNotesList = idbSync;
  }
  return memoryNotesList
    .filter((n) => new Date(n.expiresAt).getTime() > now)
    .filter((n) =>
      canViewUserQuickNote(actor, {
        id: n.userId,
        schoolId: n.schoolId || undefined,
        roleSnapshot: n.authorRole,
      })
    )
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function fetchActiveChatNotes(actor: ChatActorProfile): Promise<ChatNoteRecord[]> {
  if (memoryNotesList.length === 0) {
    const idbNotes = await idbGet<ChatNoteRecord[]>(
      buildIdbKey(IDB_SCOPE_NOTES, 'all'),
      CHAT_IDB_MAX_AGE_MS
    );
    if (Array.isArray(idbNotes)) memoryNotesList = idbNotes;
  }

  const local = getCachedActiveNotes(actor);
  await ensureRelaySessionIfExpress(2000);
  const client = canQueryRemoteChat() ? getSupabaseClient() : null;
  const useRelay = canQueryRemoteChat() && shouldRelayViaSigreServer();
  if ((!client && !useRelay) || (!useRelay && isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession())) return local;

  try {
    let data: any[] | null = null;
    let error: any = null;
    const nowIso = new Date().toISOString();
    if (useRelay || !client) {
      const res = await relaySupabaseRawQuery<any[]>({
        table: 'chat_notes',
        select: '*',
        filters: [{ col: 'expires_at', op: 'gt', value: nowIso }],
        order: [{ col: 'created_at', ascending: false }],
        limit: 40,
      });
      data = Array.isArray(res.data) ? res.data : null;
      error = res.error;
    } else {
      const res = await client
        .from('chat_notes')
        .select('*')
        .gt('expires_at', nowIso)
        .order('created_at', { ascending: false })
        .limit(40);
      data = res.data;
      error = res.error;
      if (error && isAnonOrJwtAuthError(error)) {
        const r2 = await relaySupabaseRawQuery<any[]>({
          table: 'chat_notes',
          select: '*',
          filters: [{ col: 'expires_at', op: 'gt', value: nowIso }],
          order: [{ col: 'created_at', ascending: false }],
          limit: 40,
        });
        data = Array.isArray(r2.data) ? r2.data : null;
        error = r2.error;
      }
    }

    if (error) {
      noteRemoteChatFailure(error);
      return local;
    }

    noteRemoteChatSuccess();
    const remote = (data || []).map(mapSupabaseNoteRow);
    const byUser = new Map<string, ChatNoteRecord>();
    for (const n of [...local, ...remote]) {
      const prev = byUser.get(n.userId);
      if (!prev || new Date(n.createdAt).getTime() >= new Date(prev.createdAt).getTime()) {
        byUser.set(n.userId, n);
      }
    }
    const merged = Array.from(byUser.values());
    saveNotesLocally(merged);

    return merged
      .filter((n) => new Date(n.expiresAt).getTime() > Date.now())
      .filter((n) =>
        canViewUserQuickNote(actor, {
          id: n.userId,
          schoolId: n.schoolId || undefined,
          roleSnapshot: n.authorRole,
        })
      )
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch (err) {
    noteRemoteChatFailure(err);
    return local;
  }
}

export async function publishChatNote(
  actor: ChatActorProfile,
  rawText: string
): Promise<ChatNoteRecord> {
  const text = rawText.trim().slice(0, CHAT_MAX_NOTE_CHARS);
  if (!text) {
    throw new Error('Escreva uma nota curta (máximo 60 caracteres).');
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
  const note: ChatNoteRecord = {
    id: `note-${actor.id}-${Date.now()}`,
    userId: actor.id,
    schoolId: actor.schoolId || null,
    authorName: actor.name,
    authorRole: resolveActorRoleSnapshot(actor),
    avatarUrl: actor.avatarUrl || null,
    text,
    expiresAt,
    createdAt: now.toISOString(),
  };

  const existing = memoryNotesList.filter((n) => n.userId !== actor.id);
  saveNotesLocally([note, ...existing]);
  broadcastLocalChatEvent({ type: 'note', note });

  await ensureRelaySessionIfExpress(2000);
  const client = canQueryRemoteChat() ? getSupabaseClient() : null;
  const useRelay = canQueryRemoteChat() && shouldRelayViaSigreServer();
  if ((client || useRelay) && (useRelay || !isSupabaseFirebaseJwtEnabled() || hasActiveSupabaseAuthSession())) {
    try {
      const noteRow = {
        id: note.id,
        user_id: note.userId,
        school_id: note.schoolId,
        author_name: note.authorName,
        author_role: note.authorRole,
        avatar_url: note.avatarUrl,
        text: note.text,
        expires_at: note.expiresAt,
        created_at: note.createdAt,
      };
      let error: any = null;
      if (useRelay || !client) {
        await relaySupabaseRawDelete({ table: 'chat_notes', filters: [{ col: 'user_id', value: actor.id }], recordTombstone: false });
        error = (await relaySupabaseRawWrite({ table: 'chat_notes', mode: 'insert', id: note.id, row: noteRow })).error;
      } else {
        await client.from('chat_notes').delete().eq('user_id', actor.id);
        error = (await client.from('chat_notes').insert(noteRow)).error;
        if (error && isAnonOrJwtAuthError(error)) {
          await relaySupabaseRawDelete({ table: 'chat_notes', filters: [{ col: 'user_id', value: actor.id }], recordTombstone: false });
          error = (await relaySupabaseRawWrite({ table: 'chat_notes', mode: 'insert', id: note.id, row: noteRow })).error;
        }
      }
      if (error) {
        noteRemoteChatFailure(error);
      } else {
        noteRemoteChatSuccess();
      }
    } catch (err) {
      noteRemoteChatFailure(err);
    }
  }

  return note;
}

export async function clearOwnChatNote(userId: string): Promise<void> {
  const remaining = memoryNotesList.filter((n) => n.userId !== userId);
  saveNotesLocally(remaining);
  broadcastLocalChatEvent({ type: 'note-delete', userId });

  await ensureRelaySessionIfExpress(2000);
  const client = canQueryRemoteChat() ? getSupabaseClient() : null;
  const useRelay = canQueryRemoteChat() && shouldRelayViaSigreServer();
  if ((client || useRelay) && (useRelay || !isSupabaseFirebaseJwtEnabled() || hasActiveSupabaseAuthSession())) {
    try {
      let error: any = null;
      if (useRelay || !client) {
        error = (await relaySupabaseRawDelete({ table: 'chat_notes', filters: [{ col: 'user_id', value: userId }], recordTombstone: false })).error;
      } else {
        error = (await client.from('chat_notes').delete().eq('user_id', userId)).error;
        if (error && isAnonOrJwtAuthError(error)) {
          error = (await relaySupabaseRawDelete({ table: 'chat_notes', filters: [{ col: 'user_id', value: userId }], recordTombstone: false })).error;
        }
      }
      if (error) {
        noteRemoteChatFailure(error);
      } else {
        noteRemoteChatSuccess();
      }
    } catch (err) {
      noteRemoteChatFailure(err);
    }
  }
}

// ============================================================================
// REALTIME SUBSCRIPTIONS (SUPABASE POSTGRES_CHANGES + BROADCASTCHANNEL)
// ============================================================================
const LOCAL_BC_NAME = 'sigre-inst-chat-bus-v1';

function broadcastLocalChatEvent(payload: any): void {
  try {
    if (typeof BroadcastChannel === 'undefined') return;
    const bc = new BroadcastChannel(LOCAL_BC_NAME);
    bc.postMessage(payload);
    bc.close();
  } catch {
    // ignore
  }
}

export interface ChatRealtimeHandlers {
  onMessageUpsert: (msg: ChatMessageRecord) => void;
  onConversationChange: () => void;
  onNoteChange: () => void;
  onIncomingCallSignal?: (signal: ChatCallSignalPayload) => void;
  onConnectionStatus?: (connected: boolean) => void;
}

export function subscribeInstitutionalChatRealtime(
  actor: ChatActorProfile,
  handlers: ChatRealtimeHandlers
): {
  sendCallSignal: (signal: ChatCallSignalPayload) => Promise<void>;
  unsubscribe: () => void;
} {
  ensureChatOutboxAutoDrain();
  let bc: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(LOCAL_BC_NAME);
      bc.onmessage = (evt) => {
        const data = evt.data;
        if (!data) return;
        if (data.type === 'message' && data.message) {
          handlers.onMessageUpsert(data.message);
          handlers.onConversationChange();
        } else if (data.type === 'message-delete' && data.conversationId && data.messageId) {
          const remaining = getCachedMessagesForConversation(data.conversationId).filter(
            (m) => m.id !== data.messageId
          );
          memoryMessagesByConv.set(data.conversationId, remaining);
          handlers.onConversationChange();
        } else if (data.type === 'reaction') {
          handlers.onConversationChange();
        } else if (data.type === 'note' || data.type === 'note-delete') {
          handlers.onNoteChange();
        } else if (data.type === 'call-signal' && data.signal) {
          const sig = data.signal as ChatCallSignalPayload;
          if (sig.toUserId === actor.id || sig.fromUserId === actor.id) {
            handlers.onIncomingCallSignal?.(sig);
          }
        }
      };
    }
  } catch {
    bc = null;
  }

  let dbChannel: RealtimeChannel | null = null;
  let callChannel: RealtimeChannel | null = null;
  const client = isSupabaseConfigured() ? getSupabaseClient() : null;

  if (client) {
    if (canQueryRemoteChat() && (!isSupabaseFirebaseJwtEnabled() || hasActiveSupabaseAuthSession())) {
      dbChannel = client
        .channel(`sigre-inst-chat-db-${actor.id}-${Math.random().toString(36).slice(2, 6)}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'chat_messages' },
          (payload) => {
            if (payload.new && typeof payload.new === 'object') {
              const mapped = mapSupabaseMessageRow(payload.new);
              void hydrateChatMessagesSignedUrls([mapped], client).then(([hydrated]) => {
                const finalMsg = hydrated || mapped;
                saveMessagesLocally(finalMsg.conversationId, [finalMsg]);
                handlers.onMessageUpsert(finalMsg);
                handlers.onConversationChange();
              });
            }
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'chat_conversations' },
          () => handlers.onConversationChange()
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'chat_notes' },
          () => handlers.onNoteChange()
        )
        .subscribe((status) => {
          const connected = status === 'SUBSCRIBED';
          handlers.onConnectionStatus?.(connected);
          if (connected) {
            resetRemoteChatBackoff();
            void drainChatOutbox();
          }
        });
    }

    callChannel = client
      .channel(CALL_SIGNAL_CHANNEL, {
        config: { broadcast: { self: false } },
      })
      .on('broadcast', { event: 'signal' }, ({ payload }) => {
        const sig = payload as ChatCallSignalPayload | undefined;
        if (!sig) return;
        if (sig.toUserId === actor.id) {
          handlers.onIncomingCallSignal?.(sig);
        }
      })
      .subscribe();
  } else {
    handlers.onConnectionStatus?.(false);
  }

  const sendCallSignal = async (signal: ChatCallSignalPayload): Promise<void> => {
    broadcastLocalChatEvent({ type: 'call-signal', signal });
    if (callChannel) {
      await callChannel.send({
        type: 'broadcast',
        event: 'signal',
        payload: signal,
      });
    }
  };

  return {
    sendCallSignal,
    unsubscribe: () => {
      if (bc) {
        try {
          bc.close();
        } catch {
          // ignore
        }
      }
      if (client && dbChannel) {
        void client.removeChannel(dbChannel);
      }
      if (client && callChannel) {
        void client.removeChannel(callChannel);
      }
    },
  };
}

export function assertCanStartCall(
  actor: ChatActorProfile,
  conversation: ChatConversationRecord
): void {
  const allowed = canInitiateCall(actor, {
    id: conversation.id,
    type: conversation.type,
    initiatedByDme: conversation.initiatedByDme,
    schoolId: conversation.schoolId,
    status: conversation.status,
    otherParticipant: conversation.otherParticipant,
  });
  if (!allowed) {
    throw new Error('As suas permissões hierárquicas não permitem iniciar chamada nesta conversa.');
  }
}

export const WEBRTC_ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};
