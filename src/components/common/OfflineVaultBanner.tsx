import React, { useCallback, useEffect, useState } from 'react';
import { SigreIcon } from '../ui/SigreIcon';
import {
  OFFLINE_OUTBOX_STORAGE_KEY,
  flushSigrePendingOutbox,
  getSigreFailedOutboxCount,
  getSigrePendingOutboxCount,
  retrySigreFailedOutbox,
} from '../../utils/supabaseSync';

interface SyncProgressState {
  syncing: boolean;
  synced: number;
  total: number;
}

export interface OfflineVaultBannerProps {
  /** Offset vertical para alinhar o banner sticky abaixo da barra de navegação fixa */
  stickyOffsetClass?: string;
}

/**
 * Global "Caderneta Offline Blindada" banner.
 * Visible exclusively when the device is offline or has pending items in the local outbox vault,
 * with smooth height/opacity transition and sticky z-40 layer aligned with the Navbar.
 */
export const OfflineVaultBanner: React.FC<OfflineVaultBannerProps> = ({
  stickyOffsetClass = 'top-[56px] md:top-[72px]',
}) => {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const [pendingOutboxCount, setPendingOutboxCount] = useState<number>(() =>
    getSigrePendingOutboxCount()
  );
  const [failedOutboxCount, setFailedOutboxCount] = useState<number>(() =>
    getSigreFailedOutboxCount()
  );
  const [syncProgress, setSyncProgress] = useState<SyncProgressState>({
    syncing: false,
    synced: 0,
    total: 0,
  });
  const [isManualTriggering, setIsManualTriggering] = useState(false);

  const refreshCounts = useCallback(() => {
    setPendingOutboxCount(getSigrePendingOutboxCount());
    setFailedOutboxCount(getSigreFailedOutboxCount());
  }, []);

  useEffect(() => {
    refreshCounts();

    const handleOnline = () => {
      setIsOnline(true);
      refreshCounts();
    };
    const handleOffline = () => {
      setIsOnline(false);
      refreshCounts();
    };
    const handleOutboxChanged = () => {
      refreshCounts();
    };
    const handleOutboxProgress = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail as
        | { syncing?: boolean; synced?: number; total?: number }
        | undefined;
      if (!detail) return;
      setSyncProgress({
        syncing: Boolean(detail.syncing),
        synced: Number(detail.synced || 0),
        total: Number(detail.total || 0),
      });
      refreshCounts();
    };
    const handleStorage = (ev: StorageEvent) => {
      if (!ev.key || ev.key === OFFLINE_OUTBOX_STORAGE_KEY) {
        refreshCounts();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('sigre-outbox-changed', handleOutboxChanged);
    window.addEventListener('sigre-outbox-status', handleOutboxChanged);
    window.addEventListener('sigre-outbox-progress', handleOutboxProgress);
    window.addEventListener('storage', handleStorage);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('sigre-outbox-changed', handleOutboxChanged);
      window.removeEventListener('sigre-outbox-status', handleOutboxChanged);
      window.removeEventListener('sigre-outbox-progress', handleOutboxProgress);
      window.removeEventListener('storage', handleStorage);
    };
  }, [refreshCounts]);

  const handleManualSync = async () => {
    if (!isOnline || isManualTriggering) return;
    setIsManualTriggering(true);
    try {
      if (failedOutboxCount > 0) {
        await retrySigreFailedOutbox();
      } else {
        await flushSigrePendingOutbox();
      }
    } finally {
      setIsManualTriggering(false);
      refreshCounts();
    }
  };

  const isVisible = !isOnline || pendingOutboxCount > 0 || syncProgress.syncing;
  const isCurrentlyDraining = syncProgress.syncing || isManualTriggering;
  const totalCount = Math.max(syncProgress.total, pendingOutboxCount);

  const offlineMessage = 'Modo offline · Guardado localmente';

  const progressText =
    isCurrentlyDraining && totalCount > 0
      ? `A sincronizar... (${syncProgress.synced}/${totalCount})`
      : failedOutboxCount > 0
      ? `${failedOutboxCount} por reenviar`
      : `${pendingOutboxCount} por enviar`;

  return (
    <div
      id="sigre-offline-vault-banner"
      role="status"
      aria-live="polite"
      aria-hidden={!isVisible}
      data-visible={isVisible ? 'true' : 'false'}
      className={`sticky ${stickyOffsetClass} z-40 w-full print:hidden grid transition-[grid-template-rows,opacity] duration-250 ease-out ${
        isVisible
          ? 'grid-rows-[1fr] opacity-100'
          : 'grid-rows-[0fr] opacity-0 pointer-events-none'
      }`}
    >
      <div className="overflow-hidden">
        {isVisible &&
          (!isOnline ? (
            <div className="w-full bg-[#1E2024] border-b border-[#383B42] text-[#FFFFFF] px-3 sm:px-6 py-2 shadow-[0_2px_10px_rgba(30,32,36,0.12)]">
              <div className="max-w-[1400px] mx-auto flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    aria-hidden="true"
                    className="w-2 h-2 rounded-full bg-[#E05A4F] sigre-offline-dot shrink-0"
                  />
                  <p className="text-[12px] sm:text-[13px] font-medium leading-none text-[#FFFFFF] whitespace-nowrap truncate">
                    {offlineMessage}
                  </p>
                </div>
                {pendingOutboxCount > 0 && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-white/10 text-[11px] sm:text-xs font-semibold tabular-nums whitespace-nowrap shrink-0 text-[#FFFFFF]">
                    {pendingOutboxCount} por enviar
                  </span>
                )}
              </div>
            </div>
          ) : (
            <div className="w-full bg-[#FFFFFF] border-b border-[#E8E8ED] text-[#1E2024] px-4 sm:px-6 py-2.5 shadow-[0_2px_10px_rgba(30,32,36,0.06)]">
              <div className="max-w-[1400px] mx-auto flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <SigreIcon
                    name="sync"
                    size={17}
                    className={`shrink-0 text-[#E05A4F] ${isCurrentlyDraining ? 'animate-spin' : ''}`}
                  />
                  <p className="text-xs sm:text-[13px] font-semibold leading-snug text-[#1E2024] tabular-nums truncate">
                    {progressText}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleManualSync}
                  disabled={isCurrentlyDraining}
                  className="px-3.5 py-1.5 rounded-full bg-[#1E2024] hover:bg-[#383B42] text-[#FFFFFF] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {isCurrentlyDraining
                    ? 'A sincronizar...'
                    : failedOutboxCount > 0
                    ? 'Reenviar'
                    : 'Sincronizar'}
                </button>
              </div>
            </div>
          ))}
      </div>
    </div>
  );
};
