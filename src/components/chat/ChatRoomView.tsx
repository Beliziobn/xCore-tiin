import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SigreIcon } from '../ui/SigreIcon';
import { useSaveFeedback } from '../ui/SaveFeedbackProvider';
import {
  type ChatCallKind,
  type ChatConversationRecord,
  type ChatMessageRecord,
  CHAT_QUICK_REACTIONS,
  getSavedChatMessageIds,
  isSafeMediaUrl,
  toggleSavedChatMessageId,
} from '../../services/institutionalChatService';
import {
  type ChatActorProfile,
  canInitiateCall,
  classifyChatActor,
  evaluateConversationReplyPermission,
  getActorCargoLabel,
} from '../../utils/chatHierarchy';
import { VoiceMessagePlayer, VoiceRecorderBar } from './VoiceRecorderPlayer';
import type { AppPlatformType } from '../../utils/appEnvironment';
import { triggerHaptic } from '../../utils/haptics';
import { useVisualViewportKeyboard } from '../../hooks/useVisualViewportKeyboard';

interface ChatRoomViewProps {
  currentActor: ChatActorProfile;
  conversation: ChatConversationRecord | null;
  messages: ChatMessageRecord[];
  isMobileLayout: boolean;
  isNativeApp: boolean;
  platformType?: AppPlatformType;
  onBackMobile: () => void;
  onSendText: (text: string, replyToId?: string | null) => Promise<void>;
  onSendAudio: (blob: Blob, durationSec: number, replyToId?: string | null) => Promise<void>;
  onSendMediaFile: (
    file: File,
    kind: 'image' | 'document',
    replyToId?: string | null,
    options?: { quality?: 'standard' | 'hd'; caption?: string }
  ) => Promise<void>;
  onToggleReaction: (messageId: string, emoji: string) => Promise<void>;
  onDeleteMessage?: (message: ChatMessageRecord) => Promise<void>;
  onStartCall: (kind: ChatCallKind) => void;
  onToggleSupportStatus?: (nextStatus: 'open' | 'resolved') => Promise<void>;
  onJumpToSupport: () => void;
}

type ComposerTray = 'none' | 'plus' | 'emoji' | 'pautas' | 'saved';

const EMOJI_CATEGORIES: Array<{ id: string; label: string; emojis: string[] }> = [
  {
    id: 'frequent',
    label: 'Frequentes',
    emojis: ['👍', '❤️', '🙏', '✅', '👏', '😊', '😂', '😮', '😢', '🔥', '📌', '📚'],
  },
  {
    id: 'faces',
    label: 'Expressões',
    emojis: ['😀', '😃', '😄', '😁', '🙂', '😉', '😌', '😍', '🤔', '😅', '🤝', '💪'],
  },
  {
    id: 'school',
    label: 'Escola',
    emojis: ['🏫', '📖', '📝', '📊', '🎓', '✏️', '📅', '📎', '📄', '🔔', '📍', '⭐'],
  },
  {
    id: 'gestures',
    label: 'Gestos',
    emojis: ['👌', '🙌', '👋', '✌️', '🫡', '💯', '✔️', '⏳', '📢', '🎉', '🙌', '🫶'],
  },
];

const QUICK_PAUTA_TEMPLATES = [
  {
    id: 'pauta-1t',
    title: 'Pauta do 1.º Trimestre',
    detail: 'Resumo trimestral de aproveitamento e assiduidade disponível para conferência no SIGRE.',
  },
  {
    id: 'pauta-2t',
    title: 'Pauta do 2.º Trimestre',
    detail: 'Lançamento de notas e avaliação contínua actualizados para validação da Direcção.',
  },
  {
    id: 'pauta-3t',
    title: 'Pauta Final / 3.º Trimestre',
    detail: 'Fecho anual de classificações e estatística escolar SIGE pronto para revisão.',
  },
  {
    id: 'pauta-ponto',
    title: 'Livro de Ponto & Assiduidade',
    detail: 'Relatório de presenças docentes e registo pedagógico da semana lectiva.',
  },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatMessageTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function formatTimelineDivider(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfMsgDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const diffDays = Math.round((startOfToday - startOfMsgDay) / (24 * 60 * 60 * 1000));
    const timeStr = d.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });

    if (diffDays === 0) return `Hoje, ${timeStr}`;
    if (diffDays === 1) return `Ontem, ${timeStr}`;
    return `${d.getDate()}/${d.getMonth() + 1} ÀS ${timeStr}`;
  } catch {
    return '';
  }
}

function shouldShowTimelineDivider(
  prev: ChatMessageRecord | null,
  curr: ChatMessageRecord
): boolean {
  if (!prev) return true;
  const prevMs = new Date(prev.createdAt).getTime();
  const currMs = new Date(curr.createdAt).getTime();
  if (Number.isNaN(prevMs) || Number.isNaN(currMs)) return false;

  const prevDate = new Date(prevMs);
  const currDate = new Date(currMs);
  const differentDay =
    prevDate.getDate() !== currDate.getDate() ||
    prevDate.getMonth() !== currDate.getMonth() ||
    prevDate.getFullYear() !== currDate.getFullYear();

  if (differentDay) return true;
  return currMs - prevMs >= 45 * 60 * 1000;
}

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getMessagePreviewText(m: ChatMessageRecord): string {
  if (m.contentType === 'audio') return 'Mensagem de voz';
  if (m.contentType === 'image') return m.body || 'Fotografia';
  if (m.contentType === 'document') return m.mediaMeta?.fileName || 'Documento';
  return m.body;
}

function formatSafeError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const clean = raw.trim();
  if (
    !clean ||
    /supabase|rpc|pgrst|postgres|sql|42501|bucket|row-level|rls|networkerror|fetch/i.test(clean)
  ) {
    return fallback;
  }
  return clean;
}

function parseLocationMessage(body: string): { label: string; coords?: string; mapUrl?: string } | null {
  if (!/^📍\s*Localização\s*[,·]\s*/i.test(body)) return null;
  const lines = body.split('\n').map((l) => l.trim()).filter(Boolean);
  const label = lines[0].replace(/^📍\s*Localização\s*[,·]\s*/i, '').trim();
  const coordsLine = lines.find((l) => l.startsWith('Coordenadas:'));
  const mapLine = lines.find((l) => l.startsWith('https://maps.google.com/'));
  return {
    label,
    coords: coordsLine?.replace('Coordenadas:', '').trim(),
    mapUrl: mapLine,
  };
}

function parsePautaMessage(body: string): { title: string; school: string; detail: string } | null {
  if (!/^📊\s*SIGRE Pautas\s*[,·]\s*/i.test(body)) return null;
  const lines = body.split('\n').map((l) => l.trim()).filter(Boolean);
  const title = lines[0].replace(/^📊\s*SIGRE Pautas\s*[,·]\s*/i, '').trim();
  const school = (lines[1] || '').replace(/^Unidade:\s*/i, '').trim();
  const detail = lines.slice(2).join(' ').trim();
  return { title, school, detail };
}

