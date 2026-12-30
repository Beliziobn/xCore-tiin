import React, { useEffect, useState } from 'react';
import {
  Archive,
  Bell,
  Building2,
  ChevronDown,
  ChevronRight,
  HelpCircle,
  MessageSquareDot,
  QrCode,
  Settings,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import type { ChatActorProfile } from '../../utils/chatHierarchy';
import { getActorCargoLabel } from '../../utils/chatHierarchy';
import type { ChatNotificationPrefs } from '../../services/institutionalChatService';

export type ChatDrawerFilter = 'all' | 'communities' | 'requests' | 'archived';

interface ChatNavigationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  actor: ChatActorProfile;
  onlineVisible: boolean;
  isMobileLayout: boolean;
  isNativeApp: boolean;
  activeFilter: ChatDrawerFilter;
  requestsCount: number;
  archivedCount: number;
  supportUnreadCount: number;
  chatPrefs: ChatNotificationPrefs;
  onUpdateChatPrefs: (next: ChatNotificationPrefs) => void;
  onOpenMeProfile: () => void;
  onOpenQrCode: () => void;
  onSelectFilter: (filter: ChatDrawerFilter) => void;
  onOpenContacts: () => void;
  onOpenSupport: () => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const ChatNavigationDrawer: React.FC<ChatNavigationDrawerProps> = ({
  isOpen,
  onClose,
  actor,
  onlineVisible,
  isMobileLayout,
  isNativeApp,
  activeFilter,
  requestsCount,
  archivedCount,
  supportUnreadCount,
  chatPrefs,
  onUpdateChatPrefs,
  onOpenMeProfile,
  onOpenQrCode,
  onSelectFilter,
  onOpenContacts,
  onOpenSupport,
}) => {
  const [settingsExpanded, setSettingsExpanded] = useState(false);

  const accentBg = isNativeApp ? 'bg-[#E05A4F]' : 'bg-[#f75142]';
  const accentText = isNativeApp ? 'text-[#E05A4F]' : 'text-[#f75142]';
  const accentSoftBg = isNativeApp ? 'bg-[#E05A4F]/10' : 'bg-[#f75142]/10';

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const handleAction = (fn: () => void) => {
    fn();
    onClose();
  };

  const cargoLabel = getActorCargoLabel(actor);

  return (
    <div
      aria-hidden={!isOpen}
      className={`${
        isMobileLayout ? 'fixed inset-0 z-[10050]' : 'absolute inset-0 z-30'
      } transition-opacity duration-200 ${
        isOpen ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
      }`}
    >
      {/* Backdrop escuro suave */}
      <div
        onClick={onClose}
        className="absolute inset-0 bg-slate-950/40 backdrop-blur-[1px]"
      />

      {/* Painel Gaveta Esquerda (82% no mobile/APK; largura total da coluna esquerda no desktop/EXE/Web) */}
      <aside
        role="dialog"
        aria-modal={isOpen}
        aria-label="Menu do Bate-Papo Institucional"
        onClick={(e) => e.stopPropagation()}
        className={`relative flex h-full flex-col bg-white shadow-2xl border-r border-slate-200/80 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          isMobileLayout ? 'w-[82%] max-w-[320px]' : 'w-full max-w-[320px]'
        } ${isOpen ? 'translate-x-0' : '-translate-x-full'}`}
      >
        {/* Cabeçalho de Perfil no Topo */}
        <div className="flex items-center justify-between gap-2 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-3 border-b border-slate-100">
          <button
            type="button"
            onClick={() => handleAction(onOpenMeProfile)}
            className="group flex min-w-0 flex-1 items-center gap-3 rounded-2xl p-1.5 -ml-1.5 text-left hover:bg-[#F3F5F8] active:bg-slate-200/70 transition-colors"
            aria-label="Abrir perfil Eu"
          >
            <div className="relative shrink-0">
              {actor.avatarUrl ? (
                <img
                  src={actor.avatarUrl}
                  alt={actor.name}
                  referrerPolicy="no-referrer"
                  className="h-12 w-12 rounded-full object-cover border border-slate-200"
                />
              ) : (
                <div
                  className={`flex h-12 w-12 items-center justify-center rounded-full ${accentBg} text-sm font-bold text-white`}
                >
                  {getInitials(actor.name)}
                </div>
              )}
              <span
                className={`absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-white ${
                  onlineVisible ? 'bg-emerald-500' : 'bg-slate-300'
                }`}
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1">
                <p className="truncate text-[15px] font-bold text-slate-950 leading-tight">
                  {actor.name}
                </p>
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 group-hover:translate-x-0.5 transition-transform" />
              </div>
              <p className="mt-0.5 truncate text-xs font-medium text-slate-500">
                {cargoLabel}
              </p>
              {actor.schoolName && (
                <p className="truncate text-[11px] text-slate-400">{actor.schoolName}</p>
              )}
            </div>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar menu lateral"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F3F5F8] text-slate-600 hover:bg-slate-200/80 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Corpo rolável da gaveta */}
        <div className="flex-1 overflow-y-auto px-3 py-3 space-y-5">
          {/* Bloco Principal: Definições & Código QR */}
          <div className="space-y-1">
            <div>
              <button
                type="button"
                onClick={() => setSettingsExpanded((v) => !v)}
                className="flex w-full min-h-[46px] items-center gap-3 rounded-2xl px-2.5 py-2 text-left hover:bg-[#F3F5F8] transition-colors"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F3F5F8] text-slate-700">
                  <Settings className="h-[18px] w-[18px]" />
                </span>
                <span className="flex-1 text-sm font-semibold text-slate-900">Definições</span>
                <ChevronDown
                  className={`h-4 w-4 text-slate-400 transition-transform duration-150 ${
                    settingsExpanded ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {settingsExpanded && (
                <div className="mt-1 ml-12 mr-1 rounded-2xl bg-[#F3F5F8]/80 p-3 space-y-2.5 border border-slate-200/60">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Bell className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                      <span className="truncate text-xs font-medium text-slate-700">
                        Alertas de mensagens
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={chatPrefs.notificationsEnabled}
                      onClick={() =>
                        onUpdateChatPrefs({
                          ...chatPrefs,
                          notificationsEnabled: !chatPrefs.notificationsEnabled,
                        })
                      }
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                        chatPrefs.notificationsEnabled ? accentBg : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                          chatPrefs.notificationsEnabled ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Volume2 className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                      <span className="truncate text-xs font-medium text-slate-700">
                        Sons e toque
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={chatPrefs.soundEnabled}
                      onClick={() =>
                        onUpdateChatPrefs({
                          ...chatPrefs,
                          soundEnabled: !chatPrefs.soundEnabled,
                        })
                      }
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                        chatPrefs.soundEnabled ? accentBg : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                          chatPrefs.soundEnabled ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleAction(onOpenMeProfile)}
                    className={`w-full pt-1 text-left text-[11px] font-semibold ${accentText} hover:underline`}
                  >
                    Abrir perfil completo &quot;Eu&quot; →
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => handleAction(onOpenQrCode)}
              className="flex w-full min-h-[46px] items-center gap-3 rounded-2xl px-2.5 py-2 text-left hover:bg-[#F3F5F8] transition-colors"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F3F5F8] text-slate-700">
                <QrCode className="h-[18px] w-[18px]" />
              </span>
              <span className="flex-1 text-sm font-semibold text-slate-900">Código QR</span>
              <ChevronRight className="h-4 w-4 text-slate-400" />
            </button>
          </div>

          {/* Secção "Conversas" */}
          <div>
            <p className="px-2.5 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Conversas
            </p>
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => handleAction(() => onSelectFilter('communities'))}
                className={`flex w-full min-h-[46px] items-center gap-3 rounded-2xl px-2.5 py-2 text-left transition-colors ${
                  activeFilter === 'communities' ? accentSoftBg : 'hover:bg-[#F3F5F8]'
                }`}
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                    activeFilter === 'communities'
                      ? `${accentBg} text-white`
                      : 'bg-[#F3F5F8] text-slate-700'
                  }`}
                >
                  <Building2 className="h-[18px] w-[18px]" />
                </span>
                <span className="flex-1 text-sm font-semibold text-slate-900">
                  Comunidades / Escolas
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleAction(() => onSelectFilter('requests'))}
                className={`flex w-full min-h-[46px] items-center gap-3 rounded-2xl px-2.5 py-2 text-left transition-colors ${
                  activeFilter === 'requests' ? accentSoftBg : 'hover:bg-[#F3F5F8]'
                }`}
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                    activeFilter === 'requests'
                      ? `${accentBg} text-white`
                      : 'bg-[#F3F5F8] text-slate-700'
                  }`}
                >
                  <MessageSquareDot className="h-[18px] w-[18px]" />
                </span>
                <span className="flex-1 text-sm font-semibold text-slate-900">
                  Pedidos de mensagem
                </span>
                {requestsCount > 0 && (
                  <span
                    className={`flex h-5 min-w-[20px] items-center justify-center rounded-full ${accentBg} px-1.5 text-[10px] font-bold text-white tabular-nums`}
                  >
                    {requestsCount > 99 ? '99+' : requestsCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => handleAction(() => onSelectFilter('archived'))}
                className={`flex w-full min-h-[46px] items-center gap-3 rounded-2xl px-2.5 py-2 text-left transition-colors ${
                  activeFilter === 'archived' ? accentSoftBg : 'hover:bg-[#F3F5F8]'
                }`}
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                    activeFilter === 'archived'
                      ? `${accentBg} text-white`
                      : 'bg-[#F3F5F8] text-slate-700'
                  }`}
                >
                  <Archive className="h-[18px] w-[18px]" />
                </span>
                <span className="flex-1 text-sm font-semibold text-slate-900">Arquivo</span>
                {archivedCount > 0 && (
                  <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#F3F5F8] px-1.5 text-[10px] font-bold text-slate-600 tabular-nums">
                    {archivedCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Secção "Mais" */}
          <div>
            <p className="px-2.5 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Mais
            </p>
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => handleAction(onOpenContacts)}
                className="flex w-full min-h-[46px] items-center gap-3 rounded-2xl px-2.5 py-2 text-left hover:bg-[#F3F5F8] transition-colors"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F3F5F8] text-slate-700">
                  <Users className="h-[18px] w-[18px]" />
                </span>
                <span className="flex-1 text-sm font-semibold text-slate-900">
                  Colegas e Contactos
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleAction(onOpenSupport)}
                className="flex w-full min-h-[46px] items-center gap-3 rounded-2xl px-2.5 py-2 text-left hover:bg-[#F3F5F8] transition-colors"
              >
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${accentSoftBg} ${accentText}`}>
                  <HelpCircle className="h-[18px] w-[18px]" />
                </span>
                <span className="flex-1 text-sm font-semibold text-slate-900">
                  Suporte Técnico SIGRE
                </span>
                {supportUnreadCount > 0 && (
                  <span
                    className={`flex h-5 min-w-[20px] items-center justify-center rounded-full ${accentBg} px-1.5 text-[10px] font-bold text-white tabular-nums`}
                  >
                    {supportUnreadCount > 99 ? '99+' : supportUnreadCount}
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Rodapé discreto institucional */}
        <div className="border-t border-slate-100 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <p className="text-[11px] font-medium text-slate-400">
            Bate-Papo Institucional SIGRE · DME Quêssua
          </p>
        </div>
      </aside>
    </div>
  );
};
