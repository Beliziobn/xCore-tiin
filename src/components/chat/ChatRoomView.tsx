import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Camera,
  CheckCheck,
  CheckCircle2,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  GraduationCap,
  HelpCircle,
  Image as ImageIcon,
  Info,
  Lock,
  MapPin,
  Mic,
  Paperclip,
  Phone,
  Plus,
  Reply,
  RotateCcw,
  Send,
  ShieldCheck,
  Smile,
  ThumbsUp,
  Video,
  WifiOff,
  X,
} from 'lucide-react';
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

function parseLocationMessage(body: string): { label: string; coords?: string; mapUrl?: string } | null {
  if (!body.startsWith('📍 Localização · ')) return null;
  const lines = body.split('\n').map((l) => l.trim()).filter(Boolean);
  const label = lines[0].replace('📍 Localização · ', '').trim();
  const coordsLine = lines.find((l) => l.startsWith('Coordenadas:'));
  const mapLine = lines.find((l) => l.startsWith('https://maps.google.com/'));
  return {
    label,
    coords: coordsLine?.replace('Coordenadas:', '').trim(),
    mapUrl: mapLine,
  };
}

function parsePautaMessage(body: string): { title: string; school: string; detail: string } | null {
  if (!body.startsWith('📊 SIGRE Pautas · ')) return null;
  const lines = body.split('\n').map((l) => l.trim()).filter(Boolean);
  const title = lines[0].replace('📊 SIGRE Pautas · ', '').trim();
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
  onStartCall,
  onToggleSupportStatus,
  onJumpToSupport,
}) => {
  const [draft, setDraft] = useState('');
  const [replyingTo, setReplyingTo] = useState<ChatMessageRecord | null>(null);
  const [activeTray, setActiveTray] = useState<ComposerTray>('none');
  const [emojiTab, setEmojiTab] = useState<string>('frequent');
  const [composerExpanded, setComposerExpanded] = useState(false);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [reactionPickerMsgId, setReactionPickerMsgId] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; caption?: string } | null>(null);
  const [showInfoPanel, setShowInfoPanel] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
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

  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchGestureRef = useRef<{
    msgId: string;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    lockedAxis: 'none' | 'horizontal' | 'vertical';
  } | null>(null);

  // Tokens dedicados: Site Web (#f75142) vs APK/EXE Nativo (#E05A4F)
  const accentBg = isNativeApp ? 'bg-[#E05A4F]' : 'bg-[#f75142]';
  const accentBgHover = isNativeApp ? 'hover:bg-[#cf4c41]' : 'hover:bg-[#e04335]';
  const accentHex = isNativeApp ? '#E05A4F' : '#f75142';
  const accentText = isNativeApp ? 'text-[#E05A4F]' : 'text-[#f75142]';
  const accentSoftBg = isNativeApp ? 'bg-[#E05A4F]/10' : 'bg-[#f75142]/10';
  const accentSoftHover = isNativeApp ? 'hover:bg-[#E05A4F]/10' : 'hover:bg-[#f75142]/10';
  const accentRing = isNativeApp ? 'focus-within:ring-[#E05A4F]/30' : 'focus-within:ring-[#f75142]/30';
  const roomHeaderSurface = isNativeApp ? 'bg-[#FFFFFF]' : 'bg-[#FAFAFC]/90';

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
    setUploadError(null);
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
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, conversation?.id]);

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
        <div className={`flex h-16 w-16 items-center justify-center rounded-3xl bg-[#F3F5F8] ${accentText}`}>
          <ShieldCheck className="h-8 w-8" />
        </div>
        <h3 className="mt-4 text-lg font-bold tracking-tight text-slate-900">
          Bate-Papo Institucional SIGRE
        </h3>
        <p className="mt-1.5 max-w-sm text-sm text-slate-500">
          Selecione uma conversa à esquerda ou abra o canal oficial Suporte Técnico SIGRE para enviar mensagens, áudios, fotos e documentos.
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

  const isTypingCollapsed = draft.trim().length > 0 && !composerExpanded;

  const handleSendSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = draft.trim();
    if (!clean || !replyPermission.allowed) return;
    setDraft('');
    setComposerExpanded(false);
    setActiveTray('none');
    setUploadError(null);
    const targetReply = replyingTo?.id || null;
    setReplyingTo(null);
    try {
      await onSendText(clean, targetReply);
    } catch (err: any) {
      setUploadError(err?.message || 'Não foi possível enviar a mensagem.');
    }
  };

  const handleSendQuickLike = async () => {
    if (!replyPermission.allowed || isUploading) return;
    setActiveTray('none');
    setUploadError(null);
    const targetReply = replyingTo?.id || null;
    setReplyingTo(null);
    try {
      await onSendText('👍', targetReply);
    } catch (err: any) {
      setUploadError(err?.message || 'Não foi possível enviar a reação rápida.');
    }
  };

  const handleGalleryFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setActiveTray('none');
    setUploadError(null);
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
    setUploadError(null);
    setIsUploading(true);
    const targetReply = replyingTo?.id || null;
    setReplyingTo(null);
    try {
      await onSendMediaFile(file, 'image', targetReply, { quality, caption });
    } catch (err: any) {
      setUploadError(err?.message || 'Falha ao carregar fotografia.');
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
    setUploadError(null);
    setIsUploading(true);
    const targetReply = replyingTo?.id || null;
    setReplyingTo(null);
    try {
      await onSendMediaFile(file, kind, targetReply);
    } catch (err: any) {
      setUploadError(err?.message || 'Falha ao carregar anexo.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleSendVoice = async (blob: Blob, durationSec: number) => {
    setIsRecordingVoice(false);
    setUploadError(null);
    const targetReply = replyingTo?.id || null;
    setReplyingTo(null);
    try {
      await onSendAudio(blob, durationSec, targetReply);
    } catch (err: any) {
      setUploadError(err?.message || 'Falha ao enviar áudio.');
    }
  };

  const handleShareLocation = async () => {
    if (!replyPermission.allowed || isSendingLocation) return;
    setIsSendingLocation(true);
    setActiveTray('none');
    setUploadError(null);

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
    } catch (err: any) {
      setUploadError(err?.message || 'Não foi possível partilhar a localização.');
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
    } catch (err: any) {
      setUploadError(err?.message || 'Não foi possível partilhar a referência de pauta.');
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
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(14);
        } catch {
          // ignore
        }
      }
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
      setReplyingTo(msg);
      inputRef.current?.focus();
    }
  };

  const handleInsertEmoji = (emoji: string) => {
    setDraft((prev) => `${prev}${emoji}`);
    inputRef.current?.focus();
  };

  const peerSubtitle =
    conversation.type === 'support'
      ? isDme && conversation.otherParticipant
        ? `${getActorCargoLabel(conversation.otherParticipant)}${
            conversation.otherParticipant.schoolName
              ? ` · ${conversation.otherParticipant.schoolName}`
              : ''
          }`
        : 'Canal Oficial DME · Atendimento Técnico'
      : conversation.otherParticipant
        ? `${getActorCargoLabel(conversation.otherParticipant)}${
            conversation.otherParticipant.schoolName
              ? ` · ${conversation.otherParticipant.schoolName}`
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
          className={`flex items-center justify-between gap-2 border-b border-slate-100 ${roomHeaderSurface} px-3.5 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] shrink-0`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {isMobileLayout && (
              <button
                type="button"
                onClick={onBackMobile}
                aria-label="Voltar à lista de conversas"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-700 hover:bg-[#F3F5F8] active:scale-95 transition-all"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
            )}

            {conversation.type === 'support' && !isDme ? (
              <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${accentBg} text-white`}>
                <HelpCircle className="h-5 w-5" />
              </div>
            ) : conversation.otherParticipant?.avatarUrl ? (
              <img
                src={conversation.otherParticipant.avatarUrl}
                alt={conversation.title}
                referrerPolicy="no-referrer"
                className="h-10 w-10 shrink-0 rounded-full object-cover border border-slate-200"
              />
            ) : (
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-800 text-xs font-bold text-white">
                {getInitials(conversation.title)}
              </div>
            )}

            <div className="min-w-0">
              <h3 className="truncate text-sm font-bold text-slate-950">{conversation.title}</h3>
              <p className="truncate text-[11px] font-medium text-slate-500">{peerSubtitle}</p>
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
                  <Phone className="h-4.5 w-4.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onStartCall('video')}
                  aria-label="Iniciar chamada de vídeo"
                  title="Chamada de vídeo"
                  className={`flex h-9 w-9 items-center justify-center rounded-full ${accentText} ${accentSoftHover} active:scale-95 transition-all`}
                >
                  <Video className="h-4.5 w-4.5" />
                </button>
              </>
            )}

            {isDme && conversation.type === 'support' && onToggleSupportStatus && (
              <button
                type="button"
                onClick={() =>
                  onToggleSupportStatus(
                    conversation.status === 'resolved' ? 'open' : 'resolved'
                  )
                }
                title={
                  conversation.status === 'resolved'
                    ? 'Reabrir atendimento'
                    : 'Marcar como resolvido'
                }
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                  conversation.status === 'resolved'
                    ? 'bg-amber-50 text-amber-700 hover:bg-amber-100'
                    : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                }`}
              >
                {conversation.status === 'resolved' ? (
                  <>
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Reabrir</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" />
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
              <Info className="h-4.5 w-4.5" />
            </button>
          </div>
        </header>

        {/* Banner discreto de Rede Offline */}
        {!isOnline && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center justify-center gap-2 bg-[#E05A4F]/10 border-b border-[#E05A4F]/20 px-4 py-2 text-xs font-semibold text-[#B93C32] shrink-0"
          >
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            <span>Sem ligação à Internet — mensagens serão enviadas assim que voltar</span>
          </div>
        )}

        {/* Message List */}
        <div
          className="flex-1 min-h-0 overflow-y-auto px-3.5 sm:px-5 py-4 space-y-1 bg-white"
          onClick={() => {
            setReactionPickerMsgId(null);
            if (activeTray !== 'none') setActiveTray('none');
          }}
        >
          {messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#F3F5F8] text-slate-500 font-bold text-base">
                {conversation.type === 'support' ? (
                  <HelpCircle className={`h-6 w-6 ${accentText}`} />
                ) : (
                  getInitials(conversation.title)
                )}
              </div>
              <p className="mt-3 text-sm font-bold text-slate-900">{conversation.title}</p>
              <p className="mt-1 max-w-xs text-xs text-slate-500">
                {conversation.type === 'support'
                  ? 'Envie a sua dúvida, fotografia, áudio ou documento leve. A equipa da Direcção Municipal responde por aqui.'
                  : 'Inicie a conversa institucional. As mensagens ficam sincronizadas em tempo real.'}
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
                  <span className="rounded-full bg-[#F3F5F8]/80 px-3 py-0.5 text-[11px] font-semibold tracking-wide text-slate-400">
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
                      <div className="inline-flex items-center gap-2 rounded-full bg-[#F3F5F8] px-3.5 py-1.5 text-xs font-medium text-slate-600">
                        {isVideoLog ? (
                          <Video className={`h-3.5 w-3.5 ${accentText}`} />
                        ) : (
                          <Phone className={`h-3.5 w-3.5 ${accentText}`} />
                        )}
                        <span>{msg.body}</span>
                        <span className="text-[10px] text-slate-400">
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
                        <Reply className="h-3.5 w-3.5" />
                      </span>
                    )}

                    {/* Nome do remetente no 1.º balão recebido do grupo */}
                    {!isOwn && !samePrev && !quoted && (
                      <span className="mb-1 ml-2 text-[11px] font-semibold text-slate-500">
                        {msg.senderName}
                      </span>
                    )}

                    {/* Citação visual ACIMA do balão (Referência image_6MxS-n.png) */}
                    {quoted && (
                      <div
                        className={`flex flex-col max-w-[80%] sm:max-w-[68%] ${
                          isOwn ? 'items-end' : 'items-start'
                        }`}
                      >
                        <span className="mb-1 inline-flex items-center gap-1 px-1.5 text-[11px] font-medium text-slate-400">
                          <Reply className="h-3 w-3" />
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
                        <div className="-mb-2 max-w-full rounded-2xl bg-[#F3F5F8]/85 px-3 pt-1.5 pb-3 text-xs text-slate-500 border border-slate-200/70">
                          <p className="truncate">{getMessagePreviewText(quoted)}</p>
                        </div>
                      </div>
                    )}

                    <div
                      className={`relative flex items-center gap-1.5 max-w-[86%] sm:max-w-[74%] ${
                        isOwn ? 'flex-row-reverse' : 'flex-row'
                      }`}
                    >
                      {/* Bubble principal */}
                      <div
                        className={`relative px-3.5 py-2.5 text-sm leading-relaxed select-text ${bubbleRadius} ${
                          isOwn
                            ? `${accentBg} text-white`
                            : 'bg-[#F3F5F8] text-[#1F1F1F]'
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
                              className="block overflow-hidden rounded-2xl focus:outline-none"
                            >
                              <img
                                src={msg.mediaUrl!}
                                alt={msg.mediaMeta?.fileName || 'Fotografia enviada'}
                                className="max-h-64 w-auto rounded-2xl object-cover hover:opacity-95 transition-opacity"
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
                            className={`flex items-center gap-3 rounded-xl p-2 transition-colors ${
                              isOwn
                                ? 'bg-white/15 hover:bg-white/20 text-white'
                                : 'bg-white hover:bg-slate-50 text-slate-900 border border-slate-200/80'
                            }`}
                          >
                            <div
                              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                                isOwn ? 'bg-white/20 text-white' : `${accentSoftBg} ${accentText}`
                              }`}
                            >
                              <FileText className="h-5 w-5" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-bold">
                                {msg.mediaMeta?.fileName || msg.body || 'Documento anexo'}
                              </p>
                              <p
                                className={`text-[11px] ${
                                  isOwn ? 'text-white/75' : 'text-slate-500'
                                }`}
                              >
                                {formatFileSize(msg.mediaMeta?.fileSize) || 'Toque para transferir'}
                              </p>
                            </div>
                            <Download className="h-4 w-4 shrink-0 opacity-80" />
                          </a>
                        ) : locationCard ? (
                          <div className="space-y-2 min-w-[210px]">
                            <div className="flex items-start gap-2.5">
                              <span
                                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                                  isOwn ? 'bg-white/20 text-white' : 'bg-emerald-50 text-emerald-600'
                                }`}
                              >
                                <MapPin className="h-4.5 w-4.5" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-bold leading-snug">{locationCard.label}</p>
                                {locationCard.coords && (
                                  <p
                                    className={`mt-0.5 text-[11px] tabular-nums ${
                                      isOwn ? 'text-white/80' : 'text-slate-500'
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
                                className={`inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                                  isOwn
                                    ? 'bg-white/20 text-white hover:bg-white/30'
                                    : 'bg-white text-slate-800 border border-slate-200 hover:bg-slate-50'
                                }`}
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                                <span>Abrir no Mapa</span>
                              </a>
                            )}
                          </div>
                        ) : pautaCard ? (
                          <div className="space-y-1.5 min-w-[210px]">
                            <div className="flex items-center gap-2">
                              <span
                                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                                  isOwn ? 'bg-white/20 text-white' : 'bg-amber-50 text-amber-700'
                                }`}
                              >
                                <GraduationCap className="h-4 w-4" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-bold">{pautaCard.title}</p>
                                {pautaCard.school && (
                                  <p
                                    className={`truncate text-[10.5px] ${
                                      isOwn ? 'text-white/80' : 'text-slate-500'
                                    }`}
                                  >
                                    {pautaCard.school}
                                  </p>
                                )}
                              </div>
                            </div>
                            {pautaCard.detail && (
                              <p className={`text-xs leading-relaxed ${isOwn ? 'text-white/95' : 'text-slate-700'}`}>
                                {pautaCard.detail}
                              </p>
                            )}
                          </div>
                        ) : (
                          <p className="whitespace-pre-wrap break-words">{msg.body}</p>
                        )}

                        {/* Timestamp + read tick + indicador guardado */}
                        {(!sameNext || isSaved) && (
                          <div
                            className={`mt-1 flex items-center justify-end gap-1 text-[10px] tabular-nums ${
                              isOwn ? 'text-white/75' : 'text-slate-400'
                            }`}
                          >
                            {isSaved && <Bookmark className="h-2.5 w-2.5 fill-current" />}
                            <span>{formatMessageTime(msg.createdAt)}</span>
                            {isOwn && (
                              <CheckCheck
                                className={`h-3 w-3 ${
                                  msg.readAt ? 'text-white' : 'text-white/65'
                                }`}
                              />
                            )}
                          </div>
                        )}

                        {/* Badge de reações ancorado no canto inferior com margem segura */}
                        {reactionList.length > 0 && (
                          <div
                            className={`absolute -bottom-3 ${
                              isOwn ? 'left-2' : 'right-2'
                            } inline-flex items-center gap-1 rounded-full bg-white px-1.5 py-0.5 text-xs shadow-sm border border-slate-200/90`}
                          >
                            {reactionList.map(([emoji, count]) => (
                              <button
                                key={emoji}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void onToggleReaction(msg.id, emoji);
                                }}
                                className="inline-flex items-center gap-0.5 text-[11px] leading-none hover:scale-110 transition-transform"
                              >
                                <span>{emoji}</span>
                                {count > 1 && (
                                  <span className="text-[10px] font-bold text-slate-600">
                                    {count}
                                  </span>
                                )}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Ações táteis sem dependência exclusiva de hover (visível subtilmente em touch/mobile e hover em desktop) */}
                      <div className="flex items-center gap-0.5 opacity-60 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setReactionPickerMsgId((curr) => (curr === msg.id ? null : msg.id));
                          }}
                          aria-label="Reagir ou responder à mensagem"
                          className="flex h-7 w-7 items-center justify-center rounded-full text-slate-400 hover:bg-[#F3F5F8] hover:text-slate-700 active:scale-95 transition-all"
                        >
                          <Smile className="h-3.5 w-3.5" />
                        </button>
                        {replyPermission.allowed && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setReplyingTo(msg);
                              inputRef.current?.focus();
                            }}
                            aria-label="Responder / citar mensagem"
                            className="hidden sm:flex h-7 w-7 items-center justify-center rounded-full text-slate-400 hover:bg-[#F3F5F8] hover:text-slate-700"
                          >
                            <Reply className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>

                      {/* Barra flutuante inteligente (posiciona abaixo nas 2 primeiras mensagens para nunca cortar) */}
                      {reactionPickerMsgId === msg.id && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className={`absolute z-30 flex items-center gap-1 rounded-full bg-white px-2 py-1 shadow-xl border border-slate-200/90 ${
                            isTopEdge ? 'top-full mt-1.5' : 'bottom-full mb-1.5'
                          } ${isOwn ? 'right-0' : 'left-0'}`}
                        >
                          {CHAT_QUICK_REACTIONS.map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => {
                                setReactionPickerMsgId(null);
                                void onToggleReaction(msg.id, emoji);
                              }}
                              className="flex h-8 w-8 items-center justify-center rounded-full text-base hover:bg-[#F3F5F8] active:scale-110 transition-transform"
                            >
                              {emoji}
                            </button>
                          ))}

                          <span className="mx-0.5 h-5 w-px bg-slate-200" />

                          {replyPermission.allowed && (
                            <button
                              type="button"
                              onClick={() => {
                                setReactionPickerMsgId(null);
                                setReplyingTo(msg);
                                inputRef.current?.focus();
                              }}
                              className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-semibold text-slate-700 hover:bg-[#F3F5F8] transition-colors"
                            >
                              <Reply className="h-3.5 w-3.5" />
                              <span>Responder</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              handleToggleSaveMessage(msg.id);
                              setReactionPickerMsgId(null);
                            }}
                            aria-label={isSaved ? 'Remover dos guardados' : 'Guardar mensagem'}
                            title={isSaved ? 'Remover dos guardados' : 'Guardar'}
                            className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                              isSaved
                                ? `${accentSoftBg} ${accentText}`
                                : 'text-slate-500 hover:bg-[#F3F5F8]'
                            }`}
                          >
                            <Bookmark className={`h-3.5 w-3.5 ${isSaved ? 'fill-current' : ''}`} />
                          </button>
                        </div>
                      )}
                    </div>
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

        {/* Upload / permission error banner */}
        {uploadError && (
          <div className="mx-3.5 mb-2 flex items-center justify-between gap-2 rounded-2xl bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700 border border-red-200/80">
            <span>{uploadError}</span>
            <button
              type="button"
              onClick={() => setUploadError(null)}
              className="text-red-500 hover:text-red-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Composer Area */}
        <div className="shrink-0 border-t border-slate-100 bg-white px-2.5 sm:px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {!replyPermission.allowed ? (
            /* Aviso institucional limpo (ex.: Professor a ler mensagem enviada pela DME) */
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl bg-[#F3F5F8] px-4 py-3 border border-slate-200/70">
              <div className="flex items-start gap-2.5">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                <p className="text-xs font-medium leading-relaxed text-slate-700">
                  {replyPermission.blockedReason}
                </p>
              </div>
              <button
                type="button"
                onClick={onJumpToSupport}
                className={`shrink-0 inline-flex items-center justify-center gap-1.5 rounded-full ${accentBg} px-3.5 py-2 text-xs font-semibold text-white ${accentBgHover} transition-colors`}
              >
                <HelpCircle className="h-3.5 w-3.5" />
                <span>Suporte Técnico</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {/* Barra de citação activa */}
              {replyingTo && (
                <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#F3F5F8] px-3.5 py-2 text-xs">
                  <div className="min-w-0">
                    <p className={`font-bold ${accentText}`}>
                      A responder a {replyingTo.senderName}
                    </p>
                    <p className="truncate text-slate-600">{getMessagePreviewText(replyingTo)}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyingTo(null)}
                    aria-label="Cancelar citação"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-200"
                  >
                    <X className="h-4 w-4" />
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
                  {/* Esquerda: 4 ícones rápidos circulares (+, Câmara, Galeria, Microfone) com colapso suave ao digitar */}
                  {isTypingCollapsed ? (
                    <button
                      type="button"
                      onClick={() => setComposerExpanded(true)}
                      aria-label="Expandir atalhos de mídia"
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${accentSoftBg} ${accentText} hover:opacity-90 active:scale-95 transition-all`}
                    >
                      <ChevronRight className="h-5 w-5" />
                    </button>
                  ) : (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setActiveTray((curr) => (curr === 'plus' ? 'none' : 'plus'))
                        }
                        disabled={isUploading}
                        aria-label={activeTray === 'plus' ? 'Fechar gaveta de opções' : 'Abrir mais opções'}
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-all duration-200 ${
                          activeTray === 'plus'
                            ? `${accentBg} text-white rotate-45`
                            : `${accentSoftBg} ${accentText} hover:opacity-90 active:scale-95`
                        }`}
                      >
                        <Plus className="h-5 w-5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setActiveTray('none');
                          cameraInputRef.current?.click();
                        }}
                        disabled={isUploading}
                        aria-label="Tirar fotografia com câmara"
                        title="Câmara"
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${accentText} ${accentSoftHover} active:scale-95 transition-all`}
                      >
                        <Camera className="h-[19px] w-[19px]" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setActiveTray('none');
                          galleryInputRef.current?.click();
                        }}
                        disabled={isUploading}
                        aria-label="Escolher imagem da galeria"
                        title="Galeria"
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${accentText} ${accentSoftHover} active:scale-95 transition-all`}
                      >
                        <ImageIcon className="h-[19px] w-[19px]" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setActiveTray('none');
                          setIsRecordingVoice(true);
                        }}
                        disabled={isUploading}
                        aria-label="Gravar mensagem de voz"
                        title="Microfone"
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${accentText} ${accentSoftHover} active:scale-95 transition-all`}
                      >
                        <Mic className="h-[19px] w-[19px]" />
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
                        if (activeTray === 'plus' || activeTray === 'pautas' || activeTray === 'saved') {
                          setActiveTray('none');
                        }
                      }}
                      disabled={isUploading}
                      placeholder={
                        isUploading
                          ? 'A enviar anexo...'
                          : isSendingLocation
                            ? 'A obter localização...'
                            : 'Mensagem'
                      }
                      className="w-full min-w-0 bg-transparent py-1 text-[16px] leading-snug text-slate-900 placeholder:text-slate-400 focus:outline-none"
                    />

                    <button
                      type="button"
                      onClick={() =>
                        setActiveTray((curr) => (curr === 'emoji' ? 'none' : 'emoji'))
                      }
                      aria-label="Inserir emoji"
                      title="Emojis"
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${
                        activeTray === 'emoji'
                          ? `${accentBg} text-white`
                          : `${accentText} hover:bg-slate-200/70`
                      }`}
                    >
                      <Smile className="h-[19px] w-[19px]" />
                    </button>
                  </div>

                  {/* Direita: Reação Rápida 👍 quando vazio -> alterna para Enviar quando há texto */}
                  {draft.trim() ? (
                    <button
                      type="submit"
                      disabled={isUploading}
                      aria-label="Enviar mensagem"
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${accentBg} text-white shadow-xs ${accentBgHover} active:scale-95 transition-all`}
                    >
                      <Send className="h-4.5 w-4.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleSendQuickLike}
                      disabled={isUploading}
                      aria-label="Enviar reação rápida"
                      title="Enviar 👍"
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${accentText} ${accentSoftHover} active:scale-95 transition-all`}
                    >
                      <ThumbsUp className="h-5 w-5" />
                    </button>
                  )}
                </form>
              )}

              {/* Gaveta `+` (4 ícones circulares temáticos — Referência image_PH7Hrx.png) */}
              {activeTray === 'plus' && !isRecordingVoice && (
                <div className="grid grid-cols-4 gap-2 rounded-2xl bg-[#F3F5F8] px-3 py-4 border border-slate-200/70">
                  <button
                    type="button"
                    onClick={handleShareLocation}
                    disabled={isSendingLocation}
                    className="flex flex-col items-center gap-1.5 text-slate-700 hover:text-slate-950"
                  >
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500 text-white shadow-sm active:scale-95 transition-transform">
                      <MapPin className="h-5 w-5" />
                    </span>
                    <span className="text-[11px] font-semibold">Localização</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => docInputRef.current?.click()}
                    disabled={isUploading}
                    className="flex flex-col items-center gap-1.5 text-slate-700 hover:text-slate-950"
                  >
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-blue-600 text-white shadow-sm active:scale-95 transition-transform">
                      <Paperclip className="h-5 w-5" />
                    </span>
                    <span className="text-[11px] font-semibold">Ficheiros</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTray('pautas')}
                    className="flex flex-col items-center gap-1.5 text-slate-700 hover:text-slate-950"
                  >
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-500 text-white shadow-sm active:scale-95 transition-transform">
                      <GraduationCap className="h-5 w-5" />
                    </span>
                    <span className="text-[11px] font-semibold">Pautas / Notas</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTray('saved')}
                    className="flex flex-col items-center gap-1.5 text-slate-700 hover:text-slate-950"
                  >
                    <span className={`flex h-12 w-12 items-center justify-center rounded-full ${accentBg} text-white shadow-sm active:scale-95 transition-transform`}>
                      <Bookmark className="h-5 w-5" />
                    </span>
                    <span className="text-[11px] font-semibold">
                      Guardado{savedMessages.length > 0 ? ` (${savedMessages.length})` : ''}
                    </span>
                  </button>
                </div>
              )}

              {/* Seletor Inline de Emojis por Categoria */}
              {activeTray === 'emoji' && !isRecordingVoice && (
                <div className="rounded-2xl bg-[#F3F5F8] p-3 border border-slate-200/70 space-y-2.5">
                  <div className="flex items-center justify-between gap-1.5 overflow-x-auto no-scrollbar">
                    {EMOJI_CATEGORIES.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setEmojiTab(cat.id)}
                        className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition-colors ${
                          emojiTab === cat.id
                            ? `${accentBg} text-white`
                            : 'bg-white text-slate-600 hover:bg-slate-200/70'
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
                        className="flex h-9 items-center justify-center rounded-xl text-xl hover:bg-white active:scale-110 transition-all"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Sub-painel Institucional: Pautas / Notas */}
              {activeTray === 'pautas' && !isRecordingVoice && (
                <div className="rounded-2xl bg-[#F3F5F8] p-3 border border-slate-200/70 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">
                      Partilhar Referência de Pautas / Notas
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTray('plus')}
                      className="text-xs font-semibold text-slate-500 hover:text-slate-800"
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
                        className="flex items-start gap-2.5 rounded-xl bg-white p-2.5 text-left border border-slate-200/70 hover:border-slate-300 transition-colors"
                      >
                        <GraduationCap className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-slate-900">{tpl.title}</p>
                          <p className="line-clamp-2 text-[11px] text-slate-500">{tpl.detail}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Sub-painel: Mensagens e Documentos Guardados */}
              {activeTray === 'saved' && !isRecordingVoice && (
                <div className="rounded-2xl bg-[#F3F5F8] p-3 border border-slate-200/70 space-y-2 max-h-52 overflow-y-auto">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">
                      Guardado nesta conversa ({savedMessages.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTray('plus')}
                      className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                    >
                      Voltar
                    </button>
                  </div>
                  {savedMessages.length === 0 ? (
                    <p className="py-4 text-center text-xs text-slate-500">
                      Toque longamente numa mensagem ou documento e prima o ícone Guardar para consultar aqui rapidamente.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {savedMessages.map((sm) => (
                        <div
                          key={sm.id}
                          className="flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 border border-slate-200/70"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[11px] font-bold text-slate-700">
                              {sm.senderName} · {formatMessageTime(sm.createdAt)}
                            </p>
                            <p className="truncate text-xs text-slate-600">
                              {getMessagePreviewText(sm)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleToggleSaveMessage(sm.id)}
                            aria-label="Remover dos guardados"
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-red-600"
                          >
                            <X className="h-3.5 w-3.5" />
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

      {/* Pré-visualização Rápida de Galeria com escolha de qualidade (Padrão Comprimido / HD — image_YLYEKE.png) */}
      {pendingGalleryImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pré-visualizar fotografia antes de enviar"
          className="fixed inset-0 z-[10065] flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-xs p-0 sm:p-4"
          onClick={() => setPendingGalleryImage(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex w-full max-w-md flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl border border-slate-200/80"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
              <div>
                <h4 className="text-sm font-bold text-slate-950">Enviar fotografia</h4>
                <p className="text-[11px] text-slate-500">
                  {pendingGalleryImage.file.name} · {formatFileSize(pendingGalleryImage.file.size)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingGalleryImage(null)}
                aria-label="Cancelar envio de fotografia"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F3F5F8] text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="bg-slate-950/95 flex items-center justify-center p-3 max-h-[46dvh]">
              <img
                src={pendingGalleryImage.previewUrl}
                alt="Pré-visualização da galeria"
                className="max-h-[42dvh] w-auto rounded-2xl object-contain"
              />
            </div>

            <div className="p-4 space-y-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {/* Selector de qualidade Padrão Comprimido vs HD */}
              <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#F3F5F8] p-1">
                <button
                  type="button"
                  onClick={() =>
                    setPendingGalleryImage((prev) =>
                      prev ? { ...prev, quality: 'standard' } : null
                    )
                  }
                  className={`flex-1 rounded-xl py-2 text-xs font-semibold transition-all ${
                    pendingGalleryImage.quality === 'standard'
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Padrão Comprimido
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPendingGalleryImage((prev) => (prev ? { ...prev, quality: 'hd' } : null))
                  }
                  className={`flex-1 rounded-xl py-2 text-xs font-semibold transition-all ${
                    pendingGalleryImage.quality === 'hd'
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  HD (Alta Definição)
                </button>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={pendingGalleryImage.caption}
                  onChange={(e) =>
                    setPendingGalleryImage((prev) =>
                      prev ? { ...prev, caption: e.target.value } : null
                    )
                  }
                  placeholder="Adicionar legenda (opcional)..."
                  className={`flex-1 rounded-full bg-[#F3F5F8] px-4 py-2.5 text-[16px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${accentRing}`}
                />
                <button
                  type="button"
                  onClick={() => void handleConfirmPendingImage()}
                  className={`inline-flex h-11 items-center gap-1.5 rounded-full ${accentBg} ${accentBgHover} px-5 text-xs font-bold text-white shadow-sm active:scale-95 transition-all`}
                >
                  <Send className="h-4 w-4" />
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
            className="absolute inset-0 z-20 bg-slate-950/30 backdrop-blur-[1px] min-[1180px]:hidden"
          />
          <aside className="absolute inset-y-0 right-0 z-30 w-full max-w-[320px] shadow-2xl min-[1180px]:static min-[1180px]:z-auto min-[1180px]:w-[290px] min-[1180px]:max-w-none min-[1180px]:shadow-none min-[1180px]:shrink-0 flex flex-col border-l border-slate-100 bg-white">
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-100">
              <h4 className="text-sm font-bold text-slate-900">Detalhes da Conversa</h4>
              <button
                type="button"
                onClick={() => setShowInfoPanel(false)}
                aria-label="Fechar detalhes"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F3F5F8] text-slate-600 hover:bg-slate-200/80 transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-5">
              <div className="flex flex-col items-center text-center">
                {conversation.type === 'support' && !isDme ? (
                  <div className={`flex h-16 w-16 items-center justify-center rounded-full ${accentBg} text-white`}>
                    <HelpCircle className="h-7 w-7" />
                  </div>
                ) : conversation.otherParticipant?.avatarUrl ? (
                  <img
                    src={conversation.otherParticipant.avatarUrl}
                    alt={conversation.title}
                    referrerPolicy="no-referrer"
                    className="h-16 w-16 rounded-full object-cover border border-slate-200"
                  />
                ) : (
                  <div className="flex h-16 w-16 items-center justify-center rounded-full bg-slate-800 text-lg font-bold text-white">
                    {getInitials(conversation.title)}
                  </div>
                )}
                <h5 className="mt-3 text-base font-bold text-slate-950">{conversation.title}</h5>
                <p className="mt-0.5 text-xs text-slate-500">{peerSubtitle}</p>
              </div>

              <div className="rounded-2xl bg-[#F3F5F8] p-3.5 text-xs text-slate-600 space-y-1.5">
                <p className="font-bold text-slate-900">Regras de Privacidade SIGRE</p>
                <p>
                  {conversation.type === 'support'
                    ? 'Canal oficial monitorizado pela Direcção Municipal da Educação de Quêssua.'
                    : conversation.initiatedByDme
                      ? 'Conversa iniciada pela Direcção Municipal. Apenas Directores e Subdirectores podem responder diretamente.'
                      : 'Comunicação interna autorizada pela hierarquia escolar.'}
                </p>
              </div>

              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                  Mídia e Documentos ({sharedMedia.length})
                </p>
                {sharedMedia.length === 0 ? (
                  <p className="text-xs text-slate-400">Nenhum anexo partilhado nesta conversa.</p>
                ) : (
                  <div className="space-y-2">
                    {sharedMedia.slice(-8).reverse().map((item) =>
                      item.contentType === 'image' ? (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setLightboxImage({ url: item.mediaUrl!, caption: item.body })}
                          className="w-full overflow-hidden rounded-xl border border-slate-200/80"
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
                          className="flex items-center gap-2.5 rounded-xl bg-[#F3F5F8] p-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-200/70"
                        >
                          <FileText className={`h-4 w-4 shrink-0 ${accentText}`} />
                          <span className="truncate flex-1">
                            {item.mediaMeta?.fileName || 'Documento'}
                          </span>
                          <Download className="h-3.5 w-3.5 shrink-0 text-slate-500" />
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
          className="fixed inset-0 z-[10065] flex flex-col items-center justify-center bg-slate-950/92 p-4"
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
              <Download className="h-5 w-5" />
            </a>
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
              aria-label="Fechar visualização"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <img
            src={lightboxImage.url}
            alt={lightboxImage.caption || 'Fotografia'}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[82vh] max-w-[92vw] rounded-2xl object-contain shadow-2xl"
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
