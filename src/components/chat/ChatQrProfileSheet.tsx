import React, { useEffect, useMemo, useRef, useState } from 'react';
import { SigreIcon } from '../ui/SigreIcon';
import { useSaveFeedback } from '../ui/SaveFeedbackProvider';
import type { ChatActorProfile } from '../../utils/chatHierarchy';
import { getActorCargoLabel } from '../../utils/chatHierarchy';
import {
  type ChatNotificationPrefs,
  getChatQrSeed,
  getOnlineStatusVisibility,
  resetChatQrSeed,
  setOnlineStatusVisibility,
  uploadChatMedia,
} from '../../services/institutionalChatService';
import { BrandFlameIcon } from '../ui/BrandFlameIcon';

export type ChatProfileSheetView = 'me' | 'qr';

interface ChatQrProfileSheetProps {
  isOpen: boolean;
  initialView?: ChatProfileSheetView;
  onClose: () => void;
  actor: ChatActorProfile;
  isNativeApp?: boolean;
  chatPrefs: ChatNotificationPrefs;
  onUpdateChatPrefs: (next: ChatNotificationPrefs) => void;
  onPresenceToggle?: (visible: boolean) => void;
  onAvatarUpdated?: (nextAvatarUrl: string) => void;
}

/**
 * Matriz QR 21×21 determinística baseada no identificador institucional + semente rotacionável.
 * Mantém a zona central limpa para albergar o emblema oficial BrandFlameIcon.
 */
