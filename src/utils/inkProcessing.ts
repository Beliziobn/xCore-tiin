/**
 * Motor de processamento e desenho de assinatura digital (APENAS assinatura — sem carimbos).
 * Usa exclusivamente Canvas 2D nativo do browser, sem dependências externas.
 */

export type SignatureInkTone = 'azul' | 'preto' | 'original';

export interface PenStrokePoint {
  x: number;
  y: number;
  time: number;
  pressure: number;
  width: number;
}

export interface PenStrokeState {
  lastPoint: PenStrokePoint;
  lastMidX: number;
  lastMidY: number;
  color: string;
  baseWidth: number;
}

const MAX_SIGNATURE_WIDTH = 760;
const MAX_SIGNATURE_HEIGHT = 320;

const BLUE_INK_RGB: readonly [number, number, number] = [20, 48, 128];
const BLACK_INK_RGB: readonly [number, number, number] = [18, 20, 24];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function computeStrokeWidth(
  baseWidth: number,
  distance: number,
  dtMs: number,
  pressure: number
): number {
  const velocity = dtMs > 0 ? distance / dtMs : 0;
  // Velocidade maior afina o traço; pressão maior engrossa suavemente.
  const velocityFactor = clamp(1.18 - velocity * 0.38, 0.58, 1.18);
  const pressureFactor = pressure > 0 ? clamp(0.55 + pressure * 0.9, 0.65, 1.45) : 1;
  return clamp(baseWidth * velocityFactor * pressureFactor, Math.max(1.2, baseWidth * 0.45), baseWidth * 1.55);
}

/**
 * Inicia um traço suave de caneta digital no contexto Canvas 2D.
 */
export function beginPenStroke(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  pressure = 0.5,
  color = '#121418',
  baseWidth = 3.2
): PenStrokeState {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const initialWidth = computeStrokeWidth(baseWidth, 0, 16, pressure);

  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.arc(x, y, initialWidth * 0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const lastPoint: PenStrokePoint = {
    x,
    y,
    time: now,
    pressure,
    width: initialWidth,
  };

  return {
    lastPoint,
    lastMidX: x,
    lastMidY: y,
    color,
    baseWidth,
  };
}

/**
 * Continua o traço de caneta usando curvas quadráticas suaves com variação de espessura
 * por velocidade e pressão do ponteiro/estilete.
 */
export function continuePenStroke(
  ctx: CanvasRenderingContext2D,
  state: PenStrokeState,
  x: number,
  y: number,
  pressure = 0.5
): PenStrokeState {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const dx = x - state.lastPoint.x;
  const dy = y - state.lastPoint.y;
  const dist = Math.hypot(dx, dy);

  if (dist < 0.75) {
    return state;
  }

  const dt = Math.max(1, now - state.lastPoint.time);
  const rawWidth = computeStrokeWidth(state.baseWidth, dist, dt, pressure);
  // Suavização exponencial para evitar saltos bruscos de espessura.
  const smoothWidth = state.lastPoint.width * 0.65 + rawWidth * 0.35;

  const midX = (state.lastPoint.x + x) * 0.5;
  const midY = (state.lastPoint.y + y) * 0.5;

  ctx.save();
  ctx.strokeStyle = state.color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = smoothWidth;
  ctx.beginPath();
  ctx.moveTo(state.lastMidX, state.lastMidY);
  ctx.quadraticCurveTo(state.lastPoint.x, state.lastPoint.y, midX, midY);
  ctx.stroke();
  ctx.restore();

  return {
    ...state,
    lastPoint: { x, y, time: now, pressure, width: smoothWidth },
    lastMidX: midX,
    lastMidY: midY,
  };
}

/**
 * Conclui o último segmento do traço para evitar pontas truncadas.
 */
export function finishPenStroke(ctx: CanvasRenderingContext2D, state: PenStrokeState | null): void {
  if (!state) return;
  ctx.save();
  ctx.strokeStyle = state.color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(1.2, state.lastPoint.width * 0.85);
  ctx.beginPath();
  ctx.moveTo(state.lastMidX, state.lastMidY);
  ctx.lineTo(state.lastPoint.x, state.lastPoint.y);
  ctx.stroke();
  ctx.restore();
}

/**
 * Recorta um canvas transparente à volta dos píxeis visíveis com margem configurável.
 */
export function cropTransparentCanvas(
  sourceCanvas: HTMLCanvasElement,
  padding = 8
): HTMLCanvasElement {
  const width = sourceCanvas.width;
  const height = sourceCanvas.height;
  if (width === 0 || height === 0) return sourceCanvas;

  const ctx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return sourceCanvas;

  const data = ctx.getImageData(0, 0, width, height).data;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x++) {
      const alpha = data[rowOffset + x * 4 + 3];
      if (alpha > 12) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return sourceCanvas;
  }

  const pad = Math.max(0, Math.round(padding));
  const sx = Math.max(0, minX - pad);
  const sy = Math.max(0, minY - pad);
  const sw = Math.min(width - sx, maxX - minX + 1 + pad * 2);
  const sh = Math.min(height - sy, maxY - minY + 1 + pad * 2);

  const out = document.createElement('canvas');
  out.width = Math.max(1, sw);
  out.height = Math.max(1, sh);
  const outCtx = out.getContext('2d');
  if (!outCtx) return sourceCanvas;
  outCtx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
  return out;
}

