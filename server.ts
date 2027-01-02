import express from "express";
import http from "http";
import path from "path";
import fs from "fs";
import zlib from "zlib";
import crypto from "crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { createServer as createViteServer } from "vite";
import dotenv from "dotenv";
import {
  enrichAndFilterAuditEntries,
  formatAuditDateTimePt,
  inferAuditPage,
} from "./src/utils/auditExtract";
import { setupSignalingServer, getRoomsList, createOrGetRoom, getRoomPresence, dispatchHttpSignal, getSocketIOServer } from "./server/signaling";
import {
  getBinaryMimeType,
  getVerifiedPackagesCatalog,
  resolveVerifiedLocalBinary,
  saveVerifiedUploadedBinary,
  verifyExternalPackageBinary,
} from "./server/nativePackages";
import { registerInideMaterialsRoutes } from "./server/inideMaterialsRoutes";
import { registerDemandsAndPortalRoutes } from "./server/demandsAndPortalRoutes";
import {
  isServerSupabaseConfigured,
  registerSupabaseRelayAndAuthRoutes,
  resolveSigreSessionOrFirebaseActor,
} from "./server/supabaseRelay";
import {
  CACHE_CONTROL,
  SingleFlightCoalescer,
  appendVaryHeader,
  computeWeakEtag,
  isIfNoneMatchFresh,
} from "./server/httpCacheUtils";
import {
  validateAngolaBI,
  validateAngolaPhone,
  validateEmail,
  validateGrade,
  validateFullName,
  validateBirthDate,
  validateTrimestre,
} from "./src/utils/formConstraints";
import {
  areSameCanonicalSchool,
  deduplicateSchoolsCanonical,
  isPlaceholderSchoolName,
  isRetiredDuplicateOrPlaceholderSchoolId,
  RETIRED_DUPLICATE_SCHOOL_ID_MAP,
  RETIRED_PLACEHOLDER_SCHOOL_IDS,
} from "./src/utils/schoolMatcher";
import {
  CANONICAL_SCHOOLS,
  CANONICAL_DIRECTORS,
  CANONICAL_TEACHERS,
  CANONICAL_STUDENTS,
  CANONICAL_STAFF,
  CANONICAL_DME_STAFF,
  CANONICAL_APPLICATIONS,
  CANONICAL_USERS,
  CANONICAL_DECLARACAO_SERVICO,
  CANONICAL_GUIAS_FERIAS,
  CANONICAL_GUIAS_COLOCACAO,
  CANONICAL_FICHAS_AVALIACAO,
} from "./src/data/canonicalNetworkSeed";

dotenv.config();

function getClientIp(req: express.Request): string {
  const cfIp = req.headers["cf-connecting-ip"];
  if (typeof cfIp === "string" && cfIp.trim()) {
    return cfIp.split(",")[0].trim();
  }
  if (Array.isArray(cfIp) && cfIp[0]?.trim()) {
    return cfIp[0].split(",")[0].trim();
  }
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    return forwarded.split(",")[0].trim();
  }
  if (Array.isArray(forwarded) && forwarded[0]?.trim()) {
    return forwarded[0].split(",")[0].trim();
  }
  return req.socket.remoteAddress || "127.0.0.1";
}

async function startServer() {
  const app = express();
  app.set("trust proxy", true);
  const PORT = Number(process.env.PORT) || 3000;

  // SSD: High-Capacity Request Payload Limit (100MB for large batches of alunos, professores & outros funcionários)
  app.use(express.json({ limit: "100mb" }));
  app.use(express.urlencoded({ limit: "100mb", extended: true }));

  // SSD: Essential Security Headers
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-XSS-Protection", "1; mode=block");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    // Explicitly grant camera, microphone and display-capture permissions
    res.setHeader("Permissions-Policy", "camera=(self *), microphone=(self *), display-capture=(self *)");
    next();
  });

  // Safe default for all /api/* responses: private, no-store (public catalog routes override explicitly)
  // Lightweight built-in non-blocking gzip compression for large /api/* JSON responses (> 16KB)
  app.use("/api", (req, res, next) => {
    res.setHeader("Cache-Control", CACHE_CONTROL.PRIVATE_NO_STORE);
    const acceptEncoding = String(req.headers["accept-encoding"] || "");
    if (!acceptEncoding.includes("gzip")) return next();
    const origJson = res.json.bind(res);
    (res as any).json = (body: any) => {
      if (res.headersSent || res.getHeader("Content-Encoding")) {
        return origJson(body);
      }
      try {
        const jsonStr = JSON.stringify(body);
        if (jsonStr && jsonStr.length > 16384) {
          zlib.gzip(Buffer.from(jsonStr, "utf-8"), { level: 4 }, (gzErr, gz) => {
            if (res.headersSent) return;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            if (gzErr || !gz) {
              res.end(jsonStr);
              return;
            }
            res.setHeader("Content-Encoding", "gzip");
            appendVaryHeader(res, "Accept-Encoding");
            res.setHeader("Content-Length", gz.length);
            res.end(gz);
          });
          return res;
        }
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        return res.end(jsonStr);
      } catch {
        return origJson(body);
      }
    };
    next();
  });

  // ============================================================================
  // LIMITS OF REQUEST: Sliding Window Rate Limiting Engine (In-Memory)
  // ============================================================================
  interface RateRecord {
    count: number;
    firstRequestTime: number;
  }
  const apiRateMap = new Map<string, RateRecord>();
  const sensitiveRateMap = new Map<string, RateRecord>();

  // In-memory persistent audit log buffer (synchronized with frontend/Firebase)
  const auditLogsStore: Array<{
    id: string;
    action: string;
    severity: string;
    actorId: string;
    actorName?: string;
    actorRole: string;
    schoolName?: string;
    targetId?: string;
    targetType?: string;
    details: string;
    page?: string;
    durationSeconds?: number;
    timestamp: string;
    ipAddress?: string;
  }> = [];

  const auditRequestContextStorage = new AsyncLocalStorage<{
    page?: string;
    durationSeconds?: number;
    actorEmail?: string;
    actorRole?: string;
    ipAddress?: string;
  }>();
  const auditLastActionByActor = new Map<string, number>();

  const sanitizeImageDataUrl = (value: unknown, fallback = ""): string => {
    if (typeof value !== "string") return fallback;
    const trimmed = value.trim();
    if (!trimmed) return "";
    if (trimmed.length > 450_000) return fallback;
    return /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)
      ? trimmed
      : fallback;
  };

  const appendAudit = (
    actor: string,
    action: string,
    target: string,
    detail: string,
    meta?: {
      actorName?: string;
      actorRole?: string;
      schoolName?: string;
      severity?: string;
      page?: string;
      durationSeconds?: number;
      ipAddress?: string;
    }
  ) => {
    const ctx = auditRequestContextStorage.getStore();
    const actorId = String(actor || ctx?.actorEmail || "sistema").trim().substring(0, 128);
    const nowMs = Date.now();
    const actorKey = actorId.toLowerCase();
    const explicitDur =
      typeof meta?.durationSeconds === "number" && Number.isFinite(meta.durationSeconds)
        ? Math.max(0, Math.round(meta.durationSeconds))
        : typeof ctx?.durationSeconds === "number" && Number.isFinite(ctx.durationSeconds)
          ? Math.max(0, Math.round(ctx.durationSeconds))
          : undefined;
    let computedDuration = explicitDur;
    if (computedDuration === undefined && actorKey && actorKey !== "sistema") {
      const prevMs = auditLastActionByActor.get(actorKey);
      if (prevMs && nowMs - prevMs > 0 && nowMs - prevMs <= 30 * 60 * 1000) {
        computedDuration = Math.max(1, Math.round((nowMs - prevMs) / 1000));
      }
    }
    if (actorKey && actorKey !== "sistema") {
      auditLastActionByActor.set(actorKey, nowMs);
    }

    const entry = {
      id: `audit-${nowMs}-${Math.random().toString(36).substring(2, 7)}`,
      action: String(action || "ACTION").substring(0, 60),
      severity: String(meta?.severity || "INFO").substring(0, 20),
      actorId,
      actorName: meta?.actorName ? String(meta.actorName).substring(0, 120) : undefined,
      actorRole: String(meta?.actorRole || ctx?.actorRole || "sistema").substring(0, 40),
      schoolName: meta?.schoolName ? String(meta.schoolName).substring(0, 140) : undefined,
      targetId: target ? String(target).substring(0, 128) : undefined,
      targetType: target ? String(target).substring(0, 50) : undefined,
      details: String(detail || "").substring(0, 500),
      page: meta?.page || ctx?.page || inferAuditPage({ action, target, detail }),
      durationSeconds: computedDuration,
      timestamp: new Date(nowMs).toISOString(),
      ipAddress: meta?.ipAddress || ctx?.ipAddress,
    };
    auditLogsStore.push(entry);
    if (auditLogsStore.length > 1000) auditLogsStore.shift();
    return entry;
  };

  // In-memory persistent transaction store for state rollbacks
  interface ServerTransaction {
    id: string;
    timestamp: string;
    entityType: string;
    entityId: string;
    action: string;
    description: string;
    authorId: string;
    authorName: string;
    authorRole: string;
    previousState: any;
    newState: any;
    rolledBack: boolean;
    rolledBackAt?: string;
    rolledBackBy?: string;
  }
  const serverTransactionsStore: ServerTransaction[] = [];

  // ============================================================================
  // SHARED NETWORK REGISTRY STORE (PERSISTED ON DISK FOR ALL USERS / SESSIONS)
  // ============================================================================
  interface NetworkRegistryStore {
    schools: any[];
    directors: any[];
    teachers: any[];
    students: any[];
    staff?: any[];
    dmeStaff?: any[];
    applications: any[];
    efectividade: any[];
    declaracaoServico?: any[];
    guiasFerias?: any[];
    guiasColocacao?: any[];
    fichasAvaliacao?: any[];
    cadastroDocente?: any[];
    miniPautas?: any[];
    rooms?: any[];
    turmas?: any[];
    classes?: any[];
    users?: any[];
    quickRequests: any[];
    announcements?: any[];
    studentAttendance?: any[];
    teacherAttendance?: any[];
    attendanceNotes?: any[];
    chatChannels?: any[];
    chatMessages?: any[];
    inideMaterials?: any[];
    demands?: any[];
    declarations?: any[];
    kvStore?: Record<string, any>;
    tombstones?: string[];
    updatedAt: string;
  }

  const networkDataDir = path.join(process.cwd(), "data");
  const networkStoreFile = path.join(networkDataDir, "sigre-network-store.json");
  const networkStoreBackupFile = path.join(networkDataDir, "sigre-network-store.bak.json");
  const networkStoreTmpFile = path.join(networkDataDir, "sigre-network-store.json.tmp");
  const backupsDir = path.join(networkDataDir, "backups");

  const ELIMINATED_EXACT_IDS = new Set([
    "sch-1790810466749",
    "sch-1792936202845",
    "sige-113013",
    "usr_1790893847062",
    "dir-dossier-usr_1790893847062",
    "dir-dossier-usr_1793568518418",
    "usr_1793568518418",
    "std-1793571845753",
    "std-1793575332234",
    "std-1793568820276",
    "efec-1792754014681-206",
    "efec-1792944193609-356",
    "efec-1792963605316-86",
  ]);

  function normalizeAscii(str: any): string {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase();
  }

  function isEliminatedSchoolOrRecord(item: any): boolean {
    if (!item || typeof item !== "object") return false;
    const rawId = String(item.id || item.userId || "").trim().toLowerCase();
    if (rawId && ELIMINATED_EXACT_IDS.has(rawId)) return true;

    const candidateFields = [
      item.id,
      item.userId,
      item.schoolId,
      item.escolaId,
      item.targetSchoolId,
      item.codigoSige,
      item.codigoSIGE,
      item.name,
      item.nome,
      item.nomeCompleto,
      item.fullName,
      item.requesterName,
      item.schoolName,
      item.escola,
      item.nomeEscola,
      item.nomeOficial,
      item.escolaColocacao,
      item.escolaDestino,
      item.escolaOrigem,
      item.targetSchoolName,
      item.directorName,
      item.guardianName,
      item.parentName,
      item.registrationData?.identificacao?.nomeOficial,
      item.registrationData?.identificacao?.codigoSige,
      item.registrationData?.nomeOficial,
      item.registrationData?.codigoSIGE,
      item.registrationData?.director?.nome,
    ];

    for (const val of candidateFields) {
      if (!val) continue;
      const norm = normalizeAscii(val);
      if (
        norm.includes("so ciencia da educacao") ||
        norm === "so da educacao" ||
        norm.includes("sige-113013") ||
        norm.includes("modelo central") ||
        ELIMINATED_EXACT_IDS.has(norm)
      ) {
        return true;
      }
    }

    // Sanitize searchTokens in place if present
    if (Array.isArray(item.searchTokens)) {
      item.searchTokens = item.searchTokens.filter((tok: any) => {
        const nt = normalizeAscii(tok);
        return (
          !nt.includes("so ciencia da educacao") &&
          nt !== "so da educacao"
        );
      });
    }

    return false;
  }

  function isItemTombstoned(col: string, item: any, tombstonesSet: Set<string>): boolean {
    if (!item || typeof item !== "object" || tombstonesSet.size === 0) return false;
    const baseCandidates = [
      item.id,
      item.userId,
      item.bi,
      item.biNif,
      item.biNumber,
      item.numeroDocumento,
      item.agente,
      item.numeroAgente,
      item.ref,
      item.protocol,
      item.email,
    ];
    if (col === "schools") {
      baseCandidates.push(item.name, item.nomeOficial);
    }

    const candidates = baseCandidates
      .filter(Boolean)
      .map((v) => String(v).trim().toLowerCase());

    for (const c of candidates) {
      const sanitizedC = c.replace(/[\/\\.#$[\]]/g, "_");
      if (
        tombstonesSet.has(`${col}:${c}`) ||
        tombstonesSet.has(`${col}::${c}`) ||
        tombstonesSet.has(`${col}:${sanitizedC}`) ||
        tombstonesSet.has(`${col}::${sanitizedC}`) ||
        tombstonesSet.has(`*:${c}`) ||
        tombstonesSet.has(`*::${c}`) ||
        tombstonesSet.has(c)
      ) {
        return true;
      }
    }
    return false;
  }

  function stripNestedRegistrationDataServer(item: any): any {
    if (!item || typeof item !== "object" || Array.isArray(item)) return item;
    let next = item;
    if (next.registrationData && typeof next.registrationData === "object" && !Array.isArray(next.registrationData)) {
      if ("registrationData" in next.registrationData) {
        const { registrationData: _nested, ...cleanReg } = next.registrationData;
        next = { ...next, registrationData: cleanReg };
      }
    }
    if (typeof next.logoSvg === "string" && next.logoSvg.trim() !== "") {
      const cleanedSvg = next.logoSvg
        .replace(/<script[\s\S]*?<\/script>/gi, "")
        .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
        .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
        .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
        .replace(/javascript:/gi, "");
      if (cleanedSvg !== next.logoSvg) {
        next = { ...next, logoSvg: cleanedSvg };
      }
    }
    return next;
  }

  function sanitizeCollectionList(col: string, arr: any[], tombstonesSet: Set<string>): any[] {
    if (!Array.isArray(arr)) return [];
    const out: any[] = [];
    for (const item of arr) {
      if (!item || typeof item !== "object") continue;
      if (isEliminatedSchoolOrRecord(item)) continue;
      if (isItemTombstoned(col, item, tombstonesSet)) continue;
      out.push(stripNestedRegistrationDataServer(item));
    }
    return out;
  }

  function normalizeStoreObject(parsed: any): NetworkRegistryStore {
    const rawTombstones: string[] = Array.isArray(parsed?.tombstones)
      ? parsed.tombstones
          .map((t: any) => String(t || "").trim().toLowerCase())
          .filter((t: string) => Boolean(t) && !t.includes("socienciadaeduca2018"))
      : [];
    for (const eid of ELIMINATED_EXACT_IDS) {
      rawTombstones.push(eid);
    }
    rawTombstones.push("schools:só ciência da educação");
    rawTombstones.push("schools:so ciencia da educacao");
    rawTombstones.push("schools::só ciência da educação");
    rawTombstones.push("schools::so ciencia da educacao");
    const tombstones = Array.from(new Set(rawTombstones));
    const tombstonesSet = new Set(tombstones);

    return {
      schools: sanitizeCollectionList("schools", parsed?.schools, tombstonesSet),
      directors: sanitizeCollectionList("directors", parsed?.directors, tombstonesSet),
      teachers: sanitizeCollectionList("teachers", parsed?.teachers, tombstonesSet),
      students: sanitizeCollectionList("students", parsed?.students, tombstonesSet),
      staff: sanitizeCollectionList("staff", parsed?.staff, tombstonesSet),
      dmeStaff: sanitizeCollectionList("dme_staff", parsed?.dmeStaff, tombstonesSet),
      applications: sanitizeCollectionList("applications", parsed?.applications, tombstonesSet),
      efectividade: sanitizeCollectionList("efectividade", parsed?.efectividade, tombstonesSet),
      declaracaoServico: sanitizeCollectionList("declaracao_servico", parsed?.declaracaoServico, tombstonesSet),
      guiasFerias: sanitizeCollectionList("guias_ferias", parsed?.guiasFerias, tombstonesSet),
      guiasColocacao: sanitizeCollectionList("guias_colocacao", parsed?.guiasColocacao, tombstonesSet),
      fichasAvaliacao: sanitizeCollectionList("fichas_avaliacao", parsed?.fichasAvaliacao, tombstonesSet),
      cadastroDocente: sanitizeCollectionList("cadastro_docente", parsed?.cadastroDocente, tombstonesSet),
      miniPautas: sanitizeCollectionList("grades", parsed?.miniPautas, tombstonesSet),
      rooms: sanitizeCollectionList("rooms", parsed?.rooms, tombstonesSet),
      turmas: sanitizeCollectionList("turmas", parsed?.turmas, tombstonesSet),
      classes: sanitizeCollectionList("classes", parsed?.classes, tombstonesSet),
      users: sanitizeCollectionList("users", parsed?.users, tombstonesSet),
      quickRequests: sanitizeCollectionList("quickRequests", parsed?.quickRequests, tombstonesSet),
      announcements: sanitizeCollectionList("announcements", parsed?.announcements, tombstonesSet),
      studentAttendance: sanitizeCollectionList("student_attendance", parsed?.studentAttendance, tombstonesSet),
      teacherAttendance: sanitizeCollectionList("teacher_attendance", parsed?.teacherAttendance, tombstonesSet),
      attendanceNotes: sanitizeCollectionList("attendance_notes", parsed?.attendanceNotes, tombstonesSet),
      chatChannels: sanitizeCollectionList("chat_channels", parsed?.chatChannels, tombstonesSet),
      chatMessages: sanitizeCollectionList("chat_messages", parsed?.chatMessages, tombstonesSet),
      inideMaterials: Array.isArray(parsed?.inideMaterials) ? parsed.inideMaterials.filter(Boolean) : [],
      demands: Array.isArray(parsed?.demands) ? parsed.demands.filter(Boolean) : [],
      declarations: Array.isArray(parsed?.declarations) ? parsed.declarations.filter(Boolean) : [],
      kvStore: parsed?.kvStore && typeof parsed.kvStore === "object" ? parsed.kvStore : {},
      tombstones,
      updatedAt: parsed?.updatedAt || new Date().toISOString(),
    };
  }

  function loadNetworkStore(): NetworkRegistryStore {
    const candidates = [networkStoreFile, networkStoreBackupFile];
    for (const fileCandidate of candidates) {
      try {
        if (fs.existsSync(fileCandidate)) {
          const raw = fs.readFileSync(fileCandidate, "utf-8");
          if (raw && raw.trim().length > 2) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === "object") {
              return normalizeStoreObject(parsed);
            }
          }
        }
      } catch (err) {
        console.warn(`[NetworkStore] Failed to read ${path.basename(fileCandidate)}, trying fallback:`, err);
      }
    }

    // Fallback to latest backup snapshot if main and .bak files were corrupted
    try {
      if (fs.existsSync(backupsDir)) {
        const files = fs
          .readdirSync(backupsDir)
          .filter((f) => f.endsWith(".json"))
          .sort()
          .reverse();
        for (const f of files) {
          try {
            const raw = fs.readFileSync(path.join(backupsDir, f), "utf-8");
            const parsed = JSON.parse(raw);
            if (parsed?.store && typeof parsed.store === "object") {
              console.info(`[NetworkStore] Recovered state from backup snapshot: ${f}`);
              return normalizeStoreObject(parsed.store);
            }
          } catch {}
        }
      }
    } catch {}

    return normalizeStoreObject({});
  }

  const networkStore: NetworkRegistryStore = loadNetworkStore();

  const OFFICIAL_QUESSUA_SCHOOL_NAMES = [
    "Complexo Escolar Católico n.º 166 MJE São Pedro – Quêssua",
    "Complexo Escolar Católico n.º 269 MJE – Lar Nazaré – Quêssua",
    "Complexo Escolar Católico n.º 274 MJE – Nossa Senhora de Guadalupe – Quêssua",
    "Complexo Escolar Católico n.º 282 MJE – Kudyelela – Quêssua",
    "Complexo Escolar Católico n.º 290 MJE – Paz e Amor – Quêssua",
    "Complexo Escolar Católico n.º 293 MJE – São Francisco de Assis – Quêssua",
    "Complexo Escolar Metodista n.º 294 MJE – Missão do Quêssua – Quêssua",
    "Complexo Escolar Metodista Sião n.º 288 MJE – Episcopal Africana – Quêssua",
    "Complexo Escolar Metodista Sião n.º 289 MJE – Monte Sinai – Quêssua",
    "Complexo Escolar Missionário n.º 263 MJE – Bom Deus – Quêssua",
    "Complexo Escolar n.º 285 MJE – Cambondo – Quêssua",
    "Complexo Escolar n.º 291 MJE – Quissol – Quêssua",
    "Complexo Escolar n.º 292 MJE – Samora Machel – Quêssua",
    "Escola Primária Metodista n.º 209 MJE – São Paulo – Quêssua",
    "Escola Primária Metodista Sião n.º 207 MJE – Rei Salomão – Quêssua",
    "Escola Primária Católica n.º 202 MJE – Edith Almeida De Sousa – Quêssua",
    "Escola Primária Católica n.º 208 MJE – Santa Teresinha – Quêssua",
    "Escola Primária Católica n.º 210 MJE – Vila Matilde – Quêssua",
    "Escola Primária IEPA n.º 163 MJE – Rev. Ferreira Francisco – Quêssua",
    "Escola Primária n.º 115 MJE – Cabuabuata – Quêssua",
    "Escola Primária n.º 199 MJE – Campo da Vitória – Quêssua",
    "Escola Primária n.º 200 MJE – Comandante Gika – Quêssua",
    "Escola Primária n.º 201 MJE – Dr. António Agostinho Neto – Quêssua",
    "Escola Primária n.º 203 MJE – Luzia Inglês Van – Quêssua",
    "Escola Primária n.º 204 MJE – Major Kanhangulo – Quêssua",
    "Escola Primária n.º 205 MJE – Quizanga – Quêssua",
    "Escola Primária n.º 206 MJE – Quizanga da Barraca – Quêssua",
    "Escola Primária n.º 125 – Cazeta – Quêssua",
    "Liceu Nº 314 MJE - 4 de Janeiro – Quêssua",
    "Instituto Técnico Agrário do Quêssua-27009 - MJE",
  ];

  function buildDefaultSchoolRecord(schoolName: string, schoolId?: string, directorName?: string, directorEmail?: string, directorPhone?: string): any {
    const cleanName = schoolName.trim().replace(/\s+/g, " ");
    const norm = normalizeAscii(cleanName);
    const hashNum = Math.abs(norm.split("").reduce((acc, ch) => ((acc << 5) - acc + ch.charCodeAt(0)) | 0, 100000));
    const id = schoolId || `sch-quessua-${hashNum}`;
    const codeMatch = cleanName.match(/n\.?º?\s*(\d+)/i) || cleanName.match(/(\d{3,5})/);
    const codigoSIGE = codeMatch ? `SIGE-${codeMatch[1].padStart(6, "0")}` : `SIGE-${String(hashNum).slice(0, 6)}`;
    const isComplex = norm.includes("complexo");
    const isLiceu = norm.includes("liceu") || norm.includes("instituto");
    const category = isLiceu ? "IIº Ciclo" : isComplex ? "Polivalente" : "Ensino Primário";
    const dirName = directorName || "Diretor a Designar";

    let zone = "Quêssua";
    if (norm.includes("cambondo")) zone = "Cambondo";
    else if (norm.includes("cabuabuata")) zone = "Cabuabuata";
    else if (norm.includes("quissol")) zone = "Quissol";
    else if (norm.includes("quizanga")) zone = "Quizanga";
    else if (norm.includes("cazeta") || norm.includes("caxeta")) zone = "Cazeta";
    else if (norm.includes("vila matilde")) zone = "Vila Matilde";
    else if (norm.includes("campo da vitoria")) zone = "Campo da Vitória";

    return {
      id,
      name: cleanName,
      directorName: dirName,
      teachersCount: 0,
      classesCount: isComplex ? 9 : isLiceu ? 4 : 6,
      roomsCount: isComplex ? 12 : isLiceu ? 14 : 8,
      turmasCount: isComplex ? 16 : isLiceu ? 14 : 10,
      location: `${zone} - Quêssua`,
      studentsWithDocs: 0,
      studentsWithoutDocs: 0,
      declaredStudentsCount: isComplex ? 480 : isLiceu ? 520 : 320,
      performanceRate: 88,
      attendanceRate: 94,
      category,
      natureza: "Pública",
      codigoSIGE,
      phone: directorPhone || "+244 923 000 000",
      email: directorEmail || "escola.quessua@ucore.edu.ao",
      registrationData: {
        id,
        nomeOficial: cleanName,
        codigoSIGE,
        endereco: {
          rua: "Rua Principal",
          bairro: zone,
          comuna: "Quêssua Sede",
          municipio: "Quêssua",
          provincia: "Malanje",
        },
        coordenadas: { latitude: "-9.47214", longitude: "16.48391" },
        contactoTelefonico: directorPhone || "+244 923 000 000",
        emailDireccao: directorEmail || "escola.quessua@ucore.edu.ao",
        director: {
          nome: dirName,
          contacto: directorPhone || "+244 923 000 000",
          email: directorEmail || "director@ucore.edu.ao",
        },
        anoCriacao: 1985,
        natureza: "Pública",
        oferta: {
          preEscolar: {
            activo: isComplex,
            creche: false,
            jardim1: false,
            jardim2: false,
            centroInfantil: false,
            cicCec: false,
            iniciacao: isComplex,
          },
          primario: {
            activo: !isLiceu,
            regular1a6: !isLiceu,
            adultosModulos: false,
            praeerEtapas: false,
          },
          secundario: {
            activo: isComplex || isLiceu,
            ciclo1Geral: isComplex,
            ciclo1TecnicoProfissional: false,
            ciclo1AdultosEJA: false,
            ciclo2Geral: isLiceu,
            ciclo2TecnicoProfissional: norm.includes("instituto"),
            ciclo2FormacaoProfessores: false,
          },
          ensinoEspecial: {
            activo: false,
            preEscolarIniciacao: false,
            primarioEspecial: false,
            ciclo1Especial: false,
            ciclo2Especial: false,
            tiposDeficiencia: [],
          },
        },
        infraestrutura: {
          salasDefinitivas: isComplex ? 10 : isLiceu ? 12 : 6,
          salasProvisorias: 2,
          salasImprovisadas: 0,
          salasAoArLivre: 0,
          totalSalas: isComplex ? 12 : isLiceu ? 14 : 8,
          turmasFuncionamento: isComplex ? 16 : isLiceu ? 14 : 10,
          turnos: ["Manhã", "Tarde"],
          temBiblioteca: true,
          temCantinaRefeitorio: true,
          temAguaPotavel: true,
          tipoAgua: "Furo Artesiano e Rede Pública",
          temElectricidade: true,
          tipoElectricidade: "Rede Elétrica",
          acessibilidadeDeficiencia: true,
          detalhesAcessibilidade: "Rampas de acesso",
        },
        pessoal: {
          totalEducadoresInfancia: isComplex ? 2 : 0,
          totalAuxiliaresAccaoEducativa: 2,
          totalDocentesProfessores: 0,
          totalAlfabetizadores: 0,
          totalPessoalNaoDocente: 4,
          docentesComFormacaoPedagogica: 0,
          docentesSemFormacaoPedagogica: 0,
          totalAlunosDeclarados: isComplex ? 480 : isLiceu ? 520 : 320,
        },
        situacao: {
          emPlenoFuncionamento: true,
          escolaNovaCriada: false,
          regimeComplexoEscolar: isComplex,
          observacoesDificuldades: "Em pleno funcionamento.",
        },
        validacao: {
          documentoCriacaoNumero: "Despacho Executivo Municipal n.º 41/2021",
          dataDocumentoCriacao: "2021-02-15",
          orgaoEmissor: "Direcção Municipal de Educação do Quêssua",
          dataUltimaActualizacao: new Date().toISOString(),
          responsavelPreenchimentoNome: "Direcção Municipal de Educação",
          responsavelPreenchimentoCargo: "Gabinete de Estatística e Planeamento",
        },
        historicoAlteracoes: [],
      },
    };
  }

  function stripEntityIdPrefix(val?: string): string {
    return String(val || "")
      .trim()
      .toLowerCase()
      .replace(
        /^(?:dir-dossier-|app-diretor-|app-professor-|app-funcionario-|app-membro_dme-|app-aluno-|app-sim-dir-|app-sim-|usr[_-]|app[_-]|prof[_-]|reg[_-]|dir[_-]|adm[_-]|teacher[_-]|t[_-])+/i,
        ""
      );
  }

  function isGenericPlaceholderEmail(email?: string): boolean {
    const clean = String(email || "").trim().toLowerCase();
    if (!clean || !clean.includes("@")) return true;
    return (
      clean.endsWith("@ucore.edu.ao") ||
      clean.includes("escola.quessua@") ||
      clean.includes("director@ucore")
    );
  }

  function cleanSchoolNameSpaces(name?: string): string {
    return String(name || "").trim().replace(/\s+/g, " ");
  }

  function reconcileNetworkStore() {
    const tombstonesSet = new Set(networkStore.tombstones || []);

    if (!Array.isArray(networkStore.users) || networkStore.users.length === 0) {
      networkStore.users = sanitizeCollectionList("users", [...CANONICAL_USERS], tombstonesSet);
    }
    if (!Array.isArray(networkStore.directors) || networkStore.directors.length === 0) {
      networkStore.directors = sanitizeCollectionList("directors", [...CANONICAL_DIRECTORS], tombstonesSet);
    }
    if (!Array.isArray(networkStore.teachers) || networkStore.teachers.length === 0) {
      networkStore.teachers = sanitizeCollectionList("teachers", [...CANONICAL_TEACHERS], tombstonesSet);
    }
    if (!Array.isArray(networkStore.students) || networkStore.students.length === 0) {
      networkStore.students = sanitizeCollectionList("students", [...CANONICAL_STUDENTS], tombstonesSet);
    }
    if (!Array.isArray(networkStore.staff) || networkStore.staff.length === 0) {
      networkStore.staff = sanitizeCollectionList("staff", [...CANONICAL_STAFF], tombstonesSet);
    }
    if (!Array.isArray(networkStore.dmeStaff) || networkStore.dmeStaff.length === 0) {
      networkStore.dmeStaff = sanitizeCollectionList("dme_staff", [...CANONICAL_DME_STAFF], tombstonesSet);
    }
    if (!Array.isArray(networkStore.applications) || networkStore.applications.length === 0) {
      networkStore.applications = sanitizeCollectionList("applications", [...CANONICAL_APPLICATIONS], tombstonesSet);
    }
    if (!Array.isArray(networkStore.schools) || networkStore.schools.length === 0) {
      networkStore.schools = sanitizeCollectionList("schools", [...CANONICAL_SCHOOLS], tombstonesSet);
    }
    if (!Array.isArray(networkStore.declaracaoServico) || networkStore.declaracaoServico.length === 0) {
      networkStore.declaracaoServico = sanitizeCollectionList("declaracao_servico", [...CANONICAL_DECLARACAO_SERVICO], tombstonesSet);
    }
    if (!Array.isArray(networkStore.guiasFerias) || networkStore.guiasFerias.length === 0) {
      networkStore.guiasFerias = sanitizeCollectionList("guias_ferias", [...CANONICAL_GUIAS_FERIAS], tombstonesSet);
    }
    if (!Array.isArray(networkStore.guiasColocacao) || networkStore.guiasColocacao.length === 0) {
      networkStore.guiasColocacao = sanitizeCollectionList("guias_colocacao", [...CANONICAL_GUIAS_COLOCACAO], tombstonesSet);
    }
    if (!Array.isArray(networkStore.fichasAvaliacao) || networkStore.fichasAvaliacao.length === 0) {
      networkStore.fichasAvaliacao = sanitizeCollectionList("fichas_avaliacao", [...CANONICAL_FICHAS_AVALIACAO], tombstonesSet);
    }

    // 0. Collect all known approved/active identities across rosters so an already-homologated person never reverts to 'pendente'
    const approvedBIs = new Set<string>();
    const approvedEmails = new Set<string>();
    const approvedBaseIds = new Set<string>();
    const approvedNameRoles = new Set<string>();

    const registerApprovedIdentity = (bi?: string, email?: string, id?: string, name?: string, roleOrType?: string) => {
      const cleanBi = String(bi || "").trim().replace(/\s+/g, "").toLowerCase();
      if (cleanBi.length >= 5) approvedBIs.add(cleanBi);
      const cleanEmail = String(email || "").trim().toLowerCase();
      if (!isGenericPlaceholderEmail(cleanEmail)) approvedEmails.add(cleanEmail);
      const baseId = stripEntityIdPrefix(id);
      if (baseId && baseId.length >= 4) approvedBaseIds.add(baseId);
      const normName = normalizeAscii(name || "");
      if (normName.length >= 4) {
        approvedNameRoles.add(`${normName}::${roleOrType || ""}`);
        approvedNameRoles.add(normName);
      }
    };

    networkStore.directors.forEach((d) => {
      if (!d || isEliminatedSchoolOrRecord(d) || isItemTombstoned("directors", d, tombstonesSet)) return;
      if (d.id === "dir-municipal-quessua") return;
      if (String(d.status || "").trim().toLowerCase() === "inativo") return;
      registerApprovedIdentity(
        d.biNif || d.bi || d.registrationData?.biNif,
        d.email || d.registrationData?.emailPessoal,
        d.id,
        d.name || d.nomeCompleto || d.registrationData?.nomeCompleto,
        "diretor"
      );
    });

    networkStore.dmeStaff.forEach((m) => {
      if (!m || isEliminatedSchoolOrRecord(m) || isItemTombstoned("dme_staff", m, tombstonesSet)) return;
      if (String(m.status || "").trim().toLowerCase() === "inativo") return;
      registerApprovedIdentity(m.biNumber || m.bi, m.email, m.id, m.name, "membro_dme");
    });

    networkStore.teachers.forEach((t) => {
      if (!t || isEliminatedSchoolOrRecord(t) || isItemTombstoned("teachers", t, tombstonesSet)) return;
      if (String(t.status || "").trim().toLowerCase() === "inativo") return;
      registerApprovedIdentity(
        t.biNif || t.bi || t.registrationData?.biNif,
        t.email || t.registrationData?.email,
        t.id,
        t.name || t.nomeCompleto || t.registrationData?.nomeCompleto,
        "escolar"
      );
    });

    networkStore.staff.forEach((st) => {
      if (!st || isEliminatedSchoolOrRecord(st) || isItemTombstoned("staff", st, tombstonesSet)) return;
      if (String(st.status || "").trim().toLowerCase() === "inativo") return;
      registerApprovedIdentity(st.biNif || st.bi, st.email, st.id, st.name || st.nomeCompleto, "funcionario");
    });

    networkStore.users.forEach((u) => {
      if (!u || isEliminatedSchoolOrRecord(u) || isItemTombstoned("users", u, tombstonesSet)) return;
      if (u.status === "ativo" && u.id !== "usr_dme_quessua") {
        const fullName = `${u.firstName || ""} ${u.lastName || ""}`.trim();
        registerApprovedIdentity(u.biNumber, u.email, u.id, fullName, u.role);
      }
    });

    // Also synthesize applications for any registered user or director who was missing from networkStore.applications
    const rawApplications: any[] = [...networkStore.applications];
    networkStore.users.forEach((u) => {
      if (!u || u.id === "usr_dme_quessua") return;
      const uEmail = String(u.email || "").trim().toLowerCase();
      if (uEmail === "dmedoquessua@gmail.com") return;
      if (isEliminatedSchoolOrRecord(u) || isItemTombstoned("users", u, tombstonesSet)) return;
      const fullName = `${u.firstName || ""} ${u.lastName || ""}`.trim();
      if (!fullName) return;

      const isExplicitSchool = u.scope === "escola" && u.role !== "admin";
      const appType =
        !isExplicitSchool && (u.scope === "administracao" || u.role === "admin")
          ? "membro_dme"
          : u.role === "diretor" || u.schoolRole === "diretor_geral"
          ? "diretor"
          : u.schoolRole && u.schoolRole !== "professor"
          ? "funcionario"
          : "professor";

      const synthTs = Math.max(
        Number(u._cargoUpdatedAt || 0),
        Number(u._updatedAt || 0),
        Date.parse(u.updatedAt || "") || 0
      );

      rawApplications.push({
        id: `app-${appType}-${stripEntityIdPrefix(u.id).replace(/^usr_/, "") || Date.now()}`,
        userId: u.id,
        type: appType,
        scope: appType === "membro_dme" ? "administracao" : "escola",
        schoolRole: appType === "membro_dme" ? undefined : u.schoolRole || (appType === "diretor" ? "diretor_geral" : undefined),
        adminRole: appType === "membro_dme" ? u.adminRole || u.adminStaffRole : undefined,
        roleRequested:
          u.cargoTitle ||
          u.roleTitle ||
          (appType === "diretor"
            ? "Director(a) de Escola"
            : appType === "membro_dme"
            ? "Quadro Técnico da DME"
            : appType === "funcionario"
            ? "Subdirector / Quadro Escolar"
            : "Professor(a)"),
        fullName,
        firstName: u.firstName,
        lastName: u.lastName,
        email: u.email,
        phone: u.phone || "+244 923 000 000",
        biNumber: u.biNumber || "",
        schoolName: cleanSchoolNameSpaces(
          appType === "membro_dme"
            ? "Direcção Municipal da Educação de Quêssua"
            : u.schoolName || "Direcção Municipal da Educação de Quêssua"
        ),
        schoolId: appType === "membro_dme" ? undefined : u.schoolId,
        municipality: u.municipality || "Quêssua (Malanje)",
        targetApproverRole: "admin",
        targetApproverEmail: "dmedoquessua@gmail.com",
        approverDirectorName: "Director Municipal da Educação (dmedoquessua@gmail.com)",
        status: u.status === "ativo" ? "aprovado" : u.status === "rejeitado" ? "rejeitado" : "pendente",
        createdAt: u.createdAt,
        approvedAt: u.status === "rejeitado" ? "" : (u.approvedAt || (u.status === "ativo" ? "23/11/2026, 13:30:00" : undefined)),
        approvedBy: u.approvedBy || (u.status === "ativo" ? "Direcção Municipal da Educação (dmedoquessua@gmail.com)" : undefined),
        rejectionReason: u.status === "rejeitado" ? (u.rejectionReason || "") : "",
        passwordVerifier: u.passwordVerifier,
        ...(synthTs > 0 ? { _updatedAt: synthTs } : {}),
        ...(u.updatedAt ? { updatedAt: u.updatedAt } : {}),
      });
    });

    // Deduplicate & unify applications by BI, personal email, base userId/id, or (fullName + type + schoolName)
    const canonicalApps: any[] = [];
    const findMatchingAppIdx = (candidate: any): number => {
      const cBi = String(candidate.biNumber || "").trim().replace(/\s+/g, "").toLowerCase();
      const cEmail = String(candidate.email || "").trim().toLowerCase();
      const cHasPersonalEmail = !isGenericPlaceholderEmail(cEmail);
      const cBaseUser = stripEntityIdPrefix(candidate.userId);
      const cBaseId = stripEntityIdPrefix(candidate.id);
      const cNormName = normalizeAscii(candidate.fullName || `${candidate.firstName || ""} ${candidate.lastName || ""}`);
      const cNormSchool = normalizeAscii(candidate.schoolName || "");
      const cType = String(candidate.type || "").trim().toLowerCase();

      return canonicalApps.findIndex((existing) => {
        const eBi = String(existing.biNumber || "").trim().replace(/\s+/g, "").toLowerCase();
        if (cBi.length >= 5 && eBi.length >= 5 && cBi === eBi) return true;

        const eEmail = String(existing.email || "").trim().toLowerCase();
        if (cHasPersonalEmail && !isGenericPlaceholderEmail(eEmail) && cEmail === eEmail) return true;

        const eBaseUser = stripEntityIdPrefix(existing.userId);
        const eBaseId = stripEntityIdPrefix(existing.id);
        if (cBaseUser && eBaseUser && cBaseUser === eBaseUser) return true;
        if (cBaseId && eBaseId && cBaseId === eBaseId) return true;
        if (cBaseUser && eBaseId && cBaseUser === eBaseId) return true;
        if (cBaseId && eBaseUser && cBaseId === eBaseUser) return true;

        const eNormName = normalizeAscii(existing.fullName || `${existing.firstName || ""} ${existing.lastName || ""}`);
        const eNormSchool = normalizeAscii(existing.schoolName || "");
        const eType = String(existing.type || "").trim().toLowerCase();
        if (
          cNormName.length >= 4 &&
          cNormName === eNormName &&
          (!cType || !eType || cType === eType) &&
          (!cNormSchool || !eNormSchool || cNormSchool === eNormSchool)
        ) {
          if (cBi.length >= 5 && eBi.length >= 5 && cBi !== eBi) return false;
          if (cHasPersonalEmail && !isGenericPlaceholderEmail(eEmail) && cEmail !== eEmail) return false;
          return true;
        }
        return false;
      });
    };

    const getAppRecTs = (rec: any): number =>
      Math.max(
        Number(rec?._updatedAt || 0),
        Number(rec?._cargoUpdatedAt || 0),
        Date.parse(String(rec?.updatedAt || "")) || 0
      );

    rawApplications.forEach((item) => {
      if (!item || typeof item !== "object") return;
      if (isEliminatedSchoolOrRecord(item) || isItemTombstoned("applications", item, tombstonesSet)) return;
      const fullName = String(item.fullName || `${item.firstName || ""} ${item.lastName || ""}`).trim();
      if (!fullName) return;

      const cBi = String(item.biNumber || "").trim().replace(/\s+/g, "").toLowerCase();
      const cEmail = String(item.email || "").trim().toLowerCase();
      const cBaseUser = stripEntityIdPrefix(item.userId || item.id);
      const cNormName = normalizeAscii(fullName);

      const isExplicitlyRejected = item.status === "rejeitado";
      const isRosterApproved =
        !isExplicitlyRejected &&
        ((cBi.length >= 5 && approvedBIs.has(cBi)) ||
          (!isGenericPlaceholderEmail(cEmail) && approvedEmails.has(cEmail)) ||
          (cBaseUser.length >= 4 && approvedBaseIds.has(cBaseUser)) ||
          (cNormName.length >= 4 && approvedNameRoles.has(`${cNormName}::${item.type || ""}`)));

      const idx = findMatchingAppIdx(item);
      if (idx === -1) {
        const isApproved = !isExplicitlyRejected && (item.status === "aprovado" || Boolean(item.approvedAt) || isRosterApproved);
        const finalStatus = isExplicitlyRejected ? "rejeitado" : isApproved ? "aprovado" : "pendente";
        canonicalApps.push({
          ...item,
          fullName,
          schoolName: cleanSchoolNameSpaces(item.schoolName),
          targetApproverRole: "admin",
          targetApproverEmail: "dmedoquessua@gmail.com",
          approverDirectorName: "Director Municipal da Educação (dmedoquessua@gmail.com)",
          status: finalStatus,
          approvedAt: finalStatus === "rejeitado" ? "" : (item.approvedAt || (isApproved ? "23/11/2026, 14:00:00" : undefined)),
          approvedBy:
            item.approvedBy ||
            (isApproved ? "Direcção Municipal da Educação (dmedoquessua@gmail.com)" : undefined),
          rejectionReason: finalStatus === "rejeitado" ? (item.rejectionReason || "") : "",
        });
      } else {
        const prev = canonicalApps[idx];
        const prevTs = getAppRecTs(prev);
        const itemTs = getAppRecTs(item);

        // When timestamps differ, newer record wins; when equal, prev (explicit application from networkStore.applications) wins over synthesized user record
        const preferItem = itemTs > prevTs;
        const primary = preferItem ? item : prev;
        const secondary = preferItem ? prev : item;

        let finalStatus: "pendente" | "aprovado" | "rejeitado";
        if (prevTs !== itemTs && Math.max(prevTs, itemTs) > 0) {
          finalStatus = primary.status === "rejeitado" ? "rejeitado" : primary.status === "aprovado" ? "aprovado" : "pendente";
        } else if (prev.status === "rejeitado" || item.status === "rejeitado") {
          finalStatus = prev.status === "rejeitado" ? "rejeitado" : item.status === "rejeitado" && prev.status === "pendente" ? "rejeitado" : prev.status;
        } else if (prev.status === "aprovado" || item.status === "aprovado" || Boolean(prev.approvedAt) || Boolean(item.approvedAt) || isRosterApproved) {
          finalStatus = "aprovado";
        } else {
          finalStatus = "pendente";
        }

        const bestEmail = !isGenericPlaceholderEmail(primary.email)
          ? primary.email
          : !isGenericPlaceholderEmail(secondary.email)
          ? secondary.email
          : primary.email || secondary.email;

        const primaryIsDme =
          primary.scope === "administracao" ||
          primary.type === "membro_dme" ||
          (primary.scope !== "escola" && primary.scope !== "escolar" && Boolean(primary.adminRole));
        const resolvedScope = primaryIsDme ? "administracao" : "escola";
        const resolvedAdminRole = primaryIsDme ? (primary.adminRole || secondary.adminRole) : undefined;
        const resolvedSchoolRole = primaryIsDme ? undefined : (primary.schoolRole || secondary.schoolRole);
        const resolvedSchoolId = primaryIsDme ? undefined : (primary.schoolId || secondary.schoolId);
        const resolvedSchoolName = primaryIsDme
          ? "Direcção Municipal da Educação de Quêssua"
          : cleanSchoolNameSpaces(primary.schoolName || secondary.schoolName);

        canonicalApps[idx] = {
          ...secondary,
          ...primary,
          id: prev.id || item.id,
          userId: prev.userId || item.userId,
          fullName: primary.fullName || secondary.fullName || fullName,
          email: bestEmail,
          biNumber: primary.biNumber || secondary.biNumber,
          phone: primary.phone || secondary.phone,
          type: primary.type || secondary.type,
          scope: resolvedScope,
          adminRole: resolvedAdminRole,
          schoolRole: resolvedSchoolRole,
          roleRequested: primary.roleRequested || secondary.roleRequested,
          schoolName: resolvedSchoolName,
          schoolId: resolvedSchoolId,
          targetApproverRole: "admin",
          targetApproverEmail: "dmedoquessua@gmail.com",
          approverDirectorName: "Director Municipal da Educação (dmedoquessua@gmail.com)",
          status: finalStatus,
          approvedAt:
            finalStatus === "rejeitado"
              ? ""
              : primary.approvedAt || secondary.approvedAt || (finalStatus === "aprovado" ? "23/11/2026, 14:00:00" : undefined),
          approvedBy:
            primary.approvedBy ||
            secondary.approvedBy ||
            (finalStatus === "aprovado" ? "Direcção Municipal da Educação (dmedoquessua@gmail.com)" : undefined),
          rejectionReason: finalStatus === "rejeitado" ? (primary.rejectionReason || secondary.rejectionReason || "") : "",
          complementaryData: primary.complementaryData || secondary.complementaryData,
          passwordVerifier: primary.passwordVerifier || secondary.passwordVerifier,
          ...(Math.max(prevTs, itemTs) > 0 ? { _updatedAt: Math.max(prevTs, itemTs) } : {}),
        };
      }
    });

    networkStore.applications = canonicalApps;

    // 1. Build unified school map using canonical school identity (never duplicates dashes/accents/suffixes/numbers)
    const schoolByNormName = new Map<string, any>();
    const schoolById = new Map<string, any>();

    const findExistingCanonicalSchool = (candidate: { id?: string; name?: string; nomeOficial?: string; codigoSIGE?: string }): any => {
      const cId = String(candidate?.id || "").trim().toLowerCase();
      if (cId && schoolById.has(cId)) return schoolById.get(cId);
      const remapped = cId ? RETIRED_DUPLICATE_SCHOOL_ID_MAP[cId] : undefined;
      if (remapped && schoolById.has(remapped.id.toLowerCase())) {
        return schoolById.get(remapped.id.toLowerCase());
      }
      const rawName = cleanSchoolNameSpaces(candidate?.name || candidate?.nomeOficial || "");
      const normName = normalizeAscii(rawName);
      if (normName && schoolByNormName.has(normName)) return schoolByNormName.get(normName);
      for (const existing of schoolByNormName.values()) {
        if (areSameCanonicalSchool(existing, { id: cId, name: rawName, codigoSIGE: candidate?.codigoSIGE })) {
          return existing;
        }
      }
      return undefined;
    };

    const registerSchoolCandidate = (sc: any) => {
      if (!sc || typeof sc !== "object") return;
      const rawId = String(sc.id || "").trim().toLowerCase();
      if (rawId && RETIRED_PLACEHOLDER_SCHOOL_IDS.has(rawId)) return;
      const rawName = cleanSchoolNameSpaces(sc.name || sc.nomeOficial || sc.registrationData?.nomeOficial || "");
      if (!rawName || isPlaceholderSchoolName(rawName)) return;
      if (isEliminatedSchoolOrRecord(sc) || isItemTombstoned("schools", sc, tombstonesSet)) return;
      const normName = normalizeAscii(rawName);
      if (!normName || normName.includes("direccao municipal") || normName.includes("direcao municipal")) return;

      const remapped = rawId ? RETIRED_DUPLICATE_SCHOOL_ID_MAP[rawId] : undefined;
      const normalizedSc = remapped
        ? {
            ...sc,
            id: remapped.id,
            name: remapped.name,
            registrationData: sc.registrationData
              ? { ...sc.registrationData, id: remapped.id, nomeOficial: remapped.name }
              : sc.registrationData,
          }
        : sc;

      const existing = findExistingCanonicalSchool(normalizedSc);
      if (existing) {
        const oldNorm = normalizeAscii(existing.name || existing.nomeOficial || "");
        const existingIsReal = String(existing.id || "").startsWith("sch-179");
        const incomingIsReal = String(normalizedSc.id || "").startsWith("sch-179");
        const incomingNewer = Number(normalizedSc._updatedAt || 0) >= Number(existing._updatedAt || 0);
        const preferIncomingMeta = (incomingIsReal && !existingIsReal) || (incomingIsReal === existingIsReal && incomingNewer);
        const resolvedId = existingIsReal ? existing.id : (normalizedSc.id || existing.id);
        const resolvedName = preferIncomingMeta ? (normalizedSc.name || rawName || existing.name) : (existing.name || normalizedSc.name || rawName);
        if (oldNorm && oldNorm !== normalizeAscii(resolvedName)) {
          schoolByNormName.delete(oldNorm);
        }
        const incomingDirectorName = String(normalizedSc.directorName || "").trim();
        const existingDirectorName = String(existing.directorName || "").trim();
        const isValidDirectorName = (n: string) =>
          Boolean(n) && n !== "Diretor a Designar" && n !== "Director a Designar" && n !== "Fert Horlan";
        const resolvedDirectorName = preferIncomingMeta
          ? (isValidDirectorName(incomingDirectorName) ? incomingDirectorName : (existingDirectorName || incomingDirectorName))
          : (isValidDirectorName(existingDirectorName) ? existingDirectorName : (incomingDirectorName || existingDirectorName));
        const merged = {
          ...(preferIncomingMeta ? existing : normalizedSc),
          ...(preferIncomingMeta ? normalizedSc : existing),
          id: resolvedId,
          name: resolvedName,
          directorName: resolvedDirectorName,
          teachersCount:
            preferIncomingMeta && normalizedSc.teachersCount !== undefined
              ? Number(normalizedSc.teachersCount || 0)
              : Math.max(Number(existing.teachersCount || 0), Number(normalizedSc.teachersCount || 0)),
          registrationData: (preferIncomingMeta ? normalizedSc.registrationData : existing.registrationData) || existing.registrationData || normalizedSc.registrationData,
        };
        if (merged.registrationData) {
          merged.registrationData = { ...merged.registrationData, id: resolvedId, nomeOficial: resolvedName };
        }
        schoolByNormName.set(normalizeAscii(resolvedName), merged);
        if (merged.id) schoolById.set(String(merged.id).toLowerCase(), merged);
      } else {
        const full = normalizedSc.registrationData
          ? { ...normalizedSc, name: normalizedSc.name || rawName }
          : { ...buildDefaultSchoolRecord(normalizedSc.name || rawName, normalizedSc.id, normalizedSc.directorName, normalizedSc.email, normalizedSc.phone), ...normalizedSc, name: normalizedSc.name || rawName };
        schoolByNormName.set(normalizeAscii(full.name), full);
        if (full.id) schoolById.set(String(full.id).toLowerCase(), full);
      }
    };

    // First register existing schools in networkStore.schools
    (networkStore.schools || []).forEach(registerSchoolCandidate);

    const isGeneralDirectorRecord = (rec: any): boolean => {
      if (!rec) return false;
      const sr = String(rec.schoolRole || "").trim().toLowerCase();
      const cargo = String(rec.cargo || rec.cargoTitle || rec.roleTitle || rec.roleRequested || "").trim().toLowerCase();
      const isSubOrSec =
        sr === "subdiretor_pedagogico" ||
        sr === "subdiretor_administrativo" ||
        sr === "secretario_escolar" ||
        cargo.includes("subdirect") ||
        cargo.includes("subdiret") ||
        cargo.includes("secret");
      if (isSubOrSec) return false;
      return sr === "diretor_geral" || rec.type === "diretor" || rec.role === "diretor";
    };

    const resolveLeadershipCargo = (rec: any): string => {
      const sr = String(rec?.schoolRole || "").trim().toLowerCase();
      if (sr === "subdiretor_pedagogico") return "Subdirector Pedagógico";
      if (sr === "subdiretor_administrativo") return "Subdirector Administrativo";
      if (sr === "secretario_escolar") return "Secretário(a) Escolar";
      if (sr === "diretor_municipal" || rec?.id === "dir-municipal-quessua") return "Director Municipal da Educação";
      return rec?.cargo || rec?.cargoTitle || rec?.roleTitle || "Director Geral";
    };

    // Register schools referenced in active/pending applications (never rejected/test or placeholder schools!)
    (networkStore.applications || []).forEach((appItem) => {
      if (!appItem || !appItem.schoolName || appItem.status === "rejeitado") return;
      const sName = cleanSchoolNameSpaces(appItem.schoolName);
      const normS = normalizeAscii(sName);
      if (!normS || isPlaceholderSchoolName(sName)) return;
      const isApprovedGeneralDir = isGeneralDirectorRecord(appItem) && appItem.status === "aprovado";
      const existing = findExistingCanonicalSchool({ id: appItem.schoolId, name: sName });
      if (existing) {
        if (appItem.schoolId && !isRetiredDuplicateOrPlaceholderSchoolId(appItem.schoolId) && String(existing.id || "").startsWith("sch-quessua-") && String(appItem.schoolId).startsWith("sch-179")) {
          existing.id = appItem.schoolId;
          if (existing.registrationData) existing.registrationData.id = appItem.schoolId;
          schoolById.set(String(appItem.schoolId).toLowerCase(), existing);
        }
        if (isApprovedGeneralDir && appItem.fullName && (!existing.directorName || existing.directorName === "Diretor a Designar")) {
          existing.directorName = appItem.fullName;
          if (appItem.email) existing.directorEmail = appItem.email;
          if (appItem.phone) existing.directorPhone = appItem.phone;
          if (existing.registrationData?.director) {
            existing.registrationData.director.nome = appItem.fullName;
            if (appItem.email) existing.registrationData.director.email = appItem.email;
            if (appItem.phone) {
              existing.registrationData.director.contacto = appItem.phone;
              existing.registrationData.director.telefone = appItem.phone;
            }
          }
        }
      } else if (!isRetiredDuplicateOrPlaceholderSchoolId(appItem.schoolId)) {
        const candidate = buildDefaultSchoolRecord(
          sName,
          appItem.schoolId,
          isApprovedGeneralDir ? appItem.fullName : undefined,
          isApprovedGeneralDir ? appItem.email : undefined,
          isApprovedGeneralDir ? appItem.phone : undefined
        );
        registerSchoolCandidate(candidate);
      }
    });

    // Register all 30 official Quêssua schools ONLY if no canonical match already exists
    OFFICIAL_QUESSUA_SCHOOL_NAMES.forEach((officialName) => {
      const defaultRec = buildDefaultSchoolRecord(officialName);
      if (!findExistingCanonicalSchool({ id: defaultRec.id, name: officialName })) {
        registerSchoolCandidate(defaultRec);
      }
    });

    // Also register any additional real Quêssua schools referenced in directors (ignoring placeholders, duplicates, and non-titular roles)
    (networkStore.directors || []).forEach((dir) => {
      if (dir?.schoolName) {
        const cleanS = cleanSchoolNameSpaces(dir.schoolName);
        if (!cleanS || isPlaceholderSchoolName(cleanS)) return;
        const isGeneralDir = isGeneralDirectorRecord(dir);
        const existing = findExistingCanonicalSchool({ id: dir.schoolId, name: cleanS });
        if (existing && isGeneralDir && (dir.name || dir.nomeCompleto) && (!existing.directorName || existing.directorName === "Diretor a Designar")) {
          existing.directorName = dir.name || dir.nomeCompleto;
          if (existing.registrationData?.director) {
            existing.registrationData.director.nome = dir.name || dir.nomeCompleto;
          }
        } else if (!existing && !isRetiredDuplicateOrPlaceholderSchoolId(dir.schoolId)) {
          registerSchoolCandidate(
            buildDefaultSchoolRecord(
              cleanS,
              dir.schoolId,
              isGeneralDir ? dir.name || dir.nomeCompleto : undefined,
              isGeneralDir ? dir.email : undefined,
              isGeneralDir ? dir.phone : undefined
            )
          );
        }
      }
    });

    const getServerAssignmentTimestamp = (rec: any): number => {
      if (!rec || typeof rec !== "object") return 0;
      const directAsgTs = Math.max(
        Number(rec._assignmentsUpdatedAt || 0),
        Number(rec.registrationData?._assignmentsUpdatedAt || 0)
      );
      if (directAsgTs > 0) return directAsgTs;
      const hasAssigned =
        (Array.isArray(rec.assignedTurmas) && rec.assignedTurmas.length > 0) ||
        (Array.isArray(rec.registrationData?.assignedTurmas) && rec.registrationData.assignedTurmas.length > 0);
      if (hasAssigned) {
        return Math.max(
          Number(rec._updatedAt || Date.parse(rec.updatedAt || rec.atualizadoEm || "") || 0),
          Number(rec.registrationData?._updatedAt || 0),
          1
        );
      }
      return 0;
    };

    const resolveServerAssignedTurmas = (
      prev: any,
      next: any
    ): { assignedTurmas: any[]; _clearAssignments: boolean; _assignmentsUpdatedAt: number } => {
      const prevAsgTs = getServerAssignmentTimestamp(prev);
      const nextAsgTs = getServerAssignmentTimestamp(next);
      const prevAssigned = Array.isArray(prev?.assignedTurmas)
        ? prev.assignedTurmas
        : Array.isArray(prev?.registrationData?.assignedTurmas)
          ? prev.registrationData.assignedTurmas
          : [];
      const nextAssigned = Array.isArray(next?.assignedTurmas)
        ? next.assignedTurmas
        : Array.isArray(next?.registrationData?.assignedTurmas)
          ? next.registrationData.assignedTurmas
          : [];
      const prevExplicitClear = prev?._clearAssignments === true && prevAsgTs > 0;
      const nextExplicitClear = next?._clearAssignments === true && nextAsgTs > 0;

      let mergedAssigned: any[] = [];
      let mergedClear = false;
      if (nextAsgTs > prevAsgTs && (nextAssigned.length > 0 || nextExplicitClear || Array.isArray(next?.assignedTurmas))) {
        mergedAssigned = nextExplicitClear ? [] : nextAssigned;
        mergedClear = nextExplicitClear || mergedAssigned.length === 0;
      } else if (prevAsgTs > nextAsgTs && (prevAssigned.length > 0 || prevExplicitClear || Array.isArray(prev?.assignedTurmas))) {
        mergedAssigned = prevExplicitClear ? [] : prevAssigned;
        mergedClear = prevExplicitClear || mergedAssigned.length === 0;
      } else if (nextExplicitClear && nextAsgTs >= prevAsgTs) {
        mergedAssigned = [];
        mergedClear = true;
      } else if (nextAssigned.length > 0) {
        mergedAssigned = nextAssigned;
        mergedClear = false;
      } else if (prevAssigned.length > 0 && !nextExplicitClear) {
        mergedAssigned = prevAssigned;
        mergedClear = false;
      } else {
        mergedAssigned = [];
        mergedClear = Boolean(nextExplicitClear || prevExplicitClear || prev?._clearAssignments || next?._clearAssignments);
      }
      return {
        assignedTurmas: mergedAssigned,
        _clearAssignments: mergedClear || mergedAssigned.length === 0,
        _assignmentsUpdatedAt: Math.max(prevAsgTs, nextAsgTs),
      };
    };

    const resolveServerSchedule = (prev: any, next: any) => {
      const getSchedTs = (rec: any): number => {
        if (!rec || typeof rec !== "object") return 0;
        const directTs = Math.max(
          Number(rec._scheduleUpdatedAt || 0),
          Number(rec.registrationData?._scheduleUpdatedAt || 0)
        );
        return Number.isFinite(directTs) && directTs > 0 ? directTs : 0;
      };
      const getSchedArr = (rec: any): any[] | undefined => {
        if (Array.isArray(rec?.schedule)) return rec.schedule;
        if (Array.isArray(rec?.registrationData?.schedule)) return rec.registrationData.schedule;
        return undefined;
      };
      const prevTs = getSchedTs(prev);
      const nextTs = getSchedTs(next);
      const prevArr = getSchedArr(prev);
      const nextArr = getSchedArr(next);
      if (nextTs > prevTs && nextArr !== undefined) {
        return { schedule: nextArr, _scheduleUpdatedAt: nextTs };
      }
      if (prevTs > nextTs && prevArr !== undefined) {
        return { schedule: prevArr, _scheduleUpdatedAt: prevTs };
      }
      if (nextTs > 0 && nextArr !== undefined) {
        return { schedule: nextArr, _scheduleUpdatedAt: nextTs };
      }
      if (prevTs > 0 && prevArr !== undefined) {
        return { schedule: prevArr, _scheduleUpdatedAt: prevTs };
      }
      if (Array.isArray(nextArr) && nextArr.length > 0) {
        return { schedule: nextArr, _scheduleUpdatedAt: 0 };
      }
      if (Array.isArray(prevArr) && prevArr.length > 0) {
        return { schedule: prevArr, _scheduleUpdatedAt: 0 };
      }
      return {
        schedule: Array.isArray(nextArr) ? nextArr : Array.isArray(prevArr) ? prevArr : [],
        _scheduleUpdatedAt: Math.max(prevTs, nextTs),
      };
    };

    const deduplicateRosterList = (list: any[], colName: string) => {
      const result: any[] = [];
      (list || []).forEach((t) => {
        if (!t || isEliminatedSchoolOrRecord(t) || isItemTombstoned(colName, t, tombstonesSet)) return;
        const tBi = String(t.biNif || t.bi || t.registrationData?.biNif || "").trim().replace(/\s+/g, "").toLowerCase();
        const tEmail = String(t.email || t.registrationData?.email || "").trim().toLowerCase();
        const tBaseId = stripEntityIdPrefix(t.id);
        const tName = normalizeAscii(t.name || t.nomeCompleto || t.registrationData?.nomeCompleto || "");
        const tSchoolRaw = cleanSchoolNameSpaces(t.schoolName || t.nomeEscola || t.registrationData?.nomeEscola || "");
        const tSchoolId = String(t.schoolId || t.escolaId || t.registrationData?.escolaId || "").trim();
        const tCanonSc = findExistingCanonicalSchool({
          id: tSchoolId,
          name: !isPlaceholderSchoolName(tSchoolRaw) ? tSchoolRaw : "",
        });
        const resolvedTSchoolName = tCanonSc?.name || (!isPlaceholderSchoolName(tSchoolRaw) ? tSchoolRaw : "");
        const resolvedTSchoolId = tCanonSc?.id || tSchoolId || undefined;

        const idx = result.findIndex((et) => {
          const eBi = String(et.biNif || et.bi || et.registrationData?.biNif || "").trim().replace(/\s+/g, "").toLowerCase();
          if (tBi.length >= 5 && eBi.length >= 5 && tBi !== "004928172me041" && eBi !== "004928172me041" && tBi === eBi) {
            return true;
          }
          const eEmail = String(et.email || et.registrationData?.email || "").trim().toLowerCase();
          if (!isGenericPlaceholderEmail(tEmail) && !isGenericPlaceholderEmail(eEmail) && tEmail === eEmail) return true;
          const eBaseId = stripEntityIdPrefix(et.id);
          if (tBaseId && eBaseId && tBaseId.length >= 4 && tBaseId === eBaseId) return true;
          const eName = normalizeAscii(et.name || et.nomeCompleto || et.registrationData?.nomeCompleto || "");
          const eSchool = cleanSchoolNameSpaces(et.schoolName || et.nomeEscola || et.registrationData?.nomeEscola || "");
          if (tName.length >= 4 && tName === eName) {
            if (!resolvedTSchoolName || !eSchool || isPlaceholderSchoolName(resolvedTSchoolName) || isPlaceholderSchoolName(eSchool)) {
              return true;
            }
            return areSameCanonicalSchool(
              { id: resolvedTSchoolId, name: resolvedTSchoolName },
              { id: et.schoolId || et.escolaId, name: eSchool }
            );
          }
          return false;
        });

        if (idx === -1) {
          const initStatus = String(t.status || "").trim().toLowerCase() === "inativo" ? "Inativo" : "Ativo";
          const initAsg = resolveServerAssignedTurmas(undefined, t);
          const initPrimary = initAsg.assignedTurmas[0];
          const cleanReg = t.registrationData
            ? {
                ...t.registrationData,
                escolaId: resolvedTSchoolId || t.registrationData.escolaId,
                nomeEscola: resolvedTSchoolName || cleanSchoolNameSpaces(t.registrationData.nomeEscola || ""),
                status: initStatus,
                assignedTurmas: initAsg.assignedTurmas,
                _clearAssignments: initAsg._clearAssignments,
                ...(initAsg._assignmentsUpdatedAt > 0
                  ? { _assignmentsUpdatedAt: initAsg._assignmentsUpdatedAt, _updatedAt: Math.max(Number(t.registrationData._updatedAt || 0), initAsg._assignmentsUpdatedAt) }
                  : {}),
              }
            : t.registrationData;
          result.push(
            stripNestedRegistrationDataServer({
              ...t,
              status: initStatus,
              schoolId: resolvedTSchoolId || t.schoolId,
              escolaId: resolvedTSchoolId || t.escolaId,
              schoolName: resolvedTSchoolName || cleanSchoolNameSpaces(t.schoolName || t.nomeEscola),
              nomeEscola: resolvedTSchoolName || cleanSchoolNameSpaces(t.nomeEscola || t.schoolName),
              assignedTurmas: initAsg.assignedTurmas,
              _clearAssignments: initAsg._clearAssignments,
              ...(initAsg._assignmentsUpdatedAt > 0
                ? { _assignmentsUpdatedAt: initAsg._assignmentsUpdatedAt, _updatedAt: Math.max(Number(t._updatedAt || 0), initAsg._assignmentsUpdatedAt) }
                : {}),
              gradeClass: initPrimary ? initPrimary.gradeClass : (t.gradeClass || "Sem turma atribuída"),
              room: initPrimary ? initPrimary.room : (t.room || "A definir"),
              turma: initPrimary ? initPrimary.turma : (t.turma || "---"),
              ...(cleanReg ? { registrationData: cleanReg } : {}),
            })
          );
        } else {
          const prev = result[idx];
          const prevTs = Math.max(
            Number(prev._cargoUpdatedAt || 0),
            Number(prev._assignmentsUpdatedAt || 0),
            Number(prev._scheduleUpdatedAt || 0),
            Number(prev._updatedAt || 0),
            Number(prev.registrationData?._updatedAt || 0),
            Date.parse(prev.updatedAt || prev.atualizadoEm || prev.actualizadoEm || "") || 0
          );
          const nextTs = Math.max(
            Number(t._cargoUpdatedAt || 0),
            Number(t._assignmentsUpdatedAt || 0),
            Number(t._scheduleUpdatedAt || 0),
            Number(t._updatedAt || 0),
            Number(t.registrationData?._updatedAt || 0),
            Date.parse(t.updatedAt || t.atualizadoEm || t.actualizadoEm || "") || 0
          );
          const resolvedAsg = resolveServerAssignedTurmas(prev, t);
          const resolvedSched = resolveServerSchedule(prev, t);
          const mergedAssigned = resolvedAsg.assignedTurmas;
          const winnerAsgTs = resolvedAsg._assignmentsUpdatedAt;
          const winnerSchedTs = resolvedSched._scheduleUpdatedAt;
          const primaryAsg = mergedAssigned[0];

          const prevSchoolName = cleanSchoolNameSpaces(prev.schoolName || prev.nomeEscola || "");
          const bestSchoolName =
            resolvedTSchoolName ||
            (!isPlaceholderSchoolName(prevSchoolName) ? prevSchoolName : "") ||
            prevSchoolName ||
            tSchoolRaw;
          const bestSchoolId =
            resolvedTSchoolId ||
            (!isPlaceholderSchoolName(prevSchoolName) ? prev.schoolId || prev.escolaId : "") ||
            prev.schoolId ||
            prev.escolaId ||
            tSchoolId;

          const prevStatus = String(prev.status || "").trim().toLowerCase() === "inativo" ? "Inativo" : "Ativo";
          const nextStatus = String(t.status || "").trim().toLowerCase() === "inativo" ? "Inativo" : "Ativo";
          const preferNext = nextTs >= prevTs;
          const mergedStatus =
            nextTs > prevTs
              ? nextStatus
              : prevTs > nextTs
                ? prevStatus
                : nextStatus === "Inativo" || prevStatus === "Inativo"
                  ? "Inativo"
                  : "Ativo";

          const baseTeacher = preferNext ? prev : t;
          const newerTeacher = preferNext ? t : prev;
          const baseReg = preferNext ? prev.registrationData : t.registrationData;
          const newerReg = preferNext ? t.registrationData : prev.registrationData;

          const mergedReg =
            baseReg && newerReg
              ? {
                  ...baseReg,
                  ...newerReg,
                  id: prev.id || t.id,
                  escolaId: bestSchoolId || newerReg.escolaId || baseReg.escolaId,
                  nomeEscola: bestSchoolName || newerReg.nomeEscola || baseReg.nomeEscola,
                  assignedTurmas: mergedAssigned,
                  _clearAssignments: resolvedAsg._clearAssignments,
                  ...(colName === "teachers" ? { schedule: resolvedSched.schedule } : {}),
                  ...(winnerSchedTs > 0 && colName === "teachers" ? { _scheduleUpdatedAt: winnerSchedTs } : {}),
                  ...(winnerAsgTs > 0 || winnerSchedTs > 0 || Math.max(prevTs, nextTs) > 0
                    ? {
                        ...(winnerAsgTs > 0 ? { _assignmentsUpdatedAt: winnerAsgTs } : {}),
                        _updatedAt: Math.max(prevTs, nextTs, winnerAsgTs, winnerSchedTs),
                      }
                    : {}),
                  status: mergedStatus,
                }
              : prev.registrationData || t.registrationData
                ? {
                    ...(prev.registrationData || t.registrationData),
                    assignedTurmas: mergedAssigned,
                    _clearAssignments: resolvedAsg._clearAssignments,
                    ...(colName === "teachers" ? { schedule: resolvedSched.schedule } : {}),
                    ...(winnerSchedTs > 0 && colName === "teachers" ? { _scheduleUpdatedAt: winnerSchedTs } : {}),
                    ...(winnerAsgTs > 0 || winnerSchedTs > 0 || Math.max(prevTs, nextTs) > 0
                      ? {
                          ...(winnerAsgTs > 0 ? { _assignmentsUpdatedAt: winnerAsgTs } : {}),
                          _updatedAt: Math.max(prevTs, nextTs, winnerAsgTs, winnerSchedTs),
                        }
                      : {}),
                  }
                : undefined;
          if (mergedReg && "registrationData" in mergedReg) {
            delete mergedReg.registrationData;
          }

          result[idx] = stripNestedRegistrationDataServer({
            ...baseTeacher,
            ...newerTeacher,
            id: prev.id || t.id,
            biNif:
              newerTeacher.biNif && newerTeacher.biNif !== "004928172ME041"
                ? newerTeacher.biNif
                : baseTeacher.biNif && baseTeacher.biNif !== "004928172ME041"
                  ? baseTeacher.biNif
                  : newerTeacher.bi || baseTeacher.bi || "",
            bi:
              newerTeacher.bi && newerTeacher.bi !== "004928172ME041"
                ? newerTeacher.bi
                : baseTeacher.bi && baseTeacher.bi !== "004928172ME041"
                  ? baseTeacher.bi
                  : newerTeacher.biNif || baseTeacher.biNif || "",
            email: !isGenericPlaceholderEmail(newerTeacher.email)
              ? newerTeacher.email
              : !isGenericPlaceholderEmail(baseTeacher.email)
                ? baseTeacher.email
                : newerTeacher.email || baseTeacher.email,
            schoolId: bestSchoolId,
            escolaId: bestSchoolId,
            schoolName: bestSchoolName,
            nomeEscola: bestSchoolName,
            status: mergedStatus,
            assignedTurmas: mergedAssigned,
            _clearAssignments: resolvedAsg._clearAssignments,
            ...(colName === "teachers" ? { schedule: resolvedSched.schedule } : {}),
            ...(winnerSchedTs > 0 && colName === "teachers" ? { _scheduleUpdatedAt: winnerSchedTs } : {}),
            ...(winnerAsgTs > 0 || winnerSchedTs > 0 || Math.max(prevTs, nextTs) > 0
              ? {
                  ...(winnerAsgTs > 0 ? { _assignmentsUpdatedAt: winnerAsgTs } : {}),
                  _updatedAt: Math.max(prevTs, nextTs, winnerAsgTs, winnerSchedTs),
                }
              : {}),
            subject:
              primaryAsg?.subject ||
              (newerTeacher.subject && (newerTeacher.subject !== "Língua Portuguesa" || !baseTeacher.subject)
                ? newerTeacher.subject
                : baseTeacher.subject || newerTeacher.subject),
            gradeClass: primaryAsg ? primaryAsg.gradeClass : "Sem turma atribuída",
            room: primaryAsg ? primaryAsg.room : "A definir",
            turma: primaryAsg ? primaryAsg.turma : "---",
            registrationData: mergedReg,
          });
        }
      });
      return result;
    };

    // Deduplicate teachers FIRST so application reconciliation always sees the latest assignments
    networkStore.teachers = deduplicateRosterList(networkStore.teachers, "teachers");

    // 2. Reconcile all applications into users, directors, teachers, staff, and dmeStaff
    (networkStore.applications || []).forEach((appItem) => {
      if (!appItem || isEliminatedSchoolOrRecord(appItem) || isItemTombstoned("applications", appItem, tombstonesSet)) return;
      const userId = String(appItem.userId || appItem.id || "").trim();
      const email = String(appItem.email || "").trim().toLowerCase();
      const fullName = String(appItem.fullName || `${appItem.firstName || ""} ${appItem.lastName || ""}`).trim();
      if (!userId && !email) return;

      const userStatus =
        appItem.status === "aprovado" ? "ativo" : appItem.status === "rejeitado" ? "rejeitado" : "pendente";
      const isSubdirectorOrStaffLeadership =
        appItem.type === "funcionario" ||
        appItem.schoolRole === "subdiretor_pedagogico" ||
        appItem.schoolRole === "subdiretor_administrativo" ||
        appItem.schoolRole === "secretario_escolar" ||
        appItem.schoolRole === "coordenador_pedagogico";

      const appIsDme =
        appItem.type === "membro_dme" ||
        appItem.scope === "administracao" ||
        (appItem.scope !== "escola" && appItem.scope !== "escolar" && Boolean(appItem.adminRole));

      const mappedRole = appIsDme
        ? "admin"
        : appItem.type === "diretor" ||
          appItem.schoolRole === "diretor_geral" ||
          isSubdirectorOrStaffLeadership
        ? "diretor"
        : "professor";

      const existingUser = networkStore.users!.find(
        (u) =>
          (userId && stripEntityIdPrefix(u.id) === stripEntityIdPrefix(userId)) ||
          (!isGenericPlaceholderEmail(email) && String(u.email || "").trim().toLowerCase() === email) ||
          (appItem.biNumber && String(u.biNumber || "").trim().toLowerCase() === String(appItem.biNumber).trim().toLowerCase())
      );

      const appUpdatedTs = Math.max(
        Number(appItem._updatedAt || 0),
        Number(appItem._cargoUpdatedAt || 0),
        Date.parse(appItem.updatedAt || "") || 0
      );
      const userUpdatedTs = Math.max(
        Number(existingUser?._cargoUpdatedAt || 0),
        Number(existingUser?._updatedAt || 0),
        Date.parse(existingUser?.updatedAt || "") || 0
      );
      const preferAppCargo = !existingUser || appUpdatedTs >= userUpdatedTs;
      const resolvedUserStatus =
        appItem.status === "rejeitado"
          ? (appUpdatedTs >= userUpdatedTs || existingUser?.status !== "ativo" ? "rejeitado" : existingUser.status)
          : existingUser?.status === "ativo" && userUpdatedTs > appUpdatedTs && existingUser?.status !== "rejeitado"
          ? "ativo"
          : userStatus === "ativo" || existingUser?.status === "ativo"
          ? "ativo"
          : userStatus;

      const effectiveRole = preferAppCargo ? mappedRole : (existingUser?.role || mappedRole);
      const effectiveIsDme = preferAppCargo
        ? appIsDme
        : (existingUser?.scope === "administracao" || existingUser?.role === "admin");
      const effectiveScope = effectiveIsDme ? "administracao" : "escola";
      const effectiveAdminRole = effectiveIsDme
        ? (preferAppCargo
            ? appItem.adminRole || existingUser?.adminRole || "chefe_reparticao"
            : existingUser?.adminRole || existingUser?.adminStaffRole || appItem.adminRole || "chefe_reparticao")
        : undefined;
      const effectiveSchoolRole = effectiveIsDme
        ? undefined
        : (preferAppCargo
            ? appItem.schoolRole || (effectiveRole === "professor" ? "professor" : "diretor_geral")
            : existingUser?.schoolRole || appItem.schoolRole || (effectiveRole === "professor" ? "professor" : "diretor_geral"));
      const effectiveCargoTitle = preferAppCargo
        ? (appItem.roleRequested || existingUser?.cargoTitle || existingUser?.roleTitle)
        : (existingUser?.cargoTitle || existingUser?.roleTitle || appItem.roleRequested);
      const effectiveSchoolName = effectiveIsDme
        ? "Direcção Municipal da Educação de Quêssua"
        : cleanSchoolNameSpaces(
            preferAppCargo
              ? appItem.schoolName || existingUser?.schoolName
              : existingUser?.schoolName || appItem.schoolName
          );
      const effectiveSchoolId = effectiveIsDme
        ? undefined
        : (preferAppCargo ? appItem.schoolId || existingUser?.schoolId : existingUser?.schoolId || appItem.schoolId);
      const bestCargoTs = Math.max(appUpdatedTs, userUpdatedTs);

      const userAccountObj: Record<string, any> = {
        ...(existingUser || {}),
        id: existingUser?.id || userId || `usr_${Date.now()}`,
        firstName: appItem.firstName || existingUser?.firstName || fullName.split(" ")[0] || "Utilizador",
        lastName: appItem.lastName || existingUser?.lastName || fullName.split(" ").slice(1).join(" ") || "",
        email: (!isGenericPlaceholderEmail(email) ? email : existingUser?.email) || email || "",
        phone: appItem.phone || existingUser?.phone || "+244 923 000 000",
        role: effectiveRole,
        status: resolvedUserStatus,
        scope: effectiveScope,
        adminRole: effectiveAdminRole,
        adminStaffRole: effectiveAdminRole,
        schoolRole: effectiveSchoolRole,
        cargoTitle: effectiveCargoTitle,
        roleTitle: effectiveCargoTitle,
        schoolId: effectiveSchoolId,
        schoolName: effectiveSchoolName,
        municipality: appItem.municipality || existingUser?.municipality || "Quêssua (Malanje)",
        biNumber: appItem.biNumber || existingUser?.biNumber,
        passwordVerifier: appItem.passwordVerifier || existingUser?.passwordVerifier,
        createdAt: appItem.createdAt || appItem.submittedAt || existingUser?.createdAt || new Date().toISOString(),
        approvedAt: resolvedUserStatus === "rejeitado" ? "" : (appItem.approvedAt || existingUser?.approvedAt),
        approvedBy: appItem.approvedBy || existingUser?.approvedBy,
        rejectionReason: resolvedUserStatus === "rejeitado" ? (appItem.rejectionReason || existingUser?.rejectionReason || "") : "",
        ...(bestCargoTs > 0 ? { _cargoUpdatedAt: bestCargoTs, _updatedAt: bestCargoTs } : {}),
      };

      if (!isItemTombstoned("users", userAccountObj, tombstonesSet)) {
        networkStore.users!.push(userAccountObj);
      }

      const appBiNorm = String(appItem.biNumber || "").trim().replace(/\s+/g, "").toLowerCase();
      const appBaseId = stripEntityIdPrefix(userId || appItem.id);
      const matchesRosterPerson = (rec: any): boolean => {
        if (!rec) return false;
        const rBaseId = stripEntityIdPrefix(rec.id || rec.userId);
        const rBi = String(rec.biNif || rec.biNumber || rec.bi || rec.registrationData?.biNif || "").trim().replace(/\s+/g, "").toLowerCase();
        const rEmail = String(rec.email || rec.registrationData?.email || rec.registrationData?.emailPessoal || "").trim().toLowerCase();
        return Boolean(
          (appBaseId && rBaseId && appBaseId === rBaseId) ||
          (appBiNorm.length >= 5 && rBi.length >= 5 && appBiNorm === rBi) ||
          (!isGenericPlaceholderEmail(email) && !isGenericPlaceholderEmail(rEmail) && email === rEmail)
        );
      };

      if (appItem.status === "rejeitado") {
        networkStore.teachers = (networkStore.teachers || []).map((et: any) =>
          matchesRosterPerson(et) ? { ...et, status: "Inativo", rejectionReason: appItem.rejectionReason || "" } : et
        );
        networkStore.directors = (networkStore.directors || []).map((ed: any) =>
          matchesRosterPerson(ed) ? { ...ed, status: "Inativo", rejectionReason: appItem.rejectionReason || "" } : ed
        );
        networkStore.dmeStaff = (networkStore.dmeStaff || []).map((em: any) =>
          matchesRosterPerson(em) ? { ...em, status: "Inativo", rejectionReason: appItem.rejectionReason || "" } : em
        );
        networkStore.staff = (networkStore.staff || []).map((es: any) =>
          matchesRosterPerson(es) ? { ...es, status: "Inativo", rejectionReason: appItem.rejectionReason || "" } : es
        );
      }

      if (appItem.status === "aprovado" && fullName) {
        if (effectiveIsDme) {
          // User is in DME scope: remove stale school director/staff entries if reassigned from school to DME
          if (bestCargoTs > 0) {
            networkStore.directors = (networkStore.directors || []).filter((ed: any) => !matchesRosterPerson(ed));
            networkStore.staff = (networkStore.staff || []).filter((es: any) => !matchesRosterPerson(es));
          }
          const dmeEntry = {
            id: stripEntityIdPrefix(userId || appItem.id),
            name: fullName,
            role: effectiveAdminRole || "chefe_reparticao",
            cargoTitle: effectiveCargoTitle || "Quadro Técnico da Direcção Municipal",
            department: "Direcção Municipal da Educação de Quêssua",
            email: appItem.email,
            phone: appItem.phone || "+244 923 000 000",
            biNumber: appItem.biNumber,
            status: "Ativo",
            approvedAt: appItem.approvedAt || new Date().toISOString(),
            ...(bestCargoTs > 0 ? { _updatedAt: bestCargoTs } : {}),
          };
          if (!isItemTombstoned("dme_staff", dmeEntry, tombstonesSet)) {
            networkStore.dmeStaff!.push(dmeEntry);
          }
        } else if (
          effectiveRole === "diretor" ||
          effectiveSchoolRole === "diretor_geral" ||
          isSubdirectorOrStaffLeadership
        ) {
          // User is in School Leadership scope: remove stale DME staff entry if reassigned from DME to school
          if (bestCargoTs > 0) {
            networkStore.dmeStaff = (networkStore.dmeStaff || []).filter((em: any) => !matchesRosterPerson(em));
          }
          const canonDirSchool = findExistingCanonicalSchool({
            id: effectiveSchoolId || appItem.schoolId,
            name: effectiveSchoolName || appItem.schoolName,
          });
          const resolvedDirSchoolName =
            canonDirSchool?.name || cleanSchoolNameSpaces(effectiveSchoolName || appItem.schoolName || "Unidade Escolar Municipal");
          const resolvedDirSchoolId = canonDirSchool?.id || effectiveSchoolId || appItem.schoolId;
          const resolvedRole = effectiveSchoolRole || "diretor_geral";
          const resolvedCargo = resolveLeadershipCargo({
            ...appItem,
            schoolRole: resolvedRole,
            cargoTitle: effectiveCargoTitle,
          });

          const dirEntry = {
            id: stripEntityIdPrefix(userId || appItem.id),
            userId: existingUser?.id || userId || appItem.id,
            name: fullName,
            nomeCompleto: fullName,
            schoolName: resolvedDirSchoolName,
            nomeEscola: resolvedDirSchoolName,
            schoolId: resolvedDirSchoolId,
            schoolRole: resolvedRole,
            cargo: resolvedCargo,
            roleTitle: resolvedCargo,
            email: appItem.email,
            phone: appItem.phone || "+244 923 000 000",
            biNif: appItem.biNumber,
            status: "Ativo",
            appointmentYear: 2026,
            performanceRating: 95,
            location: appItem.municipality || "Quêssua",
            approvedAt: appItem.approvedAt || new Date().toISOString(),
            ...(bestCargoTs > 0 ? { _updatedAt: bestCargoTs, _cargoUpdatedAt: bestCargoTs } : {}),
          };
          if (!isItemTombstoned("directors", dirEntry, tombstonesSet)) {
            networkStore.directors.push(dirEntry);
          }
          if (resolvedRole !== "diretor_geral") {
            const staffLeadershipEntry = {
              id: stripEntityIdPrefix(userId || appItem.id),
              name: fullName,
              fullName,
              role: resolvedCargo,
              schoolRole: resolvedRole,
              schoolName: resolvedDirSchoolName,
              schoolId: resolvedDirSchoolId,
              email: appItem.email,
              phone: appItem.phone || "+244 923 000 000",
              biNumber: appItem.biNumber,
              status: "Ativo",
              approvedAt: appItem.approvedAt || new Date().toISOString(),
              ...(bestCargoTs > 0 ? { _updatedAt: bestCargoTs } : {}),
            };
            if (!isItemTombstoned("staff", staffLeadershipEntry, tombstonesSet)) {
              networkStore.staff!.push(staffLeadershipEntry);
            }
          }
        } else {
          if (bestCargoTs > 0) {
            networkStore.dmeStaff = (networkStore.dmeStaff || []).filter((em: any) => !matchesRosterPerson(em));
            networkStore.directors = (networkStore.directors || []).filter((ed: any) => !matchesRosterPerson(ed));
          }
          const roleCategory =
            appItem.schoolRole === "subdiretor_pedagogico"
              ? "Subdirector Pedagógico"
              : appItem.schoolRole === "subdiretor_administrativo"
              ? "Subdirector Administrativo"
              : appItem.schoolRole === "secretario_escolar"
              ? "Secretário Escolar"
              : appItem.roleRequested || "Docente / Professor";

          const subGabinete =
            appItem.schoolRole === "subdiretor_pedagogico"
              ? "Gabinete da Subdirecção Pedagógica"
              : appItem.schoolRole === "subdiretor_administrativo"
              ? "Gabinete da Subdirecção Administrativa"
              : appItem.schoolRole === "secretario_escolar"
              ? "Secretaria Escolar"
              : "Gabinete da Direcção";

          const subTurmaLabel =
            appItem.schoolRole === "subdiretor_pedagogico"
              ? "Sem Turma (Subdirecção Pedagógica)"
              : appItem.schoolRole === "subdiretor_administrativo"
              ? "Sem Turma (Subdirecção Administrativa)"
              : appItem.schoolRole === "secretario_escolar"
              ? "Sem Turma (Secretaria Escolar)"
              : "Sem Turma (Cargo Diretivo)";

          const subAreaAtuacao =
            appItem.schoolRole === "subdiretor_pedagogico"
              ? "Coordenação e Supervisão Pedagógica"
              : appItem.schoolRole === "subdiretor_administrativo"
              ? "Gestão Administrativa, Financeira e Assiduidade"
              : appItem.schoolRole === "secretario_escolar"
              ? "Secretaria Geral, Expediente e Arquivo Académico"
              : "Direcção / Administração";

          const canonicalTeacherSchool = findExistingCanonicalSchool({
            id: appItem.schoolId,
            name: appItem.schoolName,
          });
          const resolvedAppSchoolName =
            canonicalTeacherSchool?.name ||
            cleanSchoolNameSpaces(appItem.schoolName || "");
          const resolvedAppSchoolId = canonicalTeacherSchool?.id || appItem.schoolId;

          const teacherBaseId = stripEntityIdPrefix(userId || appItem.id);
          const appEmailNorm = String(appItem.email || "").trim().toLowerCase();
          const appNameNorm = normalizeAscii(fullName);

          const existingTeacher = (networkStore.teachers || []).find((et: any) => {
            if (!et) return false;
            const eBaseId = stripEntityIdPrefix(et.id);
            if (teacherBaseId && eBaseId && teacherBaseId === eBaseId) return true;
            const eBi = String(et.biNif || et.bi || et.registrationData?.biNif || "").trim().replace(/\s+/g, "").toLowerCase();
            if (appBiNorm.length >= 5 && eBi.length >= 5 && appBiNorm === eBi) return true;
            const eEmail = String(et.email || et.registrationData?.email || "").trim().toLowerCase();
            if (!isGenericPlaceholderEmail(appEmailNorm) && !isGenericPlaceholderEmail(eEmail) && appEmailNorm === eEmail) {
              return true;
            }
            const eName = normalizeAscii(et.name || et.nomeCompleto || et.registrationData?.nomeCompleto || "");
            if (appNameNorm.length >= 4 && appNameNorm === eName) {
              const eScName = cleanSchoolNameSpaces(et.schoolName || et.nomeEscola || et.registrationData?.nomeEscola || "");
              if (!resolvedAppSchoolName || !eScName || isPlaceholderSchoolName(eScName) || isPlaceholderSchoolName(resolvedAppSchoolName)) {
                return true;
              }
              return areSameCanonicalSchool(
                { id: et.escolaId || et.schoolId, name: eScName },
                { id: resolvedAppSchoolId, name: resolvedAppSchoolName }
              );
            }
            return false;
          });

          const step1Asg = resolveServerAssignedTurmas(appItem, existingUser);
          const winningAsg = resolveServerAssignedTurmas(
            {
              assignedTurmas: step1Asg.assignedTurmas,
              _clearAssignments: step1Asg._clearAssignments,
              _assignmentsUpdatedAt: step1Asg._assignmentsUpdatedAt,
            },
            existingTeacher
          );
          const finalAssigned = isSubdirectorOrStaffLeadership ? [] : winningAsg.assignedTurmas;
          const finalClear = isSubdirectorOrStaffLeadership ? true : winningAsg._clearAssignments;
          const finalAsgTs = winningAsg._assignmentsUpdatedAt;
          const firstAppAsg = finalAssigned[0];

          if (!isSubdirectorOrStaffLeadership) {
            appItem.assignedTurmas = finalAssigned;
            appItem._clearAssignments = finalClear;
            if (finalAsgTs > 0) {
              appItem._assignmentsUpdatedAt = finalAsgTs;
            }
            userAccountObj.assignedTurmas = finalAssigned;
            userAccountObj._clearAssignments = finalClear;
            if (finalAsgTs > 0) {
              userAccountObj._assignmentsUpdatedAt = finalAsgTs;
            }
            userAccountObj.gradeClass = firstAppAsg?.gradeClass || "Sem turma atribuída";
            userAccountObj.turma = firstAppAsg?.turma || "---";
            userAccountObj.room = firstAppAsg?.room || "A definir";
            userAccountObj.subject = firstAppAsg?.subject || existingTeacher?.subject || appItem.subject || "Ensino Geral";
          }

          const teacherOrStaffEntry = existingTeacher
            ? {
                ...existingTeacher,
                id: existingTeacher.id || teacherBaseId || appItem.id,
                name: existingTeacher.name || existingTeacher.nomeCompleto || fullName,
                nomeCompleto: existingTeacher.nomeCompleto || existingTeacher.name || fullName,
                schoolId:
                  (!isPlaceholderSchoolName(resolvedAppSchoolName) ? resolvedAppSchoolId : "") ||
                  existingTeacher.schoolId ||
                  existingTeacher.escolaId ||
                  resolvedAppSchoolId,
                escolaId:
                  (!isPlaceholderSchoolName(resolvedAppSchoolName) ? resolvedAppSchoolId : "") ||
                  existingTeacher.escolaId ||
                  existingTeacher.schoolId ||
                  resolvedAppSchoolId,
                schoolName:
                  existingTeacher.schoolName && !isPlaceholderSchoolName(existingTeacher.schoolName)
                    ? cleanSchoolNameSpaces(existingTeacher.schoolName)
                    : resolvedAppSchoolName || cleanSchoolNameSpaces(existingTeacher.schoolName || ""),
                nomeEscola:
                  existingTeacher.nomeEscola && !isPlaceholderSchoolName(existingTeacher.nomeEscola)
                    ? cleanSchoolNameSpaces(existingTeacher.nomeEscola)
                    : resolvedAppSchoolName || cleanSchoolNameSpaces(existingTeacher.nomeEscola || ""),
                email: !isGenericPlaceholderEmail(existingTeacher.email)
                  ? existingTeacher.email
                  : appItem.email || existingTeacher.email,
                phone: existingTeacher.phone || appItem.phone || "+244 923 000 000",
                biNif: existingTeacher.biNif || existingTeacher.bi || appItem.biNumber || "",
                bi: existingTeacher.bi || existingTeacher.biNif || appItem.biNumber || "",
                status: "Ativo",
                rejectionReason: "",
                approvedAt: appItem.approvedAt || existingTeacher.approvedAt || new Date().toISOString(),
                assignedTurmas: finalAssigned,
                _clearAssignments: finalClear,
                ...(finalAsgTs > 0 ? { _assignmentsUpdatedAt: finalAsgTs } : {}),
                gradeClass: isSubdirectorOrStaffLeadership
                  ? subAreaAtuacao
                  : firstAppAsg?.gradeClass || "Sem turma atribuída",
                room: isSubdirectorOrStaffLeadership ? subGabinete : firstAppAsg?.room || "A definir",
                turma: isSubdirectorOrStaffLeadership ? subTurmaLabel : firstAppAsg?.turma || "---",
                ...(isSubdirectorOrStaffLeadership
                  ? {
                      subject: roleCategory,
                      gradeClass: subAreaAtuacao,
                      room: subGabinete,
                      turma: subTurmaLabel,
                      numeroTurmas: 0,
                      numeroAlunosAproximado: 0,
                      assignedTurmas: [],
                      category: roleCategory,
                      funcao: roleCategory,
                      funcaoCategoria: roleCategory,
                    }
                  : {}),
              }
            : {
                id: teacherBaseId,
                name: fullName,
                nomeCompleto: fullName,
                schoolName: resolvedAppSchoolName,
                nomeEscola: resolvedAppSchoolName,
                schoolId: resolvedAppSchoolId,
                escolaId: resolvedAppSchoolId,
                subject: isSubdirectorOrStaffLeadership
                  ? roleCategory
                  : firstAppAsg?.subject || appItem.subject || (appItem.type === "professor" ? "Ensino Geral" : roleCategory),
                gradeClass: isSubdirectorOrStaffLeadership
                  ? subAreaAtuacao
                  : firstAppAsg?.gradeClass || (appItem.type === "professor" ? "Sem turma atribuída" : "Direcção / Administração"),
                room: isSubdirectorOrStaffLeadership ? subGabinete : firstAppAsg?.room || "A definir",
                turma: isSubdirectorOrStaffLeadership ? subTurmaLabel : firstAppAsg?.turma || "---",
                numeroTurmas: isSubdirectorOrStaffLeadership ? 0 : finalAssigned.length,
                numeroAlunosAproximado: isSubdirectorOrStaffLeadership ? 0 : finalAssigned.length * 42,
                assignedTurmas: finalAssigned,
                _clearAssignments: finalClear,
                ...(finalAsgTs > 0 ? { _assignmentsUpdatedAt: finalAsgTs } : {}),
                category: roleCategory,
                funcao: roleCategory,
                funcaoCategoria: roleCategory,
                email: appItem.email,
                phone: appItem.phone || "+244 923 000 000",
                biNif: appItem.biNumber || "",
                bi: appItem.biNumber || "",
                status: "Ativo",
                presenceRate: 100,
                location: "Quêssua",
                qualification: appItem.nivelAcademico || "Licenciado",
                approvedAt: appItem.approvedAt || new Date().toISOString(),
              };

          if (!existingTeacher && !isItemTombstoned("teachers", teacherOrStaffEntry, tombstonesSet)) {
            networkStore.teachers.push(teacherOrStaffEntry);
          } else if (existingTeacher && !isItemTombstoned("teachers", teacherOrStaffEntry, tombstonesSet)) {
            const targetIdx = networkStore.teachers.indexOf(existingTeacher);
            if (targetIdx >= 0) {
              networkStore.teachers[targetIdx] = teacherOrStaffEntry;
            }
          }
          if (appItem.type === "funcionario" || (appItem.schoolRole && appItem.schoolRole !== "professor")) {
            if (!isItemTombstoned("staff", teacherOrStaffEntry, tombstonesSet)) {
              networkStore.staff!.push(teacherOrStaffEntry);
            }
          }
        }
      }
    });

    // 2b. Canonically deduplicate users, directors, dmeStaff, teachers, and staff so no person ever appears twice
    const dedupUsers: any[] = [];
    (networkStore.users || []).forEach((u) => {
      if (!u || isEliminatedSchoolOrRecord(u) || isItemTombstoned("users", u, tombstonesSet)) return;
      const uBi = String(u.biNumber || "").trim().replace(/\s+/g, "").toLowerCase();
      const uEmail = String(u.email || "").trim().toLowerCase();
      const uBaseId = stripEntityIdPrefix(u.id);
      const idx = dedupUsers.findIndex((eu) => {
        const eBi = String(eu.biNumber || "").trim().replace(/\s+/g, "").toLowerCase();
        if (uBi.length >= 5 && eBi.length >= 5 && uBi === eBi) return true;
        const eEmail = String(eu.email || "").trim().toLowerCase();
        if (!isGenericPlaceholderEmail(uEmail) && !isGenericPlaceholderEmail(eEmail) && uEmail === eEmail) return true;
        const eBaseId = stripEntityIdPrefix(eu.id);
        return Boolean(uBaseId && eBaseId && uBaseId === eBaseId);
      });
      if (idx === -1) {
        dedupUsers.push({
          ...u,
          schoolName: cleanSchoolNameSpaces(u.schoolName),
        });
      } else {
        const prev = dedupUsers[idx];
        const prevTs = Math.max(
          Number(prev._cargoUpdatedAt || 0),
          Number(prev._assignmentsUpdatedAt || 0),
          Number(prev._scheduleUpdatedAt || 0),
          Number(prev._updatedAt || 0),
          Date.parse(prev.updatedAt || prev.atualizadoEm || prev.actualizadoEm || "") || 0
        );
        const uTs = Math.max(
          Number(u._cargoUpdatedAt || 0),
          Number(u._assignmentsUpdatedAt || 0),
          Number(u._scheduleUpdatedAt || 0),
          Number(u._updatedAt || 0),
          Date.parse(u.updatedAt || u.atualizadoEm || u.actualizadoEm || "") || 0
        );
        const preferU = uTs >= prevTs;
        const primary = preferU ? u : prev;
        const secondary = preferU ? prev : u;
        const primaryIsDme = primary.scope === "administracao" || primary.role === "admin";
        const mergedUserAsg = resolveServerAssignedTurmas(prev, u);
        const primaryUserAsg = mergedUserAsg.assignedTurmas[0];
        const resolvedStatus =
          (uTs > prevTs && u.status === "rejeitado") || (prevTs > uTs && prev.status === "rejeitado") || (u.status === "rejeitado" && prev.status === "rejeitado")
            ? "rejeitado"
            : prev.status === "ativo" || u.status === "ativo"
            ? "ativo"
            : primary.status || secondary.status;

        dedupUsers[idx] = {
          ...secondary,
          ...primary,
          id: prev.id || u.id,
          email: !isGenericPlaceholderEmail(primary.email) ? primary.email : secondary.email || primary.email,
          biNumber: primary.biNumber || secondary.biNumber,
          role: primary.role || secondary.role,
          scope: primaryIsDme ? "administracao" : "escola",
          adminRole: primaryIsDme ? (primary.adminRole || secondary.adminRole) : undefined,
          adminStaffRole: primaryIsDme ? (primary.adminStaffRole || primary.adminRole || secondary.adminStaffRole || secondary.adminRole) : undefined,
          schoolRole: primaryIsDme ? undefined : (primary.schoolRole || secondary.schoolRole),
          cargoTitle: primary.cargoTitle || primary.roleTitle || secondary.cargoTitle || secondary.roleTitle,
          roleTitle: primary.cargoTitle || primary.roleTitle || secondary.cargoTitle || secondary.roleTitle,
          schoolId: primaryIsDme ? undefined : (primary.schoolId || secondary.schoolId),
          schoolName: primaryIsDme
            ? "Direcção Municipal da Educação de Quêssua"
            : cleanSchoolNameSpaces(primary.schoolName || secondary.schoolName),
          status: resolvedStatus,
          approvedAt: resolvedStatus === "rejeitado" ? "" : (primary.approvedAt || secondary.approvedAt),
          rejectionReason: resolvedStatus === "rejeitado" ? (primary.rejectionReason || secondary.rejectionReason || "") : "",
          passwordVerifier: primary.passwordVerifier || secondary.passwordVerifier,
          ...(Math.max(prevTs, uTs) > 0 ? { _cargoUpdatedAt: Math.max(prevTs, uTs), _updatedAt: Math.max(prevTs, uTs) } : {}),
          ...(mergedUserAsg._assignmentsUpdatedAt > 0 || Array.isArray(prev.assignedTurmas) || Array.isArray(u.assignedTurmas)
            ? {
                assignedTurmas: mergedUserAsg.assignedTurmas,
                _clearAssignments: mergedUserAsg._clearAssignments,
                ...(mergedUserAsg._assignmentsUpdatedAt > 0 ? { _assignmentsUpdatedAt: mergedUserAsg._assignmentsUpdatedAt } : {}),
                gradeClass: primaryUserAsg?.gradeClass || (mergedUserAsg._clearAssignments ? "Sem turma atribuída" : primary.gradeClass || secondary.gradeClass),
                turma: primaryUserAsg?.turma || (mergedUserAsg._clearAssignments ? "---" : primary.turma || secondary.turma),
                room: primaryUserAsg?.room || (mergedUserAsg._clearAssignments ? "A definir" : primary.room || secondary.room),
              }
            : {}),
        };
      }
    });
    networkStore.users = dedupUsers;

    const dedupDirectors: any[] = [];
    (networkStore.directors || []).forEach((rawD) => {
      const d = stripNestedRegistrationDataServer(rawD);
      if (!d || isEliminatedSchoolOrRecord(d) || isItemTombstoned("directors", d, tombstonesSet)) return;
      const dBi = String(d.biNif || d.bi || d.registrationData?.biNif || "").trim().replace(/\s+/g, "").toLowerCase();
      const dEmail = String(
        d.email || d.emailInstitucional || d.emailPessoal || d.registrationData?.emailPessoal || d.registrationData?.emailInstitucional || ""
      ).trim().toLowerCase();
      const dBaseId = stripEntityIdPrefix(d.id);
      const dName = normalizeAscii(d.name || d.nomeCompleto || d.registrationData?.nomeCompleto || "");

      const idx = dedupDirectors.findIndex((ed) => {
        const eBi = String(ed.biNif || ed.bi || ed.registrationData?.biNif || "").trim().replace(/\s+/g, "").toLowerCase();
        if (dBi.length >= 5 && eBi.length >= 5 && dBi === eBi) return true;
        const eEmail = String(
          ed.email || ed.emailInstitucional || ed.emailPessoal || ed.registrationData?.emailPessoal || ed.registrationData?.emailInstitucional || ""
        ).trim().toLowerCase();
        if (!isGenericPlaceholderEmail(dEmail) && !isGenericPlaceholderEmail(eEmail) && dEmail === eEmail) return true;
        const eBaseId = stripEntityIdPrefix(ed.id);
        if (dBaseId && eBaseId && dBaseId === eBaseId) return true;
        const eName = normalizeAscii(ed.name || ed.nomeCompleto || ed.registrationData?.nomeCompleto || "");
        return Boolean(dName.length >= 4 && dName === eName);
      });

      const canonicalId = d.id === "dir-municipal-quessua" ? d.id : stripEntityIdPrefix(d.id) || d.id;
      if (idx === -1) {
        dedupDirectors.push({
          ...d,
          id: canonicalId,
          email: dEmail || d.email || "",
          schoolName: cleanSchoolNameSpaces(d.schoolName || d.nomeEscola),
          nomeEscola: cleanSchoolNameSpaces(d.nomeEscola || d.schoolName),
        });
      } else {
        const prev = dedupDirectors[idx];
        const prevTs = Math.max(
          Number(prev._cargoUpdatedAt || 0),
          Number(prev._updatedAt || 0),
          Number(prev.registrationData?._updatedAt || 0),
          Date.parse(prev.updatedAt || prev.atualizadoEm || prev.actualizadoEm || "") || 0
        );
        const dTs = Math.max(
          Number(d._cargoUpdatedAt || 0),
          Number(d._updatedAt || 0),
          Number(d.registrationData?._updatedAt || 0),
          Date.parse(d.updatedAt || d.atualizadoEm || d.actualizadoEm || "") || 0
        );
        const preferD = dTs >= prevTs;
        const primary = preferD ? d : prev;
        const secondary = preferD ? prev : d;

        const prevEmail = String(
          prev.email || prev.emailInstitucional || prev.emailPessoal || prev.registrationData?.emailPessoal || ""
        ).trim().toLowerCase();
        const bestEmail = !isGenericPlaceholderEmail(dEmail) && preferD
          ? dEmail
          : !isGenericPlaceholderEmail(prevEmail)
          ? prevEmail
          : !isGenericPlaceholderEmail(dEmail)
          ? dEmail
          : primary.email || secondary.email || "";
        const mergedReg =
          prev.registrationData && d.registrationData
            ? {
                ...(preferD ? prev.registrationData : d.registrationData),
                ...(preferD ? d.registrationData : prev.registrationData),
                id: stripEntityIdPrefix(prev.id || d.id),
              }
            : primary.registrationData || secondary.registrationData;
        if (mergedReg && "registrationData" in mergedReg) {
          delete mergedReg.registrationData;
        }
        dedupDirectors[idx] = {
          ...secondary,
          ...primary,
          id: prev.id === "dir-municipal-quessua" ? prev.id : stripEntityIdPrefix(prev.id || d.id),
          name: primary.name || primary.nomeCompleto || secondary.name || secondary.nomeCompleto,
          nomeCompleto: primary.nomeCompleto || primary.name || secondary.nomeCompleto || secondary.name,
          email: bestEmail,
          biNif: primary.biNif || secondary.biNif || primary.registrationData?.biNif || secondary.registrationData?.biNif,
          schoolName: cleanSchoolNameSpaces(primary.schoolName || primary.nomeEscola || secondary.schoolName || secondary.nomeEscola),
          nomeEscola: cleanSchoolNameSpaces(primary.nomeEscola || primary.schoolName || secondary.nomeEscola || secondary.schoolName),
          registrationData: mergedReg,
          ...(Math.max(prevTs, dTs) > 0 ? { _updatedAt: Math.max(prevTs, dTs) } : {}),
        };
      }
    });
    networkStore.directors = dedupDirectors;

    const dedupDmeStaff: any[] = [];
    (networkStore.dmeStaff || []).forEach((m) => {
      if (!m || isEliminatedSchoolOrRecord(m) || isItemTombstoned("dme_staff", m, tombstonesSet)) return;
      const mBi = String(m.biNumber || m.bi || "").trim().replace(/\s+/g, "").toLowerCase();
      const mEmail = String(m.email || "").trim().toLowerCase();
      const mBaseId = stripEntityIdPrefix(m.id);
      const mName = normalizeAscii(m.name || "");

      const idx = dedupDmeStaff.findIndex((em) => {
        const eBi = String(em.biNumber || em.bi || "").trim().replace(/\s+/g, "").toLowerCase();
        if (mBi.length >= 5 && eBi.length >= 5 && mBi === eBi) return true;
        const eEmail = String(em.email || "").trim().toLowerCase();
        if (!isGenericPlaceholderEmail(mEmail) && !isGenericPlaceholderEmail(eEmail) && mEmail === eEmail) return true;
        const eBaseId = stripEntityIdPrefix(em.id);
        if (mBaseId && eBaseId && mBaseId === eBaseId) return true;
        const eName = normalizeAscii(em.name || "");
        return Boolean(mName.length >= 4 && mName === eName);
      });
      if (idx === -1) {
        dedupDmeStaff.push(m);
      } else {
        const prev = dedupDmeStaff[idx];
        const prevTs = Math.max(Number(prev._updatedAt || 0), Date.parse(prev.updatedAt || "") || 0);
        const mTs = Math.max(Number(m._updatedAt || 0), Date.parse(m.updatedAt || "") || 0);
        const preferM = mTs >= prevTs;
        const primary = preferM ? m : prev;
        const secondary = preferM ? prev : m;
        dedupDmeStaff[idx] = {
          ...secondary,
          ...primary,
          id: prev.id || m.id,
          biNumber: primary.biNumber || secondary.biNumber,
          email: !isGenericPlaceholderEmail(primary.email) ? primary.email : secondary.email || primary.email,
          ...(Math.max(prevTs, mTs) > 0 ? { _updatedAt: Math.max(prevTs, mTs) } : {}),
        };
      }
    });
    networkStore.dmeStaff = dedupDmeStaff;

    networkStore.teachers = deduplicateRosterList(networkStore.teachers, "teachers");
    networkStore.staff = deduplicateRosterList(networkStore.staff, "staff");

    // 3. Recompute teachersCount per school from networkStore.teachers + networkStore.efectividade
    const finalSchools = Array.from(schoolByNormName.values()).map((sc) => {
      const normS = normalizeAscii(sc.name || sc.nomeOficial);
      const scIdLower = String(sc.id || "").trim().toLowerCase();
      const matchingTeachers = (networkStore.teachers || []).filter((t) => {
        if (String(t.status || "").trim().toLowerCase() === "inativo") return false;
        const canonSc = findExistingCanonicalSchool({
          id: t.escolaId || t.schoolId || t.registrationData?.escolaId,
          name: t.schoolName || t.nomeEscola || t.registrationData?.nomeEscola,
        });
        if (canonSc) {
          return (
            normalizeAscii(canonSc.name) === normS ||
            (scIdLower && String(canonSc.id || "").trim().toLowerCase() === scIdLower)
          );
        }
        const ts = normalizeAscii(t.schoolName || t.nomeEscola || t.registrationData?.nomeEscola);
        return Boolean(ts && ts === normS);
      });
      const matchingEfectividade = (networkStore.efectividade || []).filter((e) => {
        const es = normalizeAscii(e.escola || e.schoolName);
        return es && (es === normS || es.includes(normS) || normS.includes(es));
      });
      const computedTeachersCount = Math.max(
        sc.teachersCount || 0,
        matchingTeachers.length,
        matchingEfectividade.length
      );
      return {
        ...sc,
        teachersCount: computedTeachersCount,
        registrationData: sc.registrationData
          ? {
              ...sc.registrationData,
              id: sc.id,
              nomeOficial: sc.name,
              director: {
                ...(sc.registrationData.director || {}),
                nome: sc.directorName || sc.registrationData.director?.nome || "Diretor a Designar",
              },
              pessoal: {
                ...(sc.registrationData.pessoal || {}),
                totalDocentesProfessores: computedTeachersCount || sc.registrationData.pessoal?.totalDocentesProfessores || 18,
              },
            }
          : sc.registrationData,
      };
    });

    networkStore.schools = finalSchools;

    // 4. Cross-collection canonical link sync: guarantee schoolId & schoolName match networkStore.schools everywhere
    const syncSchoolLinkOnRecord = (rec: any, nameField: "schoolName" | "escola" = "schoolName") => {
      if (!rec) return rec;
      const matched = findExistingCanonicalSchool({
        id: rec.schoolId || rec.escolaId,
        name: rec.schoolName || rec.nomeEscola || rec.escola,
      });
      if (!matched) return rec;
      return {
        ...rec,
        schoolId: matched.id,
        ...("escolaId" in rec ? { escolaId: matched.id } : {}),
        schoolName: matched.name,
        ...("nomeEscola" in rec ? { nomeEscola: matched.name } : {}),
        ...(nameField === "escola" || "escola" in rec ? { escola: matched.name } : {}),
      };
    };

    const userByIdMap = new Map<string, any>();
    const userByEmailMap = new Map<string, any>();
    networkStore.users = (networkStore.users || []).map((u) => {
      const synced = syncSchoolLinkOnRecord(u);
      if (synced?.id) userByIdMap.set(String(synced.id), synced);
      if (synced?.email) userByEmailMap.set(String(synced.email).trim().toLowerCase(), synced);
      return synced;
    });

    networkStore.directors = (networkStore.directors || []).map((d) => {
      const synced = syncSchoolLinkOnRecord(d);
      const linkedUser =
        userByIdMap.get(String(synced.userId || synced.id || "")) ||
        userByEmailMap.get(String(synced.email || "").trim().toLowerCase());
      const resolvedRole = synced.schoolRole || linkedUser?.schoolRole || (synced.id === "dir-municipal-quessua" ? "diretor_municipal" : "diretor_geral");
      const resolvedCargo = resolveLeadershipCargo({
        ...synced,
        schoolRole: resolvedRole,
        cargoTitle: linkedUser?.cargoTitle || synced.cargoTitle,
      });
      return {
        ...synced,
        ...(linkedUser?.id ? { userId: linkedUser.id } : {}),
        schoolRole: resolvedRole,
        cargo: resolvedCargo,
        roleTitle: resolvedCargo,
      };
    });

    networkStore.applications = (networkStore.applications || []).map((a) => syncSchoolLinkOnRecord(a));
    networkStore.declaracaoServico = (networkStore.declaracaoServico || []).map((d) => syncSchoolLinkOnRecord(d, "escola"));
    networkStore.guiasFerias = (networkStore.guiasFerias || []).map((g) => syncSchoolLinkOnRecord(g));
  }

  function applyStoreSanitization(options?: { skipReconcile?: boolean }) {
    const cleaned = normalizeStoreObject(networkStore);
    networkStore.schools = cleaned.schools;
    networkStore.directors = cleaned.directors;
    networkStore.teachers = cleaned.teachers;
    networkStore.students = cleaned.students;
    networkStore.staff = cleaned.staff;
    networkStore.dmeStaff = cleaned.dmeStaff;
    networkStore.applications = cleaned.applications;
    networkStore.efectividade = cleaned.efectividade;
    networkStore.declaracaoServico = cleaned.declaracaoServico;
    networkStore.guiasFerias = cleaned.guiasFerias;
    networkStore.guiasColocacao = cleaned.guiasColocacao;
    networkStore.fichasAvaliacao = cleaned.fichasAvaliacao;
    networkStore.cadastroDocente = cleaned.cadastroDocente;
    networkStore.miniPautas = cleaned.miniPautas;
    networkStore.rooms = cleaned.rooms;
    networkStore.turmas = cleaned.turmas;
    networkStore.classes = cleaned.classes;
    networkStore.users = cleaned.users;
    networkStore.quickRequests = cleaned.quickRequests;
    networkStore.announcements = cleaned.announcements;
    networkStore.studentAttendance = cleaned.studentAttendance;
    networkStore.teacherAttendance = cleaned.teacherAttendance;
    networkStore.attendanceNotes = cleaned.attendanceNotes;
    networkStore.chatChannels = cleaned.chatChannels;
    networkStore.chatMessages = cleaned.chatMessages;
    networkStore.kvStore = cleaned.kvStore;
    networkStore.tombstones = cleaned.tombstones;
    if (!options?.skipReconcile) {
      reconcileNetworkStore();
    }
  }

  function addServerTombstone(...keys: (string | undefined | null)[]) {
    if (!Array.isArray(networkStore.tombstones)) {
      networkStore.tombstones = [];
    }
    const set = new Set(networkStore.tombstones);
    for (const k of keys) {
      if (!k) continue;
      const clean = String(k).trim().toLowerCase();
      if (clean && !clean.includes("socienciadaeduca2018")) set.add(clean);
    }
    networkStore.tombstones = Array.from(set);
  }

  function removeServerTombstone(col: string, ...keys: (string | undefined | null)[]) {
    if (!Array.isArray(networkStore.tombstones) || networkStore.tombstones.length === 0) return;
    const toRemove = new Set<string>();
    for (const k of keys) {
      if (!k) continue;
      const clean = String(k).trim().toLowerCase();
      if (!clean || ELIMINATED_EXACT_IDS.has(clean) || clean.includes("so ciencia da educacao") || clean.includes("só ciência da educação")) continue;
      const sanitized = clean.replace(/[\/\\.#$[\]]/g, "_");
      toRemove.add(clean);
      toRemove.add(sanitized);
      toRemove.add(`${col}:${clean}`);
      toRemove.add(`${col}::${clean}`);
      toRemove.add(`${col}:${sanitized}`);
      toRemove.add(`${col}::${sanitized}`);
    }
    if (toRemove.size > 0) {
      networkStore.tombstones = networkStore.tombstones.filter((t) => !toRemove.has(String(t).trim().toLowerCase()));
    }
  }

  let lastBackupWriteTs = 0;
  let cachedSyncPayloadKey = "";
  let cachedSyncJsonBuf: Buffer | null = null;
  let cachedSyncGzipBuf: Buffer | null = null;
  const syncGzipSingleFlight = new SingleFlightCoalescer<Buffer | null>();
  let pendingDiskSerialized: string | null = null;
  let diskWriteInFlight = false;
  let diskWriteSeq = 0;
  let latestCommittedWriteSeq = 0;
  const makeTmpStoreFile = (seq: number) => `${networkStoreTmpFile}.${process.pid}.${seq}`;

  function invalidateSyncResponseCache() {
    cachedSyncPayloadKey = "";
    cachedSyncJsonBuf = null;
    cachedSyncGzipBuf = null;
  }

  function getNetworkSyncEtag(): string {
    return `W/"${networkStore.updatedAt || "0"}-${(networkStore.applications || []).length}-${(networkStore.schools || []).length}-${(networkStore.directors || []).length}-${(networkStore.teachers || []).length}-${(networkStore.students || []).length}-${(networkStore.tombstones || []).length}"`;
  }

  function sendCachedNetworkSyncResponse(req: express.Request, res: express.Response) {
    const etag = getNetworkSyncEtag();
    res.setHeader("ETag", etag);
    res.setHeader("Cache-Control", CACHE_CONTROL.PRIVATE_NO_CACHE);
    if (req.method === "GET" && isIfNoneMatchFresh(req.headers["if-none-match"], etag)) {
      return res.status(304).end();
    }
    const cacheKey = etag;
    if (cachedSyncPayloadKey !== cacheKey || !cachedSyncJsonBuf) {
      cachedSyncJsonBuf = Buffer.from(
        JSON.stringify({
          success: true,
          ...networkStore,
        }),
        "utf-8"
      );
      cachedSyncGzipBuf = null;
      cachedSyncPayloadKey = cacheKey;
    }
    const jsonBuf = cachedSyncJsonBuf;
    const acceptEncoding = String(req.headers["accept-encoding"] || "");
    if (acceptEncoding.includes("gzip") && jsonBuf.length > 4096) {
      if (cachedSyncGzipBuf) {
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Content-Encoding", "gzip");
        appendVaryHeader(res, "Accept-Encoding");
        res.setHeader("Content-Length", cachedSyncGzipBuf.length);
        return res.end(cachedSyncGzipBuf);
      }
      void syncGzipSingleFlight
        .run(cacheKey, () =>
          new Promise<Buffer | null>((resolve) => {
            zlib.gzip(jsonBuf, { level: 4 }, (gzErr, gz) => {
              if (gzErr || !gz) return resolve(null);
              if (cachedSyncPayloadKey === cacheKey) {
                cachedSyncGzipBuf = gz;
              }
              resolve(gz);
            });
          })
        )
        .then((gz) => {
          if (res.headersSent) return;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          if (!gz) {
            res.setHeader("Content-Length", jsonBuf.length);
            res.end(jsonBuf);
            return;
          }
          res.setHeader("Content-Encoding", "gzip");
          appendVaryHeader(res, "Accept-Encoding");
          res.setHeader("Content-Length", gz.length);
          res.end(gz);
        });
      return;
    }
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Length", jsonBuf.length);
    return res.end(jsonBuf);
  }

  function flushDiskWriteQueue() {
    if (diskWriteInFlight || pendingDiskSerialized === null) return;
    diskWriteInFlight = true;
    const payload = pendingDiskSerialized;
    const seq = ++diskWriteSeq;
    const tmpFile = makeTmpStoreFile(seq);
    pendingDiskSerialized = null;

    (async () => {
      try {
        await fs.promises.mkdir(networkDataDir, { recursive: true });
        if (seq < latestCommittedWriteSeq) {
          return;
        }
        await fs.promises.writeFile(tmpFile, payload, "utf-8");
        if (seq < latestCommittedWriteSeq) {
          await fs.promises.unlink(tmpFile).catch(() => {});
          return;
        }
        await fs.promises.rename(tmpFile, networkStoreFile);
        latestCommittedWriteSeq = Math.max(latestCommittedWriteSeq, seq);
        const now = Date.now();
        if (now - lastBackupWriteTs > 30000) {
          lastBackupWriteTs = now;
          fs.promises.writeFile(networkStoreBackupFile, payload, "utf-8").catch(() => {});
        }
      } catch (err) {
        await fs.promises.unlink(tmpFile).catch(() => {});
        if (seq >= latestCommittedWriteSeq) {
          console.warn("[NetworkStore] Failed atomic async write, attempting direct write:", err);
          try {
            await fs.promises.writeFile(networkStoreFile, payload, "utf-8");
            latestCommittedWriteSeq = Math.max(latestCommittedWriteSeq, seq);
          } catch {}
        }
      } finally {
        diskWriteInFlight = false;
        if (pendingDiskSerialized !== null) {
          flushDiskWriteQueue();
        }
      }
    })();
  }

  let backgroundReconcileTimer: ReturnType<typeof setTimeout> | null = null;
  function scheduleBackgroundReconcile() {
    if (backgroundReconcileTimer) clearTimeout(backgroundReconcileTimer);
    backgroundReconcileTimer = setTimeout(() => {
      backgroundReconcileTimer = null;
      try {
        reconcileNetworkStore();
        invalidateSyncResponseCache();
        pendingDiskSerialized = JSON.stringify(networkStore);
        flushDiskWriteQueue();
      } catch (err) {
        console.warn("[NetworkStore] Background reconcile failed:", err);
      }
    }, 1500);
  }

  function persistNetworkStore(syncImmediate = false, options?: { skipReconcile?: boolean }) {
    try {
      applyStoreSanitization({ skipReconcile: options?.skipReconcile });
      networkStore.updatedAt = new Date().toISOString();
      invalidateSyncResponseCache();
      const serialized = JSON.stringify(networkStore);

      if (syncImmediate) {
        if (!fs.existsSync(networkDataDir)) {
          fs.mkdirSync(networkDataDir, { recursive: true });
        }
        const seq = ++diskWriteSeq;
        const tmpFile = makeTmpStoreFile(seq);
        try {
          fs.writeFileSync(tmpFile, serialized, "utf-8");
          fs.renameSync(tmpFile, networkStoreFile);
          latestCommittedWriteSeq = Math.max(latestCommittedWriteSeq, seq);
          pendingDiskSerialized = null;
        } catch (syncErr) {
          try {
            if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
          } catch {}
          throw syncErr;
        }
      } else {
        // Non-blocking atomic coalesced disk write so Express event loop stays instant
        pendingDiskSerialized = serialized;
        flushDiskWriteQueue();
        if (options?.skipReconcile) {
          scheduleBackgroundReconcile();
        }
      }
    } catch (err) {
      console.warn("[NetworkStore] Failed persistNetworkStore:", err);
    }

    try {
      const io = getSocketIOServer();
      if (io) {
        io.emit("network:state-updated", {
          updatedAt: networkStore.updatedAt,
          tombstonesCount: (networkStore.tombstones || []).length,
        });
      }
    } catch {}
  }

  // Defer heavy disk persistence & backup snapshot sanitization until after port 3000 is listening
  // so dev server startup is instant and never blocks the Express event loop.
  setTimeout(() => {
    persistNetworkStore();
    void (async () => {
      try {
        const markerPath = path.join(backupsDir, ".sanitized_v1");
        if (fs.existsSync(markerPath)) return;
        const dirExists = await fs.promises.access(backupsDir).then(() => true).catch(() => false);
        if (!dirExists) return;
        const bkpFiles = (await fs.promises.readdir(backupsDir)).filter((f) => f.endsWith(".json"));
        for (const bf of bkpFiles) {
          await new Promise<void>((resolve) => setImmediate(resolve));
          try {
            const bfPath = path.join(backupsDir, bf);
            const raw = await fs.promises.readFile(bfPath, "utf-8");
            const parsed = JSON.parse(raw);
            if (parsed && parsed.store && typeof parsed.store === "object") {
              parsed.store = normalizeStoreObject(parsed.store);
              await fs.promises.writeFile(bfPath, JSON.stringify(parsed), "utf-8");
            }
          } catch {}
        }
        await fs.promises.writeFile(markerPath, new Date().toISOString(), "utf-8").catch(() => {});
      } catch {}
    })();
  }, 4000);

  // ============================================================================
  // BACKUP ENGINE & DATA PRESERVATION VAULT (DAILY SNAPSHOTS & 1-CLICK RESTORE)
  // ============================================================================
  if (!fs.existsSync(backupsDir)) {
    fs.mkdirSync(backupsDir, { recursive: true });
  }

  interface BackupSnapshotMeta {
    id: string;
    filename: string;
    timestamp: string;
    isoDate: string;
    label: string;
    actor: string;
    stats: {
      schools: number;
      directors: number;
      teachers: number;
      students: number;
      applications: number;
      efectividade: number;
      totalRecords: number;
    };
    sizeBytes: number;
  }

  function createBackupSnapshot(label: string = "manual", actor: string = "sistema"): BackupSnapshotMeta | null {
    try {
      if (!fs.existsSync(backupsDir)) {
        fs.mkdirSync(backupsDir, { recursive: true });
      }
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const dateSlug = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
      const cleanLabel = label.replace(/[^a-zA-Z0-9-_]/g, '_');
      const filename = `sigre-backup_${dateSlug}_${cleanLabel}.json`;
      const filePath = path.join(backupsDir, filename);

      const stats = {
        schools: (networkStore.schools || []).length,
        directors: (networkStore.directors || []).length,
        teachers: (networkStore.teachers || []).length,
        students: (networkStore.students || []).length,
        staff: (networkStore.staff || []).length,
        applications: (networkStore.applications || []).length,
        efectividade: (networkStore.efectividade || []).length,
        declaracaoServico: (networkStore.declaracaoServico || []).length,
        guiasFerias: (networkStore.guiasFerias || []).length,
        guiasColocacao: (networkStore.guiasColocacao || []).length,
        quickRequests: (networkStore.quickRequests || []).length,
        totalRecords:
          (networkStore.schools || []).length +
          (networkStore.directors || []).length +
          (networkStore.teachers || []).length +
          (networkStore.students || []).length +
          (networkStore.staff || []).length +
          (networkStore.efectividade || []).length +
          (networkStore.declaracaoServico || []).length +
          (networkStore.guiasFerias || []).length +
          (networkStore.guiasColocacao || []).length +
          (networkStore.quickRequests || []).length,
      };

      const payload = {
        meta: {
          id: `bkp_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          filename,
          timestamp: now.toISOString(),
          label,
          actor,
          stats,
        },
        store: {
          schools: networkStore.schools || [],
          directors: networkStore.directors || [],
          teachers: networkStore.teachers || [],
          students: networkStore.students || [],
          staff: networkStore.staff || [],
          applications: networkStore.applications || [],
          efectividade: networkStore.efectividade || [],
          declaracaoServico: networkStore.declaracaoServico || [],
          guiasFerias: networkStore.guiasFerias || [],
          guiasColocacao: networkStore.guiasColocacao || [],
          miniPautas: networkStore.miniPautas || [],
          rooms: networkStore.rooms || [],
          turmas: networkStore.turmas || [],
          classes: networkStore.classes || [],
          quickRequests: networkStore.quickRequests || [],
          updatedAt: networkStore.updatedAt,
        },
      };

      const content = JSON.stringify(payload);
      if (label === "diario-automatico") {
        void fs.promises.writeFile(filePath, content, "utf-8").catch(() => {});
      } else {
        fs.writeFileSync(filePath, content, "utf-8");
      }

      return {
        id: payload.meta.id,
        filename,
        timestamp: payload.meta.timestamp,
        isoDate: now.toLocaleDateString("pt-PT"),
        label,
        actor,
        stats,
        sizeBytes: Buffer.byteLength(content, "utf-8"),
      };
    } catch (err) {
      console.error("[Backup] Failed to create snapshot:", err);
      return null;
    }
  }

  function listBackupSnapshots(): BackupSnapshotMeta[] {
    try {
      if (!fs.existsSync(backupsDir)) return [];
      const files = fs.readdirSync(backupsDir).filter((f) => f.endsWith(".json"));
      const list: BackupSnapshotMeta[] = [];

      for (const file of files) {
        try {
          const fullPath = path.join(backupsDir, file);
          const stat = fs.statSync(fullPath);
          const raw = fs.readFileSync(fullPath, "utf-8");
          const parsed = JSON.parse(raw);
          if (parsed && parsed.meta) {
            list.push({
              id: parsed.meta.id || file,
              filename: file,
              timestamp: parsed.meta.timestamp || stat.mtime.toISOString(),
              isoDate: new Date(parsed.meta.timestamp || stat.mtime).toLocaleString("pt-PT"),
              label: parsed.meta.label || "Snapshot",
              actor: parsed.meta.actor || "sistema",
              stats: parsed.meta.stats || {
                schools: parsed.store?.schools?.length || 0,
                directors: parsed.store?.directors?.length || 0,
                teachers: parsed.store?.teachers?.length || 0,
                students: parsed.store?.students?.length || 0,
                applications: parsed.store?.applications?.length || 0,
                efectividade: parsed.store?.efectividade?.length || 0,
                totalRecords:
                  (parsed.store?.schools?.length || 0) +
                  (parsed.store?.teachers?.length || 0) +
                  (parsed.store?.students?.length || 0) +
                  (parsed.store?.efectividade?.length || 0),
              },
              sizeBytes: stat.size,
            });
          }
        } catch (e) {
          console.warn("[Backup] Could not parse backup file:", file, e);
        }
      }

      return list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    } catch (err) {
      console.error("[Backup] Failed to list backups:", err);
      return [];
    }
  }

  async function checkDailyBackup() {
    try {
      await fs.promises.mkdir(backupsDir, { recursive: true });
      const todayPrefix = `sigre-backup_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`;
      const files = await fs.promises.readdir(backupsDir);
      const existsToday = files.some((f) => f.startsWith(todayPrefix));
      if (!existsToday) {
        createBackupSnapshot("diario-automatico", "sistema");
      }
    } catch (e) {
      console.warn("[Backup] checkDailyBackup error:", e);
    }
  }
  setTimeout(() => {
    void checkDailyBackup();
  }, 6000);

  function isPlaceholderSchoolValue(value: unknown): boolean {
    const low = String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
    return (
      !low ||
      low === "escola oficial" ||
      low === "unidade escolar" ||
      low === "unidade escolar municipal" ||
      low === "escola municipal" ||
      low === "nao atribuida" ||
      low === "n/a" ||
      low === "sem escola"
    );
  }

  function upsertByKey(
    list: any[],
    incomingItems: any[],
    getKey: (item: any) => string,
    preferIncoming: boolean = false,
    getAliases?: (item: any) => string[]
  ): any[] {
    const map = new Map<string, any>();
    const aliasToKey = new Map<string, string>();
    const registerAliases = (key: string, rec: any) => {
      if (!getAliases || !rec) return;
      for (const rawAlias of getAliases(rec)) {
        const a = String(rawAlias || "").trim().toLowerCase();
        if (a) aliasToKey.set(a, key);
      }
    };
    list.forEach((item) => {
      const k = getKey(item);
      if (k) {
        map.set(k, item);
        registerAliases(k, item);
      }
    });
    incomingItems.forEach((item) => {
      if (!item) return;
      const rawK = getKey(item);
      let matchedKey = rawK && map.has(rawK) ? rawK : "";
      if (!matchedKey && getAliases) {
        for (const rawAlias of getAliases(item)) {
          const a = String(rawAlias || "").trim().toLowerCase();
          if (a && aliasToKey.has(a)) {
            const candidateKey = aliasToKey.get(a)!;
            if (map.has(candidateKey)) {
              matchedKey = candidateKey;
              break;
            }
          }
        }
      }
      const k = matchedKey || rawK;
      if (k) {
        const existing = map.get(k);
        if (existing) {
          const parseServerTs = (rec: any): number => {
            const directMax = Math.max(
              Number(rec?._cargoUpdatedAt || 0),
              Number(rec?._assignmentsUpdatedAt || 0),
              Number(rec?._scheduleUpdatedAt || 0),
              Number(rec?._updatedAt || 0),
              Number(rec?.registrationData?._assignmentsUpdatedAt || 0),
              Number(rec?.registrationData?._scheduleUpdatedAt || 0),
              Number(rec?.registrationData?._updatedAt || 0)
            );
            if (Number.isFinite(directMax) && directMax > 0) return directMax;
            const raw = String(
              rec?.updatedAt ||
                rec?.atualizadoEm ||
                rec?.actualizadoEm ||
                rec?.registrationData?.updatedAt ||
                rec?.registrationData?.atualizadoEm ||
                rec?.registrationData?.actualizadoEm ||
                ""
            ).trim();
            if (!raw) return 0;
            const parsed = Date.parse(raw);
            if (Number.isFinite(parsed) && parsed > 0) return parsed;
            const m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
            if (m) {
              const dt = new Date(
                parseInt(m[3], 10),
                parseInt(m[2], 10) - 1,
                parseInt(m[1], 10),
                m[4] ? parseInt(m[4], 10) : 0,
                m[5] ? parseInt(m[5], 10) : 0,
                m[6] ? parseInt(m[6], 10) : 0
              ).getTime();
              if (Number.isFinite(dt) && dt > 0) return dt;
            }
            return 0;
          };
          const existingTs = parseServerTs(existing);
          const incomingTs = parseServerTs(item);
          const isIncomingOlder = preferIncoming
            ? false
            : existingTs > 0 && (incomingTs === 0 || incomingTs < existingTs);
          const merged = isIncomingOlder ? { ...item, ...existing } : { ...existing, ...item };
          if (
            !isIncomingOlder &&
            existing.registrationData &&
            typeof existing.registrationData === "object" &&
            item.registrationData &&
            typeof item.registrationData === "object"
          ) {
            merged.registrationData = {
              ...existing.registrationData,
              ...item.registrationData,
            };
          }
          const resolvedTs = preferIncoming
            ? Math.max(existingTs + 1000, incomingTs, Date.now())
            : Math.max(existingTs, incomingTs);
          if (resolvedTs > 0) {
            const resolvedIso = new Date(resolvedTs).toISOString();
            merged._updatedAt = resolvedTs;
            if (preferIncoming || !merged.updatedAt) {
              merged.updatedAt = resolvedIso;
            }
            if (preferIncoming && merged.registrationData && typeof merged.registrationData === "object") {
              merged.registrationData = {
                ...merged.registrationData,
                _updatedAt: resolvedTs,
                updatedAt: resolvedIso,
                atualizadoEm: resolvedIso,
              };
            }
          }
          const maxCargoTs = Math.max(Number(existing?._cargoUpdatedAt || 0), Number(item?._cargoUpdatedAt || 0));
          if (maxCargoTs > 0) {
            merged._cargoUpdatedAt = maxCargoTs;
          }

          // Enforce mutually exclusive scope fields so moving between DME and school never leaves stale properties
          if (merged.scope === "administracao" || merged.type === "membro_dme" || (merged.role === "admin" && merged.scope !== "escola")) {
            merged.scope = "administracao";
            merged.schoolRole = undefined;
            merged.schoolId = undefined;
          } else if (merged.scope === "escola") {
            merged.adminRole = undefined;
            merged.adminStaffRole = undefined;
          }
          if (merged.cargoTitle) {
            merged.roleTitle = merged.cargoTitle;
          }

          // Never allow a placeholder or empty school name/id from a shallow mirror to overwrite a real school attribution
          // UNLESS the newer record explicitly switched scope to 'administracao'
          const existingSchoolName =
            existing.schoolName || existing.nomeEscola || existing.escola || existing.registrationData?.nomeEscola || existing.registrationData?.escola || "";
          const incomingSchoolName =
            item.schoolName || item.nomeEscola || item.escola || item.registrationData?.nomeEscola || item.registrationData?.escola || "";
          const existingSchoolId =
            existing.schoolId || existing.escolaId || existing.registrationData?.schoolId || existing.registrationData?.escolaId || "";
          const incomingSchoolId =
            item.schoolId || item.escolaId || item.registrationData?.schoolId || item.registrationData?.escolaId || "";

          if (merged.scope !== "administracao") {
            if (!isPlaceholderSchoolValue(existingSchoolName) && isPlaceholderSchoolValue(incomingSchoolName)) {
              if ("schoolName" in merged || existing.schoolName) merged.schoolName = existingSchoolName;
              if ("nomeEscola" in merged || existing.nomeEscola) merged.nomeEscola = existingSchoolName;
              if ("escola" in merged || existing.escola) merged.escola = existingSchoolName;
              if (merged.registrationData && typeof merged.registrationData === "object") {
                merged.registrationData = {
                  ...merged.registrationData,
                  escola: existingSchoolName,
                  nomeEscola: existingSchoolName,
                };
              }
            }
            if (!isPlaceholderSchoolValue(existingSchoolId) && isPlaceholderSchoolValue(incomingSchoolId)) {
              merged.schoolId = existingSchoolId;
              if ("escolaId" in merged || existing.escolaId) merged.escolaId = existingSchoolId;
              if (merged.registrationData && typeof merged.registrationData === "object") {
                merged.registrationData = {
                  ...merged.registrationData,
                  schoolId: existingSchoolId,
                  escolaId: existingSchoolId,
                };
              }
            }
          }

          const getUpsertAsgTs = (rec: any, fallbackTs: number): number => {
            if (!rec || typeof rec !== "object") return 0;
            const directAsgTs = Math.max(
              Number(rec._assignmentsUpdatedAt || 0),
              Number(rec.registrationData?._assignmentsUpdatedAt || 0)
            );
            if (directAsgTs > 0) return directAsgTs;
            const hasAssigned =
              (Array.isArray(rec.assignedTurmas) && rec.assignedTurmas.length > 0) ||
              (Array.isArray(rec.registrationData?.assignedTurmas) && rec.registrationData.assignedTurmas.length > 0);
            return hasAssigned ? Math.max(fallbackTs, 1) : 0;
          };
          const existingAsgTs = getUpsertAsgTs(existing, existingTs);
          const incomingAsgTs = getUpsertAsgTs(item, incomingTs);
          const existingExplicitClear = existing._clearAssignments === true && existingAsgTs > 0;
          const incomingExplicitClear = item._clearAssignments === true && incomingAsgTs > 0;

          if (incomingAsgTs > existingAsgTs && (Array.isArray(item.assignedTurmas) || incomingExplicitClear)) {
            merged.assignedTurmas = incomingExplicitClear ? [] : item.assignedTurmas ?? [];
            merged._clearAssignments = merged.assignedTurmas.length === 0;
            merged._assignmentsUpdatedAt = incomingAsgTs;
          } else if (existingAsgTs > incomingAsgTs && (Array.isArray(existing.assignedTurmas) || existingExplicitClear)) {
            merged.assignedTurmas = existingExplicitClear ? [] : existing.assignedTurmas ?? [];
            merged._clearAssignments = merged.assignedTurmas.length === 0;
            merged._assignmentsUpdatedAt = existingAsgTs;
          } else if (incomingExplicitClear && incomingAsgTs >= existingAsgTs) {
            merged.assignedTurmas = [];
            merged._clearAssignments = true;
            merged._assignmentsUpdatedAt = incomingAsgTs;
          } else if (Array.isArray(item.assignedTurmas) && item.assignedTurmas.length > 0) {
            merged.assignedTurmas = item.assignedTurmas;
            merged._clearAssignments = false;
            if (incomingAsgTs > 0) merged._assignmentsUpdatedAt = incomingAsgTs;
          } else if (Array.isArray(existing.assignedTurmas) && existing.assignedTurmas.length > 0 && !incomingExplicitClear) {
            merged.assignedTurmas = existing.assignedTurmas;
            merged._clearAssignments = false;
            if (existingAsgTs > 0) merged._assignmentsUpdatedAt = existingAsgTs;
          }
          if (Array.isArray(merged.assignedTurmas)) {
            const firstMergedAsg = merged.assignedTurmas[0];
            if (firstMergedAsg) {
              merged.gradeClass = firstMergedAsg.gradeClass || merged.gradeClass;
              merged.turma = firstMergedAsg.turma || merged.turma;
              merged.room = firstMergedAsg.room || merged.room;
              merged.subject = firstMergedAsg.subject || merged.subject;
            } else if (merged._clearAssignments) {
              merged.gradeClass = "Sem turma atribuída";
              merged.turma = "---";
              merged.room = "A definir";
            }
          }
          const getUpsertSchedTs = (rec: any): number => {
            if (!rec || typeof rec !== "object") return 0;
            const directSchedTs = Math.max(
              Number(rec._scheduleUpdatedAt || 0),
              Number(rec.registrationData?._scheduleUpdatedAt || 0)
            );
            return Number.isFinite(directSchedTs) && directSchedTs > 0 ? directSchedTs : 0;
          };
          const existingSchedTs = getUpsertSchedTs(existing);
          const incomingSchedTs = getUpsertSchedTs(item);
          const existingSchedArr = Array.isArray(existing.schedule)
            ? existing.schedule
            : Array.isArray(existing.registrationData?.schedule)
              ? existing.registrationData.schedule
              : undefined;
          const incomingSchedArr = Array.isArray(item.schedule)
            ? item.schedule
            : Array.isArray(item.registrationData?.schedule)
              ? item.registrationData.schedule
              : undefined;
          let resolvedSchedArr: any[] | undefined;
          let resolvedSchedTs = Math.max(existingSchedTs, incomingSchedTs);
          if (incomingSchedTs > existingSchedTs && incomingSchedArr !== undefined) {
            resolvedSchedArr = incomingSchedArr;
            resolvedSchedTs = incomingSchedTs;
          } else if (existingSchedTs > incomingSchedTs && existingSchedArr !== undefined) {
            resolvedSchedArr = existingSchedArr;
            resolvedSchedTs = existingSchedTs;
          } else if (preferIncoming && incomingSchedArr !== undefined) {
            resolvedSchedArr = incomingSchedArr;
          } else if (Array.isArray(incomingSchedArr) && incomingSchedArr.length > 0) {
            resolvedSchedArr = incomingSchedArr;
          } else if (Array.isArray(existingSchedArr) && existingSchedArr.length > 0) {
            resolvedSchedArr = existingSchedArr;
          } else if (incomingSchedArr !== undefined || existingSchedArr !== undefined) {
            resolvedSchedArr = incomingSchedArr ?? existingSchedArr;
          }
          if (resolvedSchedArr !== undefined) {
            merged.schedule = resolvedSchedArr;
          }
          if (resolvedSchedTs > 0) {
            merged._scheduleUpdatedAt = resolvedSchedTs;
          }

          if (existing.registrationData && item.registrationData && typeof existing.registrationData === "object" && typeof item.registrationData === "object") {
            const primaryReg = isIncomingOlder ? existing.registrationData : item.registrationData;
            const secondaryReg = isIncomingOlder ? item.registrationData : existing.registrationData;
            merged.registrationData = {
              ...secondaryReg,
              ...primaryReg,
              ...(Array.isArray(merged.assignedTurmas) ? { assignedTurmas: merged.assignedTurmas, _clearAssignments: merged.assignedTurmas.length === 0 } : {}),
              ...(merged._assignmentsUpdatedAt ? { _assignmentsUpdatedAt: merged._assignmentsUpdatedAt } : {}),
              ...(resolvedSchedArr !== undefined ? { schedule: resolvedSchedArr } : {}),
              ...(resolvedSchedTs > 0 ? { _scheduleUpdatedAt: resolvedSchedTs } : {}),
            };
          }

          // Only apply application approval promotion when working with application/user statuses (never overwrite roster 'Ativo'/'Inativo'!)
          const isRosterStatus =
            existing.status === "Ativo" ||
            existing.status === "Inativo" ||
            item.status === "Ativo" ||
            item.status === "Inativo";
          if (!isRosterStatus) {
            if (incomingTs > existingTs && (item.status === "rejeitado" || item.status === "aprovado" || item.status === "ativo" || item.status === "pendente")) {
              merged.status = item.status;
              merged.approvedAt = item.status === "rejeitado" ? "" : (item.approvedAt || existing.approvedAt);
              merged.approvedBy = item.approvedBy || existing.approvedBy;
              merged.rejectionReason = item.status === "rejeitado" ? (item.rejectionReason || existing.rejectionReason || "") : "";
              merged.complementaryData = item.complementaryData || existing.complementaryData;
            } else if (existingTs > incomingTs && (existing.status === "rejeitado" || existing.status === "aprovado" || existing.status === "ativo" || existing.status === "pendente")) {
              merged.status = existing.status;
              merged.approvedAt = existing.status === "rejeitado" ? "" : (existing.approvedAt || item.approvedAt);
              merged.approvedBy = existing.approvedBy || item.approvedBy;
              merged.rejectionReason = existing.status === "rejeitado" ? (existing.rejectionReason || item.rejectionReason || "") : "";
              merged.complementaryData = existing.complementaryData || item.complementaryData;
            } else {
              const existingApproved = existing.status === "aprovado" || Boolean(existing.approvedAt);
              const incomingApproved = item.status === "aprovado" || Boolean(item.approvedAt);
              if (existingApproved || incomingApproved) {
                merged.status = "aprovado";
                merged.approvedAt = item.approvedAt || existing.approvedAt;
                merged.approvedBy = item.approvedBy || existing.approvedBy;
                merged.complementaryData = item.complementaryData || existing.complementaryData;
              } else if (existing.status === "ativo" && item.status === "pendente") {
                merged.status = "ativo";
                merged.approvedAt = existing.approvedAt || item.approvedAt;
                merged.approvedBy = existing.approvedBy || item.approvedBy;
              } else if (existing.status === "rejeitado" && item.status === "pendente") {
                merged.status = "rejeitado";
                merged.rejectionReason = existing.rejectionReason || item.rejectionReason;
              }
            }
          } else {
            if (incomingTs > existingTs && (item.status === "Ativo" || item.status === "Inativo")) {
              merged.status = item.status;
            } else if (existingTs > incomingTs && (existing.status === "Ativo" || existing.status === "Inativo")) {
              merged.status = existing.status;
            } else {
              merged.status =
                item.status === "Inativo" && incomingTs >= existingTs
                  ? "Inativo"
                  : existing.status === "Inativo" && item.status !== "Ativo"
                    ? "Inativo"
                    : "Ativo";
            }
          }
          map.set(k, merged);
          registerAliases(k, merged);
        } else {
          map.set(k, item);
          registerAliases(k, item);
        }
      }
    });
    return Array.from(map.values());
  }

  function createRateLimiter(options: { windowMs: number; maxRequests: number; message: string; map: Map<string, RateRecord> }) {
    return (req: express.Request, res: express.Response, next: express.NextFunction) => {
      const clientIp = getClientIp(req);
      const now = Date.now();
      const record = options.map.get(clientIp);

      if (!record || now - record.firstRequestTime > options.windowMs) {
        options.map.set(clientIp, { count: 1, firstRequestTime: now });
        res.setHeader("X-RateLimit-Limit", options.maxRequests);
        res.setHeader("X-RateLimit-Remaining", options.maxRequests - 1);
        res.setHeader("X-RateLimit-Reset", Math.ceil((now + options.windowMs) / 1000));
        return next();
      }

      record.count++;
      const remaining = Math.max(0, options.maxRequests - record.count);
      const resetTimeSeconds = Math.ceil((record.firstRequestTime + options.windowMs) / 1000);

      res.setHeader("X-RateLimit-Limit", options.maxRequests);
      res.setHeader("X-RateLimit-Remaining", remaining);
      res.setHeader("X-RateLimit-Reset", resetTimeSeconds);

      if (record.count > options.maxRequests) {
        const retryAfterSec = Math.ceil((record.firstRequestTime + options.windowMs - now) / 1000);
        res.setHeader("Retry-After", retryAfterSec);
        return res.status(429).json({
          error: "LIMITS_EXCEEDED",
          message: options.message,
          retryAfterSeconds: retryAfterSec,
          status: 429,
        });
      }

      next();
    };
  }

  // Periodic cleanup of expired rate-limit entries to keep memory flat across hundreds of concurrent users
  setInterval(() => {
    const cutoff = Date.now() - 2 * 60 * 1000;
    for (const [k, v] of apiRateMap.entries()) {
      if (v.firstRequestTime < cutoff) apiRateMap.delete(k);
    }
    for (const [k, v] of sensitiveRateMap.entries()) {
      if (v.firstRequestTime < cutoff) sensitiveRateMap.delete(k);
    }
  }, 2 * 60 * 1000).unref();

  // Rate Limiter 1: Standard API (25,000 req / minute per IP for 500+ active users behind shared school/carrier NAT IPs)
  const standardApiLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 25000,
    message: "Limite de requisições excedido. Por favor aguarde 60 segundos.",
    map: apiRateMap,
  });

  // Rate Limiter 2: Sensitive Operations (2,500 req / minute per IP) - Meetings, Logins, Audit writes
  const sensitiveApiLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 2500,
    message: "Limite de operações sensíveis atingido para o seu endereço de rede. Aguarde alguns segundos.",
    map: sensitiveRateMap,
  });

  // Apply standard rate limiting and CSRF/cross-origin mutation protection to all /api/ endpoints
  app.use("/api", standardApiLimiter);
  app.use("/api", (req, res, next) => {
    const method = req.method.toUpperCase();
    if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
      return next();
    }
    const clientToken = String(req.headers["x-sigre-client-request"] || "").trim();
    const requestedWith = String(req.headers["x-requested-with"] || "").trim();
    const hasSessionHeader = Boolean(
      String(req.headers["x-sigre-session"] || "").trim() ||
        String(req.headers["authorization"] || "").trim()
    );
    const hasCustomCsrfHeader =
      clientToken === "sigre-quessua-2026" || Boolean(requestedWith) || hasSessionHeader;
    const secFetchSite = String(req.headers["sec-fetch-site"] || "").toLowerCase();
    const origin = String(req.headers["origin"] || "").trim();
    const host = String(req.headers["host"] || "").trim().toLowerCase();
    const forwardedHostRaw = String(req.headers["x-forwarded-host"] || "").split(",")[0].trim().toLowerCase();
    const contentType = String(req.headers["content-type"] || "").toLowerCase();

    let originHost = "";
    let originHostname = "";
    if (origin) {
      try {
        const parsed = new URL(origin);
        originHost = parsed.host.toLowerCase();
        originHostname = parsed.hostname.toLowerCase();
      } catch {
        return res.status(403).json({
          success: false,
          error: "Operação bloqueada: origem inválida.",
        });
      }
    }

    const isTrustedOrigin =
      !origin ||
      (Boolean(host) && originHost === host) ||
      (Boolean(forwardedHostRaw) && originHost === forwardedHostRaw) ||
      originHostname === "localhost" ||
      originHostname === "127.0.0.1" ||
      originHostname.endsWith(".run.app") ||
      originHostname.endsWith(".usercontent.goog") ||
      originHostname === "ai.studio" ||
      originHostname.endsWith(".ai.studio") ||
      originHostname === "sigredmedoquessua.com" ||
      originHostname.endsWith(".sigredmedoquessua.com") ||
      originHostname === "sigre-7b309.web.app" ||
      originHostname === "sigre-7b309.firebaseapp.com";

    // Block untrusted external origins unconditionally
    if (origin && !isTrustedOrigin) {
      return res.status(403).json({
        success: false,
        error: "Operação bloqueada: origem externa não autorizada.",
      });
    }

    // In embedded preview iframes (e.g. AI Studio), browsers send Sec-Fetch-Site: cross-site even for
    // same-origin app API calls. Allow only when an explicit trusted origin is present AND the request
    // carries a non-simple anti-CSRF signal (custom header, session/auth header, or application/json).
    const isNonSimpleJson = contentType.includes("application/json");
    if (
      secFetchSite === "cross-site" &&
      (!origin || !isTrustedOrigin || (!hasCustomCsrfHeader && !isNonSimpleJson))
    ) {
      return res.status(403).json({
        success: false,
        error: "Operação bloqueada: requisição cross-site não autorizada.",
      });
    }

    // Require either custom anti-CSRF header, JSON content-type, or same-origin fetch metadata
    if (
      !hasCustomCsrfHeader &&
      secFetchSite !== "same-origin" &&
      !contentType.includes("application/json")
    ) {
      return res.status(403).json({
        success: false,
        error: "Acesso negado: cabeçalho de integridade institucional ausente.",
      });
    }
    next();
  });

  const isValidEntityId = (rawId: unknown): boolean => {
    const id = String(rawId || "").trim();
    return id.length > 0 && id.length <= 128 && /^[a-zA-Z0-9_.\-]+$/.test(id) && !id.includes("..");
  };

  const timingSafeEqualStr = (a: string, b: string): boolean => {
    const bufA = Buffer.from(a, "utf8");
    const bufB = Buffer.from(b, "utf8");
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  };

  const verifyAdminRestoreCode = (submittedCode: string): { ok: boolean; misconfigured?: boolean } => {
    const configured = String(process.env.SIGRE_ADMIN_RESTORE_CODE || "").trim();
    if (!configured) {
      return { ok: false, misconfigured: true };
    }
    const cleanSubmitted = String(submittedCode || "").trim();
    if (!cleanSubmitted) return { ok: false };
    return { ok: timingSafeEqualStr(cleanSubmitted, configured) };
  };

  const FIREBASE_PROJECT_ID_SERVER = String(
    process.env.VITE_FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECT_ID || "sigre-7b309"
  ).trim();
  const VERIFIED_ADMIN_EMAILS = new Set([
    "dmedoquessua@gmail.com",
  ]);
  const FIREBASE_JWKS_URL =
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

  let cachedFirebaseJwks: { keys: Record<string, any>; expiresAt: number } | null = null;

  const fetchFirebasePublicKeys = async (): Promise<Record<string, any>> => {
    if (cachedFirebaseJwks && cachedFirebaseJwks.expiresAt > Date.now()) {
      return cachedFirebaseJwks.keys;
    }
    const resp = await fetch(FIREBASE_JWKS_URL);
    if (!resp.ok) {
      throw new Error(`Falha ao obter chaves públicas do Firebase Auth (${resp.status}).`);
    }
    const body = (await resp.json()) as { keys?: Array<Record<string, any>> };
    const map: Record<string, any> = {};
    for (const jwk of body.keys || []) {
      if (jwk.kid) map[String(jwk.kid)] = jwk;
    }
    const cacheControl = String(resp.headers.get("cache-control") || "");
    const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
    const ttlMs = maxAgeMatch ? Math.min(Number(maxAgeMatch[1]) * 1000, 6 * 3600_000) : 3600_000;
    cachedFirebaseJwks = { keys: map, expiresAt: Date.now() + Math.max(ttlMs, 300_000) };
    return map;
  };

  interface VerifiedFirebaseIdentity {
    uid: string;
    email: string;
    emailVerified: boolean;
    role: string;
  }

  const resolveServerRoleForIdentity = (email: string, uid: string): string => {
    const cleanEmail = email.trim().toLowerCase();
    if (cleanEmail && VERIFIED_ADMIN_EMAILS.has(cleanEmail)) return "admin";
    const matchedUser = (networkStore.users || []).find(
      (u: any) =>
        (uid && (String(u?.userId || "") === uid || String(u?.authUid || "") === uid || String(u?.id || "") === uid)) ||
        (cleanEmail && String(u?.email || "").trim().toLowerCase() === cleanEmail)
    );
    if (matchedUser?.role) {
      const r = String(matchedUser.role).trim().toLowerCase();
      if (r === "admin" || r === "super_admin" || r === "administrador") return "admin";
      if (r === "diretor" || r === "director" || r === "diretor_geral") return "diretor";
      if (r === "professor" || r === "docente") return "professor";
      return r;
    }
    const isDirector = (networkStore.directors || []).some(
      (d: any) => cleanEmail && (String(d?.email || "").trim().toLowerCase() === cleanEmail || String(d?.emailPessoal || "").trim().toLowerCase() === cleanEmail)
    );
    if (isDirector) return "diretor";
    const isTeacher = (networkStore.teachers || []).some(
      (t: any) => cleanEmail && String(t?.email || "").trim().toLowerCase() === cleanEmail
    );
    if (isTeacher) return "professor";
    return "visitante";
  };

  const verifyFirebaseIdToken = async (token: string): Promise<VerifiedFirebaseIdentity> => {
    const parts = token.split(".");
    if (parts.length !== 3) {
      throw new Error("Token JWT malformado.");
    }
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf8"));
    const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    if (header.alg !== "RS256" || !header.kid) {
      throw new Error("Algoritmo ou identificador de chave JWT inválido.");
    }
    const jwks = await fetchFirebasePublicKeys();
    const jwk = jwks[String(header.kid)];
    if (!jwk) {
      throw new Error("Chave pública JWT não reconhecida.");
    }
    const publicKey = crypto.createPublicKey({ key: jwk, format: "jwk" });
    const signedData = Buffer.from(`${headerB64}.${payloadB64}`, "utf8");
    const signature = Buffer.from(sigB64, "base64url");
    const validSig = crypto.verify("RSA-SHA256", signedData, publicKey, signature);
    if (!validSig) {
      throw new Error("Assinatura JWT inválida.");
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const expectedIss = `https://securetoken.google.com/${FIREBASE_PROJECT_ID_SERVER}`;
    if (payload.iss !== expectedIss || payload.aud !== FIREBASE_PROJECT_ID_SERVER) {
      throw new Error("Emissor ou audiência JWT inválidos.");
    }
    if (typeof payload.exp !== "number" || payload.exp <= nowSec) {
      throw new Error("Sessão JWT expirada.");
    }
    if (typeof payload.iat !== "number" || payload.iat > nowSec + 300) {
      throw new Error("Data de emissão JWT inválida.");
    }
    if (typeof payload.sub !== "string" || payload.sub.length === 0) {
      throw new Error("Identificador de utilizador JWT ausente.");
    }
    const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
    const emailVerified = Boolean(payload.email_verified);
    const role = email && emailVerified && VERIFIED_ADMIN_EMAILS.has(email)
      ? "admin"
      : resolveServerRoleForIdentity(email, payload.sub);
    return { uid: payload.sub, email, emailVerified, role };
  };

  const isStrictAuthRequired = (): boolean =>
    process.env.SIGRE_STRICT_AUTH === "true" || process.env.NODE_ENV === "production";

  const authenticatePrivilegedRequest = async (
    req: express.Request,
    res: express.Response,
    label: string
  ): Promise<{ ok: true; actorEmail: string; actorRole: string; verified: boolean } | { ok: false }> => {
    const authHeader = String(req.headers["authorization"] || "").trim();
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    const hasSigreToken = Boolean(
      String(req.headers["x-sigre-session"] || "").trim() ||
      String(req.headers.cookie || "").includes("sigre_session=")
    );

    if (hasSigreToken) {
      const sigreResolved = await resolveSigreSessionOrFirebaseActor(req, {
        getNetworkStore: () => networkStore,
        verifyFirebaseIdToken,
      });
      if (sigreResolved.ok) {
        const actorRole = sigreResolved.actor.role;
        if (actorRole !== "admin" && actorRole !== "diretor") {
          res.status(403).json({
            success: false,
            error: `Acesso negado: o perfil verificado (${actorRole}) não tem permissão para ${label}.`,
          });
          return { ok: false };
        }
        return {
          ok: true,
          actorEmail: sigreResolved.actor.email || sigreResolved.actor.uid,
          actorRole,
          verified: true,
        };
      }
    }

    if (bearerMatch && bearerMatch[1]) {
      try {
        const identity = await verifyFirebaseIdToken(bearerMatch[1].trim());
        if (identity.role !== "admin" && identity.role !== "diretor") {
          res.status(403).json({
            success: false,
            error: `Acesso negado: o perfil verificado (${identity.role}) não tem permissão para ${label}.`,
          });
          return { ok: false };
        }
        return { ok: true, actorEmail: identity.email || identity.uid, actorRole: identity.role, verified: true };
      } catch (err: any) {
        res.status(401).json({
          success: false,
          error: `Sessão inválida ou expirada (${err?.message || "token JWT rejeitado"}). Inicie sessão novamente.`,
        });
        return { ok: false };
      }
    }

    if (isStrictAuthRequired()) {
      res.status(401).json({
        success: false,
        error: `Autenticação obrigatória (token Firebase Auth em falta) para ${label}.`,
      });
      return { ok: false };
    }

    // Fallback apenas para desenvolvimento local quando SIGRE_STRICT_AUTH != 'true'
    const clientToken = String(req.headers["x-sigre-client-request"] || "");
    const secFetchSite = String(req.headers["sec-fetch-site"] || "").toLowerCase();
    const actorRole = String(req.headers["x-sigre-actor-role"] || "").trim().toLowerCase();
    if (clientToken !== "sigre-quessua-2026" && secFetchSite !== "same-origin") {
      res.status(403).json({
        success: false,
        error: `Acesso negado: ${label} requer origem institucional verificada ou token autenticado.`,
      });
      return { ok: false };
    }
    if (actorRole && actorRole !== "admin" && actorRole !== "diretor") {
      res.status(403).json({
        success: false,
        error: `Acesso negado: o perfil actual não tem permissão para ${label}.`,
      });
      return { ok: false };
    }
    return {
      ok: true,
      actorEmail: String(req.headers["x-admin-email"] || req.body?.adminEmail || req.body?.actorEmail || "dev-local"),
      actorRole: actorRole || "admin",
      verified: false,
    };
  };

  const resolveActorSubRoles = (
    actorEmail: string,
    actorRole: string,
    req: express.Request
  ): {
    adminRole?: string;
    schoolRole?: string;
    isMasterAdmin: boolean;
    hasKnownSubRole: boolean;
  } => {
    const emailLow = String(actorEmail || "").trim().toLowerCase();
    if (emailLow === "dmedoquessua@gmail.com") {
      return {
        adminRole: "diretor_municipal",
        schoolRole: undefined,
        isMasterAdmin: true,
        hasKnownSubRole: true,
      };
    }
    const matchedUser =
      emailLow && emailLow !== "dev-local"
        ? (networkStore.users || []).find(
            (u: any) => String(u?.email || "").trim().toLowerCase() === emailLow
          )
        : undefined;
    const headerAdminRole = String(req.headers["x-sigre-actor-admin-role"] || "").trim().toLowerCase();
    const headerSchoolRole = String(req.headers["x-sigre-actor-school-role"] || "").trim().toLowerCase();

    const adminRole = String(
      matchedUser?.adminRole || matchedUser?.adminStaffRole || headerAdminRole || ""
    )
      .trim()
      .toLowerCase() || undefined;
    const schoolRole = String(matchedUser?.schoolRole || headerSchoolRole || "")
      .trim()
      .toLowerCase() || undefined;
    const roleNorm = String(matchedUser?.role || actorRole || "").trim().toLowerCase();
    const isMasterAdmin =
      roleNorm === "admin" &&
      (adminRole === "diretor_municipal" || adminRole === "admin_sistema");
    const hasKnownSubRole = Boolean(matchedUser || adminRole || schoolRole);
    return { adminRole, schoolRole, isMasterAdmin, hasKnownSubRole };
  };

  const requirePrivilegedAdminAction = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    void authenticatePrivilegedRequest(req, res, "esta operação administrativa").then((authResult) => {
      if (!authResult.ok) return;
      const sub = resolveActorSubRoles(authResult.actorEmail, authResult.actorRole, req);
      (req as any).sigreAuth = { ...authResult, ...sub };
      auditLogsStore.push({
        id: `priv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        action: `PRIVILEGED_${req.method.toUpperCase()}`,
        severity: "WARNING",
        actorId: authResult.actorEmail,
        actorRole: authResult.actorRole,
        details: `Operação administrativa executada em ${req.path} (jwt=${authResult.verified ? "verificado" : "dev-fallback"})`,
        timestamp: new Date().toISOString(),
        ipAddress: getClientIp(req),
      });
      if (auditLogsStore.length > 500) auditLogsStore.shift();
      next();
    });
  };

  const requirePrivilegedReadAction = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    void authenticatePrivilegedRequest(req, res, "consultar estes registos").then((authResult) => {
      if (!authResult.ok) return;
      (req as any).sigreAuth = authResult;
      next();
    });
  };

  // Request context for automatic page & duration enrichment in audit logs
  app.use((req, _res, next) => {
    const rawPage = String(req.headers["x-sigre-page"] || "").trim().substring(0, 80) || undefined;
    const rawDur = req.headers["x-sigre-duration-sec"];
    const parsedDur = rawDur !== undefined ? Number(rawDur) : NaN;
    auditRequestContextStorage.run(
      {
        page: rawPage,
        durationSeconds: Number.isFinite(parsedDur) && parsedDur >= 0 ? Math.min(86400, Math.round(parsedDur)) : undefined,
        ipAddress: getClientIp(req),
      },
      next
    );
  });

  // API routes FIRST
  app.get("/api/health", (req, res) => {
    res.setHeader("Cache-Control", CACHE_CONTROL.PUBLIC_HEALTH);
    res.json({
      status: "ok",
      timestamp: new Date().toISOString(),
      security: {
        rateLimiterActive: true,
        rlsPolicy: "least-privilege",
        ssdHeadersEnabled: true,
      },
    });
  });

  // ============================================================================
  // NETWORK REGISTRY API (SCHOOLS, DIRECTORS, TEACHERS, STUDENTS, APPLICATIONS)
  // Supports optional ?collections=col1,col2 filtering to avoid 2MB full downloads
  // ============================================================================
  const NETWORK_STATE_ALLOWLIST = new Set([
    "schools",
    "directors",
    "teachers",
    "students",
    "staff",
    "dmeStaff",
    "applications",
    "efectividade",
    "declaracaoServico",
    "guiasFerias",
    "guiasColocacao",
    "fichasAvaliacao",
    "cadastroDocente",
    "miniPautas",
    "rooms",
    "turmas",
    "classes",
    "users",
    "quickRequests",
    "announcements",
    "studentAttendance",
    "teacherAttendance",
    "attendanceNotes",
    "chatChannels",
    "chatMessages",
    "kvStore",
    "tombstones",
  ]);

  app.get("/api/network/state", (req, res) => {
    res.setHeader("Cache-Control", CACHE_CONTROL.PRIVATE_NO_STORE);
    const rawFilter = String(req.query.collections || req.query.keys || "").trim();
    if (!rawFilter) {
      return res.json({
        success: true,
        ...networkStore,
      });
    }

    const requested = rawFilter
      .split(",")
      .map((s) => s.trim())
      .filter((s) => NETWORK_STATE_ALLOWLIST.has(s));

    if (requested.length === 0) {
      return res.status(400).json({
        success: false,
        error: "Nenhuma colecção válida indicada no filtro.",
      });
    }

    const partial: Record<string, any> = {
      success: true,
      filtered: true,
      updatedAt: networkStore.updatedAt,
    };
    for (const key of requested) {
      partial[key] = (networkStore as Record<string, any>)[key];
    }
    return res.json(partial);
  });

  app.get("/api/network/schools", (req, res) => {
    res.setHeader("Cache-Control", CACHE_CONTROL.PRIVATE_NO_STORE);
    res.json({
      success: true,
      schools: networkStore.schools,
      data: networkStore.schools,
      updatedAt: networkStore.updatedAt,
    });
  });

  // Safe alias for legacy callers (prevents SPA HTML fallback from triggering static-only mode)
  app.get("/api/schools", (req, res) => {
    res.setHeader("Cache-Control", CACHE_CONTROL.PRIVATE_NO_STORE);
    res.json({
      success: true,
      data: networkStore.schools,
      schools: networkStore.schools,
      updatedAt: networkStore.updatedAt,
    });
  });

  // ============================================================================
  // SCHOOL STRUCTURE API (REAL ROOMS & LOGICAL TURMAS — PERSISTED TO DISK)
  // ============================================================================
  app.get("/api/structure/rooms-turmas", (req, res) => {
    res.setHeader("Cache-Control", CACHE_CONTROL.PRIVATE_NO_STORE);
    const schoolIdFilter = String(req.query.schoolId || "").trim().toLowerCase();
    const schoolNameFilter = normalizeAscii(req.query.schoolName || "");

    const matchesSchool = (item: any) => {
      if (!schoolIdFilter && !schoolNameFilter) return true;
      const itemId = String(item?.schoolId || "").trim().toLowerCase();
      if (schoolIdFilter && itemId && itemId === schoolIdFilter) return true;
      const itemName = normalizeAscii(item?.schoolName || "");
      if (schoolNameFilter && itemName && itemName === schoolNameFilter) return true;
      return false;
    };

    const roomsList = (Array.isArray(networkStore.rooms) ? networkStore.rooms : []).filter(matchesSchool);
    const turmasList = (Array.isArray(networkStore.turmas) ? networkStore.turmas : []).filter(matchesSchool);

    res.json({
      success: true,
      rooms: roomsList,
      turmas: turmasList,
      updatedAt: networkStore.updatedAt,
    });
  });

  app.post("/api/structure/rooms", (req, res) => {
    const { room, rooms } = req.body || {};
    const incoming: any[] = [];
    if (room && typeof room === "object") incoming.push(room);
    if (Array.isArray(rooms)) incoming.push(...rooms);

    const validIncoming = incoming.filter(
      (r) =>
        r &&
        typeof r === "object" &&
        isValidEntityId(r.id) &&
        String(r.nome || r.name || r.numero || "").trim().length > 0 &&
        String(r.nome || r.name || r.numero || "").trim().length <= 200
    );
    if (validIncoming.length === 0) {
      return res.status(400).json({ success: false, error: "Dados de sala inválidos ou incompletos." });
    }

    if (!Array.isArray(networkStore.rooms)) {
      networkStore.rooms = [];
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const byId = new Map<string, any>();
    for (const existing of networkStore.rooms) {
      const key = String(existing?.id || "").trim().toLowerCase();
      if (key) byId.set(key, existing);
    }

    const isExplicitRoomEdit = Boolean(room && !Array.isArray(rooms));
    for (const item of validIncoming) {
      const key = String(item.id).trim().toLowerCase();
      const prev = byId.get(key);
      const prevTs = Number(prev?._updatedAt || 0);
      const incomingTs = isExplicitRoomEdit
        ? Math.max(nowMs, Number(item._updatedAt || 0), prevTs + 1)
        : Number(item._updatedAt || nowMs);
      if (!prev || isExplicitRoomEdit || incomingTs >= prevTs) {
        byId.set(key, {
          ...(prev || {}),
          ...item,
          updatedAt: isExplicitRoomEdit ? nowIso : (item.updatedAt || nowIso),
          _updatedAt: incomingTs,
        });
      }
    }

    networkStore.rooms = Array.from(byId.values());
    networkStore.updatedAt = nowIso;
    persistNetworkStore(isExplicitRoomEdit);

    res.json({
      success: true,
      room: room || validIncoming[0],
      roomsCount: networkStore.rooms.length,
      updatedAt: networkStore.updatedAt,
    });
  });

  app.post("/api/structure/turmas", (req, res) => {
    const { turma, turmas } = req.body || {};
    const incoming: any[] = [];
    if (turma && typeof turma === "object") incoming.push(turma);
    if (Array.isArray(turmas)) incoming.push(...turmas);

    const validIncoming = incoming.filter(
      (t) =>
        t &&
        typeof t === "object" &&
        isValidEntityId(t.id) &&
        String(t.classe || "").trim().length > 0 &&
        String(t.classe || "").trim().length <= 120 &&
        String(t.designacao || t.nome || "").trim().length > 0 &&
        String(t.designacao || t.nome || "").trim().length <= 80
    );
    if (validIncoming.length === 0) {
      return res.status(400).json({ success: false, error: "Dados de turma inválidos ou incompletos." });
    }

    if (!Array.isArray(networkStore.turmas)) {
      networkStore.turmas = [];
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const byId = new Map<string, any>();
    for (const existing of networkStore.turmas) {
      const key = String(existing?.id || "").trim().toLowerCase();
      if (key) byId.set(key, existing);
    }

    const isExplicitTurmaEdit = Boolean(turma && !Array.isArray(turmas));
    for (const item of validIncoming) {
      const key = String(item.id).trim().toLowerCase();
      const prev = byId.get(key);
      const prevTs = Number(prev?._updatedAt || 0);
      const incomingTs = isExplicitTurmaEdit
        ? Math.max(nowMs, Number(item._updatedAt || 0), prevTs + 1)
        : Number(item._updatedAt || nowMs);
      if (!prev || isExplicitTurmaEdit || incomingTs >= prevTs) {
        byId.set(key, {
          ...(prev || {}),
          ...item,
          updatedAt: isExplicitTurmaEdit ? nowIso : (item.updatedAt || nowIso),
          _updatedAt: incomingTs,
        });
      }
    }

    networkStore.turmas = Array.from(byId.values());
    networkStore.updatedAt = nowIso;
    persistNetworkStore(isExplicitTurmaEdit);

    res.json({
      success: true,
      turma: turma || validIncoming[0],
      turmasCount: networkStore.turmas.length,
      updatedAt: networkStore.updatedAt,
    });
  });

  const canDeleteMunicipalData = (auth: any): boolean => {
    if (!auth) return true;
    if (!auth.hasKnownSubRole) return auth.actorRole === "admin";
    if (auth.actorRole === "admin") return Boolean(auth.isMasterAdmin);
    return false;
  };

  const canDeleteTurmaByAuth = (auth: any): boolean => {
    if (!auth) return true;
    if (!auth.hasKnownSubRole) return auth.actorRole === "admin" || auth.actorRole === "diretor";
    if (auth.actorRole === "admin") {
      return Boolean(auth.isMasterAdmin);
    }
    if (auth.actorRole === "diretor") {
      return auth.schoolRole === "diretor_geral";
    }
    return false;
  };

  const requireMasterAdminDelete = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const auth = (req as any).sigreAuth;
    if (!canDeleteMunicipalData(auth)) {
      return res.status(403).json({
        success: false,
        error: "Apenas o Director Municipal ou Administrador Geral do Sistema pode eliminar estes registos.",
      });
    }
    next();
  };

  app.delete("/api/structure/turmas/:id", sensitiveApiLimiter, requirePrivilegedAdminAction, (req, res) => {
    const auth = (req as any).sigreAuth;
    if (!canDeleteTurmaByAuth(auth)) {
      return res.status(403).json({
        success: false,
        error: "O seu cargo não tem permissão para apagar turmas.",
      });
    }
    const rawId = String(req.params.id || "").trim();
    if (!rawId || rawId.length > 180 || rawId.includes("..")) {
      return res.status(400).json({ success: false, error: "ID de turma inválido." });
    }
    const targetId = rawId.toLowerCase();
    const qClasse = String(req.query.classe || "").trim();
    const qTurmaName = String(req.query.turmaName || "").trim();
    const qSchoolId = String(req.query.schoolId || "").trim().toLowerCase();
    const qSchoolName = normalizeAscii(String(req.query.schoolName || "").trim());
    const unlinkStudents = String(req.query.unlinkStudents || "") === "1";

    const normCls = (v: any) =>
      normalizeAscii(String(v || "")).replace(/[.\sºª°_-]+/g, "");
    const normTurma = (v: any) =>
      normalizeAscii(String(v || "").replace(/^turma\s+/i, "")).replace(/[.\s_-]+/g, "");

    if (!Array.isArray(networkStore.turmas)) {
      networkStore.turmas = [];
    }

    const existing = networkStore.turmas.find(
      (t: any) => String(t?.id || "").trim().toLowerCase() === targetId
    );

    const effClasse = qClasse || String(existing?.classe || "");
    const effTurmaName = qTurmaName || String(existing?.nome || existing?.designacao || "");
    const effSchoolId = qSchoolId || String(existing?.schoolId || existing?.school_id || "").trim().toLowerCase();
    const effSchoolName = qSchoolName || normalizeAscii(String(existing?.schoolName || existing?.school_name || ""));
    const targetClsKey = normCls(effClasse);
    const targetTurmaKey = normTurma(effTurmaName);

    const matchesTurmaSchool = (rec: any) => {
      if (!effSchoolId && !effSchoolName) return true;
      const rId = String(rec?.schoolId || rec?.school_id || "").trim().toLowerCase();
      const rName = normalizeAscii(String(rec?.schoolName || rec?.school_name || rec?.escola || ""));
      if (effSchoolId && rId && effSchoolId === rId) return true;
      if (effSchoolName && rName && effSchoolName === rName) return true;
      return !rId && !rName;
    };

    const beforeCount = networkStore.turmas.length;
    networkStore.turmas = networkStore.turmas.filter(
      (t: any) => String(t?.id || "").trim().toLowerCase() !== targetId
    );
    const deletedFromTurmas = beforeCount - networkStore.turmas.length;

    // Register tombstone so the deleted turma never resurrects from sync
    addServerTombstone(`turmas:${targetId}`, `turmas::${targetId}`, targetId);

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    // Clean up reference in networkStore.classes (turmas & turmasDetails)
    if (Array.isArray(networkStore.classes) && targetClsKey && targetTurmaKey) {
      networkStore.classes = networkStore.classes.map((cls: any) => {
        if (!cls || typeof cls !== "object") return cls;
        if (!matchesTurmaSchool(cls)) return cls;
        if (normCls(cls.name || cls.classe) !== targetClsKey) return cls;
        const nextTurmas = Array.isArray(cls.turmas)
          ? cls.turmas.filter((tn: any) => normTurma(tn) !== targetTurmaKey)
          : cls.turmas;
        const nextDetails = Array.isArray(cls.turmasDetails)
          ? cls.turmasDetails.filter((td: any) => normTurma(td?.name || td?.turma) !== targetTurmaKey)
          : cls.turmasDetails;
        const changed =
          (Array.isArray(cls.turmas) && nextTurmas.length !== cls.turmas.length) ||
          (Array.isArray(cls.turmasDetails) && nextDetails.length !== cls.turmasDetails.length);
        if (!changed) return cls;
        return {
          ...cls,
          turmas: nextTurmas,
          turmasDetails: nextDetails,
          updatedAt: nowIso,
          _updatedAt: nowMs,
        };
      });
    }

    // Unassign deleted turma from teachers (never delete teachers)
    let affectedTeachers = 0;
    if (Array.isArray(networkStore.teachers) && targetClsKey && targetTurmaKey) {
      networkStore.teachers = networkStore.teachers.map((t: any) => {
        if (!t || typeof t !== "object") return t;
        if (!matchesTurmaSchool(t)) return t;
        const rawList = Array.isArray(t.assignedTurmas) ? t.assignedTurmas : null;
        if (!rawList || rawList.length === 0) return t;
        const filtered = rawList.filter((a: any) => {
          const sameCls = normCls(a?.gradeClass || a?.classe) === targetClsKey;
          const sameTm = normTurma(a?.turma) === targetTurmaKey;
          return !(sameCls && sameTm);
        });
        if (filtered.length === rawList.length) return t;
        affectedTeachers += 1;
        return {
          ...t,
          assignedTurmas: filtered,
          updatedAt: nowIso,
          _updatedAt: Math.max(nowMs, Number(t._updatedAt || 0) + 1),
        };
      });
    }

    // Unlink students safely when confirmed (never delete students)
    let affectedStudents = 0;
    if (unlinkStudents && Array.isArray(networkStore.students)) {
      networkStore.students = networkStore.students.map((st: any) => {
        if (!st || typeof st !== "object") return st;
        const stTurmaId = String(st.turmaId || st.turma_id || st.registrationData?.turmaId || "")
          .trim()
          .toLowerCase();
        const byId = Boolean(stTurmaId && stTurmaId === targetId);
        const byName = Boolean(
          targetClsKey &&
            targetTurmaKey &&
            matchesTurmaSchool(st) &&
            normCls(st.classe || st.classeEtapaModulo) === targetClsKey &&
            normTurma(st.turma) === targetTurmaKey
        );
        if (!byId && !byName) return st;
        affectedStudents += 1;
        return {
          ...st,
          turmaId: "",
          turma: "Sem turma",
          registrationData: st.registrationData
            ? { ...st.registrationData, turmaId: "", turma: "Sem turma" }
            : st.registrationData,
          updatedAt: nowIso,
          _updatedAt: Math.max(nowMs, Number(st._updatedAt || 0) + 1),
        };
      });
    }

    networkStore.updatedAt = nowIso;
    persistNetworkStore(true);

    res.json({
      success: true,
      deletedId: rawId,
      removedRecords: deletedFromTurmas,
      affectedTeachers,
      affectedStudents,
      turmasCount: networkStore.turmas.length,
      updatedAt: networkStore.updatedAt,
    });
  });

  app.post("/api/network/schools", (req, res) => {
    const actorEmailHeader = String(req.headers["x-admin-email"] || req.headers["x-sigre-actor-email"] || "").trim();
    const actorRoleHeader = String(req.headers["x-sigre-actor-role"] || "").trim().toLowerCase();
    const actorAdminRoleHeader = String(req.headers["x-sigre-actor-admin-role"] || "").trim().toLowerCase();
    if (actorEmailHeader || actorRoleHeader || actorAdminRoleHeader) {
      const sub = resolveActorSubRoles(actorEmailHeader, actorRoleHeader || "admin", req);
      const effectiveRole = actorRoleHeader || "admin";
      const restrictedAdminRoles = new Set([
        "inspetor_escolar",
        "tecnico_estatistica",
        "tecnico_recursos_humanos",
      ]);
      if (effectiveRole === "admin" && sub.adminRole && restrictedAdminRoles.has(sub.adminRole)) {
        return res.status(403).json({
          success: false,
          error: "O seu cargo da DME não tem permissão para criar ou editar escolas.",
        });
      }
      if (effectiveRole === "diretor" && sub.schoolRole && sub.schoolRole !== "diretor_geral") {
        return res.status(403).json({
          success: false,
          error: "O seu cargo escolar não tem permissão para alterar dados da unidade escolar.",
        });
      }
    }
    const { school, schools } = req.body || {};
    const incoming: any[] = [];
    if (school && typeof school === "object") incoming.push(school);
    if (Array.isArray(schools)) incoming.push(...schools);

    const validIncoming = incoming.filter(
      (sc) =>
        sc &&
        (sc.name || sc.nomeOficial) &&
        !isEliminatedSchoolOrRecord(sc) &&
        !isPlaceholderSchoolName(sc.name || sc.nomeOficial) &&
        !isRetiredDuplicateOrPlaceholderSchoolId(sc.id)
    );

    if (validIncoming.length > 0) {
      validIncoming.forEach((sc) => {
        removeServerTombstone("schools", sc.id, sc.name, sc.nomeOficial, sc.codigoSIGE);
      });
      const nextList: any[] = [...(networkStore.schools || [])];
      for (const sc of validIncoming) {
        const sId = String(sc.id || "").trim().toLowerCase();
        const sCode = normalizeAscii(sc.codigoSIGE || sc.registrationData?.codigoSIGE || "");
        let idx = sId
          ? nextList.findIndex((ex) => String(ex?.id || "").trim().toLowerCase() === sId)
          : -1;
        if (idx < 0) {
          idx = nextList.findIndex((ex) => {
            if (areSameCanonicalSchool(ex, sc)) return true;
            const eCode = normalizeAscii(ex?.codigoSIGE || ex?.registrationData?.codigoSIGE || "");
            if (sCode && eCode && sCode !== "sige-102012" && sCode === eCode) return true;
            return false;
          });
        }
        const isExplicitSingle = Boolean(school && sc === school);
        const nowTs = Date.now();
        const nowIso = new Date(nowTs).toISOString();
        if (idx >= 0) {
          const prev = nextList[idx];
          const prevTs = Number(prev?._updatedAt || Date.parse(prev?.updatedAt || "") || 0);
          const nextTs = Number(sc?._updatedAt || Date.parse(sc?.updatedAt || "") || 0);
          const primary = isExplicitSingle || nextTs >= prevTs ? sc : prev;
          const secondary = isExplicitSingle || nextTs >= prevTs ? prev : sc;
          const resolvedId = String(prev?.id || "").startsWith("sch-179") ? prev.id : (primary.id || secondary.id);
          const finalTs = isExplicitSingle ? Math.max(nowTs, nextTs, prevTs + 1) : Math.max(nextTs, prevTs, nowTs);
          nextList[idx] = {
            ...secondary,
            ...primary,
            id: resolvedId,
            name: primary.name || primary.nomeOficial || secondary.name,
            registrationData: primary.registrationData
              ? { ...primary.registrationData, id: resolvedId, nomeOficial: primary.name || primary.nomeOficial || primary.registrationData.nomeOficial }
              : secondary.registrationData,
            _updatedAt: finalTs,
            updatedAt: isExplicitSingle ? nowIso : (primary.updatedAt || secondary.updatedAt || nowIso),
          };
        } else {
          nextList.push({
            ...sc,
            name: sc.name || sc.nomeOficial,
            _updatedAt: Number(sc._updatedAt || nowTs),
            updatedAt: sc.updatedAt || nowIso,
          });
        }
      }
      networkStore.schools = deduplicateSchoolsCanonical(nextList);
      // Cascade canonical schoolId/schoolName to all linked collections on rename/edit
      reconcileNetworkStore();
      persistNetworkStore(Boolean(school && !Array.isArray(schools)));
    }

    res.json({
      success: true,
      schools: networkStore.schools,
      updatedAt: networkStore.updatedAt,
    });
  });

  app.delete("/api/network/schools/:id", sensitiveApiLimiter, requirePrivilegedAdminAction, requireMasterAdminDelete, (req, res) => {
    const rawId = String(req.params.id || "").trim();
    if (!rawId || rawId.length > 160 || rawId.includes("..")) {
      return res.status(400).json({ success: false, error: "ID de escola inválido." });
    }
    const targetId = rawId.toLowerCase();
    const targetName = String(req.query.name || "").trim().slice(0, 200).toLowerCase();

    addServerTombstone(
      targetId ? `schools:${targetId}` : null,
      targetId ? `schools::${targetId}` : null,
      targetId || null,
      targetName ? `schools:${targetName}` : null,
      targetName ? `schools::${targetName}` : null,
      targetName || null
    );

    networkStore.schools = networkStore.schools.filter((sc) => {
      const sId = String(sc?.id || "").trim().toLowerCase();
      const sName = String(sc?.name || sc?.nomeOficial || "").trim().toLowerCase();
      if (targetId && sId === targetId) return false;
      if (targetName && sName === targetName) return false;
      return true;
    });
    persistNetworkStore();

    res.json({
      success: true,
      schools: networkStore.schools,
      tombstones: networkStore.tombstones,
      updatedAt: networkStore.updatedAt,
    });
  });

  app.get("/api/network/applications", (_req, res) => {
    res.json({
      success: true,
      applications: networkStore.applications || [],
      count: (networkStore.applications || []).length,
      updatedAt: networkStore.updatedAt,
    });
  });

  const canonicalizeAndPromoteApplications = (incomingList: any[]) => {
    if (!Array.isArray(incomingList) || incomingList.length === 0) return;
    const normalizedIncoming = incomingList.map((appItem) => {
      const cleanBi = String(appItem.biNumber || "").trim().replace(/\s+/g, "").toUpperCase();
      // Preserve authentic timestamp: NEVER stamp Date.now() onto unmodified bulk seed items lacking _updatedAt!
      const rawTs = Math.max(
        Number(appItem._cargoUpdatedAt || 0),
        Number(appItem._updatedAt || 0),
        Date.parse(String(appItem.updatedAt || "")) || 0
      );
      return {
        ...appItem,
        ...(cleanBi ? { biNumber: cleanBi } : {}),
        targetApproverRole: "admin",
        targetApproverEmail: "dmedoquessua@gmail.com",
        approverDirectorName: "Director Municipal da Educação (dmedoquessua@gmail.com)",
        ...(rawTs > 0 ? { _updatedAt: rawTs } : {}),
      };
    });

    const mergedRaw = upsertByKey(
      networkStore.applications,
      normalizedIncoming,
      (appItem) => String(appItem.id || appItem.userId || appItem.email || "").trim().toLowerCase()
    );

    const canonicalApps: any[] = [];
    for (const candidate of mergedRaw) {
      if (!candidate) continue;
      const cId = String(candidate.id || "").trim().toLowerCase();
      const cUid = String(candidate.userId || "").trim().toLowerCase();
      const cBase = stripEntityIdPrefix(candidate.userId || candidate.id);
      const cBi = String(candidate.biNumber || "").trim().replace(/\s+/g, "").toUpperCase();
      const cEmail = String(candidate.email || "").trim().toLowerCase();
      const isGeneric = isGenericPlaceholderEmail(cEmail);
      const idx = canonicalApps.findIndex((ex) => {
        const eId = String(ex.id || "").trim().toLowerCase();
        const eUid = String(ex.userId || "").trim().toLowerCase();
        const eBase = stripEntityIdPrefix(ex.userId || ex.id);
        const eBi = String(ex.biNumber || "").trim().replace(/\s+/g, "").toUpperCase();
        const eEmail = String(ex.email || "").trim().toLowerCase();
        if (cId && eId && cId === eId) return true;
        if (cUid && eUid && cUid === eUid) return true;
        if (cBase && eBase && cBase === eBase) return true;
        if (cBi && eBi && cBi.length >= 5 && cBi === eBi) return true;
        if (!isGeneric && !isGenericPlaceholderEmail(eEmail) && cEmail === eEmail) return true;
        return false;
      });
      if (idx >= 0) {
        const prev = canonicalApps[idx];
        const prevTs = Math.max(Number(prev._cargoUpdatedAt || 0), Number(prev._updatedAt || 0), Date.parse(prev.updatedAt || "") || 0);
        const candTs = Math.max(Number(candidate._cargoUpdatedAt || 0), Number(candidate._updatedAt || 0), Date.parse(candidate.updatedAt || "") || 0);
        let finalStatus: "pendente" | "aprovado" | "rejeitado";
        if (candTs > prevTs && (candidate.status === "aprovado" || candidate.status === "rejeitado" || candidate.status === "pendente")) {
          finalStatus = candidate.status;
        } else if (prevTs > candTs && (prev.status === "aprovado" || prev.status === "rejeitado" || prev.status === "pendente")) {
          finalStatus = prev.status;
        } else {
          const isApproved = prev.status === "aprovado" || candidate.status === "aprovado" || Boolean(prev.approvedAt) || Boolean(candidate.approvedAt);
          const isRejected = !isApproved && (prev.status === "rejeitado" || candidate.status === "rejeitado");
          finalStatus = isApproved ? "aprovado" : isRejected ? "rejeitado" : "pendente";
        }
        const preferCand =
          candTs > prevTs ||
          (candTs === prevTs && candidate.status === finalStatus && prev.status !== finalStatus);
        const primary = preferCand ? candidate : prev;
        const secondary = preferCand ? prev : candidate;
        const mergedScope = primary.scope === "administracao" || primary.type === "membro_dme" ? "administracao" : "escola";
        canonicalApps[idx] = {
          ...secondary,
          ...primary,
          id: prev.id || candidate.id,
          userId: prev.userId || candidate.userId,
          email: !isGenericPlaceholderEmail(primary.email) ? primary.email : (!isGenericPlaceholderEmail(secondary.email) ? secondary.email : primary.email || secondary.email),
          biNumber: primary.biNumber || secondary.biNumber,
          scope: mergedScope,
          adminRole: mergedScope === "administracao" ? (primary.adminRole || secondary.adminRole) : undefined,
          schoolRole: mergedScope === "escola" ? (primary.schoolRole || secondary.schoolRole) : undefined,
          schoolId: mergedScope === "escola" ? (primary.schoolId || secondary.schoolId) : undefined,
          status: finalStatus,
          approvedAt: finalStatus === "rejeitado" ? "" : (primary.approvedAt || secondary.approvedAt),
          approvedBy: primary.approvedBy || secondary.approvedBy,
          rejectionReason: finalStatus === "rejeitado" ? (primary.rejectionReason || secondary.rejectionReason || "") : "",
          complementaryData: primary.complementaryData || secondary.complementaryData,
          targetApproverRole: "admin",
          targetApproverEmail: "dmedoquessua@gmail.com",
          ...(Math.max(prevTs, candTs) > 0 ? { _updatedAt: Math.max(prevTs, candTs) } : {}),
        };
      } else {
        canonicalApps.push(candidate);
      }
    }
    networkStore.applications = canonicalApps;

    // Synchronize users in networkStore.users with application status and cargo reassignments
    const usersList = Array.isArray(networkStore.users) ? [...networkStore.users] : [];
    let usersMutated = false;

    for (const appItem of networkStore.applications) {
      if (!appItem) continue;
      const isApprovedApp = appItem.status === "aprovado" || Boolean(appItem.approvedAt);
      const isRejectedApp = appItem.status === "rejeitado";
      if (!isApprovedApp && !isRejectedApp) continue;

      const aUid = String(appItem.userId || "").trim().toLowerCase();
      const aId = String(appItem.id || "").trim().toLowerCase();
      const aBase = stripEntityIdPrefix(appItem.userId || appItem.id);
      const aEmail = String(appItem.email || "").trim().toLowerCase();
      const aBi = String(appItem.biNumber || "").trim().replace(/\s+/g, "").toUpperCase();
      const isGeneric = isGenericPlaceholderEmail(aEmail);
      const appTs = Math.max(Number(appItem._cargoUpdatedAt || 0), Number(appItem._updatedAt || 0));
      const isDme = appItem.scope === "administracao" || appItem.type === "membro_dme" || (Boolean(appItem.adminRole) && appItem.scope !== "escola");
      const isProf = !isDme && (appItem.type === "professor" || appItem.schoolRole === "professor");
      const expectedRole = isDme ? "admin" : isProf ? "professor" : "diretor";
      const expectedScope = isDme ? "administracao" : "escola";
      const expectedCargoTitle = appItem.roleRequested || (isDme ? "Técnico DME" : isProf ? "Professor" : "Director Geral");

      let foundIdx = -1;
      for (let i = 0; i < usersList.length; i++) {
        const u = usersList[i];
        if (!u) continue;
        const uId = String(u.id || u.userId || "").trim().toLowerCase();
        const uBase = stripEntityIdPrefix(u.id || u.userId);
        const uEmail = String(u.email || "").trim().toLowerCase();
        const uBi = String(u.biNumber || "").trim().replace(/\s+/g, "").toUpperCase();
        if (
          (aUid && uId === aUid) ||
          (aId && uId === aId) ||
          (aBase && uBase && aBase === uBase) ||
          (!isGeneric && aEmail && uEmail === aEmail) ||
          (aBi && aBi.length >= 5 && uBi === aBi)
        ) {
          foundIdx = i;
          const userTs = Math.max(Number(u._cargoUpdatedAt || 0), Number(u._updatedAt || 0));
          if (isRejectedApp && appTs >= userTs && u.status !== "rejeitado") {
            usersList[i] = {
              ...u,
              status: "rejeitado",
              rejectionReason: appItem.rejectionReason || u.rejectionReason || "",
              _updatedAt: Math.max(appTs, Date.now()),
            };
            usersMutated = true;
          } else if (isApprovedApp) {
            const shouldApplyAppCargo = appTs > 0 && appTs >= userTs;
            const statusChanged = u.status !== "ativo" && !(u.status === "rejeitado" && userTs > appTs);
            const cargoChanged =
              shouldApplyAppCargo &&
              (u.role !== expectedRole ||
                u.scope !== expectedScope ||
                u.cargoTitle !== expectedCargoTitle ||
                (isDme && u.adminRole !== appItem.adminRole) ||
                (!isDme && (u.schoolRole !== appItem.schoolRole || u.schoolName !== appItem.schoolName)));
            if (statusChanged || cargoChanged) {
              usersList[i] = {
                ...u,
                ...(statusChanged ? { status: "ativo" } : {}),
                ...(shouldApplyAppCargo
                  ? {
                      role: expectedRole,
                      scope: expectedScope,
                      adminRole: isDme ? (appItem.adminRole || u.adminRole || "chefe_reparticao") : undefined,
                      adminStaffRole: isDme ? (appItem.adminRole || u.adminRole || "chefe_reparticao") : undefined,
                      schoolRole: isDme ? undefined : (appItem.schoolRole || (isProf ? "professor" : "diretor_geral")),
                      cargoTitle: expectedCargoTitle,
                      roleTitle: expectedCargoTitle,
                      schoolName: isDme
                        ? "Direcção Municipal da Educação de Quêssua"
                        : (appItem.schoolName || u.schoolName || "Unidade Escolar"),
                      schoolId: isDme ? undefined : (appItem.schoolId || u.schoolId),
                      _cargoUpdatedAt: Math.max(appTs, Number(u._cargoUpdatedAt || 0)),
                    }
                  : {}),
                approvedAt: u.approvedAt || appItem.approvedAt,
                approvedBy: u.approvedBy || appItem.approvedBy,
                _updatedAt: Math.max(appTs, userTs, Date.now()),
              };
              usersMutated = true;
            }
          }
        }
      }
      if (isApprovedApp && foundIdx === -1 && aEmail && !isGeneric) {
        const parts = String(appItem.fullName || "").trim().split(/\s+/).filter(Boolean);
        usersList.push({
          id: appItem.userId || appItem.id,
          firstName: parts[0] || "Utilizador",
          lastName: parts.slice(1).join(" "),
          email: aEmail,
          role: expectedRole,
          scope: expectedScope,
          schoolRole: isDme ? undefined : appItem.schoolRole || (isProf ? "professor" : "diretor_geral"),
          adminRole: isDme ? appItem.adminRole || "chefe_reparticao" : undefined,
          cargoTitle: expectedCargoTitle,
          roleTitle: expectedCargoTitle,
          schoolName: appItem.schoolName || (isDme ? "Direcção Municipal da Educação de Quêssua" : "Unidade Escolar"),
          schoolId: isDme ? undefined : appItem.schoolId,
          biNumber: appItem.biNumber,
          phone: appItem.phone,
          passwordVerifier: appItem.passwordVerifier,
          status: "ativo",
          approvedAt: appItem.approvedAt,
          approvedBy: appItem.approvedBy,
          approverTargetRole: "admin",
          approverTargetEmail: "dmedoquessua@gmail.com",
          _updatedAt: Math.max(appTs, Date.now()),
          ...(appTs > 0 ? { _cargoUpdatedAt: appTs } : {}),
        });
        usersMutated = true;
      }

      if (isApprovedApp) {
        // ONLY update school directorName when an approved GENERAL Director (Diretor Geral) arrives.
        // Never let Subdirectores or Secretários overwrite the school's titular Director Geral!
        const appSchoolRole = String(appItem.schoolRole || "").trim().toLowerCase();
        const appRoleReq = String(appItem.roleRequested || "").trim().toLowerCase();
        const appIsSubOrSec =
          appSchoolRole === "subdiretor_pedagogico" ||
          appSchoolRole === "subdiretor_administrativo" ||
          appSchoolRole === "secretario_escolar" ||
          appRoleReq.includes("subdirect") ||
          appRoleReq.includes("subdiret") ||
          appRoleReq.includes("secret");
        const appIsRealGeneralDirector =
          !isDme &&
          (appItem.schoolRole === "diretor_geral" || (appItem.type === "diretor" && !appSchoolRole)) &&
          !appIsSubOrSec;

        if (appIsRealGeneralDirector && appItem.schoolName && appItem.fullName) {
          const normTargetSchool = normalizeAscii(cleanSchoolNameSpaces(appItem.schoolName));
          networkStore.schools = (networkStore.schools || []).map((sc: any) => {
            if (!sc) return sc;
            const scNorm = normalizeAscii(cleanSchoolNameSpaces(sc.name || sc.nomeOficial || ""));
            if ((appItem.schoolId && sc.id === appItem.schoolId) || (normTargetSchool && scNorm === normTargetSchool)) {
              return {
                ...sc,
                directorName: appItem.fullName,
                ...(appItem.email ? { directorEmail: appItem.email } : {}),
                ...(appItem.phone ? { directorPhone: appItem.phone } : {}),
                registrationData: sc.registrationData
                  ? {
                      ...sc.registrationData,
                      director: {
                        ...(sc.registrationData.director || {}),
                        nome: appItem.fullName,
                        ...(appItem.email ? { email: appItem.email } : {}),
                        ...(appItem.phone ? { contacto: appItem.phone, telefone: appItem.phone } : {}),
                      },
                    }
                  : sc.registrationData,
              };
            }
            return sc;
          });
        }
      }
    }
    if (usersMutated) {
      networkStore.users = usersList;
    }
  };

  app.post("/api/network/applications", async (req, res) => {
    const { application, applications, user } = req.body || {};
    if (application && typeof application === "object") {
      const nextStatus = String(application.status || "").trim().toLowerCase();
      const isHomologationTransition =
        nextStatus === "aprovado" ||
        nextStatus === "aprovada" ||
        nextStatus === "rejeitado" ||
        nextStatus === "rejeitada";
      if (isHomologationTransition) {
        const resolvedAuth = await resolveSigreSessionOrFirebaseActor(req, {
          getNetworkStore: () => networkStore,
          verifyFirebaseIdToken,
        });
        if (resolvedAuth.ok && resolvedAuth.actor) {
          if (!resolvedAuth.actor.isDme && !resolvedAuth.actor.isMasterAdmin) {
            return res.status(403).json({
              success: false,
              error: "Apenas o Director Municipal ou Administrador Geral do Sistema pode homologar ou rejeitar candidaturas.",
            });
          }
        } else {
          const actorEmailHeader = String(req.headers["x-admin-email"] || req.headers["x-sigre-actor-email"] || "").trim();
          const actorRoleHeader = String(req.headers["x-sigre-actor-role"] || "").trim().toLowerCase();
          const actorAdminRoleHeader = String(req.headers["x-sigre-actor-admin-role"] || "").trim().toLowerCase();
          if (actorEmailHeader || actorRoleHeader || actorAdminRoleHeader) {
            const sub = resolveActorSubRoles(actorEmailHeader, actorRoleHeader, req);
            if (actorRoleHeader !== "admin" && !sub.isMasterAdmin) {
              return res.status(403).json({
                success: false,
                error: "Apenas o Administrador Municipal pode homologar ou rejeitar candidaturas.",
              });
            }
            if (sub.hasKnownSubRole && !sub.isMasterAdmin) {
              return res.status(403).json({
                success: false,
                error: "Apenas o Director Municipal ou Administrador Geral do Sistema pode homologar ou rejeitar candidaturas.",
              });
            }
          }
        }
      }
    }
    const tombstonesSet = new Set(networkStore.tombstones || []);
    const validIncoming: any[] = [];

    // Explicit single submission (registration, cargo reassignment, or approval/rejection action)
    if (application && typeof application === "object" && !isEliminatedSchoolOrRecord(application)) {
      removeServerTombstone("applications", application.id, application.userId, application.email, application.biNumber);
      removeServerTombstone("users", application.id, application.userId, application.email, application.biNumber);
      if (application.type === "diretor") {
        removeServerTombstone("directors", application.id, application.userId, application.email, application.biNumber);
      } else if (application.type === "professor") {
        removeServerTombstone("teachers", application.id, application.userId, application.email, application.biNumber);
      } else if (application.type === "membro_dme") {
        removeServerTombstone("dme_staff", application.id, application.userId, application.email, application.biNumber);
      } else if (application.type === "funcionario") {
        removeServerTombstone("staff", application.id, application.userId, application.email, application.biNumber);
      }
      validIncoming.push({
        ...application,
        _updatedAt: Number(application._updatedAt || Date.now()),
      });
    }

    // Bulk sync arrays must respect server tombstones so stale tabs never resurrect deleted records
    if (Array.isArray(applications) && applications.length > 0) {
      const sanitizedBulk = sanitizeCollectionList("applications", applications, tombstonesSet);
      validIncoming.push(...sanitizedBulk);
    }

    const beforeAppsSnap = JSON.stringify((networkStore.applications || []).map(({ _updatedAt, ...rest }) => rest));
    const beforeUsersSnap = JSON.stringify((networkStore.users || []).map(({ _updatedAt, ...rest }) => rest));
    let didMutate = false;

    if (validIncoming.length > 0) {
      canonicalizeAndPromoteApplications(validIncoming);
      const afterAppsSnap = JSON.stringify((networkStore.applications || []).map(({ _updatedAt, ...rest }) => rest));
      const afterUsersMidSnap = JSON.stringify((networkStore.users || []).map(({ _updatedAt, ...rest }) => rest));
      if (afterAppsSnap !== beforeAppsSnap || afterUsersMidSnap !== beforeUsersSnap) {
        didMutate = true;
      }
    }

    if (user && typeof user === "object" && !isEliminatedSchoolOrRecord(user)) {
      removeServerTombstone("users", user.id, user.email, user.biNumber);
      const uEmail = String(user.email || "").trim().toLowerCase();
      const uId = String(user.id || "").trim().toLowerCase();
      const uBase = stripEntityIdPrefix(user.id);
      const matchingApp = (networkStore.applications || []).find((a: any) => {
        if (!a) return false;
        const aUid = String(a.userId || a.id || "").trim().toLowerCase();
        const aBase = stripEntityIdPrefix(a.userId || a.id);
        const aEmail = String(a.email || "").trim().toLowerCase();
        return (uId && aUid === uId) || (uBase && aBase && aBase === uBase) || (uEmail && aEmail === uEmail);
      });
      const existingSrvUser = (networkStore.users || []).find(
        (u: any) =>
          u &&
          ((uId && String(u.id || "").trim().toLowerCase() === uId) ||
            (uEmail && String(u.email || "").trim().toLowerCase() === uEmail))
      );
      const userTs = Math.max(Number(user._cargoUpdatedAt || 0), Number(user._updatedAt || 0), Date.now());
      const appTs = Math.max(Number(matchingApp?._cargoUpdatedAt || 0), Number(matchingApp?._updatedAt || 0));
      const srvUserTs = Math.max(Number(existingSrvUser?._cargoUpdatedAt || 0), Number(existingSrvUser?._updatedAt || 0));

      const appIsRejected = matchingApp?.status === "rejeitado" && appTs >= userTs;
      const appIsApproved = Boolean(matchingApp && (matchingApp.status === "aprovado" || matchingApp.approvedAt));
      const userIsNewerRejection = user.status === "rejeitado" && userTs >= srvUserTs;
      const safeStatus = appIsRejected || userIsNewerRejection
        ? "rejeitado"
        : user.status === "ativo" || appIsApproved || existingSrvUser?.status === "ativo"
        ? "ativo"
        : user.status || "pendente";

      networkStore.users = upsertByKey(
        networkStore.users || [],
        [
          {
            ...user,
            status: safeStatus,
            approvedAt: safeStatus === "rejeitado" ? "" : (user.approvedAt || existingSrvUser?.approvedAt || matchingApp?.approvedAt || ""),
            rejectionReason: safeStatus === "rejeitado" ? (user.rejectionReason || matchingApp?.rejectionReason || "") : "",
            approverTargetRole: "admin",
            approverTargetEmail: "dmedoquessua@gmail.com",
            _updatedAt: userTs,
          },
        ],
        (u) => String(u.email || u.id || "").trim().toLowerCase()
      );
      if (safeStatus === "rejeitado") {
        networkStore.teachers = (networkStore.teachers || []).map((t: any) => {
          if (!t) return t;
          const tBase = stripEntityIdPrefix(t.id);
          const tEm = String(t.email || "").trim().toLowerCase();
          if ((uBase && tBase && tBase === uBase) || (uEmail && tEm && tEm === uEmail)) {
            return { ...t, status: "Inativo", rejectionReason: user.rejectionReason || matchingApp?.rejectionReason || "" };
          }
          return t;
        });
      } else if (safeStatus === "ativo") {
        networkStore.teachers = (networkStore.teachers || []).map((t: any) => {
          if (!t) return t;
          const tBase = stripEntityIdPrefix(t.id);
          const tEm = String(t.email || "").trim().toLowerCase();
          if ((uBase && tBase && tBase === uBase) || (uEmail && tEm && tEm === uEmail)) {
            return { ...t, status: "Ativo", rejectionReason: "" };
          }
          return t;
        });
      }
      const afterUsersSnap = JSON.stringify((networkStore.users || []).map(({ _updatedAt, ...rest }) => rest));
      if (afterUsersSnap !== beforeUsersSnap || Boolean(application) || Boolean(user)) {
        didMutate = true;
      }
    }

    if (didMutate || Boolean(application) || Boolean(user)) {
      reconcileNetworkStore();
      persistNetworkStore();
    }

    res.json({
      success: true,
      applications: networkStore.applications,
      schools: networkStore.schools,
      teachers: networkStore.teachers,
      directors: networkStore.directors,
      staff: networkStore.staff,
      dmeStaff: networkStore.dmeStaff,
      users: networkStore.users,
      updatedAt: networkStore.updatedAt,
    });
  });

  // Delete individual application
  app.delete("/api/network/applications/:id", sensitiveApiLimiter, requirePrivilegedAdminAction, requireMasterAdminDelete, (req, res) => {
    const rawId = String(req.params.id || "").trim();
    if (!rawId || rawId.length > 160 || rawId.includes("..")) {
      return res.status(400).json({ success: false, error: "ID de candidatura inválido." });
    }
    const targetId = rawId.toLowerCase();
    const beforeCount = (networkStore.applications || []).length;

    const targetApp = (networkStore.applications || []).find(
      (a) =>
        String(a.id || "").trim().toLowerCase() === targetId ||
        String(a.userId || "").trim().toLowerCase() === targetId ||
        stripEntityIdPrefix(a.id) === stripEntityIdPrefix(targetId)
    );

    const tUserId = targetApp?.userId ? String(targetApp.userId).trim().toLowerCase() : "";
    const tEmail = targetApp?.email ? String(targetApp.email).trim().toLowerCase() : "";
    const tBi = targetApp?.biNumber ? String(targetApp.biNumber).trim().toLowerCase() : "";

    addServerTombstone(
      targetId ? `applications:${targetId}` : null,
      targetId ? `applications::${targetId}` : null,
      targetId || null,
      tUserId ? `applications:${tUserId}` : null,
      tUserId ? `applications::${tUserId}` : null,
      tUserId ? `users:${tUserId}` : null,
      tUserId ? `users::${tUserId}` : null,
      tEmail ? `applications:${tEmail}` : null,
      tEmail ? `applications::${tEmail}` : null,
      tEmail ? `users:${tEmail}` : null,
      tEmail ? `users::${tEmail}` : null,
      tBi ? `applications:${tBi}` : null,
      tBi ? `applications::${tBi}` : null,
      tBi ? `users:${tBi}` : null,
      tBi ? `users::${tBi}` : null
    );

    networkStore.applications = (networkStore.applications || []).filter((a) => {
      const aId = String(a.id || "").trim().toLowerCase();
      const uId = String(a.userId || "").trim().toLowerCase();
      const aEmail = String(a.email || "").trim().toLowerCase();
      const aBi = String(a.biNumber || "").trim().toLowerCase();
      if (aId === targetId || uId === targetId) return false;
      if (tUserId && (aId === tUserId || uId === tUserId)) return false;
      if (tEmail && aEmail === tEmail) return false;
      if (tBi && aBi === tBi) return false;
      return true;
    });

    if (targetApp) {
      networkStore.users = (networkStore.users || []).filter((u) => {
        const uId = String(u.id || "").trim().toLowerCase();
        const uEm = String(u.email || "").trim().toLowerCase();
        const uBi = String(u.biNumber || "").trim().toLowerCase();
        if (tUserId && uId === tUserId) return false;
        if (tEmail && uEm === tEmail) return false;
        if (tBi && uBi === tBi) return false;
        return true;
      });

      if (targetApp.type === "diretor" || targetApp.schoolRole === "diretor_geral") {
        addServerTombstone(
          tUserId ? `directors:${tUserId}` : null,
          targetApp.id ? `directors:${String(targetApp.id).toLowerCase()}` : null,
          tBi ? `directors:${tBi}` : null
        );
        networkStore.directors = (networkStore.directors || []).filter((d) => {
          const dId = stripEntityIdPrefix(d.id);
          const dEm = String(d.email || "").trim().toLowerCase();
          const dBi = String(d.biNif || d.bi || "").trim().toLowerCase();
          if (tUserId && dId === stripEntityIdPrefix(tUserId)) return false;
          if (tEmail && dEm === tEmail) return false;
          if (tBi && dBi === tBi) return false;
          return true;
        });
      } else if (targetApp.type === "membro_dme" || targetApp.scope === "administracao") {
        addServerTombstone(
          tUserId ? `dme_staff:${tUserId}` : null,
          tBi ? `dme_staff:${tBi}` : null
        );
        networkStore.dmeStaff = (networkStore.dmeStaff || []).filter((m) => {
          const mId = stripEntityIdPrefix(m.id);
          const mEm = String(m.email || "").trim().toLowerCase();
          const mBi = String(m.biNumber || "").trim().toLowerCase();
          if (tUserId && mId === stripEntityIdPrefix(tUserId)) return false;
          if (tEmail && mEm === tEmail) return false;
          if (tBi && mBi === tBi) return false;
          return true;
        });
      } else {
        addServerTombstone(
          tUserId ? `teachers:${tUserId}` : null,
          tUserId ? `staff:${tUserId}` : null,
          tBi ? `teachers:${tBi}` : null,
          tBi ? `staff:${tBi}` : null
        );
        networkStore.teachers = (networkStore.teachers || []).filter((t) => {
          const tId = stripEntityIdPrefix(t.id);
          const tEm = String(t.email || "").trim().toLowerCase();
          const tB = String(t.biNif || t.bi || "").trim().toLowerCase();
          if (tUserId && tId === stripEntityIdPrefix(tUserId)) return false;
          if (tEmail && tEm === tEmail) return false;
          if (tBi && tB === tBi) return false;
          return true;
        });
        networkStore.staff = (networkStore.staff || []).filter((st) => {
          const sId = stripEntityIdPrefix(st.id);
          const sEm = String(st.email || "").trim().toLowerCase();
          const sB = String(st.biNif || st.bi || "").trim().toLowerCase();
          if (tUserId && sId === stripEntityIdPrefix(tUserId)) return false;
          if (tEmail && sEm === tEmail) return false;
          if (tBi && sB === tBi) return false;
          return true;
        });
      }
    }

    persistNetworkStore();

    res.json({
      success: true,
      deleted: beforeCount !== (networkStore.applications || []).length,
      applications: networkStore.applications,
      directors: networkStore.directors,
      teachers: networkStore.teachers,
      dmeStaff: networkStore.dmeStaff,
      staff: networkStore.staff,
      users: networkStore.users,
      tombstones: networkStore.tombstones,
      updatedAt: networkStore.updatedAt,
    });
  });

  // Generic entity deletion endpoint across all collections with permanent tombstone registration
  app.delete("/api/network/entity/:collection/:id", sensitiveApiLimiter, requirePrivilegedAdminAction, (req, res) => {
    const auth = (req as any).sigreAuth;
    const rawCol = String(req.params.collection || "").trim();
    if (auth && auth.hasKnownSubRole) {
      const directorAllowedCollections = new Set(["teachers", "students", "turmas"]);
      const allowedByDirector =
        auth.actorRole === "diretor" &&
        auth.schoolRole === "diretor_geral" &&
        directorAllowedCollections.has(rawCol.toLowerCase());
      if (!auth.isMasterAdmin && !allowedByDirector) {
        return res.status(403).json({
          success: false,
          error: "O seu cargo não tem permissão para eliminar registos desta secção.",
        });
      }
    }
    const rawTargetId = String(req.params.id || "").trim();
    const targetId = rawTargetId.toLowerCase();
    const extraKey = String(req.query.key || req.query.name || req.query.bi || "").trim().toLowerCase();

    if (!isValidEntityId(rawTargetId)) {
      return res.status(400).json({ success: false, error: "ID inválido ou obrigatório para eliminação." });
    }

    const colAliasMap: Record<string, { storeKey: keyof NetworkRegistryStore; tombstonePrefix: string }> = {
      schools: { storeKey: "schools", tombstonePrefix: "schools" },
      directors: { storeKey: "directors", tombstonePrefix: "directors" },
      teachers: { storeKey: "teachers", tombstonePrefix: "teachers" },
      students: { storeKey: "students", tombstonePrefix: "students" },
      staff: { storeKey: "staff", tombstonePrefix: "staff" },
      dme_staff: { storeKey: "dmeStaff", tombstonePrefix: "dme_staff" },
      dmeStaff: { storeKey: "dmeStaff", tombstonePrefix: "dme_staff" },
      applications: { storeKey: "applications", tombstonePrefix: "applications" },
      efectividade: { storeKey: "efectividade", tombstonePrefix: "efectividade" },
      declaracao_servico: { storeKey: "declaracaoServico", tombstonePrefix: "declaracao_servico" },
      declaracaoServico: { storeKey: "declaracaoServico", tombstonePrefix: "declaracao_servico" },
      guias_ferias: { storeKey: "guiasFerias", tombstonePrefix: "guias_ferias" },
      guiasFerias: { storeKey: "guiasFerias", tombstonePrefix: "guias_ferias" },
      guias_colocacao: { storeKey: "guiasColocacao", tombstonePrefix: "guias_colocacao" },
      guiasColocacao: { storeKey: "guiasColocacao", tombstonePrefix: "guias_colocacao" },
      fichas_avaliacao: { storeKey: "fichasAvaliacao", tombstonePrefix: "fichas_avaliacao" },
      fichasAvaliacao: { storeKey: "fichasAvaliacao", tombstonePrefix: "fichas_avaliacao" },
      cadastro_docente: { storeKey: "cadastroDocente", tombstonePrefix: "cadastro_docente" },
      cadastroDocente: { storeKey: "cadastroDocente", tombstonePrefix: "cadastro_docente" },
      grades: { storeKey: "miniPautas", tombstonePrefix: "grades" },
      miniPautas: { storeKey: "miniPautas", tombstonePrefix: "grades" },
      rooms: { storeKey: "rooms", tombstonePrefix: "rooms" },
      turmas: { storeKey: "turmas", tombstonePrefix: "turmas" },
      classes: { storeKey: "classes", tombstonePrefix: "classes" },
      users: { storeKey: "users", tombstonePrefix: "users" },
      quickRequests: { storeKey: "quickRequests", tombstonePrefix: "quickRequests" },
      announcements: { storeKey: "announcements", tombstonePrefix: "announcements" },
      attendance: { storeKey: "studentAttendance", tombstonePrefix: "attendance" },
      student_attendance: { storeKey: "studentAttendance", tombstonePrefix: "student_attendance" },
      studentAttendance: { storeKey: "studentAttendance", tombstonePrefix: "student_attendance" },
      teacher_attendance: { storeKey: "teacherAttendance", tombstonePrefix: "teacher_attendance" },
      teacherAttendance: { storeKey: "teacherAttendance", tombstonePrefix: "teacher_attendance" },
      attendance_notes: { storeKey: "attendanceNotes", tombstonePrefix: "attendance_notes" },
      attendanceNotes: { storeKey: "attendanceNotes", tombstonePrefix: "attendance_notes" },
      chat_channels: { storeKey: "chatChannels", tombstonePrefix: "chat_channels" },
      chatChannels: { storeKey: "chatChannels", tombstonePrefix: "chat_channels" },
      chat_messages: { storeKey: "chatMessages", tombstonePrefix: "chat_messages" },
      chatMessages: { storeKey: "chatMessages", tombstonePrefix: "chat_messages" },
    };

    const resolved = colAliasMap[rawCol];
    const prefix = resolved ? resolved.tombstonePrefix : rawCol.toLowerCase();

    addServerTombstone(
      `${prefix}:${targetId}`,
      `${prefix}::${targetId}`,
      targetId,
      extraKey ? `${prefix}:${extraKey}` : null,
      extraKey ? `${prefix}::${extraKey}` : null,
      extraKey || null
    );

    if (resolved) {
      const currentArr = (networkStore[resolved.storeKey] as any[]) || [];
      (networkStore as any)[resolved.storeKey] = currentArr.filter((item) => {
        if (!item || typeof item !== "object") return false;
        const candidates = [
          item.id,
          item.userId,
          item.bi,
          item.biNif,
          item.numeroDocumento,
          item.agente,
          item.numeroAgente,
          item.ref,
          item.protocol,
          item.email,
          item.name,
          item.nome,
          item.nomeCompleto,
          item.fullName,
          item.nomeOficial,
        ]
          .filter(Boolean)
          .map((v) => String(v).trim().toLowerCase());
        if (candidates.includes(targetId)) return false;
        if (extraKey && candidates.includes(extraKey)) return false;
        return true;
      });
    }

    persistNetworkStore();

    res.json({
      success: true,
      collection: prefix,
      deletedId: targetId,
      tombstones: networkStore.tombstones,
      updatedAt: networkStore.updatedAt,
    });
  });

  // Bulk wipe all homologated / approved data across the network
  const clearHomologadosHandler = (req: express.Request, res: express.Response) => {
    const beforeApps = (networkStore.applications || []).length;
    const beforeDirs = (networkStore.directors || []).length;
    const beforeTeachers = (networkStore.teachers || []).length;

    // Collect IDs of approved applications
    const approvedAppUserIds = new Set<string>();
    const approvedAppEmails = new Set<string>();
    (networkStore.applications || []).forEach((a) => {
      if (a.status === "aprovado" || a.approvedAt) {
        if (a.userId) {
          const u = String(a.userId).trim().toLowerCase();
          approvedAppUserIds.add(u);
          addServerTombstone(`applications:${u}`, `directors:${u}`, `teachers:${u}`, u);
        }
        if (a.id) {
          const aid = String(a.id).trim().toLowerCase();
          approvedAppUserIds.add(aid);
          addServerTombstone(`applications:${aid}`, `directors:${aid}`, `teachers:${aid}`, aid);
        }
        if (a.email) {
          const em = String(a.email).trim().toLowerCase();
          approvedAppEmails.add(em);
          addServerTombstone(`applications:${em}`, em);
        }
      }
    });

    // 1. Filter out approved applications
    networkStore.applications = (networkStore.applications || []).filter(
      (a) => a.status !== "aprovado" && !a.approvedAt
    );

    // 2. Filter out homologated directors
    networkStore.directors = (networkStore.directors || []).filter((d) => {
      if (d.approvedAt) return false;
      const dId = String(d.id || "").trim().toLowerCase();
      const dEmail = String(d.email || "").trim().toLowerCase();
      if (approvedAppUserIds.has(dId) || approvedAppEmails.has(dEmail)) return false;
      return true;
    });

    // 3. Filter out homologated teachers
    networkStore.teachers = (networkStore.teachers || []).filter((t) => {
      if (t.approvedAt) return false;
      const tId = String(t.id || "").trim().toLowerCase();
      const tEmail = String(t.email || "").trim().toLowerCase();
      if (approvedAppUserIds.has(tId) || approvedAppEmails.has(tEmail)) return false;
      return true;
    });

    // 4. Filter out homologated efectividade records
    if (Array.isArray(networkStore.efectividade)) {
      networkStore.efectividade = networkStore.efectividade.filter(
        (e) => e.status !== "homologado" && e.status !== "HOMOLOGADO"
      );
    }

    // 5. Filter out resolved/concluded quickRequests
    if (Array.isArray(networkStore.quickRequests)) {
      networkStore.quickRequests = networkStore.quickRequests.filter(
        (q) => q.status !== "CONCLUIDO" && q.status !== "APROVADO"
      );
    }

    persistNetworkStore();

    const removedApps = beforeApps - networkStore.applications.length;
    const removedDirs = beforeDirs - networkStore.directors.length;
    const removedTeachers = beforeTeachers - networkStore.teachers.length;

    res.json({
      success: true,
      message: "Todos os dados homologados foram eliminados com sucesso do sistema central.",
      removed: {
        applications: removedApps,
        directors: removedDirs,
        teachers: removedTeachers,
        total: removedApps + removedDirs + removedTeachers,
      },
      applications: networkStore.applications,
      directors: networkStore.directors,
      teachers: networkStore.teachers,
      efectividade: networkStore.efectividade,
      quickRequests: networkStore.quickRequests,
      tombstones: networkStore.tombstones,
      updatedAt: networkStore.updatedAt,
    });
  };

  app.delete("/api/network/homologados", sensitiveApiLimiter, requirePrivilegedAdminAction, requireMasterAdminDelete, clearHomologadosHandler);
  app.post("/api/network/clear-homologated", sensitiveApiLimiter, requirePrivilegedAdminAction, requireMasterAdminDelete, clearHomologadosHandler);

  app.get("/api/network/sync", (req, res) => {
    const since = String(req.query.since || "").trim();
    if (since && networkStore.updatedAt && since === networkStore.updatedAt) {
      res.setHeader("Cache-Control", CACHE_CONTROL.PRIVATE_NO_CACHE);
      return res.json({
        success: true,
        unchanged: true,
        updatedAt: networkStore.updatedAt,
      });
    }
    return sendCachedNetworkSyncResponse(req, res);
  });

  app.post("/api/network/sync", (req, res) => {
    const {
      schools,
      directors,
      teachers,
      students,
      staff,
      dmeStaff,
      applications,
      efectividade,
      declaracaoServico,
      guiasFerias,
      guiasColocacao,
      fichasAvaliacao,
      cadastroDocente,
      miniPautas,
      rooms,
      turmas,
      classes,
      users,
      quickRequests,
      announcements,
      studentAttendance,
      teacherAttendance,
      attendanceNotes,
      chatChannels,
      chatMessages,
      kvStore,
      tombstones,
    } = req.body || {};
    let changed = false;

    // Note: Explicit deletions are registered exclusively via DELETE /api/network/entity/:col/:id,
    // /api/network/schools/:id, and /api/network/applications/:id — never let stale client localStorage tombstones poison the server.
    void tombstones;

    const preferIncoming = Boolean(req.body?.preferIncoming);
    const tombstonesSet = new Set(networkStore.tombstones || []);

    if (Array.isArray(schools) && schools.length > 0) {
      const validSchools = sanitizeCollectionList("schools", schools, tombstonesSet).filter(
        (sc) => sc && (sc.name || sc.nomeOficial)
      );
      if (validSchools.length > 0) {
        networkStore.schools = upsertByKey(
          networkStore.schools,
          validSchools,
          (sc) => String(sc.id || normalizeAscii(sc.name || sc.nomeOficial || "")).trim().toLowerCase(),
          preferIncoming
        );
        changed = true;
      }
    }

    const isNonGenericEmail = (val: unknown): string => {
      const em = String(val || "").trim().toLowerCase();
      if (!em || !em.includes("@") || em.endsWith("@ucore.edu.ao") || em === "professor@sigre.edu.ao") return "";
      return `email:${em}`;
    };
    const normBiAlias = (val: unknown, ignorePlaceholder?: string): string => {
      const bi = String(val || "").replace(/\s+/g, "").toUpperCase();
      if (bi.length < 6 || (ignorePlaceholder && bi === ignorePlaceholder)) return "";
      return `bi:${bi}`;
    };

    if (Array.isArray(directors) && directors.length > 0) {
      const valid = sanitizeCollectionList("directors", directors, tombstonesSet);
      if (valid.length > 0) {
        networkStore.directors = upsertByKey(
          networkStore.directors,
          valid,
          (d) => String(d.id || d.biNif || d.name || d.nomeCompleto || "").trim().toLowerCase(),
          preferIncoming,
          (d) =>
            [
              d.id ? `id:${String(d.id).trim().toLowerCase()}` : "",
              normBiAlias(d.biNif || d.biNumber || d.registrationData?.biNif),
              isNonGenericEmail(d.email || d.emailInstitucional || d.emailPessoal || d.registrationData?.emailInstitucional || d.registrationData?.emailPessoal),
            ].filter(Boolean)
        );
        changed = true;
      }
    }

    if (Array.isArray(teachers) && teachers.length > 0) {
      const valid = sanitizeCollectionList("teachers", teachers, tombstonesSet).map((t) => {
        const parsedTs = Math.max(
          Number(t._updatedAt || 0),
          Number(t._assignmentsUpdatedAt || 0),
          Number(t._scheduleUpdatedAt || 0),
          Number(t.registrationData?._updatedAt || 0),
          Number(t.registrationData?._scheduleUpdatedAt || 0),
          Date.parse(String(t.updatedAt || t.atualizadoEm || t.actualizadoEm || "")) || 0
        );
        const rawStatus = typeof t.status === "string" ? t.status.trim().toLowerCase() : "";
        const normalizedStatus =
          rawStatus === "inativo"
            ? "Inativo"
            : rawStatus === "ativo"
            ? "Ativo"
            : undefined;
        return {
          ...t,
          ...(normalizedStatus ? { status: normalizedStatus } : {}),
          _updatedAt: parsedTs > 0 ? parsedTs : (preferIncoming ? Date.now() : 0),
        };
      });
      if (valid.length > 0) {
        networkStore.teachers = upsertByKey(
          networkStore.teachers,
          valid,
          (t) =>
            String(
              stripEntityIdPrefix(t.id) ||
                t.biNif ||
                t.email ||
                t.name ||
                t.nomeCompleto ||
                ""
            )
              .trim()
              .toLowerCase(),
          preferIncoming,
          (t) =>
            [
              t.id ? `tid:${String(stripEntityIdPrefix(t.id)).trim().toLowerCase()}` : "",
              t.userId ? `tuid:${String(stripEntityIdPrefix(t.userId)).trim().toLowerCase()}` : "",
              normBiAlias(t.biNif || t.bi || t.registrationData?.biNif, "004928172ME041"),
              isNonGenericEmail(t.email || t.registrationData?.email),
            ].filter(Boolean)
        );
        changed = true;
      }
    }

    if (Array.isArray(students) && students.length > 0) {
      const valid = sanitizeCollectionList("students", students, tombstonesSet);
      if (valid.length > 0) {
        networkStore.students = upsertByKey(
          networkStore.students,
          valid,
          (s) => String(s.id || s.numeroDocumento || s.name || s.nomeCompleto || "").trim().toLowerCase(),
          preferIncoming,
          (s) => {
            const docNum = String(s.numeroDocumento || s.registrationData?.numeroDocumento || "")
              .replace(/\s+/g, "")
              .toUpperCase();
            return [
              s.id ? `sid:${String(s.id).trim().toLowerCase()}` : "",
              docNum.length >= 5 && s.tipoDocumento !== "sem Documento" ? `sdoc:${docNum}` : "",
            ].filter(Boolean);
          }
        );
        changed = true;
      }
    }

    if (Array.isArray(staff) && staff.length > 0) {
      const valid = sanitizeCollectionList("staff", staff, tombstonesSet);
      if (valid.length > 0) {
        if (!Array.isArray(networkStore.staff)) {
          networkStore.staff = [];
        }
        networkStore.staff = upsertByKey(
          networkStore.staff,
          valid,
          (st) => String(st.id || st.bi || st.agente || st.nomeCompleto || st.name || "").trim().toLowerCase(),
          preferIncoming
        );
        changed = true;
      }
    }

    if (Array.isArray(dmeStaff) && dmeStaff.length > 0) {
      const valid = sanitizeCollectionList("dme_staff", dmeStaff, tombstonesSet);
      if (valid.length > 0) {
        if (!Array.isArray(networkStore.dmeStaff)) {
          networkStore.dmeStaff = [];
        }
        networkStore.dmeStaff = upsertByKey(
          networkStore.dmeStaff,
          valid,
          (st) => String(st.id || st.bi || st.email || st.name || "").trim().toLowerCase(),
          preferIncoming
        );
        changed = true;
      }
    }

    if (Array.isArray(applications) && applications.length > 0) {
      const valid = sanitizeCollectionList("applications", applications, tombstonesSet);
      if (valid.length > 0) {
        canonicalizeAndPromoteApplications(valid);
        changed = true;
      }
    }

    if (Array.isArray(efectividade) && efectividade.length > 0) {
      const valid = sanitizeCollectionList("efectividade", efectividade, tombstonesSet);
      if (valid.length > 0) {
        if (!Array.isArray(networkStore.efectividade)) {
          networkStore.efectividade = [];
        }
        networkStore.efectividade = upsertByKey(
          networkStore.efectividade,
          valid,
          (e) => String(e.id || `${e.bi || ""}::${e.agente || ""}`).trim().toLowerCase(),
          preferIncoming
        );
        changed = true;
      }
    }

    if (Array.isArray(declaracaoServico) && declaracaoServico.length > 0) {
      const valid = sanitizeCollectionList("declaracao_servico", declaracaoServico, tombstonesSet);
      if (valid.length > 0) {
        if (!Array.isArray(networkStore.declaracaoServico)) {
          networkStore.declaracaoServico = [];
        }
        networkStore.declaracaoServico = upsertByKey(
          networkStore.declaracaoServico,
          valid,
          (rec) => String(rec.id || rec.ref || `${rec.bi || ""}::${rec.agente || ""}`).trim().toLowerCase(),
          preferIncoming
        );
        changed = true;
      }
    }

    if (Array.isArray(guiasFerias) && guiasFerias.length > 0) {
      const valid = sanitizeCollectionList("guias_ferias", guiasFerias, tombstonesSet);
      if (valid.length > 0) {
        if (!Array.isArray(networkStore.guiasFerias)) {
          networkStore.guiasFerias = [];
        }
        networkStore.guiasFerias = upsertByKey(
          networkStore.guiasFerias,
          valid,
          (g) => String(g.id || `${g.numeroAgente || ""}::${g.dataSaida || ""}`).trim().toLowerCase(),
          preferIncoming
        );
        changed = true;
      }
    }

    if (Array.isArray(guiasColocacao) && guiasColocacao.length > 0) {
      const valid = sanitizeCollectionList("guias_colocacao", guiasColocacao, tombstonesSet);
      if (valid.length > 0) {
        if (!Array.isArray(networkStore.guiasColocacao)) {
          networkStore.guiasColocacao = [];
        }
        networkStore.guiasColocacao = upsertByKey(
          networkStore.guiasColocacao,
          valid,
          (g) => String(g.id || `${g.numeroGuia || ""}::${g.bi || ""}`).trim().toLowerCase(),
          preferIncoming
        );
        changed = true;
      }
    }

    if (Array.isArray(fichasAvaliacao) && fichasAvaliacao.length > 0) {
      const valid = sanitizeCollectionList("fichas_avaliacao", fichasAvaliacao, tombstonesSet);
      if (valid.length > 0) {
        if (!Array.isArray(networkStore.fichasAvaliacao)) {
          networkStore.fichasAvaliacao = [];
        }
        networkStore.fichasAvaliacao = upsertByKey(
          networkStore.fichasAvaliacao,
          valid,
          (f) => String(f.id || `${f.numeroAgente || ""}::${f.anoLectivo || ""}`).trim().toLowerCase(),
          preferIncoming
        );
        changed = true;
      }
    }

    if (Array.isArray(cadastroDocente) && cadastroDocente.length > 0) {
      const valid = sanitizeCollectionList("cadastro_docente", cadastroDocente, tombstonesSet);
      if (valid.length > 0) {
        if (!Array.isArray(networkStore.cadastroDocente)) {
          networkStore.cadastroDocente = [];
        }
        networkStore.cadastroDocente = upsertByKey(
          networkStore.cadastroDocente,
          valid,
          (c) => String(c.id || `${c.bi || ""}::${c.nome || ""}`).trim().toLowerCase(),
          preferIncoming
        );
        changed = true;
      }
    }

    if (Array.isArray(miniPautas) && miniPautas.length > 0) {
      const valid = sanitizeCollectionList("grades", miniPautas, tombstonesSet);
      if (valid.length > 0) {
        if (!Array.isArray(networkStore.miniPautas)) {
          networkStore.miniPautas = [];
        }
        networkStore.miniPautas = upsertByKey(
          networkStore.miniPautas,
          valid,
          (p) => {
            const normS = (v?: string) =>
              String(v || "")
                .normalize("NFD")
                .replace(/[\u0300-\u036f]/g, "")
                .trim()
                .toLowerCase()
                .replace(/\s+/g, " ");
            const normTok = (v?: string) =>
              String(v || "")
                .normalize("NFD")
                .replace(/[\u0300-\u036f]/g, "")
                .replace(/\bn\s*\.?\s*[ºªo°]\b/gi, "n")
                .replace(/[ºª°]/g, "")
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, "-")
                .replace(/^-+|-+$/g, "");
            const cls = normS(p.classe || p.className || "");
            const twoD = cls.match(/\b(1[0-3])\b/);
            const oneD = cls.match(/\b([1-9])\b/);
            const normCls = twoD
              ? `${twoD[1]}-classe`
              : oneD
              ? `${oneD[1]}-classe`
              : cls.includes("iniciacao") || cls.includes("pre-escolar")
              ? "iniciacao"
              : normTok(cls);
            const rawT = normS(p.turma || "").replace(/^turma\s+/, "");
            const tMap: Record<string, string> = { "1": "a", "2": "b", "3": "c", "4": "d", "5": "e", "6": "f" };
            const normT = `turma-${tMap[rawT] || normTok(rawT) || "a"}`;
            const normDisc = normTok(p.disciplina || p.subject || "");
            const sch = isPlaceholderSchoolValue(p.schoolName)
              ? ""
              : normTok(p.schoolName);
            if (normCls && normDisc) return `${sch}::${normCls}::${normT}::${normDisc}`;
            return String(p.id || "").trim().toLowerCase();
          },
          preferIncoming
        );
        changed = true;
      }
    }

    if (Array.isArray(rooms) && rooms.length > 0) {
      const valid = sanitizeCollectionList("rooms", rooms, tombstonesSet);
      if (valid.length > 0) {
        if (!Array.isArray(networkStore.rooms)) {
          networkStore.rooms = [];
        }
        networkStore.rooms = upsertByKey(
          networkStore.rooms,
          valid,
          (r) => String(r.id || `${r.schoolName || ""}::${r.number || ""}`).trim().toLowerCase(),
          preferIncoming
        );
        changed = true;
      }
    }
    if (Array.isArray(turmas) && turmas.length > 0) {
      const valid = sanitizeCollectionList("turmas", turmas, tombstonesSet);
      if (valid.length > 0) {
        if (!Array.isArray(networkStore.turmas)) {
          networkStore.turmas = [];
        }
        networkStore.turmas = upsertByKey(
          networkStore.turmas,
          valid,
          (t) => String(t.id || `${t.schoolName || ""}::${t.classe || ""}::${t.designacao || t.nome || ""}::${t.turno || ""}`).trim().toLowerCase(),
          preferIncoming
        );
        changed = true;
      }
    }

    if (Array.isArray(classes) && classes.length > 0) {
      const valid = sanitizeCollectionList("classes", classes, tombstonesSet);
      if (valid.length > 0) {
        if (!Array.isArray(networkStore.classes)) {
          networkStore.classes = [];
        }
        networkStore.classes = upsertByKey(
          networkStore.classes,
          valid,
          (c) => String(c.id || `${c.schoolName || ""}::${c.name || ""}`).trim().toLowerCase(),
          preferIncoming
        );
        changed = true;
      }
    }

    if (Array.isArray(users) && users.length > 0) {
      const valid = sanitizeCollectionList("users", users, tombstonesSet);
      if (valid.length > 0) {
        if (!Array.isArray(networkStore.users)) {
          networkStore.users = [];
        }
        networkStore.users = upsertByKey(
          networkStore.users,
          valid,
          (u) => String(u.id || u.email || "").trim().toLowerCase(),
          preferIncoming,
          (u) =>
            [
              u.id ? `uid:${String(u.id).trim().toLowerCase()}` : "",
              u.userId ? `uid:${String(u.userId).trim().toLowerCase()}` : "",
              isNonGenericEmail(u.email),
              normBiAlias(u.biNumber || u.biNif),
            ].filter(Boolean)
        );
        changed = true;
      }
    }

    if (Array.isArray(quickRequests) && quickRequests.length > 0) {
      const valid = sanitizeCollectionList("quickRequests", quickRequests, tombstonesSet);
      if (valid.length > 0) {
        if (!Array.isArray(networkStore.quickRequests)) {
          networkStore.quickRequests = [];
        }
        networkStore.quickRequests = upsertByKey(
          networkStore.quickRequests,
          valid,
          (q) => String(q.id || "").trim().toLowerCase(),
          preferIncoming
        );
        changed = true;
      }
    }

    if (Array.isArray(announcements) && announcements.length > 0) {
      const valid = sanitizeCollectionList("announcements", announcements, tombstonesSet);
      if (valid.length > 0) {
        if (!Array.isArray(networkStore.announcements)) {
          networkStore.announcements = [];
        }
        networkStore.announcements = upsertByKey(
          networkStore.announcements,
          valid,
          (a) => String(a.id || a.title || "").trim().toLowerCase(),
          preferIncoming
        );
        changed = true;
      }
    }

    if (Array.isArray(studentAttendance) && studentAttendance.length > 0) {
      const valid = sanitizeCollectionList("student_attendance", studentAttendance, tombstonesSet);
      if (valid.length > 0) {
        if (!Array.isArray(networkStore.studentAttendance)) {
          networkStore.studentAttendance = [];
        }
        networkStore.studentAttendance = upsertByKey(
          networkStore.studentAttendance,
          valid,
          (r) => String(r.id || `${r.studentId || ""}::${r.date || ""}`).trim().toLowerCase(),
          preferIncoming
        );
        changed = true;
      }
    }

    if (Array.isArray(teacherAttendance) && teacherAttendance.length > 0) {
      const valid = sanitizeCollectionList("teacher_attendance", teacherAttendance, tombstonesSet);
      if (valid.length > 0) {
        if (!Array.isArray(networkStore.teacherAttendance)) {
          networkStore.teacherAttendance = [];
        }
        networkStore.teacherAttendance = upsertByKey(
          networkStore.teacherAttendance,
          valid,
          (r) => String(r.id || `${r.teacherId || ""}::${r.date || ""}`).trim().toLowerCase(),
          preferIncoming
        );
        changed = true;
      }
    }

    if (Array.isArray(attendanceNotes) && attendanceNotes.length > 0) {
      const valid = sanitizeCollectionList("attendance_notes", attendanceNotes, tombstonesSet);
      if (valid.length > 0) {
        if (!Array.isArray(networkStore.attendanceNotes)) {
          networkStore.attendanceNotes = [];
        }
        networkStore.attendanceNotes = upsertByKey(
          networkStore.attendanceNotes,
          valid,
          (n) => String(n.id || `${n.date || ""}::${n.author || ""}`).trim().toLowerCase(),
          preferIncoming
        );
        changed = true;
      }
    }

    if (Array.isArray(chatChannels) && chatChannels.length > 0) {
      const valid = sanitizeCollectionList("chat_channels", chatChannels, tombstonesSet);
      if (valid.length > 0) {
        if (!Array.isArray(networkStore.chatChannels)) {
          networkStore.chatChannels = [];
        }
        networkStore.chatChannels = upsertByKey(
          networkStore.chatChannels,
          valid,
          (c) => String(c.id || c.name || "").trim().toLowerCase(),
          preferIncoming
        );
        changed = true;
      }
    }

    if (Array.isArray(chatMessages) && chatMessages.length > 0) {
      const valid = sanitizeCollectionList("chat_messages", chatMessages, tombstonesSet);
      if (valid.length > 0) {
        if (!Array.isArray(networkStore.chatMessages)) {
          networkStore.chatMessages = [];
        }
        networkStore.chatMessages = upsertByKey(
          networkStore.chatMessages,
          valid,
          (m) => String(m.id || `${m.channelId || ""}::${m.timestamp || ""}`).trim().toLowerCase(),
          preferIncoming
        );
        changed = true;
      }
    }

    if (kvStore && typeof kvStore === "object") {
      if (!networkStore.kvStore || typeof networkStore.kvStore !== "object") {
        networkStore.kvStore = {};
      }
      for (const [k, entry] of Object.entries(kvStore)) {
        if (!k || k === "ucore_active_user" || k === "ucore_active_role") continue;
        const existingEntry = networkStore.kvStore[k];
        const existingTs = Number(existingEntry?.updatedAt || 0);
        const incomingTs = Number((entry as any)?.updatedAt || Date.now());
        if (!existingEntry || incomingTs >= existingTs) {
          networkStore.kvStore[k] = {
            value: (entry as any)?.value !== undefined ? (entry as any).value : entry,
            updatedAt: incomingTs,
          };
          changed = true;
        }
      }
    }

    if (changed) {
      persistNetworkStore(preferIncoming || Boolean(req.body?.syncImmediate), { skipReconcile: true });
    }

    const compactAck = Boolean(req.body?.compact) || String(req.query.compact || "") === "1";
    if (compactAck) {
      res.setHeader("ETag", getNetworkSyncEtag());
      res.setHeader("Cache-Control", CACHE_CONTROL.PRIVATE_NO_STORE);
      return res.json({
        success: true,
        compact: true,
        updatedAt: networkStore.updatedAt,
        tombstonesCount: (networkStore.tombstones || []).length,
      });
    }

    return sendCachedNetworkSyncResponse(req, res);
  });

  // ============================================================================
  // EFECTIVIDADE & CADASTRAMENTO DE PESSOAL (SHARED, ISOLATED & RIGID DATABASE)
  // Ensures personnel cadastros persist on disk, with strict Belízio wipe guards
  // ============================================================================
  app.get("/api/efectividade", (req, res) => {
    const schoolQuery = String(req.query.school || req.query.schoolId || "").trim().toLowerCase();
    const userEmail = String(req.headers["x-user-email"] || req.query.email || "").trim().toLowerCase();

    applyStoreSanitization();
    let records = networkStore.efectividade || [];

    // Isolation: If a school filter is provided and the caller is not the sole Master Admin (dmedoquessua@gmail.com), scope results
    if (schoolQuery && schoolQuery !== "all" && userEmail !== "dmedoquessua@gmail.com") {
      records = records.filter((r) => {
        const sc = String(r.escola || r.schoolId || "").toLowerCase();
        return sc.includes(schoolQuery) || schoolQuery.includes(sc);
      });
    }

    res.json({
      success: true,
      records,
      count: records.length,
      updatedAt: networkStore.updatedAt,
    });
  });

  app.post("/api/efectividade", (req, res) => {
    const { record, records } = req.body || {};
    const incoming: any[] = [];
    if (record && typeof record === "object") incoming.push(record);
    if (Array.isArray(records)) incoming.push(...records);

    if (incoming.length > 0) {
      if (!Array.isArray(networkStore.efectividade)) {
        networkStore.efectividade = [];
      }
      networkStore.efectividade = upsertByKey(
        networkStore.efectividade,
        incoming,
        (rec) => String(rec.id || `${rec.bi || ""}::${rec.agente || ""}::${rec.nome || ""}`).trim().toLowerCase(),
        true
      );
      persistNetworkStore(Boolean(record));
    }

    res.json({
      success: true,
      records: networkStore.efectividade || [],
      count: (networkStore.efectividade || []).length,
      updatedAt: networkStore.updatedAt,
    });
  });

  // Individual record deletion: matches ID, BI, or Agente so the specific record is permanently deleted
  app.delete("/api/efectividade/:id", sensitiveApiLimiter, requirePrivilegedAdminAction, (req, res) => {
    const targetId = String(req.params.id || "").trim();
    if (!targetId || targetId.length > 160 || targetId.includes("..")) {
      return res.status(400).json({ success: false, error: "ID de registo inválido." });
    }
    if (targetId) {
      addServerTombstone(`efectividade:${targetId.toLowerCase()}`, targetId.toLowerCase());
    }
    if (Array.isArray(networkStore.efectividade) && targetId) {
      networkStore.efectividade = networkStore.efectividade.filter((r) => {
        const rId = String(r.id || "").trim();
        const rBi = String(r.bi || "").trim().toUpperCase();
        const rAgente = String(r.agente || "").trim();
        if (rId === targetId || rBi === targetId.toUpperCase() || rAgente === targetId) {
          addServerTombstone(
            rId ? `efectividade:${rId.toLowerCase()}` : null,
            rBi ? `efectividade:${rBi.toLowerCase()}` : null
          );
          return false;
        }
        return true;
      });
      persistNetworkStore();
    }

    res.json({
      success: true,
      records: networkStore.efectividade || [],
      count: (networkStore.efectividade || []).length,
      tombstones: networkStore.tombstones,
      updatedAt: networkStore.updatedAt,
    });
  });

  // Bulk wipe protection: STRICTLY RESTRICTED TO AUTHORIZED SUPER ADMIN WITH ENV PASSCODE
  app.delete("/api/efectividade", sensitiveApiLimiter, requirePrivilegedAdminAction, (req, res) => {
    const adminEmail = String(
      req.headers["x-admin-email"] || req.query.adminEmail || req.body?.adminEmail || ""
    ).trim().toLowerCase();
    const confirmationCode = String(
      req.headers["x-confirmation-code"] || req.query.confirmationCode || req.body?.confirmationCode || ""
    ).trim();

    const codeCheck = verifyAdminRestoreCode(confirmationCode);
    if (codeCheck.misconfigured) {
      return res.status(503).json({
        success: false,
        error: "Operação desactivada: configure a variável de ambiente SIGRE_ADMIN_RESTORE_CODE no servidor antes de executar limpezas em massa.",
      });
    }
    if (adminEmail !== "dmedoquessua@gmail.com" || !codeCheck.ok) {
      return res.status(403).json({
        success: false,
        error: "Acesso Negado: apenas o Administrador Máximo com código de autorização válido pode esvaziar a base de dados.",
      });
    }

    // Capture safety snapshot before wipe so data can NEVER be permanently lost!
    createBackupSnapshot("pre-esvaziamento-efectividade", adminEmail);

    (networkStore.efectividade || []).forEach((r) => {
      if (r?.id) addServerTombstone(`efectividade:${String(r.id).toLowerCase()}`);
    });
    networkStore.efectividade = [];
    persistNetworkStore();

    res.json({
      success: true,
      message: "Base de dados de efectividade esvaziada pelo Administrador Máximo. Ponto de restauração gerado com sucesso.",
      records: [],
      count: 0,
      updatedAt: networkStore.updatedAt,
    });
  });

  // ============================================================================
  // DECLARAÇÃO DE SERVIÇO (MÓDULO INDEPENDENTE • CONTA BANCÁRIA & SALÁRIO)
  // ============================================================================
  app.get("/api/declaracao-servico", (req, res) => {
    try {
      if (fs.existsSync(networkStoreFile)) {
        const raw = fs.readFileSync(networkStoreFile, "utf-8");
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.declaracaoServico)) {
          networkStore.declaracaoServico = parsed.declaracaoServico;
        }
      }
    } catch {}
    applyStoreSanitization();
    const records = Array.isArray(networkStore.declaracaoServico) ? networkStore.declaracaoServico : [];
    res.json({
      success: true,
      records,
      count: records.length,
      updatedAt: networkStore.updatedAt,
    });
  });

  app.post("/api/declaracao-servico", (req, res) => {
    const { record, records } = req.body || {};
    const incoming: any[] = [];
    if (record && typeof record === "object") incoming.push(record);
    if (Array.isArray(records)) incoming.push(...records);

    if (incoming.length > 0) {
      if (!Array.isArray(networkStore.declaracaoServico)) {
        networkStore.declaracaoServico = [];
      }
      networkStore.declaracaoServico = upsertByKey(
        networkStore.declaracaoServico,
        incoming,
        (rec) => String(rec.id || rec.ref || `${rec.bi || ""}::${rec.agente || ""}::${rec.nome || ""}`).trim().toLowerCase(),
        true
      );
      persistNetworkStore(Boolean(record));
    }

    res.json({
      success: true,
      records: networkStore.declaracaoServico || [],
      count: (networkStore.declaracaoServico || []).length,
      updatedAt: networkStore.updatedAt,
    });
  });

  app.delete("/api/declaracao-servico/:id", sensitiveApiLimiter, requirePrivilegedAdminAction, (req, res) => {
    const targetId = String(req.params.id || "").trim();
    if (!targetId || targetId.length > 160 || targetId.includes("..")) {
      return res.status(400).json({ success: false, error: "ID de declaração inválido." });
    }
    if (targetId) {
      addServerTombstone(`declaracao_servico:${targetId.toLowerCase()}`, targetId.toLowerCase());
    }
    if (Array.isArray(networkStore.declaracaoServico) && targetId) {
      networkStore.declaracaoServico = networkStore.declaracaoServico.filter((r) => {
        const rId = String(r.id || "").trim();
        const rRef = String(r.ref || "").trim();
        const rBi = String(r.bi || "").trim().toUpperCase();
        const rAgente = String(r.agente || "").trim();
        if (
          rId === targetId ||
          rRef.toUpperCase() === targetId.toUpperCase() ||
          rBi === targetId.toUpperCase() ||
          rAgente === targetId
        ) {
          addServerTombstone(
            rId ? `declaracao_servico:${rId.toLowerCase()}` : null,
            rRef ? `declaracao_servico:${rRef.toLowerCase()}` : null
          );
          return false;
        }
        return true;
      });
      persistNetworkStore();
    }

    res.json({
      success: true,
      records: networkStore.declaracaoServico || [],
      count: (networkStore.declaracaoServico || []).length,
      tombstones: networkStore.tombstones,
      updatedAt: networkStore.updatedAt,
    });
  });

  // ============================================================================
  // OUTROS FUNCIONÁRIOS (ADMINISTRATIVOS, SECRETARIADO, AUXILIARES, SEGURANÇA E APOIO)
  // ============================================================================
  app.get("/api/staff", async (req, res) => {
    applyStoreSanitization();
    let requesterEmail = "";
    const authHeader = String(req.headers["authorization"] || "").trim();
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    if (bearerMatch && bearerMatch[1]) {
      try {
        const identity = await verifyFirebaseIdToken(bearerMatch[1].trim());
        requesterEmail = String(identity.email || identity.uid || "").trim().toLowerCase();
      } catch {
        requesterEmail = "";
      }
    }
    const rawRecords = Array.isArray(networkStore.staff) ? networkStore.staff : [];
    // Segurança: nunca expor signatureDataUrl de outros utilizadores em listagens
    const records = rawRecords.map((rec: any) => {
      const recEmail = String(rec?.email || "").trim().toLowerCase();
      const isOwner = Boolean(requesterEmail && recEmail && requesterEmail === recEmail);
      if (isOwner) return rec;
      return { ...rec, signatureDataUrl: "" };
    });
    res.json({
      success: true,
      records,
      count: records.length,
      updatedAt: networkStore.updatedAt,
    });
  });

  app.post("/api/staff", async (req, res) => {
    const { record, records } = req.body || {};
    const incoming: any[] = [];
    if (record && typeof record === "object") incoming.push(record);
    if (Array.isArray(records)) incoming.push(...records);

    let requesterEmail = "";
    const authHeader = String(req.headers["authorization"] || "").trim();
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    if (bearerMatch && bearerMatch[1]) {
      try {
        const identity = await verifyFirebaseIdToken(bearerMatch[1].trim());
        requesterEmail = String(identity.email || identity.uid || "").trim().toLowerCase();
      } catch {
        requesterEmail = "";
      }
    } else if (!isStrictAuthRequired()) {
      requesterEmail = String(req.headers["x-admin-email"] || "").trim().toLowerCase();
    }

    if (incoming.length > 0) {
      if (!Array.isArray(networkStore.staff)) {
        networkStore.staff = [];
      }
      const existingByEmail = new Map<string, any>();
      networkStore.staff.forEach((s: any) => {
        const k = String(s?.email || "").trim().toLowerCase();
        if (k) existingByEmail.set(k, s);
      });

      const sanitizedIncoming = incoming.map((rec: any) => {
        const nextRec = { ...rec };
        // Nunca aceitar campos de carimbo
        delete nextRec.stampDataUrl;
        delete nextRec.stampTone;
        if ("signatureDataUrl" in nextRec) {
          const recEmail = String(nextRec.email || "").trim().toLowerCase();
          const prev = recEmail ? existingByEmail.get(recEmail) : undefined;
          const isOwner = Boolean(requesterEmail && recEmail && requesterEmail === recEmail);
          if (isOwner) {
            nextRec.signatureDataUrl = sanitizeImageDataUrl(nextRec.signatureDataUrl, prev?.signatureDataUrl || "");
          } else {
            // Não-proprietário não pode alterar nem sobrescrever a assinatura de terceiros
            nextRec.signatureDataUrl = prev?.signatureDataUrl || "";
          }
        }
        return nextRec;
      });

      networkStore.staff = upsertByKey(
        networkStore.staff,
        sanitizedIncoming,
        (rec) => String(rec.id || rec.bi || rec.agente || rec.nomeCompleto || rec.name || "").trim().toLowerCase(),
        true
      );
      persistNetworkStore(Boolean(record));
      appendAudit(
        requesterEmail || "sistema",
        "STAFF_UPDATE",
        String(record?.id || "staff-batch"),
        `Actualização de registo de funcionário (${sanitizedIncoming.length} item(ns))`
      );
    }

    const safeOut = (networkStore.staff || []).map((rec: any) => {
      const recEmail = String(rec?.email || "").trim().toLowerCase();
      return requesterEmail && recEmail === requesterEmail ? rec : { ...rec, signatureDataUrl: "" };
    });

    res.json({
      success: true,
      records: safeOut,
      count: safeOut.length,
      updatedAt: networkStore.updatedAt,
    });
  });

  app.delete("/api/staff/:id", sensitiveApiLimiter, requirePrivilegedAdminAction, (req, res) => {
    const rawId = String(req.params.id || "").trim();
    if (!rawId || rawId.length > 160 || rawId.includes("..")) {
      return res.status(400).json({ success: false, error: "ID de funcionário inválido." });
    }
    const targetId = rawId.toLowerCase();
    if (targetId) {
      addServerTombstone(`staff:${targetId}`, targetId);
    }
    if (Array.isArray(networkStore.staff) && targetId) {
      networkStore.staff = networkStore.staff.filter((r) => {
        const rId = String(r.id || "").trim().toLowerCase();
        const rBi = String(r.bi || "").trim().toLowerCase();
        const rAgente = String(r.agente || "").trim().toLowerCase();
        return rId !== targetId && rBi !== targetId && rAgente !== targetId;
      });
      persistNetworkStore();
    }
    res.json({
      success: true,
      records: networkStore.staff || [],
      count: (networkStore.staff || []).length,
      tombstones: networkStore.tombstones,
      updatedAt: networkStore.updatedAt,
    });
  });

  // ============================================================================
  // REAL-TIME SUPPORT & SCHOOL CHAT API (SERVER-AUTHORITATIVE + SOCKET.IO)
  // ============================================================================
  const slugifyChat = (val: any) =>
    String(val || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80);

  const isAdminChatRole = (role: any) => {
    const r = String(role || "").trim().toLowerCase();
    return r === "admin" || r === "suporte" || r === "administrador";
  };

  function deduplicateChatMessages(list: any[]): any[] {
    if (!Array.isArray(list)) return [];
    const byId = new Map<string, any>();
    const byContentFingerprint = new Map<string, any>();
    for (const raw of list) {
      if (!raw || typeof raw !== "object") continue;
      const id = String(raw.id || "").trim();
      const channelId = String(raw.channelId || "").trim();
      if (!id || !channelId) continue;
      if (byId.has(id)) continue;

      const createdAt =
        Number(raw.createdAt || raw._updatedAt || 0) ||
        Number(Date.parse(raw.updatedAt || "") || 0) ||
        0;
      const content = String(raw.content || "").trim();
      const senderKey = String(raw.senderId || raw.senderName || "").trim().toLowerCase();
      const timeBucket = String(raw.timestamp || "").trim();
      const fp = `${channelId}::${senderKey}::${content}::${timeBucket}`;
      const existingFp = byContentFingerprint.get(fp);
      if (existingFp) {
        const existingTs = Number(existingFp.createdAt || existingFp._updatedAt || 0);
        // Deduplicate exact same message duplicated within 5 seconds by the old double-send bug
        if (createdAt === 0 || existingTs === 0 || Math.abs(createdAt - existingTs) <= 5000) {
          continue;
        }
      }

      const normalized = {
        ...raw,
        id,
        channelId,
        createdAt: createdAt || Date.now(),
        _updatedAt: Number(raw._updatedAt || createdAt || Date.now()),
        updatedAt: raw.updatedAt || new Date(createdAt || Date.now()).toISOString(),
        status: raw.status && raw.status !== "sending" ? raw.status : "delivered",
      };
      byId.set(id, normalized);
      byContentFingerprint.set(fp, normalized);
    }
    return Array.from(byId.values()).sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0));
  }

  function ensureServerChatArrays() {
    if (!Array.isArray(networkStore.chatChannels)) networkStore.chatChannels = [];
    if (!Array.isArray(networkStore.chatMessages)) networkStore.chatMessages = [];
  }

  function canAccessChatChannel(channel: any, userId: string, role: string, schoolName: string): boolean {
    if (!channel || typeof channel !== "object") return false;
    if (isAdminChatRole(role)) return true;
    const cid = String(channel.id || "");
    const ownerId = String(channel.ownerUserId || "");
    const schoolSlug = slugifyChat(schoolName);
    const chSchoolSlug = slugifyChat(channel.schoolName || "");
    if (channel.kind === "support" || cid.startsWith("support-")) {
      if (userId && (ownerId === userId || cid === `support-${userId}`)) return true;
      return false;
    }
    if (schoolSlug && chSchoolSlug && chSchoolSlug === schoolSlug) return true;
    return false;
  }

  function emitChatChannelToAuthorized(channel: any, eventName: string, payload: any) {
    try {
      const io = getSocketIOServer();
      if (!io || !channel) return;
      const cid = String(channel.id || "");
      const schoolSlug = slugifyChat(channel.schoolName || "");
      const targets = new Set<string>(["chat:role:admin"]);
      if (cid) targets.add(`chat:channel:${cid}`);
      if (channel.ownerUserId) targets.add(`chat:user:${String(channel.ownerUserId)}`);
      if (channel.kind !== "support" && !cid.startsWith("support-") && schoolSlug) {
        targets.add(`chat:school:${schoolSlug}`);
      }
      let emitter: any = io;
      for (const room of targets) {
        emitter = emitter.to(room);
      }
      emitter.emit(eventName, payload);
    } catch {}
  }

  app.get("/api/chat/state", (req, res) => {
    ensureServerChatArrays();
    const userId = String(req.query.userId || "").trim();
    const role = String(req.query.role || "").trim().toLowerCase();
    const schoolName = String(req.query.schoolName || "").trim();

    const dedupedMessages = deduplicateChatMessages(networkStore.chatMessages || []);
    if (dedupedMessages.length !== (networkStore.chatMessages || []).length) {
      networkStore.chatMessages = dedupedMessages;
      persistNetworkStore(false, { skipReconcile: true });
    }

    // Backfill legacy channel entries for any orphaned messages without a channel record
    const channelMap = new Map<string, any>();
    for (const ch of networkStore.chatChannels || []) {
      if (ch && ch.id) channelMap.set(String(ch.id), ch);
    }

    const schoolMessagesById = new Map<string, any[]>();
    for (const msg of dedupedMessages) {
      const cid = String(msg.channelId || "");
      if (!cid) continue;
      if (!schoolMessagesById.has(cid)) schoolMessagesById.set(cid, []);
      schoolMessagesById.get(cid)!.push(msg);
      if (!channelMap.has(cid)) {
        const isLegacyShared = cid === "emc-mural-interno";
        const synthSchool = isLegacyShared
          ? "Direcção Municipal da Educação de Quêssua"
          : String(msg.schoolName || "Unidade Escolar Municipal");
        channelMap.set(cid, {
          id: cid,
          schoolName: synthSchool,
          name: isLegacyShared ? "Mural de Suporte (Histórico)" : `Canal ${synthSchool}`,
          category: cid.startsWith("support-") ? "Suporte Técnico" : "Canal da Escola",
          description: cid.startsWith("support-")
            ? "Conversa directa com o Suporte SIGRE / DME."
            : `Comunicação interna de ${synthSchool}.`,
          kind: cid.startsWith("support-") || isLegacyShared ? "support" : "school",
          status: "open",
          iconType: cid.startsWith("support-") || isLegacyShared ? "support" : "school",
          targetAudience: cid.startsWith("support-") ? "Suporte DME" : "Equipa Escolar",
          unreadCount: 0,
          unreadCountByUser: {},
          lastMessageSnippet: msg.content ? `${String(msg.senderName || "Utilizador").split(" ")[0]}: ${msg.content}` : "",
          lastMessageTime: msg.timestamp || "Agora",
          lastMessageAt: Number(msg.createdAt || msg._updatedAt || 0),
          lastMessageSenderId: msg.senderId,
        });
      }
    }

    const allChannels = Array.from(channelMap.values())
      .filter((ch) => canAccessChatChannel(ch, userId, role, schoolName))
      .map((ch) => {
        const unreadMap = ch.unreadCountByUser && typeof ch.unreadCountByUser === "object" ? ch.unreadCountByUser : {};
        const readerKey = userId || (isAdminChatRole(role) ? "admin" : "");
        const computedUnread = readerKey ? Number(unreadMap[readerKey] || 0) : 0;
        return {
          ...ch,
          unreadCount: computedUnread,
        };
      })
      .sort((a, b) => Number(b.lastMessageAt || b._updatedAt || 0) - Number(a.lastMessageAt || a._updatedAt || 0));

    const allowedIds = new Set(allChannels.map((c) => String(c.id)));
    const messages = dedupedMessages.filter((m) => allowedIds.has(String(m.channelId)));

    res.json({
      success: true,
      channels: allChannels,
      messages,
      updatedAt: networkStore.updatedAt,
    });
  });

  app.post("/api/chat/channels", (req, res) => {
    ensureServerChatArrays();
    const raw = req.body?.channel || req.body;
    const id = String(raw?.id || "").trim();
    if (!id || id.length > 160) {
      return res.status(400).json({ success: false, error: "ID de canal inválido." });
    }
    const nowTs = Date.now();
    const nowIso = new Date(nowTs).toISOString();
    const existingIdx = (networkStore.chatChannels || []).findIndex((c: any) => String(c?.id) === id);
    if (existingIdx >= 0) {
      const existing = networkStore.chatChannels![existingIdx];
      return res.json({ success: true, channel: existing, created: false });
    }
    const kind = raw.kind === "support" || id.startsWith("support-") ? "support" : "school";
    const channel = {
      id,
      schoolId: raw.schoolId ? String(raw.schoolId) : undefined,
      schoolName: String(raw.schoolName || "Unidade Escolar Municipal"),
      name: String(raw.name || (kind === "support" ? "Suporte Técnico SIGRE" : "Mural da Escola")),
      category: String(raw.category || (kind === "support" ? "Suporte Técnico" : "Canal da Escola")),
      description: String(
        raw.description ||
          (kind === "support"
            ? "Atendimento directo com a equipa técnica e a Direcção Municipal."
            : "Comunicação interna da unidade escolar.")
      ),
      kind,
      ownerUserId: raw.ownerUserId ? String(raw.ownerUserId) : undefined,
      ownerUserName: raw.ownerUserName ? String(raw.ownerUserName) : undefined,
      ownerRole: raw.ownerRole ? String(raw.ownerRole) : undefined,
      status: raw.status === "resolved" ? "resolved" : "open",
      iconType: raw.iconType || (kind === "support" ? "support" : "school"),
      targetAudience: String(raw.targetAudience || (kind === "support" ? "Suporte DME" : "Equipa Escolar")),
      unreadCount: 0,
      unreadCountByUser: raw.unreadCountByUser && typeof raw.unreadCountByUser === "object" ? raw.unreadCountByUser : {},
      lastMessageSnippet: raw.lastMessageSnippet ? String(raw.lastMessageSnippet) : "",
      lastMessageTime: raw.lastMessageTime ? String(raw.lastMessageTime) : "",
      lastMessageAt: Number(raw.lastMessageAt || 0),
      lastMessageSenderId: raw.lastMessageSenderId ? String(raw.lastMessageSenderId) : undefined,
      updatedAt: nowIso,
      _updatedAt: nowTs,
      members: Array.isArray(raw.members) ? raw.members : [],
    };
    networkStore.chatChannels!.push(channel);
    persistNetworkStore(true);
    emitChatChannelToAuthorized(channel, "chat:channel-updated", { channel });
    res.json({ success: true, channel, created: true });
  });

  app.post("/api/chat/messages", (req, res) => {
    ensureServerChatArrays();
    const rawMsg = req.body?.message || req.body;
    const rawChannel = req.body?.channel;
    const id = String(rawMsg?.id || "").trim();
    const channelId = String(rawMsg?.channelId || "").trim();
    const content = String(rawMsg?.content || "").trim();
    const hasAttachment = Boolean(rawMsg?.attachmentName || rawMsg?.attachmentUrl);

    if (!id || !channelId || (!content && !hasAttachment)) {
      return res.status(400).json({
        success: false,
        error: "Mensagem inválida: id, channelId e conteúdo ou anexo são obrigatórios.",
      });
    }

    // Idempotent duplicate guard
    const existingMsg = (networkStore.chatMessages || []).find((m: any) => String(m?.id) === id);
    if (existingMsg) {
      const existingChannel = (networkStore.chatChannels || []).find((c: any) => String(c?.id) === channelId) || null;
      return res.json({ success: true, duplicate: true, message: existingMsg, channel: existingChannel });
    }

    const nowTs = Date.now();
    const nowIso = new Date(nowTs).toISOString();
    const msg: any = {
      id,
      channelId,
      schoolId: rawMsg.schoolId ? String(rawMsg.schoolId) : undefined,
      schoolName: String(rawMsg.schoolName || "Unidade Escolar Municipal"),
      senderId: String(rawMsg.senderId || "unknown"),
      senderName: String(rawMsg.senderName || "Utilizador"),
      senderRole: String(rawMsg.senderRole || "professor"),
      senderAvatar: rawMsg.senderAvatar ? String(rawMsg.senderAvatar) : undefined,
      content: content || (rawMsg.attachmentName ? `[Ficheiro anexado: ${rawMsg.attachmentName}]` : ""),
      timestamp:
        String(rawMsg.timestamp || "").trim() ||
        new Date(nowTs).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" }),
      createdAt: Number(rawMsg.createdAt || nowTs),
      updatedAt: nowIso,
      _updatedAt: nowTs,
      status: "delivered",
      readBy: [String(rawMsg.senderId || "unknown")],
      attachmentName: rawMsg.attachmentName ? String(rawMsg.attachmentName) : undefined,
      attachmentSize: rawMsg.attachmentSize ? String(rawMsg.attachmentSize) : undefined,
      attachmentType: rawMsg.attachmentType,
      attachmentUrl: rawMsg.attachmentUrl ? String(rawMsg.attachmentUrl) : undefined,
      isHelpRequest: Boolean(rawMsg.isHelpRequest),
    };

    networkStore.chatMessages!.push(msg);

    // Ensure channel exists and update snippet/unread/status
    let chIdx = (networkStore.chatChannels || []).findIndex((c: any) => String(c?.id) === channelId);
    const kind =
      rawChannel?.kind === "support" || channelId.startsWith("support-") ? "support" : "school";
    const snippet = `${msg.senderName.split(" ")[0]}: ${msg.content}`.slice(0, 140);
    if (chIdx < 0) {
      const newChannel: any = {
        id: channelId,
        schoolId: msg.schoolId,
        schoolName: msg.schoolName,
        name: String(
          rawChannel?.name ||
            (kind === "support" ? `Suporte — ${msg.senderName}` : `Mural da Escola`)
        ),
        category: String(
          rawChannel?.category || (kind === "support" ? "Suporte Técnico" : "Canal da Escola")
        ),
        description: String(
          rawChannel?.description ||
            (kind === "support"
              ? `Atendimento directo com ${msg.senderName} (${msg.schoolName}).`
              : `Comunicação interna de ${msg.schoolName}.`)
        ),
        kind,
        ownerUserId: rawChannel?.ownerUserId
          ? String(rawChannel.ownerUserId)
          : kind === "support" && !isAdminChatRole(msg.senderRole)
            ? msg.senderId
            : undefined,
        ownerUserName: rawChannel?.ownerUserName
          ? String(rawChannel.ownerUserName)
          : kind === "support" && !isAdminChatRole(msg.senderRole)
            ? msg.senderName
            : undefined,
        ownerRole: rawChannel?.ownerRole
          ? String(rawChannel.ownerRole)
          : kind === "support" && !isAdminChatRole(msg.senderRole)
            ? msg.senderRole
            : undefined,
        status: "open",
        iconType: rawChannel?.iconType || (kind === "support" ? "support" : "school"),
        targetAudience: String(
          rawChannel?.targetAudience || (kind === "support" ? "Suporte DME" : "Equipa Escolar")
        ),
        unreadCount: 0,
        unreadCountByUser: {},
        lastMessageSnippet: snippet,
        lastMessageTime: msg.timestamp,
        lastMessageAt: nowTs,
        lastMessageSenderId: msg.senderId,
        updatedAt: nowIso,
        _updatedAt: nowTs,
        members: Array.isArray(rawChannel?.members) ? rawChannel.members : [],
      };
      networkStore.chatChannels!.push(newChannel);
      chIdx = networkStore.chatChannels!.length - 1;
    }

    const channel = networkStore.chatChannels![chIdx];
    const unreadMap: Record<string, number> =
      channel.unreadCountByUser && typeof channel.unreadCountByUser === "object"
        ? { ...channel.unreadCountByUser }
        : {};
    if (kind === "support") {
      if (isAdminChatRole(msg.senderRole)) {
        // Admin replied -> increment owner's unread counter
        if (channel.ownerUserId) {
          unreadMap[channel.ownerUserId] = Number(unreadMap[channel.ownerUserId] || 0) + 1;
        }
        unreadMap.admin = 0;
      } else {
        // User wrote -> increment admin inbox unread counter
        unreadMap.admin = Number(unreadMap.admin || 0) + 1;
        if (channel.ownerUserId) unreadMap[channel.ownerUserId] = 0;
      }
    }
    const updatedChannel = {
      ...channel,
      lastMessageSnippet: snippet,
      lastMessageTime: msg.timestamp,
      lastMessageAt: nowTs,
      lastMessageSenderId: msg.senderId,
      status: "open",
      unreadCountByUser: unreadMap,
      updatedAt: nowIso,
      _updatedAt: nowTs,
    };
    networkStore.chatChannels![chIdx] = updatedChannel;

    persistNetworkStore(true);
    emitChatChannelToAuthorized(updatedChannel, "chat:message", { message: msg, channel: updatedChannel });
    emitChatChannelToAuthorized(updatedChannel, "chat:channel-updated", { channel: updatedChannel });

    res.json({ success: true, duplicate: false, message: msg, channel: updatedChannel });
  });

  app.post("/api/chat/channels/:channelId/read", (req, res) => {
    ensureServerChatArrays();
    const channelId = String(req.params.channelId || "").trim();
    const userId = String(req.body?.userId || "").trim();
    const role = String(req.body?.role || "").trim().toLowerCase();
    const chIdx = (networkStore.chatChannels || []).findIndex((c: any) => String(c?.id) === channelId);
    if (chIdx < 0) {
      return res.json({ success: true, channel: null });
    }
    const channel = networkStore.chatChannels![chIdx];
    const unreadMap: Record<string, number> =
      channel.unreadCountByUser && typeof channel.unreadCountByUser === "object"
        ? { ...channel.unreadCountByUser }
        : {};
    if (isAdminChatRole(role)) {
      unreadMap.admin = 0;
    }
    if (userId) {
      unreadMap[userId] = 0;
    }
    const nowTs = Date.now();
    const updatedChannel = {
      ...channel,
      unreadCountByUser: unreadMap,
      _updatedAt: nowTs,
      updatedAt: new Date(nowTs).toISOString(),
    };
    networkStore.chatChannels![chIdx] = updatedChannel;
    persistNetworkStore(false, { skipReconcile: true });
    emitChatChannelToAuthorized(updatedChannel, "chat:channel-updated", { channel: updatedChannel });
    res.json({ success: true, channel: updatedChannel });
  });

  app.post("/api/chat/channels/:channelId/status", (req, res) => {
    ensureServerChatArrays();
    const channelId = String(req.params.channelId || "").trim();
    const status = req.body?.status === "resolved" ? "resolved" : "open";
    const chIdx = (networkStore.chatChannels || []).findIndex((c: any) => String(c?.id) === channelId);
    if (chIdx < 0) {
      return res.status(404).json({ success: false, error: "Canal não encontrado." });
    }
    const nowTs = Date.now();
    const updatedChannel = {
      ...networkStore.chatChannels![chIdx],
      status,
      _updatedAt: nowTs,
      updatedAt: new Date(nowTs).toISOString(),
    };
    networkStore.chatChannels![chIdx] = updatedChannel;
    persistNetworkStore(true);
    emitChatChannelToAuthorized(updatedChannel, "chat:channel-updated", { channel: updatedChannel });
    res.json({ success: true, channel: updatedChannel });
  });

  // ============================================================================
  // CAPACIDADE E ESTADO UNIFICADO DA BASE DE DADOS (ALUNOS, PROFESSORES E OUTROS FUNCIONÁRIOS)
  // ============================================================================
  app.get("/api/database/capacity-status", (_req, res) => {
    res.json({
      success: true,
      engine: "Firestore Enterprise Cloud + Servidor Persistente (Dual-Sync)",
      maxPayloadSizeMb: 50,
      batchChunkCapacity: 450,
      collections: {
        students: (networkStore.students || []).length,
        teachers: (networkStore.teachers || []).length,
        staff: (networkStore.staff || []).length,
        directors: (networkStore.directors || []).length,
        schools: (networkStore.schools || []).length,
        efectividade: (networkStore.efectividade || []).length,
        declaracaoServico: (networkStore.declaracaoServico || []).length,
        quickRequests: (networkStore.quickRequests || []).length,
      },
      updatedAt: networkStore.updatedAt,
    });
  });

  // ============================================================================
  // SERVIÇOS RÁPIDOS (SELF-SERVICE / PEDIDOS PÚBLICOS SEM LOGIN)
  // ============================================================================
  app.get("/api/quick-requests", (req, res) => {
    try {
      if (fs.existsSync(networkStoreFile)) {
        const raw = fs.readFileSync(networkStoreFile, "utf-8");
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.quickRequests)) {
          networkStore.quickRequests = parsed.quickRequests;
        }
      }
    } catch {}
    let requests = Array.isArray(networkStore.quickRequests) ? networkStore.quickRequests : [];
    const { schoolId, targetRole, protocol, phone, id } = req.query as Record<string, string>;

    if (id) {
      requests = requests.filter((r) => String(r.id) === String(id));
    }
    if (protocol) {
      const cleanProt = String(protocol).trim().toUpperCase();
      requests = requests.filter((r) => String(r.protocol || '').toUpperCase() === cleanProt);
    }
    if (phone) {
      const cleanPhone = String(phone).replace(/\D/g, '');
      requests = requests.filter((r) => String(r.requesterPhone || '').replace(/\D/g, '').includes(cleanPhone));
    }
    if (schoolId) {
      requests = requests.filter((r) => String(r.targetSchoolId || '') === String(schoolId));
    }
    if (targetRole) {
      requests = requests.filter((r) => String(r.targetRole || '').toUpperCase() === String(targetRole).toUpperCase());
    }

    res.json({
      success: true,
      requests,
      count: requests.length,
      updatedAt: networkStore.updatedAt,
    });
  });

  app.post("/api/quick-requests", (req, res) => {
    const data = req.body || {};
    if (!data.requesterName || !data.serviceType) {
      return res.status(400).json({ success: false, error: "Nome do requerente e tipo de serviço são obrigatórios." });
    }

    if (!Array.isArray(networkStore.quickRequests)) {
      networkStore.quickRequests = [];
    }

    const pad = (n: number) => String(n).padStart(4, '0');
    const randomCode = pad(Math.floor(1000 + Math.random() * 9000));
    const now = new Date();
    const protocol = `SR-2026-${randomCode}`;
    const id = `req_${Date.now()}_${randomCode}`;

    // Target routing logic:
    // If Boletim de Notas or Matricula or Transferencia -> Routes to the school's Director
    // If Declaracao de Efectividade -> Routes to Admin Belízio
    let targetRole: 'DIRECTOR' | 'ADMIN' = 'ADMIN';
    if (
      data.serviceType === 'BOLETIM_NOTAS' ||
      data.serviceType === 'DECLARACAO_MATRICULA' ||
      data.serviceType === 'GUIA_TRANSFERENCIA'
    ) {
      targetRole = 'DIRECTOR';
    } else if (data.serviceType === 'DECLARACAO_EFECTIVIDADE') {
      targetRole = 'ADMIN';
    }

    // Try to resolve Director email if schoolId or schoolName is provided
    let resolvedDirectorEmail = data.targetDirectorEmail || '';
    if (targetRole === 'DIRECTOR' && (data.targetSchoolId || data.targetSchoolName)) {
      const school = (networkStore.schools || []).find((s) => 
        (data.targetSchoolId && s.id === data.targetSchoolId) ||
        (data.targetSchoolName && s.name?.toLowerCase().includes(String(data.targetSchoolName).toLowerCase()))
      );
      if (school) {
        resolvedDirectorEmail = school.directorEmail || '';
      }
    }

    const newRequest = {
      id,
      protocol,
      serviceType: data.serviceType,
      title: data.title || (data.serviceType === 'BOLETIM_NOTAS' ? 'Pedido de Boletim de Notas' : 'Declaração de Efectividade'),
      status: 'PENDENTE',
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      requesterName: String(data.requesterName || '').trim(),
      requesterPhone: String(data.requesterPhone || '').trim(),
      requesterEmail: String(data.requesterEmail || '').trim(),
      requesterRoleTitle: String(data.requesterRoleTitle || (data.serviceType === 'BOLETIM_NOTAS' ? 'Encarregado de Educação' : 'Docente / Funcionário')).trim(),
      targetRole,
      targetSchoolId: data.targetSchoolId || '',
      targetSchoolName: data.targetSchoolName || '',
      targetDirectorEmail: resolvedDirectorEmail,
      targetAdminEmail: 'dmedoquessua@gmail.com',
      details: data.details || {},
    };

    networkStore.quickRequests.unshift(newRequest);
    persistNetworkStore();

    res.json({
      success: true,
      message: targetRole === 'DIRECTOR' 
        ? `Pedido registado com sucesso e encaminhado diretamente ao Diretor Escolar da escola ${newRequest.targetSchoolName || 'selecionada'}.`
        : `Pedido registado com sucesso e encaminhado diretamente ao Gabinete do Administrador Municipal (Belízio).`,
      request: newRequest,
      protocol: newRequest.protocol,
    });
  });

  app.patch("/api/quick-requests/:id", (req, res) => {
    const id = String(req.params.id || "").trim();
    if (!Array.isArray(networkStore.quickRequests)) {
      networkStore.quickRequests = [];
    }

    const index = networkStore.quickRequests.findIndex((r) => r.id === id);
    if (index === -1) {
      return res.status(404).json({ success: false, error: "Pedido não encontrado." });
    }

    const existing = networkStore.quickRequests[index];
    const {
      status,
      responseMessage,
      resolvedBy,
      details,
      title,
      requesterName,
      requesterPhone,
      requesterEmail,
      requesterRoleTitle,
      targetRole,
      targetSchoolId,
      targetSchoolName,
      destinationSchoolId,
      destinationSchoolName,
    } = req.body || {};

    const updated = {
      ...existing,
      ...(title !== undefined ? { title } : {}),
      ...(requesterName !== undefined ? { requesterName } : {}),
      ...(requesterPhone !== undefined ? { requesterPhone } : {}),
      ...(requesterEmail !== undefined ? { requesterEmail } : {}),
      ...(requesterRoleTitle !== undefined ? { requesterRoleTitle } : {}),
      ...(targetRole !== undefined ? { targetRole } : {}),
      ...(targetSchoolId !== undefined ? { targetSchoolId } : {}),
      ...(targetSchoolName !== undefined ? { targetSchoolName } : {}),
      ...(destinationSchoolId !== undefined ? { destinationSchoolId } : {}),
      ...(destinationSchoolName !== undefined ? { destinationSchoolName } : {}),
      status: status || existing.status,
      updatedAt: new Date().toISOString(),
      details: {
        ...(existing.details || {}),
        ...(details || {}),
        responseMessage: responseMessage !== undefined ? responseMessage : existing.details?.responseMessage,
        resolvedBy: resolvedBy !== undefined ? resolvedBy : existing.details?.resolvedBy,
        resolvedAt: status === 'CONCLUIDO' || status === 'REJEITADO' || status === 'CANCELADO' ? new Date().toISOString() : existing.details?.resolvedAt,
      },
    };

    networkStore.quickRequests[index] = updated;
    persistNetworkStore();

    res.json({
      success: true,
      request: updated,
    });
  });

  app.delete("/api/quick-requests/:id", sensitiveApiLimiter, requirePrivilegedAdminAction, (req, res) => {
    const id = String(req.params.id || "").trim();
    if (!id || id.length > 160 || id.includes("..")) {
      return res.status(400).json({ success: false, error: "ID de pedido inválido." });
    }
    if (!Array.isArray(networkStore.quickRequests)) {
      networkStore.quickRequests = [];
    }

    const prevCount = networkStore.quickRequests.length;
    networkStore.quickRequests = networkStore.quickRequests.filter((r) => r.id !== id);
    if (networkStore.quickRequests.length !== prevCount) {
      persistNetworkStore();
    }

    res.json({
      success: true,
      count: networkStore.quickRequests.length,
    });
  });

  app.post("/api/quick-requests/clear-all", sensitiveApiLimiter, requirePrivilegedAdminAction, (req, res) => {
    networkStore.quickRequests = [];
    persistNetworkStore();
    res.json({ success: true, count: 0, message: "Todos os pedidos foram zerados com sucesso." });
  });

  app.delete("/api/quick-requests", sensitiveApiLimiter, requirePrivilegedAdminAction, (req, res) => {
    networkStore.quickRequests = [];
    persistNetworkStore();
    res.json({ success: true, count: 0, message: "Todos os pedidos foram zerados com sucesso." });
  });

  // ============================================================================
  // BACKUP MANAGEMENT & RESTORATION API (1-CLICK RESTORE & DAILY SNAPSHOTS)
  // ============================================================================
  app.get("/api/backup/list", sensitiveApiLimiter, requirePrivilegedReadAction, (req, res) => {
    const backups = listBackupSnapshots();
    res.json({
      success: true,
      count: backups.length,
      backups,
      currentStats: {
        schools: (networkStore.schools || []).length,
        directors: (networkStore.directors || []).length,
        teachers: (networkStore.teachers || []).length,
        students: (networkStore.students || []).length,
        efectividade: (networkStore.efectividade || []).length,
      },
    });
  });

  app.post("/api/backup/create", sensitiveApiLimiter, requirePrivilegedAdminAction, (req, res) => {
    const { label = "manual", actorEmail = "admin@sigre.edu.ao" } = req.body || {};
    const safeLabel = String(label || "manual").slice(0, 60);
    const safeActor = String(actorEmail || "admin@sigre.edu.ao").slice(0, 160);
    const snapshot = createBackupSnapshot(safeLabel, safeActor);
    if (!snapshot) {
      return res.status(500).json({ success: false, error: "Falha ao gravar snapshot de backup no disco." });
    }
    res.json({
      success: true,
      message: "Ponto de restauração gravado com sucesso no cofre de segurança.",
      backup: snapshot,
    });
  });

  app.post("/api/backup/restore", sensitiveApiLimiter, requirePrivilegedAdminAction, (req, res) => {
    const { backupId, filename, adminEmail, confirmationCode } = req.body || {};
    const cleanEmail = String(adminEmail || "").trim().toLowerCase();
    const cleanCode = String(confirmationCode || "").trim();

    const codeCheck = verifyAdminRestoreCode(cleanCode);
    if (codeCheck.misconfigured) {
      return res.status(503).json({
        success: false,
        error: "Restauração desactivada: configure a variável de ambiente SIGRE_ADMIN_RESTORE_CODE no servidor.",
      });
    }
    if (cleanEmail !== "dmedoquessua@gmail.com" || !codeCheck.ok) {
      return res.status(403).json({
        success: false,
        error: "Acesso Negado: a restauração da base de dados requer uma conta de Administrador autorizada e um código de autorização válido.",
      });
    }

    try {
      const resolvedBackupsBase = path.resolve(backupsDir);
      const files = fs.readdirSync(resolvedBackupsBase).filter((f) => f.endsWith(".json"));
      const requestedBase = typeof filename === "string" ? path.basename(filename) : "";
      let targetFile = requestedBase ? files.find((f) => f === requestedBase) : undefined;

      if (!targetFile && typeof backupId === "string" && backupId.trim().length > 0 && backupId.length <= 180) {
        for (const f of files) {
          const candidatePath = path.resolve(resolvedBackupsBase, path.basename(f));
          if (!candidatePath.startsWith(resolvedBackupsBase + path.sep)) continue;
          const raw = fs.readFileSync(candidatePath, "utf-8");
          const parsed = JSON.parse(raw);
          if (parsed && parsed.meta && parsed.meta.id === backupId) {
            targetFile = f;
            break;
          }
        }
      }

      if (!targetFile) {
        return res.status(404).json({ success: false, error: "Ponto de backup não encontrado no cofre." });
      }

      const safeBackupPath = path.resolve(resolvedBackupsBase, path.basename(targetFile));
      if (!safeBackupPath.startsWith(resolvedBackupsBase + path.sep)) {
        return res.status(403).json({ success: false, error: "Caminho de backup inválido." });
      }

      // Automatically capture snapshot of current state before applying restore
      createBackupSnapshot("pre-restauracao-segura", cleanEmail);

      const backupRaw = fs.readFileSync(safeBackupPath, "utf-8");
      const backupData = JSON.parse(backupRaw);

      if (!backupData || !backupData.store) {
        return res.status(400).json({ success: false, error: "Arquivo de backup corrompido ou inválido." });
      }

      // Restore in memory across all collections
      networkStore.schools = Array.isArray(backupData.store.schools) ? backupData.store.schools : [];
      networkStore.directors = Array.isArray(backupData.store.directors) ? backupData.store.directors : [];
      networkStore.teachers = Array.isArray(backupData.store.teachers) ? backupData.store.teachers : [];
      networkStore.students = Array.isArray(backupData.store.students) ? backupData.store.students : [];
      networkStore.staff = Array.isArray(backupData.store.staff) ? backupData.store.staff : [];
      networkStore.applications = Array.isArray(backupData.store.applications) ? backupData.store.applications : [];
      networkStore.efectividade = Array.isArray(backupData.store.efectividade) ? backupData.store.efectividade : [];
      networkStore.declaracaoServico = Array.isArray(backupData.store.declaracaoServico) ? backupData.store.declaracaoServico : [];
      networkStore.guiasFerias = Array.isArray(backupData.store.guiasFerias) ? backupData.store.guiasFerias : [];
      networkStore.guiasColocacao = Array.isArray(backupData.store.guiasColocacao) ? backupData.store.guiasColocacao : [];
      networkStore.miniPautas = Array.isArray(backupData.store.miniPautas) ? backupData.store.miniPautas : [];
      networkStore.rooms = Array.isArray(backupData.store.rooms) ? backupData.store.rooms : [];
      networkStore.turmas = Array.isArray(backupData.store.turmas) ? backupData.store.turmas : [];
      networkStore.classes = Array.isArray(backupData.store.classes) ? backupData.store.classes : [];
      networkStore.quickRequests = Array.isArray(backupData.store.quickRequests) ? backupData.store.quickRequests : [];
      networkStore.updatedAt = new Date().toISOString();

      persistNetworkStore();

      res.json({
        success: true,
        message: "Base de dados restaurada com sucesso!",
        restoredFrom: targetFile,
        store: networkStore,
        stats: {
          schools: networkStore.schools.length,
          directors: networkStore.directors.length,
          teachers: networkStore.teachers.length,
          students: networkStore.students.length,
          efectividade: networkStore.efectividade.length,
        },
      });
    } catch (err: any) {
      console.error("[Backup] Restore error:", err);
      res.status(500).json({ success: false, error: err?.message || "Erro interno ao restaurar backup." });
    }
  });

  // Read-only Real SQL Migration Export API (strict allowlist + Super Admin authorization)
  const migrationsSqlDir = path.resolve(process.cwd(), "supabase", "migrations_sql");
  const combinedRealSqlPath = path.resolve(process.cwd(), "supabase_dados_reais_completo.sql");
  const realSqlManifestPath = path.join(migrationsSqlDir, "manifest.json");

  const loadRealSqlManifest = () => {
    try {
      if (!fs.existsSync(realSqlManifestPath)) return null;
      const parsed = JSON.parse(fs.readFileSync(realSqlManifestPath, "utf-8"));
      if (!parsed || !Array.isArray(parsed.files)) return null;
      return parsed;
    } catch {
      return null;
    }
  };

  app.get("/api/backup/real-sql-manifest", (req, res) => {
    const manifest = loadRealSqlManifest();
    if (!manifest) {
      return res.status(404).json({
        success: false,
        error: "Ficheiros SQL reais ainda não gerados no servidor.",
      });
    }
    res.setHeader("Cache-Control", "no-store");
    res.json({
      success: true,
      generatedAt: manifest.generatedAt,
      totalDomainRows: manifest.totalDomainRows,
      totalStatements: manifest.totalStatements,
      combinedFile: manifest.combinedFile,
      files: manifest.files.map((f: any) => ({
        filename: String(f.filename),
        table: String(f.table),
        title: String(f.title),
        rows: Number(f.rows || 0),
        bytes: Number(f.bytes || 0),
        kind: String(f.kind || "data"),
      })),
    });
  });

  const SQL_EXPORT_ADMIN_EMAILS = new Set([
    "dmedoquessua@gmail.com",
  ]);

  app.post("/api/backup/export-real-sql", sensitiveApiLimiter, requirePrivilegedAdminAction, (req, res) => {
    const { filename, adminEmail, confirmationCode } = req.body || {};
    const cleanEmail = String(adminEmail || "").trim().toLowerCase();
    const cleanCode = String(confirmationCode || "").trim();

    const codeCheck = verifyAdminRestoreCode(cleanCode);
    if (codeCheck.misconfigured) {
      return res.status(503).json({
        success: false,
        error: "Exportação SQL desactivada: configure a variável de ambiente SIGRE_ADMIN_RESTORE_CODE no servidor.",
      });
    }
    if (!SQL_EXPORT_ADMIN_EMAILS.has(cleanEmail) || !codeCheck.ok) {
      return res.status(403).json({
        success: false,
        error: "Acesso Negado: a descarga dos ficheiros SQL reais requer uma conta de Administrador autorizada e um código de autorização válido.",
      });
    }

    const manifest = loadRealSqlManifest();
    if (!manifest) {
      return res.status(404).json({
        success: false,
        error: "Ficheiros SQL reais não encontrados no servidor.",
      });
    }

    const requestedName = String(filename || "supabase_dados_reais_completo.sql").trim();
    const allowlist = new Set<string>([
      "supabase_dados_reais_completo.sql",
      ...manifest.files.map((f: any) => String(f.filename || "")).filter(Boolean),
    ]);

    if (!allowlist.has(requestedName) || path.basename(requestedName) !== requestedName) {
      return res.status(400).json({
        success: false,
        error: "Ficheiro SQL solicitado não é permitido.",
      });
    }

    const targetPath =
      requestedName === "supabase_dados_reais_completo.sql"
        ? combinedRealSqlPath
        : path.resolve(migrationsSqlDir, requestedName);

    const isAllowedBoundary =
      targetPath === combinedRealSqlPath ||
      targetPath.startsWith(migrationsSqlDir + path.sep);

    if (!isAllowedBoundary || !fs.existsSync(targetPath)) {
      return res.status(404).json({
        success: false,
        error: "Ficheiro SQL indisponível no disco.",
      });
    }

    try {
      const stat = fs.statSync(targetPath);
      res.setHeader("Content-Type", "application/sql; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${requestedName}"`);
      res.setHeader("Content-Length", String(stat.size));
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      const stream = fs.createReadStream(targetPath);
      stream.on("error", () => {
        if (!res.headersSent) {
          res.status(500).json({ success: false, error: "Erro ao ler o ficheiro SQL." });
        } else {
          res.end();
        }
      });
      stream.pipe(res);
    } catch {
      res.status(500).json({ success: false, error: "Erro ao preparar descarga do ficheiro SQL." });
    }
  });

  // Audit Logs API (Append-only & Query with limits)
  app.get("/api/audit/logs", sensitiveApiLimiter, requirePrivilegedReadAction, (req, res) => {
    const limit = Math.min(100, Math.max(1, parseInt((req.query.limit as string) || "50", 10)));
    res.json({
      success: true,
      count: auditLogsStore.length,
      logs: auditLogsStore.slice(-limit).reverse(),
    });
  });

  app.post("/api/audit/log", sensitiveApiLimiter, (req, res) => {
    const { action, actorId, actorRole, actorName, schoolName, details, severity, targetId, targetType, page, durationSeconds } = req.body;
    if (!action || !actorId || !details) {
      return res.status(400).json({ error: "Campos de auditoria obrigatórios em falta (action, actorId, details)." });
    }

    const logEntry = appendAudit(
      String(actorId),
      String(action),
      String(targetId || targetType || ""),
      String(details),
      {
        actorName: actorName ? String(actorName) : undefined,
        actorRole: actorRole ? String(actorRole) : "sistema",
        schoolName: schoolName ? String(schoolName) : undefined,
        severity: severity || "INFO",
        page: page ? String(page) : undefined,
        durationSeconds: typeof durationSeconds === "number" ? durationSeconds : undefined,
        ipAddress: getClientIp(req),
      }
    );

    res.status(201).json({ success: true, log: logEntry });
  });

  // Scoped Audit authentication helper (supports admin, diretor, professor, encarregado)
  const authenticateScopedAuditActor = async (
    req: express.Request,
    res: express.Response
  ): Promise<{ ok: true; actorEmail: string; actorRole: string; verified: boolean } | { ok: false }> => {
    const authHeader = String(req.headers["authorization"] || "").trim();
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    if (bearerMatch && bearerMatch[1]) {
      try {
        const identity = await verifyFirebaseIdToken(bearerMatch[1].trim());
        return {
          ok: true,
          actorEmail: String(identity.email || identity.uid || "").trim().toLowerCase(),
          actorRole: String(identity.role || "professor").trim().toLowerCase(),
          verified: true,
        };
      } catch (err: any) {
        res.status(401).json({
          success: false,
          error: `Sessão inválida ou expirada (${err?.message || "token JWT rejeitado"}).`,
        });
        return { ok: false };
      }
    }
    if (isStrictAuthRequired()) {
      res.status(401).json({
        success: false,
        error: "Autenticação obrigatória para consultar auditoria.",
      });
      return { ok: false };
    }
    const clientToken = String(req.headers["x-sigre-client-request"] || "");
    const secFetchSite = String(req.headers["sec-fetch-site"] || "").toLowerCase();
    if (clientToken !== "sigre-quessua-2026" && secFetchSite !== "same-origin") {
      res.status(403).json({
        success: false,
        error: "Acesso negado: origem institucional não verificada.",
      });
      return { ok: false };
    }
    return {
      ok: true,
      actorEmail: String(req.headers["x-admin-email"] || "dev-local").trim().toLowerCase(),
      actorRole: String(req.headers["x-sigre-actor-role"] || "admin").trim().toLowerCase(),
      verified: false,
    };
  };

  const mapRawStoreLogsToAdminItems = (logs: typeof auditLogsStore) =>
    logs.map((entry) => ({
      id: entry.id,
      timestamp: formatAuditDateTimePt(Date.parse(entry.timestamp), entry.timestamp),
      isoTimestamp: entry.timestamp,
      actor: entry.actorId,
      actorName: entry.actorName || entry.actorId,
      actorRole: entry.actorRole,
      actorId: entry.actorId,
      schoolName: entry.schoolName,
      action: entry.action,
      target: entry.targetId || entry.targetType || "-",
      detail: entry.details,
      page: entry.page || inferAuditPage({ action: entry.action, target: entry.targetId, detail: entry.details }),
      durationSeconds: entry.durationSeconds,
    }));

  const filterAuditItemsForScope = (
    items: ReturnType<typeof mapRawStoreLogsToAdminItems>,
    auth: { actorEmail: string; actorRole: string },
    query: express.Request["query"]
  ) => {
    const isAdmin = auth.actorRole === "admin";
    let scoped = isAdmin
      ? items
      : items.filter((item) => {
          const idLow = String(item.actorId || item.actor || "").trim().toLowerCase();
          return Boolean(auth.actorEmail && idLow === auth.actorEmail);
        });

    const actorsMap = new Map<string, { actor: string; actorName: string; actorRole: string; schoolName?: string }>();
    if (isAdmin) {
      items.forEach((item) => {
        const key = String(item.actor || "").trim().toLowerCase();
        if (key && !actorsMap.has(key)) {
          actorsMap.set(key, {
            actor: item.actor,
            actorName: item.actorName || item.actor,
            actorRole: item.actorRole || "utilizador",
            schoolName: item.schoolName,
          });
        }
      });
      const qActor = String(query.actor || "").trim().toLowerCase();
      const qRole = String(query.role || "").trim().toLowerCase();
      const qSchool = String(query.school || "").trim().toLowerCase();
      if (qActor) scoped = scoped.filter((i) => String(i.actor || "").toLowerCase() === qActor);
      if (qRole) scoped = scoped.filter((i) => String(i.actorRole || "").toLowerCase().includes(qRole));
      if (qSchool) scoped = scoped.filter((i) => String(i.schoolName || "").toLowerCase().includes(qSchool));
    }

    return {
      logs: scoped.slice().reverse(),
      availableActors: isAdmin ? Array.from(actorsMap.values()) : [],
    };
  };

  // GET /api/admin/audit-logs — Admin sees all + availableActors; diretor/professor strictly own records
  app.get("/api/admin/audit-logs", sensitiveApiLimiter, async (req, res) => {
    const auth = await authenticateScopedAuditActor(req, res);
    if (!auth.ok) return;
    const mapped = mapRawStoreLogsToAdminItems(auditLogsStore);
    const { logs, availableActors } = filterAuditItemsForScope(mapped, auth, req.query);
    res.json({
      success: true,
      count: logs.length,
      logs,
      availableActors,
      scope: auth.actorRole === "admin" ? "all" : "self",
    });
  });

  // GET /api/guardian/audit-logs — Strictly own records for guardian / encarregado
  app.get("/api/guardian/audit-logs", sensitiveApiLimiter, async (req, res) => {
    const auth = await authenticateScopedAuditActor(req, res);
    if (!auth.ok) return;
    const mapped = mapRawStoreLogsToAdminItems(auditLogsStore);
    const own = mapped
      .filter((item) => {
        const idLow = String(item.actorId || item.actor || "").trim().toLowerCase();
        return Boolean(auth.actorEmail && idLow === auth.actorEmail);
      })
      .reverse();
    res.json({
      success: true,
      count: own.length,
      logs: own,
      availableActors: [],
      scope: "self",
    });
  });

  // GET /api/admin/audit-logs/extract-pdf — Generates A4 Estrato de Auditoria PDF with strict role isolation
  app.get("/api/admin/audit-logs/extract-pdf", sensitiveApiLimiter, async (req, res) => {
    const auth = await authenticateScopedAuditActor(req, res);
    if (!auth.ok) return;

    const fromDate = String(req.query.from || "").trim();
    const toDate = String(req.query.to || "").trim();
    const pageFilter = String(req.query.page || "").trim();
    const isPreview = String(req.query.preview || "") === "1";

    const ymdRe = /^\d{4}-\d{2}-\d{2}$/;
    if ((fromDate && !ymdRe.test(fromDate)) || (toDate && !ymdRe.test(toDate))) {
      return res.status(400).json({ success: false, error: "Datas inválidas. Use o formato YYYY-MM-DD." });
    }
    if (fromDate && toDate && fromDate > toDate) {
      return res.status(400).json({ success: false, error: "A data inicial não pode ser posterior à data final." });
    }

    const mapped = mapRawStoreLogsToAdminItems(auditLogsStore);
    const { logs } = filterAuditItemsForScope(mapped, auth, req.query);
    const enriched = enrichAndFilterAuditEntries(logs, { fromDate, toDate, pageFilter });

    try {
      const { jsPDF } = await import("jspdf");
      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const pageW = 210;
      const pageH = 297;
      const marginX = 16;
      const innerW = pageW - marginX * 2;
      const issuedStr = formatAuditDateTimePt(Date.now()).split(",")[0];
      const actorTitle =
        auth.actorRole === "admin" && req.query.actor
          ? String(req.query.actor)
          : auth.actorEmail || "Utilizador SIGRE";

      const drawHeader = () => {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(14);
        doc.setTextColor(224, 90, 79);
        doc.text("SIGRE", marginX, 20);
        doc.setTextColor(31, 31, 31);
        doc.setFont("times", "bold");
        doc.setFontSize(13);
        doc.text("Estrato de Auditoria", marginX + 20, 20);
        doc.setFontSize(11);
        doc.text(actorTitle, pageW - marginX, 20, { align: "right" });
        doc.setDrawColor(31, 31, 31);
        doc.setLineWidth(0.5);
        doc.line(marginX, 25, pageW - marginX, 25);
        doc.setFont("times", "bold");
        doc.setFontSize(9.5);
        doc.text(`Data de Emissão: ${issuedStr}`, pageW - marginX, 32, { align: "right" });
      };

      const colWidths = [34, 30, innerW - 88, 24];
      const colHeaders = ["Data", "Página", "Assunto", "Duração"];
      const drawTableHead = (topY: number) => {
        doc.setFont("times", "bold");
        doc.setFontSize(9.5);
        doc.setTextColor(31, 31, 31);
        let cx = marginX;
        colHeaders.forEach((h, i) => {
          doc.text(h, cx + colWidths[i] / 2, topY, { align: "center" });
          cx += colWidths[i];
        });
        doc.setDrawColor(225, 227, 232);
        doc.setLineWidth(0.25);
        doc.line(marginX, topY + 2.5, pageW - marginX, topY + 2.5);
      };

      drawHeader();
      let y = 42;
      drawTableHead(y);
      y += 8;

      doc.setFont("times", "normal");
      doc.setFontSize(8.5);
      const rows = enriched.entries.slice(0, 300);
      if (rows.length === 0) {
        doc.text("Sem registos no período seleccionado.", pageW / 2, y + 6, { align: "center" });
      } else {
        rows.forEach((row) => {
          const lines = doc.splitTextToSize(String(row.summaryText || "-"), colWidths[2] - 4);
          const rowH = Math.max(7, lines.length * 4 + 2.5);
          if (y + rowH > pageH - 22) {
            doc.addPage();
            drawHeader();
            y = 42;
            drawTableHead(y);
            y += 8;
            doc.setFont("times", "normal");
            doc.setFontSize(8.5);
          }
          let cx = marginX;
          doc.text(String(row.displayTimestamp || "-"), cx + colWidths[0] / 2, y, { align: "center" });
          cx += colWidths[0];
          doc.text(String(row.resolvedPage || "-"), cx + colWidths[1] / 2, y, { align: "center" });
          cx += colWidths[1];
          doc.text(lines, cx + colWidths[2] / 2, y, { align: "center" });
          cx += colWidths[2];
          doc.text(String(row.durationLabel || "-"), cx + colWidths[3] / 2, y, { align: "center" });
          y += rowH;
        });
      }

      const totalPages = doc.getNumberOfPages();
      for (let p = 1; p <= totalPages; p++) {
        doc.setPage(p);
        doc.setFillColor(224, 90, 79);
        doc.rect(marginX, pageH - 14, 1.3, 5, "F");
        doc.setFont("times", "normal");
        doc.setFontSize(8.5);
        doc.setTextColor(60, 64, 67);
        doc.text(`página ${p} de ${totalPages}`, marginX + 4, pageH - 10.2);
      }

      const pdfBuffer = Buffer.from(doc.output("arraybuffer"));
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `${isPreview ? "inline" : "attachment"}; filename="estrato-auditoria.pdf"`
      );
      res.send(pdfBuffer);
    } catch (err) {
      console.error("[SIGRE Audit PDF] Erro ao gerar extracto:", err);
      res.status(500).json({ success: false, error: "Erro interno ao gerar extracto em PDF." });
    }
  });

  // ============================================================================
  // VALIDAÇÃO DUAL SIMULTÂNEA (BACKEND + FRONTEND PARITY)
  // ============================================================================
  app.post("/api/validate/student", (req, res) => {
    const { nomeCompleto, biOuCedula, tipoDocumento, dataNascimento, nomeEscola } = req.body;
    const errors: string[] = [];

    const nameVal = validateFullName(nomeCompleto || "");
    if (!nameVal.isValid && nameVal.error) errors.push(nameVal.error);

    const normDocType = String(tipoDocumento || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase();
    const normBiRaw = String(biOuCedula || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase();
    const isNoDoc =
      normDocType === "sem documento" ||
      normDocType === "sem bi" ||
      normDocType.includes("sem documento") ||
      normDocType.includes("pendente") ||
      normDocType.includes("nao possui");
    const isBiPlaceholder =
      !normBiRaw ||
      normBiRaw === "sem documento" ||
      normBiRaw === "sem bi" ||
      normBiRaw === "n/a" ||
      normBiRaw === "na" ||
      normBiRaw === "-" ||
      normBiRaw === "—" ||
      normBiRaw.startsWith("pendente");

    if (!isNoDoc && (normDocType === "bi" || (!normDocType && !isBiPlaceholder))) {
      const biVal = validateAngolaBI(isBiPlaceholder ? "" : String(biOuCedula || ""));
      if (!biVal.isValid && biVal.error) errors.push(biVal.error);
    }

    if (dataNascimento) {
      const bVal = validateBirthDate(dataNascimento);
      if (!bVal.isValid && bVal.error) errors.push(bVal.error);
    }

    if (!nomeEscola || !String(nomeEscola).trim()) {
      errors.push("A instituição escolar é obrigatória.");
    }

    if (errors.length > 0) {
      return res.status(422).json({ isValid: false, errors, layer: "backend" });
    }

    res.json({ isValid: true, layer: "backend", sanitizedValue: nameVal.sanitizedValue });
  });

  app.post("/api/validate/teacher", (req, res) => {
    const { nomeCompleto, biNif, telefone, email, nomeEscola } = req.body;
    const errors: string[] = [];

    const nameVal = validateFullName(nomeCompleto || "");
    if (!nameVal.isValid && nameVal.error) errors.push(nameVal.error);

    const biVal = validateAngolaBI(biNif || "");
    if (!biVal.isValid && biVal.error) errors.push(biVal.error);

    const phoneVal = validateAngolaPhone(telefone || "");
    if (!phoneVal.isValid && phoneVal.error) errors.push(phoneVal.error);

    if (email) {
      const emailVal = validateEmail(email, false);
      if (!emailVal.isValid && emailVal.error) errors.push(emailVal.error);
    }

    if (!nomeEscola || !String(nomeEscola).trim()) {
      errors.push("A instituição escolar onde leciona é obrigatória.");
    }

    if (errors.length > 0) {
      return res.status(422).json({ isValid: false, errors, layer: "backend" });
    }

    res.json({ isValid: true, layer: "backend" });
  });

  app.post("/api/validate/grade", (req, res) => {
    const { nota, trimestre, studentId } = req.body;
    const errors: string[] = [];

    const gVal = validateGrade(nota);
    if (!gVal.isValid && gVal.error) errors.push(gVal.error);

    const tVal = validateTrimestre(trimestre);
    if (!tVal.isValid && tVal.error) errors.push(tVal.error);

    if (!studentId) errors.push("O identificador do estudante é obrigatório.");

    if (errors.length > 0) {
      return res.status(422).json({ isValid: false, errors, layer: "backend" });
    }

    res.json({ isValid: true, layer: "backend", sanitizedNota: gVal.sanitizedValue });
  });

  // ============================================================================
  // IDOR PROTECTION & ACCESS CONTROL MIDDLEWARE
  // ============================================================================
  app.post("/api/security/verify-access", (req, res) => {
    const { actor, target, action = "READ" } = req.body;

    if (!actor || actor.role === "visitante") {
      auditLogsStore.push({
        id: `idor-${Date.now()}`,
        action: "SECURITY_IDOR_VIOLATION",
        severity: "CRITICAL",
        actorId: "visitante-anonimo",
        actorRole: "visitante",
        details: `[IDOR BLOQUEADO] Tentativa de acesso não autenticado a ${target?.type} ID: ${target?.id}`,
        timestamp: new Date().toISOString(),
        ipAddress: getClientIp(req),
      });
      return res.status(403).json({
        allowed: false,
        error: "Acesso negado: Autenticação obrigatória para aceder a este registo.",
        violationType: "PUBLIC_DENIED",
      });
    }

    // Admin has global privileges
    if (actor.role === "admin") {
      return res.json({ allowed: true });
    }

    // Student role: can only access their own object
    if (actor.role === "estudante") {
      const isSelf = (actor.studentId && actor.studentId === target?.id) ||
                     (actor.studentId && actor.studentId === target?.studentId) ||
                     (actor.id && actor.id === target?.ownerUserId);

      if (action !== "READ" || !isSelf) {
        auditLogsStore.push({
          id: `idor-${Date.now()}`,
          action: "SECURITY_IDOR_VIOLATION",
          severity: "CRITICAL",
          actorId: actor.id,
          actorRole: actor.role,
          details: `[IDOR BLOQUEADO] Estudante ${actor.name || actor.id} tentou aceder/modificar registo alheio ${target?.id}`,
          timestamp: new Date().toISOString(),
          ipAddress: getClientIp(req),
        });
        return res.status(403).json({
          allowed: false,
          error: "Violação de Segurança (IDOR): Não possui autorização para aceder a registos de outro estudante.",
          violationType: "UNAUTHORIZED_CROSS_STUDENT",
        });
      }
      return res.json({ allowed: true });
    }

    // Director / Teacher: must match school
    if (actor.role === "diretor" || actor.role === "professor") {
      const actorSchool = (actor.schoolId || actor.schoolName || "").trim().toLowerCase();
      const targetSchool = (target?.schoolId || target?.schoolName || "").trim().toLowerCase();

      if (targetSchool && actorSchool && targetSchool !== actorSchool) {
        auditLogsStore.push({
          id: `idor-${Date.now()}`,
          action: "SECURITY_IDOR_VIOLATION",
          severity: "CRITICAL",
          actorId: actor.id,
          actorRole: actor.role,
          details: `[IDOR BLOQUEADO] ${actor.role} da escola "${actorSchool}" tentou aceder a recurso da escola "${targetSchool}"`,
          timestamp: new Date().toISOString(),
          ipAddress: getClientIp(req),
        });
        return res.status(403).json({
          allowed: false,
          error: "Violação de Segurança (IDOR): Acesso negado a registos de outra instituição escolar.",
          violationType: "UNAUTHORIZED_CROSS_SCHOOL",
        });
      }
      return res.json({ allowed: true });
    }

    res.status(403).json({ allowed: false, error: "Acesso negado: Perfil não autorizado." });
  });

  // ============================================================================
  // TRANSACTIONS & ROLLBACK MANAGEMENT (ATOMIC STATE RECOVERY)
  // ============================================================================
  app.get("/api/transactions", sensitiveApiLimiter, requirePrivilegedReadAction, (req, res) => {
    const limit = Math.min(50, Math.max(1, parseInt((req.query.limit as string) || "20", 10)));
    res.json({
      success: true,
      count: serverTransactionsStore.length,
      transactions: serverTransactionsStore.slice(-limit).reverse(),
    });
  });

  app.post("/api/transactions", sensitiveApiLimiter, (req, res) => {
    const { entityType, entityId, action, description, authorId, authorName, authorRole, previousState, newState } = req.body;
    const tx: ServerTransaction = {
      id: `tx-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      timestamp: new Date().toISOString(),
      entityType: entityType || "student",
      entityId: String(entityId || "unknown"),
      action: action || "UPDATE",
      description: description || "Operação cadastral",
      authorId: String(authorId || "sys"),
      authorName: authorName || "Administrador",
      authorRole: authorRole || "admin",
      previousState: previousState ? JSON.parse(JSON.stringify(previousState)) : null,
      newState: newState ? JSON.parse(JSON.stringify(newState)) : null,
      rolledBack: false,
    };

    serverTransactionsStore.push(tx);
    if (serverTransactionsStore.length > 500) serverTransactionsStore.shift();

    res.status(201).json({ success: true, transaction: tx });
  });

  app.post("/api/transactions/rollback", sensitiveApiLimiter, requirePrivilegedAdminAction, (req, res) => {
    const { transactionId, performerName = "Administrador", performerRole = "admin" } = req.body;
    const tx = serverTransactionsStore.find((t) => t.id === transactionId);

    if (!tx) {
      return res.status(404).json({ success: false, error: "Transação não encontrada no servidor." });
    }

    if (tx.rolledBack) {
      return res.status(400).json({
        success: false,
        error: `Transação já revertida em ${tx.rolledBackAt} por ${tx.rolledBackBy}.`,
      });
    }

    tx.rolledBack = true;
    tx.rolledBackAt = new Date().toISOString();
    tx.rolledBackBy = performerName;

    // Regista log de auditoria no servidor
    auditLogsStore.push({
      id: `audit-${Date.now()}`,
      action: "TRANSACTION_ROLLBACK",
      severity: "WARNING",
      actorId: performerName,
      actorRole: performerRole,
      targetId: tx.entityId,
      targetType: tx.entityType,
      details: `[ROLLBACK] Reversão executada com sucesso para a transação ${tx.id} (${tx.action} em ${tx.entityType} ID: ${tx.entityId}) por ${performerName}.`,
      timestamp: new Date().toISOString(),
      ipAddress: getClientIp(req),
    });

    res.json({
      success: true,
      message: `Rollback efetuado com sucesso para transação ${tx.id}.`,
      transaction: tx,
    });
  });

  // Active Real-time Video/Audio Meeting Rooms (Protected by sensitive limiter)
  app.get("/api/meetings/rooms", (req, res) => {
    res.json({ success: true, rooms: getRoomsList() });
  });

  // Query specific room status, presence, and active participants
  app.get("/api/meetings/rooms/:roomId", (req, res) => {
    const presence = getRoomPresence(req.params.roomId);
    if (!presence) {
      return res.json({ success: true, room: null, exists: false });
    }
    res.json({ success: true, room: presence, exists: true });
  });

  // HTTP Signaling fallback endpoint (for networks/proxies with WebSocket limitations)
  app.post("/api/meetings/rooms/:roomId/signal", (req, res) => {
    const { fromSocketId, targetSocketId, signalData, fromUser } = req.body;
    if (!fromSocketId || !targetSocketId || !signalData) {
      return res.status(400).json({ error: "Missing required signal parameters" });
    }
    const forwarded = dispatchHttpSignal(req.params.roomId, fromSocketId, targetSocketId, signalData, fromUser);
    res.json({ success: forwarded });
  });

  app.post("/api/meetings/rooms", sensitiveApiLimiter, (req, res) => {
    const { id, title, hostName, schoolName } = req.body;
    const roomId = id || `sigre-meet-${Math.random().toString(36).substring(2, 8)}`;
    const room = createOrGetRoom(roomId, title, hostName, schoolName);
    res.json({
      success: true,
      room: {
        id: room.id,
        title: room.title,
        hostName: room.hostName,
        schoolName: room.schoolName,
        createdAt: room.createdAt,
        participantCount: room.participants.size,
      },
    });
  });

  app.get("/api/apps/packages", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(getVerifiedPackagesCatalog(process.cwd()));
  });

  app.get("/api/apps/verify", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const targetUrl = String(req.query.url || "").trim();
    const rawPlatform = String(req.query.platform || "").trim().toLowerCase();
    const platform = rawPlatform === "apk" || rawPlatform === "exe" ? rawPlatform : null;
    if (!targetUrl || !platform) {
      return res.status(400).json({ ok: false, reason: "invalid_url" });
    }
    const result = await verifyExternalPackageBinary(targetUrl, platform);
    return res.json(result);
  });

  app.post(
    "/api/apps/upload",
    requirePrivilegedAdminAction,
    express.raw({ type: "application/octet-stream", limit: "250mb" }),
    (req, res) => {
      const actorEmail = String(
        (req as any).sigreAuth?.actorEmail || req.headers["x-admin-email"] || ""
      )
        .trim()
        .toLowerCase();
      if (actorEmail !== "dmedoquessua@gmail.com") {
        return res.status(403).json({
          success: false,
          error: "Apenas o administrador principal (dmedoquessua@gmail.com) pode publicar instaladores.",
        });
      }

      const rawFilename = String(
        req.query.filename || req.headers["x-package-filename"] || ""
      ).trim();
      const rawBytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const saved = saveVerifiedUploadedBinary(process.cwd(), rawFilename, rawBytes);
      if (saved.ok === false || "error" in saved) {
        return res.status(400).json({
          success: false,
          error: "error" in saved ? saved.error : "Falha na validação do instalador.",
        });
      }

      return res.json({
        success: true,
        uploaded: saved,
        catalog: getVerifiedPackagesCatalog(process.cwd()),
      });
    }
  );

  // Strict binary download endpoint — validates allowlist + path confinement + MZ/APK magic bytes, never falling back to SPA HTML
  const handleNativeBinaryDownload = (req: express.Request, res: express.Response) => {
    const requested = String(req.params.filename || "").trim();
    const resolved = resolveVerifiedLocalBinary(process.cwd(), requested);
    if (!resolved) {
      return res.status(404).json({
        success: false,
        error: "PACKAGE_NOT_BUILT",
        message: "Instalador nativo ainda não compilado neste servidor. Utilize o workflow GitHub Actions ou o script local de compilação.",
      });
    }

    const mimeType = getBinaryMimeType(resolved.filename);
    const isProbe = req.method === "HEAD" || req.query.probe === "1";
    const rangeHeader = String(req.headers.range || "").trim();
    const isPartialRangeRequest = Boolean(rangeHeader);

    res.setHeader("Content-Type", mimeType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Accept-Ranges", "bytes");

    // Só envia Content-Disposition: attachment no download real completo (evita que gestores de download capturem sondas HEAD/Range)
    if (!isProbe && !isPartialRangeRequest) {
      res.setHeader("Content-Disposition", `attachment; filename="${resolved.filename}"`);
    }

    if (req.method === "HEAD") {
      res.setHeader("Content-Length", resolved.sizeBytes);
      return res.status(200).end();
    }

    if (rangeHeader) {
      const m = rangeHeader.match(/^bytes=(\d+)-(\d*)$/i);
      if (m) {
        const start = parseInt(m[1], 10);
        const end = m[2] ? Math.min(parseInt(m[2], 10), resolved.sizeBytes - 1) : resolved.sizeBytes - 1;
        if (start >= 0 && start <= end && start < resolved.sizeBytes) {
          res.status(206);
          res.setHeader("Content-Range", `bytes ${start}-${end}/${resolved.sizeBytes}`);
          res.setHeader("Content-Length", end - start + 1);
          const stream = fs.createReadStream(resolved.filePath, { start, end });
          stream.on("error", () => {
            if (!res.headersSent) res.status(500).end();
            else res.end();
          });
          res.on("close", () => {
            if (!stream.destroyed) stream.destroy();
          });
          return stream.pipe(res);
        }
      }
    }

    res.setHeader("Content-Length", resolved.sizeBytes);
    return res.sendFile(resolved.filePath);
  };
  app.head("/downloads/:filename", handleNativeBinaryDownload);
  app.get("/downloads/:filename", handleNativeBinaryDownload);

  // Prevent any /downloads/* miss from falling through into SPA HTML
  app.use("/downloads", (_req, res) => {
    return res.status(404).json({
      success: false,
      error: "PACKAGE_NOT_FOUND",
    });
  });

  // Live OTA Version + Public Client Runtime Config (never exposes server secrets)
  const buildPublicRuntimePayload = () => {
    let appVersion = "2.4.0";
    let pkgBuildId = "";
    try {
      const pkgPath = path.join(process.cwd(), "package.json");
      if (fs.existsSync(pkgPath)) {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf-8"));
        const rawVer = String(pkg?.version || "").trim();
        if (rawVer && rawVer !== "0.0.0") appVersion = rawVer;
      }
    } catch {}

    let fileVersionMeta: Record<string, any> = {};
    for (const candidate of [
      path.join(process.cwd(), "dist", "version.json"),
      path.join(process.cwd(), "public", "version.json"),
    ]) {
      try {
        if (fs.existsSync(candidate)) {
          fileVersionMeta = JSON.parse(fs.readFileSync(candidate, "utf-8")) || {};
          if (fileVersionMeta.buildId) {
            pkgBuildId = String(fileVersionMeta.buildId);
          }
          break;
        }
      } catch {}
    }

    const rawSupabaseUrl = String(
      process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || fileVersionMeta.supabaseUrl || ""
    ).trim().replace(/\/+$/, "");
    const rawSupabaseAnonKey = String(
      process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || fileVersionMeta.supabaseAnonKey || ""
    ).trim();
    const serviceKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();

    let safeAnonKey = "";
    if (rawSupabaseAnonKey && rawSupabaseAnonKey !== serviceKey) {
      let isServiceRoleJwt = false;
      try {
        const parts = rawSupabaseAnonKey.split(".");
        if (parts.length >= 2) {
          const payload = JSON.parse(Buffer.from(parts[1], "base64").toString("utf-8"));
          if (String(payload?.role || "").toLowerCase() === "service_role") {
            isServiceRoleJwt = true;
          }
        }
      } catch {}
      if (!isServiceRoleJwt) {
        safeAnonKey = rawSupabaseAnonKey;
      }
    }

    const safeUrl = /^https:\/\/[a-z0-9.-]+/i.test(rawSupabaseUrl) ? rawSupabaseUrl : "";
    const envFirebaseAuth = String(process.env.VITE_SUPABASE_FIREBASE_AUTH || "").trim().toLowerCase();
    const resolvedFirebaseAuth =
      envFirebaseAuth === "true"
        ? true
        : envFirebaseAuth === "false"
        ? false
        : typeof fileVersionMeta.supabaseFirebaseAuth === "boolean"
        ? fileVersionMeta.supabaseFirebaseAuth
        : false;

    return {
      ok: true,
      version: String(fileVersionMeta.version || appVersion),
      buildId: pkgBuildId || `${appVersion}-${process.env.K_REVISION || "live"}`,
      builtAt: String(fileVersionMeta.builtAt || new Date().toISOString()),
      liveOrigin: "https://sigredmedoquessua.com",
      relayEnabled: isServerSupabaseConfigured(),
      ...(safeUrl && safeAnonKey
        ? {
            supabaseUrl: safeUrl,
            supabaseAnonKey: safeAnonKey,
            supabaseFirebaseAuth: resolvedFirebaseAuth,
          }
        : {}),
    };
  };

  let memoPublicRuntime: {
    payload: ReturnType<typeof buildPublicRuntimePayload>;
    etag: string;
    expiresAt: number;
  } | null = null;
  const RUNTIME_MEMO_TTL_MS = 30_000;

  const getCachedPublicRuntime = () => {
    const now = Date.now();
    if (!memoPublicRuntime || now >= memoPublicRuntime.expiresAt) {
      const payload = buildPublicRuntimePayload();
      const etag = computeWeakEtag(JSON.stringify(payload));
      memoPublicRuntime = { payload, etag, expiresAt: now + RUNTIME_MEMO_TTL_MS };
    }
    return memoPublicRuntime;
  };

  app.options("/version.json", (_req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.setHeader("Cache-Control", CACHE_CONTROL.PUBLIC_RUNTIME_VERSION);
    return res.status(204).end();
  });

  app.get("/version.json", (req, res) => {
    const { payload, etag } = getCachedPublicRuntime();
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Cache-Control", CACHE_CONTROL.PUBLIC_RUNTIME_VERSION);
    res.setHeader("ETag", etag);
    appendVaryHeader(res, "Accept-Encoding");
    if (isIfNoneMatchFresh(req.headers["if-none-match"], etag)) {
      return res.status(304).end();
    }
    return res.json(payload);
  });

  app.options("/api/runtime-config", (_req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.setHeader("Cache-Control", CACHE_CONTROL.PUBLIC_RUNTIME_VERSION);
    return res.status(204).end();
  });

  app.get("/api/runtime-config", (req, res) => {
    const { payload, etag } = getCachedPublicRuntime();
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Cache-Control", CACHE_CONTROL.PUBLIC_RUNTIME_VERSION);
    res.setHeader("ETag", etag);
    appendVaryHeader(res, "Accept-Encoding");
    if (isIfNoneMatchFresh(req.headers["if-none-match"], etag)) {
      return res.status(304).end();
    }
    return res.json(payload);
  });

  // SEO files: robots.txt and sitemap.xml
  app.get("/robots.txt", (req, res) => {
    const pub = path.join(process.cwd(), "public", "robots.txt");
    const dist = path.join(process.cwd(), "dist", "robots.txt");
    const target = fs.existsSync(pub) ? pub : dist;
    res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
    res.type("text/plain").sendFile(target);
  });

  app.get("/sitemap.xml", (req, res) => {
    const pub = path.join(process.cwd(), "public", "sitemap.xml");
    const dist = path.join(process.cwd(), "dist", "sitemap.xml");
    const target = fs.existsSync(pub) ? pub : dist;
    res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
    res.type("application/xml").sendFile(target);
  });

  // Clear JSON error handler for oversized payloads (> 100 MB) and malformed JSON bodies
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err?.type === "entity.too.large" || err?.status === 413) {
      return res.status(413).json({
        success: false,
        error: "PAYLOAD_TOO_LARGE",
        message: "O tamanho do pedido excede o limite de 100 MB do servidor. Envie os dados em lotes menores.",
        status: 413,
      });
    }
    if (err?.type === "entity.parse.failed" || err instanceof SyntaxError) {
      return res.status(400).json({
        success: false,
        error: "INVALID_JSON",
        message: "Formato JSON inválido no pedido enviado ao servidor.",
        status: 400,
      });
    }
    next(err);
  });

  // Create HTTP server for both Express and WebSocket upgrades
  const httpServer = http.createServer(app);

  // Mount INIDE Curricular Materials API (upload, proxy, cache, Range streaming)
  registerInideMaterialsRoutes(app, {
    getMaterials: () => Array.isArray(networkStore.inideMaterials) ? networkStore.inideMaterials : [],
    setMaterials: (next) => {
      networkStore.inideMaterials = next;
    },
    persistStore: (syncImmediate = true) => {
      persistNetworkStore(syncImmediate);
    },
    authenticateRequest: authenticatePrivilegedRequest,
    resolveUserSchoolByEmail: (email: string) => {
      const e = String(email || "").trim().toLowerCase();
      if (!e) return "";
      const dir = (networkStore.directors || []).find((d: any) => String(d?.email || d?.registrationData?.emailPessoal || "").trim().toLowerCase() === e);
      if (dir?.schoolName) return String(dir.schoolName);
      const usr = (networkStore.users || []).find((u: any) => String(u?.email || "").trim().toLowerCase() === e);
      return String(usr?.schoolName || usr?.school || "");
    },
  });

  // Mount Public Quick Services (NO Selo Digital/QR) & Demands/Announcements RBAC API
  const resolveSchoolMetaForActor = (email: string): { schoolId?: string; schoolName?: string } => {
    const e = String(email || "").trim().toLowerCase();
    if (!e) return {};
    const dir = (networkStore.directors || []).find(
      (d: any) => String(d?.email || d?.registrationData?.emailPessoal || "").trim().toLowerCase() === e
    );
    if (dir?.schoolName || dir?.schoolId) {
      return {
        schoolId: dir.schoolId || dir.registrationData?.escolaId || undefined,
        schoolName: String(dir.schoolName || dir.registrationData?.nomeEscola || "").trim() || undefined,
      };
    }
    const tch = (networkStore.teachers || []).find(
      (t: any) => String(t?.email || t?.registrationData?.email || "").trim().toLowerCase() === e
    );
    if (tch?.schoolName || tch?.schoolId) {
      return {
        schoolId: tch.schoolId || tch.registrationData?.escolaId || undefined,
        schoolName: String(tch.schoolName || tch.registrationData?.nomeEscola || "").trim() || undefined,
      };
    }
    const usr = (networkStore.users || []).find(
      (u: any) => String(u?.email || "").trim().toLowerCase() === e
    );
    if (usr?.schoolName || usr?.schoolId) {
      return {
        schoolId: usr.schoolId || undefined,
        schoolName: String(usr.schoolName || usr.school || "").trim() || undefined,
      };
    }
    return {};
  };

  registerDemandsAndPortalRoutes(app, {
    getDemands: () => (Array.isArray(networkStore.demands) ? networkStore.demands : []),
    setDemands: (next) => {
      networkStore.demands = next;
    },
    getDeclarations: () => (Array.isArray(networkStore.declarations) ? networkStore.declarations : []),
    setDeclarations: (next) => {
      networkStore.declarations = next;
    },
    getSchools: () => (Array.isArray(networkStore.schools) ? networkStore.schools : []),
    persistStore: (syncImmediate = true) => {
      persistNetworkStore(syncImmediate);
    },
    writeAuditLog: (entry) => {
      auditLogsStore.push({
        id: `dmd-aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        action: entry.action,
        severity: entry.severity,
        actorId: entry.actorId,
        actorRole: entry.actorRole,
        details: entry.details,
        timestamp: new Date().toISOString(),
        ipAddress: entry.ipAddress,
      });
      if (auditLogsStore.length > 500) auditLogsStore.shift();
    },
    getClientIp: (req) => getClientIp(req),
    resolveActor: async (req, res, opts) => {
      const authHeader = String(req.headers["authorization"] || "").trim();
      const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
      const label = opts?.label || "esta operação";

      const hasSigreToken = Boolean(
        String(req.headers["x-sigre-session"] || "").trim() ||
        String(req.headers.cookie || "").includes("sigre_session=")
      );
      if (hasSigreToken) {
        const sigreResolved = await resolveSigreSessionOrFirebaseActor(req, {
          getNetworkStore: () => networkStore,
          verifyFirebaseIdToken,
        });
        if (sigreResolved.ok) {
          const a = sigreResolved.actor;
          const schoolMeta = resolveSchoolMetaForActor(a.email);
          const sub = resolveActorSubRoles(a.email || "", a.role, req);
          return {
            ok: true,
            actorEmail: a.email || a.uid,
            actorRole: a.role,
            actorAdminRole: a.adminRole || sub.adminRole,
            actorSchoolRole: a.schoolRole || sub.schoolRole,
            actorSchoolId: a.schoolId || schoolMeta.schoolId,
            actorSchoolName: a.schoolName || schoolMeta.schoolName,
            verified: true,
          };
        }
      }

      if (bearerMatch && bearerMatch[1]) {
        try {
          const identity = await verifyFirebaseIdToken(bearerMatch[1].trim());
          const schoolMeta = resolveSchoolMetaForActor(identity.email);
          const sub = resolveActorSubRoles(identity.email || "", identity.role, req);
          return {
            ok: true,
            actorEmail: identity.email || identity.uid,
            actorRole: identity.role,
            actorAdminRole: sub.adminRole,
            actorSchoolRole: sub.schoolRole,
            actorSchoolId: schoolMeta.schoolId,
            actorSchoolName: schoolMeta.schoolName,
            verified: true,
          };
        } catch (err: any) {
          res.status(401).json({
            success: false,
            error: `Sessão inválida ou expirada (${err?.message || "token rejeitado"}). Inicie sessão novamente.`,
          });
          return null;
        }
      }

      if (isStrictAuthRequired()) {
        res.status(401).json({
          success: false,
          error: `Autenticação obrigatória para ${label}.`,
        });
        return null;
      }

      const clientToken = String(req.headers["x-sigre-client-request"] || "");
      const secFetchSite = String(req.headers["sec-fetch-site"] || "").toLowerCase();
      if (clientToken !== "sigre-quessua-2026" && secFetchSite !== "same-origin") {
        res.status(403).json({
          success: false,
          error: `Acesso negado: ${label} requer sessão institucional ou origem verificada.`,
        });
        return null;
      }

      const actorEmail = String(req.headers["x-admin-email"] || req.headers["x-sigre-actor-email"] || "dev-local").trim();
      const actorRole = String(req.headers["x-sigre-actor-role"] || (opts?.allowReadOnlyRoles ? "admin" : "")).trim().toLowerCase() || "admin";
      const headerSchoolId = String(req.headers["x-sigre-actor-school-id"] || "").trim() || undefined;
      const headerSchoolName = String(req.headers["x-sigre-actor-school-name"] || "").trim() || undefined;
      const lookedUp = resolveSchoolMetaForActor(actorEmail);
      const sub = resolveActorSubRoles(actorEmail, actorRole, req);

      return {
        ok: true,
        actorEmail,
        actorRole,
        actorAdminRole: sub.adminRole,
        actorSchoolRole: sub.schoolRole,
        actorSchoolId: headerSchoolId || lookedUp.schoolId,
        actorSchoolName: headerSchoolName || lookedUp.schoolName,
        verified: false,
      };
    },
  });

  // Register authenticated SIGRE session & Supabase server relay bridge routes
  registerSupabaseRelayAndAuthRoutes(app, {
    getNetworkStore: () => networkStore as any,
    persistNetworkStore: (syncImmediate = true) => {
      persistNetworkStore(syncImmediate);
    },
    verifyFirebaseIdToken,
    getClientIp: (req) => getClientIp(req),
    writeAuditLog: (entry) => {
      auditLogsStore.push({
        id: `sb-aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        action: entry.action,
        severity: entry.severity,
        actorId: entry.actorId,
        actorRole: entry.actorRole,
        details: entry.details,
        timestamp: new Date().toISOString(),
        ipAddress: entry.ipAddress,
      });
      if (auditLogsStore.length > 500) auditLogsStore.shift();
    },
  });

  // Setup WebSocket signaling server for WebRTC Video & Audio calls
  setupSignalingServer(httpServer);

  // Vite middleware setup
  if (process.env.NODE_ENV !== "production") {
    const hmrDisabled = process.env.DISABLE_HMR === "true";
    const vite = await createViteServer({
      server: {
        allowedHosts: true,
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(
      express.static(distPath, {
        maxAge: "1y",
        immutable: true,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith("index.html")) {
            res.setHeader("Cache-Control", "public, max-age=0, s-maxage=86400, stale-while-revalidate=604800");
          } else {
            res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          }
        },
      })
    );
    app.get("*", (req, res) => {
      res.setHeader("Cache-Control", "public, max-age=0, s-maxage=86400, stale-while-revalidate=604800");
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server with WebRTC signaling running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("[Server] Fatal error during startup:", err);
  process.exit(1);
});
