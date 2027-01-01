import React, { useMemo, useRef, useState } from 'react';
import { SigreIcon } from '../ui/SigreIcon';
import { useSaveFeedback } from '../ui/SaveFeedbackProvider';
import { useVisualViewportKeyboard } from '../../hooks/useVisualViewportKeyboard';
import { triggerHaptic } from '../../utils/haptics';
import {
  type ChatCallLogSummary,
  type ChatConversationRecord,
  type ChatNoteRecord,
  CHAT_MAX_NOTE_CHARS,
} from '../../services/institutionalChatService';
import {
  type ChatActorProfile,
  areActorsInSameSchool,
  classifyChatActor,
  getActorCargoLabel,
  getContactDirectoryGroupLabel,
  getSupportConversationId,
} from '../../utils/chatHierarchy';
import type { AppPlatformType } from '../../utils/appEnvironment';
import type { ChatDrawerFilter } from './ChatNavigationDrawer';

export type ChatNavTab = 'chats' | 'contacts' | 'notifications';

interface ChatConversationListProps {
  currentActor: ChatActorProfile;
  conversations: ChatConversationRecord[];
  contacts: ChatActorProfile[];
  notes: ChatNoteRecord[];
  callLogs: ChatCallLogSummary[];
  archivedIds: string[];
  drawerFilter: ChatDrawerFilter;
  onClearDrawerFilter: () => void;
  onToggleArchiveConversation: (conversationId: string) => void;
  activeConversationId: string | null;
  activeTab: ChatNavTab;
  onTabChange: (tab: ChatNavTab) => void;
  onSelectConversation: (conv: ChatConversationRecord) => void;
  onStartDirectChat: (contact: ChatActorProfile) => void;
  onPublishNote: (text: string) => Promise<void>;
  onClearNote: () => Promise<void>;
  onOpenDrawer: () => void;
  onJumpToSupport: () => void;
  onCloseHub: () => void;
  isMobileLayout: boolean;
  isNativeApp: boolean;
  platformType?: AppPlatformType;
  onlineVisible: boolean;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatShortTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const now = new Date();
    const sameDay =
      d.getDate() === now.getDate() &&
      d.getMonth() === now.getMonth() &&
      d.getFullYear() === now.getFullYear();
    if (sameDay) {
      return d.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleDateString('pt-PT', { day: '2-digit', month: 'short' });
  } catch {
    return '';
  }
}

