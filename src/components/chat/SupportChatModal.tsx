import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Send,
  ShieldCheck,
  MessageSquare,
  School,
  User,
  Paperclip,
  Search,
  Maximize2,
  Minimize2,
  Lock,
  ThumbsUp,
  Smile,
  Image as ImageIcon,
  Phone,
  Video,
  Info,
  Download,
  FileText,
  File as FileGeneric,
  Volume2,
  VolumeX,
  Eye,
  HelpCircle,
  Check,
  CheckCheck,
  CheckCircle2,
  RotateCcw,
  AlertCircle,
} from 'lucide-react';
import type { ChatChannel, ChatMessage, ChatRole, UserAccount } from '../../types';
import {
  realtimeChat,
  getSupportChannelId,
  slugifySchoolChannelId,
} from '../../utils/realtimeChat';
import {
  compressImageFileToDataUrl,
  MAX_INLINE_IMAGE_BYTES,
} from '../../utils/imageCompressor';
import { acquireModalBodyScrollLock } from '../ui/SigrePrimitives';
import { useModalStackEntry } from '../../utils/modalStack';
import { NativeBottomSheet, useIsMobileViewport } from '../mobile-native';

interface SupportChatModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser?: UserAccount | null;
  activeRole: 'admin' | 'diretor' | 'professor';
  channels: ChatChannel[];
  messages: ChatMessage[];
  isRealtimeConnected?: boolean;
  onSendMessage: (
    channelId: string,
    content: string,
    senderRole: ChatRole,
    senderName: string,
    schoolName?: string,
    attachment?: {
      name: string;
      size: string;
      type: 'image' | 'pdf' | 'document' | 'other';
      url: string;
    },
    channelMeta?: Partial<ChatChannel>
  ) => void;
  onMarkChannelRead?: (channelId: string) => void;
  onToggleChannelStatus?: (channelId: string, status: 'open' | 'resolved') => void;
  onStartCall?: (roomId: string, title: string, isVideo: boolean) => void;
}

const playMessengerSound = (type: 'send' | 'receive') => {
  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (type === 'send') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.1, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.1);
      osc.start();
      osc.stop(ctx.currentTime + 0.1);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
      osc.start();
      osc.stop(ctx.currentTime + 0.22);
    }
  } catch {
    // ignore audio restrictions
  }
};

const formatFileSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const slugMatch = (value?: string) =>
  String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

