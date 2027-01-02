/**
 * Recibo Leve de Sincronização no `localStorage` (escopado por `uid` com fallback `guest`).
 *
 * Guardrails inegociáveis:
 * - Armazena APENAS metadados leves (< 200 bytes por tabela/escopo):
 *   `tier` (1|2|3), `cursorUpdatedAt`, `etag/hash`, `lastCheckedAt`, `remoteDirty`, `count`.
 * - NUNCA grava arrays, JSONB pesados, PDFs ou base64 no `localStorage`.
 * - NUNCA limpa ou zera os dados locais / IndexedDB ao invalidar ou forçar refresh:
 *   invalidar apenas marca `remoteDirty = true` preservando o `cursorUpdatedAt` para
 *   permitir busca estritamente incremental (`updated_at > cursor`).
 */

import { buildScopedStorageKey, getActiveCacheUid, onCacheUidChange } from './cacheScope';

export type SyncClassTier = 1 | 2 | 3;

export interface TableSyncPolicy {
  tier: SyncClassTier;
  ttlMs: number;
}

export interface SyncReceipt {
  table: string;
  scopeId: string;
  tier: SyncClassTier;
  cursorUpdatedAt: string;
  etag: string;
  lastCheckedAt: number;
  remoteDirty: boolean;
  count?: number;
}

interface CompactStoredReceipt {
  t: SyncClassTier;
  c: string;
  h: string;
  a: number;
  d?: 1;
  n?: number;
}

const RECEIPT_PREFIX = 'sigre_sync_rcpt_v1::';
export const FORCE_SYNC_REFRESH_EVENT = 'sigre-force-sync-refresh';

const MIN = 60_000;

/**
 * Classificação oficial de todas as tabelas/endpoints do SIGRE nas 3 Classes:
 * - Classe 1 (Catálogo/Estático): TTL longo (15 min – 60 min), 0 requests no F5 dentro do TTL.
 * - Classe 2 (Operacional): TTL 1 min – 10 min, F5 renderiza local e busca delta após TTL/Realtime.
 * - Classe 3 (Atos Oficiais/Críticos): envio imediato + actualização instantânea do recibo após 200/201.
 */
export const TABLE_SYNC_POLICIES: Record<string, TableSyncPolicy> = {
  // Classe 1 — Catálogo / Estático (TTL longo; alterações chegam via Realtime delta)
  schools: { tier: 1, ttlMs: 60 * MIN },
  inide_materials: { tier: 1, ttlMs: 120 * MIN },
  periodos: { tier: 1, ttlMs: 120 * MIN },
  classes: { tier: 1, ttlMs: 60 * MIN },
  rooms: { tier: 1, ttlMs: 60 * MIN },
  tombstones: { tier: 1, ttlMs: 30 * MIN },
  stats: { tier: 1, ttlMs: 20 * MIN },
  system_health: { tier: 1, ttlMs: 30 * MIN },

  // Classe 2 — Operacional (Realtime aplica deltas em <1s; TTL evita repolls redundantes no F5/navegação)
  teachers: { tier: 2, ttlMs: 15 * MIN },
  students: { tier: 2, ttlMs: 15 * MIN },
  directors: { tier: 2, ttlMs: 20 * MIN },
  dme_staff: { tier: 2, ttlMs: 20 * MIN },
  staff: { tier: 2, ttlMs: 20 * MIN },
  users: { tier: 2, ttlMs: 10 * MIN },
  turmas: { tier: 2, ttlMs: 20 * MIN },
  grades: { tier: 2, ttlMs: 10 * MIN },
  notas_alunos: { tier: 2, ttlMs: 10 * MIN },
  mini_pautas_disciplinas: { tier: 2, ttlMs: 10 * MIN },
  announcements: { tier: 2, ttlMs: 20 * MIN },
  notificacoes_operacionais: { tier: 2, ttlMs: 5 * MIN },
  chat_channels: { tier: 2, ttlMs: 5 * MIN },
  chat_messages: { tier: 2, ttlMs: 5 * MIN },
  meetings: { tier: 2, ttlMs: 2 * MIN },
  meeting_participants: { tier: 2, ttlMs: 2 * MIN },
  meeting_signals: { tier: 2, ttlMs: 2 * MIN },
  meeting_chat: { tier: 2, ttlMs: 2 * MIN },

  // Classe 3 — Atos Oficiais / Críticos
  applications: { tier: 3, ttlMs: 10 * MIN },
  homologacoes: { tier: 3, ttlMs: 10 * MIN },
  quick_requests: { tier: 3, ttlMs: 10 * MIN },
  declaracao_servico: { tier: 3, ttlMs: 15 * MIN },
  efectividade: { tier: 3, ttlMs: 15 * MIN },
  guias_ferias: { tier: 3, ttlMs: 15 * MIN },
  guias_colocacao: { tier: 3, ttlMs: 15 * MIN },
  fichas_avaliacao: { tier: 3, ttlMs: 15 * MIN },
  cadastro_docente: { tier: 3, ttlMs: 15 * MIN },
  attendance: { tier: 3, ttlMs: 10 * MIN },
  student_attendance: { tier: 3, ttlMs: 10 * MIN },
  teacher_attendance: { tier: 3, ttlMs: 10 * MIN },
  attendance_notes: { tier: 3, ttlMs: 10 * MIN },
  mini_pautas_trimestrais: { tier: 3, ttlMs: 10 * MIN },
  pautas_finais: { tier: 3, ttlMs: 10 * MIN },
  audit_logs: { tier: 3, ttlMs: 20 * MIN },
  backups: { tier: 3, ttlMs: 20 * MIN },
  admins: { tier: 3, ttlMs: 20 * MIN },
};

