/**
 * Write No-Op Guard (Normalized Content Hash) for Editable Records.
 *
 * Guardrails:
 * - Strips ONLY volatile timestamp fields (`updatedAt`, `_updatedAt`) when computing the hash.
 * - NEVER blocks official acts (matrículas/approvals, service emissions, declarations,
 *   attendance locks, submitted/homologated mini-pautas, audit/transactions/chat/meetings).
 * - Scoped by active user UID (`cacheScope.ts`) and cleared on account switch/delete.
 */

import { getActiveCacheUid, onCacheUidChange } from './cacheScope';

export const OFFICIAL_ACT_TABLES = new Set<string>([
  'applications',
  'quick_requests',
  'declaracao_servico',
  'efectividade',
  'guias_ferias',
  'guias_colocacao',
  'fichas_avaliacao',
  'attendance',
  'student_attendance',
  'teacher_attendance',
  'attendance_notes',
  'audit_logs',
  'transactions',
  'tombstones',
  'backups',
  'chat_messages',
  'meetings',
  'meeting_participants',
  'meeting_signals',
  'meeting_chat',
  'notificacoes_operacionais',
  'system_health',
  'stats',
]);

const OFFICIAL_ACT_STATUSES = new Set<string>([
  'submetida',
  'submetido',
  'devolvida',
  'devolvido',
  'homologada',
  'homologado',
  'aprovado',
  'aprovada',
  'rejeitado',
  'rejeitada',
  'indeferido',
  'indeferida',
  'trancada',
  'trancado',
  'emitida',
  'emitido',
  'concluido',
  'concluida',
]);

const VOLATILE_HASH_KEYS = new Set<string>(['updatedAt', '_updatedAt']);

const MAX_CONFIRMED_HASH_ENTRIES = 1500;
const confirmedDocHashes = new Map<string, string>();

onCacheUidChange(() => {
  confirmedDocHashes.clear();
});

export function isOfficialActWrite(table: string, payload?: Record<string, any> | null): boolean {
  const normTable = String(table || '').trim().toLowerCase();
  if (!normTable || OFFICIAL_ACT_TABLES.has(normTable)) return true;
  if (!payload || typeof payload !== 'object') return false;
  if (payload.isLocked === true || payload._forceWrite === true || payload.idempotencyKey) {
    return true;
  }
  const statusVal = String(payload.status || payload.estado || '')
    .trim()
    .toLowerCase();
  if (statusVal && OFFICIAL_ACT_STATUSES.has(statusVal)) {
    return true;
  }
  return false;
}

function stableSerializeExcludingVolatile(value: unknown, isRoot: boolean): string {
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'string' || t === 'number' || t === 'boolean') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? 'null' : stableSerializeExcludingVolatile(item, false))).join(',')}]`;
  }
  if (t === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj)
      .filter((k) => {
        if (isRoot && VOLATILE_HASH_KEYS.has(k)) return false;
        return obj[k] !== undefined;
      })
      .sort();
    const parts: string[] = [];
    for (const k of keys) {
      parts.push(`${JSON.stringify(k)}:${stableSerializeExcludingVolatile(obj[k], false)}`);
    }
    return `{${parts.join(',')}}`;
  }
  return 'null';
}

/**
 * Computes a deterministic 64-bit FNV-1a content hash ignoring ONLY `updatedAt` and `_updatedAt`.
 */
export function computeNormalizedPayloadHash(record: Record<string, any>): string {
  const serialized = stableSerializeExcludingVolatile(record, true);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < serialized.length; i++) {
    const c = serialized.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}:${serialized.length}`;
}

function makeHashKey(table: string, docId: string): string {
  const uid = getActiveCacheUid();
  return `${uid}::${String(table || '').trim().toLowerCase()}::${String(docId || '').trim()}`;
}

export function recordConfirmedDocHash(
  table: string,
  docId: string,
  record: Record<string, any> | null | undefined
): void {
  if (!record || typeof record !== 'object' || !docId) return;
  if (OFFICIAL_ACT_TABLES.has(String(table || '').trim().toLowerCase())) return;
  const key = makeHashKey(table, docId);
  if (confirmedDocHashes.size >= MAX_CONFIRMED_HASH_ENTRIES && !confirmedDocHashes.has(key)) {
    const firstKey = confirmedDocHashes.keys().next().value;
    if (firstKey) confirmedDocHashes.delete(firstKey);
  }
  confirmedDocHashes.set(key, computeNormalizedPayloadHash(record));
}

export function clearConfirmedDocHash(table: string, docId: string): void {
  if (!table || !docId) return;
  confirmedDocHashes.delete(makeHashKey(table, docId));
}

export function clearAllConfirmedDocHashes(): void {
  confirmedDocHashes.clear();
}

/**
 * Returns `true` ONLY when:
 * 1. The write is NOT an official act (`isOfficialActWrite === false`), AND
 * 2. The normalized payload hash (ignoring ONLY `updatedAt` / `_updatedAt`) matches either
 *    the last server-confirmed hash for `(uid, table, docId)` or a supplied full `existingRecord`.
 */
export function isNoOpWrite(
  table: string,
  docId: string,
  candidatePayload: Record<string, any>,
  existingRecord?: Record<string, any> | null
): boolean {
  if (!docId || !candidatePayload || typeof candidatePayload !== 'object') return false;
  if (isOfficialActWrite(table, candidatePayload)) return false;

  const candidateHash = computeNormalizedPayloadHash(candidatePayload);
  const confirmedHash = confirmedDocHashes.get(makeHashKey(table, docId));
  if (confirmedHash && confirmedHash === candidateHash) {
    return true;
  }
  if (existingRecord && typeof existingRecord === 'object' && Object.keys(existingRecord).length > 0) {
    if (computeNormalizedPayloadHash(existingRecord) === candidateHash) {
      return true;
    }
  }
  return false;
}
