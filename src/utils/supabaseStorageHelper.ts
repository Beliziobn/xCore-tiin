/**
 * Optional Supabase Storage Helper for Photos & Attachments (SIGRE)
 *
 * Keeps new media uploads out of Postgres JSONB text columns while maintaining
 * 100% backward compatibility with legacy Base64 strings already saved in the DB.
 */

import { getSupabaseClient, isSupabaseConfigured } from '../supabase';

const DEFAULT_BUCKET = 'sigre-uploads';

export interface MediaUploadResult {
  ok: boolean;
  url: string;
  path?: string;
  storedAs: 'storage' | 'base64-fallback';
  error?: string;
}

export function isRemoteStorageUrl(value?: string | null): boolean {
  if (!value || typeof value !== 'string') return false;
  return /^https?:\/\//i.test(value.trim());
}

/**
 * Uploads a File/Blob to Supabase Storage (`sigre-uploads`).
 * If the bucket is not configured or upload fails, callers receive `ok: false`
 * with the real error so they can decide whether to fall back to compressed Base64.
 */
export async function uploadMediaToSupabaseStorage(
  file: Blob | File,
  folder: 'students' | 'teachers' | 'directors' | 'schools' | 'announcements' | 'docs',
  fileName?: string
): Promise<MediaUploadResult> {
  if (!isSupabaseConfigured()) {
    return { ok: false, url: '', storedAs: 'base64-fallback', error: 'Supabase não configurado.' };
  }
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, url: '', storedAs: 'base64-fallback', error: 'Cliente Supabase indisponível.' };
  }

  const safeName = String(fileName || (file instanceof File ? file.name : 'upload.bin'))
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 80);
  const path = `${folder}/${Date.now()}-${safeName || 'file.bin'}`;

  try {
    const { error } = await client.storage.from(DEFAULT_BUCKET).upload(path, file, {
      cacheControl: '31536000',
      upsert: false,
      contentType: file.type || undefined,
    });
    if (error) {
      return { ok: false, url: '', storedAs: 'base64-fallback', error: error.message };
    }
    const { data } = client.storage.from(DEFAULT_BUCKET).getPublicUrl(path);
    if (!data?.publicUrl) {
      return { ok: false, url: '', storedAs: 'base64-fallback', error: 'URL pública não gerada.' };
    }
    return { ok: true, url: data.publicUrl, path, storedAs: 'storage' };
  } catch (err: any) {
    return {
      ok: false,
      url: '',
      storedAs: 'base64-fallback',
      error: err?.message || 'Falha no upload para o Storage.',
    };
  }
}