const DEFAULT_POLICY: TableSyncPolicy = { tier: 2, ttlMs: 10 * MIN };

// Espelho L1 em memória para evitar JSON.parse repetido no mesmo ciclo de renderização
const receiptMemCache = new Map<string, SyncReceipt>();

onCacheUidChange(() => {
  receiptMemCache.clear();
});

export function getTableSyncPolicy(table: string): TableSyncPolicy {
  const key = String(table || '').trim().toLowerCase();
  return TABLE_SYNC_POLICIES[key] || DEFAULT_POLICY;
}

/**
 * Hash FNV-1a 32-bit compacto (8 hex chars) — usado para `scopeId` longos e `etag` leve.
 */
export function shortHashHex(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function normalizeReceiptScope(scopeId?: string): string {
  const raw = String(scopeId || 'all').trim();
  if (!raw || raw === 'all') return 'all';
  if (raw.length <= 24 && /^[a-zA-Z0-9._:-]+$/.test(raw)) return raw;
  return `s_${shortHashHex(raw)}`;
}

export function buildReceiptStorageKey(table: string, scopeId?: string): string {
  const normTable = String(table || '').trim().toLowerCase() || 'unknown';
  const normScope = normalizeReceiptScope(scopeId);
  return `${RECEIPT_PREFIX}${buildScopedStorageKey(`${normTable}::${normScope}`)}`;
}

export function computeCollectionReceiptEtag(
  items: Array<Record<string, any>>,
  cursorUpdatedAt?: string
): string {
  const count = Array.isArray(items) ? items.length : 0;
  let sample = `${count}|${cursorUpdatedAt || ''}`;
  if (count > 0) {
    const step = Math.max(1, Math.floor(count / 8));
    for (let i = 0; i < count; i += step) {
      const it = items[i];
      const id = String(it?.id || it?.key || '');
      const u = String(it?.updatedAt || it?.updated_at || it?._updatedAt || '');
      sample += `|${id}:${u}`;
    }
    const last = items[count - 1];
    sample += `|${String(last?.id || '')}:${String(last?.updatedAt || last?.updated_at || last?._updatedAt || '')}`;
  }
  return `r_${shortHashHex(sample)}`;
}

export function extractMaxUpdatedAtIso(
  items: Array<Record<string, any>>,
  fallbackIso?: string
): string {
  let best = '';
  if (fallbackIso && Number.isFinite(Date.parse(fallbackIso))) {
    best = new Date(Date.parse(fallbackIso)).toISOString();
  }
  if (!Array.isArray(items)) return best;
  for (const it of items) {
    if (!it || typeof it !== 'object') continue;
    const rawIso =
      typeof it.updatedAt === 'string'
        ? it.updatedAt
        : typeof it.updated_at === 'string'
        ? it.updated_at
        : '';
    if (rawIso) {
      const parsed = Date.parse(rawIso);
      if (Number.isFinite(parsed)) {
        const normalized = new Date(parsed).toISOString();
        if (!best || normalized > best) best = normalized;
        continue;
      }
    }
    const rawMs = Number(it._updatedAt || it.updated_at_ms || 0);
    if (Number.isFinite(rawMs) && rawMs > 0) {
      const normalized = new Date(rawMs).toISOString();
      if (!best || normalized > best) best = normalized;
    }
  }
  return best;
}

function parseStoredReceipt(
  table: string,
  scopeId: string,
  raw: string | null
): SyncReceipt | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CompactStoredReceipt>;
    if (!parsed || typeof parsed.a !== 'number' || !Number.isFinite(parsed.a)) return null;
    const policy = getTableSyncPolicy(table);
    return {
      table,
      scopeId,
      tier: parsed.t === 1 || parsed.t === 2 || parsed.t === 3 ? parsed.t : policy.tier,
      cursorUpdatedAt: typeof parsed.c === 'string' ? parsed.c : '',
      etag: typeof parsed.h === 'string' ? parsed.h : '',
      lastCheckedAt: parsed.a,
      remoteDirty: parsed.d === 1,
      ...(typeof parsed.n === 'number' ? { count: parsed.n } : {}),
    };
  } catch {
    return null;
  }
}

