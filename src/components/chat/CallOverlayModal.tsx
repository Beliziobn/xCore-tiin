import React, { useEffect, useRef, useState } from 'react';
import { SigreIcon } from '../ui/SigreIcon';
import {
  type ChatCallKind,
  type ChatCallSignalPayload,
  WEBRTC_ICE_CONFIG,
} from '../../services/institutionalChatService';
import type { ChatActorProfile } from '../../utils/chatHierarchy';
import { triggerHaptic } from '../../utils/haptics';
import { ActionProgressButton } from '../ui/SigrePrimitives';

export type ActiveCallPhase = 'incoming' | 'outgoing' | 'connecting' | 'connected';

export interface ActiveCallSession {
  callId: string;
  conversationId: string;
  kind: ChatCallKind;
  phase: ActiveCallPhase;
  peer: {
    id: string;
    name: string;
    roleLabel: string;
    avatarUrl?: string;
  };
  incomingOffer?: RTCSessionDescriptionInit;
}

interface CallOverlayModalProps {
  session: ActiveCallSession | null;
  currentActor: ChatActorProfile;
  incomingSignal: ChatCallSignalPayload | null;
  onSendSignal: (signal: ChatCallSignalPayload) => Promise<void>;
  onCallEnded: (summary: {
    conversationId: string;
    kind: ChatCallKind;
    status: 'completed' | 'missed' | 'declined' | 'cancelled';
    durationSec: number;
  }) => void;
}

function formatCallTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const CallOverlayModal: React.FC<CallOverlayModalProps> = ({
  session,
  currentActor,
  incomingSignal,
  onSendSignal,
  onCallEnded,
}) => {
  const [phase, setPhase] = useState<ActiveCallPhase>(session?.phase || 'outgoing');
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(session?.kind === 'voice');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [isSwitchingCamera, setIsSwitchingCamera] = useState(false);
  const [isSpeakerOn, setIsSpeakerOn] = useState(true);
  const [audioRouteNotice, setAudioRouteNotice] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const endedRef = useRef(false);
  const elapsedRef = useRef(0);

  useEffect(() => {
    elapsedRef.current = elapsedSec;
  }, [elapsedSec]);

  useEffect(() => {
    if (!session) return;
    setPhase(session.phase);
    setIsMuted(false);
    setIsCameraOff(session.kind === 'voice');
    setFacingMode('user');
    setIsSwitchingCamera(false);
    setIsSpeakerOn(true);
    setAudioRouteNotice(null);
    setElapsedSec(0);
    setMediaError(null);
    endedRef.current = false;
    pendingIceRef.current = [];
  }, [session?.callId]);

  const cleanupMediaAndPc = () => {
    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.close();
      } catch {
        // ignore
      }
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    remoteStreamRef.current = null;
  };

  const finishCall = (
    status: 'completed' | 'missed' | 'declined' | 'cancelled',
    notifyPeer: boolean
  ) => {
    if (!session || endedRef.current) return;
    endedRef.current = true;
    const duration = elapsedRef.current;

    if (notifyPeer) {
      void onSendSignal({
        callId: session.callId,
        conversationId: session.conversationId,
        kind: session.kind,
        fromUserId: currentActor.id,
        fromUserName: currentActor.name,
        fromUserRole: currentActor.roleSnapshot || currentActor.role || 'professor',
        fromAvatarUrl: currentActor.avatarUrl,
        toUserId: session.peer.id,
        event: status === 'declined' ? 'call:reject' : 'call:hangup',
        timestamp: new Date().toISOString(),
      });
    }

    cleanupMediaAndPc();
    onCallEnded({
      conversationId: session.conversationId,
      kind: session.kind,
      status,
      durationSec: duration,
    });
  };

  const createPeerConnection = (activeSession: ActiveCallSession): RTCPeerConnection => {
    const pc = new RTCPeerConnection(WEBRTC_ICE_CONFIG);
    pcRef.current = pc;

    const remoteStream = new MediaStream();
    remoteStreamRef.current = remoteStream;

    pc.ontrack = (evt) => {
      evt.streams[0]?.getTracks().forEach((track) => {
        remoteStream.addTrack(track);
      });
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = remoteStream;
      }
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = remoteStream;
      }
    };

    pc.onicecandidate = (evt) => {
      if (!evt.candidate) return;
      void onSendSignal({
        callId: activeSession.callId,
        conversationId: activeSession.conversationId,
        kind: activeSession.kind,
        fromUserId: currentActor.id,
        fromUserName: currentActor.name,
        fromUserRole: currentActor.roleSnapshot || currentActor.role || 'professor',
        fromAvatarUrl: currentActor.avatarUrl,
        toUserId: activeSession.peer.id,
        event: 'call:ice',
        candidate: evt.candidate.toJSON(),
        timestamp: new Date().toISOString(),
      });
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        setPhase('connected');
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        finishCall(elapsedRef.current > 0 ? 'completed' : 'missed', false);
      }
    };

    return pc;
  };

  const acquireLocalStream = async (kind: ChatCallKind): Promise<MediaStream | null> => {
    setMediaError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMediaError('Microfone ou câmara indisponíveis neste navegador. Actualize a aplicação ou abra noutra janela.');
      return null;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: kind === 'video' ? { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } : false,
      });
      localStreamRef.current = stream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }
      setMediaError(null);
      return stream;
    } catch {
      setMediaError('Permissão recusada. Toque no ícone de cadeado na barra do navegador para desbloquear microfone/câmara e tente novamente.');
      return null;
    }
  };

  const handleRetryMediaPermissions = async () => {
    if (!session) return;
    const stream = await acquireLocalStream(session.kind);
    if (!stream) return;
    triggerHaptic('success');
    const pc = pcRef.current || createPeerConnection(session);
    const existingSenders = pc.getSenders();
    stream.getTracks().forEach((track) => {
      const matching = existingSenders.find((s) => s.track?.kind === track.kind);
      if (matching) {
        void matching.replaceTrack(track);
      } else {
        pc.addTrack(track, stream);
      }
    });

    try {
      if (session.phase === 'outgoing' && !pc.localDescription) {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await onSendSignal({
          callId: session.callId,
          conversationId: session.conversationId,
          kind: session.kind,
          fromUserId: currentActor.id,
          fromUserName: currentActor.name,
          fromUserRole: currentActor.roleSnapshot || currentActor.role || 'professor',
          fromAvatarUrl: currentActor.avatarUrl,
          toUserId: session.peer.id,
          event: 'call:offer',
          sdp: offer,
          timestamp: new Date().toISOString(),
        });
      } else if (session.phase === 'incoming' && phase === 'connecting' && session.incomingOffer && !pc.remoteDescription) {
        await pc.setRemoteDescription(new RTCSessionDescription(session.incomingOffer));
        for (const cand of pendingIceRef.current) {
          await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        }
        pendingIceRef.current = [];
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await onSendSignal({
          callId: session.callId,
          conversationId: session.conversationId,
          kind: session.kind,
          fromUserId: currentActor.id,
          fromUserName: currentActor.name,
          fromUserRole: currentActor.roleSnapshot || currentActor.role || 'professor',
          fromAvatarUrl: currentActor.avatarUrl,
          toUserId: session.peer.id,
          event: 'call:answer',
          sdp: answer,
          timestamp: new Date().toISOString(),
        });
        setPhase('connected');
      }
    } catch {
      setMediaError('Dispositivos desbloqueados, mas não foi possível iniciar a chamada agora. Tente novamente.');
    }
  };

  // Iniciar oferta WebRTC automaticamente quando é chamada de saída
  useEffect(() => {
    if (!session || session.phase !== 'outgoing') return;
    let cancelled = false;

    const startOutgoing = async () => {
      const stream = await acquireLocalStream(session.kind);
      if (cancelled || !stream) return;

      const pc = createPeerConnection(session);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      await onSendSignal({
        callId: session.callId,
        conversationId: session.conversationId,
        kind: session.kind,
        fromUserId: currentActor.id,
        fromUserName: currentActor.name,
        fromUserRole: currentActor.roleSnapshot || currentActor.role || 'professor',
        fromAvatarUrl: currentActor.avatarUrl,
        toUserId: session.peer.id,
        event: 'call:offer',
        sdp: offer,
        timestamp: new Date().toISOString(),
      });
    };

    void startOutgoing();

    return () => {
      cancelled = true;
    };
  }, [session?.callId]);

  // Processar sinais recebidos durante a chamada activa
  useEffect(() => {
    if (!session || !incomingSignal || incomingSignal.callId !== session.callId) return;

    const handleSignal = async () => {
      if (incomingSignal.event === 'call:reject') {
        finishCall('declined', false);
        return;
      }
      if (incomingSignal.event === 'call:hangup') {
        finishCall(elapsedRef.current > 0 ? 'completed' : 'missed', false);
        return;
      }
      if (incomingSignal.event === 'call:answer' && incomingSignal.sdp && pcRef.current) {
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(incomingSignal.sdp));
        for (const cand of pendingIceRef.current) {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        }
        pendingIceRef.current = [];
        setPhase('connected');
        return;
      }
      if (incomingSignal.event === 'call:ice' && incomingSignal.candidate) {
        if (pcRef.current && pcRef.current.remoteDescription) {
          await pcRef.current
            .addIceCandidate(new RTCIceCandidate(incomingSignal.candidate))
            .catch(() => {});
        } else {
          pendingIceRef.current.push(incomingSignal.candidate);
        }
      }
    };

    void handleSignal();
  }, [incomingSignal, session]);

  // Toque sonoro institucional suave (Web Audio API) enquanto a chamada está a tocar (incoming)
  useEffect(() => {
    if (!session || phase !== 'incoming') return;
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    let ctx: AudioContext | null = null;
    let stopped = false;

    const playRingBurst = () => {
      if (stopped) return;
      try {
        if (!ctx) ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
        const now = ctx.currentTime;
        // Pulso duplo harmónico discreto (440 Hz + 554.37 Hz)
        const pulses: Array<[number, number]> = [
          [0, 0.28],
          [0.38, 0.28],
        ];
        for (const [offset, dur] of pulses) {
          const oscA = ctx.createOscillator();
          const oscB = ctx.createOscillator();
          const gain = ctx.createGain();
          oscA.type = 'sine';
          oscB.type = 'sine';
          oscA.frequency.setValueAtTime(440, now + offset);
          oscB.frequency.setValueAtTime(554.37, now + offset);
          gain.gain.setValueAtTime(0.0001, now + offset);
          gain.gain.exponentialRampToValueAtTime(0.08, now + offset + 0.03);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + dur);
          oscA.connect(gain);
          oscB.connect(gain);
          gain.connect(ctx.destination);
          oscA.start(now + offset);
          oscB.start(now + offset);
          oscA.stop(now + offset + dur + 0.02);
          oscB.stop(now + offset + dur + 0.02);
        }
      } catch {
        // Ignora bloqueio de autoplay antes de gesto do utilizador
      }
    };

    playRingBurst();
    const interval = window.setInterval(playRingBurst, 2600);

    return () => {
      stopped = true;
      window.clearInterval(interval);
      if (ctx) {
        void ctx.close().catch(() => {});
        ctx = null;
      }
    };
  }, [session?.callId, phase]);

  // Temporizador quando conectado
  useEffect(() => {
    if (!session || phase !== 'connected') return;
    const timer = setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [session?.callId, phase]);

  // Cleanup ao desmontar
  useEffect(() => {
    return () => cleanupMediaAndPc();
  }, []);

  if (!session) return null;

  const handleAcceptIncoming = async () => {
    triggerHaptic('success');
    setPhase('connecting');
    const stream = await acquireLocalStream(session.kind);
    if (!stream) return;

    const pc = createPeerConnection(session);
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));

    if (session.incomingOffer) {
      await pc.setRemoteDescription(new RTCSessionDescription(session.incomingOffer));
      for (const cand of pendingIceRef.current) {
        await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
      }
      pendingIceRef.current = [];

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      await onSendSignal({
        callId: session.callId,
        conversationId: session.conversationId,
        kind: session.kind,
        fromUserId: currentActor.id,
        fromUserName: currentActor.name,
        fromUserRole: currentActor.roleSnapshot || currentActor.role || 'professor',
        fromAvatarUrl: currentActor.avatarUrl,
        toUserId: session.peer.id,
        event: 'call:answer',
        sdp: answer,
        timestamp: new Date().toISOString(),
      });
      setPhase('connected');
    }
  };

  const handleToggleMute = () => {
    triggerHaptic('selection');
    const next = !isMuted;
    setIsMuted(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
  };

  const handleToggleCamera = () => {
    triggerHaptic('selection');
    const next = !isCameraOff;
    setIsCameraOff(next);
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
  };

  const handleToggleSpeaker = async () => {
    triggerHaptic('selection');
    const nextSpeaker = !isSpeakerOn;
    setIsSpeakerOn(nextSpeaker);

    const applySink = async (el: HTMLMediaElement | null) => {
      if (!el) return;
      const sinkEl = el as HTMLMediaElement & { setSinkId?: (sinkId: string) => Promise<void> };
      if (typeof sinkEl.setSinkId !== 'function') return;
      try {
        const devices = await navigator.mediaDevices?.enumerateDevices?.();
        const outputs = (devices || []).filter((d) => d.kind === 'audiooutput');
        if (outputs.length > 0) {
          const speakerDev =
            outputs.find((d) => /speaker|altifalante|default/i.test(d.label)) || outputs[0];
          const earpieceDev =
            outputs.find((d) => /earpiece|headset|communications|auricular/i.test(d.label)) ||
            outputs[outputs.length - 1];
          const targetId = nextSpeaker ? speakerDev.deviceId : earpieceDev.deviceId;
          if (targetId) {
            await sinkEl.setSinkId(targetId);
          }
        }
      } catch {
        // Fallback visual seguro em navegadores sem setSinkId
      }
    };

    await Promise.all([applySink(remoteAudioRef.current), applySink(remoteVideoRef.current)]);
    setAudioRouteNotice(nextSpeaker ? 'Altifalante ativado' : 'Modo auricular');
    window.setTimeout(() => setAudioRouteNotice(null), 1800);
  };

  const handleSwitchCamera = async () => {
    if (isSwitchingCamera || isCameraOff) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return;
    triggerHaptic('selection');

    const nextMode: 'user' | 'environment' = facingMode === 'user' ? 'environment' : 'user';
    setIsSwitchingCamera(true);
    try {
      const nextVideoStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: nextMode }, width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      const newTrack = nextVideoStream.getVideoTracks()[0];
      if (!newTrack) return;

      const pc = pcRef.current;
      if (pc) {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) {
          await sender.replaceTrack(newTrack);
        }
      }

      if (localStreamRef.current) {
        const oldTracks = localStreamRef.current.getVideoTracks();
        oldTracks.forEach((old) => {
          localStreamRef.current?.removeTrack(old);
          old.stop();
        });
        localStreamRef.current.addTrack(newTrack);
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = localStreamRef.current;
        }
      }
      setFacingMode(nextMode);
    } catch {
      setAudioRouteNotice('Apenas uma câmara disponível');
      window.setTimeout(() => setAudioRouteNotice(null), 2000);
    } finally {
      setIsSwitchingCamera(false);
    }
  };

  const isVideo = session.kind === 'video';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Chamada de ${isVideo ? 'vídeo' : 'voz'} com ${session.peer.name}`}
      className="fixed inset-0 z-[10060] flex flex-col bg-[#1E2024] text-white"
    >
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Remote video canvas when active video call */}
      {isVideo && phase === 'connected' ? (
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : null}

      {/* Subtle institutional top bar */}
      <div className="relative z-10 flex items-center justify-between px-5 pt-6 pb-3 bg-gradient-to-b from-[#1E2024]/85 to-transparent">
        <div className="flex items-center gap-2 text-xs font-medium text-white/80">
          <SigreIcon name="verified_user" size={16} className="text-white/90" />
          <span>Chamada institucional encriptada</span>
        </div>
        {phase === 'connected' && (
          <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold tabular-nums">
            {formatCallTime(elapsedSec)}
          </span>
        )}
      </div>

      {/* Center caller stage */}
      <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-6 text-center">
        {(!isVideo || phase !== 'connected') && (
          <>
            <div className="relative mb-5">
              {session.peer.avatarUrl ? (
                <img
                  src={session.peer.avatarUrl}
                  alt={session.peer.name}
                  referrerPolicy="no-referrer"
                  className="h-28 w-28 rounded-full object-cover border-4 border-white/20 shadow-[var(--shadow-soft-modal)]"
                />
              ) : (
                <div className="flex h-28 w-28 items-center justify-center rounded-full bg-[#E05A4F] text-3xl font-bold text-white border-4 border-white/20 shadow-[var(--shadow-soft-modal)]">
                  {getInitials(session.peer.name)}
                </div>
              )}
            </div>

            <h2 className="text-2xl font-bold tracking-tight text-white">{session.peer.name}</h2>
            <p className="mt-1 text-sm text-white/70">{session.peer.roleLabel}</p>
            <p className="mt-3 text-sm font-medium text-white/90">
              {phase === 'incoming'
                ? isVideo
                  ? 'A receber chamada de vídeo...'
                  : 'A receber chamada de voz...'
                : phase === 'outgoing'
                  ? 'A chamar...'
                  : phase === 'connecting'
                    ? 'A estabelecer ligação...'
                    : formatCallTime(elapsedSec)}
            </p>
          </>
        )}

        {audioRouteNotice && (
          <div className="mt-3 rounded-full bg-white/15 backdrop-blur-xs px-3.5 py-1.5 text-xs font-semibold text-white">
            {audioRouteNotice}
          </div>
        )}

        {mediaError && (
          <div className="mt-4 max-w-sm rounded-[20px] bg-[#E05A4F]/20 border border-[#E05A4F]/40 px-4 py-3 text-xs text-[#FDECEB] space-y-2.5 text-center">
            <p className="leading-relaxed">{mediaError}</p>
            <div className="flex justify-center">
              <ActionProgressButton
                size="sm"
                variant="primary"
                icon="refresh"
                busyLabel="A verificar..."
                onClick={handleRetryMediaPermissions}
                className="min-h-[44px]"
              >
                Tentar novamente
              </ActionProgressButton>
            </div>
          </div>
        )}

        {/* PiP local camera preview */}
        {isVideo && !isCameraOff && (
          <div className="absolute right-5 bottom-6 h-40 w-28 overflow-hidden rounded-[16px] border-2 border-white/30 bg-[#1E2024] shadow-[var(--shadow-soft-modal)]">
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className={`h-full w-full object-cover ${facingMode === 'user' ? '-scale-x-100' : ''}`}
            />
          </div>
        )}
      </div>

      {/* Bottom native control bar — exact width on < sm: 4×48 + 56 + 4×10 + 2×12 = 312px <= 360px */}
      <div className="relative z-10 flex items-center justify-center gap-2.5 sm:gap-5 px-3 sm:px-5 pb-[max(2.5rem,env(safe-area-inset-bottom))] pt-4 bg-gradient-to-t from-[#1E2024]/90 to-transparent">
        {phase === 'incoming' ? (
          <>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('warning');
                finishCall('declined', true);
              }}
              className="flex flex-col items-center gap-2 active:scale-[0.97] transition-transform"
            >
              <span className="flex h-14 w-14 sm:h-16 sm:w-16 items-center justify-center rounded-full bg-[#E05A4F] text-white shadow-[var(--shadow-soft-cta)] hover:bg-[#C94237] active:scale-[0.97] transition-all">
                <SigreIcon name="call_end" size={24} filled />
              </span>
              <span className="text-xs font-semibold text-white/85">Recusar</span>
            </button>

            <button
              type="button"
              onClick={handleAcceptIncoming}
              className="flex flex-col items-center gap-2 active:scale-[0.97] transition-transform"
            >
              <span className="flex h-14 w-14 sm:h-16 sm:w-16 items-center justify-center rounded-full bg-[#1E2024] ring-2 ring-white/25 text-white shadow-[var(--shadow-soft-card)] hover:bg-[#383B42] active:scale-[0.97] transition-all">
                {isVideo ? <SigreIcon name="videocam" size={24} filled /> : <SigreIcon name="call" size={24} filled />}
              </span>
              <span className="text-xs font-semibold text-white/85">Aceitar</span>
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={handleToggleMute}
              aria-label={isMuted ? 'Activar microfone' : 'Silenciar microfone'}
              title={isMuted ? 'Activar microfone' : 'Silenciar'}
              className={`flex h-12 w-12 sm:h-14 sm:w-14 shrink-0 items-center justify-center rounded-full transition-all active:scale-[0.97] ${
                isMuted ? 'bg-white text-[#1E2024]' : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              {isMuted ? <SigreIcon name="mic_off" size={20} /> : <SigreIcon name="mic" size={20} />}
            </button>

            {isVideo && (
              <>
                <button
                  type="button"
                  onClick={handleToggleCamera}
                  aria-label={isCameraOff ? 'Ligar câmara' : 'Desligar câmara'}
                  title={isCameraOff ? 'Ligar câmara' : 'Desligar câmara'}
                  className={`flex h-12 w-12 sm:h-14 sm:w-14 shrink-0 items-center justify-center rounded-full transition-all active:scale-[0.97] ${
                    isCameraOff ? 'bg-white text-[#1E2024]' : 'bg-white/15 text-white hover:bg-white/25'
                  }`}
                >
                  {isCameraOff ? <SigreIcon name="videocam_off" size={20} /> : <SigreIcon name="videocam" size={20} />}
                </button>

                <button
                  type="button"
                  onClick={() => void handleSwitchCamera()}
                  disabled={isCameraOff || isSwitchingCamera}
                  aria-label={
                    facingMode === 'user'
                      ? 'Alternar para câmara traseira'
                      : 'Alternar para câmara frontal'
                  }
                  title="Alternar câmara frontal / traseira"
                  className="flex h-12 w-12 sm:h-14 sm:w-14 shrink-0 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 active:scale-[0.97] disabled:opacity-40 transition-all"
                >
                  <SigreIcon name="flip_camera_ios" size={20} />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => void handleToggleSpeaker()}
              aria-pressed={isSpeakerOn}
              aria-label={isSpeakerOn ? 'Mudar para auricular' : 'Ativar altifalante'}
              title={isSpeakerOn ? 'Altifalante ativo' : 'Modo auricular'}
              className={`flex h-12 w-12 sm:h-14 sm:w-14 shrink-0 items-center justify-center rounded-full transition-all active:scale-[0.97] ${
                isSpeakerOn ? 'bg-white text-[#1E2024]' : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              {isSpeakerOn ? <SigreIcon name="volume_up" size={20} /> : <SigreIcon name="volume_off" size={20} />}
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('warning');
                finishCall(
                  phase === 'connected' ? 'completed' : 'cancelled',
                  true
                );
              }}
              aria-label="Terminar chamada"
              title="Terminar chamada"
              className="flex h-14 w-14 sm:h-16 sm:w-16 shrink-0 items-center justify-center rounded-full bg-[#E05A4F] text-white shadow-[var(--shadow-soft-cta)] hover:bg-[#C94237] active:scale-[0.97] transition-all"
            >
              <SigreIcon name="call_end" size={24} filled />
            </button>
          </>
        )}
      </div>
    </div>
  );
};
