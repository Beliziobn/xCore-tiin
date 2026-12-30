import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { Readable } from 'node:stream';
import type express from 'express';
import expressPkg from 'express';
import type {
  InideEducationCycle,
  InideExternalSearchResult,
  InideMaterialItem,
  InideMaterialKind,
} from '../src/types';
import {
  INIDE_EDUCATION_CYCLES,
  INIDE_OFFICIAL_CATALOG,
  cleanMaterialTitle,
  inferCycleFromGrade,
  inferKindFromTitle,
  inferSubjectFromTitle,
  normalizeGradeLevel,
  normalizeInideText,
} from '../src/data/inideOfficialCatalog';
import {
  CACHE_CONTROL,
  SingleFlightCoalescer,
  appendVaryHeader,
  computeFileWeakEtag,
  computeWeakEtag,
  isIfNoneMatchFresh,
} from './httpCacheUtils';

const MAX_OFFICIAL_CACHE_BYTES = 35 * 1024 * 1024; // 35 MB
const MAX_IMPORT_DISK_BYTES = 45 * 1024 * 1024; // 45 MB
const MAX_UPLOAD_BYTES = 60 * 1024 * 1024; // 60 MB
const COVER_ERROR_COOLDOWN_MS = 45 * 1000; // 45 s
const UPSTREAM_TIMEOUT_MS = 40_000;
const SEARCH_TIMEOUT_MS = 6_000;

export interface InideAuthContext {
  ok: boolean;
  actorEmail: string;
  actorRole: string;
  actorSchoolName?: string;
  verified: boolean;
}

export interface RegisterInideMaterialsOptions {
  getMaterials: () => InideMaterialItem[];
  setMaterials: (next: InideMaterialItem[]) => void;
  persistStore: (syncImmediate?: boolean) => void;
  authenticateRequest: (
    req: express.Request,
    res: express.Response,
    label: string
  ) => Promise<{ ok: true; actorEmail: string; actorRole: string; verified: boolean } | { ok: false }>;
  resolveUserSchoolByEmail?: (email: string) => string;
  dataDir?: string;
}

const VALID_KINDS = new Set<InideMaterialKind>(['programa', 'manual', 'guia_metodologico']);
const VALID_CYCLES = new Set<InideEducationCycle>(INIDE_EDUCATION_CYCLES);

export function sanitizeInideId(raw: string): string {
  const cleaned = String(raw || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  return cleaned.slice(0, 80);
}

export function sanitizePdfFileName(raw: string, fallbackId = 'documento'): string {
  const base = String(raw || '')
    .trim()
    .replace(/[/\\?%*:|"<>]/g, '-')
    .replace(/\s+/g, ' ')
    .slice(0, 120);
  if (!base) return `${fallbackId}.pdf`;
  return base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`;
}

export function buildContentDisposition(fileName: string, forceAttachment: boolean): string {
  const safeName = sanitizePdfFileName(fileName);
  const asciiFallback = safeName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, '')
    .replace(/["\\]/g, '')
    .trim() || 'documento.pdf';
  const disposition = forceAttachment ? 'attachment' : 'inline';
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(safeName)}`;
}

function isRetryableHttpStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

function isNonRetryableSecurityError(err: unknown): boolean {
  const msg = String((err as any)?.message || '');
  return (
    msg.includes('não autorizado') ||
    msg.includes('bloqueados') ||
    msg.includes('inválida') ||
    msg.includes('não são permitidos') ||
    msg.includes('redireccionamentos')
  );
}

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readResponseBufferWithTimeout(resp: Response, timeoutMs: number): Promise<Buffer> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const ab = await Promise.race([
      resp.arrayBuffer(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          try {
            void resp.body?.cancel();
          } catch {}
          reject(new Error('UPSTREAM_BODY_TIMEOUT'));
        }, timeoutMs);
      }),
    ]);
    return Buffer.from(ab);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function resolveConfinedPath(baseDir: string, fileName: string): string {
  const safeBase = path.basename(String(fileName || ''));
  if (!safeBase || safeBase === '.' || safeBase === '..' || safeBase.includes('\0')) {
    throw new Error('Nome de ficheiro inválido.');
  }
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, safeBase);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Caminho fora do directório autorizado.');
  }
  return resolvedTarget;
}

export function isPdfBuffer(buf: Buffer | Uint8Array | null | undefined): boolean {
  if (!buf || buf.length < 5) return false;
  return (
    buf[0] === 0x25 && // %
    buf[1] === 0x50 && // P
    buf[2] === 0x44 && // D
    buf[3] === 0x46 && // F
    buf[4] === 0x2d // -
  );
}