export const SupportChatModal: React.FC<SupportChatModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  activeRole,
  channels,
  messages,
  isRealtimeConnected = false,
  onSendMessage,
  onMarkChannelRead,
  onToggleChannelStatus,
  onStartCall,
}) => {
  const isAdmin = currentUser?.role === 'admin' || activeRole === 'admin';
  const currentSenderRole: ChatRole =
    currentUser?.role === 'admin'
      ? 'admin'
      : currentUser?.role === 'diretor'
        ? 'diretor'
        : currentUser?.role === 'professor'
          ? 'professor'
          : activeRole;
  const currentSenderName = currentUser
    ? `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() ||
      currentUser.email ||
      'Utilizador'
    : activeRole === 'admin'
      ? 'Administrador DME'
      : activeRole === 'diretor'
        ? 'Direcção Escolar'
        : 'Docente';
  const currentSenderId = currentUser?.id || `user-${slugMatch(currentSenderName) || 'anon'}`;
  const userSchoolName =
    currentUser?.schoolName ||
    (isAdmin ? 'Direcção Municipal da Educação de Quêssua' : 'Unidade Escolar Municipal');
  const readerKey = isAdmin ? 'admin' : currentSenderId;

  // Build visible channels:
  // - Admin sees ALL support tickets + municipal/school channels
  // - Professor / Director sees their personal Support DME channel + their own school mural
  const visibleChannels = useMemo(() => {
    const map = new Map<string, ChatChannel>();
    const userSchoolSlug = slugMatch(userSchoolName);

    for (const c of channels || []) {
      if (!c || !c.id) continue;
      if (isAdmin) {
        map.set(c.id, c);
        continue;
      }
      const isMySupport =
        c.id === getSupportChannelId(currentSenderId) ||
        ((c.kind === 'support' || c.id.startsWith('support-')) &&
          c.ownerUserId === currentSenderId);
      const isMySchool =
        c.kind !== 'support' &&
        !c.id.startsWith('support-') &&
        slugMatch(c.schoolName) === userSchoolSlug;
      if (isMySupport || isMySchool) {
        map.set(c.id, c);
      }
    }

    if (!isAdmin) {
      const supId = getSupportChannelId(currentSenderId);
      if (!map.has(supId)) {
        map.set(supId, {
          id: supId,
          schoolId: currentUser?.schoolId,
          schoolName: userSchoolName,
          name: 'Suporte DME / Ajuda Técnica',
          category: 'Suporte Técnico',
          description: 'Fale directamente com a Direcção Municipal e o Suporte SIGRE.',
          kind: 'support',
          ownerUserId: currentSenderId,
          ownerUserName: currentSenderName,
          ownerRole: currentSenderRole,
          status: 'open',
          iconType: 'support',
          targetAudience: 'Suporte DME',
          unreadCount: 0,
          unreadCountByUser: {},
        });
      }
      const schId = slugifySchoolChannelId(userSchoolName);
      if (!map.has(schId)) {
        map.set(schId, {
          id: schId,
          schoolId: currentUser?.schoolId,
          schoolName: userSchoolName,
          name: `Mural — ${userSchoolName}`,
          category: 'Canal da Escola',
          description: `Comunicação interna isolada de ${userSchoolName}.`,
          kind: 'school',
          status: 'open',
          iconType: 'school',
          targetAudience: 'Equipa Escolar',
          unreadCount: 0,
          unreadCountByUser: {},
        });
      }
    } else if (map.size === 0) {
      const dmeId = slugifySchoolChannelId(userSchoolName);
      map.set(dmeId, {
        id: dmeId,
        schoolName: userSchoolName,
        name: 'Gabinete Municipal DME',
        category: 'Canal da Escola',
        description: 'Comunicação interna da Direcção Municipal.',
        kind: 'school',
        status: 'open',
        iconType: 'shield',
        targetAudience: 'Direcção Municipal',
        unreadCount: 0,
        unreadCountByUser: {},
      });
    }

    return Array.from(map.values()).sort((a, b) => {
      // Pin personal Support DME channel first for non-admin users
      if (!isAdmin) {
        const aSup = a.kind === 'support' || a.id.startsWith('support-');
        const bSup = b.kind === 'support' || b.id.startsWith('support-');
        if (aSup && !bSup) return -1;
        if (!aSup && bSup) return 1;
      }
      return Number(b.lastMessageAt || b._updatedAt || 0) - Number(a.lastMessageAt || a._updatedAt || 0);
    });
  }, [channels, isAdmin, userSchoolName, currentSenderId, currentSenderName, currentSenderRole, currentUser?.schoolId]);

  const [channelFilter, setChannelFilter] = useState<'all' | 'support' | 'open' | 'resolved'>('all');
  const [selectedChannelId, setSelectedChannelId] = useState<string>(visibleChannels[0]?.id || '');
  const [searchQuery, setSearchQuery] = useState('');
  const [inputText, setInputText] = useState('');
  const [isExpanded, setIsExpanded] = useState(false);
  const [showDetailsSidebar, setShowDetailsSidebar] = useState(false);
  const [messageReactions, setMessageReactions] = useState<Record<string, string>>({});
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [mobilePane, setMobilePane] = useState<'channels' | 'chat'>('chat');
  const isMobile = useIsMobileViewport();

  const [pendingAttachment, setPendingAttachment] = useState<{
    name: string;
    size: string;
    type: 'image' | 'pdf' | 'document' | 'other';
    url: string;
  } | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [previewModalImage, setPreviewModalImage] = useState<string | null>(null);
  const [remoteTyping, setRemoteTyping] = useState<{ senderName: string } | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const getUnreadForChannel = (ch: ChatChannel) => {
    if (ch.unreadCountByUser && typeof ch.unreadCountByUser === 'object') {
      return Number(ch.unreadCountByUser[readerKey] || 0);
    }
    return Number(ch.unreadCount || 0);
  };

  const filteredChannels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return visibleChannels.filter((c) => {
      const isSup = c.kind === 'support' || c.id.startsWith('support-');
      if (channelFilter === 'support' && !isSup) return false;
      if (channelFilter === 'open' && c.status === 'resolved') return false;
      if (channelFilter === 'resolved' && c.status !== 'resolved') return false;
      if (!q) return true;
      return (
        (c.name || '').toLowerCase().includes(q) ||
        (c.schoolName || '').toLowerCase().includes(q) ||
        (c.ownerUserName || '').toLowerCase().includes(q) ||
        (c.lastMessageSnippet || '').toLowerCase().includes(q)
      );
    });
  }, [visibleChannels, channelFilter, searchQuery]);

  // Keep a valid selected channel
  useEffect(() => {
    if (
      visibleChannels.length > 0 &&
      !visibleChannels.some((c) => c.id === selectedChannelId)
    ) {
      setSelectedChannelId(visibleChannels[0].id);
    }
  }, [visibleChannels, selectedChannelId]);

  const activeChannel =
    visibleChannels.find((c) => c.id === selectedChannelId) || visibleChannels[0];

  const isActiveSupport = Boolean(
    activeChannel && (activeChannel.kind === 'support' || activeChannel.id.startsWith('support-'))
  );

  // Join active channel room & clear unread counter when viewing it
  useEffect(() => {
    if (!isOpen || !activeChannel?.id) return;
    realtimeChat.joinChannel(activeChannel.id);
    if (getUnreadForChannel(activeChannel) > 0) {
      onMarkChannelRead?.(activeChannel.id);
    }
  }, [isOpen, activeChannel?.id]);

  const currentChannelMessages = useMemo(() => {
    if (!activeChannel) return [];
    const seen = new Set<string>();
    return (messages || [])
      .filter((m) => {
        if (!m || m.channelId !== activeChannel.id) return false;
        if (seen.has(m.id)) return false;
        seen.add(m.id);
        return true;
      })
      .sort(
        (a, b) =>
          Number(a.createdAt || a._updatedAt || 0) - Number(b.createdAt || b._updatedAt || 0)
      );
  }, [messages, activeChannel]);

  // Scroll to bottom when new messages arrive
  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [currentChannelMessages.length, selectedChannelId, isOpen, pendingAttachment]);

  // Real-time receive sound & remote typing indicator
  useEffect(() => {
    if (!isOpen || !activeChannel?.id) return;

    const unsubMsg = realtimeChat.subscribeMessages((incomingMsg) => {
      if (
        incomingMsg.channelId === activeChannel.id &&
        incomingMsg.senderId !== currentSenderId
      ) {
        if (soundEnabled) playMessengerSound('receive');
        onMarkChannelRead?.(activeChannel.id);
      }
    });

    const unsubTyping = realtimeChat.subscribeTyping((ev) => {
      if (ev.channelId !== activeChannel.id) return;
      if (ev.senderId && ev.senderId === currentSenderId) return;
      if (ev.senderName === currentSenderName && !ev.senderId) return;
      if (ev.isTyping) {
        setRemoteTyping({ senderName: ev.senderName });
        if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = setTimeout(() => setRemoteTyping(null), 4000);
      } else {
        setRemoteTyping(null);
      }
    });

    return () => {
      unsubMsg();
      unsubTyping();
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    };
  }, [isOpen, activeChannel?.id, currentSenderId, currentSenderName, soundEnabled]);

  const handleProcessFile = async (file: File) => {
    if (!file) return;

    let attachmentType: 'image' | 'pdf' | 'document' | 'other' = 'other';
    if (file.type.startsWith('image/')) {
      attachmentType = 'image';
    } else if (file.type.includes('pdf') || file.name.toLowerCase().endsWith('.pdf')) {
      attachmentType = 'pdf';
    } else if (
      file.type.includes('word') ||
      file.type.includes('sheet') ||
      file.name.match(/\.(docx?|xlsx?|pptx?|txt)$/i)
    ) {
      attachmentType = 'document';
    }

    if (attachmentType === 'image') {
      try {
        const compressed = await compressImageFileToDataUrl(file, {
          maxWidth: 480,
          maxHeight: 480,
          quality: 0.7,
          maxBytes: 58 * 1024,
        });
        const approxBytes = Math.round(compressed.length * 0.75);
        setPendingAttachment({
          name: file.name,
          size: formatFileSize(approxBytes),
          type: 'image',
          url: compressed,
        });
      } catch {
        setPendingAttachment({
          name: file.name,
          size: formatFileSize(file.size),
          type: 'image',
          url: '',
        });
      }
      return;
    }

    if (file.size > MAX_INLINE_IMAGE_BYTES) {
      setPendingAttachment({
        name: file.name,
        size: formatFileSize(file.size),
        type: attachmentType,
        url: '',
      });
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const url = e.target?.result as string;
      setPendingAttachment({
        name: file.name,
        size: formatFileSize(file.size),
        type: attachmentType,
        url,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setInputText(val);
    if (activeChannel?.id) {
      realtimeChat.sendTyping(activeChannel.id, currentSenderName, val.length > 0, currentSenderId);
    }
  };

  // Single authoritative send path via parent handler (NO duplicate sends!)
  const handleSend = (textToSend?: string) => {
    if (!activeChannel) return;
    const text = (textToSend ?? inputText).trim();
    if (!text && !pendingAttachment) return;

    if (soundEnabled) playMessengerSound('send');
    realtimeChat.sendTyping(activeChannel.id, currentSenderName, false, currentSenderId);

    onSendMessage(
      activeChannel.id,
      text || (pendingAttachment ? `[Ficheiro anexado: ${pendingAttachment.name}]` : ''),
      currentSenderRole,
      currentSenderName,
      activeChannel.schoolName || userSchoolName,
      pendingAttachment || undefined,
      activeChannel
    );

    setInputText('');
    setPendingAttachment(null);
    setShowEmojiPicker(false);
    inputRef.current?.focus();
  };

  const handleReact = (msgId: string, emoji: string) => {
    setMessageReactions((prev) => ({
      ...prev,
      [msgId]: prev[msgId] === emoji ? '' : emoji,
    }));
  };

  const messengerEmojis = ['❤️', '👍', '😆', '😮', '😢', '🙏', '👏', '🔥'];

  useModalStackEntry({
    isOpen: isOpen && (!isMobile || Boolean(previewModalImage)),
    onClose: () => {
      if (previewModalImage) setPreviewModalImage(null);
      else onClose();
    },
    baseZIndex: previewModalImage ? 160 : 120,
  });

  useEffect(() => {
    if (!isOpen || isMobile) return;
    return acquireModalBodyScrollLock();
  }, [isOpen, isMobile]);

  if (!isOpen || !activeChannel) return null;

  const renderChannelIcon = (ch: ChatChannel) => {
    if (ch.kind === 'support' || ch.id.startsWith('support-') || ch.iconType === 'support') {
      return <HelpCircle className="w-5 h-5" />;
    }
    if (ch.iconType === 'shield') return <ShieldCheck className="w-5 h-5" />;
    if (ch.iconType === 'user') return <User className="w-5 h-5" />;
    return <School className="w-5 h-5" />;
  };

  const hiddenFileInputs = (
    <>
      <input
        type="file"
        ref={fileInputRef}
        accept=".pdf,.doc,.docx,.xls,.xlsx,.txt"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.[0]) handleProcessFile(e.target.files[0]);
          e.target.value = '';
        }}
      />
      <input
        type="file"
        ref={imageInputRef}
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.[0]) handleProcessFile(e.target.files[0]);
          e.target.value = '';
        }}
      />
    </>
  );

  const imageLightbox = previewModalImage && (
    <div
      className="fixed inset-0 z-[160] bg-[#232529]/90 flex flex-col items-center justify-center p-4 animate-in fade-in"
      onClick={() => setPreviewModalImage(null)}
    >
      <div className="relative max-w-4xl max-h-[85vh] flex flex-col items-center" onClick={(e) => e.stopPropagation()}>
        <img
          src={previewModalImage}
          alt="Visualização"
          className="max-h-[80vh] max-w-full rounded-[20px] object-contain border border-white/20"
        />
        <div className="mt-3 flex items-center gap-3">
          <a
            href={previewModalImage}
            download="imagem-sigre.png"
            className="px-5 h-10 bg-[#E05A4F] hover:brightness-95 text-white text-xs font-semibold rounded-full flex items-center gap-2 shadow-md cursor-pointer transition-all"
          >
            <Download className="w-4 h-4" /> Transferir Imagem
          </a>
          <button
            type="button"
            onClick={() => setPreviewModalImage(null)}
            className="px-5 h-10 bg-white/20 hover:bg-white/30 text-white text-xs font-semibold rounded-full cursor-pointer transition-all"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );

  const renderMessageStatusIcon = (msg: ChatMessage) => {
    if (msg.status === 'error') {
      return (
        <span className="inline-flex items-center gap-0.5 text-red-600" title="Erro ao enviar">
          <AlertCircle className="w-3 h-3" /> Erro
        </span>
      );
    }
    if (msg.status === 'sending') {
      return <Check className="w-3 h-3 text-[#6E6E73]" />;
    }
    return <CheckCheck className="w-3 h-3 text-[#E05A4F]" />;
  };

  const renderMessagesList = () => (
    <>
      {currentChannelMessages.length === 0 ? (
        <div className="text-center py-12 px-4 text-[#6E6E73] text-xs max-w-sm mx-auto">
          {isActiveSupport
            ? isAdmin
              ? 'Este pedido de suporte ainda não tem mensagens.'
              : 'Envie a sua dúvida ou anexo. A equipa de suporte e a Direcção Municipal recebem em tempo real.'
            : 'Nenhuma mensagem neste canal ainda. Inicie a conversa!'}
        </div>
      ) : (
        currentChannelMessages.map((msg) => {
          const isMine =
            msg.senderId === currentSenderId ||
            (!msg.senderId && msg.senderName === currentSenderName);
          const reaction = messageReactions[msg.id];
          const isSupportAgentMsg = msg.senderRole === 'admin' || msg.senderRole === 'suporte';

          return (
            <div
              key={msg.id}
              className={`group relative flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
            >
              <div className="flex items-center gap-1.5 mb-1 px-1 text-[11px] text-[#6E6E73]">
                {!isMine && (
                  <span className="font-bold text-[#383B42]">
                    {msg.senderName}
                    {isSupportAgentMsg && (
                      <span className="ml-1 text-[10px] font-semibold text-[#E05A4F]">
                        · Suporte
                      </span>
                    )}
                  </span>
                )}
                <span>{msg.timestamp}</span>
                {isMine && renderMessageStatusIcon(msg)}
              </div>

              <div
                className={`flex items-end gap-2 max-w-[85%] sm:max-w-[70%] ${
                  isMine ? 'flex-row-reverse' : 'flex-row'
                }`}
              >
                {!isMine && (
                  <div
                    className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 mb-0.5 ${
                      isSupportAgentMsg
                        ? 'bg-[#E05A4F] text-white'
                        : 'bg-[#F3F5F8] text-[#383B42]'
                    }`}
                  >
                    {(msg.senderName || 'U').charAt(0).toUpperCase()}
                  </div>
                )}

                <div className="relative group/bubble">
                  <div
                    className={`px-4 py-2.5 text-[14px] leading-relaxed select-text transition-all ${
                      isMine
                        ? msg.status === 'error'
                          ? 'bg-red-500 text-white rounded-[20px] rounded-br-[4px]'
                          : 'bg-[#E05A4F] text-white rounded-[20px] rounded-br-[4px]'
                        : 'bg-[#F3F5F8] text-[#232529] rounded-[20px] rounded-bl-[4px]'
                    }`}
                  >
                    {msg.content && (
                      <p className="whitespace-pre-line break-words">{msg.content}</p>
                    )}

                    {msg.attachmentType === 'image' && msg.attachmentUrl && (
                      <div className="mt-2 group/img relative overflow-hidden rounded-[14px] border border-[#E8E8ED]">
                        <img
                          src={msg.attachmentUrl}
                          alt={msg.attachmentName || 'Imagem anexada'}
                          onClick={() => setPreviewModalImage(msg.attachmentUrl || null)}
                          className="max-h-60 max-w-full rounded-[14px] object-cover cursor-pointer hover:scale-102 transition-transform"
                        />
                        <div className="absolute inset-0 bg-[#232529]/40 opacity-0 group-hover/img:opacity-100 transition-opacity flex items-center justify-center gap-2 pointer-events-none">
                          <span className="bg-white/95 text-[#232529] text-[11px] font-bold px-3 py-1 rounded-full flex items-center gap-1 shadow">
                            <Eye className="w-3.5 h-3.5" /> Ampliar
                          </span>
                        </div>
                      </div>
                    )}

                    {msg.attachmentType && msg.attachmentType !== 'image' && msg.attachmentUrl && (
                      <div
                        className={`mt-2 p-2.5 rounded-[14px] flex items-center gap-3 border ${
                          isMine
                            ? 'bg-white/15 border-white/25 text-white'
                            : 'bg-white border-[#E8E8ED] text-[#232529]'
                        }`}
                      >
                        <div
                          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                            isMine ? 'bg-white/20 text-white' : 'bg-[#F3F5F8] text-[#E05A4F]'
                          }`}
                        >
                          {msg.attachmentType === 'pdf' ? (
                            <FileText className="w-5 h-5" />
                          ) : (
                            <FileGeneric className="w-5 h-5" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <span className="text-xs font-bold truncate block">
                            {msg.attachmentName || 'Documento'}
                          </span>
                          <span className={`text-[11px] ${isMine ? 'text-white/80' : 'text-[#6E6E73]'}`}>
                            {msg.attachmentSize || 'Ficheiro'}
                          </span>
                        </div>
                        <a
                          href={msg.attachmentUrl}
                          download={msg.attachmentName || 'documento'}
                          className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                            isMine
                              ? 'bg-white/20 hover:bg-white/30 text-white'
                              : 'bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#383B42]'
                          }`}
                          title="Transferir ficheiro"
                        >
                          <Download className="w-4 h-4" />
                        </a>
                      </div>
                    )}
                  </div>

                  {reaction && (
                    <div
                      className={`absolute -bottom-2 ${
                        isMine ? 'left-2' : 'right-2'
                      } bg-white shadow-xs border border-[#E8E8ED] px-1.5 py-0.5 rounded-full text-xs flex items-center gap-0.5`}
                    >
                      <span>{reaction}</span>
                    </div>
                  )}

                  <div
                    className={`absolute bottom-full mb-1.5 ${
                      isMine ? 'right-0' : 'left-0'
                    } hidden group-hover/bubble:flex items-center gap-1 bg-white border border-[#E8E8ED] shadow-md px-2 py-1 rounded-full z-10`}
                  >
                    {messengerEmojis.slice(0, 4).map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => handleReact(msg.id, emoji)}
                        className="hover:scale-125 transition-transform text-xs cursor-pointer p-0.5"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          );
        })
      )}

      {remoteTyping && (
        <div className="flex items-end gap-2 text-[#383B42] pt-1 animate-in fade-in duration-200">
          <div className="w-7 h-7 rounded-full bg-[#E05A4F] text-white flex items-center justify-center text-[11px] font-bold shrink-0 mb-0.5">
            {remoteTyping.senderName.charAt(0).toUpperCase()}
          </div>
          <div className="bg-[#F3F5F8] px-4 py-3 rounded-[20px] rounded-bl-[4px] flex items-center gap-1.5">
            <div className="w-2 h-2 rounded-full bg-[#6E6E73] animate-bounce" style={{ animationDelay: '0ms' }} />
            <div className="w-2 h-2 rounded-full bg-[#6E6E73] animate-bounce" style={{ animationDelay: '180ms' }} />
            <div className="w-2 h-2 rounded-full bg-[#6E6E73] animate-bounce" style={{ animationDelay: '360ms' }} />
          </div>
          <span className="text-[11px] text-[#6E6E73] font-medium ml-1">
            {remoteTyping.senderName} está a escrever...
          </span>
        </div>
      )}

      <div ref={messagesEndRef} />
    </>
  );

  const totalUnread = visibleChannels.reduce((acc, ch) => acc + getUnreadForChannel(ch), 0);

  const modalContent = (
    <div
      data-modal-shell="true"
      data-no-sheet="true"
      role="dialog"
      aria-modal="true"
      aria-label="Suporte e Mensagens"
      className="fixed inset-0 z-[100] flex items-center justify-center p-0 sm:p-4 bg-[#232529]/50 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={onClose}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        setIsDraggingFile(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingFile(false);
        if (e.dataTransfer.files?.[0]) handleProcessFile(e.dataTransfer.files[0]);
      }}
    >
      {hiddenFileInputs}

      {isDraggingFile && (
        <div className="absolute inset-4 z-60 rounded-[28px] border-4 border-dashed border-[#E05A4F] bg-[#E05A4F]/20 backdrop-blur-xs flex flex-col items-center justify-center text-white pointer-events-none">
          <div className="w-16 h-16 rounded-full bg-[#E05A4F] flex items-center justify-center mb-3">
            <Paperclip className="w-8 h-8 text-white" />
          </div>
          <h3 className="text-xl font-bold text-white">Solte o ficheiro ou imagem aqui</h3>
          <p className="text-sm text-[#E8E8ED] mt-1">Anexo directo à conversa</p>
        </div>
      )}

      <div
        id="messenger-school-shell"
        onClick={(e) => e.stopPropagation()}
        className={`bg-white text-[#232529] flex flex-col overflow-hidden transition-all duration-300 shadow-[0_24px_64px_rgba(35,37,41,0.18)] ring-1 ring-[#232529]/[0.06] ${
          isExpanded
            ? 'w-full h-full sm:w-[98vw] sm:h-[96vh] sm:rounded-[28px]'
            : 'w-full h-full sm:w-[92vw] sm:max-w-5xl sm:h-[86vh] sm:max-h-[800px] sm:rounded-[28px]'
        }`}
      >
        {/* TOP BAR */}
        <div className="bg-white border-b border-[#E8E8ED] px-5 py-3 flex items-center justify-between shrink-0 select-none">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-[#E05A4F] flex items-center justify-center shadow-xs text-white">
              <MessageSquare className="w-4 h-4 fill-white" />
            </div>
            <div>
              <span className="text-[15px] font-bold text-[#232529] leading-none block">
                {isAdmin ? 'Central de Suporte & Mensagens' : 'Suporte & Mensagens'}
              </span>
              <span className="text-[11px] text-[#6E6E73] flex items-center gap-1.5 mt-0.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isRealtimeConnected ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                />
                {isRealtimeConnected ? 'Tempo real activo' : 'A reconectar...'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSoundEnabled((prev) => !prev)}
              className="w-9 h-9 text-[#6E6E73] hover:text-[#232529] hover:bg-[#F3F5F8] rounded-full transition-colors cursor-pointer flex items-center justify-center"
              title={soundEnabled ? 'Silenciar sons' : 'Activar sons'}
            >
              {soundEnabled ? (
                <Volume2 className="w-4 h-4 text-[#E05A4F]" />
              ) : (
                <VolumeX className="w-4 h-4 text-[#6E6E73]" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setIsExpanded((prev) => !prev)}
              className="w-9 h-9 text-[#6E6E73] hover:text-[#232529] hover:bg-[#F3F5F8] rounded-full transition-colors cursor-pointer hidden sm:flex items-center justify-center"
              title={isExpanded ? 'Reduzir janela' : 'Maximizar'}
            >
              {isExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 bg-[#F3F5F8] text-[#383B42] hover:text-[#232529] hover:bg-[#E8E8ED] rounded-full transition-colors cursor-pointer flex items-center justify-center"
              title="Fechar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* BODY */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* LEFT SIDEBAR */}
          <div className="w-full md:w-80 lg:w-84 bg-[#F8F9FA] border-r border-[#E8E8ED] flex flex-col shrink-0">
            <div className="p-4 pb-2.5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-[16px] font-bold text-[#232529] tracking-tight">
                  {isAdmin ? 'Conversas & Pedidos' : 'Os Seus Canais'}
                </h2>
                <span className="text-[11px] font-semibold bg-[#F3F5F8] text-[#E05A4F] px-2.5 py-0.5 rounded-full">
                  {visibleChannels.length} {visibleChannels.length === 1 ? 'canal' : 'canais'}
                </span>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-[#6E6E73] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder={isAdmin ? 'Pesquisar escola ou utilizador...' : 'Pesquisar conversas...'}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full h-10 pl-10 pr-3 bg-white border border-[#E8E8ED] focus:border-[#E05A4F] rounded-full text-xs text-[#232529] placeholder-[#6E6E73] focus:outline-none focus:ring-2 focus:ring-[#E05A4F]/20 transition-all"
                />
              </div>

              {isAdmin && (
                <div className="flex items-center gap-1 mt-3 overflow-x-auto scrollbar-none">
                  {(
                    [
                      ['all', 'Todas'],
                      ['support', 'Suporte'],
                      ['open', 'Abertas'],
                      ['resolved', 'Resolvidas'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setChannelFilter(key)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                        channelFilter === key
                          ? 'bg-[#E05A4F] text-white'
                          : 'bg-white text-[#6E6E73] hover:bg-[#E8E8ED]/70 border border-[#E8E8ED]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto px-2.5 py-2 space-y-1">
              {filteredChannels.length === 0 ? (
                <div className="text-center py-8 px-3 text-xs text-[#6E6E73]">
                  Nenhuma conversa encontrada.
                </div>
              ) : (
                filteredChannels.map((channel) => {
                  const isSelected = channel.id === activeChannel.id;
                  const unread = getUnreadForChannel(channel);
                  const isSup = channel.kind === 'support' || channel.id.startsWith('support-');
                  const isResolved = channel.status === 'resolved';

                  return (
                    <button
                      key={channel.id}
                      type="button"
                      onClick={() => {
                        setSelectedChannelId(channel.id);
                        onMarkChannelRead?.(channel.id);
                      }}
                      className={`w-full p-2.5 rounded-[18px] transition-all cursor-pointer flex items-center gap-3 text-left ${
                        isSelected
                          ? 'bg-white text-[#E05A4F] shadow-[0_2px_8px_rgba(35,37,41,0.06)] ring-1 ring-[#232529]/[0.04]'
                          : 'hover:bg-[#F3F5F8] text-[#232529]'
                      }`}
                    >
                      <div className="relative shrink-0">
                        <div
                          className={`w-11 h-11 rounded-full flex items-center justify-center ${
                            isSelected
                              ? 'bg-[#E05A4F] text-white'
                              : isSup
                                ? 'bg-[#E05A4F]/10 text-[#E05A4F]'
                                : 'bg-[#F3F5F8] text-[#383B42]'
                          }`}
                        >
                          {renderChannelIcon(channel)}
                        </div>
                        {unread > 0 && (
                          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#E05A4F] text-white text-[10px] font-bold flex items-center justify-center border-2 border-white">
                            {unread > 9 ? '9+' : unread}
                          </span>
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className={`text-[12.5px] font-bold truncate ${
                              isSelected ? 'text-[#E05A4F]' : 'text-[#232529]'
                            }`}
                          >
                            {channel.name}
                          </span>
                          <span className="text-[10.5px] text-[#6E6E73] shrink-0">
                            {channel.lastMessageTime || ''}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#6E6E73] truncate mt-0.5">
                          {channel.lastMessageSnippet || channel.description}
                        </p>
                        {isAdmin && isSup && (
                          <span
                            className={`inline-block mt-1 text-[10px] font-semibold ${
                              isResolved ? 'text-emerald-600' : 'text-[#E05A4F]'
                            }`}
                          >
                            {isResolved ? 'Resolvido' : 'Aberto'} · {channel.schoolName}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* CENTER CHAT STREAM */}
          <div className="flex-1 flex flex-col min-w-0 bg-white">
            <div className="h-16 px-5 border-b border-[#E8E8ED] flex items-center justify-between bg-white shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-[#E05A4F] flex items-center justify-center text-white shrink-0">
                  {renderChannelIcon(activeChannel)}
                </div>
                <div className="min-w-0">
                  <h3 className="text-[14px] font-bold text-[#232529] truncate">
                    {activeChannel.name}
                  </h3>
                  <p className="text-[11.5px] text-[#6E6E73] truncate">
                    {isActiveSupport
                      ? isAdmin
                        ? `${activeChannel.ownerUserName || 'Utilizador'} · ${activeChannel.schoolName}`
                        : 'Canal directo e privado com a equipa de suporte DME'
                      : activeChannel.schoolName}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 text-[#E05A4F] shrink-0">
                {isAdmin && isActiveSupport && onToggleChannelStatus && (
                  <button
                    type="button"
                    onClick={() =>
                      onToggleChannelStatus(
                        activeChannel.id,
                        activeChannel.status === 'resolved' ? 'open' : 'resolved'
                      )
                    }
                    className={`mr-1 px-3 h-8 rounded-full text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                      activeChannel.status === 'resolved'
                        ? 'bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED]'
                        : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                    }`}
                  >
                    {activeChannel.status === 'resolved' ? (
                      <>
                        <RotateCcw className="w-3.5 h-3.5" /> Reabrir
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" /> Resolver
                      </>
                    )}
                  </button>
                )}
                {onStartCall && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        onStartCall(`call-${activeChannel.id}`, `Voz — ${activeChannel.name}`, false)
                      }
                      className="p-2 hover:bg-[#F3F5F8] rounded-full transition-colors cursor-pointer"
                      title="Chamada de voz"
                    >
                      <Phone className="w-4 h-4 fill-current" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onStartCall(`call-${activeChannel.id}`, `Vídeo — ${activeChannel.name}`, true)
                      }
                      className="p-2 hover:bg-[#F3F5F8] rounded-full transition-colors cursor-pointer"
                      title="Chamada de vídeo"
                    >
                      <Video className="w-4 h-4 fill-current" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setShowDetailsSidebar((prev) => !prev)}
                  className={`p-2 rounded-full transition-colors cursor-pointer ${
                    showDetailsSidebar ? 'bg-[#F3F5F8]' : 'hover:bg-[#F3F5F8]'
                  }`}
                  title="Detalhes da conversa"
                >
                  <Info className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 bg-white">
              <div className="text-center py-4 border-b border-[#E8E8ED] mb-2">
                <div className="w-12 h-12 mx-auto rounded-full bg-[#E05A4F] flex items-center justify-center text-white shadow-xs mb-2">
                  {renderChannelIcon(activeChannel)}
                </div>
                <h3 className="text-sm font-bold text-[#232529]">{activeChannel.name}</h3>
                <p className="text-xs text-[#6E6E73] max-w-md mx-auto mt-0.5">
                  {activeChannel.description}
                </p>
                <div className="mt-2 inline-flex items-center gap-1.5 bg-[#F3F5F8] text-[#383B42] text-[11px] px-3 py-1 rounded-full font-medium">
                  <Lock className="w-3 h-3 text-[#232529]" />
                  <span>
                    {isActiveSupport
                      ? 'Conversa privada entre o remetente e o Suporte DME'
                      : `Mensagens restritas a ${activeChannel.schoolName}`}
                  </span>
                </div>
              </div>

              {renderMessagesList()}
            </div>

            {pendingAttachment && (
              <div className="px-4 py-2.5 bg-[#F8F9FA] border-t border-[#E8E8ED] flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {pendingAttachment.type === 'image' ? (
                    <img
                      src={pendingAttachment.url}
                      alt="Miniatura"
                      className="w-10 h-10 rounded-[12px] object-cover border border-[#E8E8ED] shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-[12px] bg-[#E8E8ED] text-[#E05A4F] flex items-center justify-center shrink-0">
                      <FileText className="w-5 h-5" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-[#232529] truncate block">
                      {pendingAttachment.name}
                    </span>
                    <span className="text-[11px] text-[#6E6E73]">
                      Pronto para envio · {pendingAttachment.size}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingAttachment(null)}
                  className="w-7 h-7 rounded-full text-[#6E6E73] hover:text-[#E05A4F] hover:bg-[#F3F5F8] flex items-center justify-center cursor-pointer"
                  title="Remover anexo"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="p-3.5 border-t border-[#E8E8ED] bg-white shrink-0">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSend();
                }}
                className="flex items-center gap-2"
              >
                <div className="flex items-center gap-1 text-[#E05A4F]">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-9 h-9 hover:bg-[#F3F5F8] rounded-full transition-colors cursor-pointer flex items-center justify-center"
                    title="Anexar documento"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    className="w-9 h-9 hover:bg-[#F3F5F8] rounded-full transition-colors cursor-pointer flex items-center justify-center"
                    title="Anexar imagem"
                  >
                    <ImageIcon className="w-4 h-4" />
                  </button>
                </div>

                <div className="relative flex-1">
                  <input
                    ref={inputRef}
                    type="text"
                    value={inputText}
                    onChange={handleInputChange}
                    placeholder={
                      isActiveSupport && !isAdmin
                        ? 'Descreva a sua dúvida ou pedido ao suporte...'
                        : `Escrever mensagem como ${currentSenderName.split(' ')[0]}...`
                    }
                    className="w-full h-10 pl-4 pr-10 rounded-full text-[13px] text-[#232529] bg-[#F3F5F8] hover:bg-[#E8E8ED]/70 focus:bg-white border border-transparent focus:border-[#E05A4F] placeholder-[#6E6E73] focus:outline-none focus:ring-2 focus:ring-[#E05A4F]/20 transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowEmojiPicker((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6E6E73] hover:text-[#E05A4F] transition-colors cursor-pointer"
                    title="Emoji"
                  >
                    <Smile className="w-4 h-4" />
                  </button>
                  {showEmojiPicker && (
                    <div className="absolute bottom-12 right-0 bg-white border border-[#E1E3E8] shadow-sm rounded-[20px] p-2 flex items-center gap-1.5 z-20">
                      {messengerEmojis.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => {
                            setInputText((prev) => prev + emoji);
                            setShowEmojiPicker(false);
                          }}
                          className="text-lg hover:scale-125 transition-transform p-1 cursor-pointer"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {inputText.trim() || pendingAttachment ? (
                  <button
                    type="submit"
                    className="w-10 h-10 rounded-full bg-[#E05A4F] hover:brightness-95 active:scale-95 text-white flex items-center justify-center transition-all cursor-pointer shrink-0 shadow-xs"
                    title="Enviar mensagem"
                  >
                    <Send className="w-4 h-4 fill-white" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleSend('👍')}
                    className="w-10 h-10 rounded-full text-[#E05A4F] hover:bg-[#F3F5F8] active:scale-95 flex items-center justify-center transition-all cursor-pointer shrink-0"
                    title="Enviar polegar para cima"
                  >
                    <ThumbsUp className="w-5 h-5 fill-current" />
                  </button>
                )}
              </form>
            </div>
          </div>

          {showDetailsSidebar && (
            <div className="w-72 bg-[#F8F9FA] border-l border-[#E8E8ED] flex flex-col shrink-0 overflow-y-auto">
              <div className="p-4 border-b border-[#E8E8ED] flex items-center justify-between">
                <span className="text-[12px] font-bold text-[#6E6E73]">Detalhes da Conversa</span>
                <button
                  type="button"
                  onClick={() => setShowDetailsSidebar(false)}
                  className="w-7 h-7 rounded-full text-[#6E6E73] hover:text-[#232529] hover:bg-[#F3F5F8] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 text-center border-b border-[#E8E8ED]">
                <div className="w-14 h-14 mx-auto rounded-full bg-[#E05A4F] flex items-center justify-center text-white shadow-xs mb-2">
                  {renderChannelIcon(activeChannel)}
                </div>
                <h4 className="text-sm font-bold text-[#232529]">{activeChannel.name}</h4>
                <p className="text-xs text-[#6E6E73] mt-0.5">{activeChannel.schoolName}</p>
              </div>
              <div className="p-4 space-y-3 text-xs">
                <div>
                  <span className="text-[11px] font-semibold text-[#6E6E73] block mb-1">Tipo</span>
                  <span className="font-semibold text-[#232529]">
                    {isActiveSupport ? 'Atendimento de Suporte DME' : 'Canal Interno da Escola'}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] font-semibold text-[#6E6E73] block mb-1">Estado</span>
                  <span
                    className={`font-semibold ${
                      activeChannel.status === 'resolved' ? 'text-emerald-600' : 'text-[#E05A4F]'
                    }`}
                  >
                    {activeChannel.status === 'resolved' ? 'Resolvido' : 'Aberto'}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] font-semibold text-[#6E6E73] block mb-1">
                    Remetente Actual
                  </span>
                  <span className="font-semibold text-[#232529]">{currentSenderName}</span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <>
        {hiddenFileInputs}
        {imageLightbox && typeof document !== 'undefined' && document.body
          ? createPortal(imageLightbox, document.body)
          : imageLightbox}
        <NativeBottomSheet
          id="messenger-school-shell"
          isOpen={isOpen}
          onClose={onClose}
          zIndexClass="z-[100]"
          closeOnEscape={!previewModalImage}
          title={mobilePane === 'channels' ? 'Canais e Suporte' : activeChannel.name}
          subtitle={isRealtimeConnected ? 'Tempo real activo' : 'A reconectar...'}
          headerRight={
            <button
              type="button"
              onClick={() => setMobilePane((prev) => (prev === 'chat' ? 'channels' : 'chat'))}
              className="h-9 px-3 rounded-full bg-[#F3F5F8] text-[#1F1F1F] text-xs font-semibold cursor-pointer relative"
            >
              {mobilePane === 'chat' ? `Canais (${visibleChannels.length})` : 'Chat'}
              {mobilePane === 'chat' && totalUnread > 0 && (
                <span className="ml-1 inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-[#E05A4F] text-white text-[10px] font-bold">
                  {totalUnread}
                </span>
              )}
            </button>
          }
          bodyClassName="flex-1 flex flex-col min-h-0 overflow-hidden p-0"
        >
          {mobilePane === 'channels' ? (
            <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-[#F8F9FA]">
              <div className="p-3">
                <input
                  type="text"
                  placeholder="Pesquisar..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 bg-white border border-[#C4C7C5] focus:border-[#E05A4F] rounded-[10px] text-[15px] text-[#1F1F1F] focus:outline-none"
                />
              </div>
              <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-1.5">
                {filteredChannels.map((ch) => {
                  const isSelected = ch.id === activeChannel.id;
                  const unread = getUnreadForChannel(ch);
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => {
                        setSelectedChannelId(ch.id);
                        onMarkChannelRead?.(ch.id);
                        setMobilePane('chat');
                      }}
                      className={`w-full p-3 rounded-[16px] flex items-center gap-3 text-left cursor-pointer ${
                        isSelected
                          ? 'bg-white text-[#E05A4F] ring-1 ring-[#E05A4F]/30'
                          : 'bg-white/80 text-[#1F1F1F]'
                      }`}
                    >
                      <div className="w-10 h-10 rounded-full bg-[#F3F5F8] text-[#E05A4F] flex items-center justify-center shrink-0">
                        {renderChannelIcon(ch)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[14px] font-semibold truncate">{ch.name}</span>
                          {unread > 0 && (
                            <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#E05A4F] text-white text-[10px] font-bold flex items-center justify-center">
                              {unread}
                            </span>
                          )}
                        </div>
                        <p className="text-[12px] text-[#5F6368] truncate">
                          {ch.lastMessageSnippet || ch.description}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-white">
              <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-white overscroll-contain">
                {renderMessagesList()}
              </div>
              <div className="p-3 border-t border-[#E1E3E8] bg-white shrink-0">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSend();
                  }}
                  className="flex items-center gap-2"
                >
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-10 h-10 rounded-full text-[#E05A4F] hover:bg-[#F3F5F8] flex items-center justify-center shrink-0 cursor-pointer"
                    aria-label="Anexar ficheiro"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    className="w-10 h-10 rounded-full text-[#E05A4F] hover:bg-[#F3F5F8] flex items-center justify-center shrink-0 cursor-pointer"
                    aria-label="Anexar imagem"
                  >
                    <ImageIcon className="w-4 h-4" />
                  </button>
                  <input
                    ref={inputRef}
                    type="text"
                    value={inputText}
                    onChange={handleInputChange}
                    placeholder="Escrever mensagem..."
                    className="flex-1 min-h-[44px] px-3.5 rounded-[10px] bg-white border border-[#C4C7C5] focus:border-2 focus:border-[#E05A4F] text-[16px] text-[#1F1F1F] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!inputText.trim() && !pendingAttachment}
                    className="w-11 h-11 rounded-full bg-[#E05A4F] disabled:opacity-40 text-white flex items-center justify-center shrink-0 cursor-pointer"
                    aria-label="Enviar mensagem"
                  >
                    <Send className="w-4 h-4 fill-white" />
                  </button>
                </form>
              </div>
            </div>
          )}
        </NativeBottomSheet>
      </>
    );
  }

  return typeof document !== 'undefined' && document.body
    ? createPortal(
        <>
          {imageLightbox}
          {modalContent}
        </>,
        document.body
      )
    : modalContent;
};
