import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, CheckCircle2, FileText, Loader2, RotateCcw, Trash2, Upload } from 'lucide-react';
import { SigreIcon } from '../ui/SigreIcon';
import {
  beginPenStroke,
  continuePenStroke,
  cropTransparentCanvas,
  finishPenStroke,
  hasNonBlackInk,
  isSafeSignatureDataUrl,
  processSignatureImage,
  processUploadedInkAsset,
  type PenStrokeState,
} from '../../utils/inkProcessing';
import {
  SIGNATURE_REFLECTION_MAP,
  SIGNATURE_UPDATED_EVENT,
  type SignatureProfileScope,
} from '../../utils/signatureRegistry';

export interface PersonalSignatureCardProps {
  signerName: string;
  signerRoleLabel: string;
  profileScope?: SignatureProfileScope;
  signatureDataUrl?: string;
  autoApplySignatureOnPdf?: boolean;
  onSave: (payload: {
    signatureDataUrl?: string;
    autoApplySignatureOnPdf: boolean;
  }) => void | Promise<void>;
  className?: string;
  compact?: boolean;
}

const CANVAS_W = 1120;
const CANVAS_H = 352;

export const PersonalSignatureCard: React.FC<PersonalSignatureCardProps> = ({
  signerName,
  signerRoleLabel,
  profileScope,
  signatureDataUrl,
  autoApplySignatureOnPdf = true,
  onSave,
  className = '',
  compact = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const strokeRef = useRef<PenStrokeState | null>(null);
  const isDrawingRef = useRef(false);

  const [hasStroke, setHasStroke] = useState(false);
  const [currentSignature, setCurrentSignature] = useState<string>(
    signatureDataUrl && isSafeSignatureDataUrl(signatureDataUrl) ? signatureDataUrl : ''
  );
  const [autoApply, setAutoApply] = useState<boolean>(autoApplySignatureOnPdf !== false);
  const [isBusy, setIsBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    setCurrentSignature(
      signatureDataUrl && isSafeSignatureDataUrl(signatureDataUrl) ? signatureDataUrl : ''
    );
  }, [signatureDataUrl]);

  useEffect(() => {
    setAutoApply(autoApplySignatureOnPdf !== false);
  }, [autoApplySignatureOnPdf]);

  // Mantém múltiplos ecrãs sincronizados se a assinatura for alterada noutra secção
  useEffect(() => {
    const onExternalUpdate = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (!detail || typeof detail !== 'object') return;
      if (detail.signatureDataUrl !== undefined) {
        const nextUrl =
          typeof detail.signatureDataUrl === 'string' && isSafeSignatureDataUrl(detail.signatureDataUrl)
            ? detail.signatureDataUrl
            : '';
        if (detail.name && detail.name === signerName) {
          setCurrentSignature(nextUrl);
          if (detail.autoApplySignatureOnPdf !== undefined) {
            setAutoApply(detail.autoApplySignatureOnPdf !== false);
          }
        }
      }
    };
    window.addEventListener(SIGNATURE_UPDATED_EVENT, onExternalUpdate);
    return () => window.removeEventListener(SIGNATURE_UPDATED_EVENT, onExternalUpdate);
  }, [signerName]);

  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(null), 3500);
    return () => window.clearTimeout(t);
  }, [feedback]);

  const reflectionTargets = profileScope ? SIGNATURE_REFLECTION_MAP[profileScope] || [] : [];
  const statusState: 'active' | 'paused' | 'empty' = !currentSignature
    ? 'empty'
    : autoApply
      ? 'active'
      : 'paused';

  const clearCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    strokeRef.current = null;
    isDrawingRef.current = false;
    setHasStroke(false);
  }, []);

  const toCanvasCoords = (
    canvas: HTMLCanvasElement,
    clientX: number,
    clientY: number
  ): { x: number; y: number } => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
    const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    e.preventDefault();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {}

    const { x, y } = toCanvasCoords(canvas, e.clientX, e.clientY);
    const pressure = e.pointerType === 'mouse' ? 0.55 : Math.max(0.25, e.pressure || 0.5);
    strokeRef.current = beginPenStroke(ctx, x, y, pressure, '#121418', 3.4);
    isDrawingRef.current = true;
    setHasStroke(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !strokeRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    e.preventDefault();
    const nativeEvent = e.nativeEvent as PointerEvent;
    const coalesced =
      typeof nativeEvent.getCoalescedEvents === 'function'
        ? nativeEvent.getCoalescedEvents()
        : [];
    const points = coalesced.length > 0 ? coalesced : [nativeEvent];

    let state = strokeRef.current;
    for (const pt of points) {
      const { x, y } = toCanvasCoords(canvas, pt.clientX, pt.clientY);
      const pressure = pt.pointerType === 'mouse' ? 0.55 : Math.max(0.25, pt.pressure || 0.5);
      state = continuePenStroke(ctx, state, x, y, pressure);
    }
    strokeRef.current = state;
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) finishPenStroke(ctx, strokeRef.current);
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch {}
    }
    strokeRef.current = null;
    isDrawingRef.current = false;
  };

  const persist = async (nextSig: string, nextAuto: boolean, message: string) => {
    setIsBusy(true);
    setFeedback(null);
    try {
      await onSave({
        signatureDataUrl: nextSig || undefined,
        autoApplySignatureOnPdf: nextAuto,
      });
      setCurrentSignature(nextSig);
      setAutoApply(nextAuto);
      setFeedback({ type: 'ok', text: message });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Não foi possível guardar a assinatura.',
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleApplyDrawing = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !hasStroke) return;

    const cropped = cropTransparentCanvas(canvas, 8);
    const processed = processSignatureImage(cropped, 'preto');
    const dataUrl = processed.toDataURL('image/png');
    if (!isSafeSignatureDataUrl(dataUrl)) {
      setFeedback({
        type: 'error',
        text: 'A assinatura desenhada excede o limite permitido. Tente um traço mais simples.',
      });
      return;
    }

    await persist(dataUrl, autoApply, 'Assinatura digital guardada e aplicada nos documentos.');
    clearCanvas();
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsBusy(true);
    setFeedback(null);
    try {
      const processedUrl = await processUploadedInkAsset(file, 'signature', 'preto');
      if (!isSafeSignatureDataUrl(processedUrl)) {
        throw new Error('A imagem processada excede o limite de 450 KB.');
      }
      await persist(processedUrl, autoApply, 'Foto de assinatura limpa e guardada.');
      clearCanvas();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Não foi possível processar a imagem.',
      });
      setIsBusy(false);
    }
  };

  const handleNormalizeToBlack = async () => {
    if (!currentSignature) return;
    setIsBusy(true);
    try {
      const hasColor = await hasNonBlackInk(currentSignature);
      if (!hasColor) {
        setFeedback({ type: 'ok', text: 'A assinatura já está em preto oficial.' });
        setIsBusy(false);
        return;
      }
      const processedUrl = await processUploadedInkAsset(currentSignature, 'signature', 'preto');
      if (!isSafeSignatureDataUrl(processedUrl)) {
        throw new Error('Erro ao normalizar assinatura.');
      }
      await persist(processedUrl, autoApply, 'Assinatura convertida para preto oficial.');
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Falha ao ajustar tinta.',
      });
      setIsBusy(false);
    }
  };

  const handleToggleAutoApply = async () => {
    const nextVal = !autoApply;
    await persist(
      currentSignature,
      nextVal,
      nextVal
        ? 'Aplicação automática nos PDFs activada.'
        : 'Aplicação automática nos PDFs pausada.'
    );
  };

  const handleRemoveSignature = async () => {
    await persist('', autoApply, 'Assinatura removida do seu perfil.');
    clearCanvas();
  };

  return (
    <div id="zona-assinatura-digital" className={`space-y-4 scroll-mt-24 ${className}`}>
      {/* Card de Desenho / Upload */}
      <div className="bg-white border border-[#E1E3E8] rounded-2xl p-5 sm:p-6 shadow-[0_2px_10px_rgba(31,31,31,0.03)]">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#F3F5F8] text-[#1F1F1F] flex items-center justify-center shrink-0">
              <SigreIcon name="draw" className="w-4.5 h-4.5 text-[18px]" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[15px] font-semibold text-[#1F1F1F] leading-tight">
                  Assinatura Digital
                </h3>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold border ${
                    statusState === 'active'
                      ? 'bg-[#1E2024] border-[#1E2024] text-[#FFFFFF]'
                      : statusState === 'paused'
                        ? 'bg-[#F3F5F8] border-[#E8E8ED] text-[#383B42]'
                        : 'bg-[#F3F5F8] border-[#E8E8ED] text-[#6E6E73]'
                  }`}
                >
                  {statusState === 'active'
                    ? 'Activa nos PDFs'
                    : statusState === 'paused'
                      ? 'Pausada'
                      : 'Por registar'}
                </span>
              </div>
              <p className="text-[12px] text-[#5F6368] mt-0.5">
                Desenhe com dedo, caneta ou rato — ou carregue uma foto limpa em fundo branco.
              </p>
            </div>
          </div>

          {currentSignature && (
            <button
              type="button"
              onClick={handleNormalizeToBlack}
              disabled={isBusy}
              className="text-[12px] font-medium text-[#5F6368] hover:text-[#1F1F1F] px-3 py-1.5 rounded-xl border border-[#E1E3E8] bg-[#F3F5F8] transition-colors cursor-pointer disabled:opacity-50"
            >
              Reforçar Preto
            </button>
          )}
        </div>

        <div className="relative rounded-2xl border border-[#E1E3E8] bg-[#F3F5F8]/55 overflow-hidden">
          <canvas
            ref={canvasRef}
            width={CANVAS_W}
            height={CANVAS_H}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            aria-label="Área para desenhar assinatura digital"
            className={`w-full block touch-none cursor-crosshair select-none ${
              compact ? 'h-[150px] sm:h-[176px]' : 'h-[172px] sm:h-[208px]'
            }`}
          />
          <div className="pointer-events-none absolute left-8 right-8 bottom-9 border-b border-[#E1E3E8]" />
          {!hasStroke && (
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[13px] font-medium text-[#5F6368]/65">
              Assine aqui dentro do espaço delimitado
            </span>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={handleUploadFile}
          className="hidden"
          aria-label="Carregar imagem de assinatura"
        />

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={clearCanvas}
              disabled={isBusy || !hasStroke}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-[#E1E3E8] bg-white text-[13px] font-medium text-[#1F1F1F] hover:bg-[#F3F5F8] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Limpar
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isBusy}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-[#E1E3E8] bg-white text-[13px] font-medium text-[#1F1F1F] hover:bg-[#F3F5F8] transition-colors cursor-pointer disabled:opacity-45"
            >
              <Upload className="w-3.5 h-3.5" />
              Carregar Foto / PNG
            </button>
          </div>

          <button
            type="button"
            onClick={handleApplyDrawing}
            disabled={isBusy || !hasStroke}
            className={`inline-flex items-center gap-1.5 h-9 px-4 rounded-xl text-[13px] font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed ${
              hasStroke && !isBusy
                ? 'bg-[#E05A4F] text-white hover:bg-[#C94237]'
                : 'bg-[#F3F5F8] text-[#6E6E73] border border-[#E8E8ED]'
            }`}
          >
            {isBusy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Check className="w-3.5 h-3.5" />
            )}
            Aplicar Desenho
          </button>
        </div>

        {/* Toggle de aplicação automática nos PDFs */}
        <div className="mt-5 pt-4 border-t border-[#E1E3E8] flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[13.5px] font-medium text-[#1F1F1F]">
              Aplicar assinatura automaticamente nos PDFs
            </p>
            <p className="text-[12px] text-[#5F6368] mt-0.5">
              Quando activo, a sua assinatura entra nos documentos oficiais indicados abaixo.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoApply}
            aria-label="Aplicar assinatura automaticamente nos PDFs"
            disabled={isBusy}
            onClick={handleToggleAutoApply}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
              autoApply ? 'bg-[#1E2024]' : 'bg-[#E8E8ED]'
            }`}
          >
            <span
              className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-sm transition-transform ${
                autoApply ? 'translate-x-[22px]' : 'translate-x-[3px]'
              }`}
            />
          </button>
        </div>

        {feedback && (
          <div
            role="status"
            className={`mt-3 rounded-xl px-3.5 py-2 text-[12.5px] font-medium border ${
              feedback.type === 'ok'
                ? 'bg-[#F3F5F8] border-[#E8E8ED] text-[#1E2024]'
                : 'bg-[#FDECEB] border-[#E05A4F]/25 text-[#C94237]'
            }`}
          >
            {feedback.text}
          </div>
        )}
      </div>

      {/* Pré-visualização Oficial */}
      <div className="bg-white border border-[#E1E3E8] rounded-2xl p-5 sm:p-6 shadow-[0_2px_10px_rgba(31,31,31,0.03)]">
        <div className="flex items-center justify-between gap-3 mb-4">
          <span className="text-[12px] font-medium uppercase tracking-[0.06em] text-[#5F6368]">
            Pré-visualização em Documento Oficial
          </span>
          {currentSignature && (
            <button
              type="button"
              onClick={handleRemoveSignature}
              disabled={isBusy}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl border border-[#E8E8ED] bg-[#F3F5F8] text-[12px] font-medium text-[#6E6E73] hover:text-[#C94237] hover:border-[#E05A4F]/25 hover:bg-[#FDECEB] transition-colors cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Remover assinatura
            </button>
          )}
        </div>

        <div className="py-6 px-4 rounded-xl bg-[#FFFFFF] border border-dashed border-[#E1E3E8] flex flex-col items-center text-center">
          <p className="text-[12.5px] font-semibold text-[#1F1F1F] mb-4 max-w-[340px]">
            {signerRoleLabel}
          </p>

          <div className="h-[74px] w-full max-w-[260px] flex items-end justify-center pb-1.5">
            {currentSignature ? (
              <img
                src={currentSignature}
                alt={`Assinatura digital de ${signerName}`}
                className="max-h-[68px] max-w-[230px] object-contain mix-blend-multiply brightness-0 select-none pointer-events-none"
                draggable={false}
              />
            ) : (
              <span className="text-[12px] text-[#5F6368]/70 italic pb-2">
                Sem assinatura registada
              </span>
            )}
          </div>

          <div className="w-full max-w-[260px] border-t border-[#1F1F1F]/70 pt-2">
            <p className="text-[13px] font-semibold text-[#1F1F1F]">{signerName}</p>
          </div>
        </div>
      </div>

      {/* Mapa Organizado: Onde a Assinatura Vai Reflectir */}
      {reflectionTargets.length > 0 && (
        <div className="bg-white border border-[#E1E3E8] rounded-2xl p-5 sm:p-6 shadow-[0_2px_10px_rgba(31,31,31,0.03)]">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
            <div>
              <h4 className="text-[13.5px] font-semibold text-[#1F1F1F]">
                Onde a sua assinatura vai reflectir automaticamente
              </h4>
              <p className="text-[12px] text-[#5F6368] mt-0.5">
                Apenas assinatura digital (sem carimbo), respeitando o interruptor acima.
              </p>
            </div>
            <span className="text-[11.5px] font-semibold text-[#5F6368] tabular-nums">
              {reflectionTargets.length} documento(s)
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {reflectionTargets.map((target) => (
              <div
                key={target.id}
                className="flex items-start justify-between gap-2.5 rounded-xl border border-[#E1E3E8] bg-[#F3F5F8]/45 px-3.5 py-2.5"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <span
                    className={`mt-0.5 shrink-0 ${
                      statusState === 'active'
                        ? 'text-[#1E2024]'
                        : 'text-[#6E6E73]/65'
                    }`}
                  >
                    {statusState === 'active' ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : (
                      <FileText className="w-4 h-4" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-semibold text-[#1F1F1F] leading-snug">
                      {target.label}
                    </p>
                    <p className="text-[11.5px] text-[#5F6368] mt-0.5 truncate">
                      {target.roleNote}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 text-[10.5px] font-semibold text-[#5F6368] bg-white border border-[#E1E3E8] px-2 py-0.5 rounded-md">
                  {target.format}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
