import crypto from 'node:crypto';
import type express from 'express';

/**
 * Standardized Cloudflare / HTTP Cache-Control profiles.
 * - Private/sensitive routes ALWAYS default to `private, no-store`.
 * - Public CDN caching (`public` + `s-maxage` + `stale-while-revalidate`) is applied
 *   exclusively to non-authenticated, non-PII catalogs, static PDFs/covers, and public runtime metadata.
 */
export const CACHE_CONTROL = {
  PRIVATE_NO_STORE: 'private, no-store',
  PRIVATE_NO_CACHE: 'private, no-cache',
  PUBLIC_HEALTH: 'public, max-age=15, s-maxage=30, stale-while-revalidate=60',
  PUBLIC_RUNTIME_VERSION: 'public, max-age=30, s-maxage=60, stale-while-revalidate=300',
  PUBLIC_PORTAL_CONFIG: 'public, max-age=60, s-maxage=300, stale-while-revalidate=600',
  PUBLIC_INIDE_LIST: 'public, max-age=300, s-maxage=300, stale-while-revalidate=600',
  PUBLIC_INIDE_PDF: 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
  PUBLIC_INIDE_COVER: 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=2592000',
} as const;

export function computeWeakEtag(input: string | Buffer): string {
  const hash = crypto.createHash('sha1').update(input).digest('hex').slice(0, 16);
  return `W/"${hash}"`;
}

export function computeFileWeakEtag(sizeBytes: number, mtimeMs: number): string {
  const mtimePart = Math.floor(Number.isFinite(mtimeMs) ? mtimeMs : 0).toString(36);
  const sizePart = Math.max(0, Math.floor(Number.isFinite(sizeBytes) ? sizeBytes : 0)).toString(36);
  return `W/"${sizePart}-${mtimePart}"`;
}

function normalizeEtagToken(raw: string): string {
  const trimmed = raw.trim();
  return trimmed.startsWith('W/') ? trimmed.slice(2).trim() : trimmed;
}

/**
 * RFC 9110 weak comparison for `If-None-Match` against a strong or weak ETag.
 */
export function isIfNoneMatchFresh(
  ifNoneMatchHeader: string | string[] | undefined,
  currentEtag: string
): boolean {
  if (!ifNoneMatchHeader || !currentEtag) return false;
  const headerValue = Array.isArray(ifNoneMatchHeader)
    ? ifNoneMatchHeader.join(',')
    : String(ifNoneMatchHeader);
  const cleanHeader = headerValue.trim();
  if (!cleanHeader) return false;
  if (cleanHeader === '*') return true;

  const target = normalizeEtagToken(currentEtag);
  return cleanHeader
    .split(',')
    .map((part) => normalizeEtagToken(part))
    .some((token) => token.length > 0 && token === target);
}

/**
 * Safely appends one or more header names to `Vary` without duplicating tokens.
 */
export function appendVaryHeader(res: express.Response, token: string): void {
  const cleanToken = token.trim();
  if (!cleanToken) return;
  const existing = res.getHeader('Vary');
  if (!existing) {
    res.setHeader('Vary', cleanToken);
    return;
  }
  const currentList = (Array.isArray(existing) ? existing.join(',') : String(existing))
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
  const hasToken = currentList.some((v) => v.toLowerCase() === cleanToken.toLowerCase());
  if (!hasToken) {
    currentList.push(cleanToken);
    res.setHeader('Vary', currentList.join(', '));
  }
}

/**
 * Single-flight coalescer: ensures concurrent cache misses for the same key
 * execute `factory` only ONCE and share the in-flight Promise (prevents cache stampedes).
 */
export class SingleFlightCoalescer<T = unknown> {
  private readonly inFlight = new Map<string, Promise<T>>();

  run(key: string, factory: () => Promise<T>): Promise<T> {
    const existing = this.inFlight.get(key);
    if (existing) return existing;

    const promise = Promise.resolve()
      .then(factory)
      .finally(() => {
        if (this.inFlight.get(key) === promise) {
          this.inFlight.delete(key);
        }
      });

    this.inFlight.set(key, promise);
    return promise;
  }

  get activeCount(): number {
    return this.inFlight.size;
  }
}
