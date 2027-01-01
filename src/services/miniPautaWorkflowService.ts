/**
 * SIGRE — Fluxo Completo de Mini-Pautas e Notificações Operacionais Persistentes
 *
 * Ciclo oficial de estados:
 *   rascunho (Professor edita)
 *     -> submetida (Professor submete; só leitura; notifica Director e Subdirector)
 *     -> devolvida (Director/Subdirector devolve com motivo obrigatório; desbloqueia Professor; notifica Professor)
 *     -> reenviada (Professor corrige e reenvia com nota; incrementa versão v2/v3; notifica Director e Subdirector)
 *     -> aprovada  (Director/Subdirector aprova; bloqueia edição; notifica Professor)
 *     -> devolvida (Director/Subdirector reabre com motivo obrigatório; preserva histórico)
 *
 * Todas as transições são confirmadas no Supabase (`.upsert().select().single()`),
 * actualizam `idbCache` / SWR (`markScopeWriteConfirmed`, `upsertSwrRecord`) e gravam
 * notificações operacionais persistentes (separadas de toasts efémeros).
 */

import { isSupabaseConfigured } from '../supabase';
import {
  fetchAllRows,
  fetchIncrementalRowsSince,
  supabaseSetDocDetailed,
} from '../utils/supabaseSync';
import { markScopeWriteConfirmed, idbUpsertRecord } from './idbCache';
import { upsertSwrRecord } from '../utils/swrCache';
import {
  computeCollectionReceiptEtag,
  extractMaxUpdatedAtIso,
  getSyncReceipt,
  isSyncReceiptFresh,
  markSyncReceiptAfterWrite,
  recordSyncReceipt,
} from '../utils/syncReceiptStore';
import { canManageSchoolStructureAndPautas } from '../utils/roleCargoService';
import {
  getStoredMiniPautas,
  type TeacherMiniPautaRecord,
} from '../utils/miniPautaStorage';
import { areSameCanonicalSchool } from '../utils/schoolMatcher';
import { normalizeClasseName, normalizeTurmaName } from '../utils/turmaStudentsService';
import {
  normalizeOperationalNotification,
  normalizeWorkflowMeta,
  readSelfHealingStorageArray,
  readSelfHealingStorageObject,
  safeArray,
  safeWriteStorageJson,
} from '../utils/gradeDataSanitizer';
import type { UserAccount } from '../types';

export type MiniPautaWorkflowStatus =
  | 'rascunho'
  | 'submetida'
  | 'devolvida'
  | 'reenviada'
  | 'aprovada';

export interface MiniPautaHistoryEntry {
  autorId: string;
  autorNome: string;
  autorCargo: string;
  accao: 'submetida' | 'devolvida' | 'reenviada' | 'aprovada' | 'reaberta';
  estadoAnterior: MiniPautaWorkflowStatus;
  estadoNovo: MiniPautaWorkflowStatus;
  versao: number;
  motivo?: string;
  alunosComErro?: string[];
  timestamp: string;
}

export interface MiniPautaWorkflowMeta {
  id: string;
  miniPautaId: string;
  schoolId?: string;
  schoolName: string;
  anoLectivo: string;
  trimestre: 'I' | 'II' | 'III';
  turmaId?: string;
  classe: string;
  turma: string;
  disciplina: string;
  teacherId: string;
  teacherName: string;
  estado: MiniPautaWorkflowStatus;
  versao: number;
  ultimoMotivoDevolucao?: string;
  ultimosAlunosComErro?: string[];
  ultimaRespostaProfessor?: string;
  devolvidaPor?: string;
  devolvidaPorCargo?: string;
  devolvidaEm?: string;
  aprovadaPor?: string;
  aprovadaPorCargo?: string;
  aprovadaEm?: string;
  historico: MiniPautaHistoryEntry[];
  updatedAt: string;
  _updatedAt: number;
}

export type OperationalNotificationType =
  | 'mini_pauta_submetida'
  | 'mini_pauta_devolvida'
  | 'mini_pauta_reenviada'
  | 'mini_pauta_aprovada'
  | 'relatorio_faltas_submetido'
  | 'relatorio_faltas_homologado'
  | 'relatorio_faltas_devolvido'
  | 'comunicado_dme'
  | 'comunicado_cumprido';

export interface OperationalNotificationRecord {
  id: string;
  userId?: string;
  roleDestino: 'admin' | 'diretor' | 'professor';
  schoolId?: string;
  schoolName: string;
  tipo: OperationalNotificationType;
  entidadeId: string;
  titulo: string;
  mensagem: string;
  classe: string;
  turma: string;
  disciplina: string;
  trimestre: 'I' | 'II' | 'III';
  lida: boolean;
  createdAt: string;
  updatedAt: string;
  _updatedAt: number;
}

