import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  Monitor,
  Hand,
  Users,
  MessageSquare,
  PhoneOff,
  Copy,
  Check,
  Maximize2,
  Minimize2,
  Grid,
  UserCheck,
  ShieldAlert,
  Send,
  Volume2,
  Settings,
  Circle,
  X,
  Share2,
  AlertTriangle,
  ChevronUp,
  RefreshCw,
  ExternalLink,
  Sliders,
  CheckCircle2,
} from 'lucide-react';
import { useWebRTCMeeting } from '../../hooks/useWebRTCMeeting';
import { playSpeakerTestSound } from '../../utils/meetingAudioUtils';
import type { VideoQualityResolution } from '../../types/meeting';
import { VideoTile } from './VideoTile';
import { SigreCheckbox } from '../ui/SigreCheckbox';
import { NativeBottomSheet, useIsMobileViewport } from '../mobile-native';
import { useModalStackEntry } from '../../utils/modalStack';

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
    schoolName?: string;
  } | null;
  initialVideo?: boolean;
  initialAudio?: boolean;
}

export const ZoomMeetingModal: React.FC<ZoomMeetingModalProps> = ({
  isOpen,
  onClose,
  roomId,
  roomTitle = 'Reunião Sigre em Tempo Real',
  currentUser,
  initialVideo = true,
  initialAudio = true,
}) => {
  const isMobile = useIsMobileViewport();
  const [copiedLink, setCopiedLink] = useState(false);
  const [activeSideDrawer, setActiveSideDrawer] = useState<'participants' | 'chat' | 'settings' | null>(null);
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

  const userPayload = {
    id: currentUser?.id || `user_${Math.random().toString(36).substring(2, 9)}`,
    name: currentUser
      ? `${currentUser.firstName} ${currentUser.lastName}`.trim()
      : 'Convidado Sigre',
    role: currentUser?.role || 'docente',
    schoolName: currentUser?.schoolName || 'Escola Sigre Malanje',
  };

  const {
    socketId,
    isConnected,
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
    enabled: Boolean(isOpen && cleanRoomId),
    onKicked: () => {
      onClose();
    },
    onMeetingEnded: () => {
      onClose();
    },
  });

  // Scroll chat to bottom on new message
  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatMessages, activeSideDrawer]);

  const { zIndex: desktopStackZ } = useModalStackEntry({
    isOpen: isOpen && !isMobile,
    onClose,
    closeOnEscape: false,
    baseZIndex: 100,
  });

  if (!isOpen) return null;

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

  const handleCopyInvite = () => {
    const directUrl = `${window.location.origin}/?meet=${cleanRoomId}`;
    const inviteText = `Participe na reunião "${roomTitle}" no SIGE Sigre!\nCódigo da Sala: ${cleanRoomId}\nLigação Directa: ${directUrl}`;
    navigator.clipboard.writeText(inviteText);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const handleCopyDirectLink = () => {
    const directUrl = `${window.location.origin}/?meet=${cleanRoomId}`;
    navigator.clipboard.writeText(directUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const handleSendChat = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!chatInput.trim()) return;
    sendChatMessage(chatInput);
    setChatInput('');
  };

  const toggleFullscreen = () => {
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

  const totalParticipantsCount = participants.length + 1; // remote + local

  // Grid sizing logic
  const getGridColsClass = (count: number) => {
    if (count === 1) return 'grid-cols-1 max-w-4xl mx-auto';
    if (count === 2) return 'grid-cols-1 sm:grid-cols-2 max-w-5xl mx-auto';
    if (count <= 4) return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 max-w-6xl mx-auto';
    if (count <= 6) return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';
    return 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4';
  };

  const meetingBodyAndDrawer = (
    <>
      {/* NOTIFICATIONS & WARNINGS STRIP */}
      {permissionError && !dismissPermissionAlert && (
        <div className="bg-[#F3F5F8] text-[#1F1F1F] border-b border-[#E1E3E8] px-4 sm:px-6 py-2.5 text-xs sm:text-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shrink-0">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0 text-[#E05A4F] mt-0.5 sm:mt-0" />
            <div className="min-w-0">
              <span className="font-semibold block sm:inline mr-1.5">Aviso de Dispositivos:</span>
              <span className="text-[#1F1F1F]">{permissionError}</span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
            <button
              type="button"
              onClick={retryMediaPermissions}
              className="bg-[#E05A4F] hover:brightness-95 text-white px-4 min-h-[44px] h-11 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all"
              title="Tentar activar microfone e câmara novamente"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Autorizar / Tentar de Novo</span>
            </button>
            <a
              href={`${window.location.origin}/?meet=${cleanRoomId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[#1F1F1F] px-4 min-h-[44px] h-11 rounded-full text-xs font-semibold flex items-center gap-1.5 no-underline transition-colors"
              title="Abrir a sala em nova aba para contornar bloqueios"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Abrir em Nova Aba</span>
            </a>
            <button
              type="button"
              onClick={() => setActiveSideDrawer('settings')}
              className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[#1F1F1F] flex items-center justify-center cursor-pointer transition-colors"
              title="Abrir configurações de dispositivos"
            >
              <Sliders className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setDismissPermissionAlert(true)}
              className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[#1F1F1F] flex items-center justify-center cursor-pointer transition-colors"
              title="Dispensar aviso"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* SPEAKING WHILE MUTED FLOATING TOAST */}
      {speakingWhileMuted && (
        <div className="absolute top-18 left-1/2 -translate-x-1/2 z-40 bg-[#1F1F1F] text-white px-4 py-2 rounded-full border border-[#E1E3E8]/20 flex items-center gap-3 animate-in fade-in slide-in-from-top-2 duration-150">
          <MicOff className="w-4 h-4 text-[#E05A4F] shrink-0" />
          <span className="text-xs font-medium">O seu microfone está desligado. Está a falar?</span>
          <button
            type="button"
            onClick={toggleAudio}
            className="bg-[#E05A4F] hover:brightness-95 text-white font-semibold text-xs px-3 py-1 rounded-full cursor-pointer transition-all"
          >
            Activar Microfone
          </button>
        </div>
      )}



      {/* MAIN BODY */}
      <div className="flex-1 flex overflow-hidden relative">
        <main className="flex-1 p-4 sm:p-6 flex flex-col justify-center overflow-y-auto max-w-[1240px] mx-auto w-full">
          {participants.length === 0 && (
            <div className="mb-5 bg-white ring-1 ring-[#1F1F1F]/[0.04] rounded-[28px] p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-[0_2px_12px_rgba(35,37,41,0.04)] animate-in fade-in">
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-full bg-[#E05A4F]/10 text-[#E05A4F] flex items-center justify-center shrink-0">
                  <Share2 className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-semibold text-[#1F1F1F] mb-0.5">
                    A aguardar participantes nesta sala
                  </h3>
                  <p className="text-xs sm:text-sm text-[#5F6368] mb-2 leading-relaxed">
                    Já está ligado! Partilhe a ligação directa com os participantes convidados para entrarem automaticamente.
                  </p>
                  <div className="bg-[#F3F5F8] rounded-[14px] px-3.5 py-2 text-xs text-[#1F1F1F] font-mono max-w-xl overflow-hidden text-ellipsis whitespace-nowrap select-all">
                    {`${window.location.origin}/?meet=${cleanRoomId}`}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyDirectLink}
                className="w-full md:w-auto bg-[#E05A4F] hover:brightness-95 text-white border-none px-5 min-h-[44px] h-11 rounded-full font-semibold text-xs sm:text-[13px] cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap transition-all"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-4 h-4 text-white" />
                    <span>Ligação Copiada!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>Copiar Ligação Directa</span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* GRID OF VIDEOS */}
          <div
            className={`grid gap-4 flex-1 items-center justify-center w-full ${getGridColsClass(
              totalParticipantsCount
            )}`}
          >
            {/* LOCAL USER TILE */}
            <VideoTile
              id="local-user"
              stream={localStream}
              name={userPayload.name}
              role={userPayload.role}
              schoolName={userPayload.schoolName}
              isLocal={true}
              isAudioMuted={isAudioMuted}
              isVideoOff={isVideoOff}
              isSpeaking={speakingParticipants['local']}
              isHandRaised={isHandRaised}
              isScreenSharing={isScreenSharing}
              isPinned={pinnedParticipantId === 'local'}
              isMirrored={isMirrored}
              onTogglePin={() =>
                setPinnedParticipantId((prev) => (prev === 'local' ? null : 'local'))
              }
              className={totalParticipantsCount === 1 ? 'aspect-[16/10] max-h-[72vh] w-full max-w-[780px] mx-auto' : 'aspect-video min-h-[220px]'}
            />

            {/* REMOTE PARTICIPANTS TILES */}
            {participants.map((participant) => {
              const remoteStream = remoteStreams[participant.socketId] || null;
              const isSpeaking = speakingParticipants[participant.socketId];

              return (
                <VideoTile
                  key={participant.socketId}
                  id={participant.socketId}
                  stream={remoteStream}
                  name={participant.name}
                  role={participant.role}
                  schoolName={participant.schoolName}
                  isLocal={false}
                  isAudioMuted={participant.audioMuted}
                  isVideoOff={participant.videoOff}
                  isSpeaking={isSpeaking}
                  isHandRaised={participant.handRaised}
                  isScreenSharing={participant.isScreenSharing}
                  isPinned={pinnedParticipantId === participant.socketId}
                  onTogglePin={() =>
                    setPinnedParticipantId((prev) =>
                      prev === participant.socketId ? null : participant.socketId
                    )
                  }
                  className="aspect-video min-h-[220px]"
                />
              );
            })}
          </div>
        </main>

        {/* SIDE DRAWER */}
        {activeSideDrawer && (
          <aside className="absolute sm:relative inset-y-0 right-0 w-full max-w-full sm:w-96 sm:max-w-none bg-white border-l border-[#E1E3E8] flex flex-col z-30 shrink-0 text-[#1F1F1F] animate-in slide-in-from-right-5 duration-200">
            <div className="h-14 px-5 border-b border-[#E1E3E8] flex items-center justify-between">
              <div className="flex items-center gap-2">
                {activeSideDrawer === 'participants' ? (
                  <>
                    <Users className="w-5 h-5 text-[#E05A4F]" />
                    <h3 className="font-semibold text-sm text-[#1F1F1F]">
                      Participantes ({totalParticipantsCount})
                    </h3>
                  </>
                ) : activeSideDrawer === 'chat' ? (
                  <>
                    <MessageSquare className="w-5 h-5 text-[#E05A4F]" />
                    <h3 className="font-semibold text-sm text-[#1F1F1F]">Conversa da Reunião</h3>
                  </>
                ) : (
                  <>
                    <Settings className="w-5 h-5 text-[#E05A4F]" />
                    <h3 className="font-semibold text-sm text-[#1F1F1F]">Ajustes de Áudio & Vídeo</h3>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => setActiveSideDrawer(null)}
                className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-[#F3F5F8] text-[#1F1F1F] hover:bg-[#E1E3E8] flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {activeSideDrawer === 'participants' && (
              <div className="flex-1 flex flex-col overflow-hidden p-4">
                <input
                  type="text"
                  placeholder="Pesquisar participante..."
                  value={participantSearch}
                  onChange={(e) => setParticipantSearch(e.target.value)}
                  className="w-full h-10 max-md:min-h-[48px] bg-[#F3F5F8] max-md:bg-white border border-transparent max-md:border-[#C4C7C5] focus:border-[#E05A4F] max-md:focus:border-2 max-md:focus:border-[#E05A4F] rounded-[14px] max-md:rounded-[10px] px-3.5 text-xs max-md:text-[16px] text-[#1F1F1F] placeholder-[#5F6368] mb-3 focus:outline-none focus:bg-white"
                />

                <div className="flex items-center gap-2 mb-3">
                  <button
                    type="button"
                    onClick={hostMuteAll}
                    className="flex-1 h-9 px-3 rounded-full bg-[#E05A4F]/10 hover:bg-[#E05A4F]/15 text-[#E05A4F] text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <MicOff className="w-3.5 h-3.5" />
                    <span>Silenciar Todos</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyInvite}
                    className="h-9 px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[#1F1F1F] text-xs font-semibold transition-colors cursor-pointer"
                    title="Copiar convite"
                  >
                    Convidar
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                  <div className="p-3 rounded-[20px] bg-[#F3F5F8] ring-1 ring-[#1F1F1F]/[0.04] flex items-center justify-between">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-full bg-[#E05A4F] text-white flex items-center justify-center font-bold text-xs shrink-0">
                        {userPayload.name.charAt(0)}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#1F1F1F] truncate flex items-center gap-1">
                          <span>{userPayload.name}</span>
                          <span className="text-[11px] text-[#5F6368] font-normal">(Eu)</span>
                        </div>
                        <span className="text-[11px] text-[#5F6368] block truncate">
                          {userPayload.role}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-[#5F6368]">
                      {isHandRaised && <Hand className="w-4 h-4 text-[#E05A4F] fill-[#E05A4F] animate-bounce" />}
                      {isAudioMuted ? (
                        <MicOff className="w-4 h-4 text-[#E05A4F]" />
                      ) : (
                        <Mic className="w-4 h-4 text-[#1F1F1F]" />
                      )}
                      {isVideoOff ? (
                        <VideoOff className="w-4 h-4 text-[#E05A4F]" />
                      ) : (
                        <Video className="w-4 h-4 text-[#1F1F1F]" />
                      )}
                    </div>
                  </div>

                  {filteredParticipants.map((p) => (
                    <div
                      key={p.socketId}
                      className="p-3 rounded-[20px] bg-[#F3F5F8] ring-1 ring-[#1F1F1F]/[0.04] hover:bg-[#F3F5F8]/70 flex items-center justify-between transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-full bg-[#F3F5F8] text-[#1F1F1F] flex items-center justify-center font-bold text-xs shrink-0">
                          {p.name.charAt(0)}
                        </div>
                        <div className="min-w-0">
                          <h4 className="text-xs font-semibold text-[#1F1F1F] truncate">{p.name}</h4>
                          <span className="text-[11px] text-[#5F6368] block truncate">
                            {p.role}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 text-[#5F6368]">
                        {p.handRaised && (
                          <Hand className="w-4 h-4 text-[#E05A4F] fill-[#E05A4F] animate-bounce" />
                        )}
                        {p.audioMuted ? (
                          <MicOff className="w-4 h-4 text-[#E05A4F]" />
                        ) : (
                          <Mic className="w-4 h-4 text-[#1F1F1F]" />
                        )}
                        {p.videoOff ? (
                          <VideoOff className="w-4 h-4 text-[#E05A4F]" />
                        ) : (
                          <Video className="w-4 h-4 text-[#1F1F1F]" />
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeSideDrawer === 'chat' && (
              <div className="flex-1 flex flex-col overflow-hidden p-4">
                <div ref={chatScrollRef} className="flex-1 overflow-y-auto space-y-3 pr-1 mb-3">
                  {chatMessages.length === 0 ? (
                    <div className="text-center py-12 text-[#5F6368] text-xs">
                      Nenhuma mensagem enviada nesta reunião ainda.
                    </div>
                  ) : (
                    chatMessages.map((msg) => {
                      const isMine = msg.senderId === userPayload.id;
                      return (
                        <div
                          key={msg.id}
                          className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                        >
                          <div className="flex items-center gap-1.5 mb-0.5 text-[11px] text-[#5F6368] px-1">
                            {!isMine && <span className="font-semibold text-[#1F1F1F]">{msg.senderName}</span>}
                            <span>{msg.timestamp}</span>
                          </div>
                          <div
                            className={`px-3.5 py-2.5 rounded-[20px] text-xs max-w-[85%] leading-relaxed ${
                              isMine
                                ? 'bg-[#E05A4F] text-white rounded-br-[4px]'
                                : 'bg-[#F3F5F8] text-[#1F1F1F] rounded-bl-[4px]'
                            }`}
                          >
                            {msg.text}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <form onSubmit={handleSendChat} className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="Escreva uma mensagem para todos..."
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    className="flex-1 h-10 max-md:min-h-[48px] bg-[#F3F5F8] max-md:bg-white border border-transparent max-md:border-[#C4C7C5] focus:border-[#E05A4F] max-md:focus:border-2 max-md:focus:border-[#E05A4F] rounded-full max-md:rounded-[10px] px-4 text-xs max-md:text-[16px] text-[#1F1F1F] placeholder-[#5F6368] focus:outline-none focus:bg-white"
                  />
                  <button
                    type="submit"
                    disabled={!chatInput.trim()}
                    className="w-10 h-10 rounded-full bg-[#E05A4F] hover:brightness-95 disabled:opacity-40 text-white flex items-center justify-center transition-all cursor-pointer shrink-0"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </div>
            )}

            {activeSideDrawer === 'settings' && (
              <div className="flex-1 p-4 space-y-6 overflow-y-auto text-[#1F1F1F] text-xs">
                <div className="flex items-center justify-between pb-2.5 border-b border-[#E1E3E8]">
                  <span className="font-semibold text-[#1F1F1F] text-sm">Dispositivos & Qualidade</span>
                  <button
                    type="button"
                    onClick={refreshDeviceList}
                    className="flex items-center gap-1.5 text-[#1F1F1F] bg-[#F3F5F8] hover:bg-[#E1E3E8] px-3 py-1 rounded-full cursor-pointer transition-colors font-semibold"
                    title="Procurar novos dispositivos ligados"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Redetectar</span>
                  </button>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="font-semibold text-[#1F1F1F] flex items-center gap-2 text-xs">
                      <Mic className="w-4 h-4 text-[#E05A4F]" />
                      <span>Microfone (Entrada de Áudio)</span>
                    </h4>
                    <span className="text-[11px] font-mono text-[#5F6368]">
                      {audioLevel > 0 ? `${audioLevel}%` : 'Inactivo'}
                    </span>
                  </div>

                  {audioInputDevices.length > 0 ? (
                    <select
                      value={selectedAudioDeviceId}
                      onChange={(e) => switchAudioDevice(e.target.value)}
                      className="w-full h-10 max-md:min-h-[48px] bg-[#F3F5F8] max-md:bg-white border border-transparent max-md:border-[#C4C7C5] focus:border-[#E05A4F] max-md:focus:border-2 max-md:focus:border-[#E05A4F] rounded-[14px] max-md:rounded-[10px] px-3 text-xs max-md:text-[16px] text-[#1F1F1F] focus:outline-none font-medium"
                    >
                      {audioInputDevices.map((d) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="p-3 bg-[#F3F5F8] text-[#5F6368] rounded-[20px] ring-1 ring-[#1F1F1F]/[0.04] text-[11.5px]">
                      Nenhum microfone identificado. Ligue um microfone ou autorize no navegador.
                    </div>
                  )}

                  <div className="space-y-1.5 bg-[#F3F5F8] ring-1 ring-[#1F1F1F]/[0.04] p-3 rounded-[20px]">
                    <div className="flex items-center justify-between text-[11px] text-[#5F6368]">
                      <span>Nível de captação de voz:</span>
                      <span className={audioLevel > 15 ? 'text-[#1F1F1F] font-semibold' : 'text-[#5F6368]'}>
                        {audioLevel > 15 ? 'Voz Detectada' : isAudioMuted ? 'Mudo' : 'Silêncio'}
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-[#E1E3E8] rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-75 rounded-full ${
                          audioLevel > 15 ? 'bg-[#E05A4F]' : 'bg-[#5F6368]/40'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(0, audioLevel))}%` }}
                      />
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    <span className="text-[11.5px] font-semibold text-[#1F1F1F] block">Melhorias de Áudio WebRTC:</span>
                    <SigreCheckbox
                      checked={audioEnhancements.echoCancellation}
                      onChange={() => toggleAudioEnhancement('echoCancellation')}
                      label={<span className="text-xs font-medium">Cancelamento de Eco Acústico</span>}
                      containerClassName="py-2.5 px-3"
                    />
                    <SigreCheckbox
                      checked={audioEnhancements.noiseSuppression}
                      onChange={() => toggleAudioEnhancement('noiseSuppression')}
                      label={<span className="text-xs font-medium">Supressão de Ruído de Fundo</span>}
                      containerClassName="py-2.5 px-3"
                    />
                    <SigreCheckbox
                      checked={audioEnhancements.autoGainControl}
                      onChange={() => toggleAudioEnhancement('autoGainControl')}
                      label={<span className="text-xs font-medium">Controlo Automático de Ganho (Volume)</span>}
                      containerClassName="py-2.5 px-3"
                    />
                  </div>
                </div>

                <div className="space-y-3 pt-3 border-t border-[#E1E3E8]">
                  <h4 className="font-semibold text-[#1F1F1F] flex items-center gap-2 text-xs">
                    <Volume2 className="w-4 h-4 text-[#E05A4F]" />
                    <span>Altifalantes / Auscultadores (Saída)</span>
                  </h4>

                  {audioOutputDevices.length > 0 && (
                    <select
                      value={selectedAudioOutputDeviceId}
                      onChange={(e) => switchAudioOutputDevice(e.target.value)}
                      className="w-full h-10 max-md:min-h-[48px] bg-[#F3F5F8] max-md:bg-white border border-transparent max-md:border-[#C4C7C5] focus:border-[#E05A4F] max-md:focus:border-2 max-md:focus:border-[#E05A4F] rounded-[14px] max-md:rounded-[10px] px-3 text-xs max-md:text-[16px] text-[#1F1F1F] focus:outline-none font-medium"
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
                      setSpeakerTesting(true);
                      playSpeakerTestSound();
                      setTimeout(() => setSpeakerTesting(false), 2200);
                    }}
                    className="w-full h-10 px-4 bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[#1F1F1F] rounded-full font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Volume2 className={`w-4 h-4 ${speakerTesting ? 'text-[#E05A4F] animate-pulse' : 'text-[#1F1F1F]'}`} />
                    <span>{speakerTesting ? 'A reproduzir melodia de teste...' : 'Testar Saída de Som'}</span>
                  </button>
                </div>

                <div className="space-y-3 pt-3 border-t border-[#E1E3E8]">
                  <h4 className="font-semibold text-[#1F1F1F] flex items-center gap-2 text-xs">
                    <Video className="w-4 h-4 text-[#E05A4F]" />
                    <span>Câmara de Vídeo</span>
                  </h4>

                  {videoInputDevices.length > 0 ? (
                    <select
                      value={selectedVideoDeviceId}
                      onChange={(e) => switchVideoDevice(e.target.value)}
                      className="w-full h-10 max-md:min-h-[48px] bg-[#F3F5F8] max-md:bg-white border border-transparent max-md:border-[#C4C7C5] focus:border-[#E05A4F] max-md:focus:border-2 max-md:focus:border-[#E05A4F] rounded-[14px] max-md:rounded-[10px] px-3 text-xs max-md:text-[16px] text-[#1F1F1F] focus:outline-none font-medium"
                    >
                      {videoInputDevices.map((d) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="p-3 bg-[#F3F5F8] text-[#5F6368] rounded-[20px] ring-1 ring-[#1F1F1F]/[0.04] text-[11.5px]">
                      Nenhuma câmara identificada. Ligue uma câmara ou autorize no navegador.
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <span className="text-[11.5px] font-semibold text-[#1F1F1F] block">Qualidade / Resolução de Envio:</span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(['720p', '480p', '360p'] as VideoQualityResolution[]).map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => changeVideoQuality(q)}
                          className={`py-2 px-2 rounded-full font-semibold text-xs transition-colors cursor-pointer ${
                            videoQuality === q
                              ? 'bg-[#E05A4F] text-white'
                              : 'bg-[#F3F5F8] text-[#1F1F1F] hover:bg-[#E1E3E8]'
                          }`}
                        >
                          {q === '720p' ? 'HD (720p)' : q === '480p' ? 'Médio (480p)' : 'Leve (360p)'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <SigreCheckbox
                    checked={isMirrored}
                    onChange={() => toggleMirrorVideo()}
                    label={<span className="text-xs font-medium">Espelhar a minha visualização própria</span>}
                    containerClassName="py-2.5 px-3"
                  />
                </div>

                <div className="pt-3 border-t border-[#E1E3E8] space-y-2.5">
                  <h4 className="font-semibold text-[#1F1F1F] flex items-center gap-2 text-xs">
                    <ShieldAlert className="w-4 h-4 text-[#E05A4F]" />
                    <span>Diagnóstico e Resolução</span>
                  </h4>
                  <button
                    type="button"
                    onClick={retryMediaPermissions}
                    className="w-full h-10 px-4 bg-[#E05A4F] hover:brightness-95 text-white rounded-full font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>Religar Microfone e Câmara</span>
                  </button>
                  <a
                    href={`${window.location.origin}/?meet=${cleanRoomId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full h-10 px-4 bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[#1F1F1F] rounded-full font-semibold flex items-center justify-center gap-2 transition-colors no-underline text-xs"
                  >
                    <ExternalLink className="w-4 h-4 text-[#1F1F1F]" />
                    <span>Abrir Sala em Nova Aba</span>
                  </a>
                </div>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* BOTTOM CONTROLS */}
      <footer className="bg-white border-t border-[#E1E3E8] px-4 sm:px-6 py-3 flex items-center justify-between shrink-0 z-30 flex-wrap sm:flex-nowrap gap-3 relative">
        <div className="flex items-center gap-2">
          <div className="relative flex items-center bg-[#F3F5F8] rounded-full ring-1 ring-[#1F1F1F]/[0.06] p-1">
            <button
              id="btn-zoom-toggle-audio"
              type="button"
              onClick={toggleAudio}
              className="flex items-center gap-2 bg-transparent border-none cursor-pointer px-2.5 py-1 rounded-full text-[#1F1F1F] hover:text-[#1F1F1F] transition-all"
              title={isAudioMuted ? 'Activar microfone' : 'Desactivar microfone'}
            >
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center text-sm transition-colors relative ${
                  isAudioMuted
                    ? 'bg-[#E05A4F]/10 text-[#E05A4F]'
                    : 'bg-[#F3F5F8] text-[#1F1F1F]'
                }`}
              >
                {isAudioMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                {!isAudioMuted && audioLevel > 15 && (
                  <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#E05A4F] border border-white animate-pulse" />
                )}
              </div>
              <div className="flex flex-col items-start text-left">
                <span className={`text-[11px] font-semibold leading-tight ${isAudioMuted ? 'text-[#E05A4F]' : 'text-[#1F1F1F]'}`}>
                  {isAudioMuted ? 'Mudo' : 'Microfone'}
                </span>
                <span className="text-[11px] text-[#5F6368] leading-none">
                  {isAudioMuted ? 'Desactivado' : audioLevel > 15 ? 'A captar som' : 'Pronto'}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowMicQuickMenu((prev) => !prev);
                setShowCamQuickMenu(false);
              }}
              className="p-1.5 hover:bg-[#F3F5F8] text-[#5F6368] rounded-full transition-colors cursor-pointer"
              title="Opções de Microfone"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>

            {showMicQuickMenu && (
              <div className="absolute bottom-full left-0 mb-2 w-72 bg-white rounded-[20px] border border-[#E1E3E8] p-3 z-50 text-xs animate-in fade-in slide-in-from-bottom-2">
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#E1E3E8]">
                  <span className="font-semibold text-[#1F1F1F] text-xs">Seleccionar Microfone</span>
                  <button
                    type="button"
                    onClick={() => setShowMicQuickMenu(false)}
                    className="text-[#5F6368] hover:text-[#1F1F1F] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {audioInputDevices.length > 0 ? (
                  <div className="space-y-1 max-h-44 overflow-y-auto pr-1">
                    {audioInputDevices.map((d) => (
                      <button
                        key={d.deviceId}
                        type="button"
                        onClick={() => {
                          switchAudioDevice(d.deviceId);
                          setShowMicQuickMenu(false);
                        }}
                        className={`w-full text-left px-3 py-1.5 rounded-full flex items-center justify-between text-xs cursor-pointer transition-colors ${
                          selectedAudioDeviceId === d.deviceId
                            ? 'bg-[#F3F5F8] text-[#1F1F1F] font-semibold'
                            : 'hover:bg-[#F3F5F8] text-[#1F1F1F]'
                        }`}
                      >
                        <span className="truncate">{d.label}</span>
                        {selectedAudioDeviceId === d.deviceId && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#E05A4F] shrink-0 ml-1" />
                        )}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-[#5F6368] text-[11px] py-1">Nenhum outro microfone detectado.</p>
                )}
                <div className="pt-2 mt-2 border-t border-[#E1E3E8] flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      setShowMicQuickMenu(false);
                      setActiveSideDrawer('settings');
                    }}
                    className="text-[#1F1F1F] text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Sliders className="w-3 h-3" />
                    <span>Ajustes avançados</span>
                  </button>
                  <button
                    type="button"
                    onClick={refreshDeviceList}
                    className="text-[#5F6368] hover:text-[#1F1F1F] text-[11px] flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Actualizar</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="relative flex items-center bg-[#F3F5F8] rounded-full ring-1 ring-[#1F1F1F]/[0.06] p-1">
            <button
              id="btn-zoom-toggle-video"
              type="button"
              onClick={toggleVideo}
              className="flex items-center gap-2 bg-transparent border-none cursor-pointer px-2.5 py-1 rounded-full text-[#1F1F1F] hover:text-[#1F1F1F] transition-all"
              title={isVideoOff ? 'Ligar câmara' : 'Desligar câmara'}
            >
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center text-sm transition-colors ${
                  isVideoOff
                    ? 'bg-[#E05A4F]/10 text-[#E05A4F]'
                    : 'bg-[#F3F5F8] text-[#1F1F1F]'
                }`}
              >
                {isVideoOff ? <VideoOff className="w-4 h-4" /> : <Video className="w-4 h-4" />}
              </div>
              <div className="flex flex-col items-start text-left">
                <span className={`text-[11px] font-semibold leading-tight ${isVideoOff ? 'text-[#E05A4F]' : 'text-[#1F1F1F]'}`}>
                  {isVideoOff ? 'Sem Vídeo' : 'Câmara'}
                </span>
                <span className="text-[11px] text-[#5F6368] leading-none">
                  {isVideoOff ? 'Desligada' : videoQuality}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowCamQuickMenu((prev) => !prev);
                setShowMicQuickMenu(false);
              }}
              className="p-1.5 hover:bg-[#F3F5F8] text-[#5F6368] rounded-full transition-colors cursor-pointer"
              title="Opções de Câmara"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>

            {showCamQuickMenu && (
              <div className="absolute bottom-full left-0 mb-2 w-72 bg-white rounded-[20px] border border-[#E1E3E8] p-3 z-50 text-xs animate-in fade-in slide-in-from-bottom-2">
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#E1E3E8]">
                  <span className="font-semibold text-[#1F1F1F] text-xs">Seleccionar Câmara</span>
                  <button
                    type="button"
                    onClick={() => setShowCamQuickMenu(false)}
                    className="text-[#5F6368] hover:text-[#1F1F1F] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {videoInputDevices.length > 0 ? (
                  <div className="space-y-1 max-h-44 overflow-y-auto pr-1">
                    {videoInputDevices.map((d) => (
                      <button
                        key={d.deviceId}
                        type="button"
                        onClick={() => {
                          switchVideoDevice(d.deviceId);
                          setShowCamQuickMenu(false);
                        }}
                        className={`w-full text-left px-3 py-1.5 rounded-full flex items-center justify-between text-xs cursor-pointer transition-colors ${
                          selectedVideoDeviceId === d.deviceId
                            ? 'bg-[#F3F5F8] text-[#1F1F1F] font-semibold'
                            : 'hover:bg-[#F3F5F8] text-[#1F1F1F]'
                        }`}
                      >
                        <span className="truncate">{d.label}</span>
                        {selectedVideoDeviceId === d.deviceId && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#E05A4F] shrink-0 ml-1" />
                        )}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-[#5F6368] text-[11px] py-1">Nenhuma outra câmara detectada.</p>
                )}
                <div className="pt-2 mt-2 border-t border-[#E1E3E8] flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      setShowCamQuickMenu(false);
                      setActiveSideDrawer('settings');
                    }}
                    className="text-[#1F1F1F] text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Sliders className="w-3 h-3" />
                    <span>Ajustes avançados</span>
                  </button>
                  <button
                    type="button"
                    onClick={refreshDeviceList}
                    className="text-[#5F6368] hover:text-[#1F1F1F] text-[11px] flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Actualizar</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 sm:gap-2 overflow-x-auto py-1">
          <button
            id="btn-zoom-share-screen"
            type="button"
            onClick={toggleScreenShare}
            className="flex flex-col items-center gap-1 bg-transparent border-none cursor-pointer p-1.5 sm:px-2.5 sm:py-2 rounded-full text-[#5F6368] hover:text-[#1F1F1F] hover:bg-[#F3F5F8] transition-all min-w-[56px]"
            title={isScreenSharing ? 'Parar partilha de ecrã' : 'Apresentar ecrã'}
          >
            <div
              className={`w-9 h-9 rounded-full flex items-center justify-center text-sm transition-colors ${
                isScreenSharing
                  ? 'bg-[#E05A4F] text-white'
                  : 'bg-[#F3F5F8] text-[#1F1F1F]'
              }`}
            >
              <Monitor className="w-4 h-4" />
            </div>
            <span className={`text-[11px] font-medium leading-none ${isScreenSharing ? 'text-[#E05A4F] font-semibold' : 'text-[#5F6368]'}`}>
              {isScreenSharing ? 'A Partilhar' : 'Ecrã'}
            </span>
          </button>

          <button
            id="btn-zoom-raise-hand"
            type="button"
            onClick={toggleHand}
            className="flex flex-col items-center gap-1 bg-transparent border-none cursor-pointer p-1.5 sm:px-2.5 sm:py-2 rounded-full text-[#5F6368] hover:text-[#1F1F1F] hover:bg-[#F3F5F8] transition-all min-w-[56px]"
            title={isHandRaised ? 'Abaixar a mão' : 'Levantar a mão'}
          >
            <div
              className={`w-9 h-9 rounded-full flex items-center justify-center text-sm transition-colors ${
                isHandRaised
                  ? 'bg-[#E05A4F]/15 text-[#E05A4F]'
                  : 'bg-[#F3F5F8] text-[#1F1F1F]'
              }`}
            >
              <Hand className={`w-4 h-4 ${isHandRaised ? 'fill-[#E05A4F] text-[#E05A4F]' : ''}`} />
            </div>
            <span className={`text-[11px] font-medium leading-none ${isHandRaised ? 'text-[#E05A4F] font-semibold' : 'text-[#5F6368]'}`}>
              {isHandRaised ? 'Levantada' : 'Mão'}
            </span>
          </button>

          <button
            id="btn-zoom-participants"
            type="button"
            onClick={() =>
              setActiveSideDrawer((prev) => (prev === 'participants' ? null : 'participants'))
            }
            className="relative flex flex-col items-center gap-1 bg-transparent border-none cursor-pointer p-1.5 sm:px-2.5 sm:py-2 rounded-full text-[#5F6368] hover:text-[#1F1F1F] hover:bg-[#F3F5F8] transition-all min-w-[56px]"
            title="Lista de participantes"
          >
            <div
              className={`w-9 h-9 rounded-full flex items-center justify-center text-sm transition-colors ${
                activeSideDrawer === 'participants'
                  ? 'bg-[#E05A4F]/15 text-[#E05A4F]'
                  : 'bg-[#F3F5F8] text-[#1F1F1F]'
              }`}
            >
              <Users className="w-4 h-4" />
            </div>
            <span className={`text-[11px] font-medium leading-none ${activeSideDrawer === 'participants' ? 'text-[#E05A4F] font-semibold' : 'text-[#5F6368]'}`}>
              Membros
            </span>
            <span className="absolute top-1 right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#1F1F1F] text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
              {totalParticipantsCount}
            </span>
          </button>

          <button
            id="btn-zoom-chat"
            type="button"
            onClick={() => setActiveSideDrawer((prev) => (prev === 'chat' ? null : 'chat'))}
            className="relative flex flex-col items-center gap-1 bg-transparent border-none cursor-pointer p-1.5 sm:px-2.5 sm:py-2 rounded-full text-[#5F6368] hover:text-[#1F1F1F] hover:bg-[#F3F5F8] transition-all min-w-[56px]"
            title="Conversa da reunião"
          >
            <div
              className={`w-9 h-9 rounded-full flex items-center justify-center text-sm transition-colors ${
                activeSideDrawer === 'chat'
                  ? 'bg-[#E05A4F]/15 text-[#E05A4F]'
                  : 'bg-[#F3F5F8] text-[#1F1F1F]'
              }`}
            >
              <MessageSquare className="w-4 h-4" />
            </div>
            <span className={`text-[11px] font-medium leading-none ${activeSideDrawer === 'chat' ? 'text-[#E05A4F] font-semibold' : 'text-[#5F6368]'}`}>
              Conversa
            </span>
            {chatMessages.length > 0 && (
              <span className="absolute top-1 right-3 w-2 h-2 rounded-full bg-[#E05A4F]" />
            )}
          </button>

          <button
            id="btn-zoom-record"
            type="button"
            onClick={toggleRecording}
            className="hidden md:flex flex-col items-center gap-1 bg-transparent border-none cursor-pointer p-1.5 sm:px-2.5 sm:py-2 rounded-full text-[#5F6368] hover:text-[#1F1F1F] hover:bg-[#F3F5F8] transition-all min-w-[56px]"
            title={isRecording ? 'Parar gravação' : 'Gravar reunião'}
          >
            <div
              className={`w-9 h-9 rounded-full flex items-center justify-center text-sm transition-colors ${
                isRecording
                  ? 'bg-[#E05A4F]/15 text-[#E05A4F]'
                  : 'bg-[#F3F5F8] text-[#1F1F1F]'
              }`}
            >
              <Circle className={`w-4 h-4 ${isRecording ? 'fill-[#E05A4F] text-[#E05A4F]' : ''}`} />
            </div>
            <span className={`text-[11px] font-medium leading-none ${isRecording ? 'text-[#E05A4F] font-semibold' : 'text-[#5F6368]'}`}>
              {isRecording ? 'A Gravar' : 'Gravar'}
            </span>
          </button>

          <button
            id="btn-zoom-settings"
            type="button"
            onClick={() => setActiveSideDrawer((prev) => (prev === 'settings' ? null : 'settings'))}
            className="hidden sm:flex flex-col items-center gap-1 bg-transparent border-none cursor-pointer p-1.5 sm:px-2.5 sm:py-2 rounded-full text-[#5F6368] hover:text-[#1F1F1F] hover:bg-[#F3F5F8] transition-all min-w-[56px]"
            title="Ajustes de Áudio & Vídeo"
          >
            <div
              className={`w-9 h-9 rounded-full flex items-center justify-center text-sm transition-colors ${
                activeSideDrawer === 'settings'
                  ? 'bg-[#E05A4F]/15 text-[#E05A4F]'
                  : 'bg-[#F3F5F8] text-[#1F1F1F]'
              }`}
            >
              <Settings className="w-4 h-4" />
            </div>
            <span className={`text-[11px] font-medium leading-none ${activeSideDrawer === 'settings' ? 'text-[#E05A4F] font-semibold' : 'text-[#5F6368]'}`}>
              Ajustes
            </span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            id="btn-zoom-leave-meeting"
            type="button"
            onClick={onClose}
            className="bg-[#E05A4F] hover:brightness-95 text-white border-none px-5 min-h-[44px] h-11 rounded-full font-semibold text-xs sm:text-[13px] cursor-pointer flex items-center gap-2 transition-all active:scale-95 whitespace-nowrap"
            title="Sair da Reunião"
          >
            <PhoneOff className="w-4 h-4" />
            <span>Sair da Reunião</span>
          </button>
        </div>
      </footer>
    </>
  );

  if (isMobile) {
    return (
      <NativeBottomSheet
        id="zoom-meeting-modal-container"
        isOpen={isOpen}
        onClose={onClose}
        zIndexClass="z-[100]"
        closeOnBackdrop={false}
        title={roomTitle}
        subtitle={`WebRTC Directo · ${formatDuration(durationSeconds)}`}
        headerRight={
          <button
            type="button"
            onClick={handleCopyInvite}
            className="h-9 px-3 rounded-full bg-[#F3F5F8] text-[#1F1F1F] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            title="Copiar convite"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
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
      className="fixed inset-0 z-[100] bg-[#F3F5F8] text-[#1F1F1F] flex flex-col select-none overflow-hidden font-sans"
      style={{ zIndex: desktopStackZ }}
    >
      {/* TOP HEADER */}
      <header className="bg-white border-b border-[#E1E3E8] px-4 sm:px-6 py-2.5 flex items-center justify-between shrink-0 z-30 gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-full bg-[#E05A4F]/10 text-[#E05A4F] flex items-center justify-center font-bold text-xs shrink-0">
            SM
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-semibold text-[#1F1F1F] truncate">
                {roomTitle}
              </h1>
              <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#F3F5F8] text-[#1F1F1F] text-[11px] font-semibold">
                <span className="w-1.5 h-1.5 rounded-full bg-[#E05A4F] animate-pulse"></span>
                <span>WebRTC Directo</span>
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs text-[#5F6368] mt-0.5">
              <button
                type="button"
                onClick={handleCopyInvite}
                className="hover:text-[#1F1F1F] underline cursor-pointer transition-colors inline-flex items-center gap-1"
                title="Copiar convite da reunião"
              >
                {copiedLink ? (
                  <span className="text-[#1F1F1F] font-semibold inline-flex items-center gap-1">
                    <Check className="w-3 h-3" /> Copiado!
                  </span>
                ) : (
                  <span>Copiar Convite</span>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Center: Timer & Recording status */}
        <div className="hidden md:flex items-center gap-3">
          <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#F3F5F8] text-xs font-medium text-[#1F1F1F] tabular-nums">
            <span>Duração: {formatDuration(durationSeconds)}</span>
          </div>

          {isRecording && (
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#E05A4F]/10 text-[#E05A4F] text-xs font-semibold animate-pulse">
              <Circle className="w-2.5 h-2.5 fill-[#E05A4F] text-[#E05A4F]" />
              <span>A GRAVAR</span>
            </div>
          )}
        </div>

        {/* Right: Layout Toggle & Fullscreen */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:flex items-center gap-1 bg-[#F3F5F8] p-1 rounded-full">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`min-w-[44px] min-h-[44px] w-11 h-11 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-white text-[#1F1F1F] border border-[#E1E3E8]'
                  : 'text-[#5F6368] hover:text-[#1F1F1F]'
              }`}
              title="Visualização em Grelha"
            >
              <Grid className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('speaker')}
              className={`min-w-[44px] min-h-[44px] w-11 h-11 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                viewMode === 'speaker'
                  ? 'bg-white text-[#1F1F1F] border border-[#E1E3E8]'
                  : 'text-[#5F6368] hover:text-[#1F1F1F]'
              }`}
              title="Visualização em Orador"
            >
              <UserCheck className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="min-w-[44px] min-h-[44px] w-11 h-11 bg-[#F3F5F8] rounded-full flex items-center justify-center text-[#1F1F1F] hover:bg-[#E1E3E8] transition-colors cursor-pointer"
            title={isFullscreen ? 'Sair do ecrã inteiro' : 'Ecrã inteiro'}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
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