/**
 * Remove fundo de papel / sombras cinzentas de fotos carregadas e reforça o traço
 * da assinatura no tom selecionado ('azul' | 'preto' | 'original').
 */
export function processSignatureImage(
  sourceCanvas: HTMLCanvasElement,
  tone: SignatureInkTone = 'preto'
): HTMLCanvasElement {
  const width = sourceCanvas.width;
  const height = sourceCanvas.height;
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) return sourceCanvas;

  ctx.drawImage(sourceCanvas, 0, 0);
  const imgData = ctx.getImageData(0, 0, width, height);
  const pixels = imgData.data;

  // Detecta se a imagem já tem transparência relevante (PNG recortado / desenho no canvas)
  let transparentCount = 0;
  const sampleStep = Math.max(1, Math.floor((width * height) / 4000));
  let sampled = 0;
  let lumSum = 0;
  let brightLumSum = 0;
  let brightCount = 0;

  for (let i = 0; i < pixels.length; i += sampleStep * 4) {
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    const a = pixels[i + 3];
    sampled++;
    if (a < 40) {
      transparentCount++;
    } else {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      lumSum += lum;
      if (lum >= 165) {
        brightLumSum += lum;
        brightCount++;
      }
    }
  }

  const hasAlphaBackground = sampled > 0 && transparentCount / sampled > 0.15;
  const avgLum = sampled > transparentCount ? lumSum / (sampled - transparentCount) : 255;
  const bgEst =
    brightCount > 10 ? brightLumSum / brightCount : Math.max(195, avgLum);
  // Threshold adaptativo suave para remover papel branco/cinzento com sombra leve
  const paperCutoff = Math.min(238, Math.max(158, bgEst - 28));
  const inkFullCutoff = Math.max(45, paperCutoff - 88);

  const targetRgb = tone === 'azul' ? BLUE_INK_RGB : BLACK_INK_RGB;

  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    const a = pixels[i + 3];

    if (a <= 10) {
      pixels[i + 3] = 0;
      continue;
    }

    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);

    let nextAlpha = a;
    if (!hasAlphaBackground) {
      // Para fotos em papel: píxeis claros de baixa saturação viram transparentes.
      if (lum >= paperCutoff && chroma < 38) {
        pixels[i + 3] = 0;
        continue;
      }
      if (lum > inkFullCutoff && chroma < 48) {
        const t = clamp((paperCutoff - lum) / Math.max(1, paperCutoff - inkFullCutoff), 0, 1);
        nextAlpha = Math.round(a * Math.pow(t, 0.85));
      } else {
        nextAlpha = Math.min(255, Math.round(a * 1.15));
      }
      if (nextAlpha < 18) {
        pixels[i + 3] = 0;
        continue;
      }
    }

    if (tone !== 'original') {
      // Reforça contraste e aplica o tom escolhido (preto oficial por defeito).
      const darkness = hasAlphaBackground ? 1 : clamp(1.22 - lum / 255, 0.65, 1);
      pixels[i] = Math.round(targetRgb[0] * darkness);
      pixels[i + 1] = Math.round(targetRgb[1] * darkness);
      pixels[i + 2] = Math.round(targetRgb[2] * darkness);
      pixels[i + 3] = Math.min(255, hasAlphaBackground ? a : Math.round(nextAlpha * 1.12));
    } else {
      pixels[i + 3] = nextAlpha;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return cropTransparentCanvas(out, 8);
}

