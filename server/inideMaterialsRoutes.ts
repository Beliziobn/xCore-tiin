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
  const safeName = sanitizePdfFileName(downloadName);
  const disposition = forceAttachment ? 'attachment' : 'inline';

  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', `${disposition}; filename="${encodeURIComponent(safeName)}"`);
  res.setHeader('Cache-Control', contentType.startsWith('image/') ? 'public, max-age=86400' : 'public, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'HEAD') {
    res.setHeader('Content-Length', String(totalSize));
    return res.status(200).end();
  }

  const rangeHeader = req.headers.range;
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
      stream.pipe(res);
      return;
    }
  }

  res.setHeader('Content-Length', String(totalSize));
  const stream = fs.createReadStream(filePath);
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

      const resp = await fetchSafeWithRedirects(resolvedUrl, { method: 'GET' }, UPSTREAM_TIMEOUT_MS);
      if (!resp.ok) return null;

      const contentLength = Number(resp.headers.get('content-length') || '0');
      if (contentLength > maxBytes) {
        return null; // Sinaliza ao caller para fazer streaming directo
      }

      const arrayBuf = await resp.arrayBuffer();
      const buf = Buffer.from(arrayBuf);
      if (!isPdfBuffer(buf)) return null;
      if (buf.length > maxBytes) return null;

      const target = resolveConfinedPath(cacheDir, `${sanitizeInideId(cacheKey)}.pdf`);
      const tmp = `${target}.tmp-${Date.now()}`;
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, target);
      return target;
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
      try {
        const headResp = await fetchSafeWithRedirects(resolvedUrl, { method: 'HEAD' }, 10_000);
        if (!headResp.ok) {
          return res.status(404).end();
        }
        const len = headResp.headers.get('content-length');
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Accept-Ranges', 'bytes');
        if (len) res.setHeader('Content-Length', len);
        return res.status(200).end();
      } catch {
        return res.status(502).end();
      }
    }

    // Tenta cache se <= 35 MB
    const downloadedPath = await downloadAndCachePdf(cacheKey, resolvedUrl, MAX_OFFICIAL_CACHE_BYTES);
    if (downloadedPath) {
      return sendFileWithRangeSupport(req, res, downloadedPath, fileName, 'application/pdf', forceAttachment);
    }

    // Fallback: streaming directo com Readable.fromWeb para ficheiros grandes
    try {
      const upstreamHeaders: Record<string, string> = {};
      if (typeof req.headers.range === 'string') {
        upstreamHeaders['Range'] = req.headers.range;
      }
      const upstream = await fetchSafeWithRedirects(resolvedUrl, { method: 'GET', headers: upstreamHeaders }, UPSTREAM_TIMEOUT_MS);
      if (!upstream.ok || !upstream.body) {
        return res.status(404).json({
          success: false,
          error: 'O documento PDF remoto não está acessível no momento.',
        });
      }
      const safeName = sanitizePdfFileName(fileName);
      res.status(upstream.status === 206 ? 206 : 200);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `${forceAttachment ? 'attachment' : 'inline'}; filename="${encodeURIComponent(safeName)}"`);
      res.setHeader('Accept-Ranges', 'bytes');
      const contentRange = upstream.headers.get('content-range');
      const contentLen = upstream.headers.get('content-length');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      if (contentLen) res.setHeader('Content-Length', contentLen);
      const nodeStream = Readable.fromWeb(upstream.body as any);
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      nodeStream.pipe(res);
    } catch {
      return res.status(502).json({
        success: false,
        error: 'Não foi possível transmitir o ficheiro PDF a partir da fonte externa.',
      });
    }
  }

  async function serveCachedCover(res: express.Response, cacheKey: string, coverUrl?: string) {
    if (!coverUrl) {
      return res.status(404).end();
    }
    const lastErrTs = coverErrorCooldown.get(cacheKey);
    if (lastErrTs && Date.now() - lastErrTs < COVER_ERROR_COOLDOWN_MS) {
      return res.status(404).end();
    }
    const safeKey = sanitizeInideId(cacheKey);
    const exts = ['jpg', 'png', 'webp'];
    for (const ext of exts) {
      try {
        const candidate = resolveConfinedPath(cacheDir, `cover-${safeKey}.${ext}`);
        if (fs.existsSync(candidate)) {
          const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
          res.setHeader('Content-Type', mime);
          res.setHeader('Cache-Control', 'public, max-age=86400');
          return fs.createReadStream(candidate).pipe(res);
        }
      } catch {}
    }

    try {
      const resp = await fetchSafeWithRedirects(coverUrl, { method: 'GET' }, 25_000);
      if (!resp.ok) {
        coverErrorCooldown.set(cacheKey, Date.now());
        return res.status(404).end();
      }
      const rawCtype = String(resp.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
      const buf = Buffer.from(await resp.arrayBuffer());
      if (buf.length < 16 || buf.length > 6 * 1024 * 1024) {
        coverErrorCooldown.set(cacheKey, Date.now());
        return res.status(404).end();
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
        return res.status(404).end();
      }
      const outPath = resolveConfinedPath(cacheDir, `cover-${safeKey}.${ext}`);
      fs.writeFileSync(outPath, buf);
      res.setHeader('Content-Type', mime);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.send(buf);
    } catch {
      coverErrorCooldown.set(cacheKey, Date.now());
      return res.status(404).end();
    }
  }

  // ------------------------------------------------------------------
  // 1. Leitura e Listagem Pública/Autenticada (escopo global + escola)
  // ------------------------------------------------------------------
  app.get('/api/inide-materials', (req, res) => {
    const requestedSchool = normalizeInideText(String(req.query.schoolName || req.headers['x-sigre-school-name'] || ''));
    const all = options.getMaterials();
    const visible = all.filter((item) => {
      const target = normalizeInideText(item.targetSchoolName || '');
      if (!target) return true;
      if (!requestedSchool) return false;
      return target === requestedSchool;
    });
    return res.json({ success: true, materials: visible, count: visible.length });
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
    await serveCachedCover(res, `official-${id}`, entry?.sourceCoverUrl);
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
    await serveCachedCover(res, `mat-${id}`, item?.coverUrl);
  });

  // ------------------------------------------------------------------
  // 3. Upload Binário Directo (raw PDF até 60 MB + header x-inide-meta)
  // ------------------------------------------------------------------
  app.post(
    '/api/admin/inide-materials/upload',
    expressPkg.raw({ type: 'application/pdf', limit: '60mb' }),
    async (req, res) => {
      const auth = await options.authenticateRequest(req, res, 'carregar materiais curriculares INIDE');
      if (!auth.ok) return;

      try {
        const metaHeader = String(req.headers['x-inide-meta'] || '').trim();
        if (!metaHeader) {
          return res.status(400).json({ success: false, error: 'Metadados do material em falta.' });
        }
        let rawMeta: Record<string, any>;
        try {
          rawMeta = JSON.parse(Buffer.from(metaHeader, 'base64').toString('utf-8'));
        } catch {
          return res.status(400).json({ success: false, error: 'Metadados em formato inválido.' });
        }

        const pdfBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        if (!pdfBuffer.length) {
          return res.status(400).json({ success: false, error: 'O ficheiro PDF enviado está vazio.' });
        }
        if (pdfBuffer.length > MAX_UPLOAD_BYTES) {
          return res.status(413).json({ success: false, error: 'O ficheiro PDF excede o limite máximo de 60 MB.' });
        }
        if (!isPdfBuffer(pdfBuffer)) {
          return res.status(400).json({
            success: false,
            error: 'Formato inválido: o ficheiro não corresponde a um documento PDF autêntico.',
          });
        }

        const actorSchool = getHeaderSchoolName(req, options, auth.actorEmail);
        const item = normalizeMaterialPayload(rawMeta, auth.actorEmail, auth.actorRole, actorSchool);
        item.attachmentName = sanitizePdfFileName(String(rawMeta?.fileName || item.title), item.id);
        item.attachmentDataUrl = `/api/inide-materials/file/${encodeURIComponent(item.id)}`;

        const filePath = resolveConfinedPath(uploadsDir, `${item.id}.pdf`);
        fs.writeFileSync(filePath, pdfBuffer);

        const next = [item, ...options.getMaterials().filter((m) => m.id !== item.id)];
        options.setMaterials(next);
        options.persistStore(true);

        return res.status(201).json({ success: true, material: item });
      } catch (err: any) {
        return res.status(400).json({
          success: false,
          error: err?.message || 'Não foi possível guardar o ficheiro PDF.',
        });
      }
    }
  );

  // ------------------------------------------------------------------
  // 4. Fallback JSON + Base64 PDF (POST /api/admin/inide-materials)
  // ------------------------------------------------------------------
  app.post('/api/admin/inide-materials', async (req, res) => {
    const auth = await options.authenticateRequest(req, res, 'registar materiais curriculares INIDE');
    if (!auth.ok) return;

    try {
      const body = req.body || {};
      const actorSchool = getHeaderSchoolName(req, options, auth.actorEmail);
      const item = normalizeMaterialPayload(body, auth.actorEmail, auth.actorRole, actorSchool);

      const base64Raw = String(body.fileBase64 || body.attachmentBase64 || '').trim();
      if (base64Raw) {
        const stripped = base64Raw.includes('base64,') ? base64Raw.split('base64,')[1] : base64Raw;
        const pdfBuffer = Buffer.from(stripped, 'base64');
        if (!isPdfBuffer(pdfBuffer)) {
          return res.status(400).json({
            success: false,
            error: 'O conteúdo anexado não corresponde a um ficheiro PDF válido.',
          });
        }
        if (pdfBuffer.length > MAX_UPLOAD_BYTES) {
          return res.status(413).json({ success: false, error: 'O ficheiro excede o limite de 60 MB.' });
        }
        const filePath = resolveConfinedPath(uploadsDir, `${item.id}.pdf`);
        fs.writeFileSync(filePath, pdfBuffer);
        item.attachmentName = sanitizePdfFileName(String(body.attachmentName || body.fileName || item.title), item.id);
        item.attachmentDataUrl = `/api/inide-materials/file/${encodeURIComponent(item.id)}`;
      }

      const next = [item, ...options.getMaterials().filter((m) => m.id !== item.id)];
      options.setMaterials(next);
      options.persistStore(true);
      return res.status(201).json({ success: true, material: item });
    } catch (err: any) {
      return res.status(400).json({
        success: false,
        error: err?.message || 'Erro ao registar o material curricular.',
      });
    }
  });

  // ------------------------------------------------------------------
  // 5. Importação por URL pública (SSRF guard + probe Range %PDF-)
  // ------------------------------------------------------------------
  app.post('/api/admin/inide-materials/import-url', async (req, res) => {
    const auth = await options.authenticateRequest(req, res, 'importar materiais curriculares por URL');
    if (!auth.ok) return;

    try {
      const body = req.body || {};
      const rawUrl = String(body.sourceUrl || body.url || '').trim();
      if (!rawUrl) {
        return res.status(400).json({ success: false, error: 'Informe um endereço URL público válido.' });
      }

      let resolvedUrl = resolveIndirectPdfUrl(rawUrl);
      await assertResolvedHostIsPublic(resolvedUrl);
      if (/mediafire\.com\/file\//i.test(resolvedUrl)) {
        resolvedUrl = await resolveMediaFireDirectUrl(resolvedUrl);
        await assertResolvedHostIsPublic(resolvedUrl);
      }

      // Sonda inicial Range: bytes=0-15 para confirmar assinatura %PDF-
      let probeResp: Response;
      try {
        probeResp = await fetchSafeWithRedirects(
          resolvedUrl,
          { method: 'GET', headers: { Range: 'bytes=0-15' } },
          15_000
        );
      } catch (err: any) {
        return res.status(400).json({
          success: false,
          error: err?.message || 'Não foi possível aceder ao endereço indicado.',
        });
      }

      if (!probeResp.ok) {
        return res.status(400).json({
          success: false,
          error: `O servidor de origem recusou o acesso ao ficheiro (código ${probeResp.status}).`,
        });
      }

      const probeBuf = Buffer.from(await probeResp.arrayBuffer());
      if (!isPdfBuffer(probeBuf)) {
        return res.status(400).json({
          success: false,
          error: 'O link informado não aponta para um ficheiro PDF válido.',
        });
      }

      const contentRange = probeResp.headers.get('content-range') || '';
      const rangeTotalMatch = contentRange.match(/\/(\d+)$/);
      const totalBytes = rangeTotalMatch
        ? Number(rangeTotalMatch[1])
        : Number(probeResp.headers.get('content-length') || '0');

      const actorSchool = getHeaderSchoolName(req, options, auth.actorEmail);
      const item = normalizeMaterialPayload(body, auth.actorEmail, auth.actorRole, actorSchool);
      const inferredName = (() => {
        try {
          const u = new URL(resolvedUrl);
          const seg = decodeURIComponent(path.basename(u.pathname));
          if (seg && seg.toLowerCase().endsWith('.pdf')) return seg;
        } catch {}
        return `${item.title}.pdf`;
      })();
      item.attachmentName = sanitizePdfFileName(String(body.fileName || inferredName), item.id);
      item.attachmentDataUrl = `/api/inide-materials/file/${encodeURIComponent(item.id)}`;

      if (totalBytes > 0 && totalBytes <= MAX_IMPORT_DISK_BYTES) {
        const fullResp = await fetchSafeWithRedirects(resolvedUrl, { method: 'GET' }, UPSTREAM_TIMEOUT_MS);
        if (fullResp.ok) {
          const fullBuf = Buffer.from(await fullResp.arrayBuffer());
          if (isPdfBuffer(fullBuf) && fullBuf.length <= MAX_IMPORT_DISK_BYTES) {
            const target = resolveConfinedPath(uploadsDir, `${item.id}.pdf`);
            fs.writeFileSync(target, fullBuf);
          } else {
            item.externalSourceUrl = resolvedUrl;
          }
        } else {
          item.externalSourceUrl = resolvedUrl;
        }
      } else {
        // Ficheiros > 45 MB (ou tamanho desconhecido) ficam em modo streaming sob demanda
        item.externalSourceUrl = resolvedUrl;
      }

      const next = [item, ...options.getMaterials().filter((m) => m.id !== item.id)];
      options.setMaterials(next);
      options.persistStore(true);

      return res.status(201).json({
        success: true,
        material: item,
        storedLocally: !item.externalSourceUrl,
      });
    } catch (err: any) {
      return res.status(400).json({
        success: false,
        error: err?.message || 'Erro ao importar o material curricular por URL.',
      });
    }
  });

  // ------------------------------------------------------------------
  // 6. Remoção com Validação de Escopo (admin total / director só própria escola)
  // ------------------------------------------------------------------
  app.delete('/api/admin/inide-materials/:id', async (req, res) => {
    const auth = await options.authenticateRequest(req, res, 'remover materiais curriculares INIDE');
    if (!auth.ok) return;

    const id = sanitizeInideId(req.params.id);
    const list = options.getMaterials();
    const target = list.find((m) => m.id === id);
    if (!target) {
      return res.status(404).json({ success: false, error: 'Material não encontrado.' });
    }

    if (auth.actorRole === 'diretor') {
      const actorSchool = normalizeInideText(getHeaderSchoolName(req, options, auth.actorEmail));
      const itemSchool = normalizeInideText(target.targetSchoolName || '');
      if (!itemSchool || !actorSchool || itemSchool !== actorSchool) {
        return res.status(403).json({
          success: false,
          error: 'A Direcção Escolar só pode remover materiais pertencentes à sua própria escola.',
        });
      }
    }

    try {
      const filePath = resolveConfinedPath(uploadsDir, `${id}.pdf`);
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {}
    try {
      const cachePath = resolveConfinedPath(cacheDir, `mat-${id}.pdf`);
      if (fs.existsSync(cachePath)) fs.unlinkSync(cachePath);
    } catch {}

    options.setMaterials(list.filter((m) => m.id !== id));
    options.persistStore(true);
    return res.json({ success: true, deletedId: id });
  });

  // ------------------------------------------------------------------
  // 7. Pesquisa em Fontes Externas (Internet Archive, GEI, Só Ciência)
  // ------------------------------------------------------------------
  app.get('/api/admin/inide-materials/search-sources', async (req, res) => {
    const auth = await options.authenticateRequest(req, res, 'pesquisar fontes curriculares externas');
    if (!auth.ok) return;

    const q = String(req.query.q || '').trim().slice(0, 120);
    if (!q) {
      return res.json({ success: true, results: [] });
    }

    const existingTitles = new Set([
      ...options.getMaterials().map((m) => normalizeInideText(cleanMaterialTitle(m.title))),
      ...INIDE_OFFICIAL_CATALOG.map((c) => normalizeInideText(cleanMaterialTitle(c.title))),
    ]);

    const annotate = (items: Omit<InideExternalSearchResult, 'alreadyInLibrary'>[]): InideExternalSearchResult[] =>
      items.map((r) => {
        const grade = inferGradeFromText(r.title);
        return {
          ...r,
          suggestedKind: r.suggestedKind || inferKindFromTitle(r.title),
          suggestedSubject: r.suggestedSubject || inferSubjectFromTitle(r.title),
          suggestedGrade: r.suggestedGrade || grade,
          suggestedCycle: r.suggestedCycle || inferCycleFromGrade(grade, r.title),
          alreadyInLibrary: existingTitles.has(normalizeInideText(cleanMaterialTitle(r.title))),
        };
      });

    const [archiveRes, geiRes] = await Promise.allSettled([
      searchInternetArchive(q),
      searchGeiCurricula(q),
    ]);

    const combined: Omit<InideExternalSearchResult, 'alreadyInLibrary'>[] = [];
    if (archiveRes.status === 'fulfilled') combined.push(...archiveRes.value);
    if (geiRes.status === 'fulfilled') combined.push(...geiRes.value);

    return res.json({
      success: true,
      query: q,
      results: annotate(combined).slice(0, 24),
    });
  });
}

function inferGradeFromText(text: string): string {
  const norm = normalizeInideText(text);
  if (norm.includes('pre-escolar') || norm.includes('pre escolar')) return 'Pré-Escolar';
  if (norm.includes('iniciacao')) return 'Iniciação';
  const m = norm.match(/(\d{1,2})\s*[ªa°º]?\s*(classe|ano)/i);
  if (m) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 13) return `${n}.ª Classe`;
  }
  return '1.ª Classe';
}