export interface MiniPautaDeepLinkTarget {
  miniPautaId?: string;
  classe: string;
  turma: string;
  disciplina?: string;
  trimestre?: 'I' | 'II' | 'III';
  schoolName?: string;
  createdAt: number;
}

const WORKFLOW_STORAGE_KEY = 'sigre_minipauta_workflow_v1';
const OP_NOTIFS_STORAGE_KEY = 'sigre_operational_notifications_v1';
const DEEP_LINK_STORAGE_KEY = 'sigre_minipauta_deeplink_v1';

export function buildWorkflowKey(params: {
  miniPautaId: string;
  trimestre: 'I' | 'II' | 'III';
}): string {
  return `${params.miniPautaId}::T${params.trimestre}`;
}

export function formatWorkflowDateTime(iso?: string): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
  } catch {
    return iso;
  }
}

export function getWorkflowStatusMeta(status: MiniPautaWorkflowStatus): {
  label: string;
  tone: 'neutral' | 'info' | 'warning' | 'danger' | 'success';
  teacherEditable: boolean;
} {
  switch (status) {
    case 'submetida':
      return { label: 'Submetida', tone: 'info', teacherEditable: false };
    case 'devolvida':
      return { label: 'Devolvida', tone: 'danger', teacherEditable: true };
    case 'reenviada':
      return { label: 'Reenviada', tone: 'warning', teacherEditable: false };
    case 'aprovada':
      return { label: 'Aprovada', tone: 'success', teacherEditable: false };
    case 'rascunho':
    default:
      return { label: 'Rascunho', tone: 'neutral', teacherEditable: true };
  }
}

function getUserDisplayAndCargo(user?: UserAccount | null): { id: string; name: string; cargo: string } {
  const name =
    `${user?.firstName || ''} ${user?.lastName || ''}`.trim() ||
    user?.email ||
    'Utilizador SIGRE';
  const cargo =
    user?.cargoTitle ||
    (user?.schoolRole === 'subdiretor_pedagogico'
      ? 'Subdirector Pedagógico'
      : user?.schoolRole === 'subdiretor_administrativo'
        ? 'Subdirector Administrativo'
        : user?.role === 'diretor'
          ? 'Director de Escola'
          : user?.role === 'admin'
            ? 'Administração DME'
            : 'Professor');
  return {
    id: user?.id || user?.email || 'anon',
    name,
    cargo,
  };
}

// ---------------------------------------------------------------------------
// Cache Local + Sincronização Supabase de Estados de Mini-Pautas
// ---------------------------------------------------------------------------

export function getAllMiniPautaWorkflows(): MiniPautaWorkflowMeta[] {
  const { items } = readSelfHealingStorageArray<MiniPautaWorkflowMeta>(
    'local',
    WORKFLOW_STORAGE_KEY,
    normalizeWorkflowMeta,
    { healIfPartiallyCorrupted: true }
  );
  return items;
}

function writeAllWorkflowsLocal(items: MiniPautaWorkflowMeta[]): void {
  const normalized = safeArray<MiniPautaWorkflowMeta>(items)
    .map((item) => normalizeWorkflowMeta(item))
    .filter((w): w is MiniPautaWorkflowMeta => w !== null);
  safeWriteStorageJson('local', WORKFLOW_STORAGE_KEY, normalized);
}

export function getMiniPautaWorkflow(
  miniPautaId: string,
  trimestre: 'I' | 'II' | 'III'
): MiniPautaWorkflowMeta | null {
  if (!miniPautaId) return null;
  const key = buildWorkflowKey({ miniPautaId, trimestre });
  return getAllMiniPautaWorkflows().find((w) => w?.id === key) || null;
}