export function isPrivateOrReservedIp(ipRaw: string): boolean {
  const ip = String(ipRaw || '').trim().toLowerCase();
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // Multicast / reserved
    return false;
  }
  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80:') || ip.startsWith('ff')) return true;
    if (ip.startsWith('::ffff:')) {
      return isPrivateOrReservedIp(ip.slice(7));
    }
    return false;
  }
  return true;
}

export function isSafePublicHttpUrl(rawUrl: string): { safe: boolean; reason?: string; parsed?: URL } {
  let parsed: URL;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    return { safe: false, reason: 'URL inválida.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { safe: false, reason: 'Apenas endereços HTTP ou HTTPS públicos são permitidos.' };
  }
  if (parsed.username || parsed.password) {
    return { safe: false, reason: 'Credenciais embutidas na URL não são permitidas.' };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return { safe: false, reason: 'Endereço de destino ausente.' };
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return { safe: false, reason: 'Endereços locais ou internos não são permitidos.' };
  }
  if (net.isIP(host) && isPrivateOrReservedIp(host)) {
    return { safe: false, reason: 'Endereços de rede privada ou reservada são bloqueados.' };
  }
  return { safe: true, parsed };
}

async function assertResolvedHostIsPublic(rawUrl: string): Promise<URL> {
  const check = isSafePublicHttpUrl(rawUrl);
  if (!check.safe || !check.parsed) {
    throw new Error(check.reason || 'Endereço remoto bloqueado por segurança.');
  }
  const host = check.parsed.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Endereços de rede privada ou reservada são bloqueados.');
    }
    return check.parsed;
  }
  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (!records.length) {
      throw new Error('Não foi possível resolver o domínio informado.');
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        throw new Error('O domínio indicado resolve para um endereço interno não autorizado.');
      }
    }
  } catch (err: any) {
    if (err?.message?.includes('não autorizado') || err?.message?.includes('bloqueados')) {
      throw err;
    }
    throw new Error('Falha ao validar o domínio de destino.');
  }
  return check.parsed;
}

export function resolveIndirectPdfUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return trimmed;

  // Google Drive share links -> direct download
  const gdriveFile = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
  if (gdriveFile?.[1]) {
    return `https://drive.google.com/uc?export=download&id=${gdriveFile[1]}`;
  }
  const gdriveOpen = trimmed.match(/drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/i);
  if (gdriveOpen?.[1]) {
    return `https://drive.google.com/uc?export=download&id=${gdriveOpen[1]}`;
  }

  // Dropbox share links -> dl=1
  if (/dropbox\.com\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      u.searchParams.set('dl', '1');
      return u.toString();
    } catch {
      return trimmed;
    }
  }

  return trimmed;
}

async function resolveMediaFireDirectUrl(url: string): Promise<string> {
  if (!/mediafire\.com\/file\//i.test(url)) return url;
  try {
    const resp = await fetchSafeWithRedirects(url, { method: 'GET' }, 10_000, 3);
    if (!resp.ok) return url;
    const html = await resp.text();
    const match = html.match(/https?:\/\/download\d*\.mediafire\.com\/[^"'\s<>]+/i);
    return match?.[0] || url;
  } catch {
    return url;
  }
}

async function fetchSafeWithRedirects(
  startUrl: string,
  init: RequestInit = {},
  timeoutMs = UPSTREAM_TIMEOUT_MS,
  maxRedirects = 4
): Promise<Response> {
  let currentUrl = startUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    await assertResolvedHostIsPublic(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const parsedOrigin = (() => {
        try {
          return new URL(currentUrl).origin;
        } catch {
          return '';
        }
      })();
      const response = await fetch(currentUrl, {
        ...init,
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          ...(parsedOrigin ? { Referer: `${parsedOrigin}/` } : {}),
          ...(init.headers || {}),
        },
      });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) return response;
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }
      return response;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Demasiados redireccionamentos ao aceder ao documento remoto.');
}

async function fetchSafeWithRetry(
  startUrl: string,
  init: RequestInit = {},
  timeoutMs = UPSTREAM_TIMEOUT_MS,
  retries = 2
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const resp = await fetchSafeWithRedirects(startUrl, init, timeoutMs);
      if (isRetryableHttpStatus(resp.status) && attempt < retries) {
        try {
          await resp.body?.cancel();
        } catch {}
        await delayMs(attempt === 0 ? 450 : 1100);
        continue;
      }
      return resp;
    } catch (err) {
      lastError = err;
      if (isNonRetryableSecurityError(err) || attempt >= retries) {
        throw err;
      }
      await delayMs(attempt === 0 ? 450 : 1100);
    }
  }
  throw lastError || new Error('Falha ao contactar o servidor remoto.');
}