export const ChatConversationList: React.FC<ChatConversationListProps> = ({
  currentActor,
  conversations,
  contacts,
  notes,
  callLogs,
  archivedIds,
  drawerFilter,
  onClearDrawerFilter,
  onToggleArchiveConversation,
  activeConversationId,
  activeTab,
  onTabChange,
  onSelectConversation,
  onStartDirectChat,
  onPublishNote,
  onClearNote,
  onOpenDrawer,
  onJumpToSupport,
  onCloseHub,
  isMobileLayout,
  isNativeApp,
  platformType = isNativeApp ? 'apk' : 'web',
  onlineVisible,
}) => {
  const { notifyError, notifyInfo } = useSaveFeedback();
  const { isKeyboardOpen } = useVisualViewportKeyboard();
  const [searchQuery, setSearchQuery] = useState('');
  const [supportFilter, setSupportFilter] = useState<'open' | 'resolved'>('open');
  const [isNoteModalOpen, setIsNoteModalOpen] = useState(false);
  const [inspectedNote, setInspectedNote] = useState<ChatNoteRecord | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [isNewMessageOpen, setIsNewMessageOpen] = useState(false);
  const [newMessageQuery, setNewMessageQuery] = useState('');
  const [rowSwipeState, setRowSwipeState] = useState<{ convId: string; offsetX: number } | null>(null);
  const rowSwipeRef = useRef<{
    convId: string;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
  } | null>(null);

  // Tokens oficiais monocromáticos + Coral Institucional (#E05A4F)
  const accentBg = 'bg-[#E05A4F]';
  const accentBgHover = 'hover:bg-[#C94237]';
  const accentText = 'text-[#E05A4F]';
  const accentSoftBg = 'bg-[#E05A4F]/10';
  const accentRing = 'focus:ring-[#E05A4F]/35';
  const accentAvatarRing = 'ring-[#E05A4F]';
  const surfaceBg = 'bg-[#FFFFFF]';

  const actorTier = classifyChatActor(currentActor);
  const isDme = actorTier === 'dme';
  const ownSupportId = getSupportConversationId(currentActor.id);
  const archivedSet = useMemo(() => new Set(archivedIds), [archivedIds]);

  const ownNote = useMemo(
    () => notes.find((n) => n.userId === currentActor.id) || null,
    [notes, currentActor.id]
  );

  const otherNotes = useMemo(
    () => notes.filter((n) => n.userId !== currentActor.id),
    [notes, currentActor.id]
  );

  // Colegas activos/online para manter o carrossel horizontal sempre dinâmico após as notas 24h
  const carouselActiveColleagues = useMemo(() => {
    const notedIds = new Set<string>([currentActor.id, ...otherNotes.map((n) => n.userId)]);
    const candidates = contacts.filter((c) => !notedIds.has(c.id));
    const sorted = [...candidates].sort((a, b) => {
      const aSame = areActorsInSameSchool(currentActor, a) ? 1 : 0;
      const bSame = areActorsInSameSchool(currentActor, b) ? 1 : 0;
      if (aSame !== bSame) return bSame - aSame;
      const aOnline = a.online !== false ? 1 : 0;
      const bOnline = b.online !== false ? 1 : 0;
      if (aOnline !== bOnline) return bOnline - aOnline;
      return a.name.localeCompare(b.name, 'pt');
    });
    return sorted.slice(0, Math.max(0, 12 - otherNotes.length));
  }, [contacts, currentActor, otherNotes]);

  const q = searchQuery.trim().toLowerCase();

  // Conversas para a aba principal ("Conversas") respeitando filtros da Gaveta (Arquivo, Pedidos, Comunidades)
  const visibleConversations = useMemo(() => {
    return conversations.filter((c) => {
      if (isDme && c.type === 'support' && c.id !== ownSupportId) return false;
      const isArchived = c.id !== ownSupportId && c.type !== 'broadcast' && archivedSet.has(c.id);

      if (drawerFilter === 'archived') {
        if (!isArchived) return false;
      } else if (drawerFilter === 'requests') {
        if (isArchived || c.id === ownSupportId) return false;
        const isPendingRequest =
          c.unreadCount > 0 ||
          c.initiatedByDme ||
          (c.createdBy && c.createdBy !== currentActor.id);
        if (!isPendingRequest) return false;
      } else if (drawerFilter === 'communities') {
        if (isArchived) return false;
        const sameSchool =
          c.id !== ownSupportId &&
          (c.otherParticipant
            ? areActorsInSameSchool(currentActor, c.otherParticipant)
            : Boolean(c.schoolId && currentActor.schoolId && c.schoolId === currentActor.schoolId));
        if (!isDme && !sameSchool) return false;
      } else {
        if (isArchived) return false;
      }

      if (!q) return true;
      const hay = `${c.title} ${c.lastMessagePreview || ''} ${c.otherParticipant?.schoolName || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [conversations, isDme, ownSupportId, archivedSet, drawerFilter, currentActor, q]);

  // Colegas da escola exibidos como atalho na vista "Comunidades / Escolas"
  const communitySchoolColleagues = useMemo(() => {
    if (drawerFilter !== 'communities') return [];
    const list = contacts.filter((c) =>
      isDme ? Boolean(c.schoolName) : areActorsInSameSchool(currentActor, c)
    );
    if (!q) return list.slice(0, 20);
    return list
      .filter((c) => `${c.name} ${c.cargoTitle || ''} ${c.schoolName || ''}`.toLowerCase().includes(q))
      .slice(0, 20);
  }, [drawerFilter, contacts, isDme, currentActor, q]);

  // Aba Notificações / Chamadas: Suporte Técnico SIGRE + Alertas DME + Registo de Chamadas
  const supportConversations = useMemo(() => {
    const list = conversations.filter((c) => {
      if (isDme) {
        if (c.type !== 'support') return false;
        const status = c.status || 'open';
        return supportFilter === 'resolved' ? status === 'resolved' : status !== 'resolved';
      }
      return c.type === 'support' || c.type === 'broadcast' || c.initiatedByDme;
    });
    if (!q) return list;
    return list.filter((c) =>
      `${c.title} ${c.lastMessagePreview || ''} ${c.otherParticipant?.schoolName || ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [conversations, isDme, supportFilter, q]);

  const filteredCallLogs = useMemo(() => {
    if (!q) return callLogs;
    return callLogs.filter((l) => `${l.peerName} ${l.body}`.toLowerCase().includes(q));
  }, [callLogs, q]);

  const missedCallsCount = useMemo(
    () => callLogs.filter((l) => l.callStatus === 'missed').length,
    [callLogs]
  );

  const supportOpenUnread = useMemo(() => {
    return conversations
      .filter((c) =>
        isDme
          ? c.type === 'support' && c.status !== 'resolved'
          : c.type === 'support' || c.initiatedByDme
      )
      .reduce((acc, c) => acc + Math.max(0, c.unreadCount || 0), 0);
  }, [conversations, isDme]);

  const notificationsBadgeCount = supportOpenUnread + missedCallsCount;

  const totalDirectUnread = useMemo(() => {
    return conversations
      .filter((c) => {
        if (isDme && c.type === 'support' && c.id !== ownSupportId) return false;
        if (c.id !== ownSupportId && archivedSet.has(c.id)) return false;
        return true;
      })
      .reduce((acc, c) => acc + Math.max(0, c.unreadCount || 0), 0);
  }, [conversations, isDme, ownSupportId, archivedSet]);

  const hasDrawerAlertDot = totalDirectUnread > 0 || notificationsBadgeCount > 0;

  // Directório agrupado por hierarquia
  const groupedContacts = useMemo(() => {
    const filtered = contacts.filter((c) => {
      if (!q) return true;
      return `${c.name} ${c.cargoTitle || ''} ${c.schoolName || ''}`.toLowerCase().includes(q);
    });

    const groups = new Map<string, ChatActorProfile[]>();
    for (const c of filtered) {
      const label = getContactDirectoryGroupLabel(currentActor, c);
      const arr = groups.get(label) || [];
      arr.push(c);
      groups.set(label, arr);
    }
    return Array.from(groups.entries());
  }, [contacts, currentActor, q]);

  // Lista filtrada para o modal "Nova Mensagem"
  const newMessageContacts = useMemo(() => {
    const nq = newMessageQuery.trim().toLowerCase();
    if (!nq) return contacts.slice(0, 40);
    return contacts
      .filter((c) => `${c.name} ${c.cargoTitle || ''} ${c.schoolName || ''}`.toLowerCase().includes(nq))
      .slice(0, 40);
  }, [contacts, newMessageQuery]);

  const handleSubmitNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteDraft.trim() || isSavingNote) return;
    triggerHaptic('selection');
    setIsSavingNote(true);
    try {
      await onPublishNote(noteDraft.trim());
      triggerHaptic('success');
      setNoteDraft('');
      setIsNoteModalOpen(false);
    } catch {
      notifyError('Não foi possível publicar a nota agora.');
    } finally {
      setIsSavingNote(false);
    }
  };

  const handleOpenNoteComposer = () => {
    triggerHaptic('selection');
    setNoteDraft(ownNote?.text || '');
    setIsNoteModalOpen(true);
  };

  const headerTitle = useMemo(() => {
    if (activeTab === 'contacts') return isDme ? 'Contactos' : 'Escola';
    if (activeTab === 'notifications') return 'Notificações';
    if (drawerFilter === 'archived') return 'Arquivo';
    if (drawerFilter === 'requests') return 'Pedidos';
    if (drawerFilter === 'communities') return 'Comunidades';
    return 'Conversas';
  }, [activeTab, drawerFilter, isDme]);

  const renderConversationRow = (conv: ChatConversationRecord) => {
    const isSelected = conv.id === activeConversationId;
    const isPinnedSupport = conv.id === ownSupportId;
    const isBroadcast = conv.type === 'broadcast';
    const isSupport = conv.type === 'support';
    const hasUnread = conv.unreadCount > 0;
    const isArchived = archivedSet.has(conv.id);

    const canArchive = !isPinnedSupport && !isBroadcast;
    const swipeOffset = rowSwipeState?.convId === conv.id ? rowSwipeState.offsetX : 0;

    return (
      <div
        key={conv.id}
        onTouchStart={(e) => {
          if (!canArchive) return;
          const t = e.touches[0];
          if (!t) return;
          rowSwipeRef.current = {
            convId: conv.id,
            startX: t.clientX,
            startY: t.clientY,
            lastX: t.clientX,
            lastY: t.clientY,
          };
        }}
        onTouchMove={(e) => {
          const g = rowSwipeRef.current;
          const t = e.touches[0];
          if (!canArchive || !g || !t || g.convId !== conv.id) return;
          const dx = t.clientX - g.startX;
          const dy = t.clientY - g.startY;
          g.lastX = t.clientX;
          g.lastY = t.clientY;
          if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.5 && dx < 0) {
            setRowSwipeState({ convId: conv.id, offsetX: Math.max(-72, dx) });
          }
        }}
        onTouchEnd={() => {
          const g = rowSwipeRef.current;
          rowSwipeRef.current = null;
          setRowSwipeState(null);
          if (!canArchive || !g || g.convId !== conv.id) return;
          const dx = g.lastX - g.startX;
          const dy = g.lastY - g.startY;
          if (dx < -60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
            onToggleArchiveConversation(conv.id);
          }
        }}
        onTouchCancel={() => {
          rowSwipeRef.current = null;
          setRowSwipeState(null);
        }}
        style={
          swipeOffset !== 0
            ? { transform: `translateX(${swipeOffset}px)`, transition: 'none' }
            : { transition: 'transform 180ms ease-out' }
        }
        className={`group relative flex items-center gap-1 rounded-[16px] transition-colors ${
          isSelected ? accentSoftBg : 'hover:bg-[#F3F5F8] active:bg-[#E8E8ED]'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            triggerHaptic('selection');
            onSelectConversation(conv);
          }}
          className="flex min-w-0 flex-1 items-center gap-3 px-3.5 py-2.5 text-left active:scale-[0.97] transition-transform"
        >
          <div className="relative shrink-0">
            {isBroadcast ? (
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#1E2024] text-white shadow-[var(--shadow-soft-pill)]">
                <SigreIcon name="campaign" size={20} />
              </div>
            ) : isSupport && !isDme ? (
              <div
                className={`flex h-12 w-12 items-center justify-center rounded-full ${accentBg} text-white shadow-[var(--shadow-soft-pill)]`}
              >
                <SigreIcon name="help" size={20} />
              </div>
            ) : conv.otherParticipant?.avatarUrl ? (
              <img
                src={conv.otherParticipant.avatarUrl}
                alt={conv.title}
                referrerPolicy="no-referrer"
                className="h-12 w-12 rounded-full object-cover border border-[#E8E8ED]"
              />
            ) : (
              <div
                className={`flex h-12 w-12 items-center justify-center rounded-full text-sm font-bold text-white ${
                  isSupport || conv.initiatedByDme ? 'bg-[#1E2024]' : 'bg-[#383B42]'
                }`}
              >
                {getInitials(conv.title)}
              </div>
            )}

            {(isPinnedSupport || isBroadcast) && (
              <span
                className={`absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-white ${accentText} shadow-[var(--shadow-soft-pill)] border border-[#E8E8ED]`}
              >
                <SigreIcon name="keep" size={11} filled />
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span
                className={`truncate text-sm ${
                  hasUnread ? 'font-bold text-[#1E2024]' : 'font-semibold text-[#1E2024]'
                }`}
              >
                {conv.title}
              </span>
              <span
                className={`shrink-0 text-[11px] tabular-nums ${
                  hasUnread ? `font-bold ${accentText}` : 'text-[#6E6E73]'
                }`}
              >
                {formatShortTime(conv.lastMessageAt)}
              </span>
            </div>

            <div className="mt-0.5 flex items-center justify-between gap-2">
              <p
                className={`truncate text-xs ${
                  hasUnread ? 'font-semibold text-[#1E2024]' : 'text-[#6E6E73]'
                }`}
              >
                {conv.initiatedByDme && !isDme ? 'Direcção Municipal, ' : ''}
                {conv.lastMessagePreview || 'Abrir conversa'}
              </p>
              {hasUnread ? (
                <span
                  className={`flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full ${accentBg} px-1.5 text-[10px] font-bold text-white tabular-nums`}
                >
                  {conv.unreadCount > 99 ? '99+' : conv.unreadCount}
                </span>
              ) : conv.type === 'support' && conv.status === 'resolved' ? (
                <SigreIcon name="check_circle" size={16} filled className="shrink-0 text-[#1E2024]" />
              ) : null}
            </div>
          </div>
        </button>

        {/* Acção rápida Arquivar / Desarquivar acessível também em touch mobile */}
        {canArchive && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleArchiveConversation(conv.id);
            }}
            aria-label={isArchived ? 'Desarquivar conversa' : 'Arquivar conversa'}
            title={isArchived ? 'Desarquivar' : 'Arquivar'}
            className={`mr-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#6E6E73] hover:bg-white hover:text-[#1E2024] active:scale-[0.97] transition-all ${
              isArchived
                ? 'opacity-100'
                : 'opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100'
            }`}
          >
            {isArchived ? (
              <SigreIcon name="unarchive" size={16} />
            ) : (
              <SigreIcon name="archive" size={15} />
            )}
          </button>
        )}
      </div>
    );
  };

  return (
    <div
      data-chat-env={platformType}
      className={`relative flex h-full min-h-0 flex-col ${surfaceBg}`}
    >
      {/* Top Bar estilo Messenger nativo: ≡ + Título à esquerda | Nova Mensagem + Fechar/Portal à direita */}
      <div className="flex items-center justify-between gap-2 px-4 pt-[max(0.875rem,env(safe-area-inset-top))] pb-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onOpenDrawer}
            aria-label="Abrir menu lateral do bate-papo"
            className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F3F5F8] text-[#1E2024] hover:bg-[#E8E8ED] active:scale-95 focus:outline-none focus:ring-2 ${accentRing} transition-all`}
          >
            <SigreIcon name="menu" size={20} />
            {hasDrawerAlertDot && (
              <span
                aria-hidden="true"
                className={`absolute top-1.5 right-1.5 h-2.5 w-2.5 rounded-full ${accentBg} ring-2 ring-[#F3F5F8]`}
              />
            )}
          </button>

          <div className="min-w-0 flex items-center gap-2">
            <h2 className="truncate text-[21px] font-extrabold tracking-tight text-[#1E2024] leading-none">
              {headerTitle}
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setNewMessageQuery('');
              setIsNewMessageOpen(true);
            }}
            aria-label="Nova mensagem"
            title="Nova mensagem"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED] active:scale-95 transition-all"
          >
            <SigreIcon name="edit_square" size={18} />
          </button>
          <button
            type="button"
            onClick={onCloseHub}
            aria-label={isNativeApp ? 'Voltar ao Portal SIGRE' : 'Fechar Bate-Papo Institucional'}
            title={isNativeApp ? 'Voltar ao Portal SIGRE' : 'Fechar'}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED] active:scale-95 transition-all"
          >
            {isNativeApp ? <SigreIcon name="home" size={18} /> : <SigreIcon name="close" size={18} />}
          </button>
        </div>
      </div>

      {/* Barra de pesquisa em pílula */}
      <div className="px-4 pb-2.5">
        <div className="relative flex items-center">
          <SigreIcon name="search" size={16} className="pointer-events-none absolute left-3.5 text-[#6E6E73]" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              activeTab === 'contacts'
                ? 'Pesquisar colega ou escola...'
                : activeTab === 'notifications'
                  ? 'Pesquisar chamadas ou alertas...'
                  : 'Pesquisar'
            }
            className={`w-full rounded-full bg-[#F3F5F8] py-2.5 pl-10 pr-4 text-sm text-[#1E2024] placeholder:text-[#6E6E73] focus:bg-[#F3F5F8] focus:outline-none focus:ring-2 ${accentRing} transition-all`}
          />
        </div>
      </div>

      {/* Faixa de retorno quando há filtro da Gaveta activo (Arquivo / Pedidos / Comunidades) */}
      {activeTab === 'chats' && drawerFilter !== 'all' && (
        <div className="flex items-center justify-between gap-2 px-4 pb-2.5">
          <span className="text-xs font-semibold text-[#6E6E73]">
            {drawerFilter === 'archived'
              ? 'Conversas arquivadas'
              : drawerFilter === 'requests'
                ? 'Pedidos pendentes'
                : 'Comunidades escolares'}
          </span>
          <button
            type="button"
            onClick={onClearDrawerFilter}
            className={`inline-flex items-center gap-1 rounded-full ${accentSoftBg} px-2.5 py-1 text-[11px] font-bold ${accentText} hover:opacity-90 transition-opacity`}
          >
            <SigreIcon name="arrow_back" size={12} />
            <span>Todas</span>
          </button>
        </div>
      )}

      {/* Desktop top segmented tabs (3 abas: Conversas | Contactos | Notificações) */}
      {!isMobileLayout && (
        <div className="px-4 pb-2.5">
          <div className="grid grid-cols-3 gap-1 rounded-[16px] bg-[#F3F5F8] p-1">
            <button
              type="button"
              onClick={() => {
                onClearDrawerFilter();
                onTabChange('chats');
              }}
              className={`flex items-center justify-center gap-1.5 rounded-[12px] py-1.5 text-xs font-semibold transition-all ${
                activeTab === 'chats'
                  ? 'bg-white text-[#1E2024] shadow-[var(--shadow-soft-pill)]'
                  : 'text-[#6E6E73] hover:text-[#1E2024]'
              }`}
            >
              <span>Conversas</span>
              {totalDirectUnread > 0 && (
                <span
                  className={`rounded-full ${accentBg} px-1.5 py-0.5 text-[10px] font-bold text-white leading-none`}
                >
                  {totalDirectUnread}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => onTabChange('contacts')}
              className={`flex items-center justify-center gap-1.5 rounded-[12px] py-1.5 text-xs font-semibold transition-all ${
                activeTab === 'contacts'
                  ? 'bg-white text-[#1E2024] shadow-[var(--shadow-soft-pill)]'
                  : 'text-[#6E6E73] hover:text-[#1E2024]'
              }`}
            >
              <span>{isDme ? 'Contactos' : 'Escola'}</span>
            </button>

            <button
              type="button"
              onClick={() => onTabChange('notifications')}
              className={`flex items-center justify-center gap-1.5 rounded-[12px] py-1.5 text-xs font-semibold transition-all ${
                activeTab === 'notifications'
                  ? 'bg-white text-[#1E2024] shadow-[var(--shadow-soft-pill)]'
                  : 'text-[#6E6E73] hover:text-[#1E2024]'
              }`}
            >
              <span>Notificações</span>
              {notificationsBadgeCount > 0 && (
                <span
                  className={`rounded-full ${accentBg} px-1.5 py-0.5 text-[10px] font-bold text-white leading-none`}
                >
                  {notificationsBadgeCount}
                </span>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Carrossel horizontal de Notas Rápidas 24h (visível na aba Conversas sem filtro especial) */}
      {activeTab === 'chats' && drawerFilter === 'all' && (
        <div className="px-4 pb-3 border-b border-[#E8E8ED]">
          <div className="flex items-end gap-3.5 overflow-x-auto pb-1 pt-2 no-scrollbar">
            {/* 1.º Item (Próprio Utilizador): Balão flutuante "Publicar uma nota..." + 2 bolinhas + Avatar 56px + botão + */}
            <button
              type="button"
              onClick={handleOpenNoteComposer}
              className="group relative flex w-[76px] shrink-0 flex-col items-center text-center active:scale-[0.97] transition-transform"
            >
              {/* Balão de pensamento flutuante com duas bolinhas conectoras */}
              <div className="relative mb-1.5 flex flex-col items-center">
                <div className="min-h-[30px] max-w-[74px] rounded-[14px] bg-white px-2 py-1.5 text-[10.5px] font-medium leading-tight text-[#383B42] shadow-[var(--shadow-soft-pill)] border border-[#E8E8ED] line-clamp-2 break-words">
                  {ownNote ? ownNote.text : 'Publicar uma nota...'}
                </div>
                <div className="flex items-start gap-0.5 -mt-0.5 self-start ml-3">
                  <span className="h-2 w-2 rounded-full bg-white border border-[#E8E8ED] shadow-[var(--shadow-soft-pill)]" />
                  <span className="mt-1 h-1.5 w-1.5 rounded-full bg-white border border-[#E8E8ED]" />
                </div>
              </div>

              {/* Avatar circular 56px com botão + no canto inferior direito */}
              <div className="relative h-14 w-14">
                {currentActor.avatarUrl ? (
                  <img
                    src={currentActor.avatarUrl}
                    alt={currentActor.name}
                    referrerPolicy="no-referrer"
                    className="h-14 w-14 rounded-full object-cover border border-[#E8E8ED]"
                  />
                ) : (
                  <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#1E2024] text-sm font-bold text-white">
                    {getInitials(currentActor.name)}
                  </div>
                )}
                <span
                  className={`absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full ${accentBg} text-white border-2 border-white shadow-[var(--shadow-soft-pill)] group-hover:scale-105 transition-transform`}
                >
                  <SigreIcon name="add" size={14} />
                </span>
              </div>

              <span className="mt-1.5 w-full truncate text-[11px] font-medium text-[#6E6E73]">
                A tua nota
              </span>
            </button>

            {/* Colegas com Notas 24h activas (toque abre leitura completa antes de responder) */}
            {otherNotes.map((note) => {
              return (
                <button
                  key={note.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setInspectedNote(note);
                  }}
                  className="flex w-[76px] shrink-0 flex-col items-center text-center active:scale-[0.97] transition-transform"
                >
                  <div className="relative mb-1.5 flex flex-col items-center">
                    <div className="min-h-[30px] max-w-[74px] rounded-[14px] bg-white px-2 py-1.5 text-[10.5px] font-medium leading-tight text-[#1E2024] shadow-[var(--shadow-soft-pill)] border border-[#E8E8ED] line-clamp-2 break-words">
                      {note.text}
                    </div>
                    <div className="flex items-start gap-0.5 -mt-0.5 self-start ml-3">
                      <span className="h-2 w-2 rounded-full bg-white border border-[#E8E8ED]" />
                      <span className="mt-1 h-1.5 w-1.5 rounded-full bg-white border border-[#E8E8ED]" />
                    </div>
                  </div>

                  <div className={`relative h-14 w-14 rounded-full p-0.5 ring-2 ${accentAvatarRing}`}>
                    {note.avatarUrl ? (
                      <img
                        src={note.avatarUrl}
                        alt={note.authorName}
                        referrerPolicy="no-referrer"
                        className="h-full w-full rounded-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center rounded-full bg-[#383B42] text-xs font-bold text-white">
                        {getInitials(note.authorName)}
                      </div>
                    )}
                    <span
                      className={`absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full ring-2 ring-white ${
                        onlineVisible ? 'bg-[#1E2024]' : 'bg-[#E8E8ED]'
                      }`}
                    />
                  </div>

                  <span className="mt-1.5 w-full truncate text-[11px] font-medium text-[#383B42]">
                    {note.authorName.split(' ')[0]}
                  </span>
                </button>
              );
            })}

            {/* Colegas online/activos da mesma escola ou rede autorizada (evita carrossel vazio) */}
            {carouselActiveColleagues.map((colleague) => (
              <button
                key={colleague.id}
                type="button"
                onClick={() => onStartDirectChat(colleague)}
                className="flex w-[68px] shrink-0 flex-col items-center text-center"
              >
                <div className="relative h-14 w-14">
                  {colleague.avatarUrl ? (
                    <img
                      src={colleague.avatarUrl}
                      alt={colleague.name}
                      referrerPolicy="no-referrer"
                      className="h-14 w-14 rounded-full object-cover border border-[#E8E8ED]"
                    />
                  ) : (
                    <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#383B42] text-xs font-bold text-white">
                      {getInitials(colleague.name)}
                    </div>
                  )}
                  <span
                    className={`absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full ring-2 ring-white ${
                      colleague.online !== false && onlineVisible
                        ? 'bg-[#1E2024]'
                        : 'bg-[#E8E8ED]'
                    }`}
                  />
                </div>
                <span className="mt-1.5 w-full truncate text-[11px] font-medium text-[#383B42]">
                  {colleague.name.split(' ')[0]}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Conteúdo rolável conforme a aba activa (padding extra em baixo no mobile para não ficar sob o dock flutuante) */}
      <div
        className={`flex-1 overflow-y-auto px-2 py-2 space-y-1 ${
          isMobileLayout ? 'pb-24' : 'pb-3'
        }`}
      >
        {activeTab === 'chats' && (
          <>
            {visibleConversations.length === 0 && communitySchoolColleagues.length === 0 ? (
              <div className="px-4 py-10 text-center">
                {drawerFilter === 'archived' ? (
                  <SigreIcon name="archive" size={34} className="mx-auto text-[#6E6E73]/40" />
                ) : drawerFilter === 'communities' ? (
                  <SigreIcon name="apartment" size={34} className="mx-auto text-[#6E6E73]/40" />
                ) : (
                  <SigreIcon name="chat_bubble" size={34} className="mx-auto text-[#6E6E73]/40" />
                )}
                <p className="mt-2.5 text-sm font-semibold text-[#1E2024]">
                  {drawerFilter === 'archived'
                    ? 'Sem conversas arquivadas'
                    : drawerFilter === 'requests'
                      ? 'Sem pedidos pendentes'
                      : drawerFilter === 'communities'
                        ? 'Sem comunidades encontradas'
                        : 'Sem conversas encontradas'}
                </p>
                <p className="mt-1 text-xs text-[#6E6E73]">
                  {drawerFilter !== 'all'
                    ? 'Toque em "Todas" para voltar.'
                    : 'Inicie uma nova conversa acima.'}
                </p>
              </div>
            ) : (
              <>
                {visibleConversations.map(renderConversationRow)}

                {drawerFilter === 'communities' && communitySchoolColleagues.length > 0 && (
                  <div className="pt-3">
                    <div className="px-3.5 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">
                      Colegas da Escola, {communitySchoolColleagues.length}
                    </div>
                    <div className="space-y-0.5">
                      {communitySchoolColleagues.map((contact) => (
                        <button
                          key={contact.id}
                          type="button"
                          onClick={() => onStartDirectChat(contact)}
                          className="w-full flex items-center gap-3 rounded-[16px] px-3.5 py-2.5 text-left hover:bg-[#F3F5F8] transition-colors"
                        >
                          {contact.avatarUrl ? (
                            <img
                              src={contact.avatarUrl}
                              alt={contact.name}
                              referrerPolicy="no-referrer"
                              className="h-11 w-11 shrink-0 rounded-full object-cover border border-[#E8E8ED]"
                            />
                          ) : (
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#383B42] text-xs font-bold text-white">
                              {getInitials(contact.name)}
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-[#1E2024]">
                              {contact.name}
                            </p>
                            <p className="truncate text-xs text-[#6E6E73]">
                              {getActorCargoLabel(contact)}
                              {contact.schoolName ? `, ${contact.schoolName}` : ''}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}

        {activeTab === 'contacts' && (
          <>
            {groupedContacts.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <SigreIcon name="groups" size={34} className="mx-auto text-[#6E6E73]/40" />
                <p className="mt-2.5 text-sm font-semibold text-[#1E2024]">
                  Sem contactos disponíveis
                </p>
                <p className="mt-1 text-xs text-[#6E6E73]">
                  {actorTier === 'student'
                    ? 'Utilize o Suporte Técnico SIGRE.'
                    : 'Lista filtrada pela hierarquia escolar.'}
                </p>
              </div>
            ) : (
              groupedContacts.map(([groupLabel, list]) => (
                <div key={groupLabel} className="pb-2">
                  <div className="px-3.5 pt-2 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">
                    {groupLabel}, {list.length}
                  </div>
                  <div className="space-y-0.5">
                    {list.map((contact) => (
                      <button
                        key={contact.id}
                        type="button"
                        onClick={() => onStartDirectChat(contact)}
                        className="w-full flex items-center gap-3 rounded-[16px] px-3.5 py-2.5 text-left hover:bg-[#F3F5F8] active:bg-[#E8E8ED] transition-colors"
                      >
                        {contact.avatarUrl ? (
                          <img
                            src={contact.avatarUrl}
                            alt={contact.name}
                            referrerPolicy="no-referrer"
                            className="h-11 w-11 shrink-0 rounded-full object-cover border border-[#E8E8ED]"
                          />
                        ) : (
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#383B42] text-xs font-bold text-white">
                            {getInitials(contact.name)}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-[#1E2024]">
                            {contact.name}
                          </p>
                          <p className="truncate text-xs text-[#6E6E73]">
                            {getActorCargoLabel(contact)}
                            {contact.schoolName ? `, ${contact.schoolName}` : ''}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              ))
            )}
          </>
        )}

        {activeTab === 'notifications' && (
          <div className="space-y-4">
            {/* Bloco 1: Registo de Chamadas */}
            <div>
              <div className="flex items-center justify-between px-3.5 pt-1 pb-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">
                  Registo de Chamadas
                </span>
                {filteredCallLogs.length > 0 && (
                  <span className="text-[11px] font-semibold text-[#6E6E73] tabular-nums">
                    {filteredCallLogs.length}
                  </span>
                )}
              </div>

              {filteredCallLogs.length === 0 ? (
                <div className="mx-2 rounded-[16px] bg-[#F3F5F8] px-4 py-4 text-center border border-[#E8E8ED]">
                  <SigreIcon name="call" size={20} className="mx-auto text-[#6E6E73]/50" />
                  <p className="mt-1.5 text-xs font-medium text-[#6E6E73]">
                    Nenhuma chamada registada
                  </p>
                </div>
              ) : (
                <div className="space-y-0.5">
                  {filteredCallLogs.map((log) => {
                    const targetConv = conversations.find((c) => c.id === log.conversationId);
                    const isMissed = log.callStatus === 'missed' || log.callStatus === 'declined';
                    return (
                      <button
                        key={log.id}
                        type="button"
                        onClick={() => {
                          if (targetConv) onSelectConversation(targetConv);
                        }}
                        className="w-full flex items-center gap-3 rounded-[16px] px-3.5 py-2.5 text-left hover:bg-[#F3F5F8] transition-colors"
                      >
                        <div
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                            isMissed
                              ? 'bg-[#FDECEB] text-[#E05A4F]'
                              : 'bg-[#F3F5F8] text-[#383B42]'
                          }`}
                        >
                          {log.callKind === 'video' ? (
                            <SigreIcon name="videocam" size={18} />
                          ) : isMissed ? (
                            <SigreIcon name="call_missed" size={18} />
                          ) : log.isIncoming ? (
                            <SigreIcon name="call_received" size={18} />
                          ) : (
                            <SigreIcon name="call_made" size={18} />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p
                              className={`truncate text-sm font-semibold ${
                                isMissed ? 'text-[#C94237]' : 'text-[#1E2024]'
                              }`}
                            >
                              {log.peerName}
                            </p>
                            <span className="shrink-0 text-[11px] text-[#6E6E73] tabular-nums">
                              {formatShortTime(log.createdAt)}
                            </span>
                          </div>
                          <p className="truncate text-xs text-[#6E6E73]">{log.body}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Bloco 2: Alertas & Atendimento Suporte Técnico SIGRE */}
            <div>
              <div className="px-3.5 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">
                {isDme ? 'Atendimento Suporte Técnico SIGRE' : 'Alertas & Suporte Técnico SIGRE'}
              </div>

              {isDme && (
                <div className="flex items-center gap-1.5 px-2.5 pb-2">
                  <button
                    type="button"
                    onClick={() => setSupportFilter('open')}
                    className={`flex-1 rounded-full py-1.5 text-xs font-semibold transition-colors ${
                      supportFilter === 'open'
                        ? `${accentBg} text-white`
                        : 'bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED]'
                    }`}
                  >
                    Em Aberto
                  </button>
                  <button
                    type="button"
                    onClick={() => setSupportFilter('resolved')}
                    className={`flex-1 rounded-full py-1.5 text-xs font-semibold transition-colors ${
                      supportFilter === 'resolved'
                        ? 'bg-[#1E2024] text-white'
                        : 'bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED]'
                    }`}
                  >
                    Resolvidas
                  </button>
                </div>
              )}

              {supportConversations.length === 0 ? (
                <div className="px-4 py-8 text-center">
                  <SigreIcon name="verified_user" size={30} className="mx-auto text-[#6E6E73]/40" />
                  <p className="mt-2 text-sm font-semibold text-[#383B42]">
                    {isDme
                      ? supportFilter === 'resolved'
                        ? 'Nenhum atendimento encerrado'
                        : 'Nenhum pedido pendente'
                      : 'Sem alertas da Direcção'}
                  </p>
                </div>
              ) : (
                supportConversations.map(renderConversationRow)
              )}
            </div>
          </div>
        )}
      </div>

      {/* Dock Inferior Flutuante em Pílula Única (Mobile / APK — Fiel à Referência Messenger) */}
      {isMobileLayout && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-white via-white/90 to-transparent pt-3">
          <nav
            aria-label="Navegação do Bate-Papo"
            className="pointer-events-auto mx-6 mb-[max(0.75rem,env(safe-area-inset-bottom))] grid grid-cols-3 items-center rounded-full bg-white/95 border border-[#E8E8ED] shadow-[var(--shadow-soft-card)] py-1.5 px-2"
          >
            <button
              type="button"
              onClick={() => {
                onClearDrawerFilter();
                onTabChange('chats');
              }}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-full transition-colors ${
                activeTab === 'chats' ? accentText : 'text-[#6E6E73]'
              }`}
            >
              <span
                className={`relative flex items-center justify-center rounded-full px-4 py-1 transition-colors ${
                  activeTab === 'chats' ? accentSoftBg : ''
                }`}
              >
                <SigreIcon name="chat_bubble" size={19} filled={activeTab === 'chats'} />
                {totalDirectUnread > 0 && (
                  <span
                    className={`absolute -top-1 right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full ${accentBg} px-1 text-[9px] font-bold text-white tabular-nums`}
                  >
                    {totalDirectUnread > 99 ? '99+' : totalDirectUnread}
                  </span>
                )}
              </span>
              <span className="text-[10.5px] font-semibold leading-none">Conversas</span>
            </button>

            <button
              type="button"
              onClick={() => onTabChange('contacts')}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-full transition-colors ${
                activeTab === 'contacts' ? accentText : 'text-[#6E6E73]'
              }`}
            >
              <span
                className={`relative flex items-center justify-center rounded-full px-4 py-1 transition-colors ${
                  activeTab === 'contacts' ? accentSoftBg : ''
                }`}
              >
                <SigreIcon name="groups" size={19} filled={activeTab === 'contacts'} />
              </span>
              <span className="text-[10.5px] font-semibold leading-none">
                {isDme ? 'Contactos' : 'Escola'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onTabChange('notifications')}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-full transition-colors ${
                activeTab === 'notifications' ? accentText : 'text-[#6E6E73]'
              }`}
            >
              <span
                className={`relative flex items-center justify-center rounded-full px-4 py-1 transition-colors ${
                  activeTab === 'notifications' ? accentSoftBg : ''
                }`}
              >
                <SigreIcon name="notifications" size={19} filled={activeTab === 'notifications'} />
                {notificationsBadgeCount > 0 && (
                  <span
                    className={`absolute -top-1 right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full ${accentBg} px-1 text-[9px] font-bold text-white tabular-nums`}
                  >
                    {notificationsBadgeCount > 99 ? '99+' : notificationsBadgeCount}
                  </span>
                )}
              </span>
              <span className="text-[10.5px] font-semibold leading-none">Notificações</span>
            </button>
          </nav>
        </div>
      )}

      {/* Modal rápido: Nova Mensagem (respeitando 100% a hierarquia institucional) */}
      {isNewMessageOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Nova mensagem"
          className="fixed inset-0 z-[10055] flex items-end sm:items-center justify-center bg-[#1E2024]/45 p-0 sm:p-4"
          onClick={() => setIsNewMessageOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex h-[min(82dvh,560px)] w-full max-w-md flex-col overflow-hidden rounded-t-[24px] sm:rounded-[24px] bg-white shadow-[var(--shadow-soft-modal)] border border-[#E8E8ED]"
          >
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-[#E8E8ED]">
              <h3 className="text-base font-bold text-[#1E2024]">Nova mensagem</h3>
              <button
                type="button"
                onClick={() => setIsNewMessageOpen(false)}
                aria-label="Fechar nova mensagem"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED] transition-colors"
              >
                <SigreIcon name="close" size={16} />
              </button>
            </div>

            <div className="px-4 py-3 border-b border-[#E8E8ED]">
              <div className="relative flex items-center">
                <SigreIcon name="search" size={16} className="pointer-events-none absolute left-3.5 text-[#6E6E73]" />
                <input
                  type="search"
                  value={newMessageQuery}
                  onChange={(e) => setNewMessageQuery(e.target.value)}
                  placeholder="Para: pesquisar colega..."
                  autoFocus
                  className={`w-full rounded-full bg-[#F3F5F8] py-2 pl-10 pr-4 text-sm text-[#1E2024] placeholder:text-[#6E6E73] focus:outline-none focus:ring-2 ${accentRing}`}
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-2 py-2 space-y-1">
              <button
                type="button"
                onClick={() => {
                  setIsNewMessageOpen(false);
                  onJumpToSupport();
                }}
                className="w-full flex items-center gap-3 rounded-[16px] px-3 py-2.5 text-left hover:bg-[#F3F5F8] transition-colors"
              >
                <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${accentBg} text-white`}>
                  <SigreIcon name="help" size={18} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-[#1E2024]">
                    Suporte Técnico SIGRE
                  </p>
                  <p className="truncate text-xs text-[#6E6E73]">
                    Atendimento técnico oficial
                  </p>
                </div>
              </button>

              {newMessageContacts.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-[#6E6E73]">
                  Nenhum contacto encontrado.
                </p>
              ) : (
                newMessageContacts.map((contact) => (
                  <button
                    key={contact.id}
                    type="button"
                    onClick={() => {
                      setIsNewMessageOpen(false);
                      onStartDirectChat(contact);
                    }}
                    className="w-full flex items-center gap-3 rounded-[16px] px-3 py-2 text-left hover:bg-[#F3F5F8] transition-colors"
                  >
                    {contact.avatarUrl ? (
                      <img
                        src={contact.avatarUrl}
                        alt={contact.name}
                        referrerPolicy="no-referrer"
                        className="h-10 w-10 shrink-0 rounded-full object-cover border border-[#E8E8ED]"
                      />
                    ) : (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#383B42] text-xs font-bold text-white">
                        {getInitials(contact.name)}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-[#1E2024]">
                        {contact.name}
                      </p>
                      <p className="truncate text-xs text-[#6E6E73]">
                        {getActorCargoLabel(contact)}
                        {contact.schoolName ? `, ${contact.schoolName}` : ''}
                      </p>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Leitura Completa de Nota 24h de Colega */}
      {inspectedNote && (() => {
        const noteContact = contacts.find((c) => c.id === inspectedNote.userId);
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Nota de ${inspectedNote.authorName}`}
            className="fixed inset-0 z-[10055] flex items-end sm:items-center justify-center bg-[#1E2024]/45 p-0 sm:p-4"
            onClick={() => setInspectedNote(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-t-[24px] sm:rounded-[24px] bg-white p-5 shadow-[var(--shadow-soft-modal)] border border-[#E8E8ED]"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {inspectedNote.avatarUrl ? (
                    <img
                      src={inspectedNote.avatarUrl}
                      alt={inspectedNote.authorName}
                      referrerPolicy="no-referrer"
                      className="h-11 w-11 shrink-0 rounded-full object-cover border border-[#E8E8ED]"
                    />
                  ) : (
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#383B42] text-xs font-bold text-white">
                      {getInitials(inspectedNote.authorName)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-[#1E2024]">
                      {inspectedNote.authorName}
                    </p>
                    {noteContact && (
                      <p className="truncate text-xs text-[#6E6E73]">
                        {getActorCargoLabel(noteContact)}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectedNote(null)}
                  aria-label="Fechar nota"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED] transition-colors"
                >
                  <SigreIcon name="close" size={16} />
                </button>
              </div>

              <div className="mt-4 rounded-[14px] bg-[#F3F5F8] p-4 border border-[#E8E8ED]">
                <p className="text-sm font-medium leading-relaxed text-[#1E2024] whitespace-pre-wrap break-words">
                  {inspectedNote.text}
                </p>
              </div>

              {noteContact && (
                <div className="mt-4 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      const target = noteContact;
                      setInspectedNote(null);
                      onStartDirectChat(target);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-full ${accentBg} px-5 py-2.5 text-xs font-semibold text-white shadow-[var(--shadow-soft-cta)] ${accentBgHover} active:scale-[0.98] transition-all`}
                  >
                    <SigreIcon name="reply" size={15} />
                    <span>Responder</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Modal de Publicação de Nota Rápida 24h (keyboard-aware acima do teclado virtual em 360px) */}
      {isNoteModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Publicar nota rápida 24h"
          className="fixed inset-x-0 z-[10055] flex items-end sm:items-center justify-center bg-[#1E2024]/45 p-0 sm:p-4 overflow-y-auto"
          style={{
            top: 'var(--sigre-chat-viewport-top, 0px)',
            height: 'var(--sigre-chat-viewport-h, 100dvh)',
          }}
          onClick={() => setIsNoteModalOpen(false)}
        >
          <form
            onSubmit={handleSubmitNote}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm max-h-full overflow-y-auto rounded-t-[24px] sm:rounded-[24px] bg-white shadow-[var(--shadow-soft-modal)] border border-[#E8E8ED] ${
              isKeyboardOpen
                ? 'p-4 pb-[max(0.875rem,env(safe-area-inset-bottom))]'
                : 'p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]'
            }`}
          >
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-bold text-[#1E2024]">Nota de 24 horas</h3>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setIsNoteModalOpen(false);
                }}
                aria-label="Fechar nota"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED] active:scale-[0.97] transition-all"
              >
                <SigreIcon name="close" size={16} />
              </button>
            </div>
            <textarea
              rows={2}
              maxLength={CHAT_MAX_NOTE_CHARS}
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value.slice(0, CHAT_MAX_NOTE_CHARS))}
              placeholder="Ex.: Em reunião pedagógica até às 11h..."
              className={`w-full resize-none rounded-[14px] bg-[#F3F5F8] p-3 text-[16px] sm:text-sm text-[#1E2024] placeholder:text-[#6E6E73] focus:outline-none focus:ring-2 ${accentRing}`}
              autoFocus
            />
            <div className="mt-2 flex items-center justify-end text-[11px] text-[#6E6E73]">
              <span className="tabular-nums font-semibold">
                {noteDraft.length}/{CHAT_MAX_NOTE_CHARS}
              </span>
            </div>

            <div className={`${isKeyboardOpen ? 'mt-3' : 'mt-4'} flex items-center justify-between gap-2`}>
              {ownNote ? (
                <button
                  type="button"
                  onClick={async () => {
                    const backupText = ownNote.text;
                    triggerHaptic('warning');
                    try {
                      await onClearNote();
                      setIsNoteModalOpen(false);
                      notifyInfo('Nota de 24h apagada.', {
                        actionLabel: 'Desfazer',
                        durationMs: 8000,
                        onAction: async () => {
                          await onPublishNote(backupText);
                        },
                      });
                    } catch {
                      notifyError('Não foi possível apagar a nota agora.');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-[#C94237] hover:bg-[#FDECEB] active:scale-[0.97] transition-all"
                >
                  <SigreIcon name="delete" size={14} />
                  <span>Apagar nota</span>
                </button>
              ) : (
                <span />
              )}

              <button
                type="submit"
                disabled={!noteDraft.trim() || isSavingNote}
                className={`inline-flex items-center gap-1.5 rounded-full ${accentBg} px-5 py-2 text-xs font-semibold text-white shadow-[var(--shadow-soft-cta)] ${accentBgHover} active:scale-[0.97] disabled:opacity-50 transition-all`}
              >
                <SigreIcon name="send" size={14} />
                <span>{isSavingNote ? 'A publicar...' : 'Publicar nota'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
