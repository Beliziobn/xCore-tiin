import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  getDocs,
  onSnapshot,
  query,
  where,
  limit,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { isSupabaseConfigured } from '../supabase';
import { isFirestoreReadQuotaExhausted, markFirestoreQuotaIfExhausted } from './firestoreSync';
import {
  listActiveSupabaseMeetingRooms,
  ensureSupabaseMeetingRoom,
  updateSupabaseRoomParticipantCount,
  joinSupabaseMeetingParticipant,
  updateSupabaseMeetingParticipant,
  leaveSupabaseMeetingParticipant,
  sendSupabaseSignal,
  subscribeSupabaseParticipants,
  subscribeSupabaseSignals,
  sendSupabaseMeetingChat,
  subscribeSupabaseMeetingChat,
  subscribeSupabaseRoomMeta,
  triggerSupabaseHostAction,
} from './supabaseMeetingsService';
import type {
  MeetingChatMessage,
  MeetingParticipant,
  MeetingRoomSummary,
} from '../types/meeting';

export function sanitizeMeetingId(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '');
  return cleaned.slice(0, 64) || `sala-${Date.now().toString(36)}`;
}

export interface FirestoreRoomMeta {
  id: string;
  title: string;
  hostName: string;
  hostId?: string;
  schoolName: string;
  status: 'active' | 'ended';
  createdAt: string;
  updatedAt: string;
  participantCount?: number;
  muteAllAt?: number;
  endedAt?: number;
}

export async function listActiveFirestoreMeetingRooms(): Promise<MeetingRoomSummary[]> {
  if (isSupabaseConfigured()) {
    return listActiveSupabaseMeetingRooms();
  }
  try {
    const q = query(collection(db, 'meetings'), limit(30));
    const snap = await getDocs(q);
    const now = Date.now();
    const sixHoursMs = 6 * 60 * 60 * 1000;
    const rooms: MeetingRoomSummary[] = [];

    snap.forEach((docSnap) => {
      const data = docSnap.data() as Partial<FirestoreRoomMeta>;
      if (data.status === 'ended') return;
      const updatedMs = data.updatedAt ? Date.parse(data.updatedAt) : 0;
      const createdMs = data.createdAt ? Date.parse(data.createdAt) : 0;
      const refMs = Math.max(updatedMs || 0, createdMs || 0);
      if (refMs > 0 && now - refMs > sixHoursMs) return;

      rooms.push({
        id: data.id || docSnap.id,
        title: data.title || `Sala ${docSnap.id.toUpperCase()}`,
        hostName: data.hostName || 'Direção Escolar',
        schoolName: data.schoolName || 'Rede Municipal de Quêssua',
        createdAt: data.createdAt || new Date().toISOString(),
        participantCount: Math.max(0, Number(data.participantCount || 0)),
      });
    });

    return rooms.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'meetings');
    return [];
  }
}

