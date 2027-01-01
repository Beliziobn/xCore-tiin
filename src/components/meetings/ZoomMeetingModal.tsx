import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useWebRTCMeeting } from '../../hooks/useWebRTCMeeting';
import { playSpeakerTestSound } from '../../utils/meetingAudioUtils';
import type { VideoQualityResolution } from '../../types/meeting';
import { VideoTile } from './VideoTile';
import { SigreCheckbox } from '../ui/SigreCheckbox';
import { SigreIcon } from '../ui/SigreIcon';
import { ConfirmDestructiveAction } from '../ui/SigrePrimitives';
import { useSaveFeedback } from '../ui/SaveFeedbackProvider';
import { NativeBottomSheet, useIsMobileViewport } from '../mobile-native';
import { useVisualViewportKeyboard } from '../../hooks/useVisualViewportKeyboard';
import { useModalStackEntry } from '../../utils/modalStack';
import { triggerHaptic } from '../../utils/haptics';

interface ZoomMeetingModalProps {
  isOpen: boolean;
  onClose: () => void;
  roomId: string;
  roomTitle?: string;
  currentUser: {
    id: string;
    firstName: string;
    lastName: string;
    role: string;
    schoolId?: string;
    schoolName?: string;
  } | null;
  initialVideo?: boolean;
  initialAudio?: boolean;
  isHost?: boolean;
}

