import { isSupabaseConfigured } from '../supabase';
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
  if (!isSupabaseConfigured()) return [];
  return listActiveSupabaseMeetingRooms();
}

export async function ensureFirestoreMeetingRoom(
  roomId: string,
  title: string,
  hostName: string,
  schoolName: string,
  hostId?: string
): Promise<void> {
  if (!isSupabaseConfigured()) return;
  return ensureSupabaseMeetingRoom(roomId, title, hostName, schoolName, hostId);
}

export async function updateFirestoreRoomParticipantCount(
  roomId: string,
  count: number
): Promise<void> {
  if (!isSupabaseConfigured()) return;
  return updateSupabaseRoomParticipantCount(roomId, count);
}

export async function joinFirestoreMeetingParticipant(
  roomId: string,
  peerId: string,
  participant: MeetingParticipant
): Promise<void> {
  if (!isSupabaseConfigured()) return;
  return joinSupabaseMeetingParticipant(roomId, peerId, participant);
}

export async function updateFirestoreMeetingParticipant(
  roomId: string,
  peerId: string,
  patch: Partial<MeetingParticipant>
): Promise<void> {
  if (!isSupabaseConfigured()) return;
  return updateSupabaseMeetingParticipant(roomId, peerId, patch);
}

export async function leaveFirestoreMeetingParticipant(
  roomId: string,
  peerId: string
): Promise<void> {
  if (!isSupabaseConfigured()) return;
  return leaveSupabaseMeetingParticipant(roomId, peerId);
}

export async function sendFirestoreSignal(
  roomId: string,
  fromPeerId: string,
  toPeerId: string,
  signalData: unknown
): Promise<void> {
  if (!isSupabaseConfigured()) return;
  return sendSupabaseSignal(roomId, fromPeerId, toPeerId, signalData);
}

export function subscribeFirestoreParticipants(
  roomId: string,
  onChange: (participants: MeetingParticipant[]) => void
): () => void {
  if (!isSupabaseConfigured()) return () => {};
  return subscribeSupabaseParticipants(roomId, onChange);
}

export function subscribeFirestoreSignals(
  roomId: string,
  myPeerId: string,
  onSignal: (fromPeerId: string, signalData: any) => void
): () => void {
  if (!isSupabaseConfigured()) return () => {};
  return subscribeSupabaseSignals(roomId, myPeerId, onSignal);
}

export async function sendFirestoreMeetingChat(
  roomId: string,
  message: MeetingChatMessage
): Promise<void> {
  if (!isSupabaseConfigured()) return;
  return sendSupabaseMeetingChat(roomId, message);
}

export function subscribeFirestoreMeetingChat(
  roomId: string,
  onMessages: (messages: MeetingChatMessage[]) => void
): () => void {
  if (!isSupabaseConfigured()) return () => {};
  return subscribeSupabaseMeetingChat(roomId, onMessages);
}

export function subscribeFirestoreRoomMeta(
  roomId: string,
  onMeta: (meta: FirestoreRoomMeta) => void
): () => void {
  if (!isSupabaseConfigured()) return () => {};
  return subscribeSupabaseRoomMeta(roomId, onMeta);
}

export async function triggerFirestoreHostAction(
  roomId: string,
  action: 'mute-all' | 'end-meeting'
): Promise<void> {
  if (!isSupabaseConfigured()) return;
  return triggerSupabaseHostAction(roomId, action);
}