function sendFileWithRangeSupport(
  req: express.Request,
  res: express.Response,
  filePath: string,
  downloadName: string,
  contentType = 'application/pdf',
  forceAttachment = false
) {
  const stat = fs.statSync(filePath);
  const totalSize = stat.size;
  const fileEtag = computeFileWeakEtag(totalSize, stat.mtimeMs);

  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', buildContentDisposition(downloadName, forceAttachment));
  res.setHeader(
    'Cache-Control',
    contentType.startsWith('image/') ? CACHE_CONTROL.PUBLIC_INIDE_COVER : CACHE_CONTROL.PUBLIC_INIDE_PDF
  );
  res.setHeader('ETag', fileEtag);
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const rangeHeader = req.headers.range;
  if (!rangeHeader && isIfNoneMatchFresh(req.headers['if-none-match'], fileEtag)) {
    return res.status(304).end();
  }

  if (req.method === 'HEAD') {
    res.setHeader('Content-Length', String(totalSize));
    return res.status(200).end();
  }

  const attachStreamErrorHandler = (stream: fs.ReadStream) => {
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
      else res.end();
    });
    res.on('close', () => {
      if (!stream.destroyed) stream.destroy();
    });
  };

  if (rangeHeader && typeof rangeHeader === 'string' && contentType === 'application/pdf') {
    const match = rangeHeader.match(/bytes=(\d*)-(\d*)/i);
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(Number(match[2]), totalSize - 1) : totalSize - 1;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= totalSize) {
        res.setHeader('Content-Range', `bytes */${totalSize}`);
        return res.status(416).end();
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
      res.setHeader('Content-Length', String(end - start + 1));
      const stream = fs.createReadStream(filePath, { start, end });
      attachStreamErrorHandler(stream);
      stream.pipe(res);
      return;
    }
  }

  res.setHeader('Content-Length', String(totalSize));
  const stream = fs.createReadStream(filePath);
  attachStreamErrorHandler(stream);
  stream.pipe(res);
}

function normalizeMaterialPayload(
  rawMeta: Record<string, any>,
  actorEmail: string,
  actorRole: string,
  actorSchoolName: string,
  existingId?: string
): InideMaterialItem {
  const id = existingId || `inide-${crypto.randomBytes(4).toString('hex')}`;
  const title = String(rawMeta?.title || '').trim();
  if (!title) {
    throw new Error('O título oficial do material é obrigatório.');
  }

  const rawKind = String(rawMeta?.kind || 'programa').trim() as InideMaterialKind;
  const kind: InideMaterialKind = VALID_KINDS.has(rawKind) ? rawKind : 'programa';
  const gradeLevel = normalizeGradeLevel(String(rawMeta?.gradeLevel || '1.ª Classe'));
  const rawCycle = String(rawMeta?.educationCycle || '').trim() as InideEducationCycle;
  const educationCycle: InideEducationCycle = VALID_CYCLES.has(rawCycle)
    ? rawCycle
    : inferCycleFromGrade(gradeLevel, title);
  const subjectArea = String(rawMeta?.subjectArea || inferSubjectFromTitle(title)).trim() || 'Multidisciplinar';
  const inideCode = String(rawMeta?.inideCode || 'INIDE / MED').trim() || 'INIDE / MED';
  const editionYear = String(rawMeta?.editionYear || new Date().getFullYear()).trim().slice(0, 12);
  const publisher = String(rawMeta?.publisher || 'INIDE — Ministério da Educação de Angola').trim();
  const curricularUnits = Array.isArray(rawMeta?.curricularUnits)
    ? rawMeta.curricularUnits.map((u) => String(u || '').trim()).filter(Boolean).slice(0, 24)
    : typeof rawMeta?.curricularUnits === 'string'
    ? rawMeta.curricularUnits.split(/[\n,;]+/).map((u: string) => u.trim()).filter(Boolean).slice(0, 24)
    : [];

  // Scope de escola: directores/subdirectores só podem gravar para a própria escola
  let targetSchoolName = String(rawMeta?.targetSchoolName || '').trim();
  if (actorRole === 'diretor') {
    if (!actorSchoolName) {
      throw new Error('Não foi possível identificar a escola associada ao seu perfil de direcção.');
    }
    targetSchoolName = actorSchoolName;
  }

  const rawCover = String(rawMeta?.coverUrl || '').trim();
  const coverUrl = rawCover && isSafePublicHttpUrl(rawCover).safe ? rawCover : undefined;

  return {
    id,
    inideCode,
    title,
    kind,
    subjectArea,
    gradeLevel,
    educationCycle,
    editionYear,
    publisher,
    curricularUnits,
    targetSchoolName: targetSchoolName || undefined,
    coverUrl,
    suppliedBy: String(rawMeta?.suppliedBy || actorEmail || 'Direcção Municipal da Educação').trim(),
    updatedAt: new Date().toISOString(),
  };
}