export const ChatRoomView: React.FC<ChatRoomViewProps> = ({
  currentActor,
  conversation,
  messages,
  isMobileLayout,
  isNativeApp,
  platformType = isNativeApp ? 'apk' : 'web',
  onBackMobile,
  onSendText,
  onSendAudio,
  onSendMediaFile,
  onToggleReaction,
  onDeleteMessage,
  onStartCall,
  onToggleSupportStatus,
  onJumpToSupport,
}) => {
  const { notifyError } = useSaveFeedback();
  const { isKeyboardOpen } = useVisualViewportKeyboard();
  const [draft, setDraft] = useState('');
  const [replyingTo, setReplyingTo] = useState<ChatMessageRecord | null>(null);
  const [activeTray, setActiveTray] = useState<ComposerTray>('none');
  const [emojiTab, setEmojiTab] = useState<string>('frequent');
  const [composerExpanded, setComposerExpanded] = useState(false);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [reactionPickerMsgId, setReactionPickerMsgId] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; caption?: string } | null>(null);
  const [isGalleryCaptionFocused, setIsGalleryCaptionFocused] = useState(false);
  const [showInfoPanel, setShowInfoPanel] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isSendingLocation, setIsSendingLocation] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [savedMsgIds, setSavedMsgIds] = useState<string[]>(() =>
    conversation ? getSavedChatMessageIds(currentActor.id, conversation.id) : []
  );

  // Pré-visualização rápida de galeria com escolha Padrão Comprimido / HD
  const [pendingGalleryImage, setPendingGalleryImage] = useState<{
    file: File;
    previewUrl: string;
    quality: 'standard' | 'hd';
    caption: string;
  } | null>(null);

  // Estado tátil de Swipe-to-Reply inteligente
  const [swipeState, setSwipeState] = useState<{ msgId: string; offsetX: number } | null>(null);

  const messageListRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const prevConvIdRef = useRef<string | undefined>(conversation?.id);
  const prevMsgCountRef = useRef<number>(messages.length);
  const prevKeyboardOpenRef = useRef<boolean>(isKeyboardOpen);
  const prevTrayRef = useRef<ComposerTray>(activeTray);
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const swipeHapticFiredRef = useRef(false);
  const replyingToRef = useRef<ChatMessageRecord | null>(replyingTo);
  useEffect(() => {
    replyingToRef.current = replyingTo;
  }, [replyingTo]);
  const touchGestureRef = useRef<{
    msgId: string;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    lockedAxis: 'none' | 'horizontal' | 'vertical';
  } | null>(null);

  // Tokens oficiais monocromáticos + Coral Institucional (#E05A4F)
  const accentBg = 'bg-[#E05A4F]';
  const accentBgHover = 'hover:bg-[#C94237]';
  const accentHex = '#E05A4F';
  const accentText = 'text-[#E05A4F]';
  const accentSoftBg = 'bg-[#E05A4F]/10';
  const accentSoftHover = 'hover:bg-[#E05A4F]/10';
  const accentRing = 'focus-within:ring-[#E05A4F]/30';
  const roomHeaderSurface = 'bg-[#FFFFFF]';

  const actorTier = classifyChatActor(currentActor);
  const isDme = actorTier === 'dme';

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    setReplyingTo(null);
    setActiveTray('none');
    setComposerExpanded(false);
    setIsRecordingVoice(false);
    setReactionPickerMsgId(null);
    setSavedMsgIds(conversation ? getSavedChatMessageIds(currentActor.id, conversation.id) : []);
  }, [conversation?.id, currentActor.id]);

  // Libertar ObjectURL da pré-visualização da galeria ao trocar/fechar
  useEffect(() => {
    return () => {
      if (pendingGalleryImage?.previewUrl) {
        URL.revokeObjectURL(pendingGalleryImage.previewUrl);
      }
    };
  }, [pendingGalleryImage?.previewUrl]);

  useEffect(() => {
    const convChanged = prevConvIdRef.current !== conversation?.id;
    const msgGrew = messages.length > prevMsgCountRef.current;
    const keyboardOpened = !prevKeyboardOpenRef.current && isKeyboardOpen;
    const trayOpened = prevTrayRef.current === 'none' && activeTray !== 'none';

    prevConvIdRef.current = conversation?.id;
    prevMsgCountRef.current = messages.length;
    prevKeyboardOpenRef.current = isKeyboardOpen;
    prevTrayRef.current = activeTray;

    if (convChanged) {
      isNearBottomRef.current = true;
      const timer = window.setTimeout(() => {
        endRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
      }, 0);
      return () => window.clearTimeout(timer);
    }

    const latestMsg = messages[messages.length - 1];
    const isOwnNewMessage = msgGrew && latestMsg?.senderId === currentActor.id;

    const shouldScroll =
      (msgGrew && (isNearBottomRef.current || isOwnNewMessage)) ||
      ((keyboardOpened || trayOpened) && (isNearBottomRef.current || isInputFocused));

    if (!shouldScroll) return;

    const timer = window.setTimeout(() => {
      endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }, keyboardOpened || trayOpened ? 75 : 0);
    return () => window.clearTimeout(timer);
  }, [messages, conversation?.id, currentActor.id, isKeyboardOpen, activeTray, isInputFocused]);

  const messageById = useMemo(() => {
    const map = new Map<string, ChatMessageRecord>();
    for (const m of messages) map.set(m.id, m);
    return map;
  }, [messages]);

  const savedSet = useMemo(() => new Set(savedMsgIds), [savedMsgIds]);

  const savedMessages = useMemo(
    () => messages.filter((m) => savedSet.has(m.id)),
    [messages, savedSet]
  );

  const sharedMedia = useMemo(
    () =>
      messages.filter(
        (m) =>
          (m.contentType === 'image' || m.contentType === 'document') &&
          isSafeMediaUrl(m.mediaUrl)
      ),
    [messages]
  );

  if (!conversation) {
    return (
      <div
        data-chat-env={platformType}
        className="flex h-full flex-col items-center justify-center bg-white px-8 text-center"
      >
        <div className={`flex h-16 w-16 items-center justify-center rounded-[20px] bg-[#F3F5F8] ${accentText}`}>
          <SigreIcon name="verified_user" size={30} />
        </div>
        <h3 className="mt-4 text-lg font-bold tracking-tight text-[#1E2024]">
          Bate-Papo Institucional SIGRE
        </h3>
        <p className="mt-1.5 max-w-sm text-sm text-[#6E6E73]">
          Selecione uma conversa para começar.
        </p>
      </div>
    );
  }

  const replyPermission = evaluateConversationReplyPermission(currentActor, {
    id: conversation.id,
    type: conversation.type,
    initiatedByDme: conversation.initiatedByDme,
    schoolId: conversation.schoolId,
    status: conversation.status,
    otherParticipant: conversation.otherParticipant,
  });

  const allowCalls = canInitiateCall(currentActor, {
    id: conversation.id,
    type: conversation.type,
    initiatedByDme: conversation.initiatedByDme,
    schoolId: conversation.schoolId,
    status: conversation.status,
    otherParticipant: conversation.otherParticipant,
  });

  const isTypingCollapsed =
    ((isMobileLayout && isInputFocused) || draft.trim().length > 0) && !composerExpanded;

  const handleSendSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = draft.trim();
    if (!clean || !replyPermission.allowed) return;
    triggerHaptic('selection');
    setDraft('');
    setComposerExpanded(false);
    setActiveTray('none');
    const targetReply = replyingTo?.id || null;
    setReplyingTo(null);
    try {
      await onSendText(clean, targetReply);
      triggerHaptic('success');
    } catch (err) {
      notifyError(formatSafeError(err, 'Não foi possível enviar a mensagem.'));
    }
  };

  const handleSendQuickLike = async () => {
    if (!replyPermission.allowed || isUploading) return;
    triggerHaptic('selection');
    setActiveTray('none');
    const targetReply = replyingTo?.id || null;
    setReplyingTo(null);
    try {
      await onSendText('👍', targetReply);
    } catch (err) {
      notifyError(formatSafeError(err, 'Não foi possível enviar a reacção rápida.'));
    }
  };

  const handleGalleryFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setActiveTray('none');
    const previewUrl = URL.createObjectURL(file);
    setPendingGalleryImage({
      file,
      previewUrl,
      quality: 'standard',
      caption: '',
    });
  };

  const handleConfirmPendingImage = async () => {
    if (!pendingGalleryImage || isUploading) return;
    const { file, quality, caption } = pendingGalleryImage;
    setPendingGalleryImage(null);
    setIsUploading(true);
    const targetReply = replyingTo?.id || null;
    setReplyingTo(null);
    try {
      await onSendMediaFile(file, 'image', targetReply, { quality, caption });
    } catch (err) {
      notifyError(formatSafeError(err, 'Não foi possível enviar a fotografia.'));
    } finally {
      setIsUploading(false);
    }
  };

  const handleFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: 'image' | 'document'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setActiveTray('none');
    setIsUploading(true);
    const targetReply = replyingTo?.id || null;
    setReplyingTo(null);
    try {
      await onSendMediaFile(file, kind, targetReply);
    } catch (err) {
      notifyError(formatSafeError(err, 'Não foi possível enviar o anexo.'));
    } finally {
      setIsUploading(false);
    }
  };

  const handleSendVoice = useCallback(
    async (blob: Blob, durationSec: number) => {
      setIsRecordingVoice(false);
      const targetReply = replyingToRef.current?.id || null;
      setReplyingTo(null);
      try {
        await onSendAudio(blob, durationSec, targetReply);
      } catch (err) {
        notifyError(formatSafeError(err, 'Não foi possível enviar a mensagem de voz.'));
      }
    },
    [onSendAudio, notifyError]
  );

  const handleShareLocation = async () => {
    if (!replyPermission.allowed || isSendingLocation) return;
    setIsSendingLocation(true);
    setActiveTray('none');

    const schoolLabel = currentActor.schoolName || 'Direcção Municipal da Educação de Quêssua, Malanje';
    const fallbackCoords = '-9.5403, 16.3410';

    const sendFormattedLocation = async (coords: string, label: string) => {
      const cleanCoords = coords.replace(/\s+/g, '');
      const payload = [
        `📍 Localização · ${label}`,
        `Coordenadas: ${coords}`,
        `https://maps.google.com/?q=${cleanCoords}`,
      ].join('\n');
      const targetReply = replyingTo?.id || null;
      setReplyingTo(null);
      await onSendText(payload, targetReply);
    };

    try {
      if (typeof navigator !== 'undefined' && navigator.geolocation) {
        const coords = await new Promise<string>((resolve) => {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              resolve(`${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`);
            },
            () => resolve(fallbackCoords),
            { enableHighAccuracy: false, timeout: 4500, maximumAge: 60000 }
          );
        });
        await sendFormattedLocation(coords, schoolLabel);
      } else {
        await sendFormattedLocation(fallbackCoords, schoolLabel);
      }
    } catch (err) {
      notifyError(formatSafeError(err, 'Não foi possível partilhar a localização.'));
    } finally {
      setIsSendingLocation(false);
    }
  };

  const handleSharePautaTemplate = async (template: (typeof QUICK_PAUTA_TEMPLATES)[number]) => {
    if (!replyPermission.allowed) return;
    setActiveTray('none');
    const unitLabel = currentActor.schoolName || 'Direcção Municipal da Educação de Quêssua';
    const payload = [
      `📊 SIGRE Pautas · ${template.title}`,
      `Unidade: ${unitLabel}`,
      template.detail,
    ].join('\n');
    const targetReply = replyingTo?.id || null;
    setReplyingTo(null);
    try {
      await onSendText(payload, targetReply);
    } catch (err) {
      notifyError(formatSafeError(err, 'Não foi possível partilhar a pauta.'));
    }
  };

  const handleToggleSaveMessage = (msgId: string) => {
    const next = toggleSavedChatMessageId(currentActor.id, conversation.id, msgId);
    setSavedMsgIds(next);
  };

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleBubbleTouchStart = (e: React.TouchEvent, msg: ChatMessageRecord) => {
    const t = e.touches[0];
    if (!t) return;
    swipeHapticFiredRef.current = false;
    touchGestureRef.current = {
      msgId: msg.id,
      startX: t.clientX,
      startY: t.clientY,
      lastX: t.clientX,
      lastY: t.clientY,
      lockedAxis: 'none',
    };
    clearLongPress();
    longPressTimerRef.current = setTimeout(() => {
      setReactionPickerMsgId(msg.id);
      triggerHaptic('selection');
    }, 400);
  };

  const handleBubbleTouchMove = (e: React.TouchEvent, msg: ChatMessageRecord, isOwn: boolean) => {
    const g = touchGestureRef.current;
    const t = e.touches[0];
    if (!g || !t || g.msgId !== msg.id) return;

    const deltaX = t.clientX - g.startX;
    const deltaY = t.clientY - g.startY;
    g.lastX = t.clientX;
    g.lastY = t.clientY;

    if (Math.abs(deltaX) > 8 || Math.abs(deltaY) > 8) {
      clearLongPress();
    }

    if (g.lockedAxis === 'none') {
      if (Math.abs(deltaY) > 12 && Math.abs(deltaY) >= Math.abs(deltaX)) {
        g.lockedAxis = 'vertical';
        return;
      }
      if (Math.abs(deltaX) > 12 && Math.abs(deltaX) > Math.abs(deltaY) * 1.6) {
        g.lockedAxis = 'horizontal';
      }
    }

    if (g.lockedAxis === 'horizontal' && replyPermission.allowed) {
      // Direção natural de deslize: mensagens próprias desliza para a esquerda, recebidas para a direita
      const clamped = isOwn
        ? Math.max(-64, Math.min(0, deltaX))
        : Math.min(64, Math.max(0, deltaX));
      if (!swipeHapticFiredRef.current && Math.abs(deltaX) > 52) {
        swipeHapticFiredRef.current = true;
        triggerHaptic('selection');
      }
      setSwipeState({ msgId: msg.id, offsetX: clamped });
    }
  };

  const handleBubbleTouchEnd = (msg: ChatMessageRecord) => {
    clearLongPress();
    const g = touchGestureRef.current;
    touchGestureRef.current = null;
    setSwipeState(null);

    if (!g || g.msgId !== msg.id || !replyPermission.allowed) return;
    const deltaX = g.lastX - g.startX;
    const deltaY = g.lastY - g.startY;

    // Swipe-to-Reply inteligente: exige deslocamento horizontal dominante (>1.6x vertical e >52px)
    if (Math.abs(deltaX) > Math.abs(deltaY) * 1.6 && Math.abs(deltaX) > 52) {
      if (!swipeHapticFiredRef.current) {
        triggerHaptic('selection');
      }
      setReplyingTo(msg);
      inputRef.current?.focus();
    }
  };

  const handleInsertEmoji = (emoji: string) => {
    triggerHaptic('selection');
    setDraft((prev) => `${prev}${emoji}`);
    inputRef.current?.focus();
  };

  const peerSubtitle =
    conversation.type === 'support'
      ? isDme && conversation.otherParticipant
        ? `${getActorCargoLabel(conversation.otherParticipant)}${
            conversation.otherParticipant.schoolName
              ? `, ${conversation.otherParticipant.schoolName}`
              : ''
          }`
        : 'Canal Oficial DME, Atendimento Técnico'
      : conversation.otherParticipant
        ? `${getActorCargoLabel(conversation.otherParticipant)}${
            conversation.otherParticipant.schoolName
              ? `, ${conversation.otherParticipant.schoolName}`
              : ''
          }`
        : 'Conversa Institucional';

  return (
    <div
      data-chat-env={platformType}
      className="relative flex h-full min-h-0 w-full overflow-hidden bg-white"
    >
      {/* Main chat column */}
      <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
        {/* Top Room Header */}
        <header
          className={`flex items-center justify-between gap-2 border-b border-[#E8E8ED] ${roomHeaderSurface} px-3.5 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] shrink-0`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {isMobileLayout && (
              <button
                type="button"
                onClick={onBackMobile}
                aria-label="Voltar à lista de conversas"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#383B42] hover:bg-[#F3F5F8] active:scale-95 transition-all"
              >
                <SigreIcon name="arrow_back" size={20} />
              </button>
            )}

            {conversation.type === 'support' && !isDme ? (
              <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${accentBg} text-white`}>
                <SigreIcon name="help" size={20} />
              </div>
            ) : conversation.otherParticipant?.avatarUrl ? (
              <img
                src={conversation.otherParticipant.avatarUrl}
                alt={conversation.title}
                referrerPolicy="no-referrer"
                className="h-10 w-10 shrink-0 rounded-full object-cover border border-[#E8E8ED]"
              />
            ) : (
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#1E2024] text-xs font-bold text-white">
                {getInitials(conversation.title)}
              </div>
            )}

            <div className="min-w-0">
              <h3 className="truncate text-sm font-bold text-[#1E2024]">{conversation.title}</h3>
              <p className="truncate text-[11px] font-medium text-[#6E6E73]">{peerSubtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {allowCalls && (
              <>
                <button
                  type="button"
                  onClick={() => onStartCall('voice')}
                  aria-label="Iniciar chamada de voz"
                  title="Chamada de voz"
                  className={`flex h-9 w-9 items-center justify-center rounded-full ${accentText} ${accentSoftHover} active:scale-95 transition-all`}
                >
                  <SigreIcon name="call" size={18} />
                </button>
                <button
                  type="button"
                  onClick={() => onStartCall('video')}
                  aria-label="Iniciar chamada de vídeo"
                  title="Chamada de vídeo"
                  className={`flex h-9 w-9 items-center justify-center rounded-full ${accentText} ${accentSoftHover} active:scale-95 transition-all`}
                >
                  <SigreIcon name="videocam" size={19} />
                </button>
              </>
            )}

            {isDme && conversation.type === 'support' && onToggleSupportStatus && (
              <button
                type="button"
                onClick={() =>
                  void onToggleSupportStatus(
                    conversation.status === 'resolved' ? 'open' : 'resolved'
                  ).catch((err) =>
                    notifyError(formatSafeError(err, 'Não foi possível actualizar o atendimento.'))
                  )
                }
                title={
                  conversation.status === 'resolved'
                    ? 'Reabrir atendimento'
                    : 'Marcar como resolvido'
                }
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                  conversation.status === 'resolved'
                    ? 'bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED]'
                    : 'bg-[#1E2024] text-white hover:bg-[#383B42]'
                }`}
              >
                {conversation.status === 'resolved' ? (
                  <>
                    <SigreIcon name="refresh" size={14} />
                    <span className="hidden sm:inline">Reabrir</span>
                  </>
                ) : (
                  <>
                    <SigreIcon name="check_circle" size={14} filled />
                    <span className="hidden sm:inline">Resolver</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowInfoPanel((prev) => !prev)}
              aria-label="Detalhes da conversa"
              title="Detalhes"
              className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
                showInfoPanel
                  ? `${accentBg} text-white`
                  : `${accentText} ${accentSoftHover}`
              }`}
            >
              <SigreIcon name="info" size={18} />
            </button>
          </div>
        </header>

        {/* Banner discreto de Rede Offline */}
        {!isOnline && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center justify-center gap-2 bg-[#E05A4F]/10 border-b border-[#E05A4F]/20 px-4 py-2 text-xs font-semibold text-[#C94237] shrink-0"
          >
            <SigreIcon name="wifi_off" size={14} className="shrink-0" />
            <span>Sem ligação à Internet — envio pendente</span>
          </div>
        )}

        {/* Message List */}
        <div
          ref={messageListRef}
          onScroll={() => {
            const el = messageListRef.current;
            if (!el) return;
            const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
            isNearBottomRef.current = distanceFromBottom <= 140;
          }}
          className="flex-1 min-h-0 overflow-y-auto px-3.5 sm:px-5 py-4 space-y-1 bg-white"
          onClick={() => {
            setReactionPickerMsgId(null);
            if (activeTray !== 'none') setActiveTray('none');
          }}
        >
          {messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#F3F5F8] text-[#6E6E73] font-bold text-base">
                {conversation.type === 'support' ? (
                  <SigreIcon name="help" size={24} className={accentText} />
                ) : (
                  getInitials(conversation.title)
                )}
              </div>
              <p className="mt-3 text-sm font-bold text-[#1E2024]">{conversation.title}</p>
              <p className="mt-1 max-w-xs text-xs text-[#6E6E73]">
                {conversation.type === 'support'
                  ? 'Envie a sua dúvida à Direcção.'
                  : 'Envie uma mensagem para começar.'}
              </p>
            </div>
          ) : (
            messages.map((msg, idx) => {
              const isOwn = msg.senderId === currentActor.id;
              const prevMsg = idx > 0 ? messages[idx - 1] : null;
              const nextMsg = idx < messages.length - 1 ? messages[idx + 1] : null;

              const showDivider = shouldShowTimelineDivider(prevMsg, msg);
              const nextHasDivider = nextMsg ? shouldShowTimelineDivider(msg, nextMsg) : false;

              const samePrev =
                !showDivider &&
                Boolean(prevMsg) &&
                prevMsg!.senderId === msg.senderId &&
                prevMsg!.contentType !== 'call_log' &&
                !msg.replyToId;
              const sameNext =
                !nextHasDivider &&
                Boolean(nextMsg) &&
                nextMsg!.senderId === msg.senderId &&
                nextMsg!.contentType !== 'call_log' &&
                !nextMsg!.replyToId;

              const dividerNode = showDivider ? (
                <div className="my-3.5 flex justify-center">
                  <span className="rounded-full bg-[#F3F5F8] px-3 py-0.5 text-[11px] font-semibold tracking-wide text-[#6E6E73]">
                    {formatTimelineDivider(msg.createdAt)}
                  </span>
                </div>
              ) : null;

              // Log de chamada centrado
              if (msg.contentType === 'call_log') {
                const isVideoLog = msg.mediaMeta?.callKind === 'video';
                return (
                  <React.Fragment key={msg.id}>
                    {dividerNode}
                    <div className="my-3 flex justify-center">
                      <div className="inline-flex items-center gap-2 rounded-full bg-[#F3F5F8] px-3.5 py-1.5 text-xs font-medium text-[#383B42]">
                        {isVideoLog ? (
                          <SigreIcon name="videocam" size={14} className={accentText} />
                        ) : (
                          <SigreIcon name="call" size={14} className={accentText} />
                        )}
                        <span>{msg.body}</span>
                        <span className="text-[10px] text-[#6E6E73]">
                          · {formatMessageTime(msg.createdAt)}
                        </span>
                      </div>
                    </div>
                  </React.Fragment>
                );
              }

              const quoted = msg.replyToId ? messageById.get(msg.replyToId) : null;
              const locationCard =
                msg.contentType === 'text' ? parseLocationMessage(msg.body) : null;
              const pautaCard =
                msg.contentType === 'text' && !locationCard ? parsePautaMessage(msg.body) : null;
              const isSaved = savedSet.has(msg.id);

              const reactionEntries: string[] = Object.values(msg.reactions || {}).filter(
                (v): v is string => typeof v === 'string' && v.length > 0
              );
              const reactionCounts = reactionEntries.reduce<Record<string, number>>((acc, emoji) => {
                acc[emoji] = (acc[emoji] || 0) + 1;
                return acc;
              }, {});
              const reactionList = Object.entries(reactionCounts);

              // Geometria exata de agrupamento Messenger: 20px nos cantos externos, 4px nos internos adjacentes
              const bubbleRadius = isOwn
                ? `rounded-l-[20px] ${samePrev ? 'rounded-tr-[4px]' : 'rounded-tr-[20px]'} ${
                    sameNext ? 'rounded-br-[4px]' : 'rounded-br-[20px]'
                  }`
                : `rounded-r-[20px] ${samePrev ? 'rounded-tl-[4px]' : 'rounded-tl-[20px]'} ${
                    sameNext ? 'rounded-bl-[4px]' : 'rounded-bl-[20px]'
                  }`;

              const isTopEdge = idx <= 1;
              const swipeOffset = swipeState?.msgId === msg.id ? swipeState.offsetX : 0;

              return (
                <React.Fragment key={msg.id}>
                  {dividerNode}
                  <div
                    onTouchStart={(e) => handleBubbleTouchStart(e, msg)}
                    onTouchMove={(e) => handleBubbleTouchMove(e, msg, isOwn)}
                    onTouchEnd={() => handleBubbleTouchEnd(msg)}
                    onTouchCancel={() => {
                      clearLongPress();
                      touchGestureRef.current = null;
                      setSwipeState(null);
                    }}
                    className={`group relative flex flex-col ${isOwn ? 'items-end' : 'items-start'} ${
                      samePrev ? 'mt-0.5' : 'mt-2.5'
                    } ${reactionList.length > 0 ? 'mb-3.5' : ''}`}
                    style={
                      swipeOffset !== 0
                        ? { transform: `translateX(${swipeOffset}px)`, transition: 'none' }
                        : { transition: 'transform 180ms ease-out' }
                    }
                  >
                    {/* Indicador visual discreto de Swipe-to-Reply */}
                    {Math.abs(swipeOffset) > 16 && (
                      <span
                        aria-hidden="true"
                        className={`pointer-events-none absolute top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-full ${accentSoftBg} ${accentText} ${
                          isOwn ? '-right-9' : '-left-9'
                        }`}
                      >
                        <SigreIcon name="reply" size={14} />
                      </span>
                    )}

                    {/* Nome do remetente no 1.º balão recebido do grupo */}
                    {!isOwn && !samePrev && !quoted && (
                      <span className="mb-1 ml-2 text-[11px] font-semibold text-[#6E6E73]">
                        {msg.senderName}
                      </span>
                    )}

                    {/* Citação visual ACIMA do balão */}
                    {quoted && (
                      <div
                        className={`flex flex-col max-w-[80%] sm:max-w-[68%] ${
                          isOwn ? 'items-end' : 'items-start'
                        }`}
                      >
                        <span className="mb-1 inline-flex items-center gap-1 px-1.5 text-[11px] font-medium text-[#6E6E73]">
                          <SigreIcon name="reply" size={12} />
                          <span>
                            {isOwn
                              ? `Respondeste a ${
                                  quoted.senderId === currentActor.id ? 'ti mesmo' : quoted.senderName
                                }`
                              : `${msg.senderName} respondeu a ${
                                  quoted.senderId === currentActor.id ? 'ti' : quoted.senderName
                                }`}
                          </span>
                        </span>
                        <div className="-mb-2 max-w-full rounded-[16px] bg-[#F3F5F8] px-3 pt-1.5 pb-3 text-xs text-[#6E6E73] border border-[#E8E8ED]">
                          <p className="truncate">{getMessagePreviewText(quoted)}</p>
                        </div>
                      </div>
                    )}

                    <div
                      className={`relative flex items-center gap-1.5 max-w-[86%] sm:max-w-[74%] ${
                        isOwn ? 'flex-row-reverse' : 'flex-row'
                      }`}
                    >
                      {/* Bubble principal (r_outer = 20px, padding = 10px/14px -> r_inner = 10px) */}
                      <div
                        className={`relative px-3.5 py-2.5 text-sm leading-relaxed select-text ${bubbleRadius} ${
                          isOwn
                            ? `${accentBg} text-white`
                            : 'bg-[#F3F5F8] text-[#1E2024]'
                        }`}
                      >
                        {/* Audio message */}
                        {msg.contentType === 'audio' && isSafeMediaUrl(msg.mediaUrl) ? (
                          <VoiceMessagePlayer
                            messageId={msg.id}
                            audioUrl={msg.mediaUrl!}
                            durationSec={msg.mediaMeta?.durationSec}
                            isOwn={isOwn}
                          />
                        ) : msg.contentType === 'image' && isSafeMediaUrl(msg.mediaUrl) ? (
                          <div className="space-y-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setLightboxImage({ url: msg.mediaUrl!, caption: msg.body })
                              }
                              className="block overflow-hidden rounded-[10px] focus:outline-none"
                            >
                              <img
                                src={msg.mediaUrl!}
                                alt={msg.mediaMeta?.fileName || 'Fotografia enviada'}
                                className="max-h-64 w-auto rounded-[10px] object-cover hover:opacity-95 transition-opacity"
                              />
                            </button>
                            {msg.body && <p className="whitespace-pre-wrap break-words">{msg.body}</p>}
                          </div>
                        ) : msg.contentType === 'document' && isSafeMediaUrl(msg.mediaUrl) ? (
                          <a
                            href={msg.mediaUrl!}
                            download={msg.mediaMeta?.fileName || 'documento'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`flex items-center gap-3 rounded-[10px] p-2 transition-colors ${
                              isOwn
                                ? 'bg-white/15 hover:bg-white/20 text-white'
                                : 'bg-white hover:bg-[#F3F5F8] text-[#1E2024] border border-[#E8E8ED]'
                            }`}
                          >
                            <div
                              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] ${
                                isOwn ? 'bg-white/20 text-white' : `${accentSoftBg} ${accentText}`
                              }`}
                            >
                              <SigreIcon name="description" size={19} />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-bold">
                                {msg.mediaMeta?.fileName || msg.body || 'Documento anexo'}
                              </p>
                              <p
                                className={`text-[11px] ${
                                  isOwn ? 'text-white/75' : 'text-[#6E6E73]'
                                }`}
                              >
                                {formatFileSize(msg.mediaMeta?.fileSize) || 'Transferir'}
                              </p>
                            </div>
                            <SigreIcon name="download" size={16} className="shrink-0 opacity-80" />
                          </a>
                        ) : locationCard ? (
                          <div className="space-y-2 min-w-[210px]">
                            <div className="flex items-start gap-2.5">
                              <span
                                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                                  isOwn ? 'bg-white/20 text-white' : 'bg-white text-[#1E2024]'
                                }`}
                              >
                                <SigreIcon name="location_on" size={18} />
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-bold leading-snug">{locationCard.label}</p>
                                {locationCard.coords && (
                                  <p
                                    className={`mt-0.5 text-[11px] tabular-nums ${
                                      isOwn ? 'text-white/80' : 'text-[#6E6E73]'
                                    }`}
                                  >
                                    {locationCard.coords}
                                  </p>
                                )}
                              </div>
                            </div>
                            {locationCard.mapUrl && (
                              <a
                                href={locationCard.mapUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`inline-flex w-full items-center justify-center gap-1.5 rounded-[10px] px-3 py-1.5 text-xs font-semibold transition-colors ${
                                  isOwn
                                    ? 'bg-white/20 text-white hover:bg-white/30'
                                    : 'bg-white text-[#1E2024] border border-[#E8E8ED] hover:bg-[#F3F5F8]'
                                }`}
                              >
                                <SigreIcon name="open_in_new" size={14} />
                                <span>Abrir no Mapa</span>
                              </a>
                            )}
                          </div>
                        ) : pautaCard ? (
                          <div className="space-y-1.5 min-w-[210px]">
                            <div className="flex items-center gap-2">
                              <span
                                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                                  isOwn ? 'bg-white/20 text-white' : 'bg-[#E05A4F]/10 text-[#E05A4F]'
                                }`}
                              >
                                <SigreIcon name="school" size={16} />
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-bold">{pautaCard.title}</p>
                                {pautaCard.school && (
                                  <p
                                    className={`truncate text-[10.5px] ${
                                      isOwn ? 'text-white/80' : 'text-[#6E6E73]'
                                    }`}
                                  >
                                    {pautaCard.school}
                                  </p>
                                )}
                              </div>
                            </div>
                            {pautaCard.detail && (
                              <p className={`text-xs leading-relaxed ${isOwn ? 'text-white/95' : 'text-[#383B42]'}`}>
                                {pautaCard.detail}
                              </p>
                            )}
                          </div>
                        ) : (
                          <p className="whitespace-pre-wrap break-words">{msg.body}</p>
                        )}

                        {/* Timestamp + read/pending tick + indicador guardado */}
                        {(!sameNext || isSaved || msg.pending) && (
                          <div
                            className={`mt-1 flex items-center justify-end gap-1 text-[10px] tabular-nums ${
                              isOwn ? 'text-white/75' : 'text-[#6E6E73]'
                            }`}
                          >
                            {isSaved && <SigreIcon name="bookmark" size={11} filled />}
                            <span>{formatMessageTime(msg.createdAt)}</span>
                            {isOwn &&
                              (msg.pending ? (
                                <SigreIcon name="schedule" size={13} className="text-white/90" />
                              ) : (
                                <SigreIcon
                                  name="done_all"
                                  size={13}
                                  className={msg.readAt ? 'text-white' : 'text-white/65'}
                                />
                              ))}
                          </div>
                        )}

                        {/* Badge de reações ancorado no canto inferior com margem segura */}
                        {reactionList.length > 0 && (
                          <div
                            className={`absolute -bottom-3 ${
                              isOwn ? 'left-2' : 'right-2'
                            } inline-flex items-center gap-1 rounded-full bg-white px-1.5 py-0.5 text-xs shadow-[var(--shadow-soft-pill)] border border-[#E8E8ED]`}
                          >
                            {reactionList.map(([emoji, count]) => (
                              <button
                                key={emoji}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  triggerHaptic('selection');
                                  void onToggleReaction(msg.id, emoji).catch(() =>
                                    notifyError('Não foi possível registar a reacção agora.')
                                  );
                                }}
                                className="inline-flex items-center gap-0.5 text-[11px] leading-none hover:scale-110 active:scale-[0.97] transition-transform"
                              >
                                <span>{emoji}</span>
                                {count > 1 && (
                                  <span className="text-[10px] font-bold text-[#383B42]">
                                    {count}
                                  </span>
                                )}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Ações táteis sem dependência exclusiva de hover */}
                      <div className="flex items-center gap-0.5 opacity-60 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            triggerHaptic('selection');
                            setReactionPickerMsgId((curr) => (curr === msg.id ? null : msg.id));
                          }}
                          aria-label="Reagir ou responder à mensagem"
                          className="flex h-7 w-7 items-center justify-center rounded-full text-[#6E6E73] hover:bg-[#F3F5F8] hover:text-[#1E2024] active:scale-[0.97] transition-all"
                        >
                          <SigreIcon name="sentiment_satisfied" size={15} />
                        </button>
                        {replyPermission.allowed && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              triggerHaptic('selection');
                              setReplyingTo(msg);
                              inputRef.current?.focus();
                            }}
                            aria-label="Responder / citar mensagem"
                            className="hidden sm:flex h-7 w-7 items-center justify-center rounded-full text-[#6E6E73] hover:bg-[#F3F5F8] hover:text-[#1E2024] active:scale-[0.97] transition-all"
                          >
                            <SigreIcon name="reply" size={15} />
                          </button>
                        )}
                      </div>

                      {/* Barra flutuante inteligente (posiciona abaixo nas 2 primeiras mensagens para nunca cortar) */}
                      {reactionPickerMsgId === msg.id && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className={`absolute z-30 flex items-center gap-1 rounded-full bg-white px-2 py-1 shadow-[var(--shadow-soft-modal)] border border-[#E8E8ED] ${
                            isTopEdge ? 'top-full mt-1.5' : 'bottom-full mb-1.5'
                          } ${isOwn ? 'right-0' : 'left-0'}`}
                        >
                          {CHAT_QUICK_REACTIONS.map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => {
                                triggerHaptic('selection');
                                setReactionPickerMsgId(null);
                                void onToggleReaction(msg.id, emoji).catch(() =>
                                  notifyError('Não foi possível registar a reacção agora.')
                                );
                              }}
                              className="flex h-8 w-8 items-center justify-center rounded-full text-base hover:bg-[#F3F5F8] active:scale-[0.97] transition-transform"
                            >
                              {emoji}
                            </button>
                          ))}

                          <span className="mx-0.5 h-5 w-px bg-[#E8E8ED]" />

                          {replyPermission.allowed && (
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic('selection');
                                setReactionPickerMsgId(null);
                                setReplyingTo(msg);
                                inputRef.current?.focus();
                              }}
                              className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-semibold text-[#383B42] hover:bg-[#F3F5F8] active:scale-[0.97] transition-all"
                            >
                              <SigreIcon name="reply" size={14} />
                              <span>Responder</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic('selection');
                              handleToggleSaveMessage(msg.id);
                              setReactionPickerMsgId(null);
                            }}
                            aria-label={isSaved ? 'Remover dos guardados' : 'Guardar mensagem'}
                            title={isSaved ? 'Remover dos guardados' : 'Guardar'}
                            className={`flex h-8 w-8 items-center justify-center rounded-full active:scale-[0.97] transition-all ${
                              isSaved
                                ? `${accentSoftBg} ${accentText}`
                                : 'text-[#6E6E73] hover:bg-[#F3F5F8]'
                            }`}
                          >
                            <SigreIcon name="bookmark" size={15} filled={isSaved} />
                          </button>

                          {isOwn && msg.contentType !== 'call_log' && onDeleteMessage && (
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic('warning');
                                setReactionPickerMsgId(null);
                                void onDeleteMessage(msg).catch(() =>
                                  notifyError('Não foi possível eliminar a mensagem.')
                                );
                              }}
                              aria-label="Eliminar mensagem"
                              title="Eliminar"
                              className="flex h-8 w-8 items-center justify-center rounded-full text-[#C94237] hover:bg-[#FDECEB] active:scale-[0.97] transition-all"
                            >
                              <SigreIcon name="delete" size={15} />
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {isOwn && msg.pending && (
                      <span className="mt-1 inline-flex items-center gap-1 px-1 text-[11px] font-medium text-[#6E6E73]">
                        <SigreIcon name="schedule" size={12} />
                        <span>A aguardar rede</span>
                      </span>
                    )}
                  </div>
                </React.Fragment>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        {/* Hidden file inputs */}
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={handleGalleryFilePick}
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => handleFileChange(e, 'image')}
        />
        <input
          ref={docInputRef}
          type="file"
          accept=".pdf,.docx,.xlsx,.doc,.xls,application/pdf"
          className="hidden"
          onChange={(e) => handleFileChange(e, 'document')}
        />

        {/* Composer Area */}
        <div className="shrink-0 border-t border-[#E8E8ED] bg-white px-2.5 sm:px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {!replyPermission.allowed ? (
            /* Aviso institucional limpo (ex.: Professor a ler mensagem enviada pela DME) */
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-[16px] bg-[#F3F5F8] px-4 py-3 border border-[#E8E8ED]">
              <div className="flex items-start gap-2.5">
                <SigreIcon name="lock" size={16} className="mt-0.5 shrink-0 text-[#6E6E73]" />
                <p className="text-xs font-medium leading-relaxed text-[#383B42]">
                  {replyPermission.blockedReason}
                </p>
              </div>
              <button
                type="button"
                onClick={onJumpToSupport}
                className={`shrink-0 inline-flex items-center justify-center gap-1.5 rounded-full ${accentBg} px-3.5 py-2 text-xs font-semibold text-white ${accentBgHover} transition-colors`}
              >
                <SigreIcon name="help" size={14} />
                <span>Suporte Técnico</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {/* Barra de citação activa */}
              {replyingTo && (
                <div className="flex items-center justify-between gap-2 rounded-[16px] bg-[#F3F5F8] px-3.5 py-2 text-xs">
                  <div className="min-w-0">
                    <p className={`font-bold ${accentText}`}>
                      A responder a {replyingTo.senderName}
                    </p>
                    <p className="truncate text-[#383B42]">{getMessagePreviewText(replyingTo)}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyingTo(null)}
                    aria-label="Cancelar citação"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#6E6E73] hover:bg-[#E8E8ED]"
                  >
                    <SigreIcon name="close" size={15} />
                  </button>
                </div>
              )}

              {/* Voice Recorder OR Barra de Composição 4-Ícones Messenger */}
              {isRecordingVoice ? (
                <VoiceRecorderBar
                  onSendAudio={handleSendVoice}
                  onCancel={() => setIsRecordingVoice(false)}
                  accentColor={accentHex}
                />
              ) : (
                <form onSubmit={handleSendSubmit} className="flex items-center gap-1.5">
                  {/* Esquerda: 4 ícones rápidos circulares (+, Câmara, Galeria, Microfone) — recolhem para botão único + de 36px ao focar/digitar em mobile */}
                  {isTypingCollapsed ? (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        setComposerExpanded(true);
                      }}
                      aria-label="Expandir atalhos de mídia"
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${accentSoftBg} ${accentText} hover:opacity-90 active:scale-[0.97] transition-all`}
                    >
                      <SigreIcon name="add" size={19} />
                    </button>
                  ) : (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          setActiveTray((curr) => (curr === 'plus' ? 'none' : 'plus'));
                        }}
                        disabled={isUploading}
                        aria-label={activeTray === 'plus' ? 'Fechar gaveta de opções' : 'Abrir mais opções'}
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-all duration-200 ${
                          activeTray === 'plus'
                            ? `${accentBg} text-white rotate-45`
                            : `${accentSoftBg} ${accentText} hover:opacity-90 active:scale-[0.97]`
                        }`}
                      >
                        <SigreIcon name="add" size={19} />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          setActiveTray('none');
                          cameraInputRef.current?.click();
                        }}
                        disabled={isUploading}
                        aria-label="Tirar fotografia com câmara"
                        title="Câmara"
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${accentText} ${accentSoftHover} active:scale-[0.97] transition-all`}
                      >
                        <SigreIcon name="photo_camera" size={19} />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          setActiveTray('none');
                          galleryInputRef.current?.click();
                        }}
                        disabled={isUploading}
                        aria-label="Escolher imagem da galeria"
                        title="Galeria"
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${accentText} ${accentSoftHover} active:scale-[0.97] transition-all`}
                      >
                        <SigreIcon name="image" size={19} />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          setActiveTray('none');
                          setIsRecordingVoice(true);
                        }}
                        disabled={isUploading}
                        aria-label="Gravar mensagem de voz"
                        title="Microfone"
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${accentText} ${accentSoftHover} active:scale-[0.97] transition-all`}
                      >
                        <SigreIcon name="mic" size={19} />
                      </button>
                    </div>
                  )}

                  {/* Centro: Campo em pílula arredondada (16px anti-zoom) com botão Emoji embutido à direita */}
                  <div
                    className={`flex flex-1 min-w-0 items-center gap-1 rounded-full bg-[#F3F5F8] pl-3.5 pr-1.5 py-1 focus-within:ring-2 ${accentRing} transition-all`}
                  >
                    <input
                      ref={inputRef}
                      type="text"
                      value={draft}
                      onChange={(e) => {
                        setDraft(e.target.value);
                        if (e.target.value.trim().length > 0 && composerExpanded) {
                          setComposerExpanded(false);
                        }
                      }}
                      onFocus={() => {
                        setIsInputFocused(true);
                        setComposerExpanded(false);
                        if (activeTray === 'plus' || activeTray === 'pautas' || activeTray === 'saved') {
                          setActiveTray('none');
                        }
                      }}
                      onBlur={() => setIsInputFocused(false)}
                      disabled={isUploading}
                      placeholder={
                        isUploading
                          ? 'A enviar anexo...'
                          : isSendingLocation
                            ? 'A obter localização...'
                            : 'Mensagem'
                      }
                      className="w-full min-w-0 bg-transparent py-1 text-[16px] leading-snug text-[#1E2024] placeholder:text-[#6E6E73] focus:outline-none"
                    />

                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        setActiveTray((curr) => (curr === 'emoji' ? 'none' : 'emoji'));
                      }}
                      aria-label="Inserir emoji"
                      title="Emojis"
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full active:scale-[0.97] transition-all ${
                        activeTray === 'emoji'
                          ? `${accentBg} text-white`
                          : `${accentText} hover:bg-[#E8E8ED]`
                      }`}
                    >
                      <SigreIcon name="sentiment_satisfied" size={19} />
                    </button>
                  </div>

                  {/* Direita: Reação Rápida 👍 quando vazio -> alterna para Enviar quando há texto */}
                  {draft.trim() ? (
                    <button
                      type="submit"
                      disabled={isUploading}
                      aria-label="Enviar mensagem"
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${accentBg} text-white shadow-[var(--shadow-soft-pill)] ${accentBgHover} active:scale-[0.97] transition-all`}
                    >
                      <SigreIcon name="send" size={17} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleSendQuickLike}
                      disabled={isUploading}
                      aria-label="Enviar reação rápida"
                      title="Enviar 👍"
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${accentText} ${accentSoftHover} active:scale-[0.97] transition-all`}
                    >
                      <SigreIcon name="thumb_up" size={19} />
                    </button>
                  )}
                </form>
              )}

              {/* Gaveta `+` (4 ícones circulares temáticos) */}
              {activeTray === 'plus' && !isRecordingVoice && (
                <div className="grid grid-cols-4 gap-2 rounded-[20px] bg-[#F3F5F8] px-3 py-4 border border-[#E8E8ED]">
                  <button
                    type="button"
                    onClick={handleShareLocation}
                    disabled={isSendingLocation}
                    className="flex flex-col items-center gap-1.5 text-[#383B42] hover:text-[#1E2024]"
                  >
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#1E2024] text-white shadow-[var(--shadow-soft-pill)] active:scale-95 transition-transform">
                      <SigreIcon name="location_on" size={20} />
                    </span>
                    <span className="text-[11px] font-semibold">Localização</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => docInputRef.current?.click()}
                    disabled={isUploading}
                    className="flex flex-col items-center gap-1.5 text-[#383B42] hover:text-[#1E2024]"
                  >
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#383B42] text-white shadow-[var(--shadow-soft-pill)] active:scale-95 transition-transform">
                      <SigreIcon name="attach_file" size={20} />
                    </span>
                    <span className="text-[11px] font-semibold">Ficheiros</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTray('pautas')}
                    className="flex flex-col items-center gap-1.5 text-[#383B42] hover:text-[#1E2024]"
                  >
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#E05A4F]/12 text-[#E05A4F] shadow-[var(--shadow-soft-pill)] active:scale-95 transition-transform">
                      <SigreIcon name="school" size={20} />
                    </span>
                    <span className="text-[11px] font-semibold">Pautas / Notas</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTray('saved')}
                    className="flex flex-col items-center gap-1.5 text-[#383B42] hover:text-[#1E2024]"
                  >
                    <span className={`flex h-12 w-12 items-center justify-center rounded-full ${accentBg} text-white shadow-[var(--shadow-soft-pill)] active:scale-95 transition-transform`}>
                      <SigreIcon name="bookmark" size={20} />
                    </span>
                    <span className="text-[11px] font-semibold">
                      Guardado{savedMessages.length > 0 ? ` (${savedMessages.length})` : ''}
                    </span>
                  </button>
                </div>
              )}

              {/* Seletor Inline de Emojis por Categoria */}
              {activeTray === 'emoji' && !isRecordingVoice && (
                <div className="rounded-[20px] bg-[#F3F5F8] p-3 border border-[#E8E8ED] space-y-2.5">
                  <div className="flex items-center justify-between gap-1.5 overflow-x-auto no-scrollbar">
                    {EMOJI_CATEGORIES.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setEmojiTab(cat.id)}
                        className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition-colors ${
                          emojiTab === cat.id
                            ? `${accentBg} text-white`
                            : 'bg-white text-[#383B42] hover:bg-[#E8E8ED]'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-6 sm:grid-cols-12 gap-1">
                    {(
                      EMOJI_CATEGORIES.find((c) => c.id === emojiTab) || EMOJI_CATEGORIES[0]
                    ).emojis.map((emoji, i) => (
                      <button
                        key={`${emojiTab}-${i}`}
                        type="button"
                        onClick={() => handleInsertEmoji(emoji)}
                        className="flex h-9 items-center justify-center rounded-[10px] text-xl hover:bg-white active:scale-110 transition-all"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Sub-painel Institucional: Pautas / Notas */}
              {activeTray === 'pautas' && !isRecordingVoice && (
                <div className="rounded-[20px] bg-[#F3F5F8] p-3 border border-[#E8E8ED] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#1E2024]">
                      Partilhar Pautas / Notas
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTray('plus')}
                      className="text-xs font-semibold text-[#6E6E73] hover:text-[#1E2024]"
                    >
                      Voltar
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {QUICK_PAUTA_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => void handleSharePautaTemplate(tpl)}
                        className="flex items-start gap-2.5 rounded-[10px] bg-white p-2.5 text-left border border-[#E8E8ED] hover:border-[#383B42]/30 transition-colors"
                      >
                        <SigreIcon name="school" size={16} className="mt-0.5 shrink-0 text-[#E05A4F]" />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-[#1E2024]">{tpl.title}</p>
                          <p className="line-clamp-2 text-[11px] text-[#6E6E73]">{tpl.detail}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Sub-painel: Mensagens e Documentos Guardados */}
              {activeTray === 'saved' && !isRecordingVoice && (
                <div className="rounded-[20px] bg-[#F3F5F8] p-3 border border-[#E8E8ED] space-y-2 max-h-52 overflow-y-auto">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#1E2024]">
                      Guardado nesta conversa ({savedMessages.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTray('plus')}
                      className="text-xs font-semibold text-[#6E6E73] hover:text-[#1E2024]"
                    >
                      Voltar
                    </button>
                  </div>
                  {savedMessages.length === 0 ? (
                    <p className="py-4 text-center text-xs text-[#6E6E73]">
                      Toque longamente numa mensagem para guardar.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {savedMessages.map((sm) => (
                        <div
                          key={sm.id}
                          className="flex items-center justify-between gap-2 rounded-[10px] bg-white px-3 py-2 border border-[#E8E8ED]"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[11px] font-bold text-[#383B42]">
                              {sm.senderName}, {formatMessageTime(sm.createdAt)}
                            </p>
                            <p className="truncate text-xs text-[#6E6E73]">
                              {getMessagePreviewText(sm)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleToggleSaveMessage(sm.id)}
                            aria-label="Remover dos guardados"
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#6E6E73] hover:bg-[#F3F5F8] hover:text-[#E05A4F]"
                          >
                            <SigreIcon name="close" size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Pré-visualização Rápida de Galeria com escolha de qualidade (Padrão Comprimido / HD) */}
      {pendingGalleryImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pré-visualizar fotografia antes de enviar"
          className="fixed inset-x-0 z-[10065] flex items-end sm:items-center justify-center bg-[#1E2024]/70 backdrop-blur-xs p-0 sm:p-4 overflow-hidden"
          style={{
            top: 'var(--sigre-chat-viewport-top, 0px)',
            height: 'var(--sigre-chat-viewport-h, 100dvh)',
          }}
          onClick={() => {
            setIsGalleryCaptionFocused(false);
            setPendingGalleryImage(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex w-full max-w-md max-h-full flex-col overflow-hidden rounded-t-[24px] sm:rounded-[24px] bg-white shadow-[var(--shadow-soft-modal)] border border-[#E8E8ED]"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#E8E8ED]">
              <div>
                <h4 className="text-sm font-bold text-[#1E2024]">Enviar fotografia</h4>
                <p className="text-[11px] text-[#6E6E73]">
                  {pendingGalleryImage.file.name}, {formatFileSize(pendingGalleryImage.file.size)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setIsGalleryCaptionFocused(false);
                  setPendingGalleryImage(null);
                }}
                aria-label="Cancelar envio de fotografia"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F3F5F8] text-[#383B42] active:scale-[0.97] transition-transform duration-150"
              >
                <SigreIcon name="close" size={16} />
              </button>
            </div>

            <div
              className={`bg-[#1E2024] flex items-center justify-center p-3 transition-[max-height] duration-200 ${
                isGalleryCaptionFocused ? 'max-h-[28dvh]' : 'max-h-[46dvh]'
              }`}
            >
              <img
                src={pendingGalleryImage.previewUrl}
                alt="Pré-visualização da galeria"
                className={`w-auto rounded-[12px] object-contain transition-[max-height] duration-200 ${
                  isGalleryCaptionFocused ? 'max-h-[24dvh]' : 'max-h-[42dvh]'
                }`}
              />
            </div>

            <div className="p-4 space-y-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {/* Selector de qualidade Padrão Comprimido vs HD */}
              <div className="flex items-center justify-between gap-2 rounded-[14px] bg-[#F3F5F8] p-1">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setPendingGalleryImage((prev) =>
                      prev ? { ...prev, quality: 'standard' } : null
                    );
                  }}
                  className={`flex-1 rounded-[10px] py-2 text-xs font-semibold transition-all duration-150 active:scale-[0.97] ${
                    pendingGalleryImage.quality === 'standard'
                      ? 'bg-white text-[#1E2024] shadow-[var(--shadow-soft-pill)]'
                      : 'text-[#6E6E73] hover:text-[#1E2024]'
                  }`}
                >
                  Padrão Comprimido
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setPendingGalleryImage((prev) => (prev ? { ...prev, quality: 'hd' } : null));
                  }}
                  className={`flex-1 rounded-[10px] py-2 text-xs font-semibold transition-all duration-150 active:scale-[0.97] ${
                    pendingGalleryImage.quality === 'hd'
                      ? 'bg-white text-[#1E2024] shadow-[var(--shadow-soft-pill)]'
                      : 'text-[#6E6E73] hover:text-[#1E2024]'
                  }`}
                >
                  HD (Alta Definição)
                </button>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={pendingGalleryImage.caption}
                  onFocus={() => setIsGalleryCaptionFocused(true)}
                  onBlur={() => setIsGalleryCaptionFocused(false)}
                  onChange={(e) =>
                    setPendingGalleryImage((prev) =>
                      prev ? { ...prev, caption: e.target.value } : null
                    )
                  }
                  placeholder="Adicionar legenda (opcional)..."
                  className={`flex-1 rounded-full bg-[#F3F5F8] px-4 py-2.5 text-[16px] text-[#1E2024] placeholder:text-[#6E6E73] focus:outline-none focus:ring-2 ${accentRing}`}
                />
                <button
                  type="button"
                  onClick={() => {
                    setIsGalleryCaptionFocused(false);
                    triggerHaptic('success');
                    void handleConfirmPendingImage();
                  }}
                  className={`inline-flex h-11 items-center gap-1.5 rounded-full ${accentBg} ${accentBgHover} px-5 text-xs font-bold text-white shadow-[var(--shadow-soft-cta)] active:scale-95 transition-all`}
                >
                  <SigreIcon name="send" size={16} />
                  <span>Enviar</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Painel lateral de Detalhes (`i`): overlay/drawer sobreposto em < 1180px (tablet/mobile), coluna fixa em >= 1180px */}
      {showInfoPanel && (
        <>
          <div
            aria-hidden="true"
            onClick={() => setShowInfoPanel(false)}
            className="absolute inset-0 z-20 bg-[#1E2024]/30 backdrop-blur-[1px] min-[1180px]:hidden"
          />
          <aside className="absolute inset-y-0 right-0 z-30 w-full max-w-[320px] shadow-[var(--shadow-soft-modal)] min-[1180px]:static min-[1180px]:z-auto min-[1180px]:w-[290px] min-[1180px]:max-w-none min-[1180px]:shadow-none min-[1180px]:shrink-0 flex flex-col border-l border-[#E8E8ED] bg-white">
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-[#E8E8ED]">
              <h4 className="text-sm font-bold text-[#1E2024]">Detalhes da Conversa</h4>
              <button
                type="button"
                onClick={() => setShowInfoPanel(false)}
                aria-label="Fechar detalhes"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED] transition-colors"
              >
                <SigreIcon name="close" size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-5">
              <div className="flex flex-col items-center text-center">
                {conversation.type === 'support' && !isDme ? (
                  <div className={`flex h-16 w-16 items-center justify-center rounded-full ${accentBg} text-white`}>
                    <SigreIcon name="help" size={26} />
                  </div>
                ) : conversation.otherParticipant?.avatarUrl ? (
                  <img
                    src={conversation.otherParticipant.avatarUrl}
                    alt={conversation.title}
                    referrerPolicy="no-referrer"
                    className="h-16 w-16 rounded-full object-cover border border-[#E8E8ED]"
                  />
                ) : (
                  <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#1E2024] text-lg font-bold text-white">
                    {getInitials(conversation.title)}
                  </div>
                )}
                <h5 className="mt-3 text-base font-bold text-[#1E2024]">{conversation.title}</h5>
                <p className="mt-0.5 text-xs text-[#6E6E73]">{peerSubtitle}</p>
              </div>

              <div className="rounded-[16px] bg-[#F3F5F8] p-3.5 text-xs text-[#383B42] space-y-1.5 border border-[#E8E8ED]">
                <p className="font-bold text-[#1E2024]">Privacidade SIGRE</p>
                <p>
                  {conversation.type === 'support'
                    ? 'Canal oficial da Direcção Municipal.'
                    : conversation.initiatedByDme
                      ? 'Apenas Directores e Subdirectores podem responder.'
                      : 'Comunicação interna autorizada pela escola.'}
                </p>
              </div>

              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#6E6E73] mb-2">
                  Mídia e Documentos ({sharedMedia.length})
                </p>
                {sharedMedia.length === 0 ? (
                  <p className="text-xs text-[#6E6E73]">Nenhum anexo partilhado.</p>
                ) : (
                  <div className="space-y-2">
                    {sharedMedia.slice(-8).reverse().map((item) =>
                      item.contentType === 'image' ? (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setLightboxImage({ url: item.mediaUrl!, caption: item.body })}
                          className="w-full overflow-hidden rounded-[12px] border border-[#E8E8ED]"
                        >
                          <img
                            src={item.mediaUrl!}
                            alt="Mídia partilhada"
                            className="h-28 w-full object-cover"
                          />
                        </button>
                      ) : (
                        <a
                          key={item.id}
                          href={item.mediaUrl!}
                          download={item.mediaMeta?.fileName || 'documento'}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-2.5 rounded-[12px] bg-[#F3F5F8] p-2.5 text-xs font-semibold text-[#1E2024] hover:bg-[#E8E8ED]"
                        >
                          <SigreIcon name="description" size={16} className={`shrink-0 ${accentText}`} />
                          <span className="truncate flex-1">
                            {item.mediaMeta?.fileName || 'Documento'}
                          </span>
                          <SigreIcon name="download" size={14} className="shrink-0 text-[#6E6E73]" />
                        </a>
                      )
                    )}
                  </div>
                )}
              </div>
            </div>
          </aside>
        </>
      )}

      {/* Lightbox para visualização de fotografias */}
      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Visualização de fotografia"
          className="fixed inset-0 z-[10065] flex flex-col items-center justify-center bg-[#1E2024]/92 p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div className="absolute top-4 right-4 flex items-center gap-2">
            <a
              href={lightboxImage.url}
              download={`sigre-foto-${Date.now()}.jpg`}
              onClick={(e) => e.stopPropagation()}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
              aria-label="Transferir fotografia"
            >
              <SigreIcon name="download" size={19} />
            </a>
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
              aria-label="Fechar visualização"
            >
              <SigreIcon name="close" size={19} />
            </button>
          </div>
          <img
            src={lightboxImage.url}
            alt={lightboxImage.caption || 'Fotografia'}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[82vh] max-w-[92vw] rounded-[16px] object-contain shadow-[var(--shadow-soft-modal)]"
          />
          {lightboxImage.caption && (
            <p className="mt-3 max-w-lg text-center text-sm text-white/85">
              {lightboxImage.caption}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
