import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppEnvironment } from '../../utils/appEnvironment';
import { useModalStackEntry } from '../../utils/modalStack';
import { acquireModalBodyScrollLock } from '../ui/SigrePrimitives';
import { useSaveFeedback } from '../ui/SaveFeedbackProvider';
import { triggerHaptic } from '../../utils/haptics';
import type { UserAccount } from '../../types';
import {
  type ChatActorProfile,
  getActorCargoLabel,
  getSupportConversationId,
} from '../../utils/chatHierarchy';
import {
  CHAT_REALTIME_CONVERSATIONS_EVENT,
  CHAT_REALTIME_MESSAGE_EVENT,
  CHAT_REALTIME_NOTES_EVENT,
  type ChatCallKind,
  type ChatCallSignalPayload,
  type ChatConversationRecord,
  type ChatMessageRecord,
  type ChatNoteRecord,
  type ChatNotificationPrefs,
  assertCanStartCall,
  buildInstitutionalDirectory,
  clearOwnChatNote,
  collectRecentCallLogs,
  deleteOwnChatMessage,
  drainChatOutbox,
  ensureDirectConversation,
  fetchActiveChatNotes,
  fetchConversationsForUser,
  fetchInstitutionalDirectory,
  fetchMessagesForConversation,
  getArchivedConversationIds,
  getCachedActiveNotes,
  getCachedLocalConversations,
  getCachedMessagesForConversation,
  getChatNotificationPrefs,
  getOnlineStatusVisibility,
  markConversationAsRead,
  publishChatNote,
  restoreDeletedChatMessage,
  sendInstitutionalMessage,
  setChatNotificationPrefs,
  subscribeInstitutionalChatRealtime,
  toggleArchiveConversationId,
  toggleMessageReaction,
  toggleSupportConversationStatus,
  uploadChatMedia,
  userAccountToChatActor,
} from '../../services/institutionalChatService';
import { ChatConversationList, type ChatNavTab } from './ChatConversationList';
import { ChatNavigationDrawer, type ChatDrawerFilter } from './ChatNavigationDrawer';
import { ChatRoomView } from './ChatRoomView';
import { CallOverlayModal, type ActiveCallSession } from './CallOverlayModal';
import { ChatQrProfileSheet, type ChatProfileSheetView } from './ChatQrProfileSheet';

export interface ChatHubProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserAccount | null;
  activeRole?: string;
  /** Quando true, App.tsx já mantém a subscrição Realtime global em background. */
  externalRealtimeManaged?: boolean;
  /** Permite delegar o CallOverlayModal ao root de App.tsx para chamadas persistentes. */
  onRequestStartCall?: (session: ActiveCallSession) => void;
}

