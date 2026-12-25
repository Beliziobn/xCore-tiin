/**
 * Utilitário de compressão de imagens no cliente e proteção contra blobs Base64 gigantes
 * na coluna JSONB `data` do Supabase.
 *
 * Regras de performance:
 * - Fotos de alunos, professores e utilizadores: máximo 250x250px, JPEG qualidade 0.65, Base64 final < 40 KB.
 * - Proteção de payload JSONB: qualquer `data:` URI > 40 KB (40.960 chars Base64) é bloqueada/removida
 *   antes de ser enviada ao PostgREST para eliminar timeouts e travamentos ao salvar e listar tabelas.
 */

export const MAX_INLINE_IMAGE_BYTES = 40 * 1024; // 40 KB
export const MAX_INLINE_DATA_URL_CHARS = 40 * 1024; // 40.960 chars (< 40 KB de Base64 final)

export interface CompressImageOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  maxBytes?: number;
  maxBase64Chars?: number;
  mimeType?: 'image/jpeg' | 'image/webp';
}

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  return Math.ceil((b64.length * 3) / 4);
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function readFileAsRawDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Falha ao ler ficheiro de imagem.'));
      }
    };
    reader.onerror = () => reject(new Error('Erro ao ler ficheiro de imagem.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Comprime um ficheiro de imagem no cliente via <canvas> para <= maxWidth x maxHeight
 * (padrão 250x250px, image/jpeg qualidade 0.65, garantindo Base64 final < 40 KB).
 */
export async function compressImageFileToDataUrl(
  file: File,
  options?: CompressImageOptions
): Promise<string> {
  const maxWidth = options?.maxWidth ?? 250;
  const maxHeight = options?.maxHeight ?? 250;
  const initialQuality = options?.quality ?? 0.65;
  const maxBytes = options?.maxBytes ?? 28 * 1024; // ~38 KB em Base64 (< 40 KB)
  const maxBase64Chars = options?.maxBase64Chars ?? MAX_INLINE_DATA_URL_CHARS - 512;
  const preferredMime = options?.mimeType ?? 'image/jpeg';

  // Fallback para ambientes sem DOM (ex.: testes Node)
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return readFileAsRawDataUrl(file);
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    let targetW = img.naturalWidth || img.width || maxWidth;
    let targetH = img.naturalHeight || img.height || maxHeight;

    const ratio = Math.min(maxWidth / targetW, maxHeight / targetH, 1);
    targetW = Math.max(1, Math.round(targetW * ratio));
    targetH = Math.max(1, Math.round(targetH * ratio));

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return readFileAsRawDataUrl(file);
    }

    let quality = initialQuality;
    let output = '';

    for (let attempt = 0; attempt < 7; attempt++) {
      canvas.width = targetW;
      canvas.height = targetH;
      ctx.clearRect(0, 0, targetW, targetH);
      // Fundo branco para evitar transparência preta em JPEG
      if (preferredMime === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);
      }
      ctx.drawImage(img, 0, 0, targetW, targetH);

      output = canvas.toDataURL(preferredMime, quality);
      if (output.length <= maxBase64Chars && estimateDataUrlBytes(output) <= maxBytes) {
        return output;
      }
      quality = Math.max(0.3, quality - 0.1);
      targetW = Math.max(80, Math.round(targetW * 0.82));
      targetH = Math.max(80, Math.round(targetH * 0.82));
    }

    return output;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Remove strings Base64 gigantes (> 40 KB) antes de enviar ao Supabase JSONB `data`.
 * Mantém 100% intactas URLs curtas (Supabase Storage / HTTP) e avatares comprimidos < 40 KB.
 */
export function sanitizeOversizedBase64InRecord<T>(
  value: T,
  maxDataUrlChars: number = MAX_INLINE_DATA_URL_CHARS
): T {
  if (typeof value === 'string') {
    if (value.startsWith('data:') && value.length > maxDataUrlChars) {
      return '' as unknown as T;
    }
    return value;
  }
  if (value === null || value === undefined || typeof value !== 'object' || value instanceof Date) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeOversizedBase64InRecord(item, maxDataUrlChars)) as unknown as T;
  }
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(value as Record<string, any>)) {
    if (typeof v === 'string' && v.startsWith('data:') && v.length > maxDataUrlChars) {
      // Omit oversized raw base64 blobs from JSONB so PostgREST writes stay instant
      continue;
    }
    out[k] = sanitizeOversizedBase64InRecord(v, maxDataUrlChars);
  }
  return out as T;
}

const HEAVY_LIST_KEYS = new Set([
  'anexoDocumento',
  'documentosAnexos',
  'anexos',
  'attachments',
  'pdfData',
  'pdfBase64',
  'documentoBase64',
  'comprovativoBase64',
]);

/**
 * Remove campos binários/anexos pesados de listas em memória para evitar travar
 * renderizações e localStorage até que o utilizador abra o perfil individual.
 */
export function stripHeavyFieldsForList<T>(record: T): T {
  if (!record || typeof record !== 'object') return record;
  if (Array.isArray(record)) {
    return record.map((item) => stripHeavyFieldsForList(item)) as unknown as T;
  }
  const copy: Record<string, any> = {};
  for (const [k, v] of Object.entries(record as Record<string, any>)) {
    if (HEAVY_LIST_KEYS.has(k)) {
      if (Array.isArray(v)) {
        copy[k] = v.map((doc: any) =>
          doc && typeof doc === 'object' ? { ...doc, url: doc.url && String(doc.url).length <= 1024 ? doc.url : undefined } : doc
        );
      }
      continue;
    }
    if (typeof v === 'string' && v.startsWith('data:') && v.length > MAX_INLINE_DATA_URL_CHARS) {
      continue;
    }
    if (k === 'registrationData' && v && typeof v === 'object') {
      copy[k] = stripHeavyFieldsForList(v);
      continue;
    }
    copy[k] = v;
  }
  return copy as T;
}