function getInitials(text: string): string {
  const parts = text.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

async function copyTextSafely(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below for restricted contexts
  }
  try {
    if (typeof document === 'undefined') return false;
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export const ZoomMeetingModal: React.FC<ZoomMeetingModalProps> = ({
  isOpen,
  onClose,
  roomId,
  roomTitle = 'Reunião SIGRE em Tempo Real',
  currentUser,
  initialVideo = true,
  initialAudio = true,
  isHost = false,
}) => {
  const isMobile = useIsMobileViewport();
  const { isKeyboardOpen, keyboardInset } = useVisualViewportKeyboard();
  const { notifySuccess, notifyError, notifyInfo } = useSaveFeedback();
  const [copiedLink, setCopiedLink] = useState(false);
  const [activeSideDrawer, setActiveSideDrawer] = useState<'participants' | 'chat' | 'settings' | null>(null);
  const [showMobileMoreSheet, setShowMobileMoreSheet] = useState(false);
  const [confirmEndMeetingOpen, setConfirmEndMeetingOpen] = useState(false);
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
  const [pinnedParticipantId, setPinnedParticipantId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'grid' | 'speaker'>('grid');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [participantSearch, setParticipantSearch] = useState('');
  const [dismissPermissionAlert, setDismissPermissionAlert] = useState(false);
  const [speakerTesting, setSpeakerTesting] = useState(false);
  const [showMicQuickMenu, setShowMicQuickMenu] = useState(false);
  const [showCamQuickMenu, setShowCamQuickMenu] = useState(false);

  const chatScrollRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const cleanRoomId = (roomId || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const hasValidUser = Boolean(currentUser?.id && String(currentUser.id).trim().length > 0);

  const normalizedRole = String(currentUser?.role || '').toLowerCase();
  const canManageAsHost =
    isHost ||
    normalizedRole === 'admin' ||
    normalizedRole === 'diretor' ||
    normalizedRole === 'director' ||
    normalizedRole === 'dme';

  const userPayload = {
    id: hasValidUser ? String(currentUser!.id).trim() : '',
    name: currentUser
      ? `${currentUser.firstName} ${currentUser.lastName}`.trim() || 'Utilizador SIGRE'
      : '',
    role: currentUser?.role || 'docente',
    schoolId: currentUser?.schoolId,
    schoolName: currentUser?.schoolName || 'Rede Municipal de Quêssua',
  };

  const {
    connectionError,
    permissionError,
    localStream,
    isAudioMuted,
    isVideoOff,
    isScreenSharing,
    isHandRaised,
    participants,
    remoteStreams,
    speakingParticipants,
    chatMessages,
    durationSeconds,
    isRecording,
    toggleAudio,
    toggleVideo,
    toggleScreenShare,
    toggleHand,
    sendChatMessage,
    hostMuteAll,
    hostEndMeeting,
    toggleRecording,

    // Hardware devices and controls
    audioInputDevices,
    videoInputDevices,
    audioOutputDevices,
    selectedAudioDeviceId,
    selectedVideoDeviceId,
    selectedAudioOutputDeviceId,
    switchAudioDevice,
    switchVideoDevice,
    switchAudioOutputDevice,
    retryMediaPermissions,
    refreshDeviceList,

    // Audio VU Meter & Quality
    audioLevel,
    speakingWhileMuted,
    audioEnhancements,
    toggleAudioEnhancement,

    // Video Quality & Display
    videoQuality,
    changeVideoQuality,
    isMirrored,
    toggleMirrorVideo,
  } = useWebRTCMeeting({
    roomId: cleanRoomId,
    roomTitle,
    user: userPayload,
    initialVideo,
    initialAudio,
    enabled: Boolean(isOpen && cleanRoomId && hasValidUser),
    onKicked: () => {
      onClose();
    },
    onMeetingEnded: () => {
      notifyInfo('A reunião foi encerrada pelo anfitrião.');
      onClose();
    },
    onActionError: (msg) => {
      notifyError(msg);
    },
    onRecordingNotice: (msg) => {
      notifyInfo(msg);
    },
  });

  // Scroll chat to bottom on new message
  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatMessages, activeSideDrawer, isKeyboardOpen]);

  const requestLeaveMeeting = () => {
    triggerHaptic('warning');
    if (participants.length > 0) {
      setConfirmLeaveOpen(true);
    } else {
      onClose();
    }
  };

  const { zIndex: desktopStackZ } = useModalStackEntry({
    isOpen: isOpen && hasValidUser && !isMobile,
    onClose: requestLeaveMeeting,
    closeOnEscape: false,
    baseZIndex: 100,
  });

  // All tiles descriptor list (for real Grid vs Speaker / Pinned stage)
  const allTiles = useMemo(() => {
    const localTile = {
      id: 'local',
      stream: localStream,
      name: userPayload.name,
      role: userPayload.role,
      schoolName: userPayload.schoolName,
      isLocal: true,
      isAudioMuted,
      isVideoOff,
      isSpeaking: Boolean(speakingParticipants['local']),
      isHandRaised,
      isScreenSharing,
    };
    const remoteTiles = participants.map((p) => ({
      id: p.socketId,
      stream: remoteStreams[p.socketId] || null,
      name: p.name,
      role: p.role,
      schoolName: p.schoolName,
      isLocal: false,
      isAudioMuted: p.audioMuted,
      isVideoOff: p.videoOff,
      isSpeaking: Boolean(speakingParticipants[p.socketId]),
      isHandRaised: p.handRaised,
      isScreenSharing: p.isScreenSharing,
    }));
    return [localTile, ...remoteTiles];
  }, [
    localStream,
    userPayload.name,
    userPayload.role,
    userPayload.schoolName,
    isAudioMuted,
    isVideoOff,
    speakingParticipants,
    isHandRaised,
    isScreenSharing,
    participants,
    remoteStreams,
  ]);

  if (!isOpen || !hasValidUser) return null;

  const formatDuration = (totalSeconds: number) => {
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    if (hrs > 0) {
      return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs
        .toString()
        .padStart(2, '0')}`;
    }
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const handleCopyInvite = async () => {
    triggerHaptic('selection');
    const directUrl = `${window.location.origin}/?meet=${cleanRoomId}`;
    const inviteText = `Participe na reunião "${roomTitle}" no SIGRE!\nCódigo da Sala: ${cleanRoomId}\nLigação Directa: ${directUrl}`;
    const ok = await copyTextSafely(inviteText);
    if (ok) {
      setCopiedLink(true);
      triggerHaptic('success');
      notifySuccess('Convite copiado.');
      setTimeout(() => setCopiedLink(false), 2500);
    } else {
      notifyError('Não foi possível copiar o convite automaticamente.');
    }
  };

  const handleCopyDirectLink = async () => {
    triggerHaptic('selection');
    const directUrl = `${window.location.origin}/?meet=${cleanRoomId}`;
    const ok = await copyTextSafely(directUrl);
    if (ok) {
      setCopiedLink(true);
      triggerHaptic('success');
      notifySuccess('Ligação directa copiada.');
      setTimeout(() => setCopiedLink(false), 2500);
    } else {
      notifyError('Não foi possível copiar a ligação automaticamente.');
    }
  };

  const handleSendChat = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!chatInput.trim()) return;
    triggerHaptic('selection');
    sendChatMessage(chatInput);
    setChatInput('');
  };

  const handleHostMuteAll = () => {
    triggerHaptic('warning');
    hostMuteAll();
    notifyInfo('Pedido enviado para silenciar os participantes.');
  };

  const toggleFullscreen = () => {
    triggerHaptic('selection');
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  };

  // Filter participants for drawer
  const filteredParticipants = participants.filter((p) =>
    p.name.toLowerCase().includes(participantSearch.toLowerCase())
  );

  const totalParticipantsCount = allTiles.length;

  // Resolve real Speaker / Pinned stage focus
  const useSpeakerStage = (viewMode === 'speaker' || Boolean(pinnedParticipantId)) && totalParticipantsCount >= 1;
  const focusedTile = useSpeakerStage
    ? allTiles.find((t) => t.id === pinnedParticipantId) ||
      allTiles.find((t) => !t.isLocal && t.isSpeaking) ||
      allTiles.find((t) => t.isSpeaking) ||
      allTiles.find((t) => !t.isLocal) ||
      allTiles[0]
    : null;
  const stripTiles = focusedTile ? allTiles.filter((t) => t.id !== focusedTile.id) : [];

  // Grid sizing logic
  const getGridColsClass = (count: number) => {
    if (count === 1) return 'grid-cols-1 max-w-4xl mx-auto';
    if (count === 2) return 'grid-cols-1 sm:grid-cols-2 max-w-5xl mx-auto';
    if (count <= 4) return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 max-w-6xl mx-auto';
    if (count <= 6) return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';
    return 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4';
  };

  const chatKeyboardBottomOffset = isKeyboardOpen && keyboardInset > 0 ? keyboardInset : 0;

  const meetingBodyAndDrawer = (
    <>
      {/* CONNECTION WARNING STRIP (HONEST OFFLINE / RECONNECTING) */}
      {connectionError && (
        <div
          role="status"
          className="bg-[#1E2024] text-white px-4 py-2 text-xs font-medium flex items-center justify-center gap-2 shrink-0"
        >
          <SigreIcon name="wifi_off" size={14} className="text-[#E05A4F] shrink-0" />
          <span className="truncate">{connectionError}</span>
        </div>
      )}

      {/* NOTIFICATIONS & WARNINGS STRIP */}
      {permissionError && !dismissPermissionAlert && (
        <div className="bg-[#F3F5F8] text-[#1E2024] border-b border-[#E8E8ED] px-4 sm:px-6 py-2.5 text-xs sm:text-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shrink-0">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <SigreIcon name="warning" size={16} className="shrink-0 text-[#E05A4F] mt-0.5 sm:mt-0" />
            <div className="min-w-0">
              <span className="font-semibold block sm:inline mr-1.5">Aviso de Dispositivos:</span>
              <span className="text-[#1E2024]">{permissionError}</span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                retryMediaPermissions();
              }}
              className="bg-[#E05A4F] hover:brightness-95 active:scale-[0.97] text-white px-4 min-h-[44px] h-11 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all"
              title="Tentar activar microfone e câmara novamente"
            >
              <SigreIcon name="refresh" size={14} />
              <span>Tentar novamente</span>
            </button>
            <a
              href={`${window.location.origin}/?meet=${cleanRoomId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="bg-[#FFFFFF] border border-[#E8E8ED] hover:bg-[#E8E8ED] active:scale-[0.97] text-[#1E2024] px-3 sm:px-4 min-h-[44px] h-11 rounded-full text-xs font-semibold flex items-center gap-1.5 no-underline transition-colors"
              title="Abrir a sala em nova aba"
            >
              <SigreIcon name="open_in_new" size={14} />
              <span className="hidden md:inline">Abrir em Nova Aba</span>
            </a>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                setActiveSideDrawer('settings');
              }}
              className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-[#FFFFFF] border border-[#E8E8ED] hover:bg-[#E8E8ED] active:scale-[0.97] text-[#1E2024] flex items-center justify-center cursor-pointer transition-colors"
              title="Abrir configurações de dispositivos"
            >
              <SigreIcon name="tune" size={16} />
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                setDismissPermissionAlert(true);
              }}
              className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-[#FFFFFF] border border-[#E8E8ED] hover:bg-[#E8E8ED] active:scale-[0.97] text-[#1E2024] flex items-center justify-center cursor-pointer transition-colors"
              title="Dispensar aviso"
            >
              <SigreIcon name="close" size={16} />
            </button>
          </div>
        </div>
      )}

      {/* SPEAKING WHILE MUTED FLOATING TOAST */}
      {speakingWhileMuted && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-40 bg-[#1E2024] text-white px-3.5 py-2 rounded-full border border-[#E8E8ED]/20 flex items-center gap-2.5 max-w-[calc(100vw-24px)]">
          <SigreIcon name="mic_off" size={16} className="text-[#E05A4F] shrink-0" />
          <span className="text-xs font-medium truncate">Microfone desligado</span>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              toggleAudio();
            }}
            className="bg-[#E05A4F] hover:brightness-95 active:scale-[0.97] text-white font-semibold text-xs px-3 min-h-[44px] sm:min-h-[34px] rounded-full cursor-pointer transition-all shrink-0"
          >
            Activar
          </button>
        </div>
      )}

      {/* MAIN BODY */}
      <div className="flex-1 flex overflow-hidden relative min-h-0">
        <main className="flex-1 p-3 sm:p-6 flex flex-col justify-center overflow-y-auto max-w-[1240px] mx-auto w-full min-h-0">
          {participants.length === 0 && (
            <div className="mb-4 bg-white ring-1 ring-[#1E2024]/[0.04] rounded-[28px] p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-[var(--shadow-soft-card)]">
              <div className="flex items-start gap-3.5 min-w-0 w-full">
                <div className="w-10 h-10 rounded-full bg-[#E05A4F]/10 text-[#E05A4F] flex items-center justify-center shrink-0">
                  <SigreIcon name="share" size={20} />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm sm:text-base font-semibold text-[#1E2024] mb-0.5">
                    A aguardar participantes
                  </h3>
                  <div className="bg-[#F3F5F8] rounded-[12px] px-3 py-2 text-xs text-[#1E2024] font-mono max-w-xl overflow-hidden text-ellipsis whitespace-nowrap select-all mt-1">
                    {`${window.location.origin}/?meet=${cleanRoomId}`}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyDirectLink}
                className="w-full md:w-auto bg-[#E05A4F] hover:brightness-95 active:scale-[0.97] text-white border-none px-5 min-h-[44px] h-11 rounded-full font-semibold text-xs sm:text-[13px] cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap transition-all shrink-0"
              >
                <SigreIcon name={copiedLink ? 'check' : 'content_copy'} size={16} className="text-white" />
                <span>{copiedLink ? 'Ligação copiada' : 'Copiar ligação'}</span>
              </button>
            </div>
          )}

          {/* REAL SPEAKER / PINNED STAGE vs GRID */}
          {focusedTile ? (
            <div data-meeting-layout="speaker-stage" className="flex flex-col gap-3 flex-1 w-full min-h-0">
              <div className="col-span-full flex-1 min-h-[240px] max-h-[68vh] w-full">
                <VideoTile
                  key={`stage-${focusedTile.id}`}
                  id={focusedTile.id === 'local' ? 'local-user' : focusedTile.id}
                  stream={focusedTile.stream}
                  name={focusedTile.name}
                  role={focusedTile.role}
                  schoolName={focusedTile.schoolName}
                  isLocal={focusedTile.isLocal}
                  isAudioMuted={focusedTile.isAudioMuted}
                  isVideoOff={focusedTile.isVideoOff}
                  isSpeaking={focusedTile.isSpeaking}
                  isHandRaised={focusedTile.isHandRaised}
                  isScreenSharing={focusedTile.isScreenSharing}
                  isPinned={pinnedParticipantId === focusedTile.id}
                  isMirrored={isMirrored}
                  onTogglePin={() =>
                    setPinnedParticipantId((prev) => (prev === focusedTile.id ? null : focusedTile.id))
                  }
                  className="w-full h-full min-h-[240px] aspect-[16/10]"
                />
              </div>

              {stripTiles.length > 0 && (
                <div
                  data-meeting-layout="speaker-strip"
                  className="flex items-center gap-2.5 overflow-x-auto pb-1 shrink-0"
                >
                  {stripTiles.map((tile) => (
                    <VideoTile
                      key={`strip-${tile.id}`}
                      id={tile.id === 'local' ? 'local-user' : tile.id}
                      stream={tile.stream}
                      name={tile.name}
                      role={tile.role}
                      schoolName={tile.schoolName}
                      isLocal={tile.isLocal}
                      isAudioMuted={tile.isAudioMuted}
                      isVideoOff={tile.isVideoOff}
                      isSpeaking={tile.isSpeaking}
                      isHandRaised={tile.isHandRaised}
                      isScreenSharing={tile.isScreenSharing}
                      isPinned={pinnedParticipantId === tile.id}
                      isMirrored={isMirrored}
                      onTogglePin={() =>
                        setPinnedParticipantId((prev) => (prev === tile.id ? null : tile.id))
                      }
                      className="w-[176px] sm:w-[208px] aspect-video shrink-0"
                    />
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div
              data-meeting-layout="grid"
              className={`grid gap-3 sm:gap-4 flex-1 items-center justify-center w-full ${getGridColsClass(
                totalParticipantsCount
              )}`}
            >
              {allTiles.map((tile) => (
                <VideoTile
                  key={tile.id}
                  id={tile.id === 'local' ? 'local-user' : tile.id}
                  stream={tile.stream}
                  name={tile.name}
                  role={tile.role}
                  schoolName={tile.schoolName}
                  isLocal={tile.isLocal}
                  isAudioMuted={tile.isAudioMuted}
                  isVideoOff={tile.isVideoOff}
                  isSpeaking={tile.isSpeaking}
                  isHandRaised={tile.isHandRaised}
                  isScreenSharing={tile.isScreenSharing}
                  isPinned={pinnedParticipantId === tile.id}
                  isMirrored={isMirrored}
                  onTogglePin={() =>
                    setPinnedParticipantId((prev) => (prev === tile.id ? null : tile.id))
                  }
                  className={
                    totalParticipantsCount === 1
                      ? 'aspect-[16/10] max-h-[72vh] w-full max-w-[780px] mx-auto'
                      : 'aspect-video min-h-[190px] sm:min-h-[220px]'
                  }
                />
              ))}
            </div>
          )}
        </main>

        {/* SIDE DRAWER (Keyboard-aware for mobile chat) */}
        {activeSideDrawer && (
          <aside
            className="absolute sm:relative inset-y-0 right-0 w-full max-w-full sm:w-96 sm:max-w-none bg-white border-l border-[#E8E8ED] flex flex-col z-30 shrink-0 text-[#1E2024]"
            style={
              activeSideDrawer === 'chat' && chatKeyboardBottomOffset > 0
                ? { paddingBottom: `${chatKeyboardBottomOffset}px` }
                : undefined
            }
          >
            <div className="h-14 px-4 sm:px-5 border-b border-[#E8E8ED] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                {activeSideDrawer === 'participants' ? (
                  <>
                    <SigreIcon name="groups" size={20} className="text-[#E05A4F]" />
                    <h3 className="font-semibold text-sm text-[#1E2024]">
                      Participantes ({totalParticipantsCount})
                    </h3>
                  </>
                ) : activeSideDrawer === 'chat' ? (
                  <>
                    <SigreIcon name="chat_bubble" size={20} className="text-[#E05A4F]" />
                    <h3 className="font-semibold text-sm text-[#1E2024]">Conversa</h3>
                  </>
                ) : (
                  <>
                    <SigreIcon name="settings" size={20} className="text-[#E05A4F]" />
                    <h3 className="font-semibold text-sm text-[#1E2024]">Ajustes de Áudio & Vídeo</h3>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setActiveSideDrawer(null);
                }}
                aria-label="Fechar painel"
                className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-[#F3F5F8] text-[#1E2024] hover:bg-[#E8E8ED] active:scale-[0.97] flex items-center justify-center transition-colors cursor-pointer"
              >
                <SigreIcon name="close" size={16} />
              </button>
            </div>

            {activeSideDrawer === 'participants' && (
              <div className="flex-1 flex flex-col overflow-hidden p-4">
                <input
                  type="text"
                  placeholder="Pesquisar participante..."
                  value={participantSearch}
                  onChange={(e) => setParticipantSearch(e.target.value)}
                  className="w-full min-h-[44px] h-11 bg-[#F3F5F8] max-md:bg-white border border-transparent max-md:border-[#E8E8ED] focus:border-[#E05A4F] rounded-[12px] px-3.5 text-xs max-md:text-[16px] text-[#1E2024] placeholder-[#6E6E73] mb-3 focus:outline-none focus:bg-white"
                />

                <div className="flex items-center gap-2 mb-3">
                  <button
                    type="button"
                    onClick={handleHostMuteAll}
                    className="flex-1 min-h-[44px] px-3 rounded-full bg-[#E05A4F]/10 hover:bg-[#E05A4F]/15 active:scale-[0.97] text-[#E05A4F] text-xs font-semibold transition-all cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <SigreIcon name="mic_off" size={14} />
                    <span>Silenciar Todos</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyInvite}
                    className="min-h-[44px] px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] active:scale-[0.97] text-[#1E2024] text-xs font-semibold transition-all cursor-pointer"
                    title="Copiar convite"
                  >
                    Convidar
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                  <div className="p-3 rounded-[20px] bg-[#F3F5F8] ring-1 ring-[#1E2024]/[0.04] flex items-center justify-between">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-full bg-[#E05A4F] text-white flex items-center justify-center font-bold text-xs shrink-0">
                        {getInitials(userPayload.name)}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#1E2024] truncate flex items-center gap-1">
                          <span>{userPayload.name}</span>
                          <span className="text-[11px] text-[#6E6E73] font-normal">(Eu)</span>
                        </div>
                        <span className="text-[11px] text-[#6E6E73] block truncate">
                          {userPayload.role}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-[#6E6E73]">
                      {isHandRaised && <SigreIcon name="front_hand" size={16} filled className="text-[#E05A4F] animate-pulse" />}
                      <SigreIcon name={isAudioMuted ? 'mic_off' : 'mic'} size={16} className={isAudioMuted ? 'text-[#E05A4F]' : 'text-[#1E2024]'} />
                      <SigreIcon name={isVideoOff ? 'videocam_off' : 'videocam'} size={16} className={isVideoOff ? 'text-[#E05A4F]' : 'text-[#1E2024]'} />
                    </div>
                  </div>

                  {filteredParticipants.map((p) => (
                    <div
                      key={p.socketId}
                      className="p-3 rounded-[20px] bg-[#F3F5F8] ring-1 ring-[#1E2024]/[0.04] hover:bg-[#F3F5F8]/70 flex items-center justify-between transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-full bg-[#E8E8ED] text-[#1E2024] flex items-center justify-center font-bold text-xs shrink-0">
                          {getInitials(p.name)}
                        </div>
                        <div className="min-w-0">
                          <h4 className="text-xs font-semibold text-[#1E2024] truncate">{p.name}</h4>
                          <span className="text-[11px] text-[#6E6E73] block truncate">
                            {p.role}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 text-[#6E6E73]">
                        {p.handRaised && (
                          <SigreIcon name="front_hand" size={16} filled className="text-[#E05A4F] animate-pulse" />
                        )}
                        <SigreIcon name={p.audioMuted ? 'mic_off' : 'mic'} size={16} className={p.audioMuted ? 'text-[#E05A4F]' : 'text-[#1E2024]'} />
                        <SigreIcon name={p.videoOff ? 'videocam_off' : 'videocam'} size={16} className={p.videoOff ? 'text-[#E05A4F]' : 'text-[#1E2024]'} />
                      </div>
                    </div>
                  ))}
                </div>

                {canManageAsHost && (
                  <div className="pt-3 mt-3 border-t border-[#E8E8ED]">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('warning');
                        setConfirmEndMeetingOpen(true);
                      }}
                      className="w-full min-h-[44px] rounded-full bg-[#FDECEB] hover:bg-[#E05A4F] hover:text-white active:scale-[0.97] text-[#C94237] text-xs font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
                    >
                      <SigreIcon name="call_end" size={16} filled />
                      <span>Encerrar para todos</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {activeSideDrawer === 'chat' && (
              <div className="flex-1 flex flex-col overflow-hidden p-4 min-h-0">
                <div ref={chatScrollRef} className="flex-1 overflow-y-auto space-y-3 pr-1 mb-3 min-h-0">
                  {chatMessages.length === 0 ? (
                    <div className="text-center py-12 text-[#6E6E73] text-xs">
                      Nenhuma mensagem ainda.
                    </div>
                  ) : (
                    chatMessages.map((msg) => {
                      const isMine = msg.senderId === userPayload.id;
                      return (
                        <div
                          key={msg.id}
                          className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                        >
                          <div className="flex items-center gap-1.5 mb-0.5 text-[11px] text-[#6E6E73] px-1">
                            {!isMine && <span className="font-semibold text-[#1E2024]">{msg.senderName}</span>}
                            <span>{msg.timestamp}</span>
                          </div>
                          <div
                            className={`px-3.5 py-2.5 rounded-[20px] text-xs max-w-[85%] leading-relaxed ${
                              isMine
                                ? 'bg-[#E05A4F] text-white rounded-br-[4px]'
                                : 'bg-[#F3F5F8] text-[#1E2024] rounded-bl-[4px]'
                            }`}
                          >
                            {msg.text}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <form onSubmit={handleSendChat} className="flex items-center gap-2 shrink-0">
                  <input
                    type="text"
                    placeholder="Escreva uma mensagem..."
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    className="flex-1 min-h-[44px] h-11 bg-[#F3F5F8] max-md:bg-white border border-transparent max-md:border-[#E8E8ED] focus:border-[#E05A4F] rounded-full max-md:rounded-[12px] px-4 text-xs max-md:text-[16px] text-[#1E2024] placeholder-[#6E6E73] focus:outline-none focus:bg-white"
                  />
                  <button
                    type="submit"
                    disabled={!chatInput.trim()}
                    aria-label="Enviar mensagem"
                    className="min-h-[44px] min-w-[44px] w-11 h-11 rounded-full bg-[#E05A4F] hover:brightness-95 active:scale-[0.97] disabled:opacity-40 text-white flex items-center justify-center transition-all cursor-pointer shrink-0"
                  >
                    <SigreIcon name="send" size={16} />
                  </button>
                </form>
              </div>
            )}

            {activeSideDrawer === 'settings' && (
              <div className="flex-1 p-4 space-y-6 overflow-y-auto text-[#1E2024] text-xs">
                <div className="flex items-center justify-between pb-2.5 border-b border-[#E8E8ED]">
                  <span className="font-semibold text-[#1E2024] text-sm">Dispositivos & Qualidade</span>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      refreshDeviceList();
                    }}
                    className="min-h-[44px] px-3.5 flex items-center gap-1.5 text-[#1E2024] bg-[#F3F5F8] hover:bg-[#E8E8ED] active:scale-[0.97] rounded-full cursor-pointer transition-all font-semibold"
                    title="Procurar novos dispositivos ligados"
                  >
                    <SigreIcon name="refresh" size={14} />
                    <span>Redetectar</span>
                  </button>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="font-semibold text-[#1E2024] flex items-center gap-2 text-xs">
                      <SigreIcon name="mic" size={16} className="text-[#E05A4F]" />
                      <span>Microfone</span>
                    </h4>
                    <span className="text-[11px] font-mono text-[#6E6E73]">
                      {audioLevel > 0 ? `${audioLevel}%` : 'Inactivo'}
                    </span>
                  </div>

                  {audioInputDevices.length > 0 ? (
                    <select
                      value={selectedAudioDeviceId}
                      onChange={(e) => switchAudioDevice(e.target.value)}
                      className="w-full min-h-[44px] h-11 bg-[#F3F5F8] max-md:bg-white border border-transparent max-md:border-[#E8E8ED] focus:border-[#E05A4F] rounded-[12px] px-3 text-xs max-md:text-[16px] text-[#1E2024] focus:outline-none font-medium"
                    >
                      {audioInputDevices.map((d) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="p-3 bg-[#F3F5F8] text-[#6E6E73] rounded-[16px] ring-1 ring-[#1E2024]/[0.04] text-[11.5px]">
                      Nenhum microfone identificado.
                    </div>
                  )}

                  <div className="space-y-1.5 bg-[#F3F5F8] ring-1 ring-[#1E2024]/[0.04] p-3 rounded-[16px]">
                    <div className="flex items-center justify-between text-[11px] text-[#6E6E73]">
                      <span>Captação de voz:</span>
                      <span className={audioLevel > 15 ? 'text-[#1E2024] font-semibold' : 'text-[#6E6E73]'}>
                        {audioLevel > 15 ? 'Voz detectada' : isAudioMuted ? 'Mudo' : 'Silêncio'}
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-[#E8E8ED] rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-75 rounded-full ${
                          audioLevel > 15 ? 'bg-[#E05A4F]' : 'bg-[#6E6E73]/40'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(0, audioLevel))}%` }}
                      />
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    <span className="text-[11.5px] font-semibold text-[#1E2024] block">Áudio melhorado:</span>
                    <SigreCheckbox
                      checked={audioEnhancements.echoCancellation}
                      onChange={() => toggleAudioEnhancement('echoCancellation')}
                      label={<span className="text-xs font-medium">Cancelamento de eco</span>}
                      containerClassName="py-2.5 px-3"
                    />
                    <SigreCheckbox
                      checked={audioEnhancements.noiseSuppression}
                      onChange={() => toggleAudioEnhancement('noiseSuppression')}
                      label={<span className="text-xs font-medium">Supressão de ruído</span>}
                      containerClassName="py-2.5 px-3"
                    />
                    <SigreCheckbox
                      checked={audioEnhancements.autoGainControl}
                      onChange={() => toggleAudioEnhancement('autoGainControl')}
                      label={<span className="text-xs font-medium">Controlo automático de volume</span>}
                      containerClassName="py-2.5 px-3"
                    />
                  </div>
                </div>

                <div className="space-y-3 pt-3 border-t border-[#E8E8ED]">
                  <h4 className="font-semibold text-[#1E2024] flex items-center gap-2 text-xs">
                    <SigreIcon name="volume_up" size={16} className="text-[#E05A4F]" />
                    <span>Saída de áudio</span>
                  </h4>

                  {audioOutputDevices.length > 0 && (
                    <select
                      value={selectedAudioOutputDeviceId}
                      onChange={(e) => switchAudioOutputDevice(e.target.value)}
                      className="w-full min-h-[44px] h-11 bg-[#F3F5F8] max-md:bg-white border border-transparent max-md:border-[#E8E8ED] focus:border-[#E05A4F] rounded-[12px] px-3 text-xs max-md:text-[16px] text-[#1E2024] focus:outline-none font-medium"
                    >
                      {audioOutputDevices.map((d) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      setSpeakerTesting(true);
                      playSpeakerTestSound();
                      setTimeout(() => setSpeakerTesting(false), 2200);
                    }}
                    className="w-full min-h-[44px] h-11 px-4 bg-[#F3F5F8] hover:bg-[#E8E8ED] active:scale-[0.97] text-[#1E2024] rounded-full font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer"
                  >
                    <SigreIcon name="volume_up" size={16} className={speakerTesting ? 'text-[#E05A4F] animate-pulse' : 'text-[#1E2024]'} />
                    <span>{speakerTesting ? 'A reproduzir teste...' : 'Testar saída de som'}</span>
                  </button>
                </div>

                <div className="space-y-3 pt-3 border-t border-[#E8E8ED]">
                  <h4 className="font-semibold text-[#1E2024] flex items-center gap-2 text-xs">
                    <SigreIcon name="videocam" size={16} className="text-[#E05A4F]" />
                    <span>Câmara de vídeo</span>
                  </h4>

                  {videoInputDevices.length > 0 ? (
                    <select
                      value={selectedVideoDeviceId}
                      onChange={(e) => switchVideoDevice(e.target.value)}
                      className="w-full min-h-[44px] h-11 bg-[#F3F5F8] max-md:bg-white border border-transparent max-md:border-[#E8E8ED] focus:border-[#E05A4F] rounded-[12px] px-3 text-xs max-md:text-[16px] text-[#1E2024] focus:outline-none font-medium"
                    >
                      {videoInputDevices.map((d) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="p-3 bg-[#F3F5F8] text-[#6E6E73] rounded-[16px] ring-1 ring-[#1E2024]/[0.04] text-[11.5px]">
                      Nenhuma câmara identificada.
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <span className="text-[11.5px] font-semibold text-[#1E2024] block">Resolução de envio:</span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(['720p', '480p', '360p'] as VideoQualityResolution[]).map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => {
                            triggerHaptic('selection');
                            changeVideoQuality(q);
                          }}
                          className={`min-h-[44px] py-2 px-2 rounded-full font-semibold text-xs transition-all active:scale-[0.97] cursor-pointer ${
                            videoQuality === q
                              ? 'bg-[#E05A4F] text-white'
                              : 'bg-[#F3F5F8] text-[#1E2024] hover:bg-[#E8E8ED]'
                          }`}
                        >
                          {q === '720p' ? '720p' : q === '480p' ? '480p' : '360p'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <SigreCheckbox
                    checked={isMirrored}
                    onChange={() => toggleMirrorVideo()}
                    label={<span className="text-xs font-medium">Espelhar visualização própria</span>}
                    containerClassName="py-2.5 px-3"
                  />
                </div>

                <div className="pt-3 border-t border-[#E8E8ED] space-y-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      retryMediaPermissions();
                    }}
                    className="w-full min-h-[44px] h-11 px-4 bg-[#E05A4F] hover:brightness-95 active:scale-[0.97] text-white rounded-full font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer"
                  >
                    <SigreIcon name="refresh" size={16} />
                    <span>Religar microfone e câmara</span>
                  </button>
                  <a
                    href={`${window.location.origin}/?meet=${cleanRoomId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[44px] h-11 px-4 bg-[#F3F5F8] hover:bg-[#E8E8ED] active:scale-[0.97] text-[#1E2024] rounded-full font-semibold flex items-center justify-center gap-2 transition-all no-underline text-xs"
                  >
                    <SigreIcon name="open_in_new" size={16} className="text-[#1E2024]" />
                    <span>Abrir em nova aba</span>
                  </a>
                </div>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* BOTTOM CONTROLS — SINGLE ROW COMPACT ON < sm (360px), RICH BAR ON sm+ */}
      <footer
        data-meeting-footer="true"
        className="bg-white border-t border-[#E8E8ED] px-3 sm:px-6 py-2.5 sm:py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex items-center justify-between shrink-0 z-30 gap-2 sm:gap-3 relative flex-nowrap"
      >
        {/* Mobile 360px single-row bar: 4×44 + 48 + 4×10 + 2×12 = 288px <= 360px */}
        <div className="flex sm:hidden items-center justify-between w-full gap-2.5">
          <button
            id="btn-zoom-toggle-audio-mobile"
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              toggleAudio();
            }}
            aria-label={isAudioMuted ? 'Activar microfone' : 'Silenciar microfone'}
            className={`min-h-[44px] min-w-[44px] h-11 w-11 shrink-0 rounded-full flex items-center justify-center active:scale-[0.97] transition-all cursor-pointer ${
              isAudioMuted ? 'bg-[#FDECEB] text-[#E05A4F]' : 'bg-[#F3F5F8] text-[#1E2024]'
            }`}
          >
            <SigreIcon name={isAudioMuted ? 'mic_off' : 'mic'} size={20} />
          </button>

          <button
            id="btn-zoom-toggle-video-mobile"
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              toggleVideo();
            }}
            aria-label={isVideoOff ? 'Ligar câmara' : 'Desligar câmara'}
            className={`min-h-[44px] min-w-[44px] h-11 w-11 shrink-0 rounded-full flex items-center justify-center active:scale-[0.97] transition-all cursor-pointer ${
              isVideoOff ? 'bg-[#FDECEB] text-[#E05A4F]' : 'bg-[#F3F5F8] text-[#1E2024]'
            }`}
          >
            <SigreIcon name={isVideoOff ? 'videocam_off' : 'videocam'} size={20} />
          </button>

          <button
            id="btn-zoom-raise-hand-mobile"
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              toggleHand();
            }}
            aria-label={isHandRaised ? 'Abaixar a mão' : 'Levantar a mão'}
            className={`min-h-[44px] min-w-[44px] h-11 w-11 shrink-0 rounded-full flex items-center justify-center active:scale-[0.97] transition-all cursor-pointer ${
              isHandRaised ? 'bg-[#E05A4F] text-white' : 'bg-[#F3F5F8] text-[#1E2024]'
            }`}
          >
            <SigreIcon name="front_hand" size={20} filled={isHandRaised} />
          </button>

          <button
            id="btn-zoom-more-mobile"
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              setShowMobileMoreSheet(true);
            }}
            aria-label="Mais opções e ajustes"
            className={`relative min-h-[44px] min-w-[44px] h-11 w-11 shrink-0 rounded-full flex items-center justify-center active:scale-[0.97] transition-all cursor-pointer ${
              showMobileMoreSheet || activeSideDrawer ? 'bg-[#1E2024] text-white' : 'bg-[#F3F5F8] text-[#1E2024]'
            }`}
          >
            <SigreIcon name="more_horiz" size={20} />
            {(chatMessages.length > 0 || isRecording) && (
              <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-[#E05A4F]" />
            )}
          </button>

          <button
            id="btn-zoom-leave-meeting-mobile"
            type="button"
            onClick={requestLeaveMeeting}
            aria-label="Sair da reunião"
            className="min-h-[44px] min-w-[44px] h-11 w-12 shrink-0 rounded-full bg-[#E05A4F] hover:bg-[#C94237] active:scale-[0.97] text-white flex items-center justify-center shadow-[var(--shadow-soft-cta)] transition-all cursor-pointer"
          >
            <SigreIcon name="call_end" size={20} filled />
          </button>
        </div>

        {/* Desktop / Tablet (sm+) controls */}
        <div className="hidden sm:flex items-center gap-2">
          <div className="relative flex items-center bg-[#F3F5F8] rounded-full ring-1 ring-[#1E2024]/[0.06] p-1">
            <button
              id="btn-zoom-toggle-audio"
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                toggleAudio();
              }}
              className="flex items-center gap-2 bg-transparent border-none cursor-pointer px-2.5 min-h-[44px] rounded-full text-[#1E2024] active:scale-[0.97] transition-all"
              title={isAudioMuted ? 'Activar microfone' : 'Desactivar microfone'}
            >
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center text-sm transition-colors relative ${
                  isAudioMuted ? 'bg-[#E05A4F]/10 text-[#E05A4F]' : 'bg-[#FFFFFF] text-[#1E2024]'
                }`}
              >
                <SigreIcon name={isAudioMuted ? 'mic_off' : 'mic'} size={16} />
                {!isAudioMuted && audioLevel > 15 && (
                  <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#E05A4F] border border-white animate-pulse" />
                )}
              </div>
              <div className="flex flex-col items-start text-left">
                <span className={`text-[11px] font-semibold leading-tight ${isAudioMuted ? 'text-[#E05A4F]' : 'text-[#1E2024]'}`}>
                  {isAudioMuted ? 'Mudo' : 'Microfone'}
                </span>
                <span className="text-[11px] text-[#6E6E73] leading-none">
                  {isAudioMuted ? 'Desactivado' : audioLevel > 15 ? 'A captar' : 'Pronto'}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                setShowMicQuickMenu((prev) => !prev);
                setShowCamQuickMenu(false);
              }}
              aria-label="Opções de microfone"
              className="min-h-[44px] min-w-[44px] w-11 h-11 hover:bg-[#E8E8ED] text-[#6E6E73] rounded-full transition-all active:scale-[0.97] cursor-pointer flex items-center justify-center"
              title="Opções de Microfone"
            >
              <SigreIcon name="keyboard_arrow_up" size={16} />
            </button>

            {showMicQuickMenu && (
              <div className="absolute bottom-full left-0 mb-2 w-72 max-w-[calc(100vw-24px)] bg-white rounded-[20px] border border-[#E8E8ED] p-3 z-50 text-xs shadow-[var(--shadow-soft-modal)]">
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#E8E8ED]">
                  <span className="font-semibold text-[#1E2024] text-xs">Seleccionar Microfone</span>
                  <button
                    type="button"
                    onClick={() => setShowMicQuickMenu(false)}
                    aria-label="Fechar"
                    className="min-h-[44px] min-w-[44px] -mr-2 text-[#6E6E73] hover:text-[#1E2024] active:scale-[0.97] rounded-full flex items-center justify-center cursor-pointer"
                  >
                    <SigreIcon name="close" size={14} />
                  </button>
                </div>
                {audioInputDevices.length > 0 ? (
                  <div className="space-y-1 max-h-44 overflow-y-auto pr-1">
                    {audioInputDevices.map((d) => (
                      <button
                        key={d.deviceId}
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          switchAudioDevice(d.deviceId);
                          setShowMicQuickMenu(false);
                        }}
                        className={`w-full min-h-[44px] text-left px-3 py-1.5 rounded-full flex items-center justify-between text-xs cursor-pointer transition-colors active:scale-[0.97] ${
                          selectedAudioDeviceId === d.deviceId
                            ? 'bg-[#F3F5F8] text-[#1E2024] font-semibold'
                            : 'hover:bg-[#F3F5F8] text-[#1E2024]'
                        }`}
                      >
                        <span className="truncate">{d.label}</span>
                        {selectedAudioDeviceId === d.deviceId && (
                          <SigreIcon name="check_circle" size={14} filled className="text-[#E05A4F] shrink-0 ml-1" />
                        )}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-[#6E6E73] text-[11px] py-1">Nenhum outro microfone detectado.</p>
                )}
                <div className="pt-2 mt-2 border-t border-[#E8E8ED] flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      setShowMicQuickMenu(false);
                      setActiveSideDrawer('settings');
                    }}
                    className="min-h-[44px] px-2 text-[#1E2024] text-[11px] font-semibold flex items-center gap-1 cursor-pointer active:scale-[0.97]"
                  >
                    <SigreIcon name="tune" size={12} />
                    <span>Ajustes</span>
                  </button>
                  <button
                    type="button"
                    onClick={refreshDeviceList}
                    className="min-h-[44px] px-2 text-[#6E6E73] hover:text-[#1E2024] text-[11px] flex items-center gap-1 cursor-pointer active:scale-[0.97]"
                  >
                    <SigreIcon name="refresh" size={12} />
                    <span>Actualizar</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="relative flex items-center bg-[#F3F5F8] rounded-full ring-1 ring-[#1E2024]/[0.06] p-1">
            <button
              id="btn-zoom-toggle-video"
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                toggleVideo();
              }}
              className="flex items-center gap-2 bg-transparent border-none cursor-pointer px-2.5 min-h-[44px] rounded-full text-[#1E2024] active:scale-[0.97] transition-all"
              title={isVideoOff ? 'Ligar câmara' : 'Desligar câmara'}
            >
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center text-sm transition-colors ${
                  isVideoOff ? 'bg-[#E05A4F]/10 text-[#E05A4F]' : 'bg-[#FFFFFF] text-[#1E2024]'
                }`}
              >
                <SigreIcon name={isVideoOff ? 'videocam_off' : 'videocam'} size={16} />
              </div>
              <div className="flex flex-col items-start text-left">
                <span className={`text-[11px] font-semibold leading-tight ${isVideoOff ? 'text-[#E05A4F]' : 'text-[#1E2024]'}`}>
                  {isVideoOff ? 'Sem Vídeo' : 'Câmara'}
                </span>
                <span className="text-[11px] text-[#6E6E73] leading-none">
                  {isVideoOff ? 'Desligada' : videoQuality}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                setShowCamQuickMenu((prev) => !prev);
                setShowMicQuickMenu(false);
              }}
              aria-label="Opções de câmara"
              className="min-h-[44px] min-w-[44px] w-11 h-11 hover:bg-[#E8E8ED] text-[#6E6E73] rounded-full transition-all active:scale-[0.97] cursor-pointer flex items-center justify-center"
              title="Opções de Câmara"
            >
              <SigreIcon name="keyboard_arrow_up" size={16} />
            </button>

            {showCamQuickMenu && (
              <div className="absolute bottom-full left-0 mb-2 w-72 max-w-[calc(100vw-24px)] bg-white rounded-[20px] border border-[#E8E8ED] p-3 z-50 text-xs shadow-[var(--shadow-soft-modal)]">
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#E8E8ED]">
                  <span className="font-semibold text-[#1E2024] text-xs">Seleccionar Câmara</span>
                  <button
                    type="button"
                    onClick={() => setShowCamQuickMenu(false)}
                    aria-label="Fechar"
                    className="min-h-[44px] min-w-[44px] -mr-2 text-[#6E6E73] hover:text-[#1E2024] active:scale-[0.97] rounded-full flex items-center justify-center cursor-pointer"
                  >
                    <SigreIcon name="close" size={14} />
                  </button>
                </div>
                {videoInputDevices.length > 0 ? (
                  <div className="space-y-1 max-h-44 overflow-y-auto pr-1">
                    {videoInputDevices.map((d) => (
                      <button
                        key={d.deviceId}
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          switchVideoDevice(d.deviceId);
                          setShowCamQuickMenu(false);
                        }}
                        className={`w-full min-h-[44px] text-left px-3 py-1.5 rounded-full flex items-center justify-between text-xs cursor-pointer transition-colors active:scale-[0.97] ${
                          selectedVideoDeviceId === d.deviceId
                            ? 'bg-[#F3F5F8] text-[#1E2024] font-semibold'
                            : 'hover:bg-[#F3F5F8] text-[#1E2024]'
                        }`}
                      >
                        <span className="truncate">{d.label}</span>
                        {selectedVideoDeviceId === d.deviceId && (
                          <SigreIcon name="check_circle" size={14} filled className="text-[#E05A4F] shrink-0 ml-1" />
                        )}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-[#6E6E73] text-[11px] py-1">Nenhuma outra câmara detectada.</p>
                )}
                <div className="pt-2 mt-2 border-t border-[#E8E8ED] flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      setShowCamQuickMenu(false);
                      setActiveSideDrawer('settings');
                    }}
                    className="min-h-[44px] px-2 text-[#1E2024] text-[11px] font-semibold flex items-center gap-1 cursor-pointer active:scale-[0.97]"
                  >
                    <SigreIcon name="tune" size={12} />
                    <span>Ajustes</span>
                  </button>
                  <button
                    type="button"
                    onClick={refreshDeviceList}
                    className="min-h-[44px] px-2 text-[#6E6E73] hover:text-[#1E2024] text-[11px] flex items-center gap-1 cursor-pointer active:scale-[0.97]"
                  >
                    <SigreIcon name="refresh" size={12} />
                    <span>Actualizar</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="hidden sm:flex items-center gap-1.5 lg:gap-2 overflow-x-auto py-0.5">
          <button
            id="btn-zoom-share-screen"
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              toggleScreenShare();
            }}
            className="flex flex-col items-center gap-1 bg-transparent border-none cursor-pointer px-2.5 py-1.5 rounded-full text-[#6E6E73] hover:text-[#1E2024] hover:bg-[#F3F5F8] active:scale-[0.97] transition-all min-w-[56px] min-h-[44px]"
            title={isScreenSharing ? 'Parar partilha de ecrã' : 'Apresentar ecrã'}
          >
            <div className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${isScreenSharing ? 'bg-[#E05A4F] text-white' : 'bg-[#F3F5F8] text-[#1E2024]'}`}>
              <SigreIcon name="present_to_all" size={16} />
            </div>
            <span className={`text-[11px] font-medium leading-none ${isScreenSharing ? 'text-[#E05A4F] font-semibold' : 'text-[#6E6E73]'}`}>
              {isScreenSharing ? 'A Partilhar' : 'Ecrã'}
            </span>
          </button>

          <button
            id="btn-zoom-raise-hand"
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              toggleHand();
            }}
            className="flex flex-col items-center gap-1 bg-transparent border-none cursor-pointer px-2.5 py-1.5 rounded-full text-[#6E6E73] hover:text-[#1E2024] hover:bg-[#F3F5F8] active:scale-[0.97] transition-all min-w-[56px] min-h-[44px]"
            title={isHandRaised ? 'Abaixar a mão' : 'Levantar a mão'}
          >
            <div className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${isHandRaised ? 'bg-[#E05A4F]/15 text-[#E05A4F]' : 'bg-[#F3F5F8] text-[#1E2024]'}`}>
              <SigreIcon name="front_hand" size={16} filled={isHandRaised} className={isHandRaised ? 'text-[#E05A4F]' : ''} />
            </div>
            <span className={`text-[11px] font-medium leading-none ${isHandRaised ? 'text-[#E05A4F] font-semibold' : 'text-[#6E6E73]'}`}>
              {isHandRaised ? 'Levantada' : 'Mão'}
            </span>
          </button>

          <button
            id="btn-zoom-participants"
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              setActiveSideDrawer((prev) => (prev === 'participants' ? null : 'participants'));
            }}
            className="relative flex flex-col items-center gap-1 bg-transparent border-none cursor-pointer px-2.5 py-1.5 rounded-full text-[#6E6E73] hover:text-[#1E2024] hover:bg-[#F3F5F8] active:scale-[0.97] transition-all min-w-[56px] min-h-[44px]"
            title="Lista de participantes"
          >
            <div className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${activeSideDrawer === 'participants' ? 'bg-[#E05A4F]/15 text-[#E05A4F]' : 'bg-[#F3F5F8] text-[#1E2024]'}`}>
              <SigreIcon name="groups" size={16} />
            </div>
            <span className={`text-[11px] font-medium leading-none ${activeSideDrawer === 'participants' ? 'text-[#E05A4F] font-semibold' : 'text-[#6E6E73]'}`}>
              Membros
            </span>
            <span className="absolute top-1 right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#1E2024] text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
              {totalParticipantsCount}
            </span>
          </button>

          <button
            id="btn-zoom-chat"
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              setActiveSideDrawer((prev) => (prev === 'chat' ? null : 'chat'));
            }}
            className="relative flex flex-col items-center gap-1 bg-transparent border-none cursor-pointer px-2.5 py-1.5 rounded-full text-[#6E6E73] hover:text-[#1E2024] hover:bg-[#F3F5F8] active:scale-[0.97] transition-all min-w-[56px] min-h-[44px]"
            title="Conversa da reunião"
          >
            <div className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${activeSideDrawer === 'chat' ? 'bg-[#E05A4F]/15 text-[#E05A4F]' : 'bg-[#F3F5F8] text-[#1E2024]'}`}>
              <SigreIcon name="chat_bubble" size={16} />
            </div>
            <span className={`text-[11px] font-medium leading-none ${activeSideDrawer === 'chat' ? 'text-[#E05A4F] font-semibold' : 'text-[#6E6E73]'}`}>
              Conversa
            </span>
            {chatMessages.length > 0 && (
              <span className="absolute top-1 right-3 w-2 h-2 rounded-full bg-[#E05A4F]" />
            )}
          </button>

          <button
            id="btn-zoom-record"
            type="button"
            onClick={() => {
              triggerHaptic(isRecording ? 'warning' : 'selection');
              toggleRecording();
            }}
            className="hidden md:flex flex-col items-center gap-1 bg-transparent border-none cursor-pointer px-2.5 py-1.5 rounded-full text-[#6E6E73] hover:text-[#1E2024] hover:bg-[#F3F5F8] active:scale-[0.97] transition-all min-w-[56px] min-h-[44px]"
            title="Gravação local do seu áudio/vídeo"
          >
            <div className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${isRecording ? 'bg-[#E05A4F]/15 text-[#E05A4F]' : 'bg-[#F3F5F8] text-[#1E2024]'}`}>
              <SigreIcon name="radio_button_checked" size={16} filled={isRecording} className={isRecording ? 'text-[#E05A4F]' : ''} />
            </div>
            <span className={`text-[11px] font-medium leading-none ${isRecording ? 'text-[#E05A4F] font-semibold' : 'text-[#6E6E73]'}`}>
              {isRecording ? 'Gravação local' : 'Gravar local'}
            </span>
          </button>

          <button
            id="btn-zoom-settings"
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              setActiveSideDrawer((prev) => (prev === 'settings' ? null : 'settings'));
            }}
            className="flex flex-col items-center gap-1 bg-transparent border-none cursor-pointer px-2.5 py-1.5 rounded-full text-[#6E6E73] hover:text-[#1E2024] hover:bg-[#F3F5F8] active:scale-[0.97] transition-all min-w-[56px] min-h-[44px]"
            title="Ajustes de Áudio & Vídeo"
          >
            <div className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${activeSideDrawer === 'settings' ? 'bg-[#E05A4F]/15 text-[#E05A4F]' : 'bg-[#F3F5F8] text-[#1E2024]'}`}>
              <SigreIcon name="settings" size={16} />
            </div>
            <span className={`text-[11px] font-medium leading-none ${activeSideDrawer === 'settings' ? 'text-[#E05A4F] font-semibold' : 'text-[#6E6E73]'}`}>
              Ajustes
            </span>
          </button>
        </div>

        <div className="hidden sm:flex items-center gap-2">
          {canManageAsHost && (
            <button
              id="btn-zoom-end-all"
              type="button"
              onClick={() => {
                triggerHaptic('warning');
                setConfirmEndMeetingOpen(true);
              }}
              className="hidden lg:inline-flex items-center gap-1.5 px-4 min-h-[44px] h-11 rounded-full bg-[#FDECEB] text-[#C94237] hover:bg-[#E05A4F] hover:text-white active:scale-[0.97] text-xs font-semibold cursor-pointer transition-all whitespace-nowrap"
              title="Encerrar reunião para todos"
            >
              <SigreIcon name="cancel" size={15} />
              <span>Encerrar para todos</span>
            </button>
          )}
          <button
            id="btn-zoom-leave-meeting"
            type="button"
            onClick={requestLeaveMeeting}
            className="bg-[#E05A4F] hover:bg-[#C94237] text-white border-none px-5 min-h-[44px] h-11 rounded-full font-semibold text-xs sm:text-[13px] cursor-pointer flex items-center gap-2 transition-all active:scale-[0.97] whitespace-nowrap shadow-[var(--shadow-soft-cta)]"
            title="Sair da Reunião"
          >
            <SigreIcon name="call_end" size={16} filled />
            <span>Sair</span>
          </button>
        </div>
      </footer>

      {/* Mobile More Actions / Device Sheet (w-full max-w-[calc(100vw-24px)]) */}
      <NativeBottomSheet
        id="zoom-mobile-more-sheet"
        isOpen={showMobileMoreSheet}
        onClose={() => setShowMobileMoreSheet(false)}
        zIndexClass="z-[120]"
        title="Opções da reunião"
        subtitle={isRecording ? 'Gravação local do seu áudio/vídeo activa' : `Duração: ${formatDuration(durationSeconds)}`}
        bodyClassName="p-4 space-y-2.5 bg-white"
      >
        <div className="grid grid-cols-2 gap-2.5 w-full max-w-[calc(100vw-24px)] mx-auto">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              setShowMobileMoreSheet(false);
              setActiveSideDrawer('participants');
            }}
            className="min-h-[48px] px-3 rounded-[16px] bg-[#F3F5F8] text-[#1E2024] text-xs font-semibold flex items-center gap-2 active:scale-[0.97] cursor-pointer"
          >
            <SigreIcon name="groups" size={18} />
            <span>Membros ({totalParticipantsCount})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              setShowMobileMoreSheet(false);
              setActiveSideDrawer('chat');
            }}
            className="min-h-[48px] px-3 rounded-[16px] bg-[#F3F5F8] text-[#1E2024] text-xs font-semibold flex items-center gap-2 active:scale-[0.97] cursor-pointer"
          >
            <SigreIcon name="chat_bubble" size={18} />
            <span>Conversa {chatMessages.length > 0 ? `(${chatMessages.length})` : ''}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              setViewMode((prev) => (prev === 'grid' ? 'speaker' : 'grid'));
              setShowMobileMoreSheet(false);
            }}
            className="min-h-[48px] px-3 rounded-[16px] bg-[#F3F5F8] text-[#1E2024] text-xs font-semibold flex items-center gap-2 active:scale-[0.97] cursor-pointer"
          >
            <SigreIcon name={viewMode === 'grid' ? 'person' : 'grid_view'} size={18} />
            <span>{viewMode === 'grid' ? 'Modo Orador' : 'Modo Grelha'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              toggleScreenShare();
              setShowMobileMoreSheet(false);
            }}
            className={`min-h-[48px] px-3 rounded-[16px] text-xs font-semibold flex items-center gap-2 active:scale-[0.97] cursor-pointer ${
              isScreenSharing ? 'bg-[#E05A4F] text-white' : 'bg-[#F3F5F8] text-[#1E2024]'
            }`}
          >
            <SigreIcon name="present_to_all" size={18} />
            <span>{isScreenSharing ? 'Parar ecrã' : 'Partilhar ecrã'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              setShowMobileMoreSheet(false);
              setActiveSideDrawer('settings');
            }}
            className="min-h-[48px] px-3 rounded-[16px] bg-[#F3F5F8] text-[#1E2024] text-xs font-semibold flex items-center gap-2 active:scale-[0.97] cursor-pointer"
          >
            <SigreIcon name="settings" size={18} />
            <span>Ajustes & Câmara</span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(isRecording ? 'warning' : 'selection');
              toggleRecording();
              setShowMobileMoreSheet(false);
            }}
            className={`min-h-[48px] px-3 rounded-[16px] text-xs font-semibold flex items-center gap-2 active:scale-[0.97] cursor-pointer ${
              isRecording ? 'bg-[#FDECEB] text-[#E05A4F]' : 'bg-[#F3F5F8] text-[#1E2024]'
            }`}
          >
            <SigreIcon name="radio_button_checked" size={18} filled={isRecording} />
            <span>{isRecording ? 'Parar local' : 'Gravar local'}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            void handleCopyInvite();
            setShowMobileMoreSheet(false);
          }}
          className="w-full min-h-[44px] rounded-full bg-[#F3F5F8] text-[#1E2024] text-xs font-semibold flex items-center justify-center gap-2 active:scale-[0.97] cursor-pointer"
        >
          <SigreIcon name="content_copy" size={16} />
          <span>Copiar convite da sala</span>
        </button>

        {canManageAsHost && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic('warning');
              setShowMobileMoreSheet(false);
              setConfirmEndMeetingOpen(true);
            }}
            className="w-full min-h-[44px] rounded-full bg-[#FDECEB] text-[#C94237] text-xs font-semibold flex items-center justify-center gap-2 active:scale-[0.97] cursor-pointer"
          >
            <SigreIcon name="call_end" size={16} filled />
            <span>Encerrar para todos</span>
          </button>
        )}
      </NativeBottomSheet>

      {/* Proportional confirmation: leave room with active participants */}
      <ConfirmDestructiveAction
        isOpen={confirmLeaveOpen}
        zIndexClass="z-[140]"
        onClose={() => setConfirmLeaveOpen(false)}
        onConfirm={() => {
          onClose();
        }}
        title="Sair da reunião?"
        description={`Existem outros ${participants.length} participante(s) na sala. Deseja sair agora?`}
        confirmLabel="Sair agora"
        cancelLabel="Continuar na sala"
        busyLabel="A sair..."
        confirmIcon="call_end"
      />

      {/* Host confirmation: end meeting for everyone */}
      <ConfirmDestructiveAction
        isOpen={confirmEndMeetingOpen}
        zIndexClass="z-[140]"
        onClose={() => setConfirmEndMeetingOpen(false)}
        onConfirm={async () => {
          const ok = await hostEndMeeting();
          if (ok) {
            triggerHaptic('success');
            notifySuccess('Reunião encerrada para todos.');
            onClose();
          }
        }}
        title="Encerrar para todos?"
        description="Esta acção termina imediatamente a sala para todos os participantes ligados."
        confirmLabel="Encerrar reunião"
        cancelLabel="Cancelar"
        busyLabel="A encerrar..."
        confirmIcon="cancel"
      />
    </>
  );

  if (isMobile) {
    return (
      <NativeBottomSheet
        id="zoom-meeting-modal-container"
        isOpen={isOpen}
        onClose={requestLeaveMeeting}
        zIndexClass="z-[100]"
        closeOnBackdrop={false}
        title={roomTitle}
        subtitle={`Ligação directa · ${formatDuration(durationSeconds)}${isRecording ? ' · Gravação local' : ''}`}
        headerRight={
          <button
            type="button"
            onClick={handleCopyInvite}
            className="min-h-[44px] px-3.5 rounded-full bg-[#F3F5F8] text-[#1E2024] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer active:scale-[0.97]"
            title="Copiar convite"
          >
            <SigreIcon name={copiedLink ? 'check' : 'content_copy'} size={14} />
            <span>{copiedLink ? 'Copiado' : 'Convite'}</span>
          </button>
        }
        bodyClassName="flex-1 flex flex-col min-h-0 overflow-hidden p-0 bg-[#F3F5F8] relative"
      >
        {meetingBodyAndDrawer}
      </NativeBottomSheet>
    );
  }

  const desktopModalNode = (
    <div
      ref={containerRef}
      id="zoom-meeting-modal-container"
      data-modal-shell="true"
      data-no-sheet="true"
      role="dialog"
      aria-modal="true"
      aria-label={roomTitle}
      className="fixed inset-0 z-[100] bg-[#F3F5F8] text-[#1E2024] flex flex-col select-none overflow-hidden font-sans"
      style={{ zIndex: desktopStackZ }}
    >
      {/* TOP HEADER */}
      <header className="bg-white border-b border-[#E8E8ED] px-4 sm:px-6 py-2.5 flex items-center justify-between shrink-0 z-30 gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-full bg-[#E05A4F]/10 text-[#E05A4F] flex items-center justify-center font-bold text-xs shrink-0">
            {getInitials(userPayload.name)}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-semibold text-[#1E2024] truncate">
                {roomTitle}
              </h1>
              <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#F3F5F8] text-[#1E2024] text-[11px] font-semibold">
                <span className="w-1.5 h-1.5 rounded-full bg-[#E05A4F] animate-pulse" />
                <span>Ligação directa</span>
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs text-[#6E6E73] mt-0.5">
              <button
                type="button"
                onClick={handleCopyInvite}
                className="hover:text-[#1E2024] underline cursor-pointer transition-colors inline-flex items-center gap-1"
                title="Copiar convite da reunião"
              >
                {copiedLink ? (
                  <span className="text-[#1E2024] font-semibold inline-flex items-center gap-1">
                    <SigreIcon name="check" size={12} /> Copiado!
                  </span>
                ) : (
                  <span>Copiar Convite</span>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Center: Timer & Local Recording notice */}
        <div className="hidden md:flex items-center gap-3">
          <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#F3F5F8] text-xs font-medium text-[#1E2024] tabular-nums">
            <span>Duração: {formatDuration(durationSeconds)}</span>
          </div>

          {isRecording && (
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#E05A4F]/10 text-[#E05A4F] text-xs font-semibold animate-pulse">
              <SigreIcon name="fiber_manual_record" size={10} filled className="text-[#E05A4F]" />
              <span>Gravação local do seu áudio/vídeo</span>
            </div>
          )}
        </div>

        {/* Right: Layout Toggle & Fullscreen */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:flex items-center gap-1 bg-[#F3F5F8] p-1 rounded-full">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                setViewMode('grid');
                setPinnedParticipantId(null);
              }}
              aria-pressed={viewMode === 'grid' && !pinnedParticipantId}
              className={`min-w-[44px] min-h-[44px] w-11 h-11 rounded-full flex items-center justify-center transition-all active:scale-[0.97] cursor-pointer ${
                viewMode === 'grid' && !pinnedParticipantId
                  ? 'bg-white text-[#1E2024] border border-[#E8E8ED]'
                  : 'text-[#6E6E73] hover:text-[#1E2024]'
              }`}
              title="Visualização em Grelha"
            >
              <SigreIcon name="grid_view" size={16} />
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                setViewMode('speaker');
              }}
              aria-pressed={useSpeakerStage}
              className={`min-w-[44px] min-h-[44px] w-11 h-11 rounded-full flex items-center justify-center transition-all active:scale-[0.97] cursor-pointer ${
                useSpeakerStage
                  ? 'bg-white text-[#1E2024] border border-[#E8E8ED]'
                  : 'text-[#6E6E73] hover:text-[#1E2024]'
              }`}
              title="Visualização em Orador"
            >
              <SigreIcon name="person" size={16} />
            </button>
          </div>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="min-w-[44px] min-h-[44px] w-11 h-11 bg-[#F3F5F8] rounded-full flex items-center justify-center text-[#1E2024] hover:bg-[#E8E8ED] active:scale-[0.97] transition-all cursor-pointer"
            title={isFullscreen ? 'Sair do ecrã inteiro' : 'Ecrã inteiro'}
          >
            <SigreIcon name={isFullscreen ? 'close_fullscreen' : 'open_in_full'} size={16} />
          </button>
        </div>
      </header>

      {meetingBodyAndDrawer}
    </div>
  );

  return typeof document !== 'undefined' && document.body
    ? createPortal(desktopModalNode, document.body)
    : desktopModalNode;
};