export const ChatHub: React.FC<ChatHubProps> = ({
  isOpen,
  onClose,
  currentUser,
  activeRole,
  externalRealtimeManaged = false,
  onRequestStartCall,
}) => {
  const { notifyWarning, notifyInfo } = useSaveFeedback();
  const { isApk, isExe, isNativeAppShell, platformType } = useAppEnvironment();

  const sanitizeHumanNotice = useCallback((rawMessage: string | undefined, fallback: string) => {
    const clean = (rawMessage || '').trim();
    if (
      !clean ||
      /supabase|rpc|pgrst|postgres|sql|42501|bucket|row-level|rls|networkerror|fetch/i.test(clean)
    ) {
      return fallback;
    }
    return clean;
  }, []);

  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const isMobileLayout = isApk || viewportWidth < 768;
  const isFullscreenShell = isNativeAppShell || isApk || isExe || isMobileLayout;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Sincronização precisa com window.visualViewport para impedir que o teclado virtual mobile
  // empurre o cabeçalho da conversa para fora do ecrã ou oculte a barra de composição
  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    const root = document.documentElement;
    const syncVisualViewport = () => {
      const vv = window.visualViewport;
      if (vv) {
        root.style.setProperty('--sigre-chat-viewport-h', `${Math.round(vv.height)}px`);
        root.style.setProperty('--sigre-chat-viewport-top', `${Math.max(0, Math.round(vv.offsetTop))}px`);
      } else {
        root.style.setProperty('--sigre-chat-viewport-h', '100dvh');
        root.style.setProperty('--sigre-chat-viewport-top', '0px');
      }
    };

    syncVisualViewport();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', syncVisualViewport);
    vv?.addEventListener('scroll', syncVisualViewport);
    window.addEventListener('resize', syncVisualViewport, { passive: true });

    return () => {
      vv?.removeEventListener('resize', syncVisualViewport);
      vv?.removeEventListener('scroll', syncVisualViewport);
      window.removeEventListener('resize', syncVisualViewport);
      root.style.removeProperty('--sigre-chat-viewport-h');
      root.style.removeProperty('--sigre-chat-viewport-top');
    };
  }, [isOpen]);

  const [customAvatarUrl, setCustomAvatarUrl] = useState<string | null>(null);

  const currentActor: ChatActorProfile = useMemo(() => {
    const base = userAccountToChatActor(
      currentUser || {
        id: 'guest',
        firstName: 'Visitante',
        lastName: 'SIGRE',
        role: (activeRole as any) || 'professor',
      }
    );
    return customAvatarUrl ? { ...base, avatarUrl: customAvatarUrl } : base;
  }, [currentUser, activeRole, customAvatarUrl]);

  const [activeTab, setActiveTab] = useState<ChatNavTab>('chats');
  const [drawerFilter, setDrawerFilter] = useState<ChatDrawerFilter>('all');
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [profileSheetView, setProfileSheetView] = useState<ChatProfileSheetView | null>(null);
  const [archivedIds, setArchivedIds] = useState<string[]>(() =>
    getArchivedConversationIds(currentActor.id)
  );
  const [chatPrefs, setChatPrefs] = useState<ChatNotificationPrefs>(() =>
    getChatNotificationPrefs()
  );
  const [conversations, setConversations] = useState<ChatConversationRecord[]>(() =>
    getCachedLocalConversations(currentActor)
  );
  const [contacts, setContacts] = useState<ChatActorProfile[]>(() =>
    buildInstitutionalDirectory(currentActor)
  );
  const [notes, setNotes] = useState<ChatNoteRecord[]>(() =>
    getCachedActiveNotes(currentActor)
  );
  const [activeConversationId, setActiveConversationId] = useState<string | null>(() =>
    isMobileLayout ? null : getSupportConversationId(currentActor.id)
  );
  const [messagesByConv, setMessagesByConv] = useState<Record<string, ChatMessageRecord[]>>({});
  const [onlineVisible, setOnlineVisible] = useState<boolean>(() => getOnlineStatusVisibility());
  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);
  const [latestCallSignal, setLatestCallSignal] = useState<ChatCallSignalPayload | null>(null);

  const sendCallSignalRef = useRef<((signal: ChatCallSignalPayload) => Promise<void>) | null>(null);

  // Modal stack & scroll lock
  useModalStackEntry({ isOpen, onClose, baseZIndex: 140 });
  useEffect(() => {
    if (!isOpen) return;
    const release = acquireModalBodyScrollLock();
    return () => release();
  }, [isOpen]);

  // Refrescar lista de conversas, notas e directório real do Supabase (zero reset local!)
  const refreshAll = useCallback(async () => {
    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      void drainChatOutbox();
    }
    const [nextConvs, nextNotes, nextContacts] = await Promise.all([
      fetchConversationsForUser(currentActor),
      fetchActiveChatNotes(currentActor),
      fetchInstitutionalDirectory(currentActor),
    ]);
    setConversations(nextConvs);
    setNotes(nextNotes);
    setContacts(nextContacts);
  }, [currentActor]);

  useEffect(() => {
    if (!isOpen) return;
    // Hidratação instantânea do cache local/IDB antes do fetch remoto (zero tela vazia)
    setConversations(getCachedLocalConversations(currentActor));
    setContacts(buildInstitutionalDirectory(currentActor));
    setNotes(getCachedActiveNotes(currentActor));
    setArchivedIds(getArchivedConversationIds(currentActor.id));
    setChatPrefs(getChatNotificationPrefs());
    void refreshAll();
  }, [isOpen, currentActor.id, refreshAll]);

  // Em desktop, garante que existe uma conversa seleccionada por omissão (Suporte fixado)
  useEffect(() => {
    if (!isOpen) return;
    if (!isMobileLayout && !activeConversationId && conversations.length > 0) {
      setActiveConversationId(conversations[0].id);
    }
  }, [isOpen, isMobileLayout, activeConversationId, conversations]);

  // Carregar mensagens da conversa seleccionada (local/IDB instantâneo -> merge remoto)
  useEffect(() => {
    if (!isOpen || !activeConversationId) return;
    const localMsgs = getCachedMessagesForConversation(activeConversationId);
    setMessagesByConv((prev) => ({
      ...prev,
      [activeConversationId]: prev[activeConversationId]?.length
        ? prev[activeConversationId]
        : localMsgs,
    }));

    void fetchMessagesForConversation(activeConversationId).then((merged) => {
      setMessagesByConv((prev) => ({
        ...prev,
        [activeConversationId]: merged,
      }));
    });

    void markConversationAsRead(activeConversationId, currentActor.id).then(() => {
      setConversations((prev) =>
        prev.map((c) => (c.id === activeConversationId ? { ...c, unreadCount: 0 } : c))
      );
    });
  }, [isOpen, activeConversationId, currentActor.id]);

  // Subscrição Realtime: quando App.tsx já gere o canal global permanente, apenas consome
  // os eventos locais sem abrir um segundo canal WebSocket duplicado.
  useEffect(() => {
    if (!currentActor.id) return;

    const handleRealtimeMessage = (msg: ChatMessageRecord) => {
      setMessagesByConv((prev) => {
        const currentList =
          prev[msg.conversationId] || getCachedMessagesForConversation(msg.conversationId);
        const idx = currentList.findIndex((m) => m.id === msg.id);
        const nextList =
          idx >= 0 ? currentList.map((m, i) => (i === idx ? msg : m)) : [...currentList, msg];
        return { ...prev, [msg.conversationId]: nextList };
      });
    };

    if (externalRealtimeManaged) {
      const onMsgEvt = (evt: Event) => {
        const detail = (evt as CustomEvent<{ message?: ChatMessageRecord }>).detail;
        if (detail?.message) handleRealtimeMessage(detail.message);
      };
      const onConvEvt = () => {
        void fetchConversationsForUser(currentActor).then(setConversations);
      };
      const onNoteEvt = () => {
        void fetchActiveChatNotes(currentActor).then(setNotes);
      };

      window.addEventListener(CHAT_REALTIME_MESSAGE_EVENT, onMsgEvt);
      window.addEventListener(CHAT_REALTIME_CONVERSATIONS_EVENT, onConvEvt);
      window.addEventListener(CHAT_REALTIME_NOTES_EVENT, onNoteEvt);
      return () => {
        window.removeEventListener(CHAT_REALTIME_MESSAGE_EVENT, onMsgEvt);
        window.removeEventListener(CHAT_REALTIME_CONVERSATIONS_EVENT, onConvEvt);
        window.removeEventListener(CHAT_REALTIME_NOTES_EVENT, onNoteEvt);
      };
    }

    const onOutboxMsgEvt = (evt: Event) => {
      const detail = (evt as CustomEvent<{ message?: ChatMessageRecord }>).detail;
      if (detail?.message) handleRealtimeMessage(detail.message);
    };
    window.addEventListener(CHAT_REALTIME_MESSAGE_EVENT, onOutboxMsgEvt);

    const sub = subscribeInstitutionalChatRealtime(currentActor, {
      onMessageUpsert: handleRealtimeMessage,
      onConversationChange: () => {
        void fetchConversationsForUser(currentActor).then(setConversations);
      },
      onNoteChange: () => {
        void fetchActiveChatNotes(currentActor).then(setNotes);
      },
      onIncomingCallSignal: (signal) => {
        setLatestCallSignal(signal);
        if (signal.event === 'call:offer' && signal.toUserId === currentActor.id) {
          setActiveCall((existing) => {
            if (existing) return existing;
            return {
              callId: signal.callId,
              conversationId: signal.conversationId,
              kind: signal.kind,
              phase: 'incoming',
              peer: {
                id: signal.fromUserId,
                name: signal.fromUserName,
                roleLabel: getActorCargoLabel({ roleSnapshot: signal.fromUserRole }),
                avatarUrl: signal.fromAvatarUrl,
              },
              incomingOffer: signal.sdp,
            };
          });
        }
      },
    });

    sendCallSignalRef.current = sub.sendCallSignal;

    return () => {
      window.removeEventListener(CHAT_REALTIME_MESSAGE_EVENT, onOutboxMsgEvt);
      sendCallSignalRef.current = null;
      sub.unsubscribe();
    };
  }, [currentActor, externalRealtimeManaged]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) || null,
    [conversations, activeConversationId]
  );

  const activeMessages = useMemo(
    () => (activeConversationId ? messagesByConv[activeConversationId] || [] : []),
    [messagesByConv, activeConversationId]
  );

  const handleSelectConversation = useCallback((conv: ChatConversationRecord) => {
    setActiveConversationId(conv.id);
  }, []);

  const handleStartDirectChat = useCallback(
    async (contact: ChatActorProfile) => {
      try {
        const conv = await ensureDirectConversation(currentActor, contact);
        setConversations((prev) => {
          const exists = prev.some((c) => c.id === conv.id);
          return exists ? prev : [conv, ...prev];
        });
        setActiveTab('chats');
        setActiveConversationId(conv.id);
      } catch (err) {
        const msg = sanitizeHumanNotice(
          err instanceof Error ? err.message : undefined,
          'A hierarquia institucional não permite iniciar esta conversa.'
        );
        notifyWarning(msg);
      }
    },
    [currentActor, notifyWarning, sanitizeHumanNotice]
  );

  const appendOptimisticMessage = useCallback((msg: ChatMessageRecord) => {
    setMessagesByConv((prev) => {
      const list = prev[msg.conversationId] || [];
      if (list.some((m) => m.id === msg.id)) return prev;
      return { ...prev, [msg.conversationId]: [...list, msg] };
    });
    const preview =
      msg.contentType === 'audio'
        ? 'Mensagem de voz'
        : msg.contentType === 'image'
          ? 'Fotografia'
          : msg.contentType === 'document'
            ? msg.mediaMeta?.fileName || 'Documento'
            : msg.body;
    setConversations((prev) =>
      prev.map((c) =>
        c.id === msg.conversationId
          ? { ...c, lastMessagePreview: preview, lastMessageAt: msg.createdAt }
          : c
      )
    );
  }, []);

  const handleSendText = useCallback(
    async (text: string, replyToId?: string | null) => {
      if (!activeConversation) return;
      const msg = await sendInstitutionalMessage({
        actor: currentActor,
        conversation: activeConversation,
        contentType: 'text',
        body: text,
        replyToId,
      });
      appendOptimisticMessage(msg);
    },
    [activeConversation, currentActor, appendOptimisticMessage]
  );

  const handleSendAudio = useCallback(
    async (blob: Blob, durationSec: number, replyToId?: string | null) => {
      if (!activeConversation) return;
      const uploaded = await uploadChatMedia({
        file: blob,
        kind: 'audio',
        conversationId: activeConversation.id,
        senderId: currentActor.id,
        durationSec,
      });
      const msg = await sendInstitutionalMessage({
        actor: currentActor,
        conversation: activeConversation,
        contentType: 'audio',
        body: 'Mensagem de voz',
        replyToId,
        mediaUrl: uploaded.mediaUrl,
        mediaMeta: uploaded.mediaMeta,
        pendingBlob: uploaded.pendingBlob,
        mediaPending: uploaded.pending,
      });
      appendOptimisticMessage(msg);
    },
    [activeConversation, currentActor, appendOptimisticMessage]
  );

  const handleSendMediaFile = useCallback(
    async (
      file: File,
      kind: 'image' | 'document',
      replyToId?: string | null,
      options?: { quality?: 'standard' | 'hd'; caption?: string }
    ) => {
      if (!activeConversation) return;
      const uploaded = await uploadChatMedia({
        file,
        kind,
        conversationId: activeConversation.id,
        senderId: currentActor.id,
        fileName: file.name,
        quality: options?.quality,
      });
      const msg = await sendInstitutionalMessage({
        actor: currentActor,
        conversation: activeConversation,
        contentType: kind,
        body: kind === 'document' ? file.name : (options?.caption || '').trim(),
        replyToId,
        mediaUrl: uploaded.mediaUrl,
        mediaMeta: uploaded.mediaMeta,
        pendingBlob: uploaded.pendingBlob,
        mediaPending: uploaded.pending,
      });
      appendOptimisticMessage(msg);
    },
    [activeConversation, currentActor, appendOptimisticMessage]
  );

  const handleDeleteMessage = useCallback(
    async (msg: ChatMessageRecord) => {
      const targetConv =
        conversations.find((c) => c.id === msg.conversationId) ||
        (activeConversation?.id === msg.conversationId ? activeConversation : undefined) || {
          id: msg.conversationId,
          type: 'direct' as const,
          initiatedByDme: false,
          title: '',
          status: 'open' as const,
          lastMessageAt: msg.createdAt,
          createdAt: msg.createdAt,
          participants: [],
          unreadCount: 0,
        };
      const remaining = await deleteOwnChatMessage({
        conversationId: msg.conversationId,
        messageId: msg.id,
        actorId: currentActor.id,
        deferRemoteMs: 8000,
      });
      setMessagesByConv((prev) => ({
        ...prev,
        [msg.conversationId]: remaining,
      }));
      const formatPreview = (item: ChatMessageRecord) =>
        item.contentType === 'audio'
          ? 'Mensagem de voz'
          : item.contentType === 'image'
            ? 'Fotografia'
            : item.contentType === 'document'
              ? item.mediaMeta?.fileName || 'Documento'
              : item.body;
      const latest = remaining[remaining.length - 1];
      setConversations((prev) =>
        prev.map((c) =>
          c.id === msg.conversationId
            ? {
                ...c,
                lastMessagePreview: latest ? formatPreview(latest) : '',
                lastMessageAt: latest ? latest.createdAt : c.lastMessageAt,
              }
            : c
        )
      );

      notifyInfo('Mensagem eliminada.', {
        actionLabel: 'Desfazer',
        durationMs: 8000,
        onAction: async () => {
          const restored = await restoreDeletedChatMessage({
            actor: currentActor,
            conversation: targetConv,
            message: msg,
          });
          let restoredLatest: ChatMessageRecord = restored;
          setMessagesByConv((prev) => {
            const list = prev[msg.conversationId] || [];
            const nextList = list.some((m) => m.id === restored.id)
              ? list
              : [...list, restored].sort(
                  (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
                );
            restoredLatest = nextList[nextList.length - 1] || restored;
            return { ...prev, [msg.conversationId]: nextList };
          });
          setConversations((prev) =>
            prev.map((c) =>
              c.id === msg.conversationId
                ? {
                    ...c,
                    lastMessagePreview: formatPreview(restoredLatest),
                    lastMessageAt: restoredLatest.createdAt,
                  }
                : c
            )
          );
        },
      });
    },
    [conversations, activeConversation, currentActor, notifyInfo]
  );

  const handleToggleReaction = useCallback(
    async (messageId: string, emoji: string) => {
      if (!activeConversationId) return;
      const nextReactions = await toggleMessageReaction({
        conversationId: activeConversationId,
        messageId,
        userId: currentActor.id,
        emoji,
      });
      setMessagesByConv((prev) => ({
        ...prev,
        [activeConversationId]: (prev[activeConversationId] || []).map((m) =>
          m.id === messageId ? { ...m, reactions: nextReactions } : m
        ),
      }));
    },
    [activeConversationId, currentActor.id]
  );

  const handleStartCall = useCallback(
    (kind: ChatCallKind) => {
      if (!activeConversation || !activeConversation.otherParticipant) return;
      try {
        assertCanStartCall(currentActor, activeConversation);
      } catch (err) {
        const msg = sanitizeHumanNotice(
          err instanceof Error ? err.message : undefined,
          'Não é possível iniciar chamada neste canal.'
        );
        notifyWarning(msg);
        return;
      }

      const peer = activeConversation.otherParticipant;
      const nextSession: ActiveCallSession = {
        callId: `call-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        conversationId: activeConversation.id,
        kind,
        phase: 'outgoing',
        peer: {
          id: peer.id,
          name: peer.name,
          roleLabel: getActorCargoLabel(peer),
          avatarUrl: peer.avatarUrl,
        },
      };

      if (onRequestStartCall) {
        onRequestStartCall(nextSession);
      } else {
        setActiveCall(nextSession);
      }
    },
    [activeConversation, currentActor, notifyWarning, onRequestStartCall, sanitizeHumanNotice]
  );

  const handleCallEnded = useCallback(
    async (summary: {
      conversationId: string;
      kind: ChatCallKind;
      status: 'completed' | 'missed' | 'declined' | 'cancelled';
      durationSec: number;
    }) => {
      setActiveCall(null);
      const conv = conversations.find((c) => c.id === summary.conversationId);
      if (!conv) return;

      const labelKind = summary.kind === 'video' ? 'Chamada de vídeo' : 'Chamada de voz';
      const durMin = Math.floor(summary.durationSec / 60);
      const durSec = summary.durationSec % 60;
      const durStr =
        summary.durationSec > 0
          ? ` (${String(durMin).padStart(2, '0')}:${String(durSec).padStart(2, '0')})`
          : '';
      const statusText =
        summary.status === 'completed'
          ? `${labelKind} terminada${durStr}`
          : summary.status === 'declined'
            ? `${labelKind} recusada`
            : summary.status === 'cancelled'
              ? `${labelKind} cancelada`
              : `${labelKind} não atendida`;

      try {
        const msg = await sendInstitutionalMessage({
          actor: currentActor,
          conversation: conv,
          contentType: 'call_log',
          body: statusText,
          mediaMeta: {
            callKind: summary.kind,
            callStatus: summary.status,
            durationSec: summary.durationSec,
          },
        });
        appendOptimisticMessage(msg);
      } catch {
        // ignore if read-only
      }
    },
    [conversations, currentActor, appendOptimisticMessage]
  );

  const handleToggleSupportStatus = useCallback(
    async (nextStatus: 'open' | 'resolved') => {
      if (!activeConversation) return;
      await toggleSupportConversationStatus(activeConversation.id, nextStatus);
      setConversations((prev) =>
        prev.map((c) => (c.id === activeConversation.id ? { ...c, status: nextStatus } : c))
      );
    },
    [activeConversation]
  );

  const handleJumpToSupport = useCallback(() => {
    const ownSupportId = getSupportConversationId(currentActor.id);
    setDrawerFilter('all');
    setActiveTab('chats');
    setActiveConversationId(ownSupportId);
  }, [currentActor.id]);

  const handleToggleArchiveConversation = useCallback(
    (conversationId: string) => {
      const wasArchived = archivedIds.includes(conversationId);
      triggerHaptic('warning');
      const next = toggleArchiveConversationId(currentActor.id, conversationId);
      setArchivedIds(next);

      if (!wasArchived) {
        notifyInfo('Conversa arquivada.', {
          actionLabel: 'Desfazer',
          durationMs: 8000,
          onAction: () => {
            const latestArchived = getArchivedConversationIds(currentActor.id);
            if (latestArchived.includes(conversationId)) {
              const restored = toggleArchiveConversationId(currentActor.id, conversationId);
              setArchivedIds(restored);
            } else {
              setArchivedIds(latestArchived);
            }
          },
        });
      }
    },
    [archivedIds, currentActor.id, notifyInfo]
  );

  const handleUpdateChatPrefs = useCallback((next: ChatNotificationPrefs) => {
    setChatPrefs(next);
    setChatNotificationPrefs(next);
  }, []);

  const handleSelectDrawerFilter = useCallback((filter: ChatDrawerFilter) => {
    setDrawerFilter(filter);
    setActiveTab('chats');
  }, []);

  const callLogs = useMemo(
    () => collectRecentCallLogs(currentActor.id, conversations, messagesByConv),
    [currentActor.id, conversations, messagesByConv]
  );

  const ownSupportId = getSupportConversationId(currentActor.id);

  const requestsCount = useMemo(() => {
    const archivedSet = new Set(archivedIds);
    return conversations.filter((c) => {
      if (c.id === ownSupportId || archivedSet.has(c.id)) return false;
      return c.unreadCount > 0 || c.initiatedByDme;
    }).length;
  }, [conversations, archivedIds, ownSupportId]);

  const archivedCount = useMemo(() => {
    const archivedSet = new Set(archivedIds);
    return conversations.filter((c) => c.id !== ownSupportId && archivedSet.has(c.id)).length;
  }, [conversations, archivedIds, ownSupportId]);

  const supportUnreadCount = useMemo(() => {
    return conversations
      .filter((c) => c.type === 'support')
      .reduce((sum, c) => sum + Math.max(0, c.unreadCount || 0), 0);
  }, [conversations]);

  // Chamada recebida pode aparecer mesmo quando o modal principal do chat está minimizado
  if (!isOpen && !activeCall) return null;

  return (
    <>
      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Bate-Papo Institucional SIGRE"
          data-chat-platform={platformType}
          className={`fixed inset-x-0 z-[10040] flex items-center justify-center ${
            isFullscreenShell
              ? 'top-[var(--sigre-chat-viewport-top,0px)] h-[var(--sigre-chat-viewport-h,100dvh)] bg-white'
              : 'inset-y-0 bg-[#1E2024]/50 backdrop-blur-xs p-3 md:p-5 lg:p-6'
          }`}
          onClick={!isFullscreenShell ? onClose : undefined}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`relative flex w-full overflow-hidden ${
              isExe
                ? 'h-[100dvh] max-w-none rounded-none border-0 bg-white shadow-none'
                : isApk || isMobileLayout
                  ? 'h-[var(--sigre-chat-viewport-h,100dvh)] max-w-none rounded-none border-0 bg-white'
                  : isNativeAppShell
                    ? 'h-[100dvh] max-w-none rounded-none border-0 bg-white'
                    : 'h-[min(88dvh,840px)] max-w-[1180px] rounded-[24px] bg-white shadow-[var(--shadow-soft-modal)] border border-[#E8E8ED]'
            }`}
          >
            {/* Mobile / APK: Navegação nativa View 1 (Lista) -> View 2 (Sala) */}
            {isMobileLayout ? (
              activeConversationId ? (
                <div className="h-full w-full min-h-0">
                  <ChatRoomView
                    currentActor={currentActor}
                    conversation={activeConversation}
                    messages={activeMessages}
                    isMobileLayout={true}
                    isNativeApp={isNativeAppShell}
                    platformType={platformType}
                    onBackMobile={() => setActiveConversationId(null)}
                    onSendText={handleSendText}
                    onSendAudio={handleSendAudio}
                    onSendMediaFile={handleSendMediaFile}
                    onToggleReaction={handleToggleReaction}
                    onDeleteMessage={handleDeleteMessage}
                    onStartCall={handleStartCall}
                    onToggleSupportStatus={handleToggleSupportStatus}
                    onJumpToSupport={handleJumpToSupport}
                  />
                </div>
              ) : (
                <div className="relative h-full w-full min-h-0">
                  <ChatConversationList
                    currentActor={currentActor}
                    conversations={conversations}
                    contacts={contacts}
                    notes={notes}
                    callLogs={callLogs}
                    archivedIds={archivedIds}
                    drawerFilter={drawerFilter}
                    onClearDrawerFilter={() => setDrawerFilter('all')}
                    onToggleArchiveConversation={handleToggleArchiveConversation}
                    activeConversationId={activeConversationId}
                    activeTab={activeTab}
                    onTabChange={setActiveTab}
                    onSelectConversation={handleSelectConversation}
                    onStartDirectChat={handleStartDirectChat}
                    onPublishNote={async (text) => {
                      const n = await publishChatNote(currentActor, text);
                      setNotes((prev) => [n, ...prev.filter((x) => x.userId !== n.userId)]);
                    }}
                    onClearNote={async () => {
                      await clearOwnChatNote(currentActor.id);
                      setNotes((prev) => prev.filter((x) => x.userId !== currentActor.id));
                    }}
                    onOpenDrawer={() => setIsDrawerOpen(true)}
                    onJumpToSupport={handleJumpToSupport}
                    onCloseHub={onClose}
                    isMobileLayout={true}
                    isNativeApp={isNativeAppShell}
                    platformType={platformType}
                    onlineVisible={onlineVisible}
                  />

                  <ChatNavigationDrawer
                    isOpen={isDrawerOpen}
                    onClose={() => setIsDrawerOpen(false)}
                    actor={currentActor}
                    onlineVisible={onlineVisible}
                    isMobileLayout={true}
                    isNativeApp={isNativeAppShell}
                    activeFilter={drawerFilter}
                    requestsCount={requestsCount}
                    archivedCount={archivedCount}
                    supportUnreadCount={supportUnreadCount}
                    chatPrefs={chatPrefs}
                    onUpdateChatPrefs={handleUpdateChatPrefs}
                    onOpenMeProfile={() => setProfileSheetView('me')}
                    onOpenQrCode={() => setProfileSheetView('qr')}
                    onSelectFilter={handleSelectDrawerFilter}
                    onOpenContacts={() => {
                      setDrawerFilter('all');
                      setActiveTab('contacts');
                    }}
                    onOpenSupport={handleJumpToSupport}
                  />
                </div>
              )
            ) : (
              /* Tablet / Desktop / EXE / Site Web >= 768px: Split responsivo 280px (tablet) -> 340px (desktop) */
              <>
                <div className="relative h-full w-[280px] lg:w-[340px] shrink-0 border-r border-[#E8E8ED] overflow-hidden">
                  <ChatConversationList
                    currentActor={currentActor}
                    conversations={conversations}
                    contacts={contacts}
                    notes={notes}
                    callLogs={callLogs}
                    archivedIds={archivedIds}
                    drawerFilter={drawerFilter}
                    onClearDrawerFilter={() => setDrawerFilter('all')}
                    onToggleArchiveConversation={handleToggleArchiveConversation}
                    activeConversationId={activeConversationId}
                    activeTab={activeTab}
                    onTabChange={setActiveTab}
                    onSelectConversation={handleSelectConversation}
                    onStartDirectChat={handleStartDirectChat}
                    onPublishNote={async (text) => {
                      const n = await publishChatNote(currentActor, text);
                      setNotes((prev) => [n, ...prev.filter((x) => x.userId !== n.userId)]);
                    }}
                    onClearNote={async () => {
                      await clearOwnChatNote(currentActor.id);
                      setNotes((prev) => prev.filter((x) => x.userId !== currentActor.id));
                    }}
                    onOpenDrawer={() => setIsDrawerOpen(true)}
                    onJumpToSupport={handleJumpToSupport}
                    onCloseHub={onClose}
                    isMobileLayout={false}
                    isNativeApp={isNativeAppShell}
                    platformType={platformType}
                    onlineVisible={onlineVisible}
                  />

                  <ChatNavigationDrawer
                    isOpen={isDrawerOpen}
                    onClose={() => setIsDrawerOpen(false)}
                    actor={currentActor}
                    onlineVisible={onlineVisible}
                    isMobileLayout={false}
                    isNativeApp={isNativeAppShell}
                    activeFilter={drawerFilter}
                    requestsCount={requestsCount}
                    archivedCount={archivedCount}
                    supportUnreadCount={supportUnreadCount}
                    chatPrefs={chatPrefs}
                    onUpdateChatPrefs={handleUpdateChatPrefs}
                    onOpenMeProfile={() => setProfileSheetView('me')}
                    onOpenQrCode={() => setProfileSheetView('qr')}
                    onSelectFilter={handleSelectDrawerFilter}
                    onOpenContacts={() => {
                      setDrawerFilter('all');
                      setActiveTab('contacts');
                    }}
                    onOpenSupport={handleJumpToSupport}
                  />
                </div>

                <div className="h-full min-w-0 flex-1">
                  <ChatRoomView
                    currentActor={currentActor}
                    conversation={activeConversation}
                    messages={activeMessages}
                    isMobileLayout={false}
                    isNativeApp={isNativeAppShell}
                    platformType={platformType}
                    onBackMobile={() => setActiveConversationId(null)}
                    onSendText={handleSendText}
                    onSendAudio={handleSendAudio}
                    onSendMediaFile={handleSendMediaFile}
                    onToggleReaction={handleToggleReaction}
                    onDeleteMessage={handleDeleteMessage}
                    onStartCall={handleStartCall}
                    onToggleSupportStatus={handleToggleSupportStatus}
                    onJumpToSupport={handleJumpToSupport}
                  />
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Sheet de Perfil "Eu" e Tela Dedicada de Código QR */}
      <ChatQrProfileSheet
        isOpen={profileSheetView !== null}
        initialView={profileSheetView || 'me'}
        onClose={() => setProfileSheetView(null)}
        actor={currentActor}
        isNativeApp={isNativeAppShell}
        chatPrefs={chatPrefs}
        onUpdateChatPrefs={handleUpdateChatPrefs}
        onPresenceToggle={setOnlineVisible}
        onAvatarUpdated={setCustomAvatarUrl}
      />

      {/* Modal local de Chamadas WebRTC (apenas fallback quando ChatHub é montado fora de App.tsx) */}
      {!onRequestStartCall && (
        <CallOverlayModal
          session={activeCall}
          currentActor={currentActor}
          incomingSignal={latestCallSignal}
          onSendSignal={async (sig) => {
            if (sendCallSignalRef.current) {
              await sendCallSignalRef.current(sig);
            }
          }}
          onCallEnded={handleCallEnded}
        />
      )}
    </>
  );
};
