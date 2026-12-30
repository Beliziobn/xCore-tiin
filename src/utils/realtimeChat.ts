import { io, Socket } from 'socket.io-client';
import type { ChatChannel, ChatMessage } from '../types';
import { isExpressApiAvailable, getConfiguredApiOrigin } from './apiAvailability';
import {
  saveChatMessageToFirestore,
  subscribeToChatMessages,
} from './firestoreSync';

export interface RealtimeTypingEvent {
  channelId: string;
  senderId?: string;
  senderName: string;
  isTyping: boolean;
}

export interface ChatUserContext {
  userId: string;
  name: string;
  role: string;
  schoolName?: string;
  schoolId?: string;
}

export interface ChatStateResponse {
  success: boolean;
  channels: ChatChannel[];
  messages: ChatMessage[];
}

export type ChatSendResult = {
  ok: boolean;
  message?: ChatMessage;
  channel?: ChatChannel;
  duplicate?: boolean;
  error?: string;
};

type MessageListener = (message: ChatMessage, channel?: ChatChannel) => void;
type ChannelListener = (channel: ChatChannel) => void;
type TypingListener = (event: RealtimeTypingEvent) => void;
type ConnectionListener = (connected: boolean) => void;
type ResyncListener = () => void;

export function slugifySchoolChannelId(schoolName: string): string {
  const clean = String(schoolName || 'unidade-escolar')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `school-${clean || 'unidade-escolar'}`;
}

export function getSupportChannelId(userId: string): string {
  const clean = String(userId || 'anon')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .slice(0, 60);
  return `support-${clean || 'anon'}`;
}

class RealtimeChatManager {
  private channel: BroadcastChannel | null = null;
  private socket: Socket | null = null;
  private userContext: ChatUserContext | null = null;
  private joinedChannelIds: Set<string> = new Set();
  private messageListeners: Set<MessageListener> = new Set();
  private channelListeners: Set<ChannelListener> = new Set();
  private typingListeners: Set<TypingListener> = new Set();
  private connectionListeners: Set<ConnectionListener> = new Set();
  private resyncListeners: Set<ResyncListener> = new Set();
  private seenMessageIds: Set<string> = new Set();
  private firestoreUnsub: (() => void) | null = null;
  private isSocketConnected = false;