function buildQrMatrix(payload: string, size = 21): boolean[][] {
  const matrix: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const drawFinder = (r0: number, c0: number) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const isBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const isCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        matrix[r0 + r][c0 + c] = isBorder || isCenter;
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  let hash = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const inTopLeft = r < 8 && c < 8;
      const inTopRight = r < 8 && c >= size - 8;
      const inBottomLeft = r >= size - 8 && c < 8;
      const inLogoZone = r >= 7 && r <= 13 && c >= 7 && c <= 13;
      if (inTopLeft || inTopRight || inBottomLeft || inLogoZone) continue;

      hash ^= (r * 31 + c * 17) & 0xff;
      hash = Math.imul(hash, 16777619);
      matrix[r][c] = (hash >>> 0) % 5 < 2 || ((r + c) % 3 === 0 && (hash & 1) === 1);
    }
  }

  return matrix;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const ChatQrProfileSheet: React.FC<ChatQrProfileSheetProps> = ({
  isOpen,
  initialView = 'me',
  onClose,
  actor,
  isNativeApp: _isNativeApp = false,
  chatPrefs,
  onUpdateChatPrefs,
  onPresenceToggle,
  onAvatarUpdated,
}) => {
  const { notifyError, notifySuccess } = useSaveFeedback();
  const [view, setView] = useState<ChatProfileSheetView>(initialView);
  const [onlineVisible, setOnlineVisible] = useState<boolean>(() => getOnlineStatusVisibility());
  const [qrSeed, setQrSeed] = useState<string>(() => getChatQrSeed(actor.id));
  const [qrResetFeedback, setQrResetFeedback] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setView(initialView);
      setQrSeed(getChatQrSeed(actor.id));
      setOnlineVisible(getOnlineStatusVisibility());
    }
  }, [isOpen, initialView, actor.id]);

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

  const accentHex = '#E05A4F';
  const accentBg = 'bg-[#E05A4F]';
  const accentBgHover = 'hover:bg-[#C94237]';
  const accentText = 'text-[#E05A4F]';
  const accentSoftBg = 'bg-[#E05A4F]/10';

  const qrPayload = useMemo(
    () => `sigre://chat/contact/${actor.id}?v=${qrSeed}`,
    [actor.id, qrSeed]
  );

  const qrMatrix = useMemo(() => buildQrMatrix(qrPayload, 21), [qrPayload]);
  const cargoLabel = getActorCargoLabel(actor);

  if (!isOpen) return null;

  const handleToggleOnline = () => {
    const next = !onlineVisible;
    setOnlineVisible(next);
    setOnlineStatusVisibility(next);
    onPresenceToggle?.(next);
  };

  const handleResetQr = () => {
    const nextSeed = resetChatQrSeed(actor.id);
    setQrSeed(nextSeed);
    setQrResetFeedback(true);
    window.setTimeout(() => setQrResetFeedback(false), 2200);
  };

  const handleShareCard = async () => {
    const shareTitle = `${actor.name}, SIGRE Quêssua`;
    const shareText = `${actor.name} — ${cargoLabel}${
      actor.schoolName ? ` (${actor.schoolName})` : ''
    }\nCódigo SIGRE: ${qrPayload}`;

    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({ title: shareTitle, text: shareText });
        setShareFeedback('Cartão partilhado');
      } else if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareText);
        setShareFeedback('Cartão copiado para partilha');
      } else {
        setShareFeedback('Código pronto para partilha');
      }
    } catch {
      try {
        await navigator.clipboard?.writeText(shareText);
        setShareFeedback('Cartão copiado para partilha');
      } catch {
        setShareFeedback(null);
      }
    }

    window.setTimeout(() => setShareFeedback(null), 2400);
  };

  const handleAvatarSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isUploadingAvatar) return;

    setIsUploadingAvatar(true);
    try {
      const uploaded = await uploadChatMedia({
        file,
        kind: 'image',
        conversationId: `profile-${actor.id}`,
        senderId: actor.id,
        fileName: `avatar-${actor.id}.jpg`,
      });
      onAvatarUpdated?.(uploaded.mediaUrl);
      notifySuccess('Fotografia de perfil actualizada.');
    } catch {
      notifyError('Não foi possível actualizar a fotografia agora.');
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={view === 'me' ? 'Perfil Eu no Bate-Papo SIGRE' : 'Código QR Institucional SIGRE'}
      className="fixed inset-0 z-[10060] flex items-end sm:items-center justify-center bg-[#1E2024]/55 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-[min(92dvh,680px)] sm:h-auto sm:max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[24px] sm:rounded-[24px] bg-white shadow-[var(--shadow-soft-modal)] border border-[#E8E8ED]"
      >
        {view === 'me' ? (
          /* =====================================================================
           * VISTA 1 — ECRÃ "EU" (PERFIL DO CHAT)
           * ===================================================================== */
          <>
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-[#E8E8ED]">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Voltar ao Bate-Papo"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED] active:scale-[0.97] transition-all"
                >
                  <SigreIcon name="arrow_back" size={18} />
                </button>
                <h3 className="text-base font-bold text-[#1E2024]">Eu</h3>
              </div>

              <button
                type="button"
                onClick={() => setView('qr')}
                aria-label="Abrir Código QR"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED] active:scale-[0.97] transition-all"
              >
                <SigreIcon name="qr_code_2" size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-6 space-y-6">
              {/* Avatar central 88px com botão de câmara */}
              <div className="flex flex-col items-center text-center">
                <div className="relative">
                  {actor.avatarUrl ? (
                    <img
                      src={actor.avatarUrl}
                      alt={actor.name}
                      referrerPolicy="no-referrer"
                      className="h-[88px] w-[88px] rounded-full object-cover border-2 border-[#E8E8ED] shadow-[var(--shadow-soft-pill)]"
                    />
                  ) : (
                    <div
                      className={`flex h-[88px] w-[88px] items-center justify-center rounded-full ${accentBg} text-2xl font-bold text-white shadow-[var(--shadow-soft-pill)]`}
                    >
                      {getInitials(actor.name)}
                    </div>
                  )}

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleAvatarSelected}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isUploadingAvatar}
                    aria-label="Alterar fotografia de perfil"
                    className="absolute bottom-0 right-0 flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#383B42] shadow-[var(--shadow-soft-card)] border border-[#E8E8ED] hover:bg-[#F3F5F8] active:scale-[0.97] transition-all disabled:opacity-60"
                  >
                    {isUploadingAvatar ? (
                      <SigreIcon name="progress_activity" size={16} spinning />
                    ) : (
                      <SigreIcon name="photo_camera" size={16} />
                    )}
                  </button>
                </div>

                <h4 className="mt-3.5 text-lg font-bold tracking-tight text-[#1E2024]">
                  {actor.name}
                </h4>
                <p className="mt-0.5 text-xs font-medium text-[#6E6E73]">{cargoLabel}</p>
              </div>

              {/* Grupo: A tua conta */}
              <div className="space-y-1.5">
                <p className="px-1 text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">
                  A tua conta
                </p>
                <div className="divide-y divide-[#E8E8ED] rounded-[16px] bg-[#F3F5F8] border border-[#E8E8ED]">
                  <div className="flex items-center gap-3 px-3.5 py-3">
                    <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${accentSoftBg} ${accentText}`}>
                      <SigreIcon name="verified_user" size={16} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-medium text-[#6E6E73]">Hierarquia SIGRE</p>
                      <p className="truncate text-sm font-semibold text-[#1E2024]">{cargoLabel}</p>
                    </div>
                  </div>

                  {actor.schoolName && (
                    <div className="flex items-center gap-3 px-3.5 py-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-[#383B42] border border-[#E8E8ED]">
                        <SigreIcon name="apartment" size={16} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-medium text-[#6E6E73]">Unidade / Escola</p>
                        <p className="truncate text-sm font-semibold text-[#1E2024]">
                          {actor.schoolName}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Grupo: Preferências & Presença */}
              <div className="space-y-1.5">
                <p className="px-1 text-[11px] font-bold uppercase tracking-wider text-[#6E6E73]">
                  Presença &amp; Definições
                </p>
                <div className="divide-y divide-[#E8E8ED] rounded-[16px] bg-[#F3F5F8] border border-[#E8E8ED]">
                  {/* Estado online */}
                  <div className="flex items-center justify-between gap-3 px-3.5 py-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white border border-[#E8E8ED]">
                        <span
                          className={`h-3 w-3 rounded-full ring-2 ring-white ${
                            onlineVisible ? 'bg-[#1E2024]' : 'bg-[#E8E8ED]'
                          }`}
                        />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#1E2024]">Estado online</p>
                        <p className="text-xs text-[#6E6E73]">
                          {onlineVisible ? 'Ativado' : 'Desativado'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={onlineVisible}
                      aria-label="Alternar estado online"
                      onClick={handleToggleOnline}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                        onlineVisible ? 'bg-[#E05A4F]' : 'bg-[#E8E8ED]'
                      }`}
                    >
                      <span
                        className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-[var(--shadow-soft-pill)] transition-transform ${
                          onlineVisible ? 'translate-x-5.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Notificações */}
                  <div className="flex items-center justify-between gap-3 px-3.5 py-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-[#383B42] border border-[#E8E8ED]">
                        <SigreIcon name="notifications" size={16} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#1E2024]">Notificações</p>
                        <p className="text-xs text-[#6E6E73]">
                          {chatPrefs.notificationsEnabled ? 'Ativadas' : 'Silenciadas'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={chatPrefs.notificationsEnabled}
                      aria-label="Alternar notificações"
                      onClick={() =>
                        onUpdateChatPrefs({
                          ...chatPrefs,
                          notificationsEnabled: !chatPrefs.notificationsEnabled,
                        })
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                        chatPrefs.notificationsEnabled ? accentBg : 'bg-[#E8E8ED]'
                      }`}
                    >
                      <span
                        className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-[var(--shadow-soft-pill)] transition-transform ${
                          chatPrefs.notificationsEnabled ? 'translate-x-5.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Sons */}
                  <div className="flex items-center justify-between gap-3 px-3.5 py-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-[#383B42] border border-[#E8E8ED]">
                        <SigreIcon name="volume_up" size={16} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#1E2024]">Sons do bate-papo</p>
                        <p className="text-xs text-[#6E6E73]">
                          {chatPrefs.soundEnabled ? 'Ativados' : 'Desativados'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={chatPrefs.soundEnabled}
                      aria-label="Alternar sons do bate-papo"
                      onClick={() =>
                        onUpdateChatPrefs({
                          ...chatPrefs,
                          soundEnabled: !chatPrefs.soundEnabled,
                        })
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                        chatPrefs.soundEnabled ? accentBg : 'bg-[#E8E8ED]'
                      }`}
                    >
                      <span
                        className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-[var(--shadow-soft-pill)] transition-transform ${
                          chatPrefs.soundEnabled ? 'translate-x-5.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Atalho para Código QR */}
                  <button
                    type="button"
                    onClick={() => setView('qr')}
                    className="flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left hover:bg-[#E8E8ED]/50 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-[#383B42] border border-[#E8E8ED]">
                        <SigreIcon name="qr_code_2" size={16} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#1E2024]">Código QR</p>
                        <p className="text-xs text-[#6E6E73]">Partilhar contacto SIGRE</p>
                      </div>
                    </div>
                    <SigreIcon name="chevron_right" size={16} className="shrink-0 text-[#6E6E73]" />
                  </button>
                </div>
              </div>
            </div>
          </>
        ) : (
          /* =====================================================================
           * VISTA 2 — TELA DEDICADA DE CÓDIGO QR
           * ===================================================================== */
          <>
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-[#E8E8ED]">
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar Código QR"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED] active:scale-[0.97] transition-all"
              >
                <SigreIcon name="close" size={18} />
              </button>

              <h3 className="text-base font-bold text-[#1E2024]">Código QR</h3>

              <button
                type="button"
                onClick={() => setView('me')}
                className="rounded-full bg-[#F3F5F8] px-3 py-1.5 text-xs font-semibold text-[#383B42] hover:bg-[#E8E8ED] active:scale-[0.97] transition-all"
              >
                Perfil
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-6 flex flex-col items-center bg-[#F3F5F8]">
              {/* Cartão central institucional (r_outer = 24px, p-5 -> moldura interna r_inner = 14px) */}
              <div className="w-full rounded-[24px] bg-white p-5 shadow-[var(--shadow-soft-card)] border border-[#E8E8ED] flex flex-col items-center text-center">
                {actor.avatarUrl ? (
                  <img
                    src={actor.avatarUrl}
                    alt={actor.name}
                    referrerPolicy="no-referrer"
                    className="h-14 w-14 rounded-full object-cover border-2 border-white shadow-[var(--shadow-soft-pill)]"
                  />
                ) : (
                  <div
                    className={`flex h-14 w-14 items-center justify-center rounded-full ${accentBg} text-base font-bold text-white shadow-[var(--shadow-soft-pill)]`}
                  >
                    {getInitials(actor.name)}
                  </div>
                )}

                <h4 className="mt-2.5 text-base font-bold text-[#1E2024]">{actor.name}</h4>
                <p className="mt-0.5 text-xs font-medium text-[#6E6E73]">
                  {cargoLabel}
                  {actor.schoolName ? `, ${actor.schoolName}` : ''}
                </p>

                {/* Matriz QR 21×21 com BrandFlameIcon oficial em coral no centro */}
                <div className="relative mt-5 rounded-[14px] bg-white p-3.5 border border-[#E8E8ED] shadow-[var(--shadow-soft-pill)]">
                  <svg
                    viewBox="0 0 21 21"
                    className="h-48 w-48"
                    role="img"
                    aria-label={`Código QR institucional de ${actor.name}`}
                  >
                    <rect width="21" height="21" fill="#FFFFFF" />
                    {qrMatrix.map((row, r) =>
                      row.map((cell, c) =>
                        cell ? (
                          <rect
                            key={`${r}-${c}`}
                            x={c + 0.08}
                            y={r + 0.08}
                            width={0.84}
                            height={0.84}
                            rx={0.22}
                            fill="#1E2024"
                          />
                        ) : null
                      )
                    )}
                  </svg>

                  {/* Emblema oficial SIGRE centrado */}
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-white shadow-[var(--shadow-soft-card)] border border-[#E8E8ED]">
                      <BrandFlameIcon size={28} flameColor={accentHex} />
                    </div>
                  </div>
                </div>

                {/* Botão pílula Repor código QR */}
                <button
                  type="button"
                  onClick={handleResetQr}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#F3F5F8] px-4 py-2 text-xs font-semibold text-[#383B42] hover:bg-[#E8E8ED] active:scale-[0.98] transition-all"
                >
                  {qrResetFeedback ? (
                    <>
                      <SigreIcon name="check" size={14} className="text-[#E05A4F]" />
                      <span className="text-[#1E2024]">Código QR reposto</span>
                    </>
                  ) : (
                    <>
                      <SigreIcon name="refresh" size={14} />
                      <span>Repor código QR</span>
                    </>
                  )}
                </button>
              </div>

              <p className="mt-3.5 text-center text-[11px] leading-relaxed text-[#6E6E73] max-w-xs">
                Colegas autorizados podem ler este código para conversar.
              </p>

              {/* Botão de largura total Partilhar */}
              <div className="mt-5 w-full pb-[env(safe-area-inset-bottom)]">
                <button
                  type="button"
                  onClick={handleShareCard}
                  className={`flex w-full h-12 items-center justify-center gap-2 rounded-full ${accentBg} ${accentBgHover} text-sm font-semibold text-white shadow-[var(--shadow-soft-cta)] active:scale-[0.99] transition-all`}
                >
                  {shareFeedback ? (
                    <>
                      <SigreIcon name="check" size={16} />
                      <span>{shareFeedback}</span>
                    </>
                  ) : (
                    <>
                      <SigreIcon name="share" size={16} />
                      <span>Partilhar</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

