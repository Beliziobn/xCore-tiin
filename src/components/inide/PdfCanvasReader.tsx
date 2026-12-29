import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  RotateCw,
  FileWarning,
  Scan,
  ArrowLeftRight,
} from 'lucide-react';
import type * as PdfJsTypes from 'pdfjs-dist';
import { downloadPdfFileSafely, hasPdfMagicBytes } from './inidePdfDownload';

export { downloadPdfFileSafely };

let pdfJsPromise: Promise<typeof PdfJsTypes> | null = null;
async function loadPdfJs(): Promise<typeof PdfJsTypes> {
  if (!pdfJsPromise) {
    pdfJsPromise = import('pdfjs-dist').then((mod) => {
      if (typeof window !== 'undefined' && mod.GlobalWorkerOptions) {
        mod.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
      }
      return mod;
    });
  }
  return pdfJsPromise;
}

export interface PdfCanvasReaderProps {
  src?: string;
  fileName?: string;
  title?: string;
  emptyNote?: string;
  officialSourceUrl?: string;
  fitModeDefault?: 'page' | 'width';
  showToolbar?: boolean;
  onRequestUpload?: () => void;
  canSupply?: boolean;
  externalFullscreenOpen?: boolean;
  onExternalFullscreenChange?: (open: boolean) => void;
  className?: string;
}

async function fetchPdfBytesWithRetry(src: string, retries = 1): Promise<Uint8Array> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const resp = await fetch(src, {
        method: 'GET',
        headers: { Accept: 'application/pdf,*/*' },
      });
      if (!resp.ok) {
        if ((resp.status === 429 || resp.status >= 500) && attempt < retries) {
          await new Promise((r) => setTimeout(r, 550));
          continue;
        }
        throw new Error(`HTTP_${resp.status}`);
      }
      const ctype = (resp.headers.get('content-type') || '').toLowerCase();
      if (ctype.includes('text/html') || ctype.includes('application/json')) {
        throw new Error('INVALID_PDF_RESPONSE');
      }
      const buf = await resp.arrayBuffer();
      const bytes = new Uint8Array(buf);
      if (!hasPdfMagicBytes(bytes)) {
        throw new Error('INVALID_PDF_MAGIC');
      }
      return bytes;
    } catch (err: any) {
      lastErr = err;
      if (
        attempt >= retries ||
        err?.message === 'INVALID_PDF_RESPONSE' ||
        err?.message === 'INVALID_PDF_MAGIC' ||
        err?.message === 'HTTP_404' ||
        err?.message === 'HTTP_403'
      ) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 550));
    }
  }
  throw lastErr || new Error('FETCH_FAILED');
}