function writeReceiptStorage(storageKey: string, receipt: SyncReceipt): void {
  receiptMemCache.set(storageKey, receipt);
  if (typeof localStorage === 'undefined') return;
  const compact: CompactStoredReceipt = {
    t: receipt.tier,
    c: receipt.cursorUpdatedAt || '',
    h: (receipt.etag || '').slice(0, 16),
    a: receipt.lastCheckedAt,
    ...(receipt.remoteDirty ? { d: 1 } : {}),
    ...(typeof receipt.count === 'number' && Number.isFinite(receipt.count)
      ? { n: Math.max(0, Math.floor(receipt.count)) }
      : {}),
  };
  try {
    localStorage.setItem(storageKey, JSON.stringify(compact));
  } catch {
    // Nunca quebra a UI se localStorage estiver bloqueado/cheio
  }
}

export function getSyncReceipt(table: string, scopeId?: string): SyncReceipt | null {
  const normTable = String(table || '').trim().toLowerCase();
  const normScope = normalizeReceiptScope(scopeId);
  const storageKey = buildReceiptStorageKey(normTable, normScope);
  const mem = receiptMemCache.get(storageKey);
  if (mem) return mem;
  if (typeof localStorage === 'undefined') return null;
  try {
    const parsed = parseStoredReceipt(normTable, normScope, localStorage.getItem(storageKey));
    if (parsed) receiptMemCache.set(storageKey, parsed);
    return parsed;
  } catch {
    return null;
  }
}

export function isSyncReceiptFresh(
  table: string,
  scopeId?: string,
  overrideTtlMs?: number
): boolean {
  const receipt = getSyncReceipt(table, scopeId);
  if (!receipt || receipt.remoteDirty) return false;
  const policy = getTableSyncPolicy(table);
  const ttlMs = typeof overrideTtlMs === 'number' && overrideTtlMs > 0 ? overrideTtlMs : policy.ttlMs;
  return Date.now() - receipt.lastCheckedAt <= ttlMs;
}

/**
 * Grava/actualiza o recibo leve após leitura confirmada (full ou incremental).
 * Mantém `cursorUpdatedAt` monotónico (nunca recua para timestamp mais antigo).
 */
