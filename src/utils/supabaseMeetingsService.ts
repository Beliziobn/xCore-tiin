import { getSupabaseClient } from '../supabase';
import type {
  MeetingChatMessage,
  MeetingParticipant,
  MeetingRoomSummary,
} from '../types/meeting';

function sanitizeId(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '');
  return cleaned.slice(0, 64) || `sala-${Date.now().toString(36)}`;
}

export async function listActiveSupabaseMeetingRooms(): Promise<MeetingRoomSummary[]> {
  const client = getSupabaseClient();
  if (!client) return [];
  try {
    const { data, error } = await client
      .from('meetings')
      .select('id, title, host_name, school_name, participant_count, status, created_at, updated_at')
      .neq('status', 'ended')
      .order('updated_at', { ascending: false })
      .limit(20);
    if (error || !Array.isArray(data)) return [];

    const now = Date.now();
    const sixHoursMs = 6 * 60 * 60 * 1000;
    const rooms: MeetingRoomSummary[] = [];

    for (const row of data) {
      if (row.status === 'ended') continue;
      const updatedMs = Date.parse(row.updated_at || '') || 0;
      const createdMs = Date.parse(row.created_at || '') || 0;
      const refMs = Math.max(updatedMs, createdMs);
      if (refMs > 0 && now - refMs > sixHoursMs) continue;

      rooms.push({
        id: row.id,
        title: row.title || `Sala ${String(row.id).toUpperCase()}`,
        hostName: row.host_name || 'Direção Escolar',
        schoolName: row.school_name || 'Rede Municipal de Quêssua',
        createdAt: row.created_at || new Date().toISOString(),
        participantCount: Math.max(0, Number(row.participant_count ?? 0)),
      });
    }

    return rooms.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  } catch {
    return [];
  }
}

export async function ensureSupabaseMeetingRoom(
  roomId: string,
  title: string,
  hostName: string,
  schoolName: string,
  hostId?: string
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const safeRoomId = sanitizeId(roomId);
  const nowIso = new Date().toISOString();
  const payload = {
    id: safeRoomId,
    title: title || `Sala ${safeRoomId.toUpperCase()}`,
    hostName: hostName || 'Anfitrião SIGRE',
    hostId: hostId || '',
    schoolName: schoolName || 'Rede Municipal de Quêssua',
    status: 'active',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await client.from('meetings').upsert(
    {
      id: safeRoomId,
      title: payload.title,
      host_name: payload.hostName,
      host_id: payload.hostId,
      school_name: payload.schoolName,
      status: 'active',
      created_at: nowIso,
      updated_at: nowIso,
      data: payload,
    },
    { onConflict: 'id' }
  );
}

export async function updateSupabaseRoomParticipantCount(roomId: string, count: number): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const safeRoomId = sanitizeId(roomId);
  const { data: existing } = await client.from('meetings').select('data').eq('id', safeRoomId).maybeSingle();
  const prev = (existing?.data && typeof existing.data === 'object' ? existing.data : {}) as Record<string, any>;
  const nowIso = new Date().toISOString();
  const nextCount = Math.max(0, count);
  await client.from('meetings').upsert(
    {
      id: safeRoomId,
      participant_count: nextCount,
      updated_at: nowIso,
      data: { ...prev, id: safeRoomId, participantCount: nextCount, updatedAt: nowIso },
    },
    { onConflict: 'id' }
  );
}

export async function joinSupabaseMeetingParticipant(
  roomId: string,
  peerId: string,
  participant: MeetingParticipant
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const safeRoomId = sanitizeId(roomId);
  const safePeerId = sanitizeId(peerId);
  const rowId = `${safeRoomId}__${safePeerId}`;
  const lastSeen = Date.now();
  const payload = {
    id: participant.id,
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
  await client.from('meeting_participants').upsert(
    {
      id: rowId,
      room_id: safeRoomId,
      socket_id: safePeerId,
      last_seen: lastSeen,
      updated_at: new Date().toISOString(),
      data: payload,
    },
    { onConflict: 'id' }
  );
}

export async function updateSupabaseMeetingParticipant(
  roomId: string,
  peerId: string,
  patch: Partial<MeetingParticipant>
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const safeRoomId = sanitizeId(roomId);
  const safePeerId = sanitizeId(peerId);
  const rowId = `${safeRoomId}__${safePeerId}`;
  const { data: existing } = await client
    .from('meeting_participants')
    .select('data')
    .eq('id', rowId)
    .maybeSingle();
  const prev = (existing?.data && typeof existing.data === 'object' ? existing.data : {}) as Record<string, any>;
  const lastSeen = Date.now();
  await client.from('meeting_participants').upsert(
    {
      id: rowId,
      room_id: safeRoomId,
      socket_id: safePeerId,
      last_seen: lastSeen,
      updated_at: new Date().toISOString(),
      data: { ...prev, ...patch, lastSeen },
    },
    { onConflict: 'id' }
  );
}

export async function leaveSupabaseMeetingParticipant(roomId: string, peerId: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const safeRoomId = sanitizeId(roomId);
  const safePeerId = sanitizeId(peerId);
  await client.from('meeting_participants').delete().eq('id', `${safeRoomId}__${safePeerId}`);
}

export async function sendSupabaseSignal(
  roomId: string,
  fromPeerId: string,
  toPeerId: string,
  signalData: unknown
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const safeRoomId = sanitizeId(roomId);
  const safeFrom = sanitizeId(fromPeerId);
  const safeTo = sanitizeId(toPeerId);
  const signalId = `sig_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const serializedPayload = JSON.stringify(signalData);
  const createdAt = Date.now();
  await client.from('meeting_signals').insert({
    id: signalId,
    room_id: safeRoomId,
    from_peer_id: safeFrom,
    to_peer_id: safeTo,
    payload: serializedPayload,
    created_at_ms: createdAt,
    data: {
      id: signalId,
      fromPeerId: safeFrom,
      toPeerId: safeTo,
      createdAt,
    },
  });
}

export function subscribeSupabaseParticipants(
  roomId: string,
  onChange: (participants: MeetingParticipant[]) => void
): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};
  const safeRoomId = sanitizeId(roomId);
  let active = true;

  const pull = async () => {
    if (!active) return;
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
  message: MeetingChatMessage
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const safeRoomId = sanitizeId(roomId);
  const msgId = sanitizeId(message.id || `chat_${Date.now()}`);
  const createdAt = Date.now();
  await client.from('meeting_chat').upsert(
    {
      id: `${safeRoomId}__${msgId}`,
      room_id: safeRoomId,
      created_at_ms: createdAt,
      data: { ...message, id: msgId, createdAt },
    },
    { onConflict: 'id' }
  );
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
  const client = getSupabaseClient();
  if (!client) return;
  const safeRoomId = sanitizeId(roomId);
  const { data: existing } = await client.from('meetings').select('data').eq('id', safeRoomId).maybeSingle();
  const prev = (existing?.data && typeof existing.data === 'object' ? existing.data : {}) as Record<string, any>;
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const nextData =
    action === 'mute-all'
      ? { ...prev, id: safeRoomId, muteAllAt: nowMs, updatedAt: nowIso }
      : { ...prev, id: safeRoomId, status: 'ended', endedAt: nowMs, updatedAt: nowIso };
  await client.from('meetings').upsert(
    {
      id: safeRoomId,
      ...(action === 'end-meeting' ? { status: 'ended' } : {}),
      updated_at: nowIso,
      data: nextData,
    },
    { onConflict: 'id' }
  );
}
