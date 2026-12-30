import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Mic, Play, Send, Trash2 } from 'lucide-react';

const MAX_RECORDING_SECONDS = 120; // Limite inteligente de 2 minutos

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

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const elapsedRef = useRef(0);
  const cancelledRef = useRef(false);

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

    const startRecording = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setError('Gravação de áudio não suportada neste dispositivo.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!active) {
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
              await onSendAudio(blob, Math.max(1, elapsedRef.current));
            } finally {
              setIsSending(false);
            }
          }
        };

        recorder.start(250);
        setIsRecording(true);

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
  }, [onSendAudio]);

  const handleCancel = () => {
    cancelledRef.current = true;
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
    onCancel();
  };

  const handleFinishAndSend = () => {
    cancelledRef.current = false;
    cleanupAudioAnalyser();
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
  };

  if (error) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-2xl bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700 border border-red-200/80">
        <span className="truncate">{error}</span>
        <button
          type="button"
          onClick={onCancel}
          className="shrink-0 rounded-full px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-100 transition-colors"
        >
          Fechar
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2.5 rounded-full bg-[#F3F5F8] px-3 py-1.5 border border-slate-200/80">
      <button
        type="button"
        onClick={handleCancel}
        disabled={isSending}
        aria-label="Cancelar gravação de voz"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-200/80 hover:text-red-600 transition-colors"
      >
        <Trash2 className="h-4.5 w-4.5" />
      </button>

      <div className="flex flex-1 items-center gap-2.5 min-w-0">
        <span
          className="flex h-2.5 w-2.5 shrink-0 rounded-full animate-pulse"
          style={{ backgroundColor: accentColor }}
        />
        <span className="text-xs font-bold tabular-nums text-slate-800">
          {formatDuration(elapsedSec)}
        </span>
        <div
          aria-hidden="true"
          className="flex flex-1 items-center gap-[3px] h-6 overflow-hidden"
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
        <span className="hidden sm:inline text-[11px] font-medium text-slate-400 tabular-nums">
          / 02:00
        </span>
      </div>

      <button
        type="button"
        onClick={handleFinishAndSend}
        disabled={!isRecording || isSending}
        aria-label="Enviar mensagem de voz"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white shadow-sm transition-transform active:scale-95 disabled:opacity-50"
        style={{ backgroundColor: accentColor }}
      >
        {isSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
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

  const progressRatio = totalDuration > 0 ? Math.min(1, currentTime / totalDuration) : 0;
  const activeBarCount = Math.round(progressRatio * bars.length);

  return (
    <div className="flex items-center gap-2.5 min-w-[215px] max-w-[270px] py-0.5">
      <audio ref={audioRef} src={audioUrl} preload="metadata" className="hidden" />

      <button
        type="button"
        onClick={togglePlay}
        aria-label={isPlaying ? 'Pausar áudio' : 'Reproduzir áudio'}
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-transform active:scale-95 ${
          isOwn
            ? 'bg-white/20 text-white hover:bg-white/30'
            : 'bg-[#E05A4F] text-white hover:bg-[#cf4c41]'
        }`}
      >
        {isPlaying ? (
          <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
            <rect x="6" y="4" width="4" height="16" rx="1.5" />
            <rect x="14" y="4" width="4" height="16" rx="1.5" />
          </svg>
        ) : (
          <Play className="h-4 w-4 fill-current ml-0.5" />
        )}
      </button>

      <div className="flex flex-1 flex-col gap-1 min-w-0">
        <div className="flex items-center gap-[2.5px] h-7 cursor-pointer">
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
                        : 'bg-slate-300'
                  }`}
                  style={{ height: `${h}%` }}
                />
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between text-[11px] font-medium tabular-nums">
          <span className={isOwn ? 'text-white/85' : 'text-slate-500'}>
            {isPlaying || currentTime > 0
              ? formatDuration(currentTime)
              : formatDuration(totalDuration || durationSec)}
          </span>
          <button
            type="button"
            onClick={toggleSpeed}
            className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold transition-colors ${
              isOwn
                ? 'bg-white/20 text-white hover:bg-white/30'
                : 'bg-slate-200/80 text-slate-700 hover:bg-slate-300/80'
            }`}
          >
            {playbackRate}x
          </button>
        </div>
      </div>

      <Mic className={`h-3.5 w-3.5 shrink-0 ${isOwn ? 'text-white/70' : 'text-slate-400'}`} />
    </div>
  );
};