export async function ensureFirestoreMeetingRoom(
  roomId: string,
  title: string,
  hostName: string,
  schoolName: string,
  hostId?: string
): Promise<void> {
  if (isSupabaseConfigured()) {
    return ensureSupabaseMeetingRoom(roomId, title, hostName, schoolName, hostId);
  }
  const safeRoomId = sanitizeMeetingId(roomId);
  const nowIso = new Date().toISOString();
  try {
    await setDoc(
      doc(db, 'meetings', safeRoomId),
      {
        id: safeRoomId,
        title: title || `Sala ${safeRoomId.toUpperCase()}`,
        hostName: hostName || 'Anfitrião SIGRE',
        hostId: hostId || '',
        schoolName: schoolName || 'Rede Municipal de Quêssua',
        status: 'active',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `meetings/${safeRoomId}`);
  }
}

export async function updateFirestoreRoomParticipantCount(
  roomId: string,
  count: number
): Promise<void> {
  if (isSupabaseConfigured()) {
    return updateSupabaseRoomParticipantCount(roomId, count);
  }
  const safeRoomId = sanitizeMeetingId(roomId);
  try {
    await setDoc(
      doc(db, 'meetings', safeRoomId),
      {
        participantCount: Math.max(0, count),
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch {
    // Non-fatal metadata update
  }
}

export async function joinFirestoreMeetingParticipant(
  roomId: string,
  peerId: string,
  participant: MeetingParticipant
): Promise<void> {
  if (isSupabaseConfigured()) {
    return joinSupabaseMeetingParticipant(roomId, peerId, participant);
  }
  const safeRoomId = sanitizeMeetingId(roomId);
  const safePeerId = sanitizeMeetingId(peerId);
  try {
    await setDoc(
      doc(db, 'meetings', safeRoomId, 'participants', safePeerId),
      {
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
        lastSeen: Date.now(),
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `meetings/${safeRoomId}/participants/${safePeerId}`);
  }
}

export async function updateFirestoreMeetingParticipant(
  roomId: string,
  peerId: string,
  patch: Partial<MeetingParticipant>
): Promise<void> {
  if (isSupabaseConfigured()) {
    return updateSupabaseMeetingParticipant(roomId, peerId, patch);
  }
  const safeRoomId = sanitizeMeetingId(roomId);
  const safePeerId = sanitizeMeetingId(peerId);
  try {
    await setDoc(
      doc(db, 'meetings', safeRoomId, 'participants', safePeerId),
      {
        ...patch,
        lastSeen: Date.now(),
      },
      { merge: true }
    );
  } catch {
    // Ignore transient heartbeat/toggle errors
  }
}

export async function leaveFirestoreMeetingParticipant(
  roomId: string,
  peerId: string
): Promise<void> {
  if (isSupabaseConfigured()) {
    return leaveSupabaseMeetingParticipant(roomId, peerId);
  }
  const safeRoomId = sanitizeMeetingId(roomId);
  const safePeerId = sanitizeMeetingId(peerId);
  try {
    await deleteDoc(doc(db, 'meetings', safeRoomId, 'participants', safePeerId));
  } catch {
    // Ignore cleanup errors on tab close
  }
}

export async function sendFirestoreSignal(
  roomId: string,
  fromPeerId: string,
  toPeerId: string,
  signalData: unknown
): Promise<void> {
  if (isSupabaseConfigured()) {
    return sendSupabaseSignal(roomId, fromPeerId, toPeerId, signalData);
  }
  const safeRoomId = sanitizeMeetingId(roomId);
  const safeFrom = sanitizeMeetingId(fromPeerId);
  const safeTo = sanitizeMeetingId(toPeerId);
  const signalId = `sig_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  try {
    const serializedPayload = JSON.stringify(signalData);
    await setDoc(doc(db, 'meetings', safeRoomId, 'signals', signalId), {
      id: signalId,
      fromPeerId: safeFrom,
      toPeerId: safeTo,
      payload: serializedPayload,
      createdAt: Date.now(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `meetings/${safeRoomId}/signals/${signalId}`);
  }
}

export function subscribeFirestoreParticipants(
  roomId: string,
  onChange: (participants: MeetingParticipant[]) => void
): () => void {
  if (isSupabaseConfigured()) {
    return subscribeSupabaseParticipants(roomId, onChange);
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  const safeRoomId = sanitizeMeetingId(roomId);
  const q = query(collection(db, 'meetings', safeRoomId, 'participants'), limit(50));

  return onSnapshot(
    q,
    (snap) => {
      const now = Date.now();
      const staleThresholdMs = 95_000;
      const list: MeetingParticipant[] = [];

      snap.forEach((docSnap) => {
        const d = docSnap.data() as MeetingParticipant & { lastSeen?: number };
        if (typeof d.lastSeen === 'number' && now - d.lastSeen > staleThresholdMs) {
          return;
        }
        list.push({
          id: d.id || docSnap.id,
          socketId: d.socketId || docSnap.id,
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
      });

      onChange(list);
    },
    (err) => {
      markFirestoreQuotaIfExhausted(err, 'read');
      handleFirestoreError(err, OperationType.LIST, `meetings/${safeRoomId}/participants`);
    }
  );
}

export function subscribeFirestoreSignals(
  roomId: string,
  myPeerId: string,
  onSignal: (fromPeerId: string, signalData: any) => void
): () => void {
  if (isSupabaseConfigured()) {
    return subscribeSupabaseSignals(roomId, myPeerId, onSignal);
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  const safeRoomId = sanitizeMeetingId(roomId);
  const safeMyPeer = sanitizeMeetingId(myPeerId);
  const processedIds = new Set<string>();

  const q = query(
    collection(db, 'meetings', safeRoomId, 'signals'),
    where('toPeerId', '==', safeMyPeer),
    limit(50)
  );

  return onSnapshot(
    q,
    (snap) => {
      snap.docChanges().forEach((change) => {
        if (change.type !== 'added') return;
        const docId = change.doc.id;
        if (processedIds.has(docId)) return;
        processedIds.add(docId);

        const data = change.doc.data() as {
          fromPeerId?: string;
          payload?: string;
        };
        if (data.fromPeerId && data.payload) {
          try {
            const parsed = JSON.parse(data.payload);
            onSignal(data.fromPeerId, parsed);
          } catch {}
        }
        deleteDoc(change.doc.ref).catch(() => {});
      });
    },
    (err) => {
      markFirestoreQuotaIfExhausted(err, 'read');
      handleFirestoreError(err, OperationType.LIST, `meetings/${safeRoomId}/signals`);
    }
  );
}

export async function sendFirestoreMeetingChat(
  roomId: string,
  message: MeetingChatMessage
): Promise<void> {
  if (isSupabaseConfigured()) {
    return sendSupabaseMeetingChat(roomId, message);
  }
  const safeRoomId = sanitizeMeetingId(roomId);
  const msgId = sanitizeMeetingId(message.id || `chat_${Date.now()}`);
  try {
    await setDoc(doc(db, 'meetings', safeRoomId, 'chat', msgId), {
      ...message,
      id: msgId,
      createdAt: Date.now(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `meetings/${safeRoomId}/chat/${msgId}`);
  }
}

export function subscribeFirestoreMeetingChat(
  roomId: string,
  onMessages: (messages: MeetingChatMessage[]) => void
): () => void {
  if (isSupabaseConfigured()) {
    return subscribeSupabaseMeetingChat(roomId, onMessages);
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  const safeRoomId = sanitizeMeetingId(roomId);
  const q = query(collection(db, 'meetings', safeRoomId, 'chat'), limit(50));

  return onSnapshot(
    q,
    (snap) => {
      const msgs: (MeetingChatMessage & { createdAt?: number })[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data() as MeetingChatMessage & { createdAt?: number };
        msgs.push({
          id: d.id || docSnap.id,
          senderId: d.senderId || '',
          senderName: d.senderName || 'Participante',
          senderRole: d.senderRole || 'professor',
          text: d.text || '',
          timestamp: d.timestamp || '',
          createdAt: d.createdAt || 0,
        });
      });
      msgs.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      onMessages(msgs);
    },
    (err) => {
      markFirestoreQuotaIfExhausted(err, 'read');
      handleFirestoreError(err, OperationType.LIST, `meetings/${safeRoomId}/chat`);
    }
  );
}

export function subscribeFirestoreRoomMeta(
  roomId: string,
  onMeta: (meta: FirestoreRoomMeta) => void
): () => void {
  if (isSupabaseConfigured()) {
    return subscribeSupabaseRoomMeta(roomId, onMeta);
  }
  if (isFirestoreReadQuotaExhausted()) return () => {};
  const safeRoomId = sanitizeMeetingId(roomId);
  return onSnapshot(
    doc(db, 'meetings', safeRoomId),
    (snap) => {
      if (!snap.exists()) return;
      onMeta(snap.data() as FirestoreRoomMeta);
    },
    (err) => {
      markFirestoreQuotaIfExhausted(err, 'read');
      handleFirestoreError(err, OperationType.GET, `meetings/${safeRoomId}`);
    }
  );
}

export async function triggerFirestoreHostAction(
  roomId: string,
  action: 'mute-all' | 'end-meeting'
): Promise<void> {
  if (isSupabaseConfigured()) {
    return triggerSupabaseHostAction(roomId, action);
  }
  const safeRoomId = sanitizeMeetingId(roomId);
  try {
    if (action === 'mute-all') {
      await setDoc(
        doc(db, 'meetings', safeRoomId),
        { muteAllAt: Date.now(), updatedAt: new Date().toISOString() },
        { merge: true }
      );
    } else if (action === 'end-meeting') {
      await setDoc(
        doc(db, 'meetings', safeRoomId),
        { status: 'ended', endedAt: Date.now(), updatedAt: new Date().toISOString() },
        { merge: true }
      );
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `meetings/${safeRoomId}`);
  }
}
