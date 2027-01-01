import React, { useEffect, useMemo, useRef, useState } from 'react';
import { SigreIcon } from '../ui/SigreIcon';
import { triggerHaptic } from '../../utils/haptics';

const MAX_RECORDING_SECONDS = 120; // Limite inteligente de 2 minutos
const SLIDE_CANCEL_THRESHOLD_PX = -88;

function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Gera barras de onda determinísticas a partir do id da mensagem para visual consistente estilo Messenger.
 */
function generateWaveformBars(seed: string, count = 24): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i++) {
    hash ^= hash << 13;
    hash ^= hash >>> 17;
    hash ^= hash << 5;
    const norm = Math.abs(hash % 100) / 100;
    bars.push(Math.round(24 + norm * 72));
  }
  return bars;
}

export interface VoiceRecorderBarProps {
  onSendAudio: (blob: Blob, durationSec: number) => Promise<void> | void;
  onCancel: () => void;
  accentColor?: string;
}

const WAVE_BAR_COUNT = 18;
const INITIAL_WAVE_LEVELS = Array.from({ length: WAVE_BAR_COUNT }, () => 18);

export const VoiceRecorderBar: React.FC<VoiceRecorderBarProps> = ({
  onSendAudio,
  onCancel,
  accentColor = '#E05A4F',
}) => {
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [waveLevels, setWaveLevels] = useState<number[]>(INITIAL_WAVE_LEVELS);
  const [slideOffsetX, setSlideOffsetX] = useState(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const elapsedRef = useRef(0);
  const cancelledRef = useRef(false);
  const slideStartXRef = useRef<number | null>(null);

  const onSendAudioRef = useRef(onSendAudio);
  useEffect(() => {
    onSendAudioRef.current = onSendAudio;
  }, [onSendAudio]);

  const onCancelRef = useRef(onCancel);
  useEffect(() => {
    onCancelRef.current = onCancel;
  }, [onCancel]);

  useEffect(() => {
    elapsedRef.current = elapsedSec;
  }, [elapsedSec]);

  const cleanupAudioAnalyser = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    analyserRef.current = null;
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  };

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setInterval> | null = null;
    let fallbackWaveTimer: ReturnType<typeof setInterval> | null = null;
    cancelledRef.current = false;

    const startRecording = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setError('Gravação de áudio não suportada neste dispositivo.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!active || cancelledRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        // Onda sonora real ligada ao AudioContext / AnalyserNode (com fallback seguro)
        let hasLiveAnalyser = false;
        try {
          const AudioCtx =
            typeof window !== 'undefined'
              ? window.AudioContext ||
                (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
              : undefined;
          if (AudioCtx) {
            const ctx = new AudioCtx();
            const source = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 64;
            analyser.smoothingTimeConstant = 0.72;
            source.connect(analyser);
            audioCtxRef.current = ctx;
            analyserRef.current = analyser;
            hasLiveAnalyser = true;

            const freqData = new Uint8Array(analyser.frequencyBinCount);
            let lastFrameTs = 0;

            const sampleWaveform = (ts: number) => {
              if (!active || !analyserRef.current) return;
              // Throttle suave (~20 fps) para máxima fluidez sem sobrecarregar React/APK
              if (ts - lastFrameTs >= 50) {
                lastFrameTs = ts;
                analyserRef.current.getByteFrequencyData(freqData);
                let energySum = 0;
                for (let i = 0; i < freqData.length; i++) energySum += freqData[i];
                const avgNorm = Math.min(1, energySum / Math.max(1, freqData.length * 140));

                setWaveLevels((prev) => {
                  const next = prev.slice(1);
                  const peak = freqData[Math.min(3, freqData.length - 1)] / 255;
                  const level = Math.round(16 + Math.min(1, avgNorm * 0.75 + peak * 0.45) * 84);
                  next.push(Math.max(16, Math.min(100, level)));
                  return next;
                });
              }
              rafRef.current = requestAnimationFrame(sampleWaveform);
            };
            rafRef.current = requestAnimationFrame(sampleWaveform);
          }
        } catch {
          hasLiveAnalyser = false;
        }

        if (!hasLiveAnalyser) {
          let tick = 0;
          fallbackWaveTimer = setInterval(() => {
            if (!active) return;
            tick += 1;
            setWaveLevels(
              Array.from({ length: WAVE_BAR_COUNT }, (_, idx) => 22 + ((idx * 17 + tick * 23) % 68))
            );
          }, 180);
        }

        const preferredMime =
          typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
            ? 'audio/webm;codecs=opus'
            : typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')
              ? 'audio/ogg;codecs=opus'
              : typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/mp4')
                ? 'audio/mp4'
                : '';

        const recorder = preferredMime
          ? new MediaRecorder(stream, { mimeType: preferredMime })
          : new MediaRecorder(stream);

        chunksRef.current = [];
        mediaRecorderRef.current = recorder;

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            chunksRef.current.push(ev.data);
          }
        };

        recorder.onstop = async () => {
          cleanupAudioAnalyser();
          stream.getTracks().forEach((t) => t.stop());
          if (cancelledRef.current) return;
          const blob = new Blob(chunksRef.current, {
            type: recorder.mimeType || 'audio/webm',
          });
          if (blob.size > 0) {
            setIsSending(true);
            try {
              await onSendAudioRef.current(blob, Math.max(1, elapsedRef.current));
            } finally {
              setIsSending(false);
            }
          }
        };

        recorder.start(250);
        setIsRecording(true);
        triggerHaptic('selection');

        timer = setInterval(() => {
          setElapsedSec((prev) => {
            const next = prev + 1;
            if (next >= MAX_RECORDING_SECONDS) {
              if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
                mediaRecorderRef.current.stop();
              }
              return MAX_RECORDING_SECONDS;
            }
            return next;
          });
        }, 1000);
      } catch {
        if (active) {
          setError('Permissão de microfone recusada ou indisponível.');
        }
      }
    };

    void startRecording();

    return () => {
      active = false;
      if (timer) clearInterval(timer);
      if (fallbackWaveTimer) clearInterval(fallbackWaveTimer);
      cleanupAudioAnalyser();
      cancelledRef.current = true;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const handleCancel = () => {
    if (cancelledRef.current) return;
    cancelledRef.current = true;
    triggerHaptic('warning');
    cleanupAudioAnalyser();
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
    }
    onCancelRef.current();
  };

  const handleFinishAndSend = () => {
    cancelledRef.current = false;
    triggerHaptic('success');
    cleanupAudioAnalyser();
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isSending) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button')) return;
    slideStartXRef.current = e.clientX;
    setSlideOffsetX(0);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore in synthetic environments
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (slideStartXRef.current === null || isSending) return;
    const dx = e.clientX - slideStartXRef.current;
    if (dx < 0) {
      const clamped = Math.max(-130, dx);
      setSlideOffsetX(clamped);
      if (dx <= SLIDE_CANCEL_THRESHOLD_PX) {
        slideStartXRef.current = null;
        setSlideOffsetX(0);
        try {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {
          // ignore
        }
        handleCancel();
      }
    } else {
      setSlideOffsetX(0);
    }
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    slideStartXRef.current = null;
    setSlideOffsetX(0);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
  };

  if (error) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-2xl bg-[#FDECEB] px-4 py-2.5 text-xs font-medium text-[#C94237] border border-[#E05A4F]/25">
        <span className="truncate">{error}</span>
        <button
          type="button"
          onClick={() => {
            triggerHaptic('selection');
            onCancelRef.current();
          }}
          className="shrink-0 rounded-full px-3 py-1 text-xs font-semibold text-[#C94237] hover:bg-[#E05A4F]/15 active:scale-[0.97] transition-all"
        >
          Fechar
        </button>
      </div>
    );
  }

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      className="flex items-center gap-2 rounded-full bg-[#F3F5F8] px-2.5 py-1.5 border border-[#E8E8ED] touch-pan-y select-none"
      style={
        slideOffsetX !== 0
          ? {
              transform: `translateX(${slideOffsetX * 0.4}px)`,
              opacity: Math.max(0.45, 1 + slideOffsetX / 160),
              transition: 'none',
            }
          : { transition: 'transform 180ms ease-out, opacity 180ms ease-out' }
      }
    >
      <button
        type="button"
        onClick={handleCancel}
        disabled={isSending}
        aria-label="Cancelar gravação de voz"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#6E6E73] hover:bg-[#E8E8ED] hover:text-[#E05A4F] active:scale-[0.97] transition-all"
      >
        <SigreIcon name="delete" size={18} />
      </button>

      <div className="flex flex-1 items-center gap-2 min-w-0">
        <span
          className="flex h-2.5 w-2.5 shrink-0 rounded-full animate-pulse"
          style={{ backgroundColor: accentColor }}
        />
        <span className="text-xs font-bold tabular-nums text-[#1E2024]">
          {formatDuration(elapsedSec)}
        </span>
        <div
          aria-hidden="true"
          className="flex flex-1 items-center gap-[3px] h-6 overflow-hidden min-w-[44px]"
        >
          {waveLevels.map((height, idx) => (
            <span
              key={idx}
              className="w-[3px] rounded-full transition-[height] duration-75"
              style={{
                height: `${isRecording ? height : 18}%`,
                backgroundColor: accentColor,
                opacity: 0.78,
              }}
            />
          ))}
        </div>
        <span className="shrink-0 text-[11px] font-medium text-[#6E6E73] whitespace-nowrap">
          ← Deslize para cancelar
        </span>
      </div>

      <button
        type="button"
        onClick={handleFinishAndSend}
        disabled={!isRecording || isSending}
        aria-label="Enviar mensagem de voz"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white shadow-[var(--shadow-soft-pill)] transition-transform active:scale-[0.97] disabled:opacity-50"
        style={{ backgroundColor: accentColor }}
      >
        {isSending ? (
          <SigreIcon name="progress_activity" size={16} spinning />
        ) : (
          <SigreIcon name="send" size={16} />
        )}
      </button>
    </div>
  );
};

