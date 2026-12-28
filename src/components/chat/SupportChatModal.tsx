import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Send, ShieldCheck, MessageSquare, School, User, Paperclip, Search, Maximize2, Minimize2, Lock, ThumbsUp, Smile, Image as ImageIcon, Phone, Video, Clock, Info, Download, FileText, File as FileGeneric, Volume2, VolumeX, Eye } from 'lucide-react';
import type { ChatChannel, ChatMessage, ChatRole, UserAccount } from '../../types';
import { realtimeChat } from '../../utils/realtimeChat';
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
    }
  ) => void;
  onStartCall?: (roomId: string, title: string, isVideo: boolean) => void;
}

// Gentle Web Audio synthesizers for iconic Messenger sounds
const playMessengerSound = (type: 'send' | 'receive') => {
  try {
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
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
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.1);
      osc.start();
      osc.stop(ctx.currentTime + 0.1);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
      osc.start();
      osc.stop(ctx.currentTime + 0.22);
    }
  } catch {
    // ignore audio context restrictions
  }
};

const formatFileSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export const SupportChatModal: React.FC<SupportChatModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  activeRole,
  channels,
  messages,
  onSendMessage,
  onStartCall,
}) => {
  // 1. DETERMINE CURRENT USER'S SCHOOL (SCHOOL ISOLATION)
  // The user can ONLY see people from their school. No interaction with other schools.
  const userSchoolName = 
    currentUser?.schoolName || 
    'Unidade Escolar Municipal';

  const normalizedUserSchool = (userSchoolName || 'Unidade Escolar Municipal').toLowerCase().trim();

  // Filter channels strictly for the user's school with safe fallback
  const schoolChannels = (channels || [])
    .map((c) => ({
      ...c,
      schoolName: c.schoolName || 'Unidade Escolar Municipal',
    }))
    .filter((c) => {
      const channelSchool = (c.schoolName || 'Unidade Escolar Municipal').toLowerCase().trim();
      return channelSchool === normalizedUserSchool;
    });

  const [selectedChannelId, setSelectedChannelId] = useState<string>(
    schoolChannels[0]?.id || 'emc-mural-interno'
  );

  const defaultSenderName = currentUser
    ? `${currentUser.firstName} ${currentUser.lastName}`.trim()
    : activeRole === 'admin' ? 'Administrador DME'
    : activeRole === 'diretor' ? 'Direcção Escolar'
    : 'Docente';

  const defaultSenderRole: ChatRole = 
    currentUser?.role === 'admin' ? 'admin' :
    currentUser?.role === 'diretor' ? 'diretor' :
    currentUser?.role === 'professor' ? 'professor' : 
    activeRole;

  const [currentSenderName, setCurrentSenderName] = useState<string>(defaultSenderName);
  const [currentSenderRole, setCurrentSenderRole] = useState<ChatRole>(defaultSenderRole);

  const isMobile = useIsMobileViewport();
  const [mobilePane, setMobilePane] = useState<'channels' | 'chat'>('chat');
  const [inputText, setInputText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [isWaitingForReply, setIsWaitingForReply] = useState(false);
  const [lastSentMessageId, setLastSentMessageId] = useState<string | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const [showDetailsSidebar, setShowDetailsSidebar] = useState(false);
  const [activeCallType, setActiveCallType] = useState<'audio' | 'video' | null>(null);
  const [messageReactions, setMessageReactions] = useState<Record<string, string>>({});
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);

  // File import state
  const [pendingAttachment, setPendingAttachment] = useState<{
    name: string;
    size: string;
    type: 'image' | 'pdf' | 'document' | 'other';
    url: string;
  } | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [previewModalImage, setPreviewModalImage] = useState<string | null>(null);

  // Realtime remote typing indicators
  const [remoteTyping, setRemoteTyping] = useState<{ senderName: string } | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  // Update selected channel if current list changes
  useEffect(() => {
    if (!schoolChannels.some((c) => c.id === selectedChannelId) && schoolChannels.length > 0) {
      setSelectedChannelId(schoolChannels[0].id);
    }
  }, [schoolChannels, selectedChannelId]);

  const activeChannel = schoolChannels.find((c) => c.id === selectedChannelId) || schoolChannels[0] || {
    id: 'emc-mural-interno',
    name: `Mural Interno, ${userSchoolName}`,
    schoolName: userSchoolName,
    category: 'Canal da Escola',
    description: `Comunicação interna oficial de ${userSchoolName}`,
    iconType: 'school' as const,
    targetAudience: 'Equipe Escolar',
    unreadCount: 0,
    members: []
  };

  const currentChannelMessages = messages.filter((m) => m.channelId === activeChannel.id);

  const q = (searchQuery || '').toLowerCase().trim();
  const filteredMessages = currentChannelMessages.filter((m) => {
    if (!q) return true;
    const contentMatch = (m.content || '').toLowerCase().includes(q);
    const senderMatch = (m.senderName || '').toLowerCase().includes(q);
    const attachMatch = m.attachmentName ? (m.attachmentName || '').toLowerCase().includes(q) : false;
    return contentMatch || senderMatch || attachMatch;
  });

  // Scroll to bottom
  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, selectedChannelId, isOpen, pendingAttachment]);

  // Real-time synchronization subscription (BroadcastChannel + storage)
  useEffect(() => {
    const unsubMsg = realtimeChat.subscribeMessages((incomingMsg) => {
      // If the incoming message is in our current channel and from someone else
      if (incomingMsg.channelId === activeChannel.id && incomingMsg.senderName !== currentSenderName) {
        if (soundEnabled) playMessengerSound('receive');
        
        // UNLOCK WAITING: The counterpart has answered!
        if (isWaitingForReply) {
          setIsWaitingForReply(false);
          setLastSentMessageId(null);
          setTimeout(() => {
            inputRef.current?.focus();
          }, 100);
        }
      }
    });

    const unsubTyping = realtimeChat.subscribeTyping((typingEvent) => {
      if (typingEvent.channelId === activeChannel.id && typingEvent.senderName !== currentSenderName) {
        if (typingEvent.isTyping) {
          setRemoteTyping({ senderName: typingEvent.senderName });
        } else {
          setRemoteTyping(null);
        }
      }
    });

    return () => {
      unsubMsg();
      unsubTyping();
    };
  }, [activeChannel.id, currentSenderName, isWaitingForReply, soundEnabled]);

  // Handle file selection (compress images < 60KB and avoid giant Base64 blobs in DB)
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
        // Fallback metadata only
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

  // Drag and drop handlers
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      handleProcessFile(files[0]);
    }
  };

  // Handle typing broadcast
  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setInputText(e.target.value);
    realtimeChat.sendTyping(activeChannel.id, currentSenderName, e.target.value.length > 0);
  };

  // Send message in REALTIME (No simulation!)
  const handleSend = (textToSend?: string) => {
    if (isWaitingForReply) return;

    const text = (textToSend || inputText).trim();
    if (!text && !pendingAttachment) return;

    const newMsgId = `msg-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;

    const messagePayload: ChatMessage = {
      id: newMsgId,
      channelId: activeChannel.id,
      schoolName: userSchoolName,
      senderId: `user-${(currentSenderName || 'user').toLowerCase().replace(/\s+/g, '-')}`,
      senderName: currentSenderName,
      senderRole: currentSenderRole,
      content: text || (pendingAttachment ? `[Ficheiro anexado: ${pendingAttachment.name}]` : ''),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      status: 'sent',
      attachmentName: pendingAttachment?.name,
      attachmentSize: pendingAttachment?.size,
      attachmentType: pendingAttachment?.type,
      attachmentUrl: pendingAttachment?.url,
    };

    if (soundEnabled) playMessengerSound('send');

    // Broadcast across tabs/windows in true real-time
    realtimeChat.sendMessage(messagePayload);
    realtimeChat.sendTyping(activeChannel.id, currentSenderName, false);

    // Call parent handler to persist in App state
    onSendMessage(
      activeChannel.id,
      messagePayload.content,
      currentSenderRole,
      currentSenderName,
      userSchoolName,
      pendingAttachment || undefined
    );

    // Reset input and attachment
    setInputText('');
    setPendingAttachment(null);
    setShowEmojiPicker(false);

    // STRICT WAITING REQUIREMENT: User must wait for someone else's reply before sending again!
    setIsWaitingForReply(true);
    setLastSentMessageId(newMsgId);
  };

  const handleReact = (msgId: string, emoji: string) => {
    setMessageReactions((prev) => ({
      ...prev,
      [msgId]: prev[msgId] === emoji ? '' : emoji
    }));
  };

  const messengerEmojis = ['❤️', '👍', '😆', '😮', '😢', '🙏', '👏', '🔥'];

  const schoolMembers = activeChannel.members || [
    { id: currentUser?.id || 'current-user', name: defaultSenderName, role: defaultSenderRole, online: true },
  ];

  const handleEscapeRequest = () => {
    if (previewModalImage) {
      setPreviewModalImage(null);
    } else {
      onClose();
    }
  };

  useModalStackEntry({
    isOpen: isOpen && (!isMobile || Boolean(previewModalImage)),
    onClose: handleEscapeRequest,
    baseZIndex: previewModalImage ? 160 : 120,
  });

  useEffect(() => {
    if (!isOpen || isMobile) return;
    return acquireModalBodyScrollLock();
  }, [isOpen, isMobile]);

  if (!isOpen) return null;

  const hiddenFileInputs = (
    <>
      <input
        type="file"
        ref={fileInputRef}
        accept=".pdf,.doc,.docx,.xls,.xlsx,.txt"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files[0]) {
            handleProcessFile(e.target.files[0]);
          }
        }}
      />
      <input
        type="file"
        ref={imageInputRef}
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files[0]) {
            handleProcessFile(e.target.files[0]);
          }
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
            <Download className="w-4 h-4" /> Transferir Imagem Original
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

  const modalContent = (
    <div
      data-modal-shell="true"
      data-no-sheet="true"
      role="dialog"
      aria-modal="true"
      aria-label="Mensagens"
      className="fixed inset-0 z-[100] flex items-center justify-center p-0 sm:p-4 bg-[#232529]/50 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={onClose}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Hidden File Inputs for real image & document imports */}
      <input
        type="file"
        ref={fileInputRef}
        accept=".pdf,.doc,.docx,.xls,.xlsx,.txt"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files[0]) {
            handleProcessFile(e.target.files[0]);
          }
        }}
      />
      <input
        type="file"
        ref={imageInputRef}
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files[0]) {
            handleProcessFile(e.target.files[0]);
          }
        }}
      />

      {/* Hidden image lightbox is rendered exclusively via portal at z-[160] */}

      {/* Drag & Drop Visual Indicator */}
      {isDraggingFile && (
        <div className="absolute inset-4 z-60 rounded-[28px] border-4 border-dashed border-[#E05A4F] bg-[#E05A4F]/20 backdrop-blur-xs flex flex-col items-center justify-center text-white pointer-events-none animate-in zoom-in-95">
          <div className="w-16 h-16 rounded-full bg-[#E05A4F] flex items-center justify-center mb-3">
            <Paperclip className="w-8 h-8 text-white" />
          </div>
          <h3 className="text-xl font-bold text-white">Solte o ficheiro ou imagem aqui</h3>
          <p className="text-sm text-[#E8E8ED] mt-1">Importação directa em tempo real para a conversa escolar</p>
        </div>
      )}

      {/* Main Messenger Shell */}
      <div
        id="messenger-school-shell"
        onClick={(e) => e.stopPropagation()}
        className={`bg-white text-[#232529] flex flex-col overflow-hidden transition-all duration-300 shadow-[0_24px_64px_rgba(35,37,41,0.18)] ring-1 ring-[#232529]/[0.06] ${
          isExpanded
            ? 'w-full h-full sm:w-[98vw] sm:h-[96vh] sm:rounded-[28px]'
            : 'w-full h-full sm:w-[92vw] sm:max-w-5xl sm:h-[86vh] sm:max-h-[800px] sm:rounded-[28px]'
        }`}
      >
        {/* TOP MESSENGER BAR */}
        <div className="bg-white border-b border-[#E8E8ED] px-5 py-3 flex items-center justify-between shrink-0 select-none">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-[#E05A4F] flex items-center justify-center shadow-xs text-white">
              <MessageSquare className="w-4 h-4 fill-white" />
            </div>
            <span className="text-[15px] font-bold text-[#232529]">Mensagens</span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSoundEnabled((prev) => !prev)}
              className="w-9 h-9 text-[#6E6E73] hover:text-[#232529] hover:bg-[#F3F5F8] rounded-full transition-colors cursor-pointer flex items-center justify-center"
              title={soundEnabled ? 'Silenciar sons' : 'Activar sons das mensagens'}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4 text-[#E05A4F]" /> : <VolumeX className="w-4 h-4 text-[#6E6E73]" />}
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
              title="Fechar Mensagens"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* WORKSPACE: Channels of YOUR SCHOOL + Chat stream */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* ================= LEFT SIDEBAR ================= */}
          <div className="w-full md:w-80 lg:w-84 bg-[#F8F9FA] border-r border-[#E8E8ED] flex flex-col shrink-0">
            <div className="p-4 pb-2.5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-[17px] font-bold text-[#232529] tracking-tight">Conversas da Escola</h2>
                <span className="text-[11px] font-semibold bg-[#F3F5F8] text-[#E05A4F] px-2.5 py-0.5 rounded-full">
                  {schoolChannels.length} canais
                </span>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-[#6E6E73] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder={`Pesquisar em ${userSchoolName}...`}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full h-10 max-md:min-h-[44px] pl-10 pr-3 bg-[#F3F5F8] max-md:bg-white hover:bg-[#E8E8ED]/70 focus:bg-white border border-transparent max-md:border-[#C4C7C5] focus:border-[#E05A4F] rounded-full max-md:rounded-[10px] text-xs max-md:text-[16px] text-[#232529] placeholder-[#6E6E73] focus:outline-none focus:ring-2 focus:ring-[#E05A4F]/20 transition-all"
                />
              </div>
            </div>

            <div className="px-3.5 py-2.5 flex items-center gap-3 overflow-x-auto scrollbar-none border-b border-[#E8E8ED] shrink-0">
              {schoolMembers.map((m) => {
                const isCurrent = m.name === currentSenderName;
                const initials = m.name.split(' ').map(w => w[0]).filter(Boolean).slice(0, 2).join('');
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setCurrentSenderName(m.name);
                      if ((m.role || '').toLowerCase().includes('diretor')) {
                        setCurrentSenderRole('diretor');
                      } else {
                        setCurrentSenderRole('professor');
                      }
                      setIsWaitingForReply(false);
                    }}
                    className="flex flex-col items-center gap-1 shrink-0 group cursor-pointer focus:outline-none"
                    title={`Entrar como ${m.name} (${m.role})`}
                  >
                    <div className="relative">
                      <div className={`w-11 h-11 rounded-full flex items-center justify-center text-xs font-bold transition-all ${
                        isCurrent
                          ? 'ring-2 ring-[#E05A4F] ring-offset-2 bg-[#E05A4F] text-white'
                          : 'bg-[#F3F5F8] text-[#383B42] group-hover:bg-[#E8E8ED]'
                      }`}>
                        {initials}
                      </div>
                      {m.online && (
                        <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-[#E05A4F] border-2 border-white" />
                      )}
                    </div>
                    <span className={`text-[11px] max-w-[58px] truncate text-center ${
                      isCurrent ? 'font-bold text-[#E05A4F]' : 'text-[#6E6E73]'
                    }`}>
                      {m.name.split(' ')[0]}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex-1 overflow-y-auto px-2.5 py-2 space-y-1">
              {schoolChannels.map((channel) => {
                const isSelected = channel.id === activeChannel.id;

                return (
                  <button
                    key={channel.id}
                    type="button"
                    onClick={() => {
                      setSelectedChannelId(channel.id);
                      setIsWaitingForReply(false);
                    }}
                    className={`w-full p-2.5 rounded-[20px] transition-all cursor-pointer flex items-center gap-3 text-left ${
                      isSelected
                        ? 'bg-white text-[#E05A4F] shadow-[0_2px_8px_rgba(35,37,41,0.06)] ring-1 ring-[#232529]/[0.04]'
                        : 'hover:bg-[#F3F5F8] text-[#232529]'
                    }`}
                  >
                    <div className="relative shrink-0">
                      <div className={`w-11 h-11 rounded-full flex items-center justify-center text-sm font-bold ${
                        isSelected
                          ? 'bg-[#E05A4F] text-white'
                          : 'bg-[#F3F5F8] text-[#383B42]'
                      }`}>
                        {channel.iconType === 'shield' && <ShieldCheck className="w-5 h-5" />}
                        {channel.iconType === 'school' && <School className="w-5 h-5" />}
                        {channel.iconType === 'user' && <User className="w-5 h-5" />}
                      </div>
                      <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-[#E05A4F] border-2 border-white" />
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between">
                        <span className={`text-[12.5px] font-bold truncate ${isSelected ? 'text-[#E05A4F]' : 'text-[#232529]'}`}>
                          {channel.name}
                        </span>
                        <span className="text-[11px] text-[#6E6E73] shrink-0 ml-1">
                          {channel.lastMessageTime || 'Agora'}
                        </span>
                      </div>

                      <p className={`text-[11.5px] truncate mt-0.5 ${
                        isSelected ? 'text-[#E05A4F]/90 font-medium' : 'text-[#6E6E73]'
                      }`}>
                        {channel.lastMessageSnippet || channel.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* ================= CENTER ACTIVE CHAT STREAM ================= */}
          <div className="flex-1 flex flex-col min-w-0 bg-white">
            <div className="h-16 px-5 border-b border-[#E8E8ED] flex items-center justify-between bg-white shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="relative">
                  <div className="w-10 h-10 rounded-full bg-[#E05A4F] flex items-center justify-center text-xs font-bold text-white">
                    <School className="w-5 h-5" />
                  </div>
                  <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-[#E05A4F] border-2 border-white" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[14px] font-bold text-[#232529] truncate flex items-center gap-1.5">
                    {activeChannel.name}
                  </h3>
                  <p className="text-[11.5px] text-[#6E6E73] truncate">
                    {userSchoolName}
                  </p>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-1 text-[#E05A4F]">
                <button
                  type="button"
                  onClick={() => {
                    if (onStartCall) {
                      onStartCall(
                        `call-${activeChannel.id}`,
                        `Chamada de Voz, ${activeChannel.name}`,
                        false
                      );
                    } else {
                      setActiveCallType('audio');
                    }
                  }}
                  className="p-2 hover:bg-[#F3F5F8] rounded-full transition-colors cursor-pointer"
                  title="Iniciar chamada de voz funcional em tempo real"
                >
                  <Phone className="w-5 h-5 fill-current" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (onStartCall) {
                      onStartCall(
                        `call-${activeChannel.id}`,
                        `Chamada de Vídeo, ${activeChannel.name}`,
                        true
                      );
                    } else {
                      setActiveCallType('video');
                    }
                  }}
                  className="p-2 hover:bg-[#F3F5F8] rounded-full transition-colors cursor-pointer"
                  title="Iniciar chamada de vídeo funcional em tempo real"
                >
                  <Video className="w-5 h-5 fill-current" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowDetailsSidebar((prev) => !prev)}
                  className={`p-2 rounded-full transition-colors cursor-pointer ${
                    showDetailsSidebar ? 'bg-[#F3F5F8] text-[#E05A4F]' : 'hover:bg-[#F3F5F8] text-[#E05A4F]'
                  }`}
                  title="Detalhes do canal escolar"
                >
                  <Info className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Audio/Video Active Call Strip */}
            {activeCallType && (
              <div className="bg-[#F8F9FA] border-b border-[#E8E8ED] text-[#232529] p-3 px-4 flex items-center justify-between gap-3 animate-in slide-in-from-top-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full bg-[#E05A4F]/10 text-[#E05A4F] flex items-center justify-center">
                    {activeCallType === 'audio' ? <Phone className="w-4 h-4" /> : <Video className="w-4 h-4" />}
                  </div>
                  <div>
                    <h4 className="text-xs font-bold flex items-center gap-2 text-[#232529]">
                      <span>{activeCallType === 'audio' ? 'Chamada de Voz em Tempo Real' : 'Chamada de Vídeo em Directo'}</span>
                      <span className="w-2 h-2 rounded-full bg-[#E05A4F]" />
                    </h4>
                    <p className="text-[11px] text-[#6E6E73]">
                      Transmissão WebRTC activa com docentes de {userSchoolName}...
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {onStartCall && (
                    <button
                      type="button"
                      onClick={() => {
                        onStartCall(
                          `call-${activeChannel.id}`,
                          `Chamada de ${activeCallType === 'video' ? 'Vídeo' : 'Voz'} — ${activeChannel.name}`,
                          activeCallType === 'video'
                        );
                        setActiveCallType(null);
                      }}
                      className="px-3.5 py-1.5 bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] rounded-full text-xs font-semibold cursor-pointer transition-all"
                    >
                      Ecrã Zoom
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveCallType(null)}
                    className="px-3.5 py-1.5 bg-[#E05A4F] hover:brightness-95 text-white rounded-full text-xs font-semibold cursor-pointer transition-all"
                  >
                    Desligar
                  </button>
                </div>
              </div>
            )}

            {/* MESSAGES FEED */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 bg-white">
              <div className="text-center py-5 border-b border-[#E8E8ED] mb-3">
                <div className="w-14 h-14 mx-auto rounded-full bg-[#E05A4F] flex items-center justify-center text-white shadow-xs mb-2">
                  <School className="w-7 h-7" />
                </div>
                <h3 className="text-base font-bold text-[#232529]">{activeChannel.name}</h3>
                <p className="text-xs text-[#6E6E73] max-w-sm mx-auto mt-0.5">
                  {userSchoolName} · Membros internos autorizados
                </p>
                <div className="mt-2 inline-flex items-center gap-1.5 bg-[#F3F5F8] text-[#383B42] text-[11px] px-3 py-1 rounded-full font-medium">
                  <Lock className="w-3 h-3 text-[#232529]" />
                  <span>Isolamento total: mensagens restritas a esta escola.</span>
                </div>
              </div>

              {filteredMessages.length === 0 ? (
                <div className="text-center py-12 text-[#6E6E73] text-xs">
                  Nenhuma mensagem neste canal ainda. Seja o primeiro a enviar!
                </div>
              ) : (
                filteredMessages.map((msg) => {
                  const isMine = msg.senderName === currentSenderName;
                  const reaction = messageReactions[msg.id];

                  return (
                    <div
                      key={msg.id}
                      className={`group relative flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                    >
                      <div className="flex items-center gap-1.5 mb-1 px-1 text-[11px] text-[#6E6E73]">
                        {!isMine && <span className="font-bold text-[#383B42]">{msg.senderName}</span>}
                        <span>{msg.timestamp}</span>
                      </div>

                      <div className={`flex items-end gap-2 max-w-[85%] sm:max-w-[70%] ${isMine ? 'flex-row-reverse' : 'flex-row'}`}>
                        {!isMine && (
                          <div className="w-7 h-7 rounded-full bg-[#F3F5F8] text-[#383B42] flex items-center justify-center text-[11px] font-bold shrink-0 mb-0.5">
                            {msg.senderName.charAt(0)}
                          </div>
                        )}

                        <div className="relative group/bubble">
                          <div
                            className={`px-4 py-2.5 text-[14px] leading-relaxed select-text transition-all ${
                              isMine
                                ? 'bg-[#E05A4F] text-white rounded-[20px] rounded-br-[4px]'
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
                              <div className={`mt-2 p-2.5 rounded-[14px] flex items-center gap-3 border ${
                                isMine
                                  ? 'bg-white/15 border-white/25 text-white'
                                  : 'bg-white border-[#E8E8ED] text-[#232529]'
                              }`}>
                                <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                                  isMine ? 'bg-white/20 text-white' : 'bg-[#F3F5F8] text-[#E05A4F]'
                                }`}>
                                  {msg.attachmentType === 'pdf' ? (
                                    <FileText className="w-5 h-5" />
                                  ) : (
                                    <FileGeneric className="w-5 h-5" />
                                  )}
                                </div>

                                <div className="flex-1 min-w-0">
                                  <span className="text-xs font-bold truncate block">
                                    {msg.attachmentName || 'Documento Oficial'}
                                  </span>
                                  <span className={`text-[11px] ${isMine ? 'text-white/80' : 'text-[#6E6E73]'}`}>
                                    {msg.attachmentSize || 'Ficheiro'}
                                  </span>
                                </div>

                                <a
                                  href={msg.attachmentUrl}
                                  download={msg.attachmentName || 'documento'}
                                  className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                                    isMine ? 'bg-white/20 hover:bg-white/30 text-white' : 'bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#383B42]'
                                  }`}
                                  title="Transferir ficheiro"
                                >
                                  <Download className="w-4 h-4" />
                                </a>
                              </div>
                            )}
                          </div>

                          {reaction && (
                            <div className={`absolute -bottom-2 ${isMine ? 'left-2' : 'right-2'} bg-white shadow-xs border border-[#E8E8ED] px-1.5 py-0.5 rounded-full text-xs flex items-center gap-0.5 animate-in zoom-in-50`}>
                              <span>{reaction}</span>
                            </div>
                          )}

                          <div className={`absolute bottom-full mb-1.5 ${
                            isMine ? 'right-0' : 'left-0'
                          } hidden group-hover/bubble:flex items-center gap-1 bg-white border border-[#E8E8ED] shadow-md px-2 py-1 rounded-full z-10 animate-in fade-in`}>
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

                      {isMine && msg.id === lastSentMessageId && isWaitingForReply && (
                        <div className="flex items-center gap-1 mt-1 text-[11px] text-[#E05A4F] font-semibold pr-1">
                          <Clock className="w-3 h-3 animate-spin" />
                          <span>Enviado em tempo real · A aguardar resposta do destinatário...</span>
                        </div>
                      )}
                    </div>
                  );
                })
              )}

              {remoteTyping && (
                <div className="flex items-end gap-2 text-[#383B42] pt-1 animate-in fade-in duration-200">
                  <div className="w-7 h-7 rounded-full bg-[#E05A4F] text-white flex items-center justify-center text-[11px] font-bold shrink-0 mb-0.5">
                    {remoteTyping.senderName.charAt(0)}
                  </div>

                  <div className="bg-[#F3F5F8] px-4 py-3 rounded-[20px] rounded-bl-[4px] flex items-center gap-1.5">
                    <div className="w-2 h-2 rounded-full bg-[#6E6E73] animate-bounce" style={{ animationDelay: '0ms' }} />
                    <div className="w-2 h-2 rounded-full bg-[#6E6E73] animate-bounce" style={{ animationDelay: '180ms' }} />
                    <div className="w-2 h-2 rounded-full bg-[#6E6E73] animate-bounce" style={{ animationDelay: '360ms' }} />
                  </div>

                  <span className="text-[11px] text-[#6E6E73] font-medium ml-1">
                    {remoteTyping.senderName} está a escrever em tempo real...
                  </span>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {isWaitingForReply && (
              <div className="px-4 py-2.5 bg-[#F3F5F8] border-t border-b border-[#E8E8ED] flex items-center justify-between gap-3 text-xs text-[#232529] animate-in fade-in duration-200">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-full bg-[#E05A4F] text-white flex items-center justify-center shrink-0">
                    <Clock className="w-3 h-3 animate-spin" />
                  </div>
                  <span>
                    <strong>A aguardar resposta:</strong> Mensagem enviada em tempo real. O envio fica bloqueado até que outro membro da escola responda.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsWaitingForReply(false)}
                  className="px-3 py-1 bg-white hover:bg-[#E8E8ED] text-[#E05A4F] text-[11px] font-bold rounded-full cursor-pointer transition-colors shrink-0"
                  title="Desbloquear para enviar nova mensagem"
                >
                  Desbloquear Envio
                </button>
              </div>
            )}

            {pendingAttachment && (
              <div className="px-4 py-2.5 bg-[#F8F9FA] border-t border-[#E8E8ED] flex items-center justify-between gap-3 animate-in slide-in-from-bottom-2">
                <div className="flex items-center gap-3 min-w-0">
                  {pendingAttachment.type === 'image' ? (
                    <img
                      src={pendingAttachment.url}
                      alt="Miniatura"
                      className="w-10 h-10 rounded-[14px] object-cover border border-[#E8E8ED] shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-[14px] bg-[#E8E8ED] text-[#E05A4F] flex items-center justify-center shrink-0">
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
                    disabled={isWaitingForReply}
                    onClick={() => fileInputRef.current?.click()}
                    className="w-9 h-9 hover:bg-[#F3F5F8] disabled:opacity-40 disabled:cursor-not-allowed rounded-full transition-colors cursor-pointer flex items-center justify-center"
                    title="Importar documento oficial (PDF, DOCX, XLSX)"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    disabled={isWaitingForReply}
                    onClick={() => imageInputRef.current?.click()}
                    className="w-9 h-9 hover:bg-[#F3F5F8] disabled:opacity-40 disabled:cursor-not-allowed rounded-full transition-colors cursor-pointer flex items-center justify-center"
                    title="Importar imagem ou fotografia escolar"
                  >
                    <ImageIcon className="w-4 h-4" />
                  </button>
                </div>

                <div className="relative flex-1">
                  <input
                    ref={inputRef}
                    type="text"
                    disabled={isWaitingForReply}
                    value={inputText}
                    onChange={handleInputChange}
                    placeholder={
                      isWaitingForReply
                        ? 'A aguardar a resposta do interlocutor...'
                        : `Escrever em tempo real como ${currentSenderName.split(' ')[0]}...`
                    }
                    className={`w-full h-10 max-md:min-h-[44px] pl-4 pr-10 rounded-full text-xs sm:text-[13px] max-md:text-[16px] text-[#232529] transition-all ${
                      isWaitingForReply
                        ? 'bg-[#F3F5F8] text-[#6E6E73] placeholder-[#6E6E73] border border-[#E8E8ED] cursor-not-allowed'
                        : 'bg-[#F3F5F8] max-md:bg-white hover:bg-[#E8E8ED]/70 focus:bg-white border border-transparent max-md:border-[#C4C7C5] focus:border-[#E05A4F] placeholder-[#6E6E73] focus:outline-none focus:ring-2 focus:ring-[#E05A4F]/20'
                    }`}
                  />

                  <button
                    type="button"
                    disabled={isWaitingForReply}
                    onClick={() => setShowEmojiPicker((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6E6E73] hover:text-[#E05A4F] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    title="Escolher emoji"
                  >
                    <Smile className="w-4 h-4" />
                  </button>

                  {showEmojiPicker && !isWaitingForReply && (
                    <div className="absolute bottom-12 right-0 bg-white border border-[#E1E3E8] shadow-sm rounded-[20px] p-2 flex items-center gap-1.5 z-20 animate-in fade-in zoom-in-95">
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
                    disabled={isWaitingForReply}
                    className="w-10 h-10 rounded-full bg-[#E05A4F] hover:brightness-95 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed text-white flex items-center justify-center transition-all cursor-pointer shrink-0 shadow-xs"
                    title="Enviar mensagem em tempo real"
                  >
                    <Send className="w-4 h-4 fill-white" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isWaitingForReply}
                    onClick={() => handleSend('👍')}
                    className="w-10 h-10 rounded-full text-[#E05A4F] hover:bg-[#F3F5F8] active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center transition-all cursor-pointer shrink-0"
                    title="Enviar polegar para cima"
                  >
                    <ThumbsUp className="w-5 h-5 fill-current" />
                  </button>
                )}
              </form>
            </div>
          </div>

          {/* ================= RIGHT DETAILS SIDEBAR ================= */}
          {showDetailsSidebar && (
            <div className="w-72 bg-[#F8F9FA] border-l border-[#E8E8ED] flex flex-col shrink-0 overflow-y-auto animate-in slide-in-from-right-3 duration-200">
              <div className="p-4 border-b border-[#E8E8ED] flex items-center justify-between">
                <span className="text-[12px] font-bold text-[#6E6E73]">Detalhes da Unidade</span>
                <button
                  type="button"
                  onClick={() => setShowDetailsSidebar(false)}
                  className="w-7 h-7 rounded-full text-[#6E6E73] hover:text-[#232529] hover:bg-[#F3F5F8] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 text-center border-b border-[#E8E8ED]">
                <div className="w-16 h-16 mx-auto rounded-full bg-[#E05A4F] flex items-center justify-center text-xl font-bold text-white shadow-xs mb-2.5">
                  <School className="w-8 h-8" />
                </div>
                <h4 className="text-sm font-bold text-[#232529]">{userSchoolName}</h4>
                <p className="text-xs text-[#6E6E73] mt-0.5">{activeChannel.name}</p>
              </div>

              <div className="p-4 space-y-4 text-xs">
                <div>
                  <span className="text-[11.5px] font-semibold text-[#6E6E73] block mb-2">
                    Membros Autorizados
                  </span>
                  <div className="space-y-1.5">
                    {schoolMembers.map((m) => (
                      <div key={m.id} className="flex items-center justify-between p-2.5 bg-white rounded-[14px] ring-1 ring-[#232529]/[0.04] text-[11.5px]">
                        <div>
                          <span className="font-bold text-[#232529] block">{m.name}</span>
                          <span className="text-[#6E6E73] text-[11px]">{m.role}</span>
                        </div>
                        <span className="w-2 h-2 rounded-full bg-[#E05A4F]" />
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="text-[11.5px] font-semibold text-[#6E6E73] block mb-1.5">
                    Criptografia & Auditoria
                  </span>
                  <div className="flex items-center gap-1.5 text-[#383B42] text-[11.5px]">
                    <Lock className="w-3.5 h-3.5 text-[#232529]" />
                    <span>Criptografia de ponta a ponta</span>
                  </div>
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
          title={mobilePane === 'channels' ? 'Conversas da Escola' : activeChannel.name}
          subtitle={userSchoolName}
          headerRight={
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSoundEnabled((prev) => !prev)}
                aria-label={soundEnabled ? 'Silenciar sons' : 'Activar sons'}
                className="w-9 h-9 rounded-full bg-[#F3F5F8] text-[#1F1F1F] flex items-center justify-center cursor-pointer"
              >
                {soundEnabled ? (
                  <Volume2 className="w-4 h-4 text-[#E05A4F]" />
                ) : (
                  <VolumeX className="w-4 h-4 text-[#5F6368]" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setMobilePane((prev) => (prev === 'chat' ? 'channels' : 'chat'))}
                className="h-9 px-3 rounded-full bg-[#F3F5F8] text-[#1F1F1F] text-xs font-semibold cursor-pointer"
              >
                {mobilePane === 'chat' ? `Canais (${schoolChannels.length})` : 'Chat'}
              </button>
            </div>
          }
          bodyClassName="flex-1 flex flex-col min-h-0 overflow-hidden p-0"
        >
          <div
            className="flex-1 flex flex-col min-h-0 overflow-hidden relative bg-white"
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            {mobilePane === 'channels' ? (
              <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-[#F8F9FA]">
                <div className="p-4 pb-2.5">
                  <div className="relative">
                    <Search className="w-4 h-4 text-[#5F6368] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder={`Pesquisar em ${userSchoolName}...`}
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full min-h-[48px] pl-10 pr-3 bg-white border border-[#C4C7C5] focus:border-2 focus:border-[#E05A4F] rounded-[10px] text-[16px] text-[#1F1F1F] placeholder-[#5F6368] focus:outline-none transition-all"
                    />
                  </div>
                </div>

                <div className="px-3.5 py-2.5 flex items-center gap-3 overflow-x-auto scrollbar-none border-b border-[#E1E3E8] shrink-0">
                  {schoolMembers.map((m) => {
                    const isCurrent = m.name === currentSenderName;
                    const initials = m.name.split(' ').map((w) => w[0]).filter(Boolean).slice(0, 2).join('');
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setCurrentSenderName(m.name);
                          setCurrentSenderRole((m.role || '').toLowerCase().includes('diretor') ? 'diretor' : 'professor');
                          setIsWaitingForReply(false);
                        }}
                        className="flex flex-col items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <div className={`w-11 h-11 rounded-full flex items-center justify-center text-xs font-bold ${
                          isCurrent ? 'ring-2 ring-[#E05A4F] ring-offset-2 bg-[#E05A4F] text-white' : 'bg-[#F3F5F8] text-[#1F1F1F]'
                        }`}>
                          {initials}
                        </div>
                        <span className={`text-[11px] max-w-[58px] truncate ${isCurrent ? 'font-bold text-[#E05A4F]' : 'text-[#5F6368]'}`}>
                          {m.name.split(' ')[0]}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1.5">
                  {schoolChannels.map((channel) => {
                    const isSelected = channel.id === activeChannel.id;
                    return (
                      <button
                        key={channel.id}
                        type="button"
                        onClick={() => {
                          setSelectedChannelId(channel.id);
                          setIsWaitingForReply(false);
                          setMobilePane('chat');
                        }}
                        className={`w-full p-3 rounded-[16px] transition-all cursor-pointer flex items-center gap-3 text-left ${
                          isSelected
                            ? 'bg-white text-[#E05A4F] ring-1 ring-[#E05A4F]/30 shadow-xs'
                            : 'bg-white/70 text-[#1F1F1F] hover:bg-[#F3F5F8]'
                        }`}
                      >
                        <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                          isSelected ? 'bg-[#E05A4F] text-white' : 'bg-[#F3F5F8] text-[#5F6368]'
                        }`}>
                          {channel.iconType === 'shield' && <ShieldCheck className="w-5 h-5" />}
                          {channel.iconType === 'school' && <School className="w-5 h-5" />}
                          {channel.iconType === 'user' && <User className="w-5 h-5" />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[14px] font-semibold truncate">{channel.name}</span>
                            <span className="text-[11px] text-[#5F6368] shrink-0">{channel.lastMessageTime || 'Agora'}</span>
                          </div>
                          <p className="text-[12px] text-[#5F6368] truncate mt-0.5">
                            {channel.lastMessageSnippet || channel.description}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-white">
                {/* Compact Action Strip inside chat */}
                <div className="px-4 py-2 border-b border-[#E1E3E8] flex items-center justify-between bg-white shrink-0">
                  <div className="inline-flex items-center gap-1.5 text-[11.5px] text-[#5F6368] min-w-0 truncate">
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Canal interno isolado</span>
                  </div>
                  <div className="flex items-center gap-1 text-[#E05A4F] shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        if (onStartCall) {
                          onStartCall(`call-${activeChannel.id}`, `Chamada de Voz, ${activeChannel.name}`, false);
                        } else {
                          setActiveCallType('audio');
                        }
                      }}
                      className="w-9 h-9 rounded-full hover:bg-[#F3F5F8] flex items-center justify-center cursor-pointer"
                      title="Chamada de voz"
                    >
                      <Phone className="w-4 h-4 fill-current" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (onStartCall) {
                          onStartCall(`call-${activeChannel.id}`, `Chamada de Vídeo, ${activeChannel.name}`, true);
                        } else {
                          setActiveCallType('video');
                        }
                      }}
                      className="w-9 h-9 rounded-full hover:bg-[#F3F5F8] flex items-center justify-center cursor-pointer"
                      title="Chamada de vídeo"
                    >
                      <Video className="w-4 h-4 fill-current" />
                    </button>
                  </div>
                </div>

                {/* Messages */}
                <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-white overscroll-contain">
                  {filteredMessages.length === 0 ? (
                    <div className="text-center py-10 text-[#5F6368] text-xs">
                      Nenhuma mensagem neste canal ainda. Seja o primeiro a enviar!
                    </div>
                  ) : (
                    filteredMessages.map((msg) => {
                      const isMine = msg.senderName === currentSenderName;
                      return (
                        <div key={msg.id} className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                          <div className="flex items-center gap-1.5 mb-1 px-1 text-[11px] text-[#5F6368]">
                            {!isMine && <span className="font-semibold text-[#1F1F1F]">{msg.senderName}</span>}
                            <span>{msg.timestamp}</span>
                          </div>
                          <div
                            className={`px-3.5 py-2.5 text-[14px] leading-relaxed max-w-[85%] ${
                              isMine
                                ? 'bg-[#E05A4F] text-white rounded-[18px] rounded-br-[4px]'
                                : 'bg-[#F3F5F8] text-[#1F1F1F] rounded-[18px] rounded-bl-[4px]'
                            }`}
                          >
                            {msg.content && <p className="whitespace-pre-line break-words">{msg.content}</p>}
                            {msg.attachmentType === 'image' && msg.attachmentUrl && (
                              <img
                                src={msg.attachmentUrl}
                                alt={msg.attachmentName || 'Imagem'}
                                onClick={() => setPreviewModalImage(msg.attachmentUrl || null)}
                                className="mt-2 max-h-52 max-w-full rounded-[12px] object-cover cursor-pointer"
                              />
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {isWaitingForReply && (
                  <div className="px-4 py-2 bg-[#F3F5F8] border-t border-[#E1E3E8] flex items-center justify-between gap-2 text-xs text-[#1F1F1F]">
                    <span className="truncate">A aguardar resposta no canal...</span>
                    <button
                      type="button"
                      onClick={() => setIsWaitingForReply(false)}
                      className="px-3 py-1 bg-white text-[#E05A4F] text-[11px] font-bold rounded-full cursor-pointer shrink-0"
                    >
                      Desbloquear
                    </button>
                  </div>
                )}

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
                      disabled={isWaitingForReply}
                      onClick={() => fileInputRef.current?.click()}
                      className="w-10 h-10 rounded-full text-[#E05A4F] hover:bg-[#F3F5F8] disabled:opacity-40 flex items-center justify-center shrink-0 cursor-pointer"
                      aria-label="Anexar ficheiro"
                    >
                      <Paperclip className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={isWaitingForReply}
                      onClick={() => imageInputRef.current?.click()}
                      className="w-10 h-10 rounded-full text-[#E05A4F] hover:bg-[#F3F5F8] disabled:opacity-40 flex items-center justify-center shrink-0 cursor-pointer"
                      aria-label="Anexar imagem"
                    >
                      <ImageIcon className="w-4 h-4" />
                    </button>
                    <input
                      ref={inputRef}
                      type="text"
                      disabled={isWaitingForReply}
                      value={inputText}
                      onChange={handleInputChange}
                      placeholder={
                        isWaitingForReply ? 'A aguardar resposta...' : 'Escrever mensagem...'
                      }
                      className="flex-1 min-h-[44px] px-3.5 rounded-[10px] bg-white border border-[#C4C7C5] focus:border-2 focus:border-[#E05A4F] text-[16px] text-[#1F1F1F] placeholder-[#5F6368] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={isWaitingForReply || (!inputText.trim() && !pendingAttachment)}
                      className="w-11 h-11 rounded-full bg-[#E05A4F] disabled:opacity-40 text-white flex items-center justify-center shrink-0 cursor-pointer"
                      aria-label="Enviar mensagem"
                    >
                      <Send className="w-4 h-4 fill-white" />
                    </button>
                  </form>
                </div>
              </div>
            )}
          </div>
        </NativeBottomSheet>
      </>
    );
  }

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};
