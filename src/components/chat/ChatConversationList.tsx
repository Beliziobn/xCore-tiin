import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Bell,
  Building2,
  CheckCircle2,
  HelpCircle,
  Home,
  Megaphone,
  Menu,
  MessageCircle,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Pin,
  Plus,
  Search,
  Send,
  ShieldCheck,
  SquarePen,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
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
  const [searchQuery, setSearchQuery] = useState('');
  const [supportFilter, setSupportFilter] = useState<'open' | 'resolved'>('open');
  const [isNoteModalOpen, setIsNoteModalOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [isNewMessageOpen, setIsNewMessageOpen] = useState(false);
  const [newMessageQuery, setNewMessageQuery] = useState('');

  // Tokens dedicados: Site Web (#f75142 / #FAFAFC) vs APK/EXE Nativo (#E05A4F / #FFFFFF)
  const accentBg = isNativeApp ? 'bg-[#E05A4F]' : 'bg-[#f75142]';
  const accentBgHover = isNativeApp ? 'hover:bg-[#cf4c41]' : 'hover:bg-[#e04335]';
  const accentText = isNativeApp ? 'text-[#E05A4F]' : 'text-[#f75142]';
  const accentSoftBg = isNativeApp ? 'bg-[#E05A4F]/10' : 'bg-[#f75142]/10';
  const accentRing = isNativeApp ? 'focus:ring-[#E05A4F]/35' : 'focus:ring-[#f75142]/35';
  const accentAvatarRing = isNativeApp ? 'ring-[#E05A4F]' : 'ring-[#f75142]';
  const surfaceBg = isNativeApp ? 'bg-[#FFFFFF]' : 'bg-[#FAFAFC]';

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
    setIsSavingNote(true);
    try {
      await onPublishNote(noteDraft.trim());
      setNoteDraft('');
      setIsNoteModalOpen(false);
    } finally {
      setIsSavingNote(false);
    }
  };

  const handleOpenNoteComposer = () => {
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

    return (
      <div
        key={conv.id}
        className={`group relative flex items-center gap-1 rounded-2xl transition-colors ${
          isSelected ? accentSoftBg : 'hover:bg-[#F3F5F8] active:bg-slate-200/60'
        }`}
      >
        <button
          type="button"
          onClick={() => onSelectConversation(conv)}
          className="flex min-w-0 flex-1 items-center gap-3 px-3.5 py-2.5 text-left"
        >
          <div className="relative shrink-0">
            {isBroadcast ? (
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#232529] text-white shadow-xs">
                <Megaphone className="h-5 w-5" />
              </div>
            ) : isSupport && !isDme ? (
              <div
                className={`flex h-12 w-12 items-center justify-center rounded-full ${accentBg} text-white shadow-xs`}
              >
                <HelpCircle className="h-5 w-5" />
              </div>
            ) : conv.otherParticipant?.avatarUrl ? (
              <img
                src={conv.otherParticipant.avatarUrl}
                alt={conv.title}
                referrerPolicy="no-referrer"
                className="h-12 w-12 rounded-full object-cover border border-slate-200/70"
              />
            ) : (
              <div
                className={`flex h-12 w-12 items-center justify-center rounded-full text-sm font-bold text-white ${
                  isSupport
                    ? 'bg-slate-800'
                    : conv.initiatedByDme
                      ? 'bg-[#232529]'
                      : 'bg-slate-600'
                }`}
              >
                {getInitials(conv.title)}
              </div>
            )}

            {(isPinnedSupport || isBroadcast) && (
              <span
                className={`absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-white ${accentText} shadow-xs border border-slate-200`}
              >
                <Pin className="h-2.5 w-2.5 fill-current" />
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span
                className={`truncate text-sm ${
                  hasUnread ? 'font-bold text-slate-950' : 'font-semibold text-slate-900'
                }`}
              >
                {conv.title}
              </span>
              <span
                className={`shrink-0 text-[11px] tabular-nums ${
                  hasUnread ? `font-bold ${accentText}` : 'text-slate-400'
                }`}
              >
                {formatShortTime(conv.lastMessageAt)}
              </span>
            </div>

            <div className="mt-0.5 flex items-center justify-between gap-2">
              <p
                className={`truncate text-xs ${
                  hasUnread ? 'font-semibold text-slate-800' : 'text-slate-500'
                }`}
              >
                {conv.initiatedByDme && !isDme ? 'Direcção Municipal, ' : ''}
                {conv.lastMessagePreview || 'Toque para abrir a conversa'}
              </p>
              {hasUnread ? (
                <span
                  className={`flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full ${accentBg} px-1.5 text-[10px] font-bold text-white tabular-nums`}
                >
                  {conv.unreadCount > 99 ? '99+' : conv.unreadCount}
                </span>
              ) : conv.type === 'support' && conv.status === 'resolved' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#232529]" />
              ) : null}
            </div>
          </div>
        </button>

        {/* Acção rápida Arquivar / Desarquivar (nunca nos canais fixados) */}
        {!isPinnedSupport && !isBroadcast && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleArchiveConversation(conv.id);
            }}
            aria-label={isArchived ? 'Desarquivar conversa' : 'Arquivar conversa'}
            title={isArchived ? 'Desarquivar' : 'Arquivar'}
            className={`mr-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-white hover:text-slate-700 transition-all ${
              isArchived ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
            }`}
          >
            {isArchived ? (
              <ArchiveRestore className="h-4 w-4" />
            ) : (
              <Archive className="h-3.5 w-3.5" />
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
            className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F3F5F8] text-slate-800 hover:bg-slate-200/80 active:scale-95 focus:outline-none focus:ring-2 ${accentRing} transition-all`}
          >
            <Menu className="h-5 w-5" />
            {hasDrawerAlertDot && (
              <span
                aria-hidden="true"
                className={`absolute top-1.5 right-1.5 h-2.5 w-2.5 rounded-full ${accentBg} ring-2 ring-[#F3F5F8]`}
              />
            )}
          </button>

          <div className="min-w-0 flex items-center gap-2">
            <h2 className="truncate text-[21px] font-extrabold tracking-tight text-slate-950 leading-none">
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
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[#F3F5F8] text-slate-700 hover:bg-slate-200/80 active:scale-95 transition-all"
          >
            <SquarePen className="h-[18px] w-[18px]" />
          </button>
          <button
            type="button"
            onClick={onCloseHub}
            aria-label={isNativeApp ? 'Voltar ao Portal SIGRE' : 'Fechar Bate-Papo Institucional'}
            title={isNativeApp ? 'Voltar ao Portal SIGRE' : 'Fechar'}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[#F3F5F8] text-slate-700 hover:bg-slate-200/80 active:scale-95 transition-all"
          >
            {isNativeApp ? <Home className="h-[18px] w-[18px]" /> : <X className="h-[18px] w-[18px]" />}
          </button>
        </div>
      </div>

      {/* Barra de pesquisa em pílula */}
      <div className="px-4 pb-2.5">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-slate-400" />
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
            className={`w-full rounded-full bg-[#F3F5F8] py-2.5 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-slate-100 focus:outline-none focus:ring-2 ${accentRing} transition-all`}
          />
        </div>
      </div>

      {/* Faixa de retorno quando há filtro da Gaveta activo (Arquivo / Pedidos / Comunidades) */}
      {activeTab === 'chats' && drawerFilter !== 'all' && (
        <div className="flex items-center justify-between gap-2 px-4 pb-2.5">
          <span className="text-xs font-semibold text-slate-500">
            {drawerFilter === 'archived'
              ? 'Conversas arquivadas neste dispositivo'
              : drawerFilter === 'requests'
                ? 'Pedidos e mensagens pendentes'
                : 'Comunidades e colegas da escola'}
          </span>
          <button
            type="button"
            onClick={onClearDrawerFilter}
            className={`inline-flex items-center gap-1 rounded-full ${accentSoftBg} px-2.5 py-1 text-[11px] font-bold ${accentText} hover:opacity-90 transition-opacity`}
          >
            <ArrowLeft className="h-3 w-3" />
            <span>Todas</span>
          </button>
        </div>
      )}

      {/* Desktop top segmented tabs (3 abas: Conversas | Contactos | Notificações) */}
      {!isMobileLayout && (
        <div className="px-4 pb-2.5">
          <div className="grid grid-cols-3 gap-1 rounded-2xl bg-[#F3F5F8] p-1">
            <button
              type="button"
              onClick={() => {
                onClearDrawerFilter();
                onTabChange('chats');
              }}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-1.5 text-xs font-semibold transition-all ${
                activeTab === 'chats'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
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
              className={`flex items-center justify-center gap-1.5 rounded-xl py-1.5 text-xs font-semibold transition-all ${
                activeTab === 'contacts'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <span>{isDme ? 'Contactos' : 'Escola'}</span>
            </button>

            <button
              type="button"
              onClick={() => onTabChange('notifications')}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-1.5 text-xs font-semibold transition-all ${
                activeTab === 'notifications'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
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
        <div className="px-4 pb-3 border-b border-slate-100">
          <div className="flex items-end gap-3.5 overflow-x-auto pb-1 pt-2 no-scrollbar">
            {/* 1.º Item (Próprio Utilizador): Balão flutuante "Publicar uma nota..." + 2 bolinhas + Avatar 56px + botão + */}
            <button
              type="button"
              onClick={handleOpenNoteComposer}
              className="group relative flex w-[76px] shrink-0 flex-col items-center text-center"
            >
              {/* Balão de pensamento flutuante com duas bolinhas conectoras */}
              <div className="relative mb-1.5 flex flex-col items-center">
                <div className="min-h-[30px] max-w-[82px] rounded-2xl bg-white px-2.5 py-1.5 text-[10.5px] font-medium leading-tight text-slate-600 shadow-xs border border-slate-200/80 line-clamp-2">
                  {ownNote ? ownNote.text : 'Publicar uma nota...'}
                </div>
                <div className="flex items-start gap-0.5 -mt-0.5 self-start ml-3">
                  <span className="h-2 w-2 rounded-full bg-white border border-slate-200/90 shadow-2xs" />
                  <span className="mt-1 h-1.5 w-1.5 rounded-full bg-white border border-slate-200/90" />
                </div>
              </div>

              {/* Avatar circular 56px com botão + no canto inferior direito */}
              <div className="relative h-14 w-14">
                {currentActor.avatarUrl ? (
                  <img
                    src={currentActor.avatarUrl}
                    alt={currentActor.name}
                    referrerPolicy="no-referrer"
                    className="h-14 w-14 rounded-full object-cover border border-slate-200"
                  />
                ) : (
                  <div className="flex h-14 w-14 items-center justify-center rounded-full bg-slate-800 text-sm font-bold text-white">
                    {getInitials(currentActor.name)}
                  </div>
                )}
                <span
                  className={`absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full ${accentBg} text-white border-2 border-white shadow-xs group-hover:scale-105 transition-transform`}
                >
                  <Plus className="h-3.5 w-3.5 stroke-[3]" />
                </span>
              </div>

              <span className="mt-1.5 w-full truncate text-[11px] font-medium text-slate-600">
                A tua nota
              </span>
            </button>

            {/* Colegas com Notas 24h activas (balão flutuante + anel colorido ao redor da foto) */}
            {otherNotes.map((note) => {
              const matchingContact = contacts.find((c) => c.id === note.userId);
              return (
                <button
                  key={note.id}
                  type="button"
                  onClick={() => {
                    if (matchingContact) onStartDirectChat(matchingContact);
                  }}
                  className="flex w-[76px] shrink-0 flex-col items-center text-center"
                >
                  <div className="relative mb-1.5 flex flex-col items-center">
                    <div className="min-h-[30px] max-w-[82px] rounded-2xl bg-white px-2.5 py-1.5 text-[10.5px] font-medium leading-tight text-slate-800 shadow-xs border border-slate-200/90 line-clamp-2">
                      {note.text}
                    </div>
                    <div className="flex items-start gap-0.5 -mt-0.5 self-start ml-3">
                      <span className="h-2 w-2 rounded-full bg-white border border-slate-200/90" />
                      <span className="mt-1 h-1.5 w-1.5 rounded-full bg-white border border-slate-200/90" />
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
                      <div className="flex h-full w-full items-center justify-center rounded-full bg-slate-700 text-xs font-bold text-white">
                        {getInitials(note.authorName)}
                      </div>
                    )}
                    <span className="absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-white bg-[#f75142]" />
                  </div>

                  <span className="mt-1.5 w-full truncate text-[11px] font-medium text-slate-700">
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
                      className="h-14 w-14 rounded-full object-cover border border-slate-200/80"
                    />
                  ) : (
                    <div className="flex h-14 w-14 items-center justify-center rounded-full bg-slate-600 text-xs font-bold text-white">
                      {getInitials(colleague.name)}
                    </div>
                  )}
                  <span
                    className={`absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-white ${
                      colleague.online !== false && onlineVisible
                        ? 'bg-[#f75142]'
                        : 'bg-[#E8E8ED]'
                    }`}
                  />
                </div>
                <span className="mt-1.5 w-full truncate text-[11px] font-medium text-slate-700">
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
                  <Archive className="mx-auto h-9 w-9 text-slate-300" />
                ) : drawerFilter === 'communities' ? (
                  <Building2 className="mx-auto h-9 w-9 text-slate-300" />
                ) : (
                  <MessageCircle className="mx-auto h-9 w-9 text-slate-300" />
                )}
                <p className="mt-2.5 text-sm font-semibold text-slate-700">
                  {drawerFilter === 'archived'
                    ? 'Nenhuma conversa arquivada'
                    : drawerFilter === 'requests'
                      ? 'Nenhum pedido de mensagem pendente'
                      : drawerFilter === 'communities'
                        ? 'Nenhuma comunidade escolar encontrada'
                        : 'Nenhuma conversa encontrada'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {drawerFilter !== 'all'
                    ? 'Toque em "Todas" acima para voltar à caixa principal.'
                    : 'Inicie uma conversa no botão Nova Mensagem ou utilize o Suporte Técnico SIGRE.'}
                </p>
              </div>
            ) : (
              <>
                {visibleConversations.map(renderConversationRow)}

                {drawerFilter === 'communities' && communitySchoolColleagues.length > 0 && (
                  <div className="pt-3">
                    <div className="px-3.5 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Colegas da Unidade Escolar, {communitySchoolColleagues.length}
                    </div>
                    <div className="space-y-0.5">
                      {communitySchoolColleagues.map((contact) => (
                        <button
                          key={contact.id}
                          type="button"
                          onClick={() => onStartDirectChat(contact)}
                          className="w-full flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left hover:bg-[#F3F5F8] transition-colors"
                        >
                          {contact.avatarUrl ? (
                            <img
                              src={contact.avatarUrl}
                              alt={contact.name}
                              referrerPolicy="no-referrer"
                              className="h-11 w-11 shrink-0 rounded-full object-cover border border-slate-200"
                            />
                          ) : (
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-700 text-xs font-bold text-white">
                              {getInitials(contact.name)}
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-slate-900">
                              {contact.name}
                            </p>
                            <p className="truncate text-xs text-slate-500">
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
                <Users className="mx-auto h-9 w-9 text-slate-300" />
                <p className="mt-2.5 text-sm font-semibold text-slate-700">
                  Sem contactos disponíveis nesta pesquisa
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {actorTier === 'student'
                    ? 'Para apoio académico ou técnico, utilize o canal oficial Suporte Técnico SIGRE.'
                    : 'A lista respeita automaticamente a hierarquia institucional da sua escola.'}
                </p>
              </div>
            ) : (
              groupedContacts.map(([groupLabel, list]) => (
                <div key={groupLabel} className="pb-2">
                  <div className="px-3.5 pt-2 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    {groupLabel}, {list.length}
                  </div>
                  <div className="space-y-0.5">
                    {list.map((contact) => (
                      <button
                        key={contact.id}
                        type="button"
                        onClick={() => onStartDirectChat(contact)}
                        className="w-full flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left hover:bg-[#F3F5F8] active:bg-slate-200/60 transition-colors"
                      >
                        {contact.avatarUrl ? (
                          <img
                            src={contact.avatarUrl}
                            alt={contact.name}
                            referrerPolicy="no-referrer"
                            className="h-11 w-11 shrink-0 rounded-full object-cover border border-slate-200"
                          />
                        ) : (
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-700 text-xs font-bold text-white">
                            {getInitials(contact.name)}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-slate-900">
                            {contact.name}
                          </p>
                          <p className="truncate text-xs text-slate-500">
                            {getActorCargoLabel(contact)}
                            {contact.schoolName ? `, ${contact.schoolName}` : ''}
                          </p>
                        </div>
                        <span className="shrink-0 rounded-full bg-[#F3F5F8] px-2.5 py-1 text-[11px] font-semibold text-slate-700">
                          Conversar
                        </span>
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
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Registo de Chamadas
                </span>
                {filteredCallLogs.length > 0 && (
                  <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
                    {filteredCallLogs.length}
                  </span>
                )}
              </div>

              {filteredCallLogs.length === 0 ? (
                <div className="mx-2 rounded-2xl bg-[#F3F5F8]/70 px-4 py-4 text-center border border-slate-200/50">
                  <Phone className="mx-auto h-5 w-5 text-slate-300" />
                  <p className="mt-1.5 text-xs font-medium text-slate-500">
                    Nenhuma chamada registada recentemente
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
                        className="w-full flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left hover:bg-[#F3F5F8] transition-colors"
                      >
                        <div
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                            isMissed
                              ? 'bg-red-50 text-red-600'
                              : 'bg-[#F3F5F8] text-slate-700'
                          }`}
                        >
                          {log.callKind === 'video' ? (
                            <Video className="h-4.5 w-4.5" />
                          ) : isMissed ? (
                            <PhoneMissed className="h-4.5 w-4.5" />
                          ) : log.isIncoming ? (
                            <PhoneIncoming className="h-4.5 w-4.5" />
                          ) : (
                            <PhoneOutgoing className="h-4.5 w-4.5" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p
                              className={`truncate text-sm font-semibold ${
                                isMissed ? 'text-red-700' : 'text-slate-900'
                              }`}
                            >
                              {log.peerName}
                            </p>
                            <span className="shrink-0 text-[11px] text-slate-400 tabular-nums">
                              {formatShortTime(log.createdAt)}
                            </span>
                          </div>
                          <p className="truncate text-xs text-slate-500">{log.body}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Bloco 2: Alertas & Atendimento Suporte Técnico SIGRE */}
            <div>
              <div className="px-3.5 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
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
                        : 'bg-[#F3F5F8] text-slate-600 hover:bg-slate-200/70'
                    }`}
                  >
                    Em Aberto
                  </button>
                  <button
                    type="button"
                    onClick={() => setSupportFilter('resolved')}
                    className={`flex-1 rounded-full py-1.5 text-xs font-semibold transition-colors ${
                      supportFilter === 'resolved'
                        ? 'bg-[#232529] text-white'
                        : 'bg-[#F3F5F8] text-slate-600 hover:bg-slate-200/70'
                    }`}
                  >
                    Resolvidas
                  </button>
                </div>
              )}

              {supportConversations.length === 0 ? (
                <div className="px-4 py-8 text-center">
                  <ShieldCheck className="mx-auto h-8 w-8 text-slate-300" />
                  <p className="mt-2 text-sm font-semibold text-slate-700">
                    {isDme
                      ? supportFilter === 'resolved'
                        ? 'Nenhum atendimento encerrado'
                        : 'Nenhum pedido de suporte pendente'
                      : 'Sem alertas da Direcção Municipal'}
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
            className="pointer-events-auto mx-6 mb-[max(0.75rem,env(safe-area-inset-bottom))] grid grid-cols-3 items-center rounded-full bg-white/95 border border-[#E1E3E8] shadow-sm py-1.5 px-2"
          >
            <button
              type="button"
              onClick={() => {
                onClearDrawerFilter();
                onTabChange('chats');
              }}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-full transition-colors ${
                activeTab === 'chats' ? accentText : 'text-slate-500'
              }`}
            >
              <span
                className={`relative flex items-center justify-center rounded-full px-4 py-1 transition-colors ${
                  activeTab === 'chats' ? accentSoftBg : ''
                }`}
              >
                <MessageCircle className="h-[19px] w-[19px]" />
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
                activeTab === 'contacts' ? accentText : 'text-slate-500'
              }`}
            >
              <span
                className={`relative flex items-center justify-center rounded-full px-4 py-1 transition-colors ${
                  activeTab === 'contacts' ? accentSoftBg : ''
                }`}
              >
                <Users className="h-[19px] w-[19px]" />
              </span>
              <span className="text-[10.5px] font-semibold leading-none">
                {isDme ? 'Contactos' : 'Escola'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onTabChange('notifications')}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-full transition-colors ${
                activeTab === 'notifications' ? accentText : 'text-slate-500'
              }`}
            >
              <span
                className={`relative flex items-center justify-center rounded-full px-4 py-1 transition-colors ${
                  activeTab === 'notifications' ? accentSoftBg : ''
                }`}
              >
                <Bell className="h-[19px] w-[19px]" />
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
          className="fixed inset-0 z-[10055] flex items-end sm:items-center justify-center bg-slate-950/45 p-0 sm:p-4"
          onClick={() => setIsNewMessageOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex h-[min(82dvh,560px)] w-full max-w-md flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl border border-slate-200/80"
          >
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-950">Nova mensagem</h3>
              <button
                type="button"
                onClick={() => setIsNewMessageOpen(false)}
                aria-label="Fechar nova mensagem"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F3F5F8] text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="px-4 py-3 border-b border-slate-100">
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-slate-400" />
                <input
                  type="search"
                  value={newMessageQuery}
                  onChange={(e) => setNewMessageQuery(e.target.value)}
                  placeholder="Para: pesquisar colega autorizado..."
                  autoFocus
                  className={`w-full rounded-full bg-[#F3F5F8] py-2 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${accentRing}`}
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
                className="w-full flex items-center gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-[#F3F5F8] transition-colors"
              >
                <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${accentBg} text-white`}>
                  <HelpCircle className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-900">
                    Suporte Técnico SIGRE
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    Canal oficial de atendimento técnico
                  </p>
                </div>
              </button>

              {newMessageContacts.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-slate-500">
                  Nenhum contacto autorizado encontrado para esta pesquisa.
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
                    className="w-full flex items-center gap-3 rounded-2xl px-3 py-2 text-left hover:bg-[#F3F5F8] transition-colors"
                  >
                    {contact.avatarUrl ? (
                      <img
                        src={contact.avatarUrl}
                        alt={contact.name}
                        referrerPolicy="no-referrer"
                        className="h-10 w-10 shrink-0 rounded-full object-cover border border-slate-200"
                      />
                    ) : (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-700 text-xs font-bold text-white">
                        {getInitials(contact.name)}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {contact.name}
                      </p>
                      <p className="truncate text-xs text-slate-500">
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

      {/* Modal de Publicação de Nota Rápida 24h */}
      {isNoteModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Publicar nota rápida 24h"
          className="fixed inset-0 z-[10055] flex items-end sm:items-center justify-center bg-slate-950/45 p-0 sm:p-4"
          onClick={() => setIsNoteModalOpen(false)}
        >
          <form
            onSubmit={handleSubmitNote}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-t-3xl sm:rounded-3xl bg-white p-5 shadow-2xl border border-slate-200/80"
          >
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-bold text-slate-900">Nota Rápida (24h)</h3>
              <button
                type="button"
                onClick={() => setIsNoteModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F3F5F8] text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500 mb-3">
              Partilhe um aviso curto visível durante 24 horas para colegas autorizados.
            </p>
            <textarea
              rows={2}
              maxLength={CHAT_MAX_NOTE_CHARS}
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value.slice(0, CHAT_MAX_NOTE_CHARS))}
              placeholder="Ex.: Em reunião pedagógica até às 11h..."
              className={`w-full resize-none rounded-2xl bg-[#F3F5F8] p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${accentRing}`}
              autoFocus
            />
            <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
              <span>Expira automaticamente em 24 horas</span>
              <span className="tabular-nums font-semibold">
                {noteDraft.length}/{CHAT_MAX_NOTE_CHARS}
              </span>
            </div>

            <div className="mt-4 flex items-center justify-between gap-2">
              {ownNote ? (
                <button
                  type="button"
                  onClick={async () => {
                    await onClearNote();
                    setIsNoteModalOpen(false);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Apagar nota</span>
                </button>
              ) : (
                <span />
              )}

              <button
                type="submit"
                disabled={!noteDraft.trim() || isSavingNote}
                className={`inline-flex items-center gap-1.5 rounded-full ${accentBg} px-5 py-2 text-xs font-semibold text-white shadow-xs ${accentBgHover} disabled:opacity-50 transition-colors`}
              >
                <Send className="h-3.5 w-3.5" />
                <span>{isSavingNote ? 'A publicar...' : 'Publicar'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