export interface VoiceMessagePlayerProps {
  messageId: string;
  audioUrl: string;
  durationSec?: number;
  isOwn: boolean;
}

export const VoiceMessagePlayer: React.FC<VoiceMessagePlayerProps> = ({
  messageId,
  audioUrl,
  durationSec = 0,
  isOwn,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const waveformRef = useRef<HTMLDivElement | null>(null);
  const isScrubbingRef = useRef(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalDuration, setTotalDuration] = useState(durationSec);
  const [playbackRate, setPlaybackRate] = useState<1 | 1.5>(1);

  const bars = useMemo(() => generateWaveformBars(messageId, 24), [messageId]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onLoaded = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setTotalDuration(audio.duration);
      }
    };
    const onTime = () => setCurrentTime(audio.currentTime || 0);
    const onEnded = () => {
      setIsPlaying(false);
      setCurrentTime(0);
    };
    const onPause = () => setIsPlaying(false);
    const onPlay = () => setIsPlaying(true);

    audio.addEventListener('loadedmetadata', onLoaded);
    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('play', onPlay);

    return () => {
      audio.removeEventListener('loadedmetadata', onLoaded);
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('play', onPlay);
    };
  }, [audioUrl]);

  const togglePlay = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    triggerHaptic('selection');
    if (isPlaying) {
      audio.pause();
    } else {
      audio.playbackRate = playbackRate;
      try {
        await audio.play();
      } catch {
        setIsPlaying(false);
      }
    }
  };

  const toggleSpeed = () => {
    triggerHaptic('selection');
    const next: 1 | 1.5 = playbackRate === 1 ? 1.5 : 1;
    setPlaybackRate(next);
    if (audioRef.current) {
      audioRef.current.playbackRate = next;
    }
  };

  const handleScrub = (barIdx: number) => {
    const audio = audioRef.current;
    const dur = totalDuration || durationSec || 1;
    if (!audio || !Number.isFinite(dur) || dur <= 0) return;
    const targetTime = ((barIdx + 0.5) / bars.length) * dur;
    audio.currentTime = targetTime;
    setCurrentTime(targetTime);
  };

  const seekAtClientX = (clientX: number) => {
    const audio = audioRef.current;
    const track = waveformRef.current;
    const dur = totalDuration || durationSec || 1;
    if (!audio || !track || !Number.isFinite(dur) || dur <= 0) return;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const targetTime = ratio * dur;
    audio.currentTime = targetTime;
    setCurrentTime(targetTime);
  };

  const progressRatio = totalDuration > 0 ? Math.min(1, currentTime / totalDuration) : 0;
  const activeBarCount = Math.round(progressRatio * bars.length);

  return (
    <div className="flex items-center gap-2.5 min-w-[215px] max-w-[270px] py-0.5">
      <audio ref={audioRef} src={audioUrl} preload="metadata" className="hidden" />

      <button
        type="button"
        onClick={togglePlay}
        aria-label={isPlaying ? 'Pausar áudio' : 'Reproduzir áudio'}
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-transform active:scale-[0.97] ${
          isOwn
            ? 'bg-white/20 text-white hover:bg-white/30'
            : 'bg-[#E05A4F] text-white hover:bg-[#C94237]'
        }`}
      >
        {isPlaying ? (
          <SigreIcon name="pause" size={16} filled />
        ) : (
          <SigreIcon name="play_arrow" size={16} filled className="ml-0.5" />
        )}
      </button>

      <div className="flex flex-1 flex-col gap-1 min-w-0">
        <div
          ref={waveformRef}
          onPointerDown={(e) => {
            isScrubbingRef.current = true;
            triggerHaptic('selection');
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore in synthetic tests
            }
            seekAtClientX(e.clientX);
          }}
          onPointerMove={(e) => {
            if (!isScrubbingRef.current) return;
            seekAtClientX(e.clientX);
          }}
          onPointerUp={() => {
            isScrubbingRef.current = false;
          }}
          onPointerCancel={() => {
            isScrubbingRef.current = false;
          }}
          className="flex items-center gap-[2.5px] h-7 cursor-pointer touch-none select-none"
        >
          {bars.map((h, i) => {
            const filled = i < activeBarCount;
            return (
              <button
                key={i}
                type="button"
                onClick={() => handleScrub(i)}
                aria-label={`Saltar áudio para ${Math.round((i / bars.length) * 100)}%`}
                className="flex h-full flex-1 items-center justify-center focus:outline-none"
              >
                <span
                  className={`w-full rounded-full transition-colors ${
                    isOwn
                      ? filled
                        ? 'bg-white'
                        : 'bg-white/40'
                      : filled
                        ? 'bg-[#E05A4F]'
                        : 'bg-[#E8E8ED]'
                  }`}
                  style={{ height: `${h}%` }}
                />
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between text-[11px] font-medium tabular-nums">
          <span className={isOwn ? 'text-white/85' : 'text-[#6E6E73]'}>
            {isPlaying || currentTime > 0
              ? formatDuration(currentTime)
              : formatDuration(totalDuration || durationSec)}
          </span>
          <button
            type="button"
            onClick={toggleSpeed}
            aria-label={`Velocidade de reprodução ${playbackRate}x`}
            className={`inline-flex items-center justify-center min-h-[36px] min-w-[44px] rounded-full px-2 py-1 text-[10px] font-bold transition-all active:scale-[0.97] ${
              isOwn
                ? 'bg-white/20 text-white hover:bg-white/30'
                : 'bg-[#FFFFFF] text-[#383B42] border border-[#E8E8ED] hover:bg-[#E8E8ED]'
            }`}
          >
            {playbackRate}x
          </button>
        </div>
      </div>

      <SigreIcon
        name="mic"
        size={14}
        className={`shrink-0 ${isOwn ? 'text-white/70' : 'text-[#6E6E73]'}`}
      />
    </div>
  );
};
