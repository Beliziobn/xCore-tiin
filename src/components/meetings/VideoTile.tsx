import React, { useEffect, useRef } from 'react';
import { Mic, MicOff, Hand, Pin, Monitor } from 'lucide-react';

interface VideoTileProps {
  id: string;
  stream: MediaStream | null;
  name: string;
  role?: string;
  schoolName?: string;
  isLocal?: boolean;
  isAudioMuted?: boolean;
  isVideoOff?: boolean;
  isSpeaking?: boolean;
  isHandRaised?: boolean;
  isScreenSharing?: boolean;
  isPinned?: boolean;
  isMirrored?: boolean;
  onTogglePin?: () => void;
  className?: string;
}

export const VideoTile: React.FC<VideoTileProps> = ({
  id,
  stream,
  name,
  role = 'Membro',
  schoolName,
  isLocal = false,
  isAudioMuted = false,
  isVideoOff = false,
  isSpeaking = false,
  isHandRaised = false,
  isScreenSharing = false,
  isPinned = false,
  isMirrored = true,
  onTogglePin,
  className = '',
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
      videoRef.current.play().catch((err) => {
        // Autoplay may need user gesture on some browsers
        console.warn(`[VideoTile] Autoplay failed for ${name}:`, err);
      });
    }
  }, [stream, isVideoOff]);

  const hasVideoTrack = stream && stream.getVideoTracks().some((t) => t.enabled && t.readyState === 'live');
  const showVideo = !isVideoOff && hasVideoTrack;

  const getInitials = (text: string) => {
    const parts = text.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  return (
    <div
      id={`video-tile-${id}`}
      className={`group relative bg-white rounded-[28px] overflow-hidden flex items-center justify-center ring-1 transition-all duration-200 shadow-[0_2px_12px_rgba(35,37,41,0.04)] ${
        isSpeaking
          ? 'ring-2 ring-[#E05A4F] shadow-md'
          : isPinned
          ? 'ring-2 ring-[#E05A4F]/40'
          : 'ring-[#232529]/[0.06] hover:ring-[#232529]/15'
      } ${className}`}
    >
      {/* Video Stream */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={isLocal}
        onLoadedMetadata={() => {
          videoRef.current?.play().catch(() => {});
        }}
        className={`w-full h-full object-cover transition-opacity duration-300 ${
          showVideo ? 'opacity-100' : 'opacity-0 absolute'
        } ${isLocal && !isScreenSharing && isMirrored ? '-scale-x-100' : ''}`}
      />

      {/* Fallback Avatar when Camera is Off */}
      {!showVideo && (
        <div className="flex flex-col items-center justify-center p-6 text-center select-none z-10">
          <div className="relative mb-3">
            <div
              className={`w-20 h-20 sm:w-22 sm:h-22 rounded-full flex items-center justify-center text-2xl sm:text-3xl font-bold text-white shadow-md transition-transform ${
                isSpeaking
                  ? 'scale-105 bg-[#E05A4F] ring-4 ring-[#E05A4F]/20'
                  : 'bg-[#232529]'
              }`}
            >
              {getInitials(name)}
            </div>

            {isSpeaking && (
              <span className="absolute -bottom-1 -right-1 flex h-5 w-5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#E05A4F] opacity-75"></span>
                <span className="relative inline-flex rounded-full h-5 w-5 bg-[#E05A4F] border-2 border-white"></span>
              </span>
            )}
          </div>

          <h4 className="text-base sm:text-lg font-semibold text-[#232529] max-w-[240px] truncate mb-0.5">
            {name}
          </h4>
          {schoolName && (
            <p className="text-xs text-[#6E6E73] max-w-[260px] truncate">
              {schoolName}
            </p>
          )}
        </div>
      )}

      {/* Top Badges */}
      <div className="absolute top-3 left-3 right-3 flex items-center justify-between z-20 pointer-events-none">
        <div className="flex items-center gap-1.5">
          <span className="bg-[#F3F5F8] text-[#232529] text-[11px] font-semibold px-3 py-1 rounded-full border border-[#E8E8ED]">
            {role}
          </span>
          {isScreenSharing && (
            <span className="flex items-center gap-1 bg-[#E05A4F] text-white text-[11px] font-semibold px-3 py-1 rounded-full">
              <Monitor className="w-3 h-3" />
              <span>Apresentação</span>
            </span>
          )}
        </div>

        {isHandRaised && (
          <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F3F5F8] text-[#232529] border border-[#E8E8ED] text-xs font-semibold shadow-xs animate-bounce">
            <Hand className="w-3.5 h-3.5 fill-[#E05A4F] text-[#E05A4F]" />
            <span>Mão Levantada</span>
          </div>
        )}
      </div>

      {/* Bottom Information Strip */}
      <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between z-20">
        <div className="flex items-center gap-2 bg-[#232529]/85 backdrop-blur-md px-3.5 py-1.5 rounded-full text-white text-xs font-medium max-w-[75%] shadow-xs">
          <span className="truncate">
            {name} {isLocal && <span className="text-[#E8E8ED] font-normal">(Eu)</span>}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div
            className={`w-8 h-8 rounded-full flex items-center justify-center text-xs shadow-xs ${
              isAudioMuted
                ? 'bg-[#E05A4F]/15 text-[#E05A4F] border border-[#E05A4F]/25'
                : 'bg-[#F3F5F8] text-[#232529] border border-[#E8E8ED]'
            }`}
            title={isAudioMuted ? 'Microfone desactivado' : 'Microfone activo'}
          >
            {isAudioMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
          </div>

          {onTogglePin && (
            <button
              type="button"
              onClick={onTogglePin}
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-all cursor-pointer shadow-xs ${
                isPinned
                  ? 'bg-[#E05A4F] text-white'
                  : 'bg-white text-[#383B42] hover:bg-[#F3F5F8] border border-[#E8E8ED] opacity-0 group-hover:opacity-100'
              }`}
              title={isPinned ? 'Desafixar vídeo' : 'Fixar orador em destaque'}
            >
              <Pin className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