export const PdfCanvasReader: React.FC<PdfCanvasReaderProps> = ({
  src,
  fileName = 'documento-inide.pdf',
  title = 'Documento PDF',
  emptyNote,
  officialSourceUrl,
  fitModeDefault = 'width',
  showToolbar = true,
  onRequestUpload,
  canSupply = false,
  externalFullscreenOpen,
  onExternalFullscreenChange,
  className = '',
}) => {
  const [pdfDoc, setPdfDoc] = useState<PdfJsTypes.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState<number>(0);
  const [pageNumber, setPageNumber] = useState<number>(1);
  const [zoom, setZoom] = useState<number>(1);
  const [fitMode, setFitMode] = useState<'page' | 'width'>(fitModeDefault);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [internalFullscreen, setInternalFullscreen] = useState<boolean>(false);
  const [downloading, setDownloading] = useState<boolean>(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  const isFullscreen =
    typeof externalFullscreenOpen === 'boolean' ? externalFullscreenOpen : internalFullscreen;

  const setFullscreen = useCallback(
    (next: boolean) => {
      if (typeof externalFullscreenOpen === 'boolean') {
        onExternalFullscreenChange?.(next);
      } else {
        setInternalFullscreen(next);
      }
    },
    [externalFullscreenOpen, onExternalFullscreenChange]
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fsCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportBoxRef = useRef<HTMLDivElement | null>(null);
  const fsBoxRef = useRef<HTMLDivElement | null>(null);
  const renderTaskRef = useRef<PdfJsTypes.RenderTask | null>(null);

  useEffect(() => {
    if (!src) {
      setPdfDoc(null);
      setNumPages(0);
      setPageNumber(1);
      setErrorMsg(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    let activeTask: PdfJsTypes.PDFDocumentLoadingTask | null = null;
    let fallbackTask: PdfJsTypes.PDFDocumentLoadingTask | null = null;
    setLoading(true);
    setErrorMsg(null);
    setDownloadError(null);
    setPageNumber(1);

    const destroyTaskSafely = (task: PdfJsTypes.PDFDocumentLoadingTask | null) => {
      try {
        void task?.destroy?.();
      } catch {}
    };

    const loadViaDirectFetch = async () => {
      try {
        const [pdfjsLib, bytes] = await Promise.all([
          loadPdfJs(),
          fetchPdfBytesWithRetry(src, 1),
        ]);
        if (cancelled) return;
        fallbackTask = pdfjsLib.getDocument({ data: bytes });
        const doc = await fallbackTask.promise;
        if (cancelled) {
          destroyTaskSafely(fallbackTask);
          return;
        }
        setPdfDoc(doc);
        setNumPages(doc.numPages || 1);
        setLoading(false);
      } catch {
        if (cancelled) return;
        setPdfDoc(null);
        setNumPages(0);
        setErrorMsg('Não foi possível carregar este documento oficial neste momento. Verifique a ligação e tente novamente.');
        setLoading(false);
      }
    };

    const startPdfLoad = async () => {
      try {
        const pdfjsLib = await loadPdfJs();
        if (cancelled) return;
        activeTask = pdfjsLib.getDocument({
          url: src,
          withCredentials: false,
        });

        const doc = await activeTask.promise;
        if (cancelled) {
          destroyTaskSafely(activeTask);
          return;
        }
        setPdfDoc(doc);
        setNumPages(doc.numPages || 1);
        setLoading(false);
      } catch {
        if (cancelled) return;
        if (src.startsWith('data:application/pdf') || src.startsWith('blob:')) {
          setPdfDoc(null);
          setNumPages(0);
          setErrorMsg('Não foi possível abrir o documento PDF.');
          setLoading(false);
          return;
        }
        void loadViaDirectFetch();
      }
    };

    void startPdfLoad();

    return () => {
      cancelled = true;
      destroyTaskSafely(activeTask);
      destroyTaskSafely(fallbackTask);
    };
  }, [src, reloadNonce]);

  const renderCurrentPage = useCallback(
    async (targetCanvas: HTMLCanvasElement | null, container: HTMLDivElement | null) => {
      if (!pdfDoc || !targetCanvas || !container) return;
      try {
        if (renderTaskRef.current) {
          renderTaskRef.current.cancel();
          renderTaskRef.current = null;
        }
        const page = await pdfDoc.getPage(pageNumber);
        const baseViewport = page.getViewport({ scale: 1 });
        const containerWidth = Math.max(container.clientWidth - 32, 260);
        const containerHeight = Math.max(container.clientHeight - 32, 360);

        let computedScale = containerWidth / baseViewport.width;
        if (fitMode === 'page') {
          const scaleByHeight = containerHeight / baseViewport.height;
          computedScale = Math.min(computedScale, scaleByHeight);
        }
        const finalScale = Math.max(0.4, Math.min(computedScale * zoom, 3.2));
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale: finalScale * dpr });

        targetCanvas.width = Math.floor(viewport.width);
        targetCanvas.height = Math.floor(viewport.height);
        targetCanvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
        targetCanvas.style.height = `${Math.floor(viewport.height / dpr)}px`;

        const ctx = targetCanvas.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height);

        const task = page.render({
          canvasContext: ctx,
          viewport,
          canvas: targetCanvas,
        });
        renderTaskRef.current = task;
        await task.promise;
      } catch (err: any) {
        if (err?.name !== 'RenderingCancelledException') {
          // Ignora cancelamentos durante mudança rápida de zoom/página
        }
      }
    },
    [pdfDoc, pageNumber, zoom, fitMode]
  );

  useEffect(() => {
    const target = isFullscreen ? fsCanvasRef.current : canvasRef.current;
    const container = isFullscreen ? fsBoxRef.current : viewportBoxRef.current;
    void renderCurrentPage(target, container);
  }, [renderCurrentPage, isFullscreen]);

  useEffect(() => {
    const onResize = () => {
      const target = isFullscreen ? fsCanvasRef.current : canvasRef.current;
      const container = isFullscreen ? fsBoxRef.current : viewportBoxRef.current;
      void renderCurrentPage(target, container);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [renderCurrentPage, isFullscreen]);

  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFullscreen(false);
      } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        setPageNumber((p) => Math.min(numPages || 1, p + 1));
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        setPageNumber((p) => Math.max(1, p - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen, numPages, setFullscreen]);

  const handleDownload = async () => {
    if (!src || downloading) return;
    setDownloading(true);
    setDownloadError(null);
    const ok = await downloadPdfFileSafely(src, fileName);
    setDownloading(false);
    if (!ok) {
      setDownloadError('Não foi possível descarregar o PDF neste momento. Tente novamente ou abra a fonte oficial.');
    }
  };

  if (!src) {
    return (
      <div
        className={`rounded-[24px] bg-white border border-black/[0.06] p-8 sm:p-12 text-center flex flex-col items-center justify-center min-h-[340px] ${className}`}
      >
        <div className="w-14 h-14 rounded-2xl bg-[#F2F2F7] text-[#f75142] flex items-center justify-center mb-4">
          <FileWarning className="w-7 h-7" />
        </div>
        <h3 className="text-base sm:text-lg font-semibold text-[#232529] mb-1.5">
          Ficheiro PDF ainda não associado
        </h3>
        <p className="text-sm text-[#6E6E73] max-w-md mb-5">
          {emptyNote ||
            'Este documento está registado na estrutura oficial do acervo INIDE. Associe um ficheiro PDF por carregamento directo ou importação por URL.'}
        </p>
        {canSupply && onRequestUpload && (
          <button
            type="button"
            onClick={onRequestUpload}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#f75142] text-white text-sm font-semibold hover:bg-[#e04133] transition-colors cursor-pointer"
          >
            Carregar ou Importar PDF
          </button>
        )}
      </div>
    );
  }

  const renderViewerBody = (isFs: boolean) => (
    <div
      className={`flex flex-col ${
        isFs
          ? 'fixed inset-0 z-[160] bg-[#1C1C1E] text-white'
          : `rounded-[24px] bg-[#E8E8ED] border border-black/[0.06] overflow-hidden ${className}`
      }`}
    >
      {showToolbar && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2.5 border-b ${
            isFs
              ? 'bg-[#2C2C2E] border-white/10 text-white'
              : 'bg-white border-black/[0.06] text-[#232529]'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              disabled={pageNumber <= 1 || !pdfDoc}
              onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors disabled:opacity-35 cursor-pointer ${
                isFs ? 'hover:bg-white/10' : 'hover:bg-[#F2F2F7]'
              }`}
              title="Página anterior"
              aria-label="Página anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs sm:text-sm font-medium tabular-nums px-1.5 whitespace-nowrap">
              {numPages > 0 ? `${pageNumber} / ${numPages}` : '—'}
            </span>
            <button
              type="button"
              disabled={!pdfDoc || pageNumber >= numPages}
              onClick={() => setPageNumber((p) => Math.min(numPages, p + 1))}
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors disabled:opacity-35 cursor-pointer ${
                isFs ? 'hover:bg-white/10' : 'hover:bg-[#F2F2F7]'
              }`}
              title="Próxima página"
              aria-label="Próxima página"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                isFs ? 'hover:bg-white/10' : 'hover:bg-[#F2F2F7]'
              }`}
              title="Reduzir zoom"
              aria-label="Reduzir zoom"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="text-xs font-semibold tabular-nums min-w-[42px] text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))))}
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                isFs ? 'hover:bg-white/10' : 'hover:bg-[#F2F2F7]'
              }`}
              title="Aumentar zoom"
              aria-label="Aumentar zoom"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => {
                setFitMode((m) => (m === 'width' ? 'page' : 'width'));
                setZoom(1);
              }}
              className={`px-2.5 h-8 rounded-full text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer ${
                isFs ? 'bg-white/10 hover:bg-white/20' : 'bg-[#F2F2F7] hover:bg-[#E5E5EA]'
              }`}
              title={fitMode === 'width' ? 'Ajustar à página inteira' : 'Ajustar à largura'}
            >
              {fitMode === 'width' ? (
                <>
                  <Scan className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Página</span>
                </>
              ) : (
                <>
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Largura</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleDownload}
              disabled={downloading}
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                isFs ? 'hover:bg-white/10' : 'hover:bg-[#F2F2F7]'
              }`}
              title="Descarregar PDF"
              aria-label="Descarregar PDF"
            >
              {downloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setFullscreen(!isFs)}
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                isFs ? 'bg-[#f75142] text-white hover:bg-[#e04133]' : 'hover:bg-[#F2F2F7]'
              }`}
              title={isFs ? 'Sair de ecrã inteiro (Esc)' : 'Ecrã inteiro'}
              aria-label={isFs ? 'Sair de ecrã inteiro' : 'Ecrã inteiro'}
            >
              {isFs ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </div>
        </div>
      )}

      {downloadError && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2 text-xs font-medium border-b ${
            isFs
              ? 'bg-[#3a1f1d] border-[#f75142]/40 text-white'
              : 'bg-[#fff5f4] border-[#f75142]/20 text-[#c83a2d]'
          }`}
        >
          <span>{downloadError}</span>
          <div className="flex items-center gap-2">
            {officialSourceUrl && (
              <a
                href={officialSourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold whitespace-nowrap"
              >
                Abrir fonte oficial
              </a>
            )}
            <button
              type="button"
              onClick={() => setDownloadError(null)}
              className="opacity-70 hover:opacity-100 cursor-pointer font-semibold"
            >
              Fechar
            </button>
          </div>
        </div>
      )}

      <div
        ref={isFs ? fsBoxRef : viewportBoxRef}
        className={`relative flex-1 overflow-auto flex items-start justify-center p-3 sm:p-5 ${
          isFs ? 'h-[calc(100dvh-56px)]' : 'min-h-[460px] max-h-[78dvh]'
        }`}
      >
        {loading && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-white/70 backdrop-blur-[2px] z-10 text-[#232529]">
            <Loader2 className="w-6 h-6 animate-spin text-[#f75142]" />
            <span className="text-xs sm:text-sm font-medium">A abrir {title}...</span>
          </div>
        )}

        {errorMsg && !loading && (
          <div className="my-auto max-w-md rounded-2xl bg-white p-6 text-center shadow-sm border border-black/[0.06] text-[#232529]">
            <FileWarning className="w-8 h-8 text-[#f75142] mx-auto mb-2.5" />
            <p className="text-sm font-medium mb-4">{errorMsg}</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setReloadNonce((n) => n + 1)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#232529] text-white text-xs font-semibold hover:opacity-90 cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                Tentar novamente
              </button>
              {officialSourceUrl && (
                <a
                  href={officialSourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#F2F2F7] text-[#232529] text-xs font-semibold hover:bg-[#E5E5EA]"
                >
                  <Download className="w-3.5 h-3.5" />
                  Abrir fonte oficial
                </a>
              )}
            </div>
          </div>
        )}

        {!errorMsg && (
          <canvas
            ref={isFs ? fsCanvasRef : canvasRef}
            className="bg-white rounded-lg shadow-[0_8px_28px_rgba(0,0,0,0.14)] mx-auto block"
          />
        )}
      </div>
    </div>
  );

  return (
    <>
      {renderViewerBody(false)}
      {isFullscreen && typeof document !== 'undefined' && createPortal(renderViewerBody(true), document.body)}
    </>
  );
};