function getHeaderSchoolName(req: express.Request, options: RegisterInideMaterialsOptions, actorEmail: string): string {
  const fromEmail = options.resolveUserSchoolByEmail ? options.resolveUserSchoolByEmail(actorEmail) : '';
  if (fromEmail) return fromEmail;
  return String(req.headers['x-sigre-school-name'] || '').trim();
}

export function registerInideMaterialsRoutes(app: express.Express, options: RegisterInideMaterialsOptions) {
  const baseDataDir = options.dataDir || path.join(process.cwd(), 'data');
  const uploadsDir = path.join(baseDataDir, 'inide-uploads');
  const cacheDir = path.join(baseDataDir, 'inide-cache');

  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.mkdirSync(cacheDir, { recursive: true });

  const inFlightTasks = new Map<string, Promise<string | null>>();
  const coverErrorCooldown = new Map<string, number>();
  const coverSingleFlight = new SingleFlightCoalescer<{ path: string; mime: string; etag: string } | null>();
  const headProbeSingleFlight = new SingleFlightCoalescer<{ acceptRanges: string; contentLength?: string }>();
  const headProbeCache = new Map<string, { acceptRanges: string; contentLength?: string; expiresAt: number }>();
  const HEAD_PROBE_TTL_MS = 10 * 60 * 1000; // 10 min

  function getCachedFileIfValidPdf(cacheKey: string): string | null {
    try {
      const target = resolveConfinedPath(cacheDir, `${sanitizeInideId(cacheKey)}.pdf`);
      if (!fs.existsSync(target)) return null;
      const fd = fs.openSync(target, 'r');
      try {
        const header = Buffer.alloc(5);
        const bytesRead = fs.readSync(fd, header, 0, 5, 0);
        if (bytesRead === 5 && isPdfBuffer(header)) {
          return target;
        }
      } finally {
        fs.closeSync(fd);
      }
      fs.unlinkSync(target);
      return null;
    } catch {
      return null;
    }
  }

  async function downloadAndCachePdf(cacheKey: string, sourceUrl: string, maxBytes: number): Promise<string | null> {
    const existing = getCachedFileIfValidPdf(cacheKey);
    if (existing) return existing;

    const taskKey = `pdf:${cacheKey}`;
    const running = inFlightTasks.get(taskKey);
    if (running) return running;

    const task = (async () => {
      let resolvedUrl = resolveIndirectPdfUrl(sourceUrl);
      if (/mediafire\.com\/file\//i.test(resolvedUrl)) {
        resolvedUrl = await resolveMediaFireDirectUrl(resolvedUrl);
      }

      for (let attempt = 0; attempt < 2; attempt++) {
        const resp = await fetchSafeWithRetry(
          resolvedUrl,
          { method: 'GET', headers: { Accept: 'application/pdf,*/*' } },
          attempt === 0 ? 18_000 : 25_000,
          attempt === 0 ? 1 : 0
        );
        if (!resp.ok) {
          if (attempt === 0 && isRetryableHttpStatus(resp.status)) {
            await delayMs(600);
            continue;
          }
          return null;
        }

        const contentLength = Number(resp.headers.get('content-length') || '0');
        if (contentLength > maxBytes) {
          try {
            await resp.body?.cancel();
          } catch {}
          return null; // Sinaliza ao caller para fazer streaming directo
        }

        let buf: Buffer;
        try {
          buf = await readResponseBufferWithTimeout(resp, attempt === 0 ? 22_000 : 35_000);
        } catch {
          if (attempt === 0) {
            await delayMs(400);
            continue;
          }
          return null;
        }
        if (!isPdfBuffer(buf)) {
          if (attempt === 0) {
            await delayMs(600);
            continue;
          }
          return null;
        }
        if (buf.length > maxBytes) return null;

        const target = resolveConfinedPath(cacheDir, `${sanitizeInideId(cacheKey)}.pdf`);
        const tmp = `${target}.tmp-${process.pid}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
        fs.writeFileSync(tmp, buf);
        fs.renameSync(tmp, target);
        return target;
      }
      return null;
    })()
      .catch(() => null)
      .finally(() => {
        inFlightTasks.delete(taskKey);
      });

    inFlightTasks.set(taskKey, task);
    return task;
  }

  async function streamRemotePdfOrCache(
    req: express.Request,
    res: express.Response,
    cacheKey: string,
    sourceUrl: string,
    fileName: string,
    forceAttachment: boolean
  ) {
    const cached = getCachedFileIfValidPdf(cacheKey);
    if (cached) {
      return sendFileWithRangeSupport(req, res, cached, fileName, 'application/pdf', forceAttachment);
    }

    let resolvedUrl = resolveIndirectPdfUrl(sourceUrl);
    if (/mediafire\.com\/file\//i.test(resolvedUrl)) {
      resolvedUrl = await resolveMediaFireDirectUrl(resolvedUrl);
    }

    try {
      await assertResolvedHostIsPublic(resolvedUrl);
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err?.message || 'URL remota inválida.' });
    }

    if (req.method === 'HEAD') {
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', buildContentDisposition(fileName, forceAttachment));
      res.setHeader('Cache-Control', CACHE_CONTROL.PUBLIC_INIDE_PDF);
      res.setHeader('X-Content-Type-Options', 'nosniff');

      const cachedHead = headProbeCache.get(cacheKey);
      if (cachedHead && Date.now() < cachedHead.expiresAt) {
        res.setHeader('Accept-Ranges', cachedHead.acceptRanges);
        if (cachedHead.contentLength) res.setHeader('Content-Length', cachedHead.contentLength);
        return res.status(200).end();
      }

      const probeMeta = await headProbeSingleFlight.run(`head:${cacheKey}`, async () => {
        // 1. Tenta HEAD com 1 retry curto
        try {
          const headResp = await fetchSafeWithRetry(
            resolvedUrl,
            { method: 'HEAD', headers: { Accept: 'application/pdf,*/*' } },
            8_000,
            1
          );
          if (headResp.ok) {
            const len = headResp.headers.get('content-length');
            const acceptRanges = (headResp.headers.get('accept-ranges') || '').toLowerCase();
            return {
              acceptRanges: acceptRanges === 'bytes' || len ? 'bytes' : 'none',
              contentLength: len && /^\d+$/.test(len) ? len : undefined,
            };
          }
        } catch {
          // Fallback para sonda Range GET abaixo (alguns portais falham em HEAD mas servem GET)
        }

        // 2. Fallback: sonda leve GET Range: bytes=0-0
        try {
          const probeResp = await fetchSafeWithRetry(
            resolvedUrl,
            { method: 'GET', headers: { Range: 'bytes=0-0', Accept: 'application/pdf,*/*' } },
            10_000,
            1
          );
          if (probeResp.status === 206) {
            const cr = probeResp.headers.get('content-range') || '';
            const totalMatch = cr.match(/\/(\d+)$/);
            try {
              await probeResp.body?.cancel();
            } catch {}
            return {
              acceptRanges: 'bytes',
              contentLength: totalMatch?.[1] || undefined,
            };
          }
          if (probeResp.ok) {
            const len = probeResp.headers.get('content-length');
            try {
              await probeResp.body?.cancel();
            } catch {}
            return {
              acceptRanges: 'none',
              contentLength: len && /^\d+$/.test(len) ? len : undefined,
            };
          }
        } catch {
          // Não aborta com 502: deixa o pdf.js avançar para GET onde o cache/retry completo corre
        }

        return { acceptRanges: 'none' };
      });

      if (probeMeta.contentLength || probeMeta.acceptRanges === 'bytes') {
        headProbeCache.set(cacheKey, {
          ...probeMeta,
          expiresAt: Date.now() + HEAD_PROBE_TTL_MS,
        });
      }
      if (probeMeta.acceptRanges === 'bytes') {
        res.setHeader('Accept-Ranges', 'bytes');
      } else {
        res.setHeader('Accept-Ranges', 'none');
      }
      if (probeMeta.contentLength) res.setHeader('Content-Length', probeMeta.contentLength);
      return res.status(200).end();
    }

    // Tenta cache se <= 35 MB (com retries internos)
    const downloadedPath = await downloadAndCachePdf(cacheKey, resolvedUrl, MAX_OFFICIAL_CACHE_BYTES);
    if (downloadedPath) {
      return sendFileWithRangeSupport(req, res, downloadedPath, fileName, 'application/pdf', forceAttachment);
    }

    // Fallback: streaming directo com Readable.fromWeb para ficheiros grandes ou cache ignorado
    try {
      const requestedRange = typeof req.headers.range === 'string' ? req.headers.range : '';
      const upstreamHeaders: Record<string, string> = { Accept: 'application/pdf,*/*' };
      if (requestedRange) {
        upstreamHeaders['Range'] = requestedRange;
      }

      let upstream = await fetchSafeWithRetry(
        resolvedUrl,
        { method: 'GET', headers: upstreamHeaders },
        UPSTREAM_TIMEOUT_MS,
        2
      );

      // Se o servidor remoto rejeitou o pedido parcial Range (ex: 416/400/501), tenta GET completo
      if (requestedRange && (!upstream.ok || upstream.status === 416)) {
        try {
          await upstream.body?.cancel();
        } catch {}
        upstream = await fetchSafeWithRetry(
          resolvedUrl,
          { method: 'GET', headers: { Accept: 'application/pdf,*/*' } },
          UPSTREAM_TIMEOUT_MS,
          1
        );
      }

      if (!upstream.ok || !upstream.body) {
        return res.status(upstream.status === 404 ? 404 : 502).json({
          success: false,
          error: 'O documento PDF remoto não está acessível no momento.',
        });
      }

      const upstreamCtype = String(upstream.headers.get('content-type') || '').toLowerCase();
      if (upstreamCtype.includes('text/html') || upstreamCtype.includes('application/json')) {
        try {
          await upstream.body?.cancel();
        } catch {}
        return res.status(502).json({
          success: false,
          error: 'A fonte oficial devolveu uma resposta inválida em vez do ficheiro PDF.',
        });
      }

      res.status(upstream.status === 206 ? 206 : 200);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', buildContentDisposition(fileName, forceAttachment));
      res.setHeader('Accept-Ranges', upstream.status === 206 ? 'bytes' : (upstream.headers.get('accept-ranges') || 'bytes'));
      res.setHeader('Cache-Control', CACHE_CONTROL.PUBLIC_INIDE_PDF);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const contentRange = upstream.headers.get('content-range');
      const contentLen = upstream.headers.get('content-length');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      if (contentLen) res.setHeader('Content-Length', contentLen);
      const nodeStream = Readable.fromWeb(upstream.body as any);
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      res.on('close', () => {
        if (!nodeStream.destroyed) nodeStream.destroy();
      });
      nodeStream.pipe(res);
    } catch {
      return res.status(502).json({
        success: false,
        error: 'Não foi possível transmitir o ficheiro PDF a partir da fonte externa.',
      });
    }
  }

  async function serveCachedCover(
    req: express.Request,
    res: express.Response,
    cacheKey: string,
    coverUrl?: string
  ) {
    if (!coverUrl) {
      return res.status(404).end();
    }
    const safeKey = sanitizeInideId(cacheKey);
    const exts: Array<'jpg' | 'png' | 'webp'> = ['jpg', 'png', 'webp'];
    const findDiskCover = (): { path: string; mime: string; etag: string } | null => {
      for (const ext of exts) {
        try {
          const candidate = resolveConfinedPath(cacheDir, `cover-${safeKey}.${ext}`);
          if (fs.existsSync(candidate)) {
            const stat = fs.statSync(candidate);
            const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
            return {
              path: candidate,
              mime,
              etag: computeFileWeakEtag(stat.size, stat.mtimeMs),
            };
          }
        } catch {}
      }
      return null;
    };

    const sendCoverRecord = (hit: { path: string; mime: string; etag: string }) => {
      res.setHeader('Content-Type', hit.mime);
      res.setHeader('Cache-Control', CACHE_CONTROL.PUBLIC_INIDE_COVER);
      res.setHeader('ETag', hit.etag);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (isIfNoneMatchFresh(req.headers['if-none-match'], hit.etag)) {
        return res.status(304).end();
      }
      return fs.createReadStream(hit.path).pipe(res);
    };

    const diskHit = findDiskCover();
    if (diskHit) {
      return sendCoverRecord(diskHit);
    }

    const lastErrTs = coverErrorCooldown.get(cacheKey);
    if (lastErrTs && Date.now() - lastErrTs < COVER_ERROR_COOLDOWN_MS) {
      return res.status(404).end();
    }

    const fetched = await coverSingleFlight.run(`cover:${safeKey}`, async () => {
      const recheck = findDiskCover();
      if (recheck) return recheck;
      try {
        const resp = await fetchSafeWithRetry(coverUrl, { method: 'GET' }, 18_000, 1);
        if (!resp.ok) {
          coverErrorCooldown.set(cacheKey, Date.now());
          return null;
        }
        const rawCtype = String(resp.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
        const buf = Buffer.from(await resp.arrayBuffer());
        if (buf.length < 16 || buf.length > 6 * 1024 * 1024) {
          coverErrorCooldown.set(cacheKey, Date.now());
          return null;
        }
        // Detecção por assinatura mágica (Xilonga devolve content-type null para ficheiros .webp)
        let ext: 'jpg' | 'png' | 'webp' | null = null;
        let mime = rawCtype;
        if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
          ext = 'png';
          mime = 'image/png';
        } else if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
          ext = 'jpg';
          mime = 'image/jpeg';
        } else if (
          buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
          buf.subarray(8, 12).toString('ascii') === 'WEBP'
        ) {
          ext = 'webp';
          mime = 'image/webp';
        } else if (rawCtype.startsWith('image/')) {
          ext = rawCtype.includes('png') ? 'png' : rawCtype.includes('webp') ? 'webp' : 'jpg';
          mime = rawCtype;
        }
        if (!ext) {
          coverErrorCooldown.set(cacheKey, Date.now());
          return null;
        }
        const outPath = resolveConfinedPath(cacheDir, `cover-${safeKey}.${ext}`);
        const tmpPath = `${outPath}.tmp-${process.pid}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
        fs.writeFileSync(tmpPath, buf);
        fs.renameSync(tmpPath, outPath);
        const stat = fs.statSync(outPath);
        return {
          path: outPath,
          mime,
          etag: computeFileWeakEtag(stat.size, stat.mtimeMs),
        };
      } catch {
        coverErrorCooldown.set(cacheKey, Date.now());
        return null;
      }
    });

    if (!fetched) {
      return res.status(404).end();
    }
    return sendCoverRecord(fetched);
  }

  // ------------------------------------------------------------------
  // 1. Leitura e Listagem Pública/Autenticada (escopo global + escola)
  // Guardrail 1: canonizar schoolName via query; header legado sem query -> private, no-store
  // ------------------------------------------------------------------
  app.get('/api/inide-materials', (req, res) => {
    const rawQuerySchool = String(req.query.schoolName || '').trim();
    const rawHeaderSchool = String(req.headers['x-sigre-school-name'] || '').trim();
    const usedLegacyHeaderOnly = !rawQuerySchool && Boolean(rawHeaderSchool);
    const requestedSchool = normalizeInideText(rawQuerySchool || rawHeaderSchool);
    const all = options.getMaterials();
    const visible = all.filter((item) => {
      const target = normalizeInideText(item.targetSchoolName || '');
      if (!target) return true;
      if (!requestedSchool) return false;
      return target === requestedSchool;
    });

    const payload = { success: true, materials: visible, count: visible.length };
    if (usedLegacyHeaderOnly) {
      res.setHeader('Cache-Control', CACHE_CONTROL.PRIVATE_NO_STORE);
      return res.json(payload);
    }

    const etag = computeWeakEtag(`${requestedSchool || 'global'}::${visible.length}::${visible.map((m) => `${m.id}:${m.updatedAt || ''}`).join('|')}`);
    res.setHeader('Cache-Control', CACHE_CONTROL.PUBLIC_INIDE_LIST);
    res.setHeader('ETag', etag);
    appendVaryHeader(res, 'Accept-Encoding');
    if (isIfNoneMatchFresh(req.headers['if-none-match'], etag)) {
      return res.status(304).end();
    }
    return res.json(payload);
  });

  // ------------------------------------------------------------------
  // 2. Streaming / Cache de PDFs e Capas Oficiais (INADE / Xilonga / Uploads)
  // ------------------------------------------------------------------
  const handleOfficialPdf = async (req: express.Request, res: express.Response) => {
    const id = sanitizeInideId(req.params.id);
    const entry = INIDE_OFFICIAL_CATALOG.find((c) => c.id === id);
    if (!entry) {
      return res.status(404).json({
        success: false,
        error: 'Documento oficial não encontrado no catálogo.',
      });
    }
    const forceDownload = req.query.download === '1' || req.query.download === 'true';

    // 1. Prioriza PDF real carregado manualmente com o mesmo ID
    try {
      const uploadedPath = resolveConfinedPath(uploadsDir, `${id}.pdf`);
      if (fs.existsSync(uploadedPath)) {
        return sendFileWithRangeSupport(req, res, uploadedPath, entry.fileName, 'application/pdf', forceDownload);
      }
    } catch {}

    // 2. Proxy e cache do PDF oficial real do INADE / Xilonga (com suporte a HTTP Range)
    if (entry.sourcePdfUrl && entry.sourcePdfUrl.trim().length > 0) {
      return streamRemotePdfOrCache(
        req,
        res,
        `official-${id}`,
        entry.sourcePdfUrl,
        entry.fileName,
        forceDownload
      );
    }

    return res.status(404).json({
      success: false,
      error: 'Este documento ainda não possui ficheiro PDF oficial associado.',
    });
  };
  app.get('/api/inide-official/:id/pdf', handleOfficialPdf);
  app.head('/api/inide-official/:id/pdf', handleOfficialPdf);

  app.get('/api/inide-official/:id/cover', async (req, res) => {
    const id = sanitizeInideId(req.params.id);
    const entry = INIDE_OFFICIAL_CATALOG.find((c) => c.id === id);
    await serveCachedCover(req, res, `official-${id}`, entry?.sourceCoverUrl);
  });

  const handleMaterialFile = async (req: express.Request, res: express.Response) => {
    const id = sanitizeInideId(req.params.id);
    const item = options.getMaterials().find((m) => m.id === id);
    if (!item) {
      return res.status(404).json({ success: false, error: 'Material não encontrado.' });
    }
    const forceDownload = req.query.download === '1' || req.query.download === 'true';
    const fileName = item.attachmentName || `${sanitizeInideId(item.title)}.pdf`;

    try {
      const localPath = resolveConfinedPath(uploadsDir, `${id}.pdf`);
      if (fs.existsSync(localPath)) {
        return sendFileWithRangeSupport(req, res, localPath, fileName, 'application/pdf', forceDownload);
      }
    } catch {}

    if (item.externalSourceUrl) {
      return streamRemotePdfOrCache(
        req,
        res,
        `mat-${id}`,
        item.externalSourceUrl,
        fileName,
        forceDownload
      );
    }

    return res.status(404).json({
      success: false,
      error: 'Ficheiro PDF não encontrado no servidor.',
    });
  };
  app.get('/api/inide-materials/file/:id', handleMaterialFile);
  app.head('/api/inide-materials/file/:id', handleMaterialFile);

  app.get('/api/inide-materials/cover/:id', async (req, res) => {
    const id = sanitizeInideId(req.params.id);
    const item = options.getMaterials().find((m) => m.id === id);
    await serveCachedCover(req, res, `mat-${id}`, item?.coverUrl);
  });

  const readOnlyCatalogGuard = (_req: express.Request, res: express.Response) =>
    res.status(403).json({
      success: false,
      error: 'O Acervo Curricular INIDE é fixo e oficial: não é possível adicionar, importar ou remover materiais.',
    });

  // ------------------------------------------------------------------
  // 3. Upload Binário Directo (desactivado — catálogo oficial fixo)
  // ------------------------------------------------------------------
  app.post('/api/admin/inide-materials/upload', readOnlyCatalogGuard);

  // ------------------------------------------------------------------
  // 4. Fallback JSON + Base64 PDF (desactivado — catálogo oficial fixo)
  // ------------------------------------------------------------------
  app.post('/api/admin/inide-materials', readOnlyCatalogGuard);

  // ------------------------------------------------------------------
  // 5. Importação por URL pública (desactivado — catálogo oficial fixo)
  // ------------------------------------------------------------------
  app.post('/api/admin/inide-materials/import-url', readOnlyCatalogGuard);

  // ------------------------------------------------------------------
  // 6. Remoção (desactivado — catálogo oficial fixo)
  // ------------------------------------------------------------------
  app.delete('/api/admin/inide-materials/:id', readOnlyCatalogGuard);

  // ------------------------------------------------------------------
  // 7. Pesquisa em Fontes Externas (desactivado — catálogo oficial fixo)
  // ------------------------------------------------------------------
  app.get('/api/admin/inide-materials/search-sources', readOnlyCatalogGuard);
}

