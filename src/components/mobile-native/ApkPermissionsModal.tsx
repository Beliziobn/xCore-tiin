import React, { useEffect, useState, useCallback } from 'react';
import {
  Bell,
  Camera,
  Mic,
  MapPin,
  FolderOpen,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Settings,
  Loader2,
} from 'lucide-react';
import { NativeBottomSheet } from './NativeBottomSheet';
import { NativeActionButton } from './NativeActionButtons';
import {
  APK_OPEN_PERMISSIONS_MODAL_EVENT,
  APK_PERMISSIONS_UPDATED_EVENT,
  SIGRE_MOBILE_PERMISSIONS,
  getMobilePermissionSnapshot,
  getSavedApkPermissionsPromptVersion,
  markApkPermissionsPromptSeen,
  openDeviceAppSettings,
  parseNativePermissionPayload,
  requestAllMobilePermissions,
  requestSingleMobilePermission,
  shouldShowApkPermissionsPrompt,
  type MobilePermissionKey,
  type MobilePermissionSnapshot,
  type MobilePermissionState,
} from '../../utils/mobilePermissions';
import { dispatchSystemNotification } from '../../utils/systemNotifications';

export interface ApkPermissionsModalProps {
  isApkMode: boolean;
  isExeMode?: boolean;
  isBootSplashVisible?: boolean;
}

function getPermissionIcon(key: MobilePermissionKey) {
  switch (key) {
    case 'notifications':
      return Bell;
    case 'camera':
      return Camera;
    case 'microphone':
      return Mic;
    case 'location':
      return MapPin;
    case 'storage':
      return FolderOpen;
  }
}

function getStateLabel(
  state: MobilePermissionState,
  isDesktop: boolean,
  key: MobilePermissionKey
): {
  label: string;
  className: string;
  isDisabled: boolean;
} {
  if (state === 'granted') {
    return {
      label: 'Activa',
      className: 'bg-[#ECFDF3] text-[#067647]',
      isDisabled: true,
    };
  }
  if (state === 'denied') {
    return {
      label: 'Desactivada',
      className: 'bg-[#FDECEB] text-[#C94237]',
      isDisabled: false,
    };
  }
  if (state === 'unavailable') {
    return {
      label: isDesktop && (key === 'camera' || key === 'microphone') ? 'Não detectado' : 'Opcional',
      className: 'bg-[#F5F5F7] text-[#6E6E73]',
      isDisabled: true,
    };
  }
  return {
    label: 'Por activar',
    className: 'bg-[#F5F5F7] text-[#232529]',
    isDisabled: false,
  };
}

