import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { encodePasswordVerifier, matchesVerifierHash } from '../src/utils/passwordHash';

export const OFFICIAL_MASTER_ADMIN_EMAIL = 'dmedoquessua@gmail.com';
const SESSION_COOKIE_NAME = 'sigre_session';
const SESSION_TTL_SECONDS = 86400; // 24h sliding window refreshed automatically on active sessions

function deriveStableSessionSecret(): string {
  const explicit = String(process.env.SIGRE_SESSION_SECRET || '').trim();
  if (explicit) return explicit;
  const seedParts = [
    String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
    String(process.env.SIGRE_ADMIN_RESTORE_CODE || '').trim(),
    String(process.env.VITE_FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECT_ID || '').trim(),
    String(process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim(),
  ].filter(Boolean);
  if (seedParts.length > 0) {
    return crypto
      .createHmac('sha256', seedParts.join('::'))
      .update('sigre-quessua-session-secret-v2')
      .digest('hex');
  }
  // Persist generated dev/preview secret locally (0600, gitignored) so server restarts never invalidate cookies
  try {
    const secretFile = path.join(process.cwd(), 'data', '.sigre-session-secret');
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf-8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.mkdirSync(path.dirname(secretFile), { recursive: true });
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const RUNTIME_SESSION_SECRET = deriveStableSessionSecret();

export interface SigreServerActor {
  uid: string;
  email: string;
  role: 'admin' | 'diretor' | 'professor' | string;
  scope?: 'administracao' | 'escola' | string;
  adminRole?: string;
  schoolRole?: string;
  schoolId?: string;
  schoolName?: string;
  status: string;
  isDme: boolean;
  isMasterAdmin: boolean;
  hasProfile: boolean;
  authMethod: 'sigre_session' | 'firebase_jwt';
}

export interface VerifiedFirebaseTokenSummary {
  uid: string;
  email: string;
  emailVerified: boolean;
  role: string;
}

export interface SupabaseRelayDeps {
  getNetworkStore: () => Record<string, any>;
  persistNetworkStore: (syncImmediate?: boolean) => void;
  verifyFirebaseIdToken: (token: string) => Promise<VerifiedFirebaseTokenSummary>;
  getClientIp: (req: express.Request) => string;
  writeAuditLog: (entry: {
    action: string;
    severity: string;
    actorId: string;
    actorRole: string;
    details: string;
    ipAddress: string;
  }) => void;
}

export const RELAY_ALLOWED_TABLES = new Set<string>([
  'schools',
  'directors',
  'dme_staff',
  'staff',
  'teachers',
  'students',
  'users',
  'admins',
  'applications',
  'homologacoes',
  'quick_requests',
  'efectividade',
  'declaracao_servico',
  'grades',
  'attendance',
  'student_attendance',
  'teacher_attendance',
  'attendance_notes',
  'announcements',
  'announcement_receipts',
  'rooms',
  'classes',
  'periodos',
  'turmas',
  'notas_alunos',
  'mini_pautas_trimestrais',
  'mini_pautas_disciplinas',
  'pautas_finais',
  'notificacoes_operacionais',
  'chat_channels',
  'chat_conversations',
  'chat_participants',
  'chat_messages',
  'chat_notes',
  'guias_ferias',
  'guias_colocacao',
  'fichas_avaliacao',
  'cadastro_docente',
  'tombstones',
  'audit_logs',
  'stats',
  'backups',
  'meetings',
  'meeting_participants',
  'meeting_signals',
  'meeting_chat',
  'system_health',
]);

const RELAY_ALLOWED_RPCS = new Set<string>([
  'sigre_connection_health',
  'get_sigre_badge_counts',
  'sigre_increment_dashboard_stats',
  'sigre_approve_user_account',
  'sigre_public_list_schools_for_signup',
  'sigre_chat_toggle_reaction',
  'sigre_chat_mark_conversation_read',
  'matricular_aluno_com_limite',
  'sigre_join_meeting_by_code',
]);

const SCHOOL_SCOPED_OPERATIONAL_TABLES = new Set<string>([
  'teachers',
  'students',
  'staff',
  'rooms',
  'classes',
  'periodos',
  'turmas',
  'notas_alunos',
  'mini_pautas_trimestrais',
  'mini_pautas_disciplinas',
  'pautas_finais',
  'grades',
  'attendance',
  'student_attendance',
  'teacher_attendance',
  'attendance_notes',
  'efectividade',
  'declaracao_servico',
  'guias_ferias',
  'guias_colocacao',
  'fichas_avaliacao',
  'cadastro_docente',
  'notificacoes_operacionais',
]);

const TEACHER_WRITABLE_TABLES = new Set<string>([
  'students',
  'quick_requests',
  'notas_alunos',
  'mini_pautas_trimestrais',
  'mini_pautas_disciplinas',
  'grades',
  'attendance',
  'student_attendance',
  'teacher_attendance',
  'attendance_notes',
  'efectividade',
  'declaracao_servico',
  'notificacoes_operacionais',
  'chat_channels',
  'chat_conversations',
  'chat_participants',
  'chat_messages',
  'chat_notes',
  'announcement_receipts',
  'meetings',
  'meeting_participants',
  'meeting_signals',
  'meeting_chat',
  'tombstones',
]);

const CHAT_AND_MEETINGS_TABLES = new Set<string>([
  'chat_channels',
  'chat_conversations',
  'chat_participants',
  'chat_messages',
  'chat_notes',
  'meetings',
  'meeting_participants',
  'meeting_signals',
  'meeting_chat',
]);

let cachedSupabaseAdmin: SupabaseClient | null = null;
let cachedSupabaseAdminKey = '';
let cachedVersionSupabaseConfig: { url: string; anonKey: string; loadedAt: number } | null = null;

function readPublicSupabaseConfig(): { url: string; anonKey: string } {
  const envUrl = String(process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const envAnon = String(process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '').trim();
  if (/^https:\/\/[a-z0-9.-]+/i.test(envUrl) && envAnon.length > 10) {
    return { url: envUrl, anonKey: envAnon };
  }
  const now = Date.now();
  if (!cachedVersionSupabaseConfig || now - cachedVersionSupabaseConfig.loadedAt > 60_000) {
    let fileUrl = '';
    let fileAnon = '';
    for (const candidate of [
      path.join(process.cwd(), 'dist', 'version.json'),
      path.join(process.cwd(), 'public', 'version.json'),
    ]) {
      try {
        if (fs.existsSync(candidate)) {
          const parsed = JSON.parse(fs.readFileSync(candidate, 'utf-8')) || {};
          fileUrl = String(parsed.supabaseUrl || '').trim().replace(/\/+$/, '');
          fileAnon = String(parsed.supabaseAnonKey || '').trim();
          if (fileUrl) break;
        }
      } catch {}
    }
    cachedVersionSupabaseConfig = { url: fileUrl, anonKey: fileAnon, loadedAt: now };
  }
  return {
    url: /^https:\/\/[a-z0-9.-]+/i.test(envUrl) ? envUrl : cachedVersionSupabaseConfig.url,
    anonKey: envAnon || cachedVersionSupabaseConfig.anonKey,
  };
}

export function isServerSupabaseConfigured(): boolean {
  const url = readPublicSupabaseConfig().url;
  const key = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return /^https:\/\/[a-z0-9.-]+/i.test(url) && key.length > 20;
}

export function getSupabaseAdminClient(): SupabaseClient | null {
  const url = readPublicSupabaseConfig().url;
  const key = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!/^https:\/\/[a-z0-9.-]+/i.test(url) || key.length < 20) {
    return null;
  }
  const cacheSig = `${url}::${key.slice(0, 12)}`;
  if (!cachedSupabaseAdmin || cachedSupabaseAdminKey !== cacheSig) {
    cachedSupabaseAdmin = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    cachedSupabaseAdminKey = cacheSig;
  }
  return cachedSupabaseAdmin;
}

function extractBearerToken(req: express.Request): string {
  const authHeader = String(req.headers['authorization'] || '').trim();
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match?.[1] ? match[1].trim() : '';
}

function getSupabaseUserJwtClient(req: express.Request): SupabaseClient | null {
  const bearer = extractBearerToken(req);
  if (!bearer || bearer.split('.').length < 3) return null;
  const { url, anonKey } = readPublicSupabaseConfig();
  if (!/^https:\/\/[a-z0-9.-]+/i.test(url) || !anonKey) return null;
  return createClient(url, anonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${bearer}`,
      },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

function getSupabaseRelayClientForRequest(req: express.Request): {
  client: SupabaseClient | null;
  mode: 'service_role' | 'user_jwt' | 'none';
} {
  const admin = getSupabaseAdminClient();
  if (admin) return { client: admin, mode: 'service_role' };
  const userClient = getSupabaseUserJwtClient(req);
  if (userClient) return { client: userClient, mode: 'user_jwt' };
  return { client: null, mode: 'none' };
}

const TABLE_TO_STORE_KEY: Record<string, string> = {
  schools: 'schools',
  directors: 'directors',
  dme_staff: 'dmeStaff',
  staff: 'staff',
  teachers: 'teachers',
  students: 'students',
  users: 'users',
  applications: 'applications',
  homologacoes: 'homologacoes',
  quick_requests: 'quickRequests',
  efectividade: 'efectividade',
  declaracao_servico: 'declaracaoServico',
  announcements: 'announcements',
  rooms: 'rooms',
  classes: 'classes',
  periodos: 'periodos',
  turmas: 'turmas',
  notas_alunos: 'notasAlunos',
  mini_pautas_trimestrais: 'miniPautasTrimestrais',
  mini_pautas_disciplinas: 'miniPautasDisciplinas',
  pautas_finais: 'pautasFinais',
  notificacoes_operacionais: 'notificacoesOperacionais',
  guias_ferias: 'guiasFerias',
  guias_colocacao: 'guiasColocacao',
  fichas_avaliacao: 'fichasAvaliacao',
  cadastro_docente: 'cadastroDocente',
  grades: 'grades',
  attendance: 'attendance',
  student_attendance: 'studentAttendance',
  teacher_attendance: 'teacherAttendance',
  attendance_notes: 'attendanceNotes',
  tombstones: 'tombstones',
  audit_logs: 'auditLogs',
};

function getStoreCollectionArray(store: Record<string, any>, table: string): any[] {
  const key = TABLE_TO_STORE_KEY[table] || `relay_${table}`;
  if (!Array.isArray(store[key])) {
    store[key] = [];
  }
  return store[key];
}

function wrapStoreItemAsSupabaseRow(item: any): Record<string, any> {
  if (!item || typeof item !== 'object') return { id: '', data: {}, updated_at: new Date().toISOString() };
  const id = String(item.id || item.userId || item.email || '').trim();
  const updatedAt = item.updatedAt || item.updated_at || new Date().toISOString();
  return {
    id,
    school_id: item.schoolId || item.school_id || item.escolaId || null,
    email: item.email || null,
    status: item.status || null,
    updated_at: updatedAt,
    updated_at_ms: Number(item._updatedAt || item.updated_at_ms || Date.parse(String(updatedAt)) || Date.now()),
    data: { ...item, id },
  };
}

function matchesNetworkStoreFilters(
  item: Record<string, any>,
  filters?: Array<{ field?: string; col?: string; op?: string; value: any }>
): boolean {
  if (!Array.isArray(filters) || filters.length === 0) return true;
  for (const f of filters) {
    if (!f || f.value === undefined || f.value === null) continue;
    const key = String(f.field || f.col || '').trim();
    if (!key) continue;
    const camelKey = key.replace(/_([a-z])/g, (_, ch) => ch.toUpperCase());
    const actual = item[key] !== undefined ? item[key] : item[camelKey];
    const op = String(f.op || '==').toLowerCase();
    if (op === 'in' && Array.isArray(f.value)) {
      const allowed = f.value.map((v) => String(v).toLowerCase());
      if (!allowed.includes(String(actual ?? '').toLowerCase())) return false;
    } else if (op === 'ilike') {
      if (!String(actual ?? '').toLowerCase().includes(String(f.value).trim().toLowerCase())) return false;
    } else if (op === 'neq') {
      if (String(actual ?? '').toLowerCase() === String(f.value).toLowerCase()) return false;
    } else if (op === 'gt') {
      if (!(String(actual ?? '') > String(f.value))) return false;
    } else if (op === 'gte') {
      if (!(String(actual ?? '') >= String(f.value))) return false;
    } else if (op === 'lt') {
      if (!(String(actual ?? '') < String(f.value))) return false;
    } else {
      if (String(actual ?? '').toLowerCase() !== String(f.value).toLowerCase()) return false;
    }
  }
  return true;
}

function sanitizeColumnName(col: unknown): string {
  const cleaned = String(col || '').trim();
  if (!/^[a-zA-Z0-9_]{1,64}$/.test(cleaned)) return '';
  return cleaned;
}

function sanitizeSelectCols(select?: unknown): string {
  const raw = String(select || 'id, data, updated_at').trim();
  if (!raw || raw === '*') return '*';
  const parts = raw
    .split(',')
    .map((p) => sanitizeColumnName(p.trim()))
    .filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : 'id, data, updated_at';
}

function sanitizeDocIdServer(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[\/\\?#%]/g, '_')
    .replace(/\.{2,}/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 128);
}

function extractMissingColFromErr(err: any): string | null {
  if (!err) return null;
  const code = String(err?.code || '');
  const combined = `${err?.message || ''} ${err?.details || ''}`;
  const pgrstMatch = combined.match(/could not find the '([^']+)' column/i);
  if (pgrstMatch?.[1]) return pgrstMatch[1].trim();
  const pgColMatch = combined.match(/column\s+"?([a-zA-Z0-9_]+)"?\s+(?:of relation\s+"?[^"]+"?\s+)?does not exist/i);
  if (pgColMatch?.[1]) return pgColMatch[1].trim();
  if (code === 'PGRST204') {
    const qMatch = combined.match(/'([a-zA-Z0-9_]+)'/);
    if (qMatch?.[1]) return qMatch[1].trim();
  }
  return null;
}

async function upsertRowWithSchemaRecoveryServer(
  client: NonNullable<ReturnType<typeof getSupabaseAdminClient>>,
  table: string,
  row: Record<string, any>
): Promise<{ error: any | null }> {
  const workingRow: Record<string, any> = { ...row };
  for (let attempt = 0; attempt < 6; attempt++) {
    const { error } = await client.from(table).upsert(workingRow, { onConflict: 'id' });
    if (!error) return { error: null };
    const missingCol = extractMissingColFromErr(error);
    if (missingCol && missingCol !== 'id' && missingCol !== 'data' && missingCol in workingRow) {
      delete workingRow[missingCol];
      continue;
    }
    return { error };
  }
  return { error: null };
}

function parseCookiesHeader(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function buildServerCookieString(
  req: express.Request,
  token: string,
  maxAgeSeconds: number = SESSION_TTL_SECONDS
): string {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  const forwardedHeader = String(req.headers['forwarded'] || '').toLowerCase();
  const originHeader = String(req.headers['origin'] || '').toLowerCase();
  const refererHeader = String(req.headers['referer'] || '').toLowerCase();
  const isHttps =
    Boolean(req.secure) ||
    forwardedProto.includes('https') ||
    forwardedHeader.includes('proto=https') ||
    String(req.headers['x-forwarded-ssl'] || '').toLowerCase() === 'on' ||
    originHeader.startsWith('https://') ||
    refererHeader.startsWith('https://') ||
    process.env.NODE_ENV === 'production';
  const encodedVal = encodeURIComponent(token);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodedVal}`,
    'Path=/',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
    'HttpOnly',
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

function setSigreSessionCookie(req: express.Request, res: express.Response, token: string): void {
  res.setHeader('Set-Cookie', buildServerCookieString(req, token, SESSION_TTL_SECONDS));
}

function clearSigreSessionCookie(req: express.Request, res: express.Response): void {
  res.setHeader('Set-Cookie', buildServerCookieString(req, '', 0));
}

export interface SignedSessionPayload {
  v: 1;
  uid: string;
  email: string;
  role: string;
  scope?: string;
  adminRole?: string;
  schoolRole?: string;
  schoolId?: string;
  schoolName?: string;
  status: string;
  isDme: boolean;
  isMasterAdmin: boolean;
  hasProfile: boolean;
  iat: number;
  exp: number;
}

export function signSigreSessionToken(
  actor: Omit<SigreServerActor, 'authMethod'>,
  ttlSeconds: number = SESSION_TTL_SECONDS,
  secretOverride?: string
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: SignedSessionPayload = {
    v: 1,
    uid: String(actor.uid || actor.email || ''),
    email: String(actor.email || '').trim().toLowerCase(),
    role: String(actor.role || 'diretor').trim().toLowerCase(),
    scope: actor.scope,
    adminRole: actor.adminRole,
    schoolRole: actor.schoolRole,
    schoolId: actor.schoolId,
    schoolName: actor.schoolName,
    status: String(actor.status || 'ativo').trim().toLowerCase(),
    isDme: Boolean(actor.isDme),
    isMasterAdmin: Boolean(actor.isMasterAdmin),
    hasProfile: Boolean(actor.hasProfile),
    iat: nowSec,
    exp: nowSec + ttlSeconds,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const secret = secretOverride || RUNTIME_SESSION_SECRET;
  const sigB64 = crypto
    .createHmac('sha256', secret)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

export function verifySigreSessionToken(
  rawToken: string,
  secretOverride?: string
): SigreServerActor | null {
  try {
    const token = String(rawToken || '').trim();
    if (!token || !token.includes('.')) return null;
    const dotIdx = token.indexOf('.');
    const payloadB64 = token.slice(0, dotIdx);
    const sigB64 = token.slice(dotIdx + 1);
    if (!payloadB64 || !sigB64 || sigB64.includes('.')) return null;

    const secret = secretOverride || RUNTIME_SESSION_SECRET;
    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(payloadB64)
      .digest();
    const providedSig = Buffer.from(sigB64, 'base64url');
    if (expectedSig.length !== providedSig.length) return null;
    if (!crypto.timingSafeEqual(expectedSig, providedSig)) return null;

    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as SignedSessionPayload;
    if (!parsed || parsed.v !== 1 || typeof parsed.exp !== 'number') return null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (parsed.exp <= nowSec) return null;
    if (!parsed.email && !parsed.uid) return null;

    return {
      uid: String(parsed.uid || parsed.email),
      email: String(parsed.email || '').trim().toLowerCase(),
      role: String(parsed.role || 'diretor').trim().toLowerCase(),
      scope: parsed.scope,
      adminRole: parsed.adminRole,
      schoolRole: parsed.schoolRole,
      schoolId: parsed.schoolId,
      schoolName: parsed.schoolName,
      status: String(parsed.status || 'ativo').trim().toLowerCase(),
      isDme: Boolean(parsed.isDme),
      isMasterAdmin: Boolean(parsed.isMasterAdmin),
      hasProfile: Boolean(parsed.hasProfile),
      authMethod: 'sigre_session',
    };
  } catch {
    return null;
  }
}

function unwrapSupabaseRow(row: any): Record<string, any> | null {
  if (!row || typeof row !== 'object') return null;
  const base = row.data && typeof row.data === 'object' ? { ...row.data } : { ...row };
  if (row.id != null) base.id = String(row.id);
  if (row.email != null && String(row.email).trim()) base.email = String(row.email).trim().toLowerCase();
  if (row.status != null && String(row.status).trim()) base.status = row.status;
  if (row.school_id != null && String(row.school_id).trim()) base.schoolId = row.school_id;
  if (row.school_name != null && String(row.school_name).trim()) base.schoolName = row.school_name;
  if (row.escola_id != null && String(row.escola_id).trim() && !base.escolaId) base.escolaId = row.escola_id;
  if (row.user_id != null && String(row.user_id).trim()) base.userId = row.user_id;
  if (row.bi_number != null && String(row.bi_number).trim() && !base.biNumber) base.biNumber = row.bi_number;
  if (row.bi_nif != null && String(row.bi_nif).trim() && !base.biNif) base.biNif = row.bi_nif;
  if (row.bi != null && String(row.bi).trim() && !base.bi) base.bi = row.bi;
  if (row.role != null && String(row.role).trim() && !base.role) base.role = row.role;
  if (row.updated_at != null) base.updatedAt = row.updated_at;
  if (row.updated_at_ms != null) base._updatedAt = Number(row.updated_at_ms);
  return base;
}

function normalizeBiServer(raw?: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

interface AuthoritativeAccountLookup {
  user: Record<string, any> | null;
  application: Record<string, any> | null;
  director: Record<string, any> | null;
  teacher: Record<string, any> | null;
  dmeStaff: Record<string, any> | null;
  adminRow: Record<string, any> | null;
  allVerifiers: string[];
  isTombstoned: boolean;
}

async function clearSupabaseTombstonesForIdentifiers(
  client: NonNullable<ReturnType<typeof getSupabaseAdminClient>>,
  identifiers: Array<string | undefined | null>
): Promise<void> {
  try {
    const cleanIds = Array.from(
      new Set(
        identifiers
          .map((v) => String(v || '').trim().toLowerCase())
          .filter((v) => v.length >= 3)
          .flatMap((v) => {
            const san = sanitizeDocIdServer(v).toLowerCase();
            return san && san !== v ? [v, san] : [v];
          })
      )
    );
    if (cleanIds.length === 0) return;

    const cols = ['users', 'applications', 'homologacoes', 'directors', 'teachers', 'dme_staff', 'staff'];
    const idCandidates = new Set<string>();
    const keyCandidates = new Set<string>();
    for (const id of cleanIds) {
      idCandidates.add(id);
      keyCandidates.add(id);
      for (const c of cols) {
        idCandidates.add(`${c}__${id}`.slice(0, 120));
        idCandidates.add(`${c}::${id}`.slice(0, 120));
        keyCandidates.add(`${c}::${id}`);
        keyCandidates.add(`${c}__${id}`);
      }
    }
    const idArr = Array.from(idCandidates).slice(0, 120);
    const keyArr = Array.from(keyCandidates).slice(0, 120);
    await Promise.allSettled([
      client.from('tombstones').delete().in('id', idArr),
      client.from('tombstones').delete().in('key', keyArr),
      client.from('tombstones').delete().in('entity_id', cleanIds.slice(0, 60)),
    ]);
  } catch {
    // Non-fatal cleanup
  }
}

async function selectRowsByEmailSafe(
  client: SupabaseClient,
  table: string,
  safeEmail: string,
  emailCols: string[],
  limit = 10
): Promise<any[]> {
  try {
    const orExpr = [
      ...emailCols.map((c) => `${c}.ilike.${safeEmail}`),
      `data->>email.ilike.${safeEmail}`,
    ].join(',');
    const first = await client.from(table).select('*').or(orExpr).limit(limit);
    if (!first.error && Array.isArray(first.data)) {
      return first.data;
    }
    // Fallback if one of the explicit columns (e.g. email_pessoal) is absent in the live schema
    const second = await client.from(table).select('*').ilike('email', safeEmail).limit(limit);
    if (!second.error && Array.isArray(second.data) && second.data.length > 0) {
      return second.data;
    }
    const third = await client.from(table).select('*').ilike('data->>email', safeEmail).limit(limit);
    if (!third.error && Array.isArray(third.data)) {
      return third.data;
    }
  } catch {
    // Non-fatal fallback to networkStore
  }
  return [];
}

async function lookupAccountRecordsAuthoritative(
  emailRaw: string,
  networkStore: Record<string, any>,
  uidRaw?: string,
  overrideClient?: SupabaseClient | null
): Promise<AuthoritativeAccountLookup> {
  const cleanEmail = String(emailRaw || '').trim().toLowerCase();
  const cleanUid = String(uidRaw || '').trim();
  const client = overrideClient || getSupabaseAdminClient();

  const pickBest = (rows: any[]): Record<string, any> | null => {
    const cleaned = rows.map(unwrapSupabaseRow).filter((r): r is Record<string, any> => Boolean(r));
    if (cleaned.length === 0) return null;
    cleaned.sort((a, b) => {
      const stA = String(a.status || '').trim().toLowerCase();
      const stB = String(b.status || '').trim().toLowerCase();
      const aAct = stA === 'ativo' || stA === 'aprovado' || stA === 'homologado' || Boolean(a.approvedAt) ? 1 : 0;
      const bAct = stB === 'ativo' || stB === 'aprovado' || stB === 'homologado' || Boolean(b.approvedAt) ? 1 : 0;
      const tsA = Number(a._cargoUpdatedAt || a._updatedAt || Date.parse(String(a.updatedAt || '')) || 0);
      const tsB = Number(b._cargoUpdatedAt || b._updatedAt || Date.parse(String(b.updatedAt || '')) || 0);
      // Prefer active/approved over stale pendente regardless of minor sync timestamp drift
      if (aAct !== bAct && stA !== 'rejeitado' && stB !== 'rejeitado') {
        return bAct - aAct;
      }
      if (tsB !== tsA) return tsB - tsA;
      return bAct - aAct;
    });
    return cleaned[0];
  };

  let sbUsers: any[] = [];
  let sbApps: any[] = [];
  let sbDirs: any[] = [];
  let sbTeachers: any[] = [];
  let sbDme: any[] = [];
  let sbAdmins: any[] = [];
  let sbTombstones: any[] = [];

  if (client && cleanEmail) {
    const safeEmail = cleanEmail.replace(/[,()"'\\;]/g, '');
    const emailKey = sanitizeDocIdServer(safeEmail);
    const [uDirectRes, uRows, aRows, dRows, tRows, dmRows, adRows, tombRes] = await Promise.all([
      emailKey
        ? Promise.resolve(client.from('users').select('*').eq('id', emailKey).limit(1)).catch(() => ({ data: [] }))
        : Promise.resolve({ data: [] }),
      selectRowsByEmailSafe(client, 'users', safeEmail, ['email'], 10),
      selectRowsByEmailSafe(client, 'applications', safeEmail, ['email'], 10),
      selectRowsByEmailSafe(client, 'directors', safeEmail, ['email', 'email_pessoal'], 5),
      selectRowsByEmailSafe(client, 'teachers', safeEmail, ['email'], 5),
      selectRowsByEmailSafe(client, 'dme_staff', safeEmail, ['email'], 5),
      selectRowsByEmailSafe(client, 'admins', safeEmail, ['email'], 3),
      emailKey
        ? Promise.resolve(
            client.from('tombstones').select('id, key, col, entity_id').or(`entity_id.eq.${emailKey},key.ilike.%${emailKey}%`).limit(10)
          ).catch(() => ({ data: [] }))
        : Promise.resolve({ data: [] }),
    ]);
    sbUsers = [...(Array.isArray((uDirectRes as any)?.data) ? (uDirectRes as any).data : []), ...uRows];
    sbApps = aRows;
    sbDirs = dRows;
    sbTeachers = tRows;
    sbDme = dmRows;
    sbAdmins = adRows;
    sbTombstones = Array.isArray((tombRes as any)?.data) ? (tombRes as any).data : [];
  }

  const nsUsers = (Array.isArray(networkStore.users) ? networkStore.users : []).filter(
    (u: any) =>
      (cleanEmail && String(u?.email || '').trim().toLowerCase() === cleanEmail) ||
      (cleanUid && (String(u?.id || '') === cleanUid || String(u?.userId || '') === cleanUid))
  );
  const nsApps = (Array.isArray(networkStore.applications) ? networkStore.applications : []).filter(
    (a: any) => cleanEmail && String(a?.email || '').trim().toLowerCase() === cleanEmail
  );
  const nsDirs = (Array.isArray(networkStore.directors) ? networkStore.directors : []).filter(
    (d: any) =>
      cleanEmail &&
      (String(d?.email || '').trim().toLowerCase() === cleanEmail ||
        String(d?.emailPessoal || d?.registrationData?.emailPessoal || '').trim().toLowerCase() === cleanEmail)
  );
  const nsTeachers = (Array.isArray(networkStore.teachers) ? networkStore.teachers : []).filter(
    (t: any) =>
      cleanEmail &&
      String(t?.email || t?.registrationData?.email || '').trim().toLowerCase() === cleanEmail
  );
  const nsDme = (Array.isArray(networkStore.dmeStaff) ? networkStore.dmeStaff : []).filter(
    (s: any) => cleanEmail && String(s?.email || '').trim().toLowerCase() === cleanEmail
  );

  const allUserCandidates = [...sbUsers, ...nsUsers];
  const allAppCandidates = [...sbApps, ...nsApps];
  const allDirCandidates = [...sbDirs, ...nsDirs];
  const allTeacherCandidates = [...sbTeachers, ...nsTeachers];
  const allDmeCandidates = [...sbDme, ...nsDme];

  const user = pickBest(allUserCandidates);
  const application = pickBest(allAppCandidates);
  const director = pickBest(allDirCandidates);
  const teacher = pickBest(allTeacherCandidates);
  const dmeStaff = pickBest(allDmeCandidates);
  const adminRow = pickBest(sbAdmins);

  const verifierSet = new Set<string>();
  for (const raw of [
    ...allUserCandidates,
    ...allAppCandidates,
    ...allDirCandidates,
    ...allTeacherCandidates,
    ...allDmeCandidates,
    ...sbAdmins,
  ]) {
    const unwrapped = unwrapSupabaseRow(raw);
    const pv = unwrapped?.passwordVerifier || raw?.password_verifier || raw?.passwordVerifier;
    if (typeof pv === 'string' && pv.trim().length > 0) {
      verifierSet.add(pv.trim());
    }
  }

  const hasAnyLiveRecord = Boolean(user || application || director || teacher || dmeStaff || adminRow);
  const hasDeletedTombstone =
    cleanEmail !== OFFICIAL_MASTER_ADMIN_EMAIL &&
    !hasAnyLiveRecord &&
    sbTombstones.some((t: any) => {
      const col = String(t?.col || '').toLowerCase();
      return col === 'users' || col === 'applications';
    });

  return {
    user,
    application,
    director,
    teacher,
    dmeStaff,
    adminRow,
    allVerifiers: Array.from(verifierSet),
    isTombstoned: hasDeletedTombstone,
  };
}

function buildActorFromLookup(
  emailRaw: string,
  lookup: AuthoritativeAccountLookup,
  uidRaw?: string
): SigreServerActor {
  const cleanEmail = String(emailRaw || '').trim().toLowerCase();
  const isMasterAdmin = cleanEmail === OFFICIAL_MASTER_ADMIN_EMAIL;

  if (isMasterAdmin) {
    return {
      uid: lookup.user?.id || lookup.adminRow?.id || uidRaw || 'usr_dme_quessua',
      email: OFFICIAL_MASTER_ADMIN_EMAIL,
      role: 'admin',
      scope: 'administracao',
      adminRole: 'diretor_municipal',
      schoolRole: undefined,
      schoolId: undefined,
      schoolName: 'Direcção Municipal da Educação de Quêssua',
      status: 'ativo',
      isDme: true,
      isMasterAdmin: true,
      hasProfile: true,
      authMethod: 'sigre_session',
    };
  }

  const u = lookup.user;
  const app = lookup.application;
  const dir = lookup.director;
  const tch = lookup.teacher;
  const dme = lookup.dmeStaff;
  const adm = lookup.adminRow;

  const isDmeMember = Boolean(
    adm ||
      dme ||
      u?.role === 'admin' ||
      u?.scope === 'administracao' ||
      app?.scope === 'administracao' ||
      app?.type === 'membro_dme' ||
      app?.adminRole
  );

  let role: 'admin' | 'diretor' | 'professor' = 'diretor';
  if (isDmeMember) {
    role = 'admin';
  } else if (
    u?.role === 'professor' ||
    u?.schoolRole === 'professor' ||
    app?.type === 'professor' ||
    app?.schoolRole === 'professor' ||
    (!dir && !u && !app && tch)
  ) {
    role = 'professor';
  } else if (u?.role === 'diretor' || dir || app) {
    role = 'diretor';
  }

  const uStatus = String(u?.status || '').trim().toLowerCase();
  const appStatus = String(app?.status || '').trim().toLowerCase();
  const hasActiveRoster = Boolean(
    adm ||
      (dme && String(dme.status || 'ativo').trim().toLowerCase() !== 'inativo') ||
      (dir && String(dir.status || 'ativo').trim().toLowerCase() !== 'inativo') ||
      (tch && String(tch.status || 'ativo').trim().toLowerCase() !== 'inativo') ||
      appStatus === 'aprovado' ||
      appStatus === 'homologado'
  );

  const rawStatus =
    uStatus === 'rejeitado' || uStatus === 'removido' || uStatus === 'indeferido'
      ? uStatus
      : uStatus === 'ativo' || uStatus === 'activo' || uStatus === 'aprovado' || uStatus === 'homologado'
      ? 'ativo'
      : hasActiveRoster
      ? 'ativo'
      : appStatus === 'rejeitado' || appStatus === 'indeferido'
      ? 'rejeitado'
      : uStatus || appStatus || 'pendente';

  const resolvedStatus =
    rawStatus === 'aprovado' || rawStatus === 'homologado' || rawStatus === 'activo'
      ? 'ativo'
      : rawStatus === 'indeferido'
      ? 'rejeitado'
      : rawStatus;

  const resolvedSchoolId = isDmeMember
    ? undefined
    : String(
        u?.schoolId ||
          u?.escolaId ||
          u?.registrationData?.schoolId ||
          u?.registrationData?.escolaId ||
          app?.schoolId ||
          app?.escolaId ||
          dir?.schoolId ||
          dir?.escolaId ||
          dir?.registrationData?.schoolId ||
          dir?.registrationData?.escolaId ||
          tch?.schoolId ||
          tch?.escolaId ||
          tch?.registrationData?.schoolId ||
          tch?.registrationData?.escolaId ||
          ''
      ).trim() || undefined;

  const resolvedSchoolName = isDmeMember
    ? 'Direcção Municipal da Educação de Quêssua'
    : String(
        u?.schoolName ||
          u?.nomeEscola ||
          u?.registrationData?.schoolName ||
          u?.registrationData?.nomeEscola ||
          app?.schoolName ||
          app?.nomeEscola ||
          dir?.schoolName ||
          dir?.nomeEscola ||
          dir?.registrationData?.nomeEscola ||
          tch?.schoolName ||
          tch?.nomeEscola ||
          tch?.registrationData?.nomeEscola ||
          ''
      ).trim() || undefined;

  const hasProfile = Boolean(u || app || dir || tch || dme || adm);

  return {
    uid: String(u?.id || u?.userId || app?.userId || app?.id || dir?.id || tch?.id || dme?.id || uidRaw || cleanEmail),
    email: cleanEmail,
    role,
    scope: isDmeMember ? 'administracao' : 'escola',
    adminRole: isDmeMember
      ? String(u?.adminRole || u?.adminStaffRole || app?.adminRole || dme?.role || 'chefe_reparticao')
      : undefined,
    schoolRole: isDmeMember
      ? undefined
      : String(u?.schoolRole || app?.schoolRole || (role === 'professor' ? 'professor' : 'diretor_geral')),
    schoolId: resolvedSchoolId,
    schoolName: resolvedSchoolName,
    status: resolvedStatus,
    isDme: isDmeMember && resolvedStatus === 'ativo',
    isMasterAdmin: false,
    hasProfile,
    authMethod: 'sigre_session',
  };
}

export async function resolveSigreSessionOrFirebaseActor(
  req: express.Request,
  deps: Pick<SupabaseRelayDeps, 'getNetworkStore' | 'verifyFirebaseIdToken'>
): Promise<{ ok: boolean; actor?: SigreServerActor; code?: number; error?: string }> {
  const headerToken = String(req.headers['x-sigre-session'] || '').trim();
  const cookies = parseCookiesHeader(String(req.headers.cookie || ''));
  const cookieToken = String(cookies[SESSION_COOKIE_NAME] || '').trim();
  const candidateTokens = [headerToken, cookieToken].filter((t, idx, arr) => Boolean(t) && arr.indexOf(t) === idx);

  for (const sigreToken of candidateTokens) {
    const parsed = verifySigreSessionToken(sigreToken);
    if (parsed) {
      const store = deps.getNetworkStore();
      if (parsed.email && parsed.email !== OFFICIAL_MASTER_ADMIN_EMAIL) {
        const matchingNsUsers = (Array.isArray(store.users) ? store.users : []).filter(
          (u: any) => String(u?.email || '').trim().toLowerCase() === parsed.email
        );
        const hasActiveNs = matchingNsUsers.some((u: any) => String(u?.status || '').toLowerCase() === 'ativo');
        const hasRejectedNs =
          !hasActiveNs &&
          matchingNsUsers.length > 0 &&
          matchingNsUsers.every((u: any) => u?.status === 'rejeitado' || u?.status === 'removido');
        if (hasRejectedNs) {
          return { ok: false, code: 403, error: 'A sua conta foi desactivada ou rejeitada pela Administração Municipal.' };
        }
        if (parsed.status === 'pendente' && hasActiveNs) {
          parsed.status = 'ativo';
          if (parsed.scope === 'administracao' || parsed.role === 'admin') {
            parsed.isDme = true;
          }
        }
        if (!parsed.isDme && !parsed.schoolId && parsed.schoolName && Array.isArray(store.schools)) {
          const targetNameLow = parsed.schoolName.trim().toLowerCase();
          const matchedSchool = store.schools.find(
            (sc: any) =>
              String(sc?.name || sc?.nomeOficial || '').trim().toLowerCase() === targetNameLow
          );
          if (matchedSchool?.id) {
            parsed.schoolId = String(matchedSchool.id).trim();
          }
        }
      }
      return { ok: true, actor: parsed };
    }
  }

  const authHeader = String(req.headers['authorization'] || '').trim();
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  if (bearerMatch && bearerMatch[1]) {
    try {
      const fb = await deps.verifyFirebaseIdToken(bearerMatch[1].trim());
      const lookup = await lookupAccountRecordsAuthoritative(fb.email, deps.getNetworkStore(), fb.uid);
      if (lookup.isTombstoned && fb.email !== OFFICIAL_MASTER_ADMIN_EMAIL) {
        return { ok: false, code: 403, error: 'Esta conta foi removida pela Administração Municipal.' };
      }
      const actor = buildActorFromLookup(fb.email || fb.uid, lookup, fb.uid);
      actor.authMethod = 'firebase_jwt';
      return { ok: true, actor };
    } catch (err: any) {
      return {
        ok: false,
        code: 401,
        error: `Sessão inválida ou expirada (${err?.message || 'token rejeitado'}).`,
      };
    }
  }

  return {
    ok: false,
    code: 401,
    error: 'Sessão SIGRE não autenticada neste pedido. Inicie sessão novamente.',
  };
}

export type RelayAccessAction = 'read' | 'write' | 'delete' | 'rpc';

export function enforceSupabaseRelayAccess(
  actor: SigreServerActor,
  action: RelayAccessAction,
  table: string,
  options?: { docId?: string; row?: Record<string, any> }
): { allowed: boolean; status?: number; error?: string } {
  if (!actor || (!actor.email && !actor.uid)) {
    return { allowed: false, status: 401, error: 'Autenticação obrigatória para aceder à base de dados.' };
  }
  if (actor.status === 'rejeitado' || actor.status === 'removido' || actor.status === 'inativo') {
    return { allowed: false, status: 403, error: 'A conta autenticada encontra-se inactiva ou rejeitada.' };
  }
  if (action !== 'rpc' && !RELAY_ALLOWED_TABLES.has(table)) {
    return { allowed: false, status: 403, error: `Tabela "${table}" não autorizada nesta operação.` };
  }

  // Pending accounts can only view municipal schools catalog and their own user/application record
  if (actor.status === 'pendente' && !actor.isMasterAdmin) {
    if (action === 'read' && (table === 'schools' || table === 'users' || table === 'applications' || table === 'homologacoes')) {
      return { allowed: true };
    }
    return {
      allowed: false,
      status: 403,
      error: 'A sua candidatura ainda aguarda homologação pela Direcção Municipal da Educação.',
    };
  }

  // DME Municipal Administrators: full access (protect Master Admin account against deletion)
  if (actor.isDme) {
    if (
      action === 'delete' &&
      (table === 'users' || table === 'admins') &&
      options?.docId?.toLowerCase().includes('dmedoquessua')
    ) {
      return { allowed: false, status: 403, error: 'A conta titular da DME não pode ser removida.' };
    }
    return { allowed: true };
  }

  // Non-DME active institutional roles (diretor or professor)
  if (table === 'admins' || table === 'stats' || table === 'backups' || table === 'system_health') {
    if (action === 'read' && table !== 'backups' && table !== 'admins') {
      return { allowed: true };
    }
    return { allowed: false, status: 403, error: `Operação restrita à Direcção Municipal da Educação (${table}).` };
  }

  if (table === 'schools' || table === 'dme_staff' || table === 'announcements') {
    if (action === 'read') return { allowed: true };
    return { allowed: false, status: 403, error: `Apenas a Direcção Municipal pode alterar "${table}".` };
  }

  if (table === 'directors') {
    if (action === 'read') return { allowed: true };
    if (actor.role === 'diretor' && action === 'write') {
      const rowEmail = String(options?.row?.email || options?.row?.data?.email || '').trim().toLowerCase();
      if (rowEmail && rowEmail === actor.email) return { allowed: true };
    }
    return { allowed: false, status: 403, error: 'Apenas a Direcção Municipal pode gerir directores escolares.' };
  }

  if (table === 'users') {
    if (action === 'read') return { allowed: true };
    if (action === 'write') {
      const targetEmail = String(options?.row?.email || options?.row?.data?.email || '').trim().toLowerCase();
      const targetRole = String(options?.row?.role || options?.row?.data?.role || '').trim().toLowerCase();
      const targetStatus = String(options?.row?.status || options?.row?.data?.status || '').trim().toLowerCase();
      if (targetEmail && targetEmail === actor.email) {
        if ((targetRole && targetRole !== actor.role) || (targetStatus && targetStatus !== actor.status)) {
          return { allowed: false, status: 403, error: 'Não é permitido alterar o seu próprio cargo ou estado de homologação.' };
        }
        return { allowed: true };
      }
      return { allowed: false, status: 403, error: 'Não tem permissão para editar contas de outros utilizadores.' };
    }
    return { allowed: false, status: 403, error: 'Apenas a Direcção Municipal pode remover contas de utilizador.' };
  }

  if (table === 'applications' || table === 'homologacoes') {
    if (action === 'read') return { allowed: true };
    // School directors may manage pedagogical/operational homologation mirrors of their own school
    if (actor.role === 'diretor' && actor.schoolId) {
      return { allowed: true };
    }
    // Authenticated users may sync their own pending/profile application mirror without self-approving
    if (action === 'write') {
      const targetEmail = String(options?.row?.email || options?.row?.data?.email || '').trim().toLowerCase();
      const targetStatus = String(options?.row?.status || options?.row?.data?.status || '').trim().toLowerCase();
      const triesSelfApprove =
        actor.status !== 'ativo' &&
        (targetStatus === 'aprovado' || targetStatus === 'ativo' || targetStatus === 'homologado');
      if (targetEmail && targetEmail === actor.email && !triesSelfApprove) {
        return { allowed: true };
      }
    }
    return { allowed: false, status: 403, error: `Sem permissão para alterar "${table}".` };
  }

  if (CHAT_AND_MEETINGS_TABLES.has(table) || table === 'announcement_receipts' || table === 'audit_logs') {
    if (table === 'audit_logs' && action === 'delete') {
      return { allowed: false, status: 403, error: 'Registos de auditoria são imutáveis.' };
    }
    return { allowed: true };
  }

  // Serviços SIGRE de Recursos Humanos: leitura da base de dados, emissão e eliminação exclusivos da DME
  if (
    table === 'efectividade' ||
    table === 'declaracao_servico' ||
    table === 'guias_ferias' ||
    table === 'guias_colocacao'
  ) {
    return {
      allowed: false,
      status: 403,
      error: `Acesso restrito: apenas o pessoal da Direcção Municipal da Educação (DME) pode aceder ou emitir documentos em "${table}".`,
    };
  }

  if (table === 'cadastro_docente') {
    // Utilizadores não-DME apenas podem submeter pedidos de vaga (write/envio); nunca consultar a base de dados nem eliminar
    if (action === 'write') {
      return { allowed: true };
    }
    return {
      allowed: false,
      status: 403,
      error: 'A base de dados e a emissão de Pedidos de Vaga são exclusivos da Direcção Municipal da Educação (DME).',
    };
  }

  if (table === 'fichas_avaliacao') {
    // Diretores escolares podem submeter fichas à DME, mas consulta da base de dados e eliminação são exclusivas da DME
    if (action === 'write' && actor.role === 'diretor') {
      return { allowed: true };
    }
    return {
      allowed: false,
      status: 403,
      error: 'A base de dados e a emissão em PDF das Fichas de Avaliação são exclusivos da Direcção Municipal da Educação (DME).',
    };
  }

  if (actor.role === 'diretor') {
    if (!actor.schoolId && !actor.schoolName && SCHOOL_SCOPED_OPERATIONAL_TABLES.has(table)) {
      return { allowed: false, status: 403, error: 'Diretor sem escola associada para validar isolamento.' };
    }
    return { allowed: true };
  }

  if (actor.role === 'professor') {
    if (action === 'read') return { allowed: true };
    if (action === 'delete' && table === 'students') {
      return { allowed: false, status: 403, error: 'Apenas a Direção Escolar ou DME pode eliminar registos de alunos.' };
    }
    if (TEACHER_WRITABLE_TABLES.has(table)) return { allowed: true };
    return { allowed: false, status: 403, error: `Perfil docente não tem permissão de escrita em "${table}".` };
  }

  return { allowed: false, status: 403, error: 'Perfil sem permissões para esta operação.' };
}

function rowBelongsToSchool(row: Record<string, any>, schoolId?: string, schoolName?: string): boolean {
  if (!schoolId) return false;
  const rData = row?.data && typeof row.data === 'object' ? row.data : {};
  const candidates = [
    row?.school_id,
    row?.escola_id,
    row?.target_school_id,
    rData?.schoolId,
    rData?.escolaId,
    rData?.targetSchoolId,
  ]
    .map((v) => String(v || '').trim())
    .filter(Boolean);
  if (candidates.length > 0) {
    return candidates.includes(schoolId);
  }
  const rSchoolName = String(row?.school_name || row?.escola || rData?.schoolName || rData?.escola || '').trim().toLowerCase();
  if (schoolName && rSchoolName && rSchoolName === schoolName.trim().toLowerCase()) {
    return true;
  }
  return false;
}

function normalizeSchoolCompareToken(value?: string | null): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .toLowerCase();
}

function isGenericPlaceholderSchoolToken(value?: string | null): boolean {
  const token = normalizeSchoolCompareToken(value);
  return (
    !token ||
    token === 'escola municipal' ||
    token === 'escola oficial' ||
    token === 'escola municipal de quessua' ||
    token === 'sem escola' ||
    token === 'undefined' ||
    token === 'null'
  );
}

function enforceRowSchoolScopeOnWrite(
  actor: SigreServerActor,
  table: string,
  row: Record<string, any>
): { ok: boolean; sanitizedRow?: Record<string, any>; error?: string } {
  if (actor.isDme) return { ok: true, sanitizedRow: row };
  if (
    !SCHOOL_SCOPED_OPERATIONAL_TABLES.has(table) &&
    table !== 'homologacoes' &&
    table !== 'announcement_receipts' &&
    table !== 'quick_requests'
  ) {
    return { ok: true, sanitizedRow: row };
  }
  const actorSchoolId = String(actor.schoolId || '').trim();
  const actorSchoolNameNorm = normalizeSchoolCompareToken(actor.schoolName);
  if (!actorSchoolId && !actorSchoolNameNorm) {
    return { ok: false, error: 'A sua conta não tem unidade escolar associada para gravar este registo.' };
  }
  const copy: Record<string, any> = { ...row };
  const rowSchool = String(
    copy.school_id || copy.escola_id || copy.data?.schoolId || copy.data?.escolaId || ''
  ).trim();
  const rowSchoolNameNorm = normalizeSchoolCompareToken(
    copy.school_name || copy.escola || copy.data?.schoolName || copy.data?.escola || copy.data?.nomeEscola || ''
  );
  const rowSchoolAsNameNorm = normalizeSchoolCompareToken(rowSchool);

  const matchesById = Boolean(actorSchoolId && rowSchool && rowSchool === actorSchoolId);
  const matchesByName = Boolean(
    actorSchoolNameNorm &&
      ((rowSchoolNameNorm && rowSchoolNameNorm === actorSchoolNameNorm) ||
        (rowSchoolAsNameNorm && rowSchoolAsNameNorm === actorSchoolNameNorm))
  );
  const isUnboundOrPlaceholder = isGenericPlaceholderSchoolToken(rowSchool) && (isGenericPlaceholderSchoolToken(rowSchoolNameNorm) || !rowSchoolNameNorm);

  if (!matchesById && !matchesByName && !isUnboundOrPlaceholder && rowSchool) {
    return { ok: false, error: 'Isolamento escolar: não pode gravar dados de outra escola.' };
  }
  const effectiveSchoolId = actorSchoolId || (!isGenericPlaceholderSchoolToken(rowSchool) ? rowSchool : undefined);
  if (effectiveSchoolId && ('school_id' in copy || SCHOOL_SCOPED_OPERATIONAL_TABLES.has(table))) {
    copy.school_id = effectiveSchoolId;
  }
  if (copy.data && typeof copy.data === 'object') {
    copy.data = {
      ...copy.data,
      ...(effectiveSchoolId ? { schoolId: effectiveSchoolId } : {}),
      ...(actor.schoolName && (!copy.data.schoolName || isGenericPlaceholderSchoolToken(copy.data.schoolName))
        ? { schoolName: actor.schoolName }
        : {}),
    };
  }
  return { ok: true, sanitizedRow: copy };
}

const RELATIONAL_NON_JSON_TABLES = new Set<string>([
  ...Array.from(CHAT_AND_MEETINGS_TABLES),
  'announcement_receipts',
]);

function sanitizeInboundRow(table: string, id: string | undefined, rawRow: Record<string, any>): Record<string, any> {
  const cleanId = id ? sanitizeDocIdServer(id) : '';
  const isRelational = RELATIONAL_NON_JSON_TABLES.has(table);
  const copy: Record<string, any> = cleanId ? { id: cleanId } : {};
  for (const [rawKey, val] of Object.entries(rawRow || {})) {
    const col = sanitizeColumnName(rawKey);
    if (!col || col === 'id') continue;
    copy[col] = val === undefined ? null : val;
  }
  if (!isRelational) {
    if (!copy.data || typeof copy.data !== 'object') {
      copy.data = cleanId ? { id: cleanId } : {};
    } else if (cleanId) {
      copy.data = { ...copy.data, id: cleanId };
    }
  } else if (table === 'chat_notes') {
    delete copy.data;
  }
  return copy;
}

function applyStructuredFiltersToQuery(
  q: any,
  table: string,
  filters?: Array<{ field?: string; col?: string; op?: string; value: any }>
): any {
  if (!Array.isArray(filters) || filters.length === 0) return q;
  const FIELD_MAP: Record<string, Record<string, string>> = {
    schools: { id: 'id', name: 'name', codigoSIGE: 'codigo_sige', status: 'status', updatedAt: 'updated_at', _updatedAt: 'updated_at_ms' },
    directors: { id: 'id', email: 'email', emailPessoal: 'email_pessoal', schoolId: 'school_id', schoolName: 'school_name', status: 'status' },
    dme_staff: { id: 'id', email: 'email', role: 'role', status: 'status' },
    staff: { id: 'id', email: 'email', schoolId: 'school_id', schoolName: 'school_name', biNif: 'bi_nif', status: 'status' },
    teachers: { id: 'id', email: 'email', schoolId: 'school_id', escolaId: 'escola_id', schoolName: 'school_name', nomeEscola: 'nome_escola', biNif: 'bi_nif', bi: 'bi', status: 'status' },
    students: { id: 'id', schoolId: 'school_id', schoolName: 'school_name', escola: 'escola', numeroDocumento: 'numero_documento', bi: 'bi', turma: 'turma', classe: 'classe', status: 'status' },
    users: { id: 'id', userId: 'user_id', email: 'email', role: 'role', status: 'status', schoolId: 'school_id', biNumber: 'bi_number' },
    applications: { id: 'id', userId: 'user_id', email: 'email', biNumber: 'bi_number', type: 'app_type', perfil: 'perfil', classe: 'classe', schoolId: 'school_id', schoolName: 'school_name', status: 'status' },
    homologacoes: { id: 'id', userId: 'user_id', email: 'email', type: 'app_type', perfil: 'perfil', classe: 'classe', schoolId: 'school_id', schoolName: 'school_name', status: 'status' },
    classes: { id: 'id', schoolId: 'school_id', schoolName: 'school_name', teacherId: 'teacher_id', classe: 'classe', nivel: 'nivel', status: 'status' },
    periodos: { id: 'id', schoolId: 'school_id', schoolName: 'school_name', nome: 'nome', codigo: 'codigo', status: 'status' },
    turmas: { id: 'id', schoolId: 'school_id', schoolName: 'school_name', classeId: 'classe_id', classe: 'classe', periodoId: 'periodo_id', periodo: 'periodo', nome: 'nome', teacherId: 'teacher_id', status: 'status' },
    notas_alunos: { id: 'id', schoolId: 'school_id', studentId: 'student_id', turmaId: 'turma_id', turma: 'turma', classe: 'classe', disciplina: 'disciplina', trimestre: 'trimestre', teacherId: 'teacher_id', status: 'status' },
    mini_pautas_trimestrais: { id: 'id', schoolId: 'school_id', turmaId: 'turma_id', turma: 'turma', classe: 'classe', disciplina: 'disciplina', trimestre: 'trimestre', teacherId: 'teacher_id', status: 'status' },
    mini_pautas_disciplinas: { id: 'id', schoolId: 'school_id', turmaId: 'turma_id', turma: 'turma', classe: 'classe', disciplina: 'disciplina', teacherId: 'teacher_id', status: 'status' },
    pautas_finais: { id: 'id', schoolId: 'school_id', turmaId: 'turma_id', turma: 'turma', classe: 'classe', status: 'status' },
    notificacoes_operacionais: { id: 'id', userId: 'user_id', roleDestino: 'role_destino', schoolId: 'school_id', tipo: 'tipo', lida: 'lida' },
    quick_requests: { id: 'id', protocol: 'protocol', status: 'status', targetSchoolId: 'target_school_id', schoolId: 'school_id', requestType: 'request_type' },
  };
  for (const f of filters) {
    if (!f || f.value === undefined || f.value === null) continue;
    const rawCol = f.col || (f.field ? FIELD_MAP[table]?.[f.field] || sanitizeColumnName(f.field) : '');
    const col = sanitizeColumnName(rawCol);
    const jsonField = f.field ? sanitizeColumnName(f.field) : '';
    const op = String(f.op || '==').toLowerCase();

    if (col && (!f.field || FIELD_MAP[table]?.[f.field] || f.col)) {
      if (op === 'in' && Array.isArray(f.value)) q = q.in(col, f.value);
      else if (op === 'ilike') q = q.ilike(col, `%${String(f.value).trim()}%`);
      else if (op === 'neq') q = q.neq(col, f.value);
      else if (op === 'gt') q = q.gt(col, f.value);
      else if (op === 'gte') q = q.gte(col, f.value);
      else if (op === 'lt') q = q.lt(col, f.value);
      else if (op === 'is') q = q.is(col, f.value);
      else q = q.eq(col, f.value);
    } else if (jsonField) {
      if (op === 'in' && Array.isArray(f.value)) q = q.in(`data->>${jsonField}`, f.value.map(String));
      else if (op === 'ilike') q = q.ilike(`data->>${jsonField}`, `%${String(f.value).trim()}%`);
      else q = q.eq(`data->>${jsonField}`, String(f.value));
    }
  }
  return q;
}

function resolveOrderColumnServer(table: string, orderField?: string): string {
  const f = String(orderField || '').trim();
  if (!f || f === 'updatedAt' || f === 'updated_at') return 'updated_at';
  if (f === '_updatedAt' || f === 'updated_at_ms') return 'updated_at_ms';
  if (f === 'timestamp') return 'timestamp';
  if (f === 'createdAt' || f === 'created_at') return 'created_at';
  if (f === 'id') return 'id';
  if (f === 'name' && table === 'schools') return 'name';
  return sanitizeColumnName(f) || 'updated_at';
}

export function registerSupabaseRelayAndAuthRoutes(app: express.Express, deps: SupabaseRelayDeps): void {
  // 1. Check current server session
  app.get('/api/auth/session', async (req, res) => {
    const resolved = await resolveSigreSessionOrFirebaseActor(req, deps);
    if (!resolved.ok) {
      return res.json({ authenticated: false, actor: null, relayEnabled: isServerSupabaseConfigured() });
    }
    const freshToken = signSigreSessionToken(resolved.actor);
    setSigreSessionCookie(req, res, freshToken);
    return res.json({
      authenticated: true,
      actor: resolved.actor,
      sessionToken: freshToken,
      relayEnabled: isServerSupabaseConfigured(),
    });
  });

  // 2. Logout server session (clears HttpOnly Partitioned cookie)
  app.post('/api/auth/logout', (req, res) => {
    clearSigreSessionCookie(req, res);
    return res.json({ ok: true });
  });

  // 3. Exchange verified Firebase ID token for persistent HttpOnly SIGRE session
  app.post('/api/auth/session/firebase', async (req, res) => {
    const authHeader = String(req.headers['authorization'] || '').trim();
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    const idToken = String(req.body?.idToken || bearerMatch?.[1] || '').trim();
    if (!idToken) {
      return res.status(401).json({ ok: false, error: 'Token Firebase ausente.' });
    }
    try {
      const fb = await deps.verifyFirebaseIdToken(idToken);
      if (!fb.email && !fb.uid) {
        return res.status(401).json({ ok: false, error: 'Identidade Google/Firebase inválida.' });
      }
      const store = deps.getNetworkStore();
      const { client: lookupClient } = getSupabaseRelayClientForRequest(req);
      const lookup = await lookupAccountRecordsAuthoritative(fb.email, store, fb.uid, lookupClient);
      if (lookup.isTombstoned && fb.email !== OFFICIAL_MASTER_ADMIN_EMAIL) {
        return res.status(403).json({
          ok: false,
          code: 'ACCOUNT_DELETED',
          error: 'Esta conta foi apagada pela Administração do Sistema.',
        });
      }
      const actor = buildActorFromLookup(fb.email || fb.uid, lookup, fb.uid);
      if (actor.status === 'rejeitado' || actor.status === 'removido') {
        return res.status(403).json({
          ok: false,
          code: 'ACCOUNT_REJECTED',
          error: 'A sua homologação encontra-se recusada ou inactiva pela Administração.',
        });
      }
      const token = signSigreSessionToken(actor);
      setSigreSessionCookie(req, res, token);
      return res.json({
        ok: true,
        sessionToken: token,
        relayEnabled: isServerSupabaseConfigured(),
        actor,
        records: {
          user: lookup.user,
          application: lookup.application,
          director: lookup.director,
          teacher: lookup.teacher,
          dmeStaff: lookup.dmeStaff,
        },
      });
    } catch (err: any) {
      return res.status(401).json({
        ok: false,
        error: err?.message || 'Não foi possível validar a sessão Google/Firebase.',
      });
    }
  });

  // 4. Email + Password Login (server-verified against Supabase service_role + networkStore)
  app.post('/api/auth/session/login', async (req, res) => {
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    const rawPassword = String(req.body?.password || '');
    if (!cleanEmail || !cleanEmail.includes('@') || !rawPassword) {
      return res.status(400).json({
        ok: false,
        code: 'MISSING_CREDENTIALS',
        error: 'Informe o e-mail institucional e a palavra-passe.',
      });
    }

    const store = deps.getNetworkStore();
    const hasServerAdminClient = Boolean(getSupabaseAdminClient());
    const lookup = await lookupAccountRecordsAuthoritative(cleanEmail, store);
    const isMasterAdmin = cleanEmail === OFFICIAL_MASTER_ADMIN_EMAIL;

    if (lookup.isTombstoned && !isMasterAdmin) {
      return res.status(403).json({
        ok: false,
        code: 'ACCOUNT_DELETED',
        error: 'Esta conta foi apagada pela Administração do Sistema. As suas credenciais foram revogadas.',
      });
    }

    const hasAccount = Boolean(
      isMasterAdmin ||
        lookup.user ||
        lookup.application ||
        lookup.director ||
        lookup.teacher ||
        lookup.dmeStaff ||
        lookup.adminRow
    );

    if (!hasAccount) {
      if (!hasServerAdminClient) {
        return res.status(503).json({
          ok: false,
          code: 'CLOUD_LOOKUP_UNAVAILABLE',
          relayEnabled: false,
          error: 'O servidor local não tem acesso directo ao catálogo remoto de contas neste ambiente.',
        });
      }
      return res.status(404).json({
        ok: false,
        code: 'ACCOUNT_NOT_FOUND',
        error: 'Nenhuma conta registada foi localizada para este endereço de e-mail. Crie a sua conta antes de iniciar sessão.',
      });
    }

    const verifiers = Array.from(
      new Set(
        [
          ...(lookup.allVerifiers || []),
          lookup.user?.passwordVerifier,
          lookup.application?.passwordVerifier,
          lookup.director?.passwordVerifier,
          lookup.teacher?.passwordVerifier,
          lookup.dmeStaff?.passwordVerifier,
          lookup.adminRow?.passwordVerifier,
        ]
          .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
          .map((v) => v.trim())
      )
    );

    const masterRestoreCode = String(process.env.SIGRE_ADMIN_RESTORE_CODE || '').trim();
    const matchesMasterRestore =
      isMasterAdmin &&
      masterRestoreCode.length >= 6 &&
      (() => {
        try {
          const a = Buffer.from(rawPassword, 'utf8');
          const b = Buffer.from(masterRestoreCode, 'utf8');
          return a.length === b.length && crypto.timingSafeEqual(a, b);
        } catch {
          return false;
        }
      })();

    if (verifiers.length === 0 && !matchesMasterRestore) {
      return res.status(403).json({
        ok: false,
        code: 'NO_PASSWORD_VERIFIER',
        needsPasswordActivation: !isMasterAdmin,
        hasAccount: true,
        error: isMasterAdmin
          ? 'Palavra-passe da conta titular ainda não configurada. Utilize o código de restauração administrativa ou inicie com Google.'
          : 'A sua conta foi localizada na nuvem, mas ainda não tem palavra-passe definida. Confirme o seu BI para activar.',
      });
    }

    const passwordMatched = matchesMasterRestore || verifiers.some((v) => matchesVerifierHash(cleanEmail, rawPassword, v));
    if (!passwordMatched) {
      deps.writeAuditLog({
        action: 'LOGIN_FAILED',
        severity: 'WARNING',
        actorId: cleanEmail,
        actorRole: 'unknown',
        details: 'Palavra-passe incorrecta no início de sessão.',
        ipAddress: deps.getClientIp(req),
      });
      return res.status(401).json({
        ok: false,
        code: 'INVALID_CREDENTIALS',
        error: 'A palavra-passe introduzida está incorrecta para esta conta.',
      });
    }

    const actor = buildActorFromLookup(cleanEmail, lookup);
    if (!isMasterAdmin && (actor.status === 'rejeitado' || actor.status === 'removido')) {
      const reason =
        lookup.application?.rejectionReason ||
        lookup.user?.rejectionReason ||
        'Homologação invalidada pela Administração Municipal.';
      return res.status(403).json({
        ok: false,
        code: 'ACCOUNT_REJECTED',
        error: `A sua homologação encontra-se invalidada / recusada pela Administração (${reason}).`,
      });
    }

    const sessionToken = signSigreSessionToken(actor);
    setSigreSessionCookie(req, res, sessionToken);

    // Strip passwordVerifier before returning account records to the browser UI
    const stripVerifiers = (rec: Record<string, any> | null) => {
      if (!rec) return null;
      const clone = { ...rec };
      delete clone.passwordVerifier;
      return clone;
    };

    deps.writeAuditLog({
      action: 'LOGIN_SUCCESS',
      severity: 'INFO',
      actorId: actor.email,
      actorRole: actor.role,
      details: 'Sessão SIGRE autenticada emitida no servidor.',
      ipAddress: deps.getClientIp(req),
    });

    return res.json({
      ok: true,
      sessionToken,
      relayEnabled: isServerSupabaseConfigured(),
      actor,
      records: {
        user: stripVerifiers(lookup.user),
        application: stripVerifiers(lookup.application),
        director: stripVerifiers(lookup.director),
        teacher: stripVerifiers(lookup.teacher),
        dmeStaff: stripVerifiers(lookup.dmeStaff),
      },
    });
  });

  // 5. Public signup registration persistence (writes via service_role safely before user logs in)
  app.post('/api/auth/register-account', async (req, res) => {
    const newUser = req.body?.user && typeof req.body.user === 'object' ? req.body.user : null;
    const newApp = req.body?.application && typeof req.body.application === 'object' ? req.body.application : null;
    const rawPassword = typeof req.body?.rawPassword === 'string' ? req.body.rawPassword : '';
    const cleanEmail = String(newUser?.email || newApp?.email || '').trim().toLowerCase();

    if (!cleanEmail || !cleanEmail.includes('@') || !newUser || !newApp) {
      return res.status(400).json({ ok: false, error: 'Dados de inscrição inválidos.' });
    }
    if (cleanEmail === OFFICIAL_MASTER_ADMIN_EMAIL) {
      return res.status(403).json({ ok: false, error: 'Esta conta titular não pode ser sobrescrita.' });
    }

    const store = deps.getNetworkStore();
    const existing = await lookupAccountRecordsAuthoritative(cleanEmail, store);
    if (existing.user && existing.user.status === 'ativo') {
      return res.status(409).json({
        ok: false,
        error: 'Este endereço de e-mail já pertence a uma conta activa registada.',
      });
    }

    const verifier =
      rawPassword.length >= 6
        ? encodePasswordVerifier(cleanEmail, rawPassword)
        : String(newUser.passwordVerifier || newApp.passwordVerifier || '');

    if (!verifier.startsWith('v3_') && !verifier.startsWith('v2_')) {
      return res.status(400).json({ ok: false, error: 'Palavra-passe inválida (mínimo 6 caracteres).' });
    }

    const nowIso = new Date().toISOString();
    const nowMs = Date.now();
    const safeRole =
      newUser.scope === 'administracao'
        ? 'admin'
        : newUser.schoolRole === 'professor'
        ? 'professor'
        : 'diretor';

    const safeUserId = sanitizeDocIdServer(newUser.id || `usr_${nowMs}`);
    const safeAppId = sanitizeDocIdServer(newApp.id || `app_${nowMs}`);

    const safeUserPayload = {
      ...newUser,
      id: safeUserId,
      email: cleanEmail,
      role: safeRole,
      status: 'pendente',
      passwordVerifier: verifier,
      updatedAt: nowIso,
      _updatedAt: nowMs,
    };
    const safeAppPayload = {
      ...newApp,
      id: safeAppId,
      userId: safeUserId,
      email: cleanEmail,
      status: 'pendente',
      passwordVerifier: verifier,
      updatedAt: nowIso,
      _updatedAt: nowMs,
    };

    const client = getSupabaseAdminClient();
    if (client) {
      const userRow = {
        id: safeUserId,
        user_id: safeUserId,
        email: cleanEmail,
        role: safeRole,
        scope: safeUserPayload.scope || 'escola',
        status: 'pendente',
        school_id: safeUserPayload.schoolId || null,
        bi_number: safeUserPayload.biNumber || null,
        updated_at: nowIso,
        updated_at_ms: nowMs,
        sync_source: 'server',
        pending_firestore_sync: false,
        data: safeUserPayload,
      };
      const appRow = {
        id: safeAppId,
        user_id: safeUserId,
        email: cleanEmail,
        bi_number: safeAppPayload.biNumber || null,
        app_type: safeAppPayload.type || null,
        school_id: safeAppPayload.schoolId || null,
        school_name: safeAppPayload.schoolName || null,
        status: 'pendente',
        updated_at: nowIso,
        updated_at_ms: nowMs,
        sync_source: 'server',
        pending_firestore_sync: false,
        data: safeAppPayload,
      };

      await Promise.allSettled([
        clearSupabaseTombstonesForIdentifiers(client, [cleanEmail, safeUserId, safeAppId, safeUserPayload.biNumber]),
        upsertRowWithSchemaRecoveryServer(client, 'users', userRow),
        upsertRowWithSchemaRecoveryServer(client, 'applications', appRow),
        upsertRowWithSchemaRecoveryServer(client, 'homologacoes', {
          id: safeAppId,
          user_id: safeUserId,
          email: cleanEmail,
          app_type: safeAppPayload.type || null,
          school_id: safeAppPayload.schoolId || null,
          school_name: safeAppPayload.schoolName || null,
          status: 'pendente',
          updated_at: nowIso,
          updated_at_ms: nowMs,
          sync_source: 'server',
          pending_firestore_sync: false,
          data: safeAppPayload,
        }),
      ]);
    }

    // Remove any stale local tombstones for this re-registering/new email or ID
    if (Array.isArray(store.tombstones) && store.tombstones.length > 0) {
      const cleanTokens = new Set(
        [cleanEmail, sanitizeDocIdServer(cleanEmail).toLowerCase(), safeUserId.toLowerCase(), safeAppId.toLowerCase()].filter(Boolean)
      );
      store.tombstones = store.tombstones.filter((rawKey: any) => {
        const k = String(rawKey || '').trim().toLowerCase();
        if (!k) return false;
        const tail = k.includes('::') ? k.split('::').slice(1).join('::') : k.includes(':') ? k.split(':').slice(1).join(':') : k;
        return !cleanTokens.has(k) && !cleanTokens.has(tail);
      });
    }

    // Mirror in networkStore
    store.users = [...(store.users || []).filter((u: any) => String(u?.email || '').toLowerCase() !== cleanEmail), safeUserPayload];
    store.applications = [...(store.applications || []).filter((a: any) => String(a?.email || '').toLowerCase() !== cleanEmail), safeAppPayload];
    deps.persistNetworkStore(true);

    // Issue a scoped pending SIGRE session immediately so PendingApprovalPage works smoothly
    const pendingActor: SigreServerActor = {
      uid: safeUserId,
      email: cleanEmail,
      role: safeRole,
      scope: safeUserPayload.scope || 'escola',
      adminRole: safeUserPayload.scope === 'administracao' ? safeUserPayload.adminRole : undefined,
      schoolRole: safeUserPayload.scope !== 'administracao' ? safeUserPayload.schoolRole : undefined,
      schoolId: safeUserPayload.scope !== 'administracao' ? safeUserPayload.schoolId : undefined,
      schoolName: safeUserPayload.schoolName || undefined,
      status: 'pendente',
      isDme: false,
      isMasterAdmin: false,
      hasProfile: true,
      authMethod: 'sigre_session',
    };
    const pendingToken = signSigreSessionToken(pendingActor);
    setSigreSessionCookie(req, res, pendingToken);

    return res.json({
      ok: true,
      userId: safeUserId,
      applicationId: safeAppId,
      sessionToken: pendingToken,
      relayEnabled: isServerSupabaseConfigured(),
      actor: pendingActor,
    });
  });

  // 6. BI-verified password recovery (pre-login, server-validated)
  app.post('/api/auth/reset-password-bi', async (req, res) => {
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    const inputBi = normalizeBiServer(req.body?.biNumber);
    const newPassword = String(req.body?.newPassword || '');

    if (!cleanEmail || !cleanEmail.includes('@')) {
      return res.status(400).json({ ok: false, error: 'Informe um endereço de e-mail válido.' });
    }
    if (cleanEmail === OFFICIAL_MASTER_ADMIN_EMAIL) {
      return res.status(403).json({
        ok: false,
        error: 'A palavra-passe da conta titular da Direcção Municipal só pode ser alterada dentro do painel autenticado.',
      });
    }
    if (!inputBi || inputBi.length < 5) {
      return res.status(400).json({ ok: false, error: 'Informe o número do Bilhete de Identidade (BI).' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ ok: false, error: 'A nova palavra-passe deve ter no mínimo 6 caracteres.' });
    }

    const store = deps.getNetworkStore();
    const lookup = await lookupAccountRecordsAuthoritative(cleanEmail, store);
    if (lookup.isTombstoned) {
      return res.status(403).json({ ok: false, error: 'Esta conta foi removida pela Administração.' });
    }

    const candidates = [lookup.user, lookup.application, lookup.director, lookup.teacher, lookup.dmeStaff].filter(
      (c): c is Record<string, any> => Boolean(c)
    );
    if (candidates.length === 0) {
      return res.status(404).json({ ok: false, error: 'Nenhuma conta foi encontrada para este e-mail.' });
    }

    const knownBis = candidates
      .map((r) =>
        normalizeBiServer(r.biNumber || r.biNif || r.bi || r.registrationData?.biNif || r.registrationData?.bi)
      )
      .filter((b) => b.length >= 5);

    if (knownBis.length === 0) {
      return res.status(400).json({
        ok: false,
        error: 'Esta conta não possui BI registado para redefinição automática. Solicite apoio à Direcção Municipal.',
      });
    }
    if (!knownBis.includes(inputBi)) {
      return res.status(403).json({
        ok: false,
        error: 'O número do BI informado não corresponde ao registo oficial desta conta.',
      });
    }

    const newVerifier = encodePasswordVerifier(cleanEmail, newPassword);
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();
    const client = getSupabaseAdminClient();

    if (client) {
      if (lookup.user?.id) {
        const nextUser = { ...lookup.user, email: cleanEmail, passwordVerifier: newVerifier, updatedAt: nowIso, _updatedAt: nowMs };
        await upsertRowWithSchemaRecoveryServer(client, 'users', {
          id: sanitizeDocIdServer(lookup.user.id),
          email: cleanEmail,
          updated_at: nowIso,
          updated_at_ms: nowMs,
          data: nextUser,
        });
      }
      if (lookup.application?.id) {
        const nextApp = { ...lookup.application, email: cleanEmail, passwordVerifier: newVerifier, updatedAt: nowIso, _updatedAt: nowMs };
        await upsertRowWithSchemaRecoveryServer(client, 'applications', {
          id: sanitizeDocIdServer(lookup.application.id),
          email: cleanEmail,
          updated_at: nowIso,
          updated_at_ms: nowMs,
          data: nextApp,
        });
      }
    }

    if (Array.isArray(store.users)) {
      store.users = store.users.map((u: any) =>
        String(u?.email || '').toLowerCase() === cleanEmail ? { ...u, passwordVerifier: newVerifier, _updatedAt: nowMs } : u
      );
    }
    if (Array.isArray(store.applications)) {
      store.applications = store.applications.map((a: any) =>
        String(a?.email || '').toLowerCase() === cleanEmail ? { ...a, passwordVerifier: newVerifier, _updatedAt: nowMs } : a
      );
    }
    deps.persistNetworkStore(true);

    return res.json({ ok: true, verifier: newVerifier });
  });

  // 7. Public non-PII school list fallback for registration dropdown
  app.get('/api/supabase/public-schools', async (_req, res) => {
    const client = getSupabaseAdminClient();
    if (!client) {
      const store = deps.getNetworkStore();
      const fallback = (Array.isArray(store.schools) ? store.schools : []).map((s: any) => ({
        id: String(s.id || ''),
        name: String(s.name || ''),
        municipality: String(s.municipality || 'Quêssua'),
        codigoSige: s.codigoSIGE || s.codigoSige || undefined,
        status: 'ativa',
      }));
      return res.json({ ok: true, schools: fallback });
    }
    try {
      const { data, error } = await client.rpc('sigre_public_list_schools_for_signup');
      if (!error && Array.isArray(data) && data.length > 0) {
        return res.json({
          ok: true,
          schools: data.map((row: any) => ({
            id: String(row.id),
            name: String(row.name),
            municipality: row.municipality ? String(row.municipality) : 'Quêssua',
            codigoSige: row.codigo_sige ? String(row.codigo_sige) : undefined,
            status: 'ativa',
          })),
        });
      }
      const { data: rows } = await client.from('schools').select('id, name, codigo_sige, data').limit(200);
      const safeList = (Array.isArray(rows) ? rows : [])
        .map((r: any) => ({
          id: String(r.id),
          name: String(r.name || r.data?.name || ''),
          municipality: String(r.data?.municipality || 'Quêssua'),
          codigoSige: r.codigo_sige || r.data?.codigoSIGE || undefined,
          status: 'ativa',
        }))
        .filter((s) => s.id && s.name);
      return res.json({ ok: true, schools: safeList });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Falha ao carregar escolas públicas.' });
    }
  });

  // 8. Authenticated Supabase Health Check
  app.get('/api/supabase/health', async (req, res) => {
    const auth = await resolveSigreSessionOrFirebaseActor(req, deps);
    if (!auth.ok) {
      return res.status(auth.code).json({
        configured: isServerSupabaseConfigured(),
        connected: false,
        schemaReady: false,
        authRequired: true,
        error: auth.error,
      });
    }
    const { client } = getSupabaseRelayClientForRequest(req);
    if (!client) {
      return res.json({
        configured: true,
        connected: true,
        schemaReady: true,
        authRequired: false,
        serverLocalFallback: true,
        hasProfile: auth.actor.hasProfile,
        isDme: auth.actor.isDme,
        schoolId: auth.actor.schoolId || null,
      });
    }
    try {
      const { error } = await client.from('stats').select('id').limit(1);
      const schemaReady = !error || (error.code !== '42P01' && error.code !== 'PGRST205');
      return res.json({
        configured: true,
        connected: !error || schemaReady,
        schemaReady,
        authRequired: false,
        hasProfile: auth.actor.hasProfile,
        isDme: auth.actor.isDme,
        schoolId: auth.actor.schoolId || null,
      });
    } catch (err: any) {
      return res.json({
        configured: true,
        connected: false,
        schemaReady: false,
        error: err?.message || 'Erro de ligação ao Supabase.',
      });
    }
  });

  // 9. Authenticated Query Relay (structured operations only)
  app.post('/api/supabase/query', async (req, res) => {
    const auth = await resolveSigreSessionOrFirebaseActor(req, deps);
    if (!auth.ok) {
      return res.status(auth.code).json({ ok: false, error: { code: 'UNAUTHORIZED', message: auth.error } });
    }

    const op = String(req.body?.op || '').trim();
    const table = String(req.body?.table || '').trim();
    const access = enforceSupabaseRelayAccess(auth.actor, 'read', table);
    if (!access.allowed) {
      return res.status(access.status).json({ ok: false, error: { code: '42501', message: access.error } });
    }

    const needsSchoolIsolation =
      !auth.actor.isDme &&
      Boolean(auth.actor.schoolId) &&
      (SCHOOL_SCOPED_OPERATIONAL_TABLES.has(table) || table === 'homologacoes');

    const { client } = getSupabaseRelayClientForRequest(req);
    if (!client) {
      // Authenticated RBAC-scoped local store fallback when SUPABASE_SERVICE_ROLE_KEY is absent
      const store = deps.getNetworkStore();
      const rawItems = getStoreCollectionArray(store, table);
      let rows = rawItems.map(wrapStoreItemAsSupabaseRow);
      if (needsSchoolIsolation) {
        rows = rows.filter((r) => rowBelongsToSchool(r, auth.actor.schoolId, auth.actor.schoolName));
      }
      if (Array.isArray(req.body?.filters) && req.body.filters.length > 0) {
        rows = rows.filter((r) => matchesNetworkStoreFilters(r.data, req.body.filters));
      }
      if (op === 'get' || op === 'exists') {
        const docId = sanitizeDocIdServer(req.body?.id);
        const found = rows.find((r) => String(r.id).toLowerCase() === docId.toLowerCase()) || null;
        return res.json({ ok: true, data: found, storageMode: 'server_local_fallback' });
      }
      if (op === 'count') {
        return res.json({ ok: true, count: rows.length, storageMode: 'server_local_fallback' });
      }
      if (op === 'lookup_email') {
        const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
        const matched = rows
          .filter((r) => {
            const d = r.data || {};
            return (
              String(d.email || '').trim().toLowerCase() === cleanEmail ||
              String(d.emailPessoal || d.email_pessoal || '').trim().toLowerCase() === cleanEmail
            );
          })
          .map((r) => (r.data?.passwordVerifier ? { ...r, data: { ...r.data, passwordVerifier: undefined } } : r));
        return res.json({ ok: true, data: matched.slice(0, 5), storageMode: 'server_local_fallback' });
      }
      if (op === 'delta') {
        const sinceMs = Date.parse(String(req.body?.sinceIso || '')) || 0;
        const limit = Math.min(Math.max(Number(req.body?.limit ?? 200), 1), 500);
        const deltaRows = rows.filter((r) => Number(r.updated_at_ms || 0) > sinceMs).slice(0, limit);
        return res.json({ ok: true, data: deltaRows, storageMode: 'server_local_fallback' });
      }
      const from = Math.max(0, Number(req.body?.from ?? req.body?.offset ?? 0));
      const limit = Math.min(1000, Math.max(1, Number(req.body?.limit ?? req.body?.pageSize ?? 500)));
      const sliced = rows.slice(from, from + limit);
      if (op === 'raw_query' && (req.body?.maybeSingle || req.body?.single)) {
        return res.json({ ok: true, data: sliced[0] || null, storageMode: 'server_local_fallback' });
      }
      return res.json({ ok: true, data: sliced, count: rows.length, storageMode: 'server_local_fallback' });
    }

    try {
      if (op === 'get' || op === 'exists') {
        const docId = sanitizeDocIdServer(req.body?.id);
        if (!docId) {
          return res.status(400).json({ ok: false, error: { code: 'INVALID_ID', message: 'Identificador inválido.' } });
        }
        const selectCols = op === 'exists' ? 'id, school_id, data' : sanitizeSelectCols(req.body?.select || 'id, data, updated_at');
        const { data, error } = await client.from(table).select(selectCols).eq('id', docId).maybeSingle();
        if (error) return res.json({ ok: false, error });
        if (data && needsSchoolIsolation && !rowBelongsToSchool(data as any, auth.actor.schoolId, auth.actor.schoolName)) {
          return res.status(403).json({ ok: false, error: { code: '42501', message: 'Acesso negado fora da sua escola.' } });
        }
        return res.json({ ok: true, data: data || null });
      }

      if (op === 'count') {
        const countMode = req.body?.estimated && !req.body?.filters?.length ? 'estimated' : 'exact';
        let q: any = client.from(table).select('id', { count: countMode, head: true });
        q = applyStructuredFiltersToQuery(q, table, req.body?.filters);
        if (needsSchoolIsolation && auth.actor.schoolId) {
          q = q.or(`school_id.eq.${auth.actor.schoolId},data->>schoolId.eq.${auth.actor.schoolId}`);
        }
        const { count, error } = await q;
        if (error) {
          const errCode = String(error?.code || '');
          if (table === 'homologacoes' && (errCode === '42P01' || errCode === 'PGRST205')) {
            return res.json({ ok: true, count: 0, skippedOptionalTable: true });
          }
          return res.json({ ok: false, error });
        }
        return res.json({ ok: true, count: Number(count ?? 0) });
      }

      if (op === 'list' || op === 'page') {
        let activeSelect = sanitizeSelectCols(req.body?.select || 'id, data, updated_at');
        let activeOrder = resolveOrderColumnServer(table, req.body?.orderField || req.body?.orderCol);
        const ascending = Boolean(req.body?.ascending ?? (req.body?.orderDirection === 'asc'));
        const from = Math.max(0, Number(req.body?.from ?? req.body?.offset ?? 0));
        const maxLen = op === 'list' ? 1000 : 500;
        const requestedLen = Math.min(maxLen, Math.max(1, Number(req.body?.limit ?? req.body?.pageSize ?? 500)));
        const to = typeof req.body?.to === 'number' ? Math.min(req.body.to, from + maxLen - 1) : from + requestedLen - 1;

        for (let attempt = 0; attempt < 2; attempt++) {
          let q: any = client.from(table).select(activeSelect);
          q = applyStructuredFiltersToQuery(q, table, req.body?.filters);
          if (req.body?.searchField && req.body?.searchQuery) {
            q = applyStructuredFiltersToQuery(q, table, [
              { field: String(req.body.searchField), op: 'ilike', value: String(req.body.searchQuery) },
            ]);
          }
          if (needsSchoolIsolation && auth.actor.schoolId) {
            q = q.or(`school_id.eq.${auth.actor.schoolId},data->>schoolId.eq.${auth.actor.schoolId}`);
          }
          q = q.order(activeOrder, { ascending });
          if (activeOrder !== 'id') q = q.order('id', { ascending: true });
          q = q.range(from, to);

          const { data, error } = await q;
          if (!error) {
            const safeRows = needsSchoolIsolation
              ? (data || []).filter((r: any) => rowBelongsToSchool(r, auth.actor.schoolId, auth.actor.schoolName))
              : data || [];
            return res.json({ ok: true, data: safeRows });
          }
          const code = String(error?.code || '');
          const msg = String(error?.message || '');
          if (table === 'homologacoes' && (code === '42P01' || code === 'PGRST205')) {
            return res.json({ ok: true, data: [], skippedOptionalTable: true });
          }
          if (attempt === 0 && (code === '42703' || code === 'PGRST204' || /column .* does not exist/i.test(msg))) {
            activeOrder = 'id';
            if (activeSelect === 'id, data, updated_at') activeSelect = 'id, data';
            continue;
          }
          return res.json({ ok: false, error });
        }
      }

      if (op === 'delta') {
        const sinceIso = String(req.body?.sinceIso || '');
        const limit = Math.min(Math.max(Number(req.body?.limit ?? 200), 1), 500);
        let q: any = client
          .from(table)
          .select('id, data, updated_at')
          .gt('updated_at', sinceIso)
          .order('updated_at', { ascending: true })
          .limit(limit);
        q = applyStructuredFiltersToQuery(q, table, req.body?.filters);
        if (needsSchoolIsolation && auth.actor.schoolId) {
          q = q.or(`school_id.eq.${auth.actor.schoolId},data->>schoolId.eq.${auth.actor.schoolId}`);
        }
        const { data, error } = await q;
        if (error) return res.json({ ok: false, error });
        return res.json({ ok: true, data: data || [] });
      }

      if (op === 'lookup_email') {
        const cleanEmail = String(req.body?.email || '').trim().replace(/[,()"'\\;]/g, '').toLowerCase();
        const emailCols: string[] = Array.isArray(req.body?.emailCols) ? req.body.emailCols : ['email'];
        const safeCols = emailCols.map(sanitizeColumnName).filter(Boolean);
        if (!cleanEmail || safeCols.length === 0) {
          return res.json({ ok: true, data: [] });
        }
        const orExpr = safeCols.map((c) => `${c}.ilike.${cleanEmail}`).join(',');
        const { data, error } = await client.from(table).select('id, data, updated_at').or(orExpr).limit(5);
        if (error) return res.json({ ok: false, error });
        const safeRows = (data || []).map((r: any) => {
          if (r?.data?.passwordVerifier) {
            return { ...r, data: { ...r.data, passwordVerifier: undefined } };
          }
          return r;
        });
        return res.json({ ok: true, data: safeRows });
      }

      if (op === 'raw_query') {
        const selectCols = req.body?.select ? String(req.body.select).slice(0, 300) : '*';
        const isHead = Boolean(req.body?.head);
        const countMode = req.body?.countMode === 'estimated' || req.body?.countMode === 'exact' ? req.body.countMode : undefined;
        let q: any = isHead || countMode
          ? client.from(table).select(selectCols, { count: countMode || 'exact', head: isHead })
          : client.from(table).select(selectCols);
        if (Array.isArray(req.body?.filters)) {
          for (const f of req.body.filters) {
            const col = sanitizeColumnName(f?.col);
            if (!col) continue;
            const fop = String(f?.op || 'eq');
            if (fop === 'eq') q = q.eq(col, f.value);
            else if (fop === 'neq') q = q.neq(col, f.value);
            else if (fop === 'in' && Array.isArray(f.value)) q = q.in(col, f.value);
            else if (fop === 'ilike') q = q.ilike(col, String(f.value));
            else if (fop === 'gt') q = q.gt(col, f.value);
            else if (fop === 'gte') q = q.gte(col, f.value);
            else if (fop === 'lt') q = q.lt(col, f.value);
            else if (fop === 'is') q = q.is(col, f.value);
          }
        }
        if (typeof req.body?.orExpr === 'string' && req.body.orExpr.trim()) {
          const expr = req.body.orExpr.trim().slice(0, 400);
          if (!expr.includes(';')) q = q.or(expr);
        }
        if (Array.isArray(req.body?.order)) {
          for (const o of req.body.order) {
            const oCol = sanitizeColumnName(o?.col);
            if (oCol) q = q.order(oCol, { ascending: Boolean(o?.ascending) });
          }
        }
        if (Array.isArray(req.body?.range) && req.body.range.length === 2) {
          q = q.range(Math.max(0, Number(req.body.range[0])), Math.max(0, Number(req.body.range[1])));
        } else if (typeof req.body?.limit === 'number') {
          q = q.limit(Math.min(1000, Math.max(1, Number(req.body.limit))));
        }
        if (req.body?.maybeSingle) q = q.maybeSingle();
        else if (req.body?.single) q = q.single();
        const { data, count, error } = await q;
        if (error) return res.json({ ok: false, error });
        return res.json({ ok: true, data: data ?? null, ...(typeof count === 'number' ? { count } : {}) });
      }

      return res.status(400).json({ ok: false, error: { code: 'INVALID_OP', message: 'Operação de consulta não suportada.' } });
    } catch (err: any) {
      return res.json({
        ok: false,
        error: { code: err?.code || 'QUERY_ERROR', message: err?.message || 'Erro ao consultar Supabase.' },
      });
    }
  });

  // 10. Authenticated Single Write / Upsert / Update Relay with schema recovery + school isolation
  app.post('/api/supabase/write', async (req, res) => {
    const auth = await resolveSigreSessionOrFirebaseActor(req, deps);
    if (!auth.ok) {
      return res.status(auth.code).json({ ok: false, error: { code: 'UNAUTHORIZED', message: auth.error } });
    }

    const table = String(req.body?.table || '').trim();
    const isRelational = RELATIONAL_NON_JSON_TABLES.has(table);
    const rawId = req.body?.id || req.body?.row?.id;
    const docId = rawId ? sanitizeDocIdServer(rawId) : '';
    const mode: 'upsert' | 'update' | 'insert' =
      req.body?.mode === 'update' ? 'update' : req.body?.mode === 'insert' ? 'insert' : 'upsert';
    const allowUpsertIfMissing = req.body?.allowUpsertIfMissing !== false && Boolean(docId);
    const rawRow = req.body?.row && typeof req.body.row === 'object' ? req.body.row : null;
    const writeFilters = Array.isArray(req.body?.filters) ? req.body.filters : null;

    if (!rawRow || (!docId && !isRelational && !writeFilters)) {
      return res.status(400).json({ ok: false, error: { code: 'INVALID_PAYLOAD', message: 'ID ou dados em falta para gravação.' } });
    }

    const access = enforceSupabaseRelayAccess(auth.actor, 'write', table, { docId: docId || undefined, row: rawRow });
    if (!access.allowed) {
      return res.status(access.status).json({ ok: false, error: { code: '42501', message: access.error } });
    }

    let workingRow = sanitizeInboundRow(table, docId || undefined, rawRow);
    const scopeCheck = enforceRowSchoolScopeOnWrite(auth.actor, table, workingRow);
    if (!scopeCheck.ok || !scopeCheck.sanitizedRow) {
      return res.status(403).json({ ok: false, error: { code: '42501', message: scopeCheck.error || 'Escopo escolar inválido.' } });
    }
    workingRow = scopeCheck.sanitizedRow;

    const { client } = getSupabaseRelayClientForRequest(req);
    if (!client) {
      // Authenticated RBAC-enforced server local store fallback when SUPABASE_SERVICE_ROLE_KEY is absent
      const store = deps.getNetworkStore();
      const arr = getStoreCollectionArray(store, table);
      const unwrapped = unwrapSupabaseRow({ ...workingRow, ...(docId ? { id: docId } : {}) }) || { ...workingRow, id: docId || `rec_${Date.now()}` };
      const finalId = String(unwrapped.id || docId || `rec_${Date.now()}`);
      unwrapped.id = finalId;
      unwrapped.updatedAt = unwrapped.updatedAt || new Date().toISOString();
      unwrapped._updatedAt = Number(unwrapped._updatedAt || Date.now());
      const existingIdx = arr.findIndex((item: any) => String(item?.id || '').toLowerCase() === finalId.toLowerCase());
      if (existingIdx >= 0) {
        if (!auth.actor.isDme && SCHOOL_SCOPED_OPERATIONAL_TABLES.has(table)) {
          const existingRow = wrapStoreItemAsSupabaseRow(arr[existingIdx]);
          if (!rowBelongsToSchool(existingRow, auth.actor.schoolId, auth.actor.schoolName)) {
            return res.status(403).json({
              ok: false,
              error: { code: '42501', message: 'Não tem permissão para alterar registos pertencentes a outra escola.' },
            });
          }
        }
        arr[existingIdx] = { ...arr[existingIdx], ...unwrapped, id: finalId };
      } else {
        arr.push(unwrapped);
      }
      deps.persistNetworkStore(false);
      return res.json({
        ok: true,
        data: { id: finalId, updated_at: unwrapped.updatedAt },
        storageMode: 'server_local_fallback',
      });
    }

    // Verify ownership of existing DB record before mutating if not DME
    if (docId && !auth.actor.isDme && SCHOOL_SCOPED_OPERATIONAL_TABLES.has(table)) {
      const { data: existingRow } = await client.from(table).select('id, school_id, data').eq('id', docId).maybeSingle();
      if (existingRow && !rowBelongsToSchool(existingRow as any, auth.actor.schoolId, auth.actor.schoolName)) {
        return res.status(403).json({
          ok: false,
          error: { code: '42501', message: 'Não tem permissão para alterar registos pertencentes a outra escola.' },
        });
      }
    }

    let effectiveMode: 'upsert' | 'update' | 'insert' = mode;
    let ackSelect = isRelational
      ? (req.body?.select ? String(req.body.select).slice(0, 200) : '*')
      : table === 'audit_logs' || table === 'stats' || table === 'backups' || table === 'system_health' || table === 'admins'
      ? 'id'
      : 'id, updated_at';

    try {
      for (let attempt = 0; attempt < 5; attempt++) {
        let q: any;
        let expectsArray = false;
        if (effectiveMode === 'update') {
          const patch = { ...workingRow };
          delete patch.id;
          q = client.from(table).update(patch);
          if (docId) {
            q = q.eq('id', docId).select(ackSelect).maybeSingle();
          } else if (writeFilters) {
            for (const f of writeFilters) {
              const col = sanitizeColumnName(f?.col);
              if (col) q = f?.op === 'in' && Array.isArray(f.value) ? q.in(col, f.value) : q.eq(col, f.value);
            }
            expectsArray = true;
            q = q.select(ackSelect);
          } else {
            q = q.select(ackSelect).maybeSingle();
          }
        } else if (effectiveMode === 'insert') {
          q = client.from(table).insert(workingRow).select(ackSelect).maybeSingle();
        } else {
          const onConflict = typeof req.body?.onConflict === 'string' && req.body.onConflict.trim()
            ? req.body.onConflict.trim()
            : 'id';
          const upsertOpts: any = { onConflict };
          if (req.body?.ignoreDuplicates) upsertOpts.ignoreDuplicates = true;
          q = client.from(table).upsert(workingRow, upsertOpts).select(ackSelect).maybeSingle();
        }

        const { data, error } = await q;
        if (!error) {
          const normalizedData = expectsArray && Array.isArray(data) ? data[0] || null : data;
          if (!normalizedData && effectiveMode === 'update' && allowUpsertIfMissing) {
            effectiveMode = 'upsert';
            continue;
          }
          // When approving/activating an institutional account or roster entry, clear any colliding tombstones
          // and keep networkStore in sync so session resolution reflects live Supabase approvals immediately.
          if (
            table === 'users' ||
            table === 'applications' ||
            table === 'homologacoes' ||
            table === 'directors' ||
            table === 'teachers' ||
            table === 'dme_staff'
          ) {
            const rowEmail = String(workingRow.email || workingRow.data?.email || '').trim().toLowerCase();
            const rowStatus = String(workingRow.status || workingRow.data?.status || '').trim().toLowerCase();
            const rowUserId = String(workingRow.user_id || workingRow.data?.userId || '').trim();
            if (rowStatus === 'ativo' || rowStatus === 'aprovado' || rowStatus === 'pendente') {
              void clearSupabaseTombstonesForIdentifiers(client, [docId, rowUserId, rowEmail]);
            }
            if ((table === 'users' || table === 'applications') && (rowEmail || docId)) {
              try {
                const store = deps.getNetworkStore();
                const unwrapped = unwrapSupabaseRow({ ...workingRow, ...(docId ? { id: docId } : {}) });
                if (unwrapped) {
                  if (table === 'users') {
                    store.users = [
                      ...(Array.isArray(store.users) ? store.users : []).filter(
                        (u: any) =>
                          !(
                            (docId && String(u?.id || '').toLowerCase() === docId.toLowerCase()) ||
                            (rowEmail && String(u?.email || '').trim().toLowerCase() === rowEmail)
                          )
                      ),
                      unwrapped,
                    ];
                  } else if (table === 'applications') {
                    store.applications = [
                      ...(Array.isArray(store.applications) ? store.applications : []).filter(
                        (a: any) =>
                          !(
                            (docId && String(a?.id || '').toLowerCase() === docId.toLowerCase()) ||
                            (rowEmail && String(a?.email || '').trim().toLowerCase() === rowEmail)
                          )
                      ),
                      unwrapped,
                    ];
                  }
                  deps.persistNetworkStore(false);
                }
              } catch {}
            }
          }
          if (!normalizedData && req.body?.ignoreDuplicates) {
            return res.json({ ok: true, data: docId ? { id: docId } : workingRow });
          }
          return res.json({ ok: true, data: normalizedData || (docId ? { id: docId } : workingRow) });
        }

        if (effectiveMode === 'update' && allowUpsertIfMissing && String(error.code || '') === 'PGRST116') {
          effectiveMode = 'upsert';
          continue;
        }

        const missingCol = extractMissingColFromErr(error);
        if (missingCol === 'updated_at' && ackSelect !== 'id') {
          ackSelect = 'id';
          continue;
        }
        if (missingCol && missingCol !== 'id' && missingCol !== 'data' && missingCol in workingRow) {
          delete workingRow[missingCol];
          continue;
        }
        const errCode = String(error?.code || '');
        if (table === 'homologacoes' && (errCode === '42P01' || errCode === 'PGRST205')) {
          return res.json({ ok: true, data: docId ? { id: docId } : workingRow, skippedOptionalTable: true });
        }

        return res.json({ ok: false, error });
      }
      return res.json({ ok: false, error: { code: 'SCHEMA_RETRY_LIMIT', message: 'Limite de adaptação de esquema atingido.' } });
    } catch (err: any) {
      return res.json({ ok: false, error: { code: err?.code || 'WRITE_ERROR', message: err?.message || 'Falha ao gravar no Supabase.' } });
    }
  });

  // 11. Authenticated Batch Upsert Relay
  app.post('/api/supabase/batch-upsert', async (req, res) => {
    const auth = await resolveSigreSessionOrFirebaseActor(req, deps);
    if (!auth.ok) {
      return res.status(auth.code).json({ ok: false, error: { code: 'UNAUTHORIZED', message: auth.error } });
    }

    const table = String(req.body?.table || '').trim();
    const rawRows: any[] = Array.isArray(req.body?.rows) ? req.body.rows : [];
    const access = enforceSupabaseRelayAccess(auth.actor, 'write', table, { row: rawRows[0] });
    if (!access.allowed) {
      return res.status(access.status).json({ ok: false, error: { code: '42501', message: access.error } });
    }

    const isRelational = RELATIONAL_NON_JSON_TABLES.has(table);
    let rows: Record<string, any>[] = [];
    for (const r of rawRows.slice(0, 200)) {
      const id = r?.id ? sanitizeDocIdServer(r.id) : '';
      if (!id && !isRelational) continue;
      const sanitized = sanitizeInboundRow(table, id || undefined, r);
      const scoped = enforceRowSchoolScopeOnWrite(auth.actor, table, sanitized);
      if (!scoped.ok || !scoped.sanitizedRow) {
        return res.status(403).json({ ok: false, error: { code: '42501', message: scoped.error || 'Escopo escolar inválido.' } });
      }
      rows.push(scoped.sanitizedRow);
    }

    if (rows.length === 0) {
      return res.json({ ok: true, count: 0 });
    }

    const { client } = getSupabaseRelayClientForRequest(req);
    if (!client) {
      const store = deps.getNetworkStore();
      const arr = getStoreCollectionArray(store, table);
      for (const r of rows) {
        const unwrapped = unwrapSupabaseRow(r);
        if (!unwrapped || !unwrapped.id) continue;
        const idx = arr.findIndex((item: any) => String(item?.id || '').toLowerCase() === String(unwrapped.id).toLowerCase());
        if (idx >= 0) arr[idx] = { ...arr[idx], ...unwrapped };
        else arr.push(unwrapped);
      }
      deps.persistNetworkStore(false);
      return res.json({ ok: true, count: rows.length, confirmedCount: arr.length, storageMode: 'server_local_fallback' });
    }

    try {
      const onConflict = typeof req.body?.onConflict === 'string' && req.body.onConflict.trim()
        ? req.body.onConflict.trim()
        : 'id';
      const upsertOpts: any = { onConflict };
      if (req.body?.ignoreDuplicates) upsertOpts.ignoreDuplicates = true;

      for (let attempt = 0; attempt < 5; attempt++) {
        const { error } = await client.from(table).upsert(rows, upsertOpts);
        if (!error) {
          let confirmedCount: number | null = null;
          if (req.body?.confirmCount === true) {
            const cRes = await client.from(table).select('id', { count: 'exact', head: true });
            if (!cRes.error && typeof cRes.count === 'number') confirmedCount = cRes.count;
          }
          return res.json({ ok: true, count: rows.length, confirmedCount });
        }
        const missingCol = extractMissingColFromErr(error);
        if (missingCol && missingCol !== 'id' && missingCol !== 'data') {
          rows = rows.map((r) => {
            const copy = { ...r };
            delete copy[missingCol];
            return copy;
          });
          continue;
        }
        const batchErrCode = String(error?.code || '');
        if (table === 'homologacoes' && (batchErrCode === '42P01' || batchErrCode === 'PGRST205')) {
          return res.json({ ok: true, count: rows.length, confirmedCount: null, skippedOptionalTable: true });
        }
        return res.json({ ok: false, error });
      }
      return res.json({ ok: false, error: { code: 'SCHEMA_RETRY_LIMIT', message: 'Limite de adaptação de esquema atingido no lote.' } });
    } catch (err: any) {
      return res.json({ ok: false, error: { code: err?.code || 'BATCH_ERROR', message: err?.message || 'Erro no lote.' } });
    }
  });

  // 12. Authenticated Delete + Tombstone Relay
  app.post('/api/supabase/delete', async (req, res) => {
    const auth = await resolveSigreSessionOrFirebaseActor(req, deps);
    if (!auth.ok) {
      return res.status(auth.code).json({ ok: false, error: { code: 'UNAUTHORIZED', message: auth.error } });
    }

    const table = String(req.body?.table || '').trim();
    const docId = req.body?.id ? sanitizeDocIdServer(req.body.id) : '';
    const colName = String(req.body?.colName || table).trim();
    const access = enforceSupabaseRelayAccess(auth.actor, 'delete', table, { docId });
    if (!access.allowed) {
      return res.status(access.status).json({ ok: false, error: { code: '42501', message: access.error } });
    }

    const { client } = getSupabaseRelayClientForRequest(req);
    if (!client) {
      const store = deps.getNetworkStore();
      const arr = getStoreCollectionArray(store, table);
      if (docId) {
        const idx = arr.findIndex((item: any) => String(item?.id || '').toLowerCase() === docId.toLowerCase());
        if (idx >= 0) {
          if (!auth.actor.isDme && (SCHOOL_SCOPED_OPERATIONAL_TABLES.has(table) || table === 'homologacoes')) {
            const existingRow = wrapStoreItemAsSupabaseRow(arr[idx]);
            if (!rowBelongsToSchool(existingRow, auth.actor.schoolId, auth.actor.schoolName)) {
              return res.status(403).json({
                ok: false,
                error: { code: '42501', message: 'Não é permitido eliminar registos de outra unidade escolar.' },
              });
            }
          }
          arr.splice(idx, 1);
          deps.persistNetworkStore(false);
        }
      }
      return res.json({ ok: true, deletedRows: [], storageMode: 'server_local_fallback' });
    }

    try {
      // Filtered bulk delete
      if (!docId && Array.isArray(req.body?.filters)) {
        const isRelational = RELATIONAL_NON_JSON_TABLES.has(table);
        let q: any = client.from(table).select(isRelational ? 'id' : 'id, school_id, data').limit(500);
        q = applyStructuredFiltersToQuery(q, table, req.body.filters);
        if (!auth.actor.isDme && auth.actor.schoolId && !isRelational) {
          q = q.or(`school_id.eq.${auth.actor.schoolId},data->>schoolId.eq.${auth.actor.schoolId}`);
        }
        const { data: rows, error: selErr } = await q;
        if (selErr) {
          const selCode = String(selErr?.code || '');
          if (table === 'homologacoes' && (selCode === '42P01' || selCode === 'PGRST205')) {
            return res.json({ ok: true, deletedRows: [], skippedOptionalTable: true });
          }
          return res.json({ ok: false, error: selErr });
        }
        const allowedRows = (!auth.actor.isDme && SCHOOL_SCOPED_OPERATIONAL_TABLES.has(table))
          ? (rows || []).filter((r: any) => rowBelongsToSchool(r, auth.actor.schoolId, auth.actor.schoolName))
          : (rows || []);
        const ids = allowedRows.map((r: any) => r.id).filter(Boolean);
        if (ids.length > 0) {
          const { error: delErr } = await client.from(table).delete().in('id', ids);
          if (delErr) return res.json({ ok: false, error: delErr });
        }
        return res.json({ ok: true, deletedRows: allowedRows });
      }

      if (!docId) {
        return res.status(400).json({ ok: false, error: { code: 'INVALID_ID', message: 'ID inválido para eliminação.' } });
      }

      if (!auth.actor.isDme && (SCHOOL_SCOPED_OPERATIONAL_TABLES.has(table) || table === 'homologacoes')) {
        const { data: existingRow } = await client.from(table).select('id, school_id, data').eq('id', docId).maybeSingle();
        if (existingRow && !rowBelongsToSchool(existingRow as any, auth.actor.schoolId, auth.actor.schoolName)) {
          return res.status(403).json({
            ok: false,
            error: { code: '42501', message: 'Não é permitido eliminar registos de outra unidade escolar.' },
          });
        }
      }

      const { error } = await client.from(table).delete().eq('id', docId);
      if (error) {
        const errCode = String(error?.code || '');
        if (table === 'homologacoes' && (errCode === '42P01' || errCode === 'PGRST205')) {
          return res.json({ ok: true, skippedOptionalTable: true });
        }
        return res.json({ ok: false, error });
      }

      if (req.body?.recordTombstone !== false && table !== 'tombstones' && table !== 'chat_notes') {
        const normId = docId.toLowerCase().replace(/[^a-z0-9._:-]/g, '_');
        const tombKey = `${colName}::${normId}`;
        const tombId = `${table}__${normId}`.slice(0, 120);
        const nowIso = new Date().toISOString();
        const nowMs = Date.now();
        void Promise.resolve(
          client.from('tombstones').upsert(
            {
              id: tombId,
              key: tombKey,
              col: colName,
              entity_id: docId,
              deleted_at: nowIso,
              updated_at: nowIso,
              updated_at_ms: nowMs,
              sync_source: 'server',
              pending_firestore_sync: false,
              data: { id: tombId, key: tombKey, col: colName, table, entityId: docId, deletedAt: nowIso, updatedAt: nowIso, _updatedAt: nowMs },
            },
            { onConflict: 'id' }
          )
        ).catch(() => {});
      }

      return res.json({ ok: true });
    } catch (err: any) {
      return res.json({ ok: false, error: { code: err?.code || 'DELETE_ERROR', message: err?.message || 'Erro ao eliminar no Supabase.' } });
    }
  });

  // 13. Authenticated RPC Relay (strict allowlist + server RBAC)
  app.post('/api/supabase/rpc', async (req, res) => {
    const rpcName = String(req.body?.fn || '').trim();
    const args = req.body?.args && typeof req.body.args === 'object' ? req.body.args : {};
    if (!RELAY_ALLOWED_RPCS.has(rpcName)) {
      return res.status(403).json({ ok: false, error: { code: '42501', message: `Função RPC "${rpcName}" não permitida.` } });
    }

    const { client } = getSupabaseRelayClientForRequest(req);

    if (rpcName === 'sigre_public_list_schools_for_signup') {
      if (!client) {
        const store = deps.getNetworkStore();
        const fallback = (Array.isArray(store.schools) ? store.schools : []).map((s: any) => ({
          id: String(s.id || ''),
          name: String(s.name || ''),
          municipality: String(s.municipality || 'Quêssua'),
          codigo_sige: s.codigoSIGE || s.codigoSige || null,
        }));
        return res.json({ ok: true, data: fallback, storageMode: 'server_local_fallback' });
      }
      const { data, error } = await client.rpc(rpcName);
      return res.json({ ok: !error, data, error });
    }

    const auth = await resolveSigreSessionOrFirebaseActor(req, deps);
    if (!auth.ok) {
      return res.status(auth.code).json({ ok: false, error: { code: 'UNAUTHORIZED', message: auth.error } });
    }
    if (auth.actor.status === 'rejeitado' || auth.actor.status === 'removido') {
      return res.status(403).json({ ok: false, error: { code: '42501', message: 'Conta sem permissão.' } });
    }

    if (rpcName === 'sigre_connection_health') {
      return res.json({
        ok: true,
        data: {
          schema_ready: true,
          authenticated: true,
          has_profile: auth.actor.hasProfile,
          is_dme: auth.actor.isDme,
          school_id: auth.actor.schoolId || null,
        },
      });
    }

    if (rpcName === 'sigre_increment_dashboard_stats' || rpcName === 'sigre_approve_user_account') {
      if (!auth.actor.isDme) {
        return res.status(403).json({
          ok: false,
          error: { code: '42501', message: 'Apenas a Direcção Municipal da Educação pode executar esta operação.' },
        });
      }
    }

    if (!client) {
      if (rpcName === 'get_sigre_badge_counts') {
        const store = deps.getNetworkStore();
        const scopedSchoolId = !auth.actor.isDme ? auth.actor.schoolId : undefined;
        const countArr = (key: string, filterFn?: (item: any) => boolean) => {
          let list = Array.isArray(store[key]) ? store[key] : [];
          if (scopedSchoolId && (key === 'teachers' || key === 'students' || key === 'directors')) {
            list = list.filter((item: any) => String(item?.schoolId || item?.escolaId || '') === scopedSchoolId);
          }
          if (filterFn) list = list.filter(filterFn);
          return list.length;
        };
        return res.json({
          ok: true,
          data: {
            escolas: countArr('schools'),
            directores: countArr('directors'),
            professores: countArr('teachers'),
            alunos: countArr('students'),
            homologacoes_pendentes: auth.actor.isDme
              ? countArr('applications', (a: any) => String(a?.status || '').toLowerCase() === 'pendente')
              : 0,
            servicos_pendentes: auth.actor.isDme
              ? countArr('quickRequests', (q: any) => String(q?.status || '').toLowerCase() === 'pendente')
              : 0,
          },
          storageMode: 'server_local_fallback',
        });
      }
      return res.json({ ok: true, data: null, storageMode: 'server_local_fallback' });
    }

    if (rpcName === 'get_sigre_badge_counts') {
      try {
        // Replicate role-aware badge counts safely using service_role
        const scopedSchoolId = !auth.actor.isDme ? auth.actor.schoolId : undefined;
        const countTable = async (tbl: string, filters?: Array<{ col: string; val: any }>) => {
          let q: any = client.from(tbl).select('id', { count: 'exact', head: true });
          if (scopedSchoolId && (tbl === 'teachers' || tbl === 'students' || tbl === 'directors')) {
            q = q.or(`school_id.eq.${scopedSchoolId},data->>schoolId.eq.${scopedSchoolId}`);
          }
          if (filters) {
            for (const f of filters) q = q.eq(f.col, f.val);
          }
          const r = await q;
          return Number(r.count ?? 0);
        };
        const [escolas, directores, professores, alunos, homologacoes_pendentes, servicos_pendentes] = await Promise.all([
          countTable('schools'),
          countTable('directors'),
          countTable('teachers'),
          countTable('students'),
          auth.actor.isDme ? countTable('applications', [{ col: 'status', val: 'pendente' }]) : Promise.resolve(0),
          auth.actor.isDme ? countTable('quick_requests', [{ col: 'status', val: 'pendente' }]) : Promise.resolve(0),
        ]);
        return res.json({
          ok: true,
          data: { escolas, directores, professores, alunos, homologacoes_pendentes, servicos_pendentes },
        });
      } catch (err: any) {
        return res.json({ ok: false, error: { code: 'RPC_ERROR', message: err?.message || 'Falha ao contar indicadores.' } });
      }
    }

    try {
      const { data, error } = await client.rpc(rpcName, args);
      return res.json({ ok: !error, data: data ?? null, error });
    } catch (err: any) {
      return res.json({ ok: false, error: { code: err?.code || 'RPC_ERROR', message: err?.message || 'Falha na RPC.' } });
    }
  });
}
