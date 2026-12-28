import React, { useEffect, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Bell,
  Check,
  CheckCheck,
  CheckCircle2,
  GraduationCap,
  MessageSquare,
  ShieldAlert,
  Trash2,
  X,
  ArrowRight,
} from 'lucide-react';
import type { NotificationItem } from '../types';
import { NativeBottomSheet, useIsMobileViewport } from './mobile-native';
import { useModalStackEntry } from '../utils/modalStack';

export interface NotificationsModalProps {
  isOpen: boolean;
  onClose: () => void;
  anchorRef: React.RefObject<HTMLButtonElement | null>;
  notifications: NotificationItem[];
  filter: 'all' | 'unread';
  onFilterChange: (filter: 'all' | 'unread') => void;
  onOpenItem: (item: NotificationItem) => void;
  onMarkItemRead: (id: string) => void;
  onDismissItem: (id: string) => void;
  onMarkAllRead: () => void;
  onClearRead: () => void;
}

export const NotificationsModal: React.FC<NotificationsModalProps> = ({
  isOpen,
  onClose,
  anchorRef,
  notifications,
  filter,
  onFilterChange,
  onOpenItem,
  onMarkItemRead,
  onDismissItem,
  onMarkAllRead,
  onClearRead,
}) => {
  const isMobile = useIsMobileViewport();
  const [desktopPos, setDesktopPos] = useState<{ top: number; right: number }>({
    top: 76,
    right: 24,
  });

  const updateAnchorPosition = useCallback(() => {
    if (typeof window === 'undefined' || !anchorRef.current) return;
    const rect = anchorRef.current.getBoundingClientRect();
    const top = Math.max(12, Math.round(rect.bottom + 10));
    const right = Math.max(12, Math.round(window.innerWidth - rect.right));
    setDesktopPos({ top, right });
  }, [anchorRef]);

  useEffect(() => {
    if (!isOpen || isMobile) return;
    updateAnchorPosition();
    window.addEventListener('resize', updateAnchorPosition);
    window.addEventListener('scroll', updateAnchorPosition, { passive: true });
    return () => {
      window.removeEventListener('resize', updateAnchorPosition);
      window.removeEventListener('scroll', updateAnchorPosition);
    };
  }, [isOpen, isMobile, updateAnchorPosition]);

  const { zIndex: desktopStackZ } = useModalStackEntry({
    isOpen: isOpen && !isMobile,
    onClose,
    baseZIndex: 120,
  });

  if (!isOpen || typeof document === 'undefined') return null;

  const unreadCount = notifications.filter((n) => !n.read).length;
  const readCount = notifications.length - unreadCount;
  const visibleNotifications =
    filter === 'unread' ? notifications.filter((n) => !n.read) : notifications;

  const unreadItems = visibleNotifications.filter((n) => !n.read);
  const readItems = visibleNotifications.filter((n) => n.read);
  const showGroupedSections =
    filter === 'all' && unreadItems.length > 0 && readItems.length > 0;

  const renderTypeIcon = (item: NotificationItem) => {
    if (item.type === 'alert') {
      return (
        <span
          className={`w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0 ${
            item.read ? 'bg-[#F3F5F8] text-[#6E6E73]' : 'bg-[#E05A4F]/10 text-[#E05A4F]'
          }`}
        >
          <ShieldAlert className="w-[18px] h-[18px]" strokeWidth={2} />
        </span>
      );
    }
    if (item.type === 'academic') {
      return (
        <span
          className={`w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0 ${
            item.read ? 'bg-[#F3F5F8] text-[#6E6E73]' : 'bg-[#232529]/[0.07] text-[#232529]'
          }`}
        >
          <GraduationCap className="w-[18px] h-[18px]" strokeWidth={2} />
        </span>
      );
    }
    if (item.actionType === 'chat') {
      return (
        <span
          className={`w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0 ${
            item.read ? 'bg-[#F3F5F8] text-[#6E6E73]' : 'bg-[#E05A4F]/10 text-[#E05A4F]'
          }`}
        >
          <MessageSquare className="w-[18px] h-[18px]" />
        </span>
      );
    }
    return (
      <span
        className={`w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0 ${
          item.read ? 'bg-[#F3F5F8] text-[#6E6E73]' : 'bg-[#F3F5F8] text-[#232529]'
        }`}
      >
        <Bell className="w-[18px] h-[18px]" />
      </span>
    );
  };

  const renderCard = (item: NotificationItem) => {
    const isActionable = Boolean(
      item.actionLabel || item.targetPage || item.actionType === 'chat'
    );
    return (
      <div
        key={item.id}
        className={`group relative rounded-[16px] border transition-colors ${
          item.read
            ? 'bg-white border-[#E8E8ED]/80 hover:bg-[#F8F9FA]'
            : 'bg-[#E05A4F]/[0.035] border-[#E05A4F]/20 hover:bg-[#E05A4F]/[0.06]'
        }`}
      >
        <div className="flex items-start gap-3 p-3.5">
          <button
            type="button"
            onClick={() => onOpenItem(item)}
            className="flex items-start gap-3 flex-1 min-w-0 text-left cursor-pointer"
          >
            {renderTypeIcon(item)}

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  {!item.read && (
                    <span
                      aria-label="Não lida"
                      className="w-2 h-2 rounded-full bg-[#E05A4F] shrink-0"
                    />
                  )}
                  <h4
                    className={`text-[13px] leading-snug break-words ${
                      item.read
                        ? 'font-medium text-[#383B42]'
                        : 'font-semibold text-[#232529]'
                    }`}
                  >
                    {item.title}
                  </h4>
                </div>
                <span className="text-[11px] font-medium text-[#6E6E73] tabular-nums shrink-0 whitespace-nowrap">
                  {item.time}
                </span>
              </div>

              <p className="text-xs text-[#6E6E73] leading-relaxed break-words line-clamp-2">
                {item.message}
              </p>

              {isActionable && (
                <div className="pt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#E05A4F]">
                  <span>{item.actionLabel || 'Abrir'}</span>
                  <ArrowRight className="w-3 h-3 transition-transform group-hover:translate-x-0.5" />
                </div>
              )}
            </div>
          </button>

          {/* Per-item quick actions */}
          <div className="flex flex-col items-center gap-1 shrink-0 opacity-70 hover:opacity-100 transition-opacity">
            {!item.read && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onMarkItemRead(item.id);
                }}
                title="Marcar como lida"
                aria-label={`Marcar "${item.title}" como lida`}
                className="w-7 h-7 rounded-full flex items-center justify-center text-[#6E6E73] hover:text-[#232529] hover:bg-white border border-transparent hover:border-[#E8E8ED] cursor-pointer transition-colors"
              >
                <Check className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDismissItem(item.id);
              }}
              title="Dispensar notificação"
              aria-label={`Dispensar "${item.title}"`}
              className="w-7 h-7 rounded-full flex items-center justify-center text-[#6E6E73] hover:text-[#E05A4F] hover:bg-white border border-transparent hover:border-[#E8E8ED] cursor-pointer transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  };

  const filterBar = (
    <div className="px-4 py-2.5 border-b border-[#E8E8ED] bg-[#F8F9FA] flex items-center justify-between gap-2 shrink-0">
      <div
        role="tablist"
        aria-label="Filtrar notificações"
        className="inline-flex items-center gap-1 bg-[#F3F5F8] rounded-full p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'all'}
          onClick={() => onFilterChange('all')}
          className={`px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-all tabular-nums ${
            filter === 'all'
              ? 'bg-white text-[#232529] shadow-[0_1px_3px_rgba(35,37,41,0.08)]'
              : 'text-[#6E6E73] hover:text-[#232529]'
          }`}
        >
          Todas ({notifications.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'unread'}
          onClick={() => onFilterChange('unread')}
          className={`px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-all tabular-nums ${
            filter === 'unread'
              ? 'bg-white text-[#232529] shadow-[0_1px_3px_rgba(35,37,41,0.08)]'
              : 'text-[#6E6E73] hover:text-[#232529]'
          }`}
        >
          Não lidas ({unreadCount})
        </button>
      </div>

      {unreadCount > 0 && (
        <button
          type="button"
          onClick={onMarkAllRead}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-semibold text-[#383B42] hover:text-[#E05A4F] hover:bg-[#F3F5F8] transition-colors cursor-pointer shrink-0"
        >
          <CheckCheck className="w-3.5 h-3.5" />
          <span>Ler todas</span>
        </button>
      )}
    </div>
  );

  const feedList = (
    <div className="p-3.5 sm:p-4 space-y-2.5 overflow-y-auto flex-1 overscroll-contain bg-[#F8F9FA]/60">
      {visibleNotifications.length === 0 ? (
        <div className="py-10 px-4 text-center flex flex-col items-center justify-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-[#F3F5F8] text-[#6E6E73] flex items-center justify-center">
            {filter === 'unread' ? (
              <CheckCircle2 className="w-5 h-5 text-[#232529]" />
            ) : (
              <Bell className="w-5 h-5" />
            )}
          </div>
          <div className="space-y-1 max-w-[260px]">
            <p className="text-sm font-semibold text-[#232529] m-0">
              {filter === 'unread'
                ? 'Nenhuma notificação por ler'
                : 'Sem notificações neste momento'}
            </p>
            <p className="text-xs text-[#6E6E73] leading-relaxed m-0">
              Novos pedidos de serviço, homologações, vagas docentes e mensagens aparecem aqui.
            </p>
          </div>
          {filter === 'unread' && notifications.length > 0 && (
            <button
              type="button"
              onClick={() => onFilterChange('all')}
              className="mt-1 px-4 py-2 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-xs font-semibold text-[#232529] transition-colors cursor-pointer"
            >
              Ver todas ({notifications.length})
            </button>
          )}
        </div>
      ) : showGroupedSections ? (
        <>
          <div className="space-y-2">
            <p className="px-1 text-[11.5px] font-semibold text-[#6E6E73] m-0">
              Novas ({unreadItems.length})
            </p>
            {unreadItems.map(renderCard)}
          </div>
          <div className="space-y-2 pt-2">
            <p className="px-1 text-[11.5px] font-semibold text-[#6E6E73] m-0">
              Anteriores ({readItems.length})
            </p>
            {readItems.map(renderCard)}
          </div>
        </>
      ) : (
        visibleNotifications.map(renderCard)
      )}
    </div>
  );

  if (isMobile) {
    return (
      <NativeBottomSheet
        id="notifications-center-dialog"
        isOpen={isOpen}
        onClose={onClose}
        zIndexClass="z-[120]"
        title="Notificações"
        subtitle={
          unreadCount > 0
            ? `${unreadCount} ${unreadCount === 1 ? 'não lida' : 'não lidas'}`
            : 'Tudo em dia'
        }
        bodyClassName="flex-1 flex flex-col min-h-0 overflow-hidden p-0"
        footer={
          readCount > 0 ? (
            <div className="flex items-center justify-between gap-3">
              <span className="text-[12px] font-medium text-[#5F6368] tabular-nums">
                {readCount} {readCount === 1 ? 'notificação lida' : 'notificações lidas'}
              </span>
              <button
                type="button"
                onClick={onClearRead}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold text-[#5F6368] hover:text-[#E05A4F] bg-[#F3F5F8] transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Limpar lidas</span>
              </button>
            </div>
          ) : undefined
        }
      >
        {filterBar}
        {feedList}
      </NativeBottomSheet>
    );
  }

  return createPortal(
    <div
      data-no-sheet="true"
      style={{ zIndex: desktopStackZ }}
      className="fixed inset-0 z-[120] no-print print:hidden"
      role="presentation"
    >
      {/* Backdrop */}
      <div
        data-no-sheet="true"
        onClick={onClose}
        aria-hidden="true"
        className="fixed inset-0 bg-[#232529]/35 backdrop-blur-[2px] sm:bg-transparent sm:backdrop-blur-none animate-in fade-in duration-150"
      />

      {/* Desktop anchored popover (>= 768px) */}
      <div
        id="notifications-center-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Centro de Notificações"
        style={{ top: desktopPos.top, right: desktopPos.right }}
        className="fixed w-[410px] max-w-[calc(100vw-24px)] max-h-[560px] flex flex-col bg-white rounded-[24px] shadow-[0_18px_48px_rgba(35,37,41,0.16)] border border-[#E8E8ED] text-[#232529] overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200"
      >
        {/* Header */}
        <div className="px-5 pt-4 pb-3.5 border-b border-[#E8E8ED] flex items-center justify-between gap-3 shrink-0 bg-white">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-full bg-[#E05A4F]/10 text-[#E05A4F] flex items-center justify-center shrink-0">
              <Bell className="w-[18px] h-[18px]" strokeWidth={2} />
            </span>
            <div className="min-w-0">
              <h3 className="text-[15px] font-semibold text-[#232529] leading-tight m-0">
                Notificações
              </h3>
              <p className="text-[11px] font-medium text-[#6E6E73] tabular-nums m-0 mt-0.5">
                {unreadCount > 0
                  ? `${unreadCount} ${unreadCount === 1 ? 'não lida' : 'não lidas'}`
                  : 'Tudo em dia'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar notificações"
            className="w-10 h-10 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#383B42] hover:text-[#232529] inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {filterBar}
        {feedList}

        {/* Footer Management Bar */}
        {readCount > 0 && (
          <div className="px-4 py-2.5 border-t border-[#E8E8ED] bg-white flex items-center justify-between gap-3 shrink-0">
            <span className="text-[11px] font-medium text-[#6E6E73] tabular-nums">
              {readCount} {readCount === 1 ? 'notificação lida' : 'notificações lidas'}
            </span>
            <button
              type="button"
              onClick={onClearRead}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold text-[#6E6E73] hover:text-[#E05A4F] hover:bg-[#F3F5F8] transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Limpar lidas</span>
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