export function recordSyncReceipt(
  table: string,
  params: {
    scopeId?: string;
    cursorUpdatedAt?: string;
    etag?: string;
    count?: number;
    lastCheckedAt?: number;
  } = {}
): SyncReceipt {
  const normTable = String(table || '').trim().toLowerCase();
  const normScope = normalizeReceiptScope(params.scopeId);
  const storageKey = buildReceiptStorageKey(normTable, normScope);
  const prev = getSyncReceipt(normTable, normScope);
  const policy = getTableSyncPolicy(normTable);

  let nextCursor = prev?.cursorUpdatedAt || '';
  if (params.cursorUpdatedAt && Number.isFinite(Date.parse(params.cursorUpdatedAt))) {
    const incomingIso = new Date(Date.parse(params.cursorUpdatedAt)).toISOString();
    if (!nextCursor || incomingIso > nextCursor) {
      nextCursor = incomingIso;
    }
  }
  if (!nextCursor) {
    nextCursor = new Date(params.lastCheckedAt || Date.now()).toISOString();
  }

  const nextReceipt: SyncReceipt = {
    table: normTable,
    scopeId: normScope,
    tier: policy.tier,
    cursorUpdatedAt: nextCursor,
    etag: params.etag || prev?.etag || `r_${shortHashHex(`${normTable}:${nextCursor}:${params.count ?? prev?.count ?? 0}`)}`,
    lastCheckedAt: params.lastCheckedAt ?? Date.now(),
    remoteDirty: false,
    ...(typeof params.count === 'number'
      ? { count: params.count }
      : typeof prev?.count === 'number'
      ? { count: prev.count }
      : {}),
  };

  writeReceiptStorage(storageKey, nextReceipt);
  return nextReceipt;
}

function listScopedKeysForTable(table: string): string[] {
  const normTable = String(table || '').trim().toLowerCase();
  const uid = getActiveCacheUid();
  const tablePrefix = `${RECEIPT_PREFIX}${uid}::${normTable}::`;
  const found = new Set<string>();

  for (const k of receiptMemCache.keys()) {
    if (k.startsWith(tablePrefix)) found.add(k);
  }
  if (typeof localStorage !== 'undefined') {
    try {
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        if (k && k.startsWith(tablePrefix)) found.add(k);
      }
    } catch {}
  }
  return Array.from(found);
}

/**
 * Chamado imediatamente após escrita confirmada (`200`/`201`/upsert/delete no servidor).
 * Actualiza o recibo leve de todos os escopos activos da tabela (e o escopo padrão `all`)
 * com o `updated_at` e hash confirmados, para o próximo F5 saber que o cache local está alinhado.
 */
export function markSyncReceiptAfterWrite(
  table: string,
  params: {
    updatedAtIso?: string;
    docId?: string;
    payloadHash?: string;
    scopeId?: string;
  } = {}
): void {
  const normTable = String(table || '').trim().toLowerCase();
  if (!normTable) return;
  const now = Date.now();
  const hasServerIso = Boolean(
    params.updatedAtIso && Number.isFinite(Date.parse(params.updatedAtIso))
  );
  const serverIso = hasServerIso
    ? new Date(Date.parse(params.updatedAtIso as string)).toISOString()
    : '';
  const writeTag = `w_${shortHashHex(`${params.docId || ''}|${serverIso || now}|${params.payloadHash || ''}`)}`;

  const keys = listScopedKeysForTable(normTable);
  const targetScopes = new Set<string>(['all']);
  if (params.scopeId) targetScopes.add(normalizeReceiptScope(params.scopeId));
  keys.forEach((k) => {
    const parts = k.split('::');
    const sc = parts[parts.length - 1];
    if (sc) targetScopes.add(sc);
  });

  targetScopes.forEach((sc) => {
    const prev = getSyncReceipt(normTable, sc);
    // Só avança cursorUpdatedAt quando o servidor devolveu um timestamp real (evita skew do relógio do telemóvel esconder registos futuros).
    recordSyncReceipt(normTable, {
      scopeId: sc,
      ...(hasServerIso ? { cursorUpdatedAt: serverIso } : {}),
      etag: writeTag,
      lastCheckedAt: now,
      count: prev?.count,
    });
  });
}

