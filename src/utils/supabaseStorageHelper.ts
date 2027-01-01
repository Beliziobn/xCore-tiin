/**
 * Private Supabase Storage Helper for Photos & Attachments (SIGRE)
 *
 * Uses short-lived signed URLs (`createSignedUrl(path, 3600)`) cached in memory
 * for 50 minutes, strict MIME + extension whitelisting, 10 MB size cap, and
 * folder-scoped paths aligned with `storage.objects` RLS policies.
 */

import { getSupabaseClient, isSupabaseConfigured } from '../supabase';

const DEFAULT_BUCKET = 'sigre-uploads';

export const MAX_STORAGE_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
export const SIGNED_URL_TTL_SECONDS = 3600; // 1 hora
export const SIGNED_URL_CACHE_TTL_MS = 50 * 60 * 1000; // 50 minutos

const BLOCKED_MIMES = new Set([
  'image/svg+xml',
  'text/html',
  'application/xhtml+xml',
  'application/javascript',
  'text/javascript',
  'application/x-javascript',
  'application/x-msdownload',
  'application/x-msdos-program',
  'application/x-executable',
  'application/x-sh',
  'application/x-csh',
  'application/x-httpd-php',
]);

const BLOCKED_EXTENSIONS = new Set([
  'svg',
  'svgz',
  'html',
  'htm',
  'xhtml',
  'js',
  'mjs',
  'cjs',
  'php',
  'exe',
  'bat',
  'cmd',
  'sh',
  'ps1',
  'msi',
  'apk',
  'jar',
  'vbs',
  'scr',
  'dll',
]);

export const STRICT_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const STRICT_IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp']);

export const STRICT_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/x-m4a',
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
]);
export const STRICT_AUDIO_EXTENSIONS = new Set(['webm', 'ogg', 'm4a', 'mp4', 'mp3', 'wav']);

export const STRICT_DOCUMENT_MIMES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/msword',
  'application/vnd.ms-excel',
]);
export const STRICT_DOCUMENT_EXTENSIONS = new Set(['pdf', 'docx', 'xlsx', 'doc', 'xls']);

const ALL_ALLOWED_MIMES = new Set([
  ...STRICT_IMAGE_MIMES,
  ...STRICT_AUDIO_MIMES,
  ...STRICT_DOCUMENT_MIMES,
]);
const ALL_ALLOWED_EXTENSIONS = new Set([
  ...STRICT_IMAGE_EXTENSIONS,
  ...STRICT_AUDIO_EXTENSIONS,
  ...STRICT_DOCUMENT_EXTENSIONS,
]);

interface CachedSignedUrlEntry {
  url: string;
  expiresAt: number;
}

const signedUrlCache = new Map<string, CachedSignedUrlEntry>();

export function clearSignedUrlCache(): void {
  signedUrlCache.clear();
}

export function getSignedUrlCacheSize(): number {
  return signedUrlCache.size;
}

export function formatStorageReference(bucket: string, storagePath: string): string {
  const cleanBucket = String(bucket || '').trim();
  const cleanPath = String(storagePath || '').trim().replace(/^\/+/, '');
  if (!cleanBucket || !cleanPath) return '';
  return `storage://${cleanBucket}/${cleanPath}`;
}

