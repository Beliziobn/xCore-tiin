import { isSupabaseConfigured } from '../supabase';
import {
  listActiveSupabaseMeetingRooms,
  readCachedMeetingRooms,
  writeCachedMeetingRooms,
  scheduleSupabaseMeetingRoom,
  cancelSupabaseScheduledMeeting,
  restoreSupabaseScheduledMeeting,
  startScheduledSupabaseMeeting,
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
  type ScheduleMeetingParams,
} from './supabaseMeetingsService';
import type {
  MeetingChatMessage,
  MeetingParticipant,
  MeetingRoomSummary,
} from '../types/meeting';

export type { ScheduleMeetingParams };
export { readCachedMeetingRooms, writeCachedMeetingRooms };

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
  schoolId?: string;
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

export async function scheduleFirestoreMeetingRoom(
  params: ScheduleMeetingParams
): Promise<MeetingRoomSummary> {
  if (!isSupabaseConfigured()) {
    throw new Error('Ligação ao servidor indisponível.');
  }
  return scheduleSupabaseMeetingRoom(params);
}

export async function cancelFirestoreScheduledMeeting(roomId: string): Promise<void> {
  if (!isSupabaseConfigured()) {
    throw new Error('Ligação ao servidor indisponível.');
  }
  return cancelSupabaseScheduledMeeting(roomId);
}

export async function restoreFirestoreScheduledMeeting(room: MeetingRoomSummary): Promise<void> {
  if (!isSupabaseConfigured()) {
    throw new Error('Ligação ao servidor indisponível.');
  }
  return restoreSupabaseScheduledMeeting(room);
}

export async function startScheduledFirestoreMeeting(roomId: string): Promise<void> {
  if (!isSupabaseConfigured()) return;
  return startScheduledSupabaseMeeting(roomId);
}

export async function ensureFirestoreMeetingRoom(
  roomId: string,
  title: string,
  hostName: string,
  schoolName: string,
  hostId?: string,
  schoolId?: string
): Promise<void> {
  if (!isSupabaseConfigured()) return;
  return ensureSupabaseMeetingRoom(roomId, title, hostName, schoolName, hostId, schoolId);
}

export async function updateFirestoreRoomParticipantCount(
  roomId: string,
  count?: number
): Promise<void> {
  if (!isSupabaseConfigured()) return;
  return updateSupabaseRoomParticipantCount(roomId, count);
}

export async function joinFirestoreMeetingParticipant(
  roomId: string,
  peerId: string,
  participant: MeetingParticipant,
  schoolId?: string
): Promise<void> {
  if (!isSupabaseConfigured()) return;
  return joinSupabaseMeetingParticipant(roomId, peerId, participant, schoolId);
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
  signalData: unknown,
  senderId?: string,
  schoolId?: string
): Promise<void> {
  if (!isSupabaseConfigured()) return;
  return sendSupabaseSignal(roomId, fromPeerId, toPeerId, signalData, senderId, schoolId);
}

export function subscribeFirestoreParticipants(
  roomId: string,
  onChange: (participants: MeetingParticipant[]) => void,
  onStatus?: (status: 'SUBSCRIBED' | 'CHANNEL_ERROR' | 'TIMED_OUT' | 'CLOSED') => void
): () => void {
  if (!isSupabaseConfigured()) {
    onStatus?.('CHANNEL_ERROR');
    return () => {};
  }
  return subscribeSupabaseParticipants(roomId, onChange, onStatus);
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
  message: MeetingChatMessage,
  schoolId?: string
): Promise<void> {
  if (!isSupabaseConfigured()) return;
  return sendSupabaseMeetingChat(roomId, message, schoolId);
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