  constructor() {
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        this.channel = new BroadcastChannel('ucore_school_realtime_chat');
        this.channel.onmessage = (event) => {
          const data = event.data;
          if (!data) return;
          if (data.type === 'CHAT_MESSAGE' && data.payload) {
            this.dispatchIncomingMessage(data.payload, data.channel);
          } else if (data.type === 'CHAT_CHANNEL' && data.payload) {
            this.channelListeners.forEach((fn) => fn(data.payload));
          } else if (data.type === 'TYPING_STATUS' && data.payload) {
            this.typingListeners.forEach((fn) => fn(data.payload));
          }
        };
      } catch {
        // Fallback below via storage event
      }
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (e) => {
        if (e.key === 'ucore_realtime_event' && e.newValue) {
          try {
            const data = JSON.parse(e.newValue);
            if (data.type === 'CHAT_MESSAGE' && data.payload) {
              this.dispatchIncomingMessage(data.payload, data.channel);
            } else if (data.type === 'TYPING_STATUS' && data.payload) {
              this.typingListeners.forEach((fn) => fn(data.payload));
            }
          } catch {
            // ignore
          }
        }
      });
    }
  }

  private dispatchIncomingMessage(msg: ChatMessage, ch?: ChatChannel) {
    if (!msg || !msg.id) return;
    if (this.seenMessageIds.has(msg.id)) {
      if (ch) this.channelListeners.forEach((fn) => fn(ch));
      return;
    }
    this.seenMessageIds.add(msg.id);
    if (this.seenMessageIds.size > 1000) {
      const oldest = this.seenMessageIds.values().next().value;
      if (oldest) this.seenMessageIds.delete(oldest);
    }
    this.messageListeners.forEach((fn) => fn(msg, ch));
    if (ch) this.channelListeners.forEach((fn) => fn(ch));
  }

  private setConnected(connected: boolean) {
    if (this.isSocketConnected === connected) return;
    this.isSocketConnected = connected;
    this.connectionListeners.forEach((fn) => fn(connected));
  }

  public getIsConnected(): boolean {
    return this.isSocketConnected;
  }

  private ensureSocket() {
    if (typeof window === 'undefined' || !isExpressApiAvailable()) return;
    if (this.socket) return;
    try {
      const apiOrigin = getConfiguredApiOrigin();
      const socketOpts = {
        path: '/socket.io',
        transports: ['polling', 'websocket'] as Array<'polling' | 'websocket'>,
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 5000,
      };
      this.socket = apiOrigin ? io(apiOrigin, socketOpts) : io(socketOpts);

      this.socket.on('connect', () => {
        this.setConnected(true);
        this.emitSubscribe();
        // Trigger authoritative resync on reconnect so no messages are missed
        this.resyncListeners.forEach((fn) => fn());
      });

      this.socket.on('disconnect', () => {
        this.setConnected(false);
      });

      this.socket.on('chat:message', (data: { message?: ChatMessage; channel?: ChatChannel }) => {
        if (data?.message) {
          this.dispatchIncomingMessage(data.message, data.channel);
        }
      });

      this.socket.on('chat:channel-updated', (data: { channel?: ChatChannel }) => {
        if (data?.channel) {
          this.channelListeners.forEach((fn) => fn(data.channel!));
        }
      });

      this.socket.on('chat:typing', (data: RealtimeTypingEvent) => {
        if (data?.channelId) {
          this.typingListeners.forEach((fn) => fn(data));
        }
      });
    } catch {
      this.setConnected(false);
    }
  }

  private emitSubscribe() {
    if (!this.socket || !this.socket.connected || !this.userContext) return;
    this.socket.emit('chat:subscribe', {
      userId: this.userContext.userId,
      role: this.userContext.role,
      schoolName: this.userContext.schoolName || '',
      channelIds: Array.from(this.joinedChannelIds),
    });
  }

  public connectUser(userContext: ChatUserContext | null, channelIds?: string[]) {
    if (!userContext || !userContext.userId) {
      this.userContext = null;
      this.disconnect();
      return;
    }
    this.userContext = userContext;
    if (Array.isArray(channelIds)) {
      channelIds.forEach((id) => {
        if (id) this.joinedChannelIds.add(id);
      });
    }
    this.ensureSocket();
    this.emitSubscribe();
    this.ensureCloudSync();
  }

  public joinChannel(channelId: string) {
    const clean = String(channelId || '').trim();
    if (!clean) return;
    this.joinedChannelIds.add(clean);
    this.ensureSocket();
    if (this.socket?.connected) {
      this.socket.emit('chat:join-channel', { channelId: clean });
    }
  }

  public disconnect() {
    this.stopCloudSync();
    if (this.socket) {
      try {
        this.socket.removeAllListeners();
        this.socket.disconnect();
      } catch {}
      this.socket = null;
    }
    this.setConnected(false);
    this.joinedChannelIds.clear();
  }

  private ensureCloudSync() {
    if (
      typeof window === 'undefined' ||
      this.firestoreUnsub ||
      this.messageListeners.size === 0
    ) {
      return;
    }
    try {
      this.firestoreUnsub = subscribeToChatMessages(
        (cloudMessages) => {
          cloudMessages.forEach((msg) => {
            if (msg && msg.id) {
              this.dispatchIncomingMessage(msg);
            }
          });
        },
        (err) => {
          console.warn('[RealtimeChat] Cloud subscription fallback:', err);
        }
      );
    } catch (err) {
      console.error('[RealtimeChat] Failed to start cloud chat sync:', err);
    }
  }

  public stopCloudSync() {
    if (this.firestoreUnsub) {
      try {
        this.firestoreUnsub();
      } catch {}
      this.firestoreUnsub = null;
    }
  }

  public async fetchChatState(userContext: ChatUserContext): Promise<ChatStateResponse | null> {
    if (!isExpressApiAvailable()) return null;
    try {
      const qs = new URLSearchParams({
        userId: userContext.userId,
        role: userContext.role,
        schoolName: userContext.schoolName || '',
      });
      const res = await fetch(`/api/chat/state?${qs.toString()}`, {
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (!data || !Array.isArray(data.channels) || !Array.isArray(data.messages)) return null;
      for (const msg of data.messages) {
        if (msg?.id) this.seenMessageIds.add(msg.id);
      }
      for (const ch of data.channels) {
        if (ch?.id) this.joinChannel(ch.id);
      }
      return {
        success: true,
        channels: data.channels as ChatChannel[],
        messages: data.messages as ChatMessage[],
      };
    } catch {
      return null;
    }
  }

  public async ensureChannel(channel: ChatChannel): Promise<ChatChannel | null> {
    this.joinChannel(channel.id);
    if (!isExpressApiAvailable()) return channel;
    try {
      const res = await fetch('/api/chat/channels', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Sigre-Client-Request': 'sigre-quessua-2026',
        },
        body: JSON.stringify({ channel }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data?.channel) {
        this.channelListeners.forEach((fn) => fn(data.channel));
        return data.channel as ChatChannel;
      }
      return null;
    } catch {
      return null;
    }
  }

  public async sendMessage(message: ChatMessage, channelMeta?: Partial<ChatChannel>): Promise<ChatSendResult> {
    if (!message?.id || !message.channelId) {
      return { ok: false, error: 'Mensagem inválida.' };
    }
    this.seenMessageIds.add(message.id);
    this.joinChannel(message.channelId);

    // Broadcast across tabs in same browser instantly
    const localPayload = {
      type: 'CHAT_MESSAGE',
      payload: message,
      channel: channelMeta,
      timestamp: Date.now(),
    };
    if (this.channel) {
      try {
        this.channel.postMessage(localPayload);
      } catch {}
    }
    try {
      localStorage.setItem('ucore_realtime_event', JSON.stringify(localPayload));
    } catch {}

    // Primary authoritative server write (persists atomically + broadcasts over Socket.IO to all devices)
    if (isExpressApiAvailable()) {
      try {
        const res = await fetch('/api/chat/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Sigre-Client-Request': 'sigre-quessua-2026',
          },
          body: JSON.stringify({ message, channel: channelMeta }),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          return {
            ok: false,
            error: errData?.error || 'Não foi possível enviar a mensagem para o servidor.',
          };
        }
        const data = await res.json();
        if (data?.channel) {
          this.channelListeners.forEach((fn) => fn(data.channel));
        }
        // Mirror to Supabase only when configured (non-blocking)
        void saveChatMessageToFirestore(data?.message || message).catch(() => {});
        return {
          ok: true,
          message: (data?.message || message) as ChatMessage,
          channel: data?.channel as ChatChannel | undefined,
          duplicate: Boolean(data?.duplicate),
        };
      } catch {
        return { ok: false, error: 'Sem ligação ao servidor de mensagens.' };
      }
    }

    // Fallback when running without Express backend
    try {
      await saveChatMessageToFirestore(message);
      return { ok: true, message };
    } catch {
      return { ok: false, error: 'Falha ao gravar mensagem.' };
    }
  }

  public async markChannelRead(channelId: string, userId: string, role: string): Promise<ChatChannel | null> {
    if (!channelId || !isExpressApiAvailable()) return null;
    try {
      const res = await fetch(`/api/chat/channels/${encodeURIComponent(channelId)}/read`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Sigre-Client-Request': 'sigre-quessua-2026',
        },
        body: JSON.stringify({ userId, role }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data?.channel) {
        this.channelListeners.forEach((fn) => fn(data.channel));
        return data.channel as ChatChannel;
      }
      return null;
    } catch {
      return null;
    }
  }

  public async updateChannelStatus(
    channelId: string,
    status: 'open' | 'resolved'
  ): Promise<ChatChannel | null> {
    if (!channelId || !isExpressApiAvailable()) return null;
    try {
      const res = await fetch(`/api/chat/channels/${encodeURIComponent(channelId)}/status`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Sigre-Client-Request': 'sigre-quessua-2026',
        },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data?.channel) {
        this.channelListeners.forEach((fn) => fn(data.channel));
        return data.channel as ChatChannel;
      }
      return null;
    } catch {
      return null;
    }
  }

  public sendTyping(channelId: string, senderName: string, isTyping: boolean, senderId?: string) {
    const cleanCid = String(channelId || '').trim();
    if (!cleanCid) return;
    const typingPayload = { channelId: cleanCid, senderId, senderName, isTyping };

    if (this.socket?.connected) {
      this.socket.emit('chat:typing', typingPayload);
    }

    const localPayload = {
      type: 'TYPING_STATUS',
      payload: typingPayload,
      timestamp: Date.now(),
    };
    if (this.channel) {
      try {
        this.channel.postMessage(localPayload);
      } catch {}
    }
    try {
      localStorage.setItem('ucore_realtime_event', JSON.stringify(localPayload));
    } catch {}
  }

  public subscribeMessages(callback: MessageListener): () => void {
    this.messageListeners.add(callback);
    this.ensureSocket();
    this.ensureCloudSync();
    return () => {
      this.messageListeners.delete(callback);
      if (this.messageListeners.size === 0) {
        this.stopCloudSync();
      }
    };
  }

  public subscribeChannels(callback: ChannelListener): () => void {
    this.channelListeners.add(callback);
    return () => {
      this.channelListeners.delete(callback);
    };
  }

  public subscribeTyping(callback: TypingListener): () => void {
    this.typingListeners.add(callback);
    return () => {
      this.typingListeners.delete(callback);
    };
  }

  public subscribeConnection(callback: ConnectionListener): () => void {
    this.connectionListeners.add(callback);
    callback(this.isSocketConnected);
    return () => {
      this.connectionListeners.delete(callback);
    };
  }

  public subscribeResync(callback: ResyncListener): () => void {
    this.resyncListeners.add(callback);
    return () => {
      this.resyncListeners.delete(callback);
    };
  }
}

export const realtimeChat = new RealtimeChatManager();