export function parseStorageReference(
  value?: string | null
): { bucket: string; path: string } | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('storage://')) {
    const rest = trimmed.slice('storage://'.length);
    const slashIdx = rest.indexOf('/');
    if (slashIdx <= 0 || slashIdx === rest.length - 1) return null;
    const bucket = rest.slice(0, slashIdx).trim();
    const path = rest.slice(slashIdx + 1).replace(/^\/+/, '').trim();
    return bucket && path ? { bucket, path } : null;
  }

  // Retrocompatibilidade com signed/public URLs já guardadas no Supabase
  const match = trimmed.match(/\/storage\/v1\/object\/(?:sign|public|authenticated)\/([^/?#]+)\/([^?#]+)/i);
  if (match && match[1] && match[2]) {
    try {
      const bucket = decodeURIComponent(match[1]).trim();
      const path = decodeURIComponent(match[2]).replace(/^\/+/, '').trim();
      return bucket && path ? { bucket, path } : null;
    } catch {
      return null;
    }
  }

  return null;
}

function normalizeBaseMime(rawMime?: string): string {
  return String(rawMime || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
}

function extractFileExtension(fileName?: string): string {
  const clean = String(fileName || '').trim().toLowerCase();
  const baseName = clean.split('?')[0].split('#')[0];
  const lastDot = baseName.lastIndexOf('.');
  if (lastDot < 0 || lastDot === baseName.length - 1) return '';
  return baseName.slice(lastDot + 1).trim();
}

export interface UploadValidationResult {
  ok: boolean;
  error?: string;
  mimeType: string;
  extension: string;
}

/**
 * Validação estrita de upload: bloqueia SVG, HTML e executáveis, impõe limite de 10 MB
 * e exige simultaneamente MIME válido E extensão válida na whitelist.
 */
export function validateUploadFileStrict(params: {
  file: Blob | File;
  fileName?: string;
  kind?: 'image' | 'audio' | 'document' | 'auto';
  maxBytes?: number;
}): UploadValidationResult {
  const { file, kind = 'auto', maxBytes = MAX_STORAGE_UPLOAD_BYTES } = params;
  const resolvedName = String(params.fileName || (file instanceof File ? file.name : '') || '').trim();
  const mimeType = normalizeBaseMime(file.type);
  const extension = extractFileExtension(resolvedName);

  if (file.size <= 0) {
    return {
      ok: false,
      error: 'O ficheiro está vazio.',
      mimeType,
      extension,
    };
  }

  if (file.size > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    return {
      ok: false,
      error: `O ficheiro ultrapassa o limite máximo de ${maxMb} MB.`,
      mimeType,
      extension,
    };
  }

  if (BLOCKED_MIMES.has(mimeType) || BLOCKED_EXTENSIONS.has(extension)) {
    return {
      ok: false,
      error: 'Tipo de ficheiro bloqueado por motivos de segurança (SVG, HTML ou executável).',
      mimeType,
      extension,
    };
  }

  if (kind === 'image') {
    if (!STRICT_IMAGE_MIMES.has(mimeType) || !STRICT_IMAGE_EXTENSIONS.has(extension)) {
      return {
        ok: false,
        error: 'Formato de imagem inválido. Utilize apenas JPG, PNG ou WebP válidos.',
        mimeType,
        extension,
      };
    }
    return { ok: true, mimeType, extension };
  }

  if (kind === 'audio') {
    if (!STRICT_AUDIO_MIMES.has(mimeType) || !STRICT_AUDIO_EXTENSIONS.has(extension)) {
      return {
        ok: false,
        error: 'Formato de áudio inválido. Utilize apenas WebM, OGG, M4A, MP3 ou WAV.',
        mimeType,
        extension,
      };
    }
    return { ok: true, mimeType, extension };
  }

  if (kind === 'document') {
    if (!STRICT_DOCUMENT_MIMES.has(mimeType) || !STRICT_DOCUMENT_EXTENSIONS.has(extension)) {
      return {
        ok: false,
        error: 'Apenas documentos PDF, DOC, DOCX, XLS ou XLSX válidos são permitidos (até 10 MB).',
        mimeType,
        extension,
      };
    }
    return { ok: true, mimeType, extension };
  }

  // Modo 'auto': exige correspondência de categoria (MIME e extensão ambos na mesma whitelist)
  const matchesImage = STRICT_IMAGE_MIMES.has(mimeType) && STRICT_IMAGE_EXTENSIONS.has(extension);
  const matchesAudio = STRICT_AUDIO_MIMES.has(mimeType) && STRICT_AUDIO_EXTENSIONS.has(extension);
  const matchesDoc = STRICT_DOCUMENT_MIMES.has(mimeType) && STRICT_DOCUMENT_EXTENSIONS.has(extension);
  if (
    !ALL_ALLOWED_MIMES.has(mimeType) ||
    !ALL_ALLOWED_EXTENSIONS.has(extension) ||
    (!matchesImage && !matchesAudio && !matchesDoc)
  ) {
    return {
      ok: false,
      error: 'Formato de ficheiro não permitido. Envie apenas imagens (JPG/PNG/WebP), áudio ou documentos (PDF/DOCX/XLSX).',
      mimeType,
      extension,
    };
  }

  return { ok: true, mimeType, extension };
}

export async function resolveSignedStorageUrl(
  client: {
    storage: {
      from: (bucket: string) => {
        createSignedUrl: (
          path: string,
          expiresIn: number
        ) => Promise<{ data: { signedUrl?: string } | null; error: { message?: string } | null }>;
      };
    };
  },
  bucket: string,
  storagePath: string,
  options?: { expiresInSeconds?: number; cacheTtlMs?: number; nowMs?: number }
): Promise<string | null> {
  const cleanBucket = String(bucket || '').trim();
  const cleanPath = String(storagePath || '').trim().replace(/^\/+/, '');
  if (!cleanBucket || !cleanPath) return null;

  const now = options?.nowMs ?? Date.now();
  const cacheKey = `${cleanBucket}::${cleanPath}`;
  const cached = signedUrlCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.url;
  }

  const expiresInSeconds = options?.expiresInSeconds ?? SIGNED_URL_TTL_SECONDS;
  const cacheTtlMs = options?.cacheTtlMs ?? SIGNED_URL_CACHE_TTL_MS;

  try {
    const { data, error } = await client.storage
      .from(cleanBucket)
      .createSignedUrl(cleanPath, expiresInSeconds);
    if (error || !data?.signedUrl) {
      return null;
    }
    signedUrlCache.set(cacheKey, {
      url: data.signedUrl,
      expiresAt: now + cacheTtlMs,
    });
    return data.signedUrl;
  } catch {
    return null;
  }
}

function readActiveSchoolIdFallback(): string {
  try {
    if (typeof localStorage === 'undefined') return '';
    const raw = localStorage.getItem('ucore_active_user');
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, any> | null;
      const candidate = parsed?.schoolId || parsed?.school_id;
      if (candidate) return String(candidate).trim();
    }
    const dirSchool = localStorage.getItem('ucore_active_director_school_id');
    return dirSchool ? dirSchool.trim() : '';
  } catch {
    return '';
  }
}

function sanitizePathSegment(value: string, fallback: string): string {
  const cleaned = String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return cleaned || fallback;
}

export interface MediaUploadResult {
  ok: boolean;
  url: string;
  path?: string;
  storageRef?: string;
  storedAs: 'storage' | 'base64-fallback';
  error?: string;
}

export function isRemoteStorageUrl(value?: string | null): boolean {
  if (!value || typeof value !== 'string') return false;
  return /^https?:\/\//i.test(value.trim());
}

/**
 * Uploads a File/Blob to the private Supabase Storage bucket (`sigre-uploads`).
 * Enforces strict MIME + extension validation (max 10 MB), stores files under
 * `<school_id>/<filename>` to satisfy `storage.objects` RLS, and returns a
 * short-lived signed URL (3600s, cached in memory for 50 min).
 */
export async function uploadMediaToSupabaseStorage(
  file: Blob | File,
  folder: 'students' | 'teachers' | 'directors' | 'schools' | 'announcements' | 'docs',
  fileName?: string,
  options?: { schoolId?: string }
): Promise<MediaUploadResult> {
  const resolvedName = String(fileName || (file instanceof File ? file.name : '') || '').trim();
  const validation = validateUploadFileStrict({
    file,
    fileName: resolvedName,
    kind: folder === 'docs' ? 'document' : 'auto',
    maxBytes: MAX_STORAGE_UPLOAD_BYTES,
  });
  if (!validation.ok) {
    return {
      ok: false,
      url: '',
      storedAs: 'base64-fallback',
      error: validation.error || 'Ficheiro inválido.',
    };
  }

  if (!isSupabaseConfigured()) {
    return { ok: false, url: '', storedAs: 'base64-fallback', error: 'Supabase não configurado.' };
  }
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, url: '', storedAs: 'base64-fallback', error: 'Cliente Supabase indisponível.' };
  }

  const rawSchoolId = options?.schoolId || readActiveSchoolIdFallback();
  if (!rawSchoolId) {
    return {
      ok: false,
      url: '',
      storedAs: 'base64-fallback',
      error: 'Unidade escolar não identificada para envio seguro ao armazenamento privado.',
    };
  }
  const rootPrefix = sanitizePathSegment(rawSchoolId, folder);
  const safeName = sanitizePathSegment(resolvedName.toLowerCase(), `file.${validation.extension || 'bin'}`);
  const path = `${rootPrefix}/${Date.now()}-${safeName}`.replace(/^\/+/, '');
  const storageRef = formatStorageReference(DEFAULT_BUCKET, path);

  try {
    const { error } = await client.storage.from(DEFAULT_BUCKET).upload(path, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: validation.mimeType,
    });
    if (error) {
      return { ok: false, url: '', storedAs: 'base64-fallback', error: error.message };
    }
    const signedUrl = await resolveSignedStorageUrl(client, DEFAULT_BUCKET, path);
    if (!signedUrl) {
      return {
        ok: false,
        url: '',
        storedAs: 'base64-fallback',
        error: 'URL assinada não gerada.',
      };
    }
    return { ok: true, url: signedUrl, path, storageRef, storedAs: 'storage' };
  } catch (err: any) {
    return {
      ok: false,
      url: '',
      storedAs: 'base64-fallback',
      error: err?.message || 'Falha no upload para o Storage.',
    };
  }
}