export async function syncMiniPautaWorkflowsFromSupabase(
  schoolName?: string,
  force: boolean = false
): Promise<MiniPautaWorkflowMeta[]> {
  const local = getAllMiniPautaWorkflows();
  const filterBySchool = (list: MiniPautaWorkflowMeta[]) =>
    !schoolName ? list : list.filter((w) => areSameCanonicalSchool({ name: w.schoolName }, { name: schoolName }));

  if (!isSupabaseConfigured()) return filterBySchool(local);

  const scopeId = 'workflow_meta';
  // F5 dentro do TTL com cache local válido: 0 requests ao Supabase
  if (!force && local.length > 0 && isSyncReceiptFresh('mini_pautas_trimestrais', scopeId)) {
    return filterBySchool(local);
  }

  try {
    const existingReceipt = getSyncReceipt('mini_pautas_trimestrais', scopeId);
    let remoteRows: any[] = [];
    let cursorIso = existingReceipt?.cursorUpdatedAt || '';

    if (local.length > 0 && cursorIso) {
      const delta = await fetchIncrementalRowsSince<any>('mini_pautas_trimestrais', cursorIso, { limit: 150 });
      if (!delta.ok) return filterBySchool(local);
      remoteRows = delta.items;
      if (delta.maxUpdatedAtIso) cursorIso = delta.maxUpdatedAtIso;
    } else {
      remoteRows = safeArray<any>(
        await fetchAllRows<any>('mini_pautas_trimestrais', {
          maxItems: 150,
          orderField: 'updatedAt',
          orderDirection: 'desc',
        })
      );
      cursorIso = extractMaxUpdatedAtIso(remoteRows, cursorIso) || new Date().toISOString();
    }

    const map = new Map<string, MiniPautaWorkflowMeta>();
    local.forEach((w) => {
      if (w?.id) map.set(w.id, w);
    });

    remoteRows.forEach((row) => {
      const rawWf = row?.workflowMeta || (row?.estado && row?.miniPautaId ? row : undefined);
      const wf = normalizeWorkflowMeta(rawWf);
      if (!wf || !wf.id) return;
      if (row?.deleted_at || row?.deletedAt) {
        map.delete(wf.id);
        return;
      }
      const prev = map.get(wf.id);
      if (!prev || Number(wf._updatedAt || 0) >= Number(prev._updatedAt || 0)) {
        map.set(wf.id, wf);
      }
    });

    const merged = Array.from(map.values());
    writeAllWorkflowsLocal(merged);
    recordSyncReceipt('mini_pautas_trimestrais', {
      scopeId,
      cursorUpdatedAt: cursorIso || extractMaxUpdatedAtIso(merged as any[]) || new Date().toISOString(),
      etag: computeCollectionReceiptEtag(merged as any[], cursorIso),
      count: merged.length,
    });
    return filterBySchool(merged);
  } catch (err) {
    console.warn('[MiniPautaWorkflow] Falha ao sincronizar estados de mini-pautas:', err);
    return filterBySchool(local);
  }
}

// ---------------------------------------------------------------------------
// Notificações Operacionais Persistentes (Supabase + Local)
// ---------------------------------------------------------------------------

export function getOperationalNotifications(): OperationalNotificationRecord[] {
  const { items } = readSelfHealingStorageArray<OperationalNotificationRecord>(
    'local',
    OP_NOTIFS_STORAGE_KEY,
    normalizeOperationalNotification,
    { healIfPartiallyCorrupted: true }
  );
  return items;
}

function writeOperationalNotificationsLocal(items: OperationalNotificationRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(OP_NOTIFS_STORAGE_KEY, JSON.stringify(items.slice(0, 120)));
  } catch {}
}

export async function syncOperationalNotificationsFromSupabase(
  force: boolean = false
): Promise<OperationalNotificationRecord[]> {
  const local = getOperationalNotifications();
  if (!isSupabaseConfigured()) return local;

  const scopeId = 'all';
  if (!force && local.length > 0 && isSyncReceiptFresh('notificacoes_operacionais', scopeId)) {
    return local;
  }

  try {
    const existingReceipt = getSyncReceipt('notificacoes_operacionais', scopeId);
    let remote: any[] = [];
    let cursorIso = existingReceipt?.cursorUpdatedAt || '';

    if (local.length > 0 && cursorIso) {
      const delta = await fetchIncrementalRowsSince<any>('notificacoes_operacionais', cursorIso, { limit: 80 });
      if (!delta.ok) return local;
      remote = delta.items;
      if (delta.maxUpdatedAtIso) cursorIso = delta.maxUpdatedAtIso;
    } else {
      remote = await fetchAllRows<any>('notificacoes_operacionais', {
        maxItems: 80,
        orderField: 'updatedAt',
        orderDirection: 'desc',
      });
      cursorIso = extractMaxUpdatedAtIso(remote, cursorIso) || new Date().toISOString();
    }

    const map = new Map<string, OperationalNotificationRecord>();
    local.forEach((n) => map.set(n.id, n));
    remote.forEach((r) => {
      if (!r || !r.id) return;
      if (r.deleted_at || r.deletedAt) {
        map.delete(String(r.id));
        return;
      }
      if (!r.tipo) return;
      const rawRole = r.roleDestino || r.role_destino;
      const item: OperationalNotificationRecord = {
        id: String(r.id),
        userId: r.userId || r.user_id,
        roleDestino: rawRole === 'admin' ? 'admin' : rawRole === 'professor' ? 'professor' : 'diretor',
        schoolId: r.schoolId || r.school_id,
        schoolName: String(r.schoolName || r.school_name || ''),
        tipo: r.tipo as OperationalNotificationType,
        entidadeId: String(r.entidadeId || r.entidade_id || ''),
        titulo: String(r.titulo || ''),
        mensagem: String(r.mensagem || ''),
        classe: String(r.classe || ''),
        turma: String(r.turma || ''),
        disciplina: String(r.disciplina || ''),
        trimestre: (r.trimestre === 'II' || r.trimestre === 'III' ? r.trimestre : 'I') as 'I' | 'II' | 'III',
        lida: Boolean(r.lida),
        createdAt: r.createdAt || r.created_at || new Date().toISOString(),
        updatedAt: r.updatedAt || r.updated_at || new Date().toISOString(),
        _updatedAt: Number(r._updatedAt || r.updated_at_ms || Date.now()),
      };
      const prev = map.get(item.id);
      if (!prev || item._updatedAt >= prev._updatedAt) {
        map.set(item.id, item);
      }
    });
    const merged = Array.from(map.values()).sort((a, b) => b._updatedAt - a._updatedAt);
    writeOperationalNotificationsLocal(merged);
    recordSyncReceipt('notificacoes_operacionais', {
      scopeId,
      cursorUpdatedAt: cursorIso || extractMaxUpdatedAtIso(merged as any[]) || new Date().toISOString(),
      etag: computeCollectionReceiptEtag(merged as any[], cursorIso),
      count: merged.length,
    });
    return merged;
  } catch {
    // Tabela notificacoes_operacionais pode ainda não ter sido criada pela migração SQL
    return local;
  }
}