async function searchInternetArchive(query: string): Promise<Omit<InideExternalSearchResult, 'alreadyInLibrary'>[]> {
  try {
    const encoded = encodeURIComponent(`(${query}) AND (angola OR inide OR med) AND format:PDF`);
    const url = `https://archive.org/advancedsearch.php?q=${encoded}&fl[]=identifier&fl[]=title&fl[]=description&rows=12&output=json`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SEARCH_TIMEOUT_MS);
    try {
      const resp = await fetch(url, { signal: controller.signal });
      if (!resp.ok) return [];
      const data: any = await resp.json();
      const docs = Array.isArray(data?.response?.docs) ? data.response.docs : [];
      return docs.map((d: any) => ({
        id: `ia-${String(d.identifier || '')}`,
        title: String(d.title || d.identifier || 'Documento PDF'),
        source: 'Internet Archive',
        url: `https://archive.org/download/${encodeURIComponent(String(d.identifier))}/${encodeURIComponent(String(d.identifier))}.pdf`,
        coverUrl: `https://archive.org/services/img/${encodeURIComponent(String(d.identifier))}`,
        snippet: typeof d.description === 'string' ? d.description.slice(0, 160) : undefined,
      }));
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return [];
  }
}

async function searchGeiCurricula(query: string): Promise<Omit<InideExternalSearchResult, 'alreadyInLibrary'>[]> {
  try {
    const encoded = encodeURIComponent(`${query} Angola`);
    const url = `https://curricula.gei.de/api/search?q=${encoded}&limit=8`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SEARCH_TIMEOUT_MS);
    try {
      const resp = await fetch(url, { signal: controller.signal });
      if (!resp.ok) return [];
      const data: any = await resp.json();
      const items = Array.isArray(data?.results || data?.items || data) ? (data?.results || data?.items || data) : [];
      return items
        .filter((it: any) => it && (it.pdfUrl || it.url))
        .slice(0, 8)
        .map((it: any, i: number) => ({
          id: `gei-${String(it.id || i)}`,
          title: String(it.title || 'Documento Curricular'),
          source: 'GEI Curricula Depot',
          url: String(it.pdfUrl || it.url),
          snippet: typeof it.description === 'string' ? it.description.slice(0, 160) : undefined,
        }));
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return [];
  }
}