/**
 * Integrado ao canal Realtime da tabela:
 * - Se o delta já foi aplicado cirurgicamente ao cache local/IndexedDB (`appliedLocally: true`),
 *   avança o cursor `updated_at` e mantém o recibo fresco (sem provocar carga completa no F5).
 * - Se o delta não pôde ser aplicado localmente (`appliedLocally: false`), marca `remoteDirty = true`
 *   preservando `cursorUpdatedAt` para forçar apenas busca incremental (`updated_at > cursor`).
 */
export function notifySyncReceiptRealtimeEvent(
  table: string,
  options: { updatedAtIso?: string; appliedLocally?: boolean } = {}
): void {
  const normTable = String(table || '').trim().toLowerCase();
  if (!normTable) return;
  const keys = listScopedKeysForTable(normTable);
  if (keys.length === 0) return;
  const now = Date.now();
  const validIncomingIso =
    options.updatedAtIso && Number.isFinite(Date.parse(options.updatedAtIso))
      ? new Date(Date.parse(options.updatedAtIso)).toISOString()
      : '';

  keys.forEach((storageKey) => {
    const parts = storageKey.split('::');
    const scopeId = parts[parts.length - 1] || 'all';
    const prev = getSyncReceipt(normTable, scopeId);
    if (!prev) return;
    const nextCursor =
      validIncomingIso && (!prev.cursorUpdatedAt || validIncomingIso > prev.cursorUpdatedAt)
        ? validIncomingIso
        : prev.cursorUpdatedAt;

    if (options.appliedLocally) {
      writeReceiptStorage(storageKey, {
        ...prev,
        cursorUpdatedAt: nextCursor,
        etag: `rt_${shortHashHex(`${nextCursor}:${now}`)}`,
        lastCheckedAt: now,
        remoteDirty: false,
      });
    } else {
      writeReceiptStorage(storageKey, {
        ...prev,
        remoteDirty: true,
      });
    }
  });
}

/**
 * Invalida o recibo sem apagar o cursor nem limpar dados locais.
 */
export function invalidateSyncReceipt(table: string, scopeId?: string): void {
  const normTable = String(table || '').trim().toLowerCase();
  if (!normTable) return;
  const keys = scopeId
    ? [buildReceiptStorageKey(normTable, scopeId)]
    : listScopedKeysForTable(normTable);
  keys.forEach((storageKey) => {
    const parts = storageKey.split('::');
    const sc = parts[parts.length - 1] || 'all';
    const prev = getSyncReceipt(normTable, sc);
    if (!prev) return;
    writeReceiptStorage(storageKey, {
      ...prev,
      remoteDirty: true,
    });
  });
}

/**
 * Acção explícita do utilizador (botão "Actualizar"): marca recibos como `remoteDirty`
 * preservando o cursor (nunca zera listas locais!) e emite `sigre-force-sync-refresh`.
 */
export function triggerExplicitSyncRefresh(tables?: string[]): void {
  const uid = getActiveCacheUid();
  const uidPrefix = `${RECEIPT_PREFIX}${uid}::`;
  const normalizedSet =
    Array.isArray(tables) && tables.length > 0
      ? new Set(tables.map((t) => String(t || '').trim().toLowerCase()))
      : null;

  if (normalizedSet) {
    normalizedSet.forEach((t) => invalidateSyncReceipt(t));
  } else if (typeof localStorage !== 'undefined') {
    try {
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith(uidPrefix)) continue;
        const rest = k.slice(uidPrefix.length);
        const [tbl, sc] = rest.split('::');
        if (tbl) invalidateSyncReceipt(tbl, sc || 'all');
      }
    } catch {}
  }

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent(FORCE_SYNC_REFRESH_EVENT, {
          detail: { tables: normalizedSet ? Array.from(normalizedSet) : null, at: Date.now() },
        })
      );
    } catch {}
  }
}

export function clearSyncReceiptsForCurrentUid(): void {
  const uid = getActiveCacheUid();
  const uidPrefix = `${RECEIPT_PREFIX}${uid}::`;
  for (const k of Array.from(receiptMemCache.keys())) {
    if (k.startsWith(uidPrefix)) receiptMemCache.delete(k);
  }
  if (typeof localStorage === 'undefined') return;
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(uidPrefix)) {
        localStorage.removeItem(k);
      }
    }
  } catch {}
}