export async function createOperationalNotificationConfirmed(
  input: Omit<OperationalNotificationRecord, 'id' | 'lida' | 'createdAt' | 'updatedAt' | '_updatedAt'>
): Promise<void> {
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const record: OperationalNotificationRecord = {
    ...input,
    id: `notif_mp_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
    lida: false,
    createdAt: nowIso,
    updatedAt: nowIso,
    _updatedAt: nowMs,
  };

  const current = getOperationalNotifications();
  writeOperationalNotificationsLocal([record, ...current.filter((n) => n.id !== record.id)]);

  if (isSupabaseConfigured()) {
    try {
      const res = await supabaseSetDocDetailed('notificacoes_operacionais', record.id, record);
      if (res.ok) {
        markScopeWriteConfirmed('notificacoes_operacionais');
        upsertSwrRecord('notificacoes_operacionais', record);
        idbUpsertRecord('notificacoes_operacionais', record);
        markSyncReceiptAfterWrite('notificacoes_operacionais', {
          updatedAtIso: record.updatedAt,
          docId: record.id,
        });
      }
    } catch {
      // Fallback local preservado caso a migração SQL ainda não tenha sido aplicada
    }
  }

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('sigre-operational-notifications-updated', { detail: record }));
      window.dispatchEvent(new CustomEvent('sigre-push-notification', { detail: record }));
    } catch {}
  }
}

export async function markOperationalNotificationRead(notificationId: string): Promise<void> {
  const list = getOperationalNotifications();
  const target = list.find((n) => n.id === notificationId);
  if (!target || target.lida) return;
  const updated: OperationalNotificationRecord = {
    ...target,
    lida: true,
    updatedAt: new Date().toISOString(),
    _updatedAt: Date.now(),
  };
  writeOperationalNotificationsLocal(list.map((n) => (n.id === notificationId ? updated : n)));
  if (isSupabaseConfigured()) {
    await supabaseSetDocDetailed('notificacoes_operacionais', updated.id, updated).catch(() => {});
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sigre-operational-notifications-updated'));
  }
}

export function getOperationalNotificationsForUser(
  user?: UserAccount | null
): OperationalNotificationRecord[] {
  if (!user) return [];
  const all = getOperationalNotifications();
  const isLeadership = canManageSchoolStructureAndPautas(user);
  const isProfessor = user.role === 'professor';

  return all.filter((n) => {
    const isNetworkWideNotice =
      !n.schoolName ||
      n.schoolName.trim().toLowerCase() === 'todas as escolas' ||
      n.schoolName.trim().toLowerCase() === 'rede municipal';

    if (!isNetworkWideNotice && user.schoolName && n.schoolName) {
      const sameSchool =
        (user.schoolId && n.schoolId && user.schoolId === n.schoolId) ||
        areSameCanonicalSchool({ name: n.schoolName }, { name: user.schoolName });
      if (!sameSchool && user.role !== 'admin') return false;
    }
    if (n.roleDestino === 'admin') {
      return user.role === 'admin';
    }
    if (n.roleDestino === 'diretor') {
      if (n.tipo === 'comunicado_dme') {
        return user.role === 'diretor';
      }
      return user.role === 'diretor' && isLeadership;
    }
    if (n.roleDestino === 'professor') {
      if (!isProfessor) return false;
      if (n.userId && user.id && n.userId !== user.id && n.userId !== user.email) {
        return false;
      }
      return true;
    }
    return false;
  });
}

// ---------------------------------------------------------------------------
// Navegação Directa (Deep-Link) ao clicar numa Notificação de Mini-Pauta
// ---------------------------------------------------------------------------

export function setPendingMiniPautaDeepLink(target: Omit<MiniPautaDeepLinkTarget, 'createdAt'>): void {
  if (typeof window === 'undefined') return;
  const payload: MiniPautaDeepLinkTarget = { ...target, createdAt: Date.now() };
  try {
    sessionStorage.setItem(DEEP_LINK_STORAGE_KEY, JSON.stringify(payload));
  } catch {}
  window.dispatchEvent(new CustomEvent('sigre-open-minipauta-target', { detail: payload }));
}

export function consumePendingMiniPautaDeepLink(): MiniPautaDeepLinkTarget | null {
  if (typeof window === 'undefined') return null;
  const { value } = readSelfHealingStorageObject<MiniPautaDeepLinkTarget | null>(
    'session',
    DEEP_LINK_STORAGE_KEY,
    (raw) => {
      if (!raw || typeof raw !== 'object') return null;
      const obj = raw as Record<string, unknown>;
      const classe = typeof obj.classe === 'string' ? obj.classe.trim() : '';
      const turma = typeof obj.turma === 'string' ? obj.turma.trim() : '';
      if (!classe || !turma) return null;
      return {
        miniPautaId: typeof obj.miniPautaId === 'string' ? obj.miniPautaId : undefined,
        classe,
        turma,
        disciplina: typeof obj.disciplina === 'string' ? obj.disciplina : undefined,
        trimestre:
          obj.trimestre === 'I' || obj.trimestre === 'II' || obj.trimestre === 'III'
            ? obj.trimestre
            : undefined,
        schoolName: typeof obj.schoolName === 'string' ? obj.schoolName : undefined,
        createdAt: Number(obj.createdAt || 0),
      };
    },
    null
  );
  try {
    sessionStorage.removeItem(DEEP_LINK_STORAGE_KEY);
  } catch {}
  if (!value || Date.now() - Number(value.createdAt || 0) > 60_000) return null;
  return value;
}

// ---------------------------------------------------------------------------
// Transição Oficial de Estado de Mini-Pauta (Confirmada no Supabase)
// ---------------------------------------------------------------------------

export async function transitionMiniPautaWorkflow(params: {
  record: TeacherMiniPautaRecord;
  trimestre: 'I' | 'II' | 'III';
  action: 'submeter' | 'devolver' | 'reenviar' | 'aprovar' | 'reabrir';
  user: UserAccount | null | undefined;
  motivo?: string;
  respostaProfessor?: string;
  alunosComErro?: string[];
  schoolId?: string;
}): Promise<{ ok: boolean; workflow?: MiniPautaWorkflowMeta; error?: string }> {
  const { record, trimestre, action, user } = params;
  const actor = getUserDisplayAndCargo(user);
  const key = buildWorkflowKey({ miniPautaId: record.id, trimestre });
  const existing = getMiniPautaWorkflow(record.id, trimestre);
  const estadoAnterior: MiniPautaWorkflowStatus = existing?.estado || 'rascunho';

  // Validação de permissões e regras de negócio
  if (action === 'aprovar' || action === 'devolver' || action === 'reabrir') {
    if (!canManageSchoolStructureAndPautas(user)) {
      return {
        ok: false,
        error: 'Apenas o Director ou Subdirector Escolar podem aprovar, devolver ou reabrir mini-pautas.',
      };
    }
  }

  const cleanMotivo = String(params.motivo || '').trim();
  if ((action === 'devolver' || action === 'reabrir') && cleanMotivo.length < 4) {
    return {
      ok: false,
      error: 'Informe o motivo obrigatório para devolver ou reabrir a mini-pauta.',
    };
  }

  let estadoNovo: MiniPautaWorkflowStatus = estadoAnterior;
  let nextVersao = existing?.versao || 1;
  let histAccao: MiniPautaHistoryEntry['accao'] = 'submetida';

  switch (action) {
    case 'submeter':
      estadoNovo = 'submetida';
      histAccao = 'submetida';
      break;
    case 'devolver':
      estadoNovo = 'devolvida';
      histAccao = 'devolvida';
      break;
    case 'reabrir':
      estadoNovo = 'devolvida';
      histAccao = 'reaberta';
      break;
    case 'reenviar':
      estadoNovo = 'reenviada';
      nextVersao = (existing?.versao || 1) + 1;
      histAccao = 'reenviada';
      break;
    case 'aprovar':
      estadoNovo = 'aprovada';
      histAccao = 'aprovada';
      break;
  }

  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const historyEntry: MiniPautaHistoryEntry = {
    autorId: actor.id,
    autorNome: actor.name,
    autorCargo: actor.cargo,
    accao: histAccao,
    estadoAnterior,
    estadoNovo,
    versao: nextVersao,
    motivo:
      action === 'reenviar'
        ? String(params.respostaProfessor || '').trim() || undefined
        : cleanMotivo || undefined,
    alunosComErro: params.alunosComErro?.length ? params.alunosComErro : undefined,
    timestamp: nowIso,
  };

  const nextWorkflow: MiniPautaWorkflowMeta = {
    id: key,
    miniPautaId: record.id,
    schoolId: params.schoolId || user?.schoolId,
    schoolName: record.schoolName,
    anoLectivo: record.anoLectivo || '2026/2027',
    trimestre,
    classe: normalizeClasseName(record.classe),
    turma: normalizeTurmaName(record.turma),
    disciplina: record.disciplina,
    teacherId: record.teacherId,
    teacherName: record.teacherName,
    estado: estadoNovo,
    versao: nextVersao,
    ultimoMotivoDevolucao:
      action === 'devolver' || action === 'reabrir'
        ? cleanMotivo
        : existing?.ultimoMotivoDevolucao,
    ultimosAlunosComErro:
      action === 'devolver' || action === 'reabrir'
        ? params.alunosComErro || []
        : existing?.ultimosAlunosComErro,
    ultimaRespostaProfessor:
      action === 'reenviar'
        ? String(params.respostaProfessor || '').trim()
        : existing?.ultimaRespostaProfessor,
    devolvidaPor:
      action === 'devolver' || action === 'reabrir' ? actor.name : existing?.devolvidaPor,
    devolvidaPorCargo:
      action === 'devolver' || action === 'reabrir' ? actor.cargo : existing?.devolvidaPorCargo,
    devolvidaEm:
      action === 'devolver' || action === 'reabrir' ? nowIso : existing?.devolvidaEm,
    aprovadaPor: action === 'aprovar' ? actor.name : existing?.aprovadaPor,
    aprovadaPorCargo: action === 'aprovar' ? actor.cargo : existing?.aprovadaPorCargo,
    aprovadaEm: action === 'aprovar' ? nowIso : existing?.aprovadaEm,
    historico: [historyEntry, ...(existing?.historico || [])],
    updatedAt: nowIso,
    _updatedAt: nowMs,
  };

  // Escrita confirmada no Supabase (`mini_pautas_trimestrais`) — nunca simular sucesso falso!
  if (isSupabaseConfigured()) {
    const supabasePayload = {
      id: key,
      schoolId: nextWorkflow.schoolId || '',
      schoolName: nextWorkflow.schoolName,
      turma: nextWorkflow.turma,
      classe: nextWorkflow.classe,
      periodo: record.turno,
      disciplina: nextWorkflow.disciplina,
      trimestre: `${trimestre}º Trimestre`,
      teacherId: nextWorkflow.teacherId,
      teacherName: nextWorkflow.teacherName,
      anoLectivo: nextWorkflow.anoLectivo,
      status: estadoNovo,
      estado: estadoNovo,
      versao: nextVersao,
      ultimoMotivoDevolucao: nextWorkflow.ultimoMotivoDevolucao || null,
      ultimaRespostaProfessor: nextWorkflow.ultimaRespostaProfessor || null,
      devolvidaPor: nextWorkflow.devolvidaPor || null,
      aprovadaPor: nextWorkflow.aprovadaPor || null,
      historico: nextWorkflow.historico,
      workflowMeta: nextWorkflow,
      updatedAt: nowIso,
      _updatedAt: nowMs,
    };

    const res = await supabaseSetDocDetailed('mini_pautas_trimestrais', key, supabasePayload);
    if (!res.ok) {
      return {
        ok: false,
        error: res.error || 'Erro ao confirmar estado da mini-pauta no Supabase.',
      };
    }
    markScopeWriteConfirmed('mini_pautas_trimestrais');
    upsertSwrRecord('mini_pautas_trimestrais', supabasePayload);
    idbUpsertRecord('mini_pautas_trimestrais', supabasePayload);
  }

  // Persistir localmente e espelhar no registo de mini-pauta
  const all = getAllMiniPautaWorkflows();
  writeAllWorkflowsLocal([nextWorkflow, ...all.filter((w) => w.id !== key)]);

  try {
    const stored = getStoredMiniPautas();
    const mapped = stored.map((mp) => {
      if (mp.id !== record.id) return mp;
      const legacyStatus: TeacherMiniPautaRecord['status'] =
        estadoNovo === 'aprovada'
          ? 'homologada'
          : estadoNovo === 'submetida' || estadoNovo === 'reenviada'
            ? 'submetida'
            : 'rascunho';
      return {
        ...mp,
        status: legacyStatus,
        updatedAt: nowIso,
        _updatedAt: nowMs,
      };
    });
    localStorage.setItem('sigre_teacher_mini_pautas_v5_blank', JSON.stringify(mapped));
  } catch {}

  // Criar notificação operacional persistente (Director/Subdirector <-> Professor)
  const turmaLabel = `${nextWorkflow.classe} ${nextWorkflow.turma} (${nextWorkflow.disciplina}, ${trimestre}º Trim.)`;

  if (action === 'submeter') {
    await createOperationalNotificationConfirmed({
      roleDestino: 'diretor',
      schoolId: nextWorkflow.schoolId,
      schoolName: nextWorkflow.schoolName,
      tipo: 'mini_pauta_submetida',
      entidadeId: record.id,
      titulo: `Mini-pauta submetida — ${nextWorkflow.classe} ${nextWorkflow.turma}`,
      mensagem: `Prof. ${actor.name} submeteu a mini-pauta de ${nextWorkflow.disciplina} (${trimestre}º Trimestre) para revisão.`,
      classe: nextWorkflow.classe,
      turma: nextWorkflow.turma,
      disciplina: nextWorkflow.disciplina,
      trimestre,
    });
  } else if (action === 'reenviar') {
    await createOperationalNotificationConfirmed({
      roleDestino: 'diretor',
      schoolId: nextWorkflow.schoolId,
      schoolName: nextWorkflow.schoolName,
      tipo: 'mini_pauta_reenviada',
      entidadeId: record.id,
      titulo: `Mini-pauta reenviada (v${nextVersao}) — ${nextWorkflow.classe} ${nextWorkflow.turma}`,
      mensagem: `Prof. ${actor.name} corrigiu e reenviou ${turmaLabel}.${nextWorkflow.ultimaRespostaProfessor ? ` Nota: "${nextWorkflow.ultimaRespostaProfessor}"` : ''}`,
      classe: nextWorkflow.classe,
      turma: nextWorkflow.turma,
      disciplina: nextWorkflow.disciplina,
      trimestre,
    });
  } else if (action === 'devolver' || action === 'reabrir') {
    await createOperationalNotificationConfirmed({
      userId: record.teacherId,
      roleDestino: 'professor',
      schoolId: nextWorkflow.schoolId,
      schoolName: nextWorkflow.schoolName,
      tipo: 'mini_pauta_devolvida',
      entidadeId: record.id,
      titulo:
        action === 'reabrir'
          ? `Mini-pauta reaberta para correcção — ${nextWorkflow.classe} ${nextWorkflow.turma}`
          : `Mini-pauta devolvida para correcção — ${nextWorkflow.classe} ${nextWorkflow.turma}`,
      mensagem: `${actor.name} (${actor.cargo}) devolveu ${turmaLabel}. Motivo: ${cleanMotivo}`,
      classe: nextWorkflow.classe,
      turma: nextWorkflow.turma,
      disciplina: nextWorkflow.disciplina,
      trimestre,
    });
  } else if (action === 'aprovar') {
    await createOperationalNotificationConfirmed({
      userId: record.teacherId,
      roleDestino: 'professor',
      schoolId: nextWorkflow.schoolId,
      schoolName: nextWorkflow.schoolName,
      tipo: 'mini_pauta_aprovada',
      entidadeId: record.id,
      titulo: `Mini-pauta aprovada — ${nextWorkflow.classe} ${nextWorkflow.turma}`,
      mensagem: `${actor.name} (${actor.cargo}) aprovou oficialmente ${turmaLabel} (v${nextVersao}).`,
      classe: nextWorkflow.classe,
      turma: nextWorkflow.turma,
      disciplina: nextWorkflow.disciplina,
      trimestre,
    });
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sigre-minipautas-updated', { detail: nextWorkflow }));
    window.dispatchEvent(new CustomEvent('sigre-minipauta-workflow-updated', { detail: nextWorkflow }));
  }

  return { ok: true, workflow: nextWorkflow };
}

/**
 * Regista na linha temporal auditável (`wf.historico`) a homologação oficial
 * ou a reabertura justificada da Pauta Final de uma turma pela Direcção.
 */
export async function recordPautaFinalAuditHistory(params: {
  pautaFinalId: string;
  schoolId?: string;
  schoolName: string;
  classe: string;
  turma: string;
  anoLectivo?: string;
  periodo: 'I' | 'II' | 'III' | 'FINAL';
  action: 'homologar' | 'reabrir';
  user: UserAccount | null | undefined;
  motivo?: string;
  authenticityCode?: string;
}): Promise<MiniPautaWorkflowMeta> {
  const actor = getUserDisplayAndCargo(params.user);
  const trim: 'I' | 'II' | 'III' = params.periodo === 'FINAL' ? 'III' : params.periodo;
  const key = buildWorkflowKey({ miniPautaId: `pauta_final::${params.pautaFinalId}`, trimestre: trim });
  const existing = getAllMiniPautaWorkflows().find((w) => w.id === key) || null;
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();

  const estadoAnterior: MiniPautaWorkflowStatus = existing?.estado || 'submetida';
  const estadoNovo: MiniPautaWorkflowStatus = params.action === 'homologar' ? 'aprovada' : 'devolvida';
  const nextVersao =
    params.action === 'reabrir' ? (existing?.versao || 1) + 1 : existing?.versao || 1;

  const cleanMotivo = String(params.motivo || '').trim();
  const entryMotivo =
    params.action === 'homologar'
      ? params.authenticityCode
        ? `Pauta Final homologada oficialmente (${params.authenticityCode})`
        : 'Pauta Final homologada oficialmente'
      : cleanMotivo || 'Reabertura de pauta homologada pela Direcção';

  const historyEntry: MiniPautaHistoryEntry = {
    autorId: actor.id,
    autorNome: actor.name,
    autorCargo: actor.cargo,
    accao: params.action === 'homologar' ? 'aprovada' : 'reaberta',
    estadoAnterior,
    estadoNovo,
    versao: nextVersao,
    motivo: entryMotivo,
    timestamp: nowIso,
  };

  const nextWorkflow: MiniPautaWorkflowMeta = {
    id: key,
    miniPautaId: `pauta_final::${params.pautaFinalId}`,
    schoolId: params.schoolId || params.user?.schoolId,
    schoolName: params.schoolName,
    anoLectivo: params.anoLectivo || '2026/2027',
    trimestre: trim,
    classe: normalizeClasseName(params.classe),
    turma: normalizeTurmaName(params.turma),
    disciplina: 'Pauta Final (Consolidada)',
    teacherId: actor.id,
    teacherName: actor.name,
    estado: estadoNovo,
    versao: nextVersao,
    ultimoMotivoDevolucao:
      params.action === 'reabrir' ? entryMotivo : existing?.ultimoMotivoDevolucao,
    devolvidaPor: params.action === 'reabrir' ? actor.name : existing?.devolvidaPor,
    devolvidaPorCargo: params.action === 'reabrir' ? actor.cargo : existing?.devolvidaPorCargo,
    devolvidaEm: params.action === 'reabrir' ? nowIso : existing?.devolvidaEm,
    aprovadaPor: params.action === 'homologar' ? actor.name : existing?.aprovadaPor,
    aprovadaPorCargo: params.action === 'homologar' ? actor.cargo : existing?.aprovadaPorCargo,
    aprovadaEm: params.action === 'homologar' ? nowIso : existing?.aprovadaEm,
    historico: [historyEntry, ...(existing?.historico || [])],
    updatedAt: nowIso,
    _updatedAt: nowMs,
  };

  const all = getAllMiniPautaWorkflows();
  writeAllWorkflowsLocal([nextWorkflow, ...all.filter((w) => w.id !== key)]);

  if (isSupabaseConfigured()) {
    const supabasePayload = {
      id: key,
      schoolId: nextWorkflow.schoolId || '',
      schoolName: nextWorkflow.schoolName,
      turma: nextWorkflow.turma,
      classe: nextWorkflow.classe,
      disciplina: nextWorkflow.disciplina,
      trimestre: `${trim}º Trimestre`,
      teacherId: nextWorkflow.teacherId,
      teacherName: nextWorkflow.teacherName,
      anoLectivo: nextWorkflow.anoLectivo,
      status: estadoNovo,
      estado: estadoNovo,
      versao: nextVersao,
      ultimoMotivoDevolucao: nextWorkflow.ultimoMotivoDevolucao || null,
      devolvidaPor: nextWorkflow.devolvidaPor || null,
      aprovadaPor: nextWorkflow.aprovadaPor || null,
      historico: nextWorkflow.historico,
      workflowMeta: nextWorkflow,
      updatedAt: nowIso,
      _updatedAt: nowMs,
    };
    void supabaseSetDocDetailed('mini_pautas_trimestrais', key, supabasePayload).catch(() => {});
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sigre-minipauta-workflow-updated', { detail: nextWorkflow }));
  }

  return nextWorkflow;
}