function readInputAsDataUrl(input: File | string): Promise<string> {
  if (typeof input === 'string') {
    return Promise.resolve(input);
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Não foi possível ler o ficheiro de assinatura.'));
      }
    };
    reader.onerror = () => reject(new Error('Erro ao carregar a imagem da assinatura.'));
    reader.readAsDataURL(input);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Imagem de assinatura inválida ou corrompida.'));
    img.src = src;
  });
}

/**
 * Lê um File ou dataURL de assinatura, redimensiona (máx. 760×320), remove o fundo de papel
 * e devolve um PNG transparente em base64 recortado ao traço.
 */
export async function processUploadedInkAsset(
  input: File | string,
  kind: 'signature' = 'signature',
  tone: SignatureInkTone = 'preto'
): Promise<string> {
  if (kind !== 'signature') {
    throw new Error('Apenas o processamento de assinatura digital é suportado.');
  }

  if (typeof File !== 'undefined' && input instanceof File) {
    const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
    if (!allowed.includes((input.type || '').toLowerCase())) {
      throw new Error('Formato não suportado. Use PNG, JPEG ou WebP.');
    }
    if (input.size > 6 * 1024 * 1024) {
      throw new Error('A imagem é demasiado grande (máximo 6 MB).');
    }
  }

  const dataUrl = await readInputAsDataUrl(input);
  const img = await loadImageElement(dataUrl);

  const srcW = img.naturalWidth || img.width || 1;
  const srcH = img.naturalHeight || img.height || 1;
  const scale = Math.min(1, MAX_SIGNATURE_WIDTH / srcW, MAX_SIGNATURE_HEIGHT / srcH);
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = targetW;
  workCanvas.height = targetH;
  const workCtx = workCanvas.getContext('2d');
  if (!workCtx) {
    throw new Error('Canvas 2D indisponível neste dispositivo.');
  }

  workCtx.drawImage(img, 0, 0, targetW, targetH);
  const processed = processSignatureImage(workCanvas, tone);

  // Garante limites finais após recorte
  let finalCanvas = processed;
  if (processed.width > MAX_SIGNATURE_WIDTH || processed.height > MAX_SIGNATURE_HEIGHT) {
    const finalScale = Math.min(
      MAX_SIGNATURE_WIDTH / processed.width,
      MAX_SIGNATURE_HEIGHT / processed.height
    );
    finalCanvas = document.createElement('canvas');
    finalCanvas.width = Math.max(1, Math.round(processed.width * finalScale));
    finalCanvas.height = Math.max(1, Math.round(processed.height * finalScale));
    const finalCtx = finalCanvas.getContext('2d');
    if (finalCtx) {
      finalCtx.drawImage(processed, 0, 0, finalCanvas.width, finalCanvas.height);
    }
  }

  return finalCanvas.toDataURL('image/png');
}

/**
 * Detecta se uma assinatura em dataURL contém píxeis de cor (ex.: tinta azul antiga),
 * útil para normalizar automaticamente para preto oficial.
 */
export async function hasNonBlackInk(dataUrl: string): Promise<boolean> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return false;
  try {
    const img = await loadImageElement(dataUrl);
    const canvas = document.createElement('canvas');
    const maxDim = 240;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    canvas.width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    canvas.height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return false;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let coloredPixels = 0;
    let visiblePixels = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 40) continue;
      visiblePixels++;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      if (chroma > 35) coloredPixels++;
    }
    return visiblePixels > 10 && coloredPixels / visiblePixels > 0.08;
  } catch {
    return false;
  }
}

/**
 * Validação leve de data URL de assinatura permitida no cliente (PNG/JPEG/WebP até 450 KB de string).
 */
export function isSafeSignatureDataUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (!value || value.length > 450_000) return false;
  return /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(value);
}