export const ApkPermissionsModal: React.FC<ApkPermissionsModalProps> = ({
  isApkMode,
  isExeMode = false,
  isBootSplashVisible = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<MobilePermissionSnapshot | null>(null);
  const [isRequesting, setIsRequesting] = useState(false);
  const [requestingKey, setRequestingKey] = useState<MobilePermissionKey | null>(null);
  const [settingsHint, setSettingsHint] = useState<string | null>(null);

  const isDesktop = Boolean(isExeMode || !isApkMode);

  const refreshSnapshot = useCallback(async () => {
    const next = await getMobilePermissionSnapshot();
    setSnapshot(next);
    return next;
  }, []);

  // Listen for native Android updates and manual opens from Profile (works on APK, EXE, and Web)
  useEffect(() => {
    const handleNativeUpdate = (ev: Event) => {
      const customEv = ev as CustomEvent;
      const parsed = parseNativePermissionPayload(customEv.detail);
      if (parsed) {
        setSnapshot(parsed);
        if (parsed.allGranted) {
          markApkPermissionsPromptSeen(parsed.promptVersion);
          setIsRequesting(false);
          setRequestingKey(null);
          setSettingsHint(null);
        }
      } else {
        void refreshSnapshot();
      }
    };

    const handleOpenManually = () => {
      setSettingsHint(null);
      setIsOpen(true);
      void refreshSnapshot();
    };

    window.addEventListener(APK_PERMISSIONS_UPDATED_EVENT, handleNativeUpdate);
    window.addEventListener(APK_OPEN_PERMISSIONS_MODAL_EVENT, handleOpenManually);
    return () => {
      window.removeEventListener(APK_PERMISSIONS_UPDATED_EVENT, handleNativeUpdate);
      window.removeEventListener(APK_OPEN_PERMISSIONS_MODAL_EVENT, handleOpenManually);
    };
  }, [refreshSnapshot]);

  // Auto-open on first launch (or on next open for already-installed APKs/EXEs) when permissions aren't enabled yet
  useEffect(() => {
    if ((!isApkMode && !isExeMode) || isBootSplashVisible) return;

    let cancelled = false;
    const savedVersion = getSavedApkPermissionsPromptVersion();

    const initialCheck = async () => {
      const firstSnap = await getMobilePermissionSnapshot();
      if (cancelled) return;
      setSnapshot(firstSnap);

      const waitMs = firstSnap.hasNativePermissionPrompt ? 2200 : 900;
      window.setTimeout(async () => {
        if (cancelled) return;
        const latest = await getMobilePermissionSnapshot();
        if (cancelled) return;
        setSnapshot(latest);

        if (
          shouldShowApkPermissionsPrompt({
            isApkMode,
            isExeMode,
            savedVersion,
            snapshot: latest,
          })
        ) {
          setIsOpen(true);
        } else if (latest.allGranted) {
          markApkPermissionsPromptSeen(latest.promptVersion);
        }
      }, waitMs);
    };

    void initialCheck();
    return () => {
      cancelled = true;
    };
  }, [isApkMode, isExeMode, isBootSplashVisible]);

  const handleClose = () => {
    markApkPermissionsPromptSeen();
    setSettingsHint(null);
    setIsOpen(false);
  };

  const handleRequestAll = async () => {
    setIsRequesting(true);
    setSettingsHint(null);
    try {
      const prevNotif = snapshot?.permissions.notifications;
      const updated = await requestAllMobilePermissions();
      setSnapshot(updated);
      if (prevNotif !== 'granted' && updated.permissions.notifications === 'granted') {
        void dispatchSystemNotification({
          id: 'sigre-notif-enabled-confirm',
          title: 'Notificações activas',
          message: 'Os alertas de novos alunos, pedidos de declaração e homologações aparecerão aqui no topo.',
          type: 'event',
          skipBanner: true,
        });
      }
      if (updated.allGranted) {
        markApkPermissionsPromptSeen(updated.promptVersion);
        setIsOpen(false);
      } else if (!updated.hasNativePermissionPrompt) {
        setSettingsHint(
          isDesktop
            ? 'Algumas permissões podem ser activadas nas Definições do Windows ou do navegador. Câmara e microfone são opcionais neste PC.'
            : 'Se o telefone não pediu alguma permissão, active-a em Definições > Aplicações > SIGRE Quêssua > Permissões ou actualize o APK.'
        );
      }
    } finally {
      window.setTimeout(() => setIsRequesting(false), 400);
    }
  };

  const handleRequestOne = async (key: MobilePermissionKey) => {
    setRequestingKey(key);
    setSettingsHint(null);
    try {
      const prevState = snapshot?.permissions[key];
      const updated = await requestSingleMobilePermission(key);
      setSnapshot(updated);
      if (key === 'notifications' && prevState !== 'granted' && updated.permissions.notifications === 'granted') {
        void dispatchSystemNotification({
          id: 'sigre-notif-enabled-confirm',
          title: 'Notificações activas',
          message: 'Os alertas oficiais do SIGRE passarão a surgir no topo do dispositivo.',
          type: 'event',
          skipBanner: true,
        });
      }
      if (updated.allGranted) {
        markApkPermissionsPromptSeen(updated.promptVersion);
      } else if (key === 'storage' && !updated.hasNativePermissionPrompt && !isDesktop) {
        setSettingsHint(
          'Para activar Ficheiros e fotos permanentemente, abra Definições > Aplicações > SIGRE Quêssua > Permissões no telefone.'
        );
      }
    } finally {
      window.setTimeout(() => setRequestingKey(null), 350);
    }
  };

  const handleOpenSettings = () => {
    const opened = openDeviceAppSettings('notifications');
    if (!opened) {
      setSettingsHint(
        isDesktop
          ? 'Abra as Definições do Windows ou do navegador para activar as notificações e a localização do SIGRE.'
          : 'Abra as Definições do telefone > Aplicações > SIGRE Quêssua > Permissões para activar manualmente.'
      );
    }
  };

  if (!isOpen) return null;

  const missingCount = snapshot
    ? SIGRE_MOBILE_PERMISSIONS.filter((item) => {
        const s = snapshot.permissions[item.key];
        return s !== 'granted' && s !== 'unavailable';
      }).length
    : SIGRE_MOBILE_PERMISSIONS.length;
  const allGranted = missingCount === 0;
  const hasDenied = snapshot
    ? SIGRE_MOBILE_PERMISSIONS.some((item) => snapshot.permissions[item.key] === 'denied')
    : false;

  return (
    <NativeBottomSheet
      isOpen={isOpen}
      onClose={handleClose}
      title="Permissões e notificações"
      maxHeightClass="max-h-[90vh]"
      footer={
        <div className="flex flex-col gap-2 w-full">
          {!allGranted ? (
            <NativeActionButton
              type="button"
              variant="filled"
              onClick={handleRequestAll}
              disabled={isRequesting}
              className="w-full"
            >
              {isRequesting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>A solicitar...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  <span>Activar disponíveis ({missingCount})</span>
                </>
              )}
            </NativeActionButton>
          ) : (
            <NativeActionButton
              type="button"
              variant="filled"
              onClick={handleClose}
              className="w-full"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Concluir</span>
            </NativeActionButton>
          )}

          <div className="flex items-center gap-2 w-full">
            {!allGranted && (snapshot?.canOpenAppSettings || hasDenied || !snapshot?.hasNativePermissionPrompt) && (
              <NativeActionButton
                type="button"
                variant="outlined"
                onClick={handleOpenSettings}
                className="flex-1"
              >
                <Settings className="w-4 h-4" />
                <span>Definições</span>
              </NativeActionButton>
            )}
            <NativeActionButton
              type="button"
              variant="tonal"
              onClick={handleClose}
              className="flex-1"
            >
              {allGranted ? 'Fechar' : 'Agora não'}
            </NativeActionButton>
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        <p className="text-[13px] leading-relaxed text-[#6E6E73]">
          {allGranted
            ? 'As permissões suportadas por este dispositivo estão activas.'
            : isDesktop
            ? 'Active as notificações no topo do computador e as permissões disponíveis. Se o seu PC não tiver câmara ou microfone, pode continuar normalmente.'
            : 'Para receber alertas no topo do telefone e usar reuniões, mapas e transferências sem erros, autorize as permissões abaixo.'}
        </p>

        <div className="flex flex-col gap-2">
          {SIGRE_MOBILE_PERMISSIONS.map((perm) => {
            const Icon = getPermissionIcon(perm.key);
            const state = snapshot?.permissions[perm.key] ?? 'prompt';
            const badge = getStateLabel(state, isDesktop, perm.key);
            const busy = requestingKey === perm.key;
            const desc =
              state === 'unavailable' && isDesktop && (perm.key === 'camera' || perm.key === 'microphone')
                ? 'Dispositivo não encontrado neste computador. Não é obrigatório para usar o SIGRE.'
                : perm.description;

            return (
              <button
                key={perm.key}
                type="button"
                disabled={badge.isDisabled || busy || isRequesting}
                onClick={() => handleRequestOne(perm.key)}
                className="w-full text-left flex items-center gap-3 p-3 rounded-[14px] bg-[#F5F5F7] border border-[#E5E5EA] transition-colors active:bg-[#EBEBF0] disabled:opacity-90 disabled:active:bg-[#F5F5F7]"
              >
                <div className="w-10 h-10 rounded-[12px] bg-[#FFFFFF] border border-[#E5E5EA] flex items-center justify-center shrink-0 text-[#232529]">
                  {busy ? (
                    <Loader2 className="w-4 h-4 animate-spin text-[#E05A4F]" />
                  ) : (
                    <Icon className="w-4 h-4 text-[#E05A4F]" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[14px] font-semibold text-[#232529] truncate">
                      {perm.title}
                    </span>
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                  </div>
                  <p className="text-[12px] leading-snug text-[#6E6E73] mt-0.5">
                    {desc}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        {settingsHint && (
          <div className="flex items-start gap-2.5 p-3 rounded-[12px] bg-[#F5F5F7] border border-[#E5E5EA] text-[12px] leading-snug text-[#232529]">
            <AlertCircle className="w-4 h-4 text-[#E05A4F] shrink-0 mt-0.5" />
            <span>{settingsHint}</span>
          </div>
        )}
      </div>
    </NativeBottomSheet>
  );
};
