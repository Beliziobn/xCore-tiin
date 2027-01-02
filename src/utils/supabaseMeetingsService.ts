import { getSupabaseClient, hasActiveSupabaseAuthSession, isSupabaseFirebaseJwtEnabled } from '../supabase';
import { auth } from '../firebase';
import {
  ensureRelaySessionIfExpress,
  executeSupabaseRpc,
  isAnonOrJwtAuthError,
  relaySupabaseRawDelete,
  relaySupabaseRawQuery,
  relaySupabaseRawWrite,
  shouldRelayViaSigreServer,
} from './supabaseSync';
import type {
  MeetingChatMessage,
  MeetingParticipant,
  MeetingRoomSummary,
} from '../types/meeting';

function readMeetingFallbackIdentity(): { uid: string; schoolId: string } {
  const uid = String(auth?.currentUser?.uid || '').trim();
  let schoolId = '';
  try {
    if (typeof localStorage !== 'undefined') {
      const rawDir = localStorage.getItem('ucore_active_director_school_id');
      if (rawDir) schoolId = rawDir.trim();
      if (!schoolId) {
        for (const key of ['ucore_director_profile', 'ucore_teacher_profile']) {
          const raw = localStorage.getItem(key);
          if (!raw) continue;
          const parsed = JSON.parse(raw);
          const candidate = parsed?.schoolId || parsed?.school_id;
          if (candidate) {
            schoolId = String(candidate).trim();
            break;
          }
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  return { uid, schoolId };
}

function sanitizeId(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '');
  return cleaned.slice(0, 64) || `sala-${Date.now().toString(36)}`;
}

export const MEETINGS_LOCAL_CACHE_KEY = 'sigre_meetings_cache_v1';

export function readCachedMeetingRooms(): MeetingRoomSummary[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(MEETINGS_LOCAL_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MeetingRoomSummary[]) : [];
  } catch {
    return [];
  }
}

export function writeCachedMeetingRooms(rooms: MeetingRoomSummary[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(MEETINGS_LOCAL_CACHE_KEY, JSON.stringify(rooms.slice(0, 30)));
  } catch {
    // ignore storage quota errors
  }
}

export async function listActiveSupabaseMeetingRooms(): Promise<MeetingRoomSummary[]> {
  await ensureRelaySessionIfExpress(2000);
  const client = getSupabaseClient();
  const relayMode = shouldRelayViaSigreServer();
  if (!client && !relayMode) return [];
  if (!relayMode && isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession()) return [];
  try {
    let data: any[] | null = null;
    let error: any = null;
    if (relayMode || !client) {
      const res = await relaySupabaseRawQuery<any[]>({
        table: 'meetings',
        select: 'id, title, host_id, host_name, school_id, school_name, participant_count, status, created_at, updated_at, data',
        filters: [{ col: 'status', op: 'neq', value: 'ended' }],
        order: [{ col: 'updated_at', ascending: false }],
        limit: 30,
      });
      data = Array.isArray(res.data) ? res.data : null;
      error = res.error;
    } else {
      const res = await client
        .from('meetings')
        .select('id, title, host_id, host_name, school_id, school_name, participant_count, status, created_at, updated_at, data')
        .neq('status', 'ended')
        .order('updated_at', { ascending: false })
        .limit(30);
      data = res.data;
      error = res.error;
      if (error && isAnonOrJwtAuthError(error)) {
        const relayRes = await relaySupabaseRawQuery<any[]>({
          table: 'meetings',
          select: 'id, title, host_id, host_name, school_id, school_name, participant_count, status, created_at, updated_at, data',
          filters: [{ col: 'status', op: 'neq', value: 'ended' }],
          order: [{ col: 'updated_at', ascending: false }],
          limit: 30,
        });
        data = Array.isArray(relayRes.data) ? relayRes.data : null;
        error = relayRes.error;
      }
    }
    if (error || !Array.isArray(data)) return [];

    const now = Date.now();
    const sixHoursMs = 6 * 60 * 60 * 1000;
    const rooms: MeetingRoomSummary[] = [];

    for (const row of data) {
      const rowData = (row.data && typeof row.data === 'object' ? row.data : {}) as Record<string, any>;
      const resolvedStatus = (row.status || rowData.status || 'active') as 'active' | 'scheduled' | 'ended';
      if (resolvedStatus === 'ended') continue;
      const updatedMs = Date.parse(row.updated_at || '') || 0;
      const createdMs = Date.parse(row.created_at || '') || 0;
      const refMs = Math.max(updatedMs, createdMs);
      // Reuniões agendadas permanecem visíveis mesmo após 6h da criação
      if (resolvedStatus === 'active' && refMs > 0 && now - refMs > sixHoursMs) continue;

      rooms.push({
        id: row.id,
        title: row.title || rowData.title || `Sala ${String(row.id).toUpperCase()}`,
        hostId: row.host_id || rowData.hostId || undefined,
        hostName: row.host_name || rowData.hostName || 'Direção Escolar',
        schoolId: row.school_id || rowData.schoolId || undefined,
        schoolName: row.school_name || rowData.schoolName || 'Rede Municipal de Quêssua',
        createdAt: row.created_at || rowData.createdAt || new Date().toISOString(),
        participantCount: Math.max(0, Number(row.participant_count ?? rowData.participantCount ?? 0)),
        status: resolvedStatus,
        scheduledAt: rowData.scheduledAt || undefined,
        audience: rowData.audience || undefined,
      });
    }

    const sorted = rooms.sort((a, b) => {
      if (a.status === 'scheduled' && b.status === 'scheduled') {
        return (Date.parse(a.scheduledAt || a.createdAt) || 0) - (Date.parse(b.scheduledAt || b.createdAt) || 0);
      }
      return (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0);
    });
    writeCachedMeetingRooms(sorted);
    return sorted;
  } catch {
    return [];
  }
}

export interface ScheduleMeetingParams {
  id?: string;
  title: string;
  scheduledAt: string;
  audience?: string;
  hostId: string;
  hostName: string;
  schoolId?: string;
  schoolName: string;
}

export async function scheduleSupabaseMeetingRoom(params: ScheduleMeetingParams): Promise<MeetingRoomSummary> {
  const safeRoomId = sanitizeId(params.id || `agenda-${Date.now().toString(36)}`);
  const nowIso = new Date().toISOString();
  const safeHostId = String(params.hostId || '').trim();
  const safeSchoolId = String(params.schoolId || '').trim() || undefined;
  const summary: MeetingRoomSummary = {
    id: safeRoomId,
    title: params.title.trim(),
    hostId: safeHostId || undefined,
    hostName: params.hostName || 'Direção Escolar',
    schoolId: safeSchoolId,
    schoolName: params.schoolName || 'Rede Municipal de Quêssua',
    createdAt: nowIso,
    participantCount: 0,
    status: 'scheduled',
    scheduledAt: params.scheduledAt,
    audience: params.audience?.trim() || undefined,
  };

  await ensureRelaySessionIfExpress(2000);
  const client = getSupabaseClient();
  const relayMode = shouldRelayViaSigreServer();
  if (!client && !relayMode) {
    throw new Error('Ligação ao servidor indisponível.');
  }
  if (!relayMode && isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession()) {
    throw new Error('Sessão SIGRE expirada. Inicie sessão novamente.');
  }

  const payload = {
    id: safeRoomId,
    title: summary.title,
    hostName: summary.hostName,
    hostId: safeHostId,
    schoolId: safeSchoolId || '',
    schoolName: summary.schoolName,
    status: 'scheduled',
    scheduledAt: summary.scheduledAt,
    audience: summary.audience || '',
    participantCount: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const row = {
    id: safeRoomId,
    title: summary.title,
    host_name: summary.hostName,
    host_id: safeHostId || null,
    school_id: safeSchoolId || null,
    school_name: summary.schoolName,
    status: 'scheduled',
    participant_count: 0,
    created_at: nowIso,
    updated_at: nowIso,
    data: payload,
  };

  let error: any = null;
  if (relayMode || !client) {
    error = (await relaySupabaseRawWrite({ table: 'meetings', mode: 'upsert', id: safeRoomId, row })).error;
  } else {
    error = (await client.from('meetings').upsert(row, { onConflict: 'id' })).error;
    if (error && isAnonOrJwtAuthError(error)) {
      error = (await relaySupabaseRawWrite({ table: 'meetings', mode: 'upsert', id: safeRoomId, row })).error;
    }
  }

  if (error) {
    throw new Error('Não foi possível agendar a reunião neste momento.');
  }

  return summary;
}

export async function cancelSupabaseScheduledMeeting(roomId: string): Promise<void> {
  await ensureRelaySessionIfExpress(2000);
  const client = getSupabaseClient();
  const relayMode = shouldRelayViaSigreServer();
  if (!client && !relayMode) throw new Error('Ligação ao servidor indisponível.');
  if (!relayMode && isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession()) {
    throw new Error('Sessão SIGRE expirada. Inicie sessão novamente.');
  }
  const safeRoomId = sanitizeId(roomId);
  let existing: any = null;
  if (relayMode || !client) {
    existing = (await relaySupabaseRawQuery<any>({
      table: 'meetings',
      select: 'data, host_id, school_id',
      filters: [{ col: 'id', value: safeRoomId }],
      maybeSingle: true,
    })).data;
  } else {
    existing = (await client.from('meetings').select('data, host_id, school_id').eq('id', safeRoomId).maybeSingle()).data;
  }
  const prev = (existing?.data && typeof existing.data === 'object' ? existing.data : {}) as Record<string, any>;
  const nowIso = new Date().toISOString();
  const patch = {
    status: 'ended',
    updated_at: nowIso,
    data: {
      ...prev,
      id: safeRoomId,
      hostId: existing?.host_id || prev.hostId || '',
      schoolId: existing?.school_id || prev.schoolId || '',
      status: 'ended',
      cancelledAt: Date.now(),
      updatedAt: nowIso,
    },
  };
  let error: any = null;
  if (relayMode || !client) {
    error = (await relaySupabaseRawWrite({ table: 'meetings', mode: 'update', id: safeRoomId, row: { id: safeRoomId, ...patch } })).error;
  } else {
    error = (await client.from('meetings').update(patch).eq('id', safeRoomId)).error;
    if (error && isAnonOrJwtAuthError(error)) {
      error = (await relaySupabaseRawWrite({ table: 'meetings', mode: 'update', id: safeRoomId, row: { id: safeRoomId, ...patch } })).error;
    }
  }
  if (error) {
    throw new Error('Não foi possível cancelar a reunião agendada.');
  }
}

export async function restoreSupabaseScheduledMeeting(room: MeetingRoomSummary): Promise<void> {
  await ensureRelaySessionIfExpress(2000);
  const client = getSupabaseClient();
  const relayMode = shouldRelayViaSigreServer();
  if (!client && !relayMode) throw new Error('Ligação ao servidor indisponível.');
  if (!relayMode && isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession()) {
    throw new Error('Sessão SIGRE expirada. Inicie sessão novamente.');
  }
  const safeRoomId = sanitizeId(room.id);
  const nowIso = new Date().toISOString();
  const patch = {
    status: 'scheduled',
    updated_at: nowIso,
    data: {
      id: safeRoomId,
      title: room.title,
      hostName: room.hostName,
      hostId: room.hostId || '',
      schoolId: room.schoolId || '',
      schoolName: room.schoolName,
      status: 'scheduled',
      scheduledAt: room.scheduledAt || '',
      audience: room.audience || '',
      participantCount: 0,
      createdAt: room.createdAt,
      updatedAt: nowIso,
    },
  };
  let error: any = null;
  if (relayMode || !client) {
    error = (await relaySupabaseRawWrite({ table: 'meetings', mode: 'update', id: safeRoomId, row: { id: safeRoomId, ...patch } })).error;
  } else {
    error = (await client.from('meetings').update(patch).eq('id', safeRoomId)).error;
    if (error && isAnonOrJwtAuthError(error)) {
      error = (await relaySupabaseRawWrite({ table: 'meetings', mode: 'update', id: safeRoomId, row: { id: safeRoomId, ...patch } })).error;
    }
  }
  if (error) {
    throw new Error('Não foi possível restaurar a reunião agendada.');
  }
}

export async function startScheduledSupabaseMeeting(roomId: string): Promise<void> {
  await ensureRelaySessionIfExpress(2000);
  const client = getSupabaseClient();
  const relayMode = shouldRelayViaSigreServer();
  if (!client && !relayMode) return;
  if (!relayMode && isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession()) return;
  const safeRoomId = sanitizeId(roomId);
  let existing: any = null;
  if (relayMode || !client) {
    existing = (await relaySupabaseRawQuery<any>({
      table: 'meetings',
      select: 'data, host_id, school_id',
      filters: [{ col: 'id', value: safeRoomId }],
      maybeSingle: true,
    })).data;
  } else {
    existing = (await client.from('meetings').select('data, host_id, school_id').eq('id', safeRoomId).maybeSingle()).data;
  }
  if (!existing) return;
  const prev = (existing.data && typeof existing.data === 'object' ? existing.data : {}) as Record<string, any>;
  const nowIso = new Date().toISOString();
  const patch = {
    status: 'active',
    updated_at: nowIso,
    data: {
      ...prev,
      id: safeRoomId,
      hostId: existing.host_id || prev.hostId || '',
      schoolId: existing.school_id || prev.schoolId || '',
      status: 'active',
      updatedAt: nowIso,
    },
  };
  if (relayMode || !client) {
    await relaySupabaseRawWrite({ table: 'meetings', mode: 'update', id: safeRoomId, row: { id: safeRoomId, ...patch } });
  } else {
    const res = await client.from('meetings').update(patch).eq('id', safeRoomId);
    if (res.error && isAnonOrJwtAuthError(res.error)) {
      await relaySupabaseRawWrite({ table: 'meetings', mode: 'update', id: safeRoomId, row: { id: safeRoomId, ...patch } });
    }
  }
}

export async function ensureSupabaseMeetingRoom(
  roomId: string,
  title: string,
  hostName: string,
  schoolName: string,
  hostId?: string,
  schoolId?: string
): Promise<void> {
  await ensureRelaySessionIfExpress(2000);
  const client = getSupabaseClient();
  const relayMode = shouldRelayViaSigreServer();
  if (!client && !relayMode) return;
  if (!relayMode && isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession()) return;
  const safeRoomId = sanitizeId(roomId);
  const nowIso = new Date().toISOString();
  const fallback = readMeetingFallbackIdentity();
  const safeHostId = String(hostId || fallback.uid || '').trim();
  const safeSchoolId = String(schoolId || fallback.schoolId || '').trim() || undefined;
  const payload = {
    id: safeRoomId,
    title: title || `Sala ${safeRoomId.toUpperCase()}`,
    hostName: hostName || 'Anfitrião SIGRE',
    hostId: safeHostId,
    schoolId: safeSchoolId || '',
    schoolName: schoolName || 'Rede Municipal de Quêssua',
    status: 'active',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const row = {
    id: safeRoomId,
    title: payload.title,
    host_name: payload.hostName,
    host_id: safeHostId || null,
    school_id: safeSchoolId || null,
    school_name: payload.schoolName,
    status: 'active',
    created_at: nowIso,
    updated_at: nowIso,
    data: payload,
  };
  if (relayMode || !client) {
    await relaySupabaseRawWrite({ table: 'meetings', mode: 'upsert', id: safeRoomId, row });
  } else {
    const res = await client.from('meetings').upsert(row, { onConflict: 'id' });
    if (res.error && isAnonOrJwtAuthError(res.error)) {
      await relaySupabaseRawWrite({ table: 'meetings', mode: 'upsert', id: safeRoomId, row });
    }
  }
}

export async function updateSupabaseRoomParticipantCount(roomId: string, _count?: number): Promise<void> {
  await ensureRelaySessionIfExpress(2000);
  const client = getSupabaseClient();
  const relayMode = shouldRelayViaSigreServer();
  if (!client && !relayMode) return;
  if (!relayMode && isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession()) return;
  const safeRoomId = sanitizeId(roomId);
  try {
    await executeSupabaseRpc('sigre_refresh_meeting_participant_count', { p_room_id: safeRoomId });
  } catch {
    // Trigger server-side em meeting_participants já mantém participant_count actualizado
  }
}

export async function joinSupabaseMeetingParticipant(
  roomId: string,
  peerId: string,
  participant: MeetingParticipant,
  schoolId?: string
): Promise<void> {
  await ensureRelaySessionIfExpress(2000);
  const client = getSupabaseClient();
  const relayMode = shouldRelayViaSigreServer();
  if (!client && !relayMode) return;
  if (!relayMode && isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession()) return;
  const safeRoomId = sanitizeId(roomId);
  const safePeerId = sanitizeId(peerId);
  const rowId = `${safeRoomId}__${safePeerId}`;
  const lastSeen = Date.now();
  const fallback = readMeetingFallbackIdentity();
  const safeSenderId = String(participant.id || fallback.uid || '').trim();
  const safeSchoolId = String(schoolId || participant.schoolId || fallback.schoolId || '').trim() || null;
  const payload = {
    id: safeSenderId,
    senderId: safeSenderId,
    schoolId: safeSchoolId || '',
    socketId: safePeerId,
    name: participant.name,
    role: participant.role,
    schoolName: participant.schoolName || 'Rede Municipal de Quêssua',
    avatar: participant.avatar || '',
    joinedAt: participant.joinedAt || new Date().toISOString(),
    audioMuted: Boolean(participant.audioMuted),
    videoOff: Boolean(participant.videoOff),
    handRaised: Boolean(participant.handRaised),
    isScreenSharing: Boolean(participant.isScreenSharing),
    lastSeen,
  };
  const row = {
    id: rowId,
    room_id: safeRoomId,
    socket_id: safePeerId,
    sender_id: safeSenderId || null,
    school_id: safeSchoolId,
    last_seen: lastSeen,
    updated_at: new Date().toISOString(),
    data: payload,
  };
  if (relayMode || !client) {
    const res = await relaySupabaseRawWrite({ table: 'meeting_participants', mode: 'upsert', id: rowId, row });
    if (res.error) {
      await executeSupabaseRpc('sigre_join_meeting_by_code', {
        p_room_id: safeRoomId,
        p_peer_id: safePeerId,
        p_participant: payload,
      });
    }
    return;
  }
  const { error } = await client.from('meeting_participants').upsert(row, { onConflict: 'id' });
  if (error) {
    const code = String((error as any)?.code || '');
    const msg = String(error.message || '').toLowerCase();
    // Se a sala pertencer a outra escola (42501 RLS), entra via RPC segura sigre_join_meeting_by_code
    if (code === '42501' || msg.includes('row-level security') || msg.includes('permission denied')) {
      try {
        await client.rpc('sigre_join_meeting_by_code', {
          p_room_id: safeRoomId,
          p_peer_id: safePeerId,
          p_participant: payload,
        });
      } catch {
        // Silently ignore if RPC unavailable in local/dev
      }
    }
  }
}

export async function updateSupabaseMeetingParticipant(
  roomId: string,
  peerId: string,
  patch: Partial<MeetingParticipant>
): Promise<void> {
  await ensureRelaySessionIfExpress(2000);
  const client = getSupabaseClient();
  const relayMode = shouldRelayViaSigreServer();
  if (!client && !relayMode) return;
  if (!relayMode && isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession()) return;
  const safeRoomId = sanitizeId(roomId);
  const safePeerId = sanitizeId(peerId);
  const rowId = `${safeRoomId}__${safePeerId}`;
  const existing = relayMode || !client
    ? (await relaySupabaseRawQuery<any>({
        table: 'meeting_participants',
        select: 'data, sender_id, school_id',
        filters: [{ col: 'id', value: rowId }],
        maybeSingle: true,
      })).data
    : (await client
        .from('meeting_participants')
        .select('data, sender_id, school_id')
        .eq('id', rowId)
        .maybeSingle()).data;
  if (!existing) return;
  const prev = (existing.data && typeof existing.data === 'object' ? existing.data : {}) as Record<string, any>;
  const lastSeen = Date.now();
  const updateRow = {
    last_seen: lastSeen,
    updated_at: new Date().toISOString(),
    data: {
      ...prev,
      ...patch,
      senderId: existing.sender_id || prev.senderId || prev.id || '',
      lastSeen,
    },
  };
  if (relayMode || !client) {
    await relaySupabaseRawWrite({ table: 'meeting_participants', mode: 'update', id: rowId, row: { id: rowId, ...updateRow } });
  } else {
    const res = await client.from('meeting_participants').update(updateRow).eq('id', rowId);
    if (res.error && isAnonOrJwtAuthError(res.error)) {
      await relaySupabaseRawWrite({ table: 'meeting_participants', mode: 'update', id: rowId, row: { id: rowId, ...updateRow } });
    }
  }
}

export async function leaveSupabaseMeetingParticipant(roomId: string, peerId: string): Promise<void> {
  await ensureRelaySessionIfExpress(2000);
  const client = getSupabaseClient();
  const relayMode = shouldRelayViaSigreServer();
  if (!client && !relayMode) return;
  if (!relayMode && isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession()) return;
  const safeRoomId = sanitizeId(roomId);
  const safePeerId = sanitizeId(peerId);
  const rowId = `${safeRoomId}__${safePeerId}`;
  if (relayMode || !client) {
    await relaySupabaseRawDelete({ table: 'meeting_participants', id: rowId, recordTombstone: false });
  } else {
    const res = await client.from('meeting_participants').delete().eq('id', rowId);
    if (res.error && isAnonOrJwtAuthError(res.error)) {
      await relaySupabaseRawDelete({ table: 'meeting_participants', id: rowId, recordTombstone: false });
    }
  }
}

export async function sendSupabaseSignal(
  roomId: string,
  fromPeerId: string,
  toPeerId: string,
  signalData: unknown,
  senderId?: string,
  schoolId?: string
): Promise<void> {
  await ensureRelaySessionIfExpress(2000);
  const client = getSupabaseClient();
  const relayMode = shouldRelayViaSigreServer();
  if (!client && !relayMode) return;
  if (!relayMode && isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession()) return;
  const safeRoomId = sanitizeId(roomId);
  const safeFrom = sanitizeId(fromPeerId);
  const safeTo = sanitizeId(toPeerId);
  const safeSenderId = String(senderId || '').trim() || null;
  const safeSchoolId = String(schoolId || '').trim() || null;
  const signalId = `sig_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const serializedPayload = JSON.stringify(signalData);
  const createdAt = Date.now();
  const row = {
    id: signalId,
    room_id: safeRoomId,
    from_peer_id: safeFrom,
    to_peer_id: safeTo,
    sender_id: safeSenderId,
    school_id: safeSchoolId,
    payload: serializedPayload,
    created_at_ms: createdAt,
    data: {
      id: signalId,
      senderId: safeSenderId || '',
      fromPeerId: safeFrom,
      toPeerId: safeTo,
      schoolId: safeSchoolId || '',
      createdAt,
    },
  };
  if (relayMode || !client) {
    await relaySupabaseRawWrite({ table: 'meeting_signals', mode: 'insert', id: signalId, row });
  } else {
    const res = await client.from('meeting_signals').insert(row);
    if (res.error && isAnonOrJwtAuthError(res.error)) {
      await relaySupabaseRawWrite({ table: 'meeting_signals', mode: 'insert', id: signalId, row });
    }
  }
}

export function subscribeSupabaseParticipants(
  roomId: string,
  onChange: (participants: MeetingParticipant[]) => void,
  onStatus?: (status: 'SUBSCRIBED' | 'CHANNEL_ERROR' | 'TIMED_OUT' | 'CLOSED') => void
): () => void {
  const client = getSupabaseClient();
  if (!client) {
    onStatus?.('CHANNEL_ERROR');
    return () => {};
  }
  const safeRoomId = sanitizeId(roomId);
  let active = true;

  const pull = async () => {
    if (!active) return;
    if (isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession()) return;
    const { data } = await client
      .from('meeting_participants')
      .select('id, socket_id, last_seen, data')
      .eq('room_id', safeRoomId)
      .limit(40);
    if (!active || !Array.isArray(data)) return;
    const now = Date.now();
    const staleThresholdMs = 95_000;
    const list: MeetingParticipant[] = [];
    for (const row of data) {
      const d = (row.data && typeof row.data === 'object' ? row.data : {}) as any;
      const lastSeen = Number(d.lastSeen ?? row.last_seen ?? 0);
      if (lastSeen > 0 && now - lastSeen > staleThresholdMs) continue;
      list.push({
        id: d.id || row.socket_id || row.id,
        socketId: d.socketId || row.socket_id || row.id,
        name: d.name || 'Participante',
        role: d.role || 'professor',
        schoolId: d.schoolId || undefined,
        schoolName: d.schoolName || 'Rede Municipal de Quêssua',
        avatar: d.avatar || undefined,
        joinedAt: d.joinedAt || new Date().toISOString(),
        audioMuted: Boolean(d.audioMuted),
        videoOff: Boolean(d.videoOff),
        handRaised: Boolean(d.handRaised),
        isScreenSharing: Boolean(d.isScreenSharing),
      });
    }
    onChange(list);
  };

  void pull();

  let wasDisconnected = false;
  let isConnected = false;
  let reconnectAttempts = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let channel: ReturnType<typeof client.channel> | null = null;
  const RECONNECT_DELAYS = [2_000, 5_000, 10_000];

  const connect = () => {
    if (!active) return;
    if (channel) {
      const old = channel;
      channel = null;
      try {
        void client.removeChannel(old);
      } catch {}
    }
    channel = client
      .channel(`supa_meet_part_${safeRoomId}_${Math.random().toString(36).slice(2, 6)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'meeting_participants', filter: `room_id=eq.${safeRoomId}` },
        () => {
          void pull();
        }
      )
      .subscribe((status) => {
        if (!active) return;
        if (status === 'SUBSCRIBED') {
          isConnected = true;
          reconnectAttempts = 0;
          onStatus?.('SUBSCRIBED');
          if (wasDisconnected) {
            wasDisconnected = false;
            void pull();
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          isConnected = false;
          wasDisconnected = true;
          onStatus?.(status);
          if (reconnectAttempts >= RECONNECT_DELAYS.length) return;
          const wait = RECONNECT_DELAYS[reconnectAttempts++];
          if (reconnectTimer) clearTimeout(reconnectTimer);
          reconnectTimer = setTimeout(() => {
            if (active) connect();
          }, wait);
        }
      });
  };

  connect();
  const pollTimer = setInterval(() => {
    if (
      active &&
      !isConnected &&
      (typeof navigator === 'undefined' || navigator.onLine !== false) &&
      (typeof document === 'undefined' || document.visibilityState === 'visible')
    ) {
      void pull();
    }
  }, 45_000);

  return () => {
    active = false;
    clearInterval(pollTimer);
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (channel) {
      try {
        void client.removeChannel(channel);
      } catch {}
    }
  };
}

export function subscribeSupabaseSignals(
  roomId: string,
  myPeerId: string,
  onSignal: (fromPeerId: string, signalData: any) => void
): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};
  const safeRoomId = sanitizeId(roomId);
  const safeMyPeer = sanitizeId(myPeerId);
  const processedIds = new Set<string>();
  let active = true;

  const consumeRow = (row: any) => {
    if (!active || !row) return;
    const id = String(row.id || '');
    if (!id || processedIds.has(id)) return;
    const fromPeer = row.from_peer_id || row.data?.fromPeerId;
    const rawPayload = row.payload || row.data?.payload;
    if (row.to_peer_id && row.to_peer_id !== safeMyPeer) return;
    processedIds.add(id);
    if (fromPeer && rawPayload) {
      try {
        onSignal(fromPeer, JSON.parse(rawPayload));
      } catch {}
    }
    void client.from('meeting_signals').delete().eq('id', id);
  };

  const pullSignals = async () => {
    if (!active) return;
    if (isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession()) return;
    try {
      const { data } = await client
        .from('meeting_signals')
        .select('id, from_peer_id, to_peer_id, payload, created_at_ms')
        .eq('room_id', safeRoomId)
        .eq('to_peer_id', safeMyPeer)
        .limit(30);
      if (Array.isArray(data)) data.forEach(consumeRow);
    } catch {}
  };

  void pullSignals();

  let wasDisconnected = false;
  let isConnected = false;
  let reconnectAttempts = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let channel: ReturnType<typeof client.channel> | null = null;
  const RECONNECT_DELAYS = [2_000, 5_000, 10_000];

  const connect = () => {
    if (!active) return;
    if (channel) {
      const old = channel;
      channel = null;
      try {
        void client.removeChannel(old);
      } catch {}
    }
    channel = client
      .channel(`supa_meet_sig_${safeRoomId}_${safeMyPeer}_${Math.random().toString(36).slice(2, 6)}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'meeting_signals', filter: `room_id=eq.${safeRoomId}` },
        (payload: any) => {
          if (payload?.new) consumeRow(payload.new);
        }
      )
      .subscribe((status) => {
        if (!active) return;
        if (status === 'SUBSCRIBED') {
          isConnected = true;
          reconnectAttempts = 0;
          if (wasDisconnected) {
            wasDisconnected = false;
            void pullSignals();
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          isConnected = false;
          wasDisconnected = true;
          if (reconnectAttempts >= RECONNECT_DELAYS.length) return;
          const wait = RECONNECT_DELAYS[reconnectAttempts++];
          if (reconnectTimer) clearTimeout(reconnectTimer);
          reconnectTimer = setTimeout(() => {
            if (active) connect();
          }, wait);
        }
      });
  };

  connect();
  const pollTimer = setInterval(() => {
    if (
      active &&
      !isConnected &&
      (typeof navigator === 'undefined' || navigator.onLine !== false) &&
      (typeof document === 'undefined' || document.visibilityState === 'visible')
    ) {
      void pullSignals();
    }
  }, 15_000);

  return () => {
    active = false;
    clearInterval(pollTimer);
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (channel) {
      try {
        void client.removeChannel(channel);
      } catch {}
    }
  };
}

export async function sendSupabaseMeetingChat(
  roomId: string,
  message: MeetingChatMessage,
  schoolId?: string
): Promise<void> {
  await ensureRelaySessionIfExpress(2000);
  const client = getSupabaseClient();
  const relayMode = shouldRelayViaSigreServer();
  if (!client && !relayMode) return;
  if (!relayMode && isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession()) return;
  const safeRoomId = sanitizeId(roomId);
  const msgId = sanitizeId(message.id || `chat_${Date.now()}`);
  const createdAt = Date.now();
  const safeSenderId = String(message.senderId || '').trim() || null;
  const safeSchoolId = String(schoolId || '').trim() || null;
  const rowId = `${safeRoomId}__${msgId}`;
  const row = {
    id: rowId,
    room_id: safeRoomId,
    sender_id: safeSenderId,
    school_id: safeSchoolId,
    created_at_ms: createdAt,
    data: { ...message, id: msgId, senderId: safeSenderId || '', schoolId: safeSchoolId || '', createdAt },
  };
  if (relayMode || !client) {
    await relaySupabaseRawWrite({ table: 'meeting_chat', mode: 'upsert', id: rowId, row });
  } else {
    const res = await client.from('meeting_chat').upsert(row, { onConflict: 'id' });
    if (res.error && isAnonOrJwtAuthError(res.error)) {
      await relaySupabaseRawWrite({ table: 'meeting_chat', mode: 'upsert', id: rowId, row });
    }
  }
}

export function subscribeSupabaseMeetingChat(
  roomId: string,
  onMessages: (messages: MeetingChatMessage[]) => void
): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};
  const safeRoomId = sanitizeId(roomId);
  let active = true;

  const pull = async () => {
    if (!active) return;
    if (isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession()) return;
    const { data } = await client
      .from('meeting_chat')
      .select('id, created_at_ms, data')
      .eq('room_id', safeRoomId)
      .order('created_at_ms', { ascending: true })
      .limit(50);
    if (!active || !Array.isArray(data)) return;
    const msgs: MeetingChatMessage[] = data.map((row: any) => {
      const d = (row.data && typeof row.data === 'object' ? row.data : {}) as any;
      return {
        id: d.id || row.id,
        senderId: d.senderId || '',
        senderName: d.senderName || 'Participante',
        senderRole: d.senderRole || 'professor',
        text: d.text || '',
        timestamp: d.timestamp || '',
      };
    });
    onMessages(msgs);
  };

  void pull();

  let wasDisconnected = false;
  let isConnected = false;
  let reconnectAttempts = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let channel: ReturnType<typeof client.channel> | null = null;
  const RECONNECT_DELAYS = [2_000, 5_000, 10_000];

  const connect = () => {
    if (!active) return;
    if (channel) {
      const old = channel;
      channel = null;
      try {
        void client.removeChannel(old);
      } catch {}
    }
    channel = client
      .channel(`supa_meet_chat_${safeRoomId}_${Math.random().toString(36).slice(2, 6)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'meeting_chat', filter: `room_id=eq.${safeRoomId}` },
        () => {
          void pull();
        }
      )
      .subscribe((status) => {
        if (!active) return;
        if (status === 'SUBSCRIBED') {
          isConnected = true;
          reconnectAttempts = 0;
          if (wasDisconnected) {
            wasDisconnected = false;
            void pull();
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          isConnected = false;
          wasDisconnected = true;
          if (reconnectAttempts >= RECONNECT_DELAYS.length) return;
          const wait = RECONNECT_DELAYS[reconnectAttempts++];
          if (reconnectTimer) clearTimeout(reconnectTimer);
          reconnectTimer = setTimeout(() => {
            if (active) connect();
          }, wait);
        }
      });
  };

  connect();
  const pollTimer = setInterval(() => {
    if (
      active &&
      !isConnected &&
      (typeof navigator === 'undefined' || navigator.onLine !== false) &&
      (typeof document === 'undefined' || document.visibilityState === 'visible')
    ) {
      void pull();
    }
  }, 45_000);

  return () => {
    active = false;
    clearInterval(pollTimer);
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (channel) {
      try {
        void client.removeChannel(channel);
      } catch {}
    }
  };
}

export function subscribeSupabaseRoomMeta(
  roomId: string,
  onMeta: (meta: any) => void
): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};
  const safeRoomId = sanitizeId(roomId);
  let active = true;

  const pullMeta = async () => {
    if (!active) return;
    if (isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession()) return;
    try {
      const { data } = await client
        .from('meetings')
        .select('id, data')
        .eq('id', safeRoomId)
        .maybeSingle();
      if (active && data?.data) onMeta(data.data);
    } catch {}
  };

  void pullMeta();

  let wasDisconnected = false;
  let isConnected = false;
  let reconnectAttempts = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let channel: ReturnType<typeof client.channel> | null = null;
  const RECONNECT_DELAYS = [2_000, 5_000, 10_000];

  const connect = () => {
    if (!active) return;
    if (channel) {
      const old = channel;
      channel = null;
      try {
        void client.removeChannel(old);
      } catch {}
    }
    channel = client
      .channel(`supa_meet_meta_${safeRoomId}_${Math.random().toString(36).slice(2, 6)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'meetings', filter: `id=eq.${safeRoomId}` },
        (payload: any) => {
          if (active && payload?.new?.data) onMeta(payload.new.data);
        }
      )
      .subscribe((status) => {
        if (!active) return;
        if (status === 'SUBSCRIBED') {
          isConnected = true;
          reconnectAttempts = 0;
          if (wasDisconnected) {
            wasDisconnected = false;
            void pullMeta();
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          isConnected = false;
          wasDisconnected = true;
          if (reconnectAttempts >= RECONNECT_DELAYS.length) return;
          const wait = RECONNECT_DELAYS[reconnectAttempts++];
          if (reconnectTimer) clearTimeout(reconnectTimer);
          reconnectTimer = setTimeout(() => {
            if (active) connect();
          }, wait);
        }
      });
  };

  connect();
  const pollTimer = setInterval(() => {
    if (
      active &&
      !isConnected &&
      (typeof navigator === 'undefined' || navigator.onLine !== false) &&
      (typeof document === 'undefined' || document.visibilityState === 'visible')
    ) {
      void pullMeta();
    }
  }, 45_000);

  return () => {
    active = false;
    clearInterval(pollTimer);
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (channel) {
      try {
        void client.removeChannel(channel);
      } catch {}
    }
  };
}

export async function triggerSupabaseHostAction(
  roomId: string,
  action: 'mute-all' | 'end-meeting'
): Promise<void> {
  await ensureRelaySessionIfExpress(2000);
  const client = getSupabaseClient();
  const relayMode = shouldRelayViaSigreServer();
  if (!client && !relayMode) return;
  if (!relayMode && isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession()) return;
  const safeRoomId = sanitizeId(roomId);
  const existing = relayMode || !client
    ? (await relaySupabaseRawQuery<any>({
        table: 'meetings',
        select: 'data, host_id, school_id',
        filters: [{ col: 'id', value: safeRoomId }],
        maybeSingle: true,
      })).data
    : (await client
        .from('meetings')
        .select('data, host_id, school_id')
        .eq('id', safeRoomId)
        .maybeSingle()).data;
  if (!existing) return;
  const prev = (existing.data && typeof existing.data === 'object' ? existing.data : {}) as Record<string, any>;
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const nextData =
    action === 'mute-all'
      ? {
          ...prev,
          id: safeRoomId,
          hostId: existing.host_id || prev.hostId || '',
          schoolId: existing.school_id || prev.schoolId || '',
          muteAllAt: nowMs,
          updatedAt: nowIso,
        }
      : {
          ...prev,
          id: safeRoomId,
          hostId: existing.host_id || prev.hostId || '',
          schoolId: existing.school_id || prev.schoolId || '',
          status: 'ended',
          endedAt: nowMs,
          updatedAt: nowIso,
        };
  const patch = {
    ...(action === 'end-meeting' ? { status: 'ended' } : {}),
    updated_at: nowIso,
    data: nextData,
  };
  if (relayMode || !client) {
    await relaySupabaseRawWrite({ table: 'meetings', mode: 'update', id: safeRoomId, row: { id: safeRoomId, ...patch } });
  } else {
    const res = await client.from('meetings').update(patch).eq('id', safeRoomId);
    if (res.error && isAnonOrJwtAuthError(res.error)) {
      await relaySupabaseRawWrite({ table: 'meetings', mode: 'update', id: safeRoomId, row: { id: safeRoomId, ...patch } });
    }
  }
}
