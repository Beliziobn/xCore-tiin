/**
 * SIGRE — Serviço Unificado de Anúncios, Demandas & Editais (Supabase + Realtime)
 *
 * Unifica a persistência e a distribuição hierárquica entre Site Web, APK e EXE:
 * - Fonte primária na tabela `public.announcements` (com fallback automático offline / cache local)
 * - Confirmações por escola sem sobrescritas concorrentes (`announcement_receipts` + fallback atómico)
 * - Hierarquia estrita: DME envia/edita/elimina; Director confirma por escola; Professor lê apenas
 * - Dispara notificações no sino (`notificacoes_operacionais`), prazos (`ucore_school_announcements_v1`)
 *   e canal Broadcast institucional (`sigre_chat_broadcast_official`)
 */

import {
  getSupabaseClient,
  hasActiveSupabaseAuthSession,
  isSupabaseConfigured,
  isSupabaseFirebaseJwtEnabled,
} from '../supabase';
import {
  ensureRelaySessionIfExpress,
  isAnonOrJwtAuthError,
  relaySupabaseRawQuery,
  relaySupabaseRawWrite,
  shouldRelayViaSigreServer,
  supabaseDeleteDoc,
  supabaseGetDoc,
  supabaseSetDocDetailed,
} from '../utils/supabaseSync';
import {
  addEntityTombstone,
  deleteAnnouncementFromFirestore,
  isEntityTombstoned,
  removeEntityTombstone,
  saveAnnouncementToFirestore,
} from '../utils/firestoreSync';
import { isNoOpWrite, recordConfirmedDocHash } from '../utils/writeNoOpGuard';
import { areSameCanonicalSchool, normalizeSchoolText } from '../utils/schoolMatcher';
import {
  hasCargoCapability,
  hasSchoolCargoCapability,
  inferSchoolStaffRole,
} from '../utils/roleCargoService';
import {
  createOperationalNotificationConfirmed,
  type OperationalNotificationRecord,
} from './miniPautaWorkflowService';
import { publishOfficialBroadcastAnnouncement } from './institutionalChatService';
import { resolveTargetSchoolsAddress } from '../utils/institutionalGrammar';
import type {
  AnnouncementSchoolReceipt,
  DemandAudience,
  DemandEditalItem,
  DemandKind,
  DemandPriority,
  DemandStatus,
} from '../types/admin';
import type { SchoolAnnouncement, SchoolDemandType, UserAccount } from '../types';

export const UNIFIED_ANNOUNCEMENTS_STORAGE_KEY = 'ucore_school_announcements_v1';
export const ANNOUNCEMENTS_UPDATED_EVENT = 'sigre-announcements-updated';

const ANNOUNCEMENTS_FETCH_LIMIT = 150;
const RECEIPTS_FETCH_LIMIT = 400;

let cachedReceiptTableMissing = false;

export interface UnifiedAnnouncementActor {
  id?: string;
  name?: string;
  email?: string;
  role?: string;
  scope?: string;
  adminRole?: string;
  adminStaffRole?: string;
  schoolRole?: string;
  cargoTitle?: string;
  schoolId?: string;
  schoolName?: string;
  avatarUrl?: string;
  token?: string;
}

export interface PublishUnifiedAnnouncementInput {
  id?: string;
  referenceCode?: string;
  kind: DemandKind;
  demandType?: SchoolDemandType;
  title: string;
  description: string;
  priority: DemandPriority;
  targetSchoolIds: string[];
  targetSchoolNames: string[];
  targetAudiences: DemandAudience[];
  dueDate?: string;
  expirationDate?: string;
  publishToBroadcast?: boolean;
  status?: DemandStatus;
}

export function buildAnnouncementSchoolKey(schoolId?: string, schoolName?: string): string {
  const cleanId = String(schoolId || '').trim().toLowerCase();
  if (cleanId) return cleanId;
  const norm = normalizeSchoolText(String(schoolName || ''));
  return norm || 'rede-municipal';
}

export function canActorManageDmeAnnouncements(
  actor?: Partial<UserAccount> | UnifiedAnnouncementActor | null
): boolean {
  if (!actor) return false;
  const roleLow = String(actor.role || '').trim().toLowerCase();
  if (roleLow !== 'admin' && String(actor.scope || '').toLowerCase() !== 'administracao') {
    return false;
  }
  return hasCargoCapability(actor as Partial<UserAccount>, 'canManageNotices');
}

export function canActorConfirmSchoolAnnouncement(
  actor?: Partial<UserAccount> | UnifiedAnnouncementActor | null
): boolean {
  if (!actor) return false;
  const roleLow = String(actor.role || '').trim().toLowerCase();
  if (roleLow !== 'diretor') return false;
  const schoolRole = inferSchoolStaffRole(actor as Partial<UserAccount>);
  if (schoolRole === 'coordenador_pedagogico') return false;
  return (
    hasSchoolCargoCapability(actor as Partial<UserAccount>, 'canManageClasses') ||
    hasSchoolCargoCapability(actor as Partial<UserAccount>, 'canApprovePautas') ||
    schoolRole === 'secretario_escolar'
  );
}

function normalizeDemandKind(raw: unknown): DemandKind {
  return String(raw || '').toLowerCase() === 'edital' ? 'edital' : 'demanda';
}

function normalizeDemandType(raw: unknown, title?: string): SchoolDemandType {
  const v = String(raw || '').toLowerCase().trim();
  if (v === 'notas' || v === 'matriculas' || v === 'geral') return v;
  const titleLow = normalizeSchoolText(String(title || ''));
  if (titleLow.includes('nota') || titleLow.includes('pauta')) return 'notas';
  if (titleLow.includes('matricul')) return 'matriculas';
  return 'geral';
}

function normalizeDemandStatus(raw: unknown): DemandStatus {
  const v = String(raw || '').toLowerCase().trim();
  if (v === 'em_curso' || v === 'concluido' || v === 'arquivado' || v === 'aberto') {
    return v;
  }
  return 'aberto';
}

function normalizeDemandPriority(raw: unknown): DemandPriority {
  const v = String(raw || '').toLowerCase().trim();
  if (v === 'urgente' || v === 'alta' || v === 'normal') return v;
  return 'normal';
}

function normalizeAudiences(raw: unknown): DemandAudience[] {
  if (!Array.isArray(raw) || raw.length === 0) return ['directores', 'professores'];
  const valid = raw
    .map((v) => String(v || '').toLowerCase().trim())
    .filter(
      (v): v is DemandAudience =>
        v === 'directores' || v === 'professores' || v === 'encarregados'
    );
  return valid.length > 0 ? Array.from(new Set(valid)) : ['directores', 'professores'];
}

function computeExpirationIso(dueDate?: string, explicitExpiration?: string): string {
  if (explicitExpiration) {
    const parsed = new Date(explicitExpiration);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  if (dueDate) {
    const clean = String(dueDate).slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
      return `${clean}T23:59:59.000Z`;
    }
    const parsed = new Date(dueDate);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  const future = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  return future.toISOString();
}

function normalizeSchoolReceiptsMap(raw: unknown): Record<string, AnnouncementSchoolReceipt> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, AnnouncementSchoolReceipt> = {};
  for (const [key, val] of Object.entries(raw as Record<string, any>)) {
    if (!val || typeof val !== 'object') continue;
    const status = val.status === 'concluido' ? 'concluido' : 'em_curso';
    const schoolKey = String(val.schoolKey || key).trim();
    if (!schoolKey) continue;
    out[schoolKey] = {
      schoolKey,
      schoolId: val.schoolId ? String(val.schoolId) : undefined,
      schoolName: String(val.schoolName || schoolKey),
      status,
      updatedByEmail: val.updatedByEmail ? String(val.updatedByEmail) : undefined,
      updatedByName: val.updatedByName ? String(val.updatedByName) : undefined,
      updatedAt: String(val.updatedAt || new Date().toISOString()),
    };
  }
  return out;
}

export function normalizeUnifiedAnnouncement(raw: any): DemandEditalItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  if (!id) return null;

  const title = String(raw.title || raw.headline || '').trim();
  if (!title) return null;

  const targetSchoolIds = Array.isArray(raw.targetSchoolIds)
    ? raw.targetSchoolIds.map((x: unknown) => String(x || '').trim()).filter(Boolean)
    : [];

  let targetSchoolNames = Array.isArray(raw.targetSchoolNames)
    ? raw.targetSchoolNames.map((x: unknown) => String(x || '').trim()).filter(Boolean)
    : [];

  if (targetSchoolNames.length === 0 && typeof raw.targetSchools === 'string') {
    const rawStr = raw.targetSchools.trim();
    if (
      rawStr &&
      rawStr.toLowerCase() !== 'todas as escolas' &&
      rawStr.toLowerCase() !== 'toda a rede municipal'
    ) {
      targetSchoolNames = rawStr
        .split(/[,;]/)
        .map((s: string) => s.trim())
        .filter(Boolean);
    }
  }

  const createdAt = String(raw.createdAt || raw.created_at || new Date().toISOString());
  const updatedAt = String(raw.updatedAt || raw.updated_at || createdAt);
  const dueDate = raw.dueDate
    ? String(raw.dueDate).slice(0, 10)
    : raw.expirationDate
      ? String(raw.expirationDate).slice(0, 10)
      : undefined;

  const kind = normalizeDemandKind(raw.kind);
  const demandType = normalizeDemandType(raw.demandType, title);
  const referenceCode =
    String(raw.referenceCode || '').trim() ||
    `${kind === 'edital' ? 'EDITAL' : 'DEM'}-${new Date(createdAt).getFullYear() || 2026}-${id.slice(-4).toUpperCase()}`;

  return {
    id,
    referenceCode,
    kind,
    demandType,
    title,
    description: String(raw.description || '').trim(),
    headline: String(raw.headline || title).trim(),
    status: normalizeDemandStatus(raw.status),
    priority: normalizeDemandPriority(raw.priority),
    targetSchoolIds,
    targetSchoolNames,
    targetAudiences: normalizeAudiences(raw.targetAudiences),
    dueDate,
    expirationDate: computeExpirationIso(dueDate, raw.expirationDate),
    publishToBroadcast: raw.publishToBroadcast !== false,
    schoolReceipts: normalizeSchoolReceiptsMap(raw.schoolReceipts),
    ctaText:
      raw.ctaText ||
      (demandType === 'notas'
        ? 'Lançar notas agora'
        : demandType === 'matriculas'
          ? 'Aceder a Matrículas'
          : undefined),
    badgeText:
      raw.badgeText ||
      (kind === 'edital' ? 'EDITAL DME' : 'COMUNICADO DME'),
    issuedBy: String(raw.issuedBy || raw.createdBy || 'Direcção Municipal da Educação do Quêssua'),
    issuedByRole: raw.issuedByRole ? String(raw.issuedByRole) : undefined,
    createdBy: String(raw.createdBy || raw.issuedBy || 'Direcção Municipal da Educação do Quêssua'),
    createdAt,
    updatedAt,
    _updatedAt: Number(raw._updatedAt || Date.parse(updatedAt) || Date.now()),
  };
}

export function demandToSchoolAnnouncement(item: DemandEditalItem): SchoolAnnouncement & DemandEditalItem {
  const targetLabel =
    item.targetSchoolNames && item.targetSchoolNames.length > 0
      ? item.targetSchoolNames.join(', ')
      : 'Todas as Escolas';

  return {
    ...item,
    id: item.id,
    title: item.title,
    demandType: item.demandType || 'geral',
    headline: item.headline || item.title,
    description: item.description,
    displayUrl: 'sigre.med.ao/comunicados',
    targetSchools: targetLabel,
    createdAt: item.createdAt,
    createdBy: item.createdBy || item.issuedBy,
    expirationDate: computeExpirationIso(item.dueDate, item.expirationDate),
    ctaText: item.ctaText,
    badgeText: item.badgeText || (item.kind === 'edital' ? 'EDITAL DME' : 'COMUNICADO DME'),
    priority: item.priority,
  };
}

export function readUnifiedAnnouncementsCache(): DemandEditalItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(UNIFIED_ANNOUNCEMENTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeUnifiedAnnouncement)
      .filter((item): item is DemandEditalItem => Boolean(item) && !isEntityTombstoned('announcements', item!.id))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch {
    return [];
  }
}

export function writeUnifiedAnnouncementsCache(items: DemandEditalItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    const serialized = JSON.stringify(items.map(demandToSchoolAnnouncement));
    const prev = localStorage.getItem(UNIFIED_ANNOUNCEMENTS_STORAGE_KEY);
    if (prev !== serialized) {
      localStorage.setItem(UNIFIED_ANNOUNCEMENTS_STORAGE_KEY, serialized);
    }
    window.dispatchEvent(new CustomEvent(ANNOUNCEMENTS_UPDATED_EVENT, { detail: { count: items.length } }));
    window.dispatchEvent(new CustomEvent('sigre-data-synced'));
  } catch (err) {
    console.warn('[UnifiedAnnouncements] Falha ao actualizar cache local:', err);
  }
}

export function resolveEffectiveStatusForSchool(
  item: DemandEditalItem,
  schoolId?: string,
  schoolName?: string
): DemandStatus {
  if (item.status === 'arquivado') return 'arquivado';
  const receipts = item.schoolReceipts;
  if (!receipts || Object.keys(receipts).length === 0) {
    return item.status;
  }

  const directKey = buildAnnouncementSchoolKey(schoolId, schoolName);
  if (receipts[directKey]) return receipts[directKey].status;

  for (const r of Object.values(receipts)) {
    if (
      (schoolId && r.schoolId && r.schoolId === schoolId) ||
      (schoolName && areSameCanonicalSchool({ name: r.schoolName }, { name: schoolName }))
    ) {
      return r.status;
    }
  }

  return item.status;
}

export function isAnnouncementTargetedToSchool(
  item: DemandEditalItem,
  schoolId?: string,
  schoolName?: string
): boolean {
  const hasSchoolIds = Array.isArray(item.targetSchoolIds) && item.targetSchoolIds.length > 0;
  const hasSchoolNames = Array.isArray(item.targetSchoolNames) && item.targetSchoolNames.length > 0;
  if (!hasSchoolIds && !hasSchoolNames) return true;

  if (schoolId && hasSchoolIds && item.targetSchoolIds.includes(schoolId)) {
    return true;
  }
  if (schoolName && hasSchoolNames) {
    return item.targetSchoolNames.some((name) =>
      areSameCanonicalSchool({ name }, { name: schoolName })
    );
  }
  return false;
}

export function filterUnifiedDemandsForActor(
  items: DemandEditalItem[],
  params: { role?: string; schoolId?: string; schoolName?: string }
): DemandEditalItem[] {
  const roleLow = String(params.role || '').trim().toLowerCase();
  if (roleLow === 'admin') {
    return items;
  }

  return items.filter((item) => {
    if (item.status === 'arquivado') return false;
    if (!isAnnouncementTargetedToSchool(item, params.schoolId, params.schoolName)) {
      return false;
    }

    const audiences = normalizeAudiences(item.targetAudiences);
    if (roleLow === 'professor') {
      return audiences.includes('professores');
    }
    if (roleLow === 'diretor') {
      return audiences.includes('directores') || audiences.includes('professores');
    }
    return true;
  });
}

function mergeAnnouncementRecords(
  localItem: DemandEditalItem | undefined,
  remoteItem: DemandEditalItem
): DemandEditalItem {
  if (!localItem) return remoteItem;
  const localTs = Number(localItem._updatedAt || Date.parse(localItem.updatedAt) || 0);
  const remoteTs = Number(remoteItem._updatedAt || Date.parse(remoteItem.updatedAt) || 0);
  const winner = remoteTs >= localTs ? remoteItem : localItem;
  const mergedReceipts: Record<string, AnnouncementSchoolReceipt> = {
    ...(localItem.schoolReceipts || {}),
  };
  for (const [key, rec] of Object.entries(remoteItem.schoolReceipts || {})) {
    const prev = mergedReceipts[key];
    if (!prev || Date.parse(rec.updatedAt) >= Date.parse(prev.updatedAt)) {
      mergedReceipts[key] = rec;
    }
  }
  return {
    ...winner,
    schoolReceipts: mergedReceipts,
  };
}

function isMissingReceiptsTableError(error: any): boolean {
  const code = String(error?.code || '');
  const msg = String(error?.message || '').toLowerCase();
  return code === '42P01' || msg.includes('announcement_receipts') && msg.includes('does not exist');
}

async function fetchReceiptsMapFromSupabase(): Promise<Map<string, Record<string, AnnouncementSchoolReceipt>>> {
  const byAnnouncement = new Map<string, Record<string, AnnouncementSchoolReceipt>>();
  if (cachedReceiptTableMissing || !isSupabaseConfigured()) return byAnnouncement;
  await ensureRelaySessionIfExpress(2000);
  const client = getSupabaseClient();
  const relayMode = shouldRelayViaSigreServer();
  if (!client && !relayMode) return byAnnouncement;
  if (!relayMode && isSupabaseFirebaseJwtEnabled() && !hasActiveSupabaseAuthSession()) return byAnnouncement;

  try {
    let data: any[] | null = null;
    let error: any = null;
    if (relayMode || !client) {
      const res = await relaySupabaseRawQuery<any[]>({
        table: 'announcement_receipts',
        select: '*',
        order: [{ col: 'updated_at', ascending: false }],
        limit: RECEIPTS_FETCH_LIMIT,
      });
      data = Array.isArray(res.data) ? res.data : null;
      error = res.error;
    } else {
      const res = await client
        .from('announcement_receipts')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(RECEIPTS_FETCH_LIMIT);
      data = res.data;
      error = res.error;
      if (error && isAnonOrJwtAuthError(error)) {
        const relayRes = await relaySupabaseRawQuery<any[]>({
          table: 'announcement_receipts',
          select: '*',
          order: [{ col: 'updated_at', ascending: false }],
          limit: RECEIPTS_FETCH_LIMIT,
        });
        data = Array.isArray(relayRes.data) ? relayRes.data : null;
        error = relayRes.error;
      }
    }

    if (error) {
      if (isMissingReceiptsTableError(error)) cachedReceiptTableMissing = true;
      return byAnnouncement;
    }

    for (const row of data || []) {
      const annId = String(row.announcement_id || '').trim();
      const schoolKey = String(row.school_key || '').trim();
      if (!annId || !schoolKey) continue;
      const bucket = byAnnouncement.get(annId) || {};
      bucket[schoolKey] = {
        schoolKey,
        schoolId: row.school_id ? String(row.school_id) : undefined,
        schoolName: String(row.school_name || schoolKey),
        status: row.status === 'concluido' ? 'concluido' : 'em_curso',
        updatedByEmail: row.updated_by_email ? String(row.updated_by_email) : undefined,
        updatedByName: row.updated_by_name ? String(row.updated_by_name) : undefined,
        updatedAt: String(row.updated_at || new Date().toISOString()),
      };
      byAnnouncement.set(annId, bucket);
    }
  } catch {
    // Tabela opcional — fallback silencioso para schoolReceipts em announcements.data
  }
  return byAnnouncement;
}

export async function fetchUnifiedAnnouncements(params?: {
  role?: string;
  schoolId?: string;
  schoolName?: string;
}): Promise<DemandEditalItem[]> {
  const local = readUnifiedAnnouncementsCache();
  const map = new Map<string, DemandEditalItem>();
  local.forEach((item) => map.set(item.id, item));

  if (isSupabaseConfigured()) {
    await ensureRelaySessionIfExpress(2000);
    const client = getSupabaseClient();
    const relayMode = shouldRelayViaSigreServer();
    if ((client || relayMode) && (relayMode || !isSupabaseFirebaseJwtEnabled() || hasActiveSupabaseAuthSession())) {
      try {
        const fetchRows = async () => {
          if (relayMode || !client) {
            return relaySupabaseRawQuery<any[]>({
              table: 'announcements',
              select: 'id, school_id, school_name, status, updated_at, updated_at_ms, data',
              order: [{ col: 'updated_at', ascending: false }],
              limit: ANNOUNCEMENTS_FETCH_LIMIT,
            });
          }
          const direct = await client
            .from('announcements')
            .select('id, school_id, school_name, status, updated_at, updated_at_ms, data')
            .order('updated_at', { ascending: false })
            .limit(ANNOUNCEMENTS_FETCH_LIMIT);
          if (direct.error && isAnonOrJwtAuthError(direct.error)) {
            return relaySupabaseRawQuery<any[]>({
              table: 'announcements',
              select: 'id, school_id, school_name, status, updated_at, updated_at_ms, data',
              order: [{ col: 'updated_at', ascending: false }],
              limit: ANNOUNCEMENTS_FETCH_LIMIT,
            });
          }
          return direct;
        };
        const [{ data: rows, error }, receiptsMap] = await Promise.all([
          fetchRows(),
          fetchReceiptsMapFromSupabase(),
        ]);

        if (!error && Array.isArray(rows)) {
          for (const row of rows) {
            const payload = {
              ...(row.data && typeof row.data === 'object' ? row.data : {}),
              id: row.id || row.data?.id,
              status: row.status || row.data?.status,
              updatedAt: row.updated_at || row.data?.updatedAt,
              _updatedAt: row.updated_at_ms || row.data?._updatedAt,
            };
            const normalized = normalizeUnifiedAnnouncement(payload);
            if (!normalized || isEntityTombstoned('announcements', normalized.id)) continue;

            const extraReceipts = receiptsMap.get(normalized.id);
            if (extraReceipts) {
              normalized.schoolReceipts = normalizeSchoolReceiptsMap({
                ...(normalized.schoolReceipts || {}),
                ...extraReceipts,
              });
            }
            map.set(normalized.id, mergeAnnouncementRecords(map.get(normalized.id), normalized));
          }
        }
      } catch (err) {
        console.warn('[UnifiedAnnouncements] Falha ao sincronizar com Supabase:', err);
      }
    }
  }

  const merged = Array.from(map.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  writeUnifiedAnnouncementsCache(merged);

  if (!params?.role) return merged;
  return filterUnifiedDemandsForActor(merged, params);
}

function buildDmeNotificationScope(item: DemandEditalItem): { schoolId?: string; schoolName: string } {
  if (item.targetSchoolNames.length === 1) {
    return {
      schoolId: item.targetSchoolIds[0],
      schoolName: item.targetSchoolNames[0],
    };
  }
  return {
    schoolId: undefined,
    schoolName: 'Todas as Escolas',
  };
}

async function dispatchNotificationsOnPublish(item: DemandEditalItem): Promise<void> {
  const scope = buildDmeNotificationScope(item);
  const audiences = normalizeAudiences(item.targetAudiences);
  const prefix = item.kind === 'edital' ? 'Edital DME' : 'Comunicado DME';
  const titulo = `${prefix}: ${item.title}`.slice(0, 140);
  const dueSuffix = item.dueDate ? ` · Prazo: ${item.dueDate.slice(0, 10)}` : '';
  const mensagem = `${item.description.slice(0, 160)}${dueSuffix}`.trim();

  const tasks: Promise<void>[] = [];
  if (audiences.includes('directores')) {
    tasks.push(
      createOperationalNotificationConfirmed({
        roleDestino: 'diretor',
        schoolId: scope.schoolId,
        schoolName: scope.schoolName,
        tipo: 'comunicado_dme',
        entidadeId: item.id,
        titulo,
        mensagem,
        classe: '',
        turma: '',
        disciplina: item.demandType === 'notas' ? 'Notas' : item.demandType === 'matriculas' ? 'Matrículas' : '',
        trimestre: 'I',
      })
    );
  }
  if (audiences.includes('professores')) {
    tasks.push(
      createOperationalNotificationConfirmed({
        roleDestino: 'professor',
        schoolId: scope.schoolId,
        schoolName: scope.schoolName,
        tipo: 'comunicado_dme',
        entidadeId: item.id,
        titulo,
        mensagem,
        classe: '',
        turma: '',
        disciplina: item.demandType === 'notas' ? 'Notas' : item.demandType === 'matriculas' ? 'Matrículas' : '',
        trimestre: 'I',
      })
    );
  }
  await Promise.allSettled(tasks);
}

export async function publishUnifiedAnnouncement(
  input: PublishUnifiedAnnouncementInput,
  actor: UnifiedAnnouncementActor
): Promise<DemandEditalItem> {
  if (!canActorManageDmeAnnouncements(actor)) {
    throw new Error('Apenas perfis autorizados da Direcção Municipal podem emitir comunicados ou editais.');
  }

  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const id = input.id?.trim() || `ann_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
  const kind = normalizeDemandKind(input.kind);
  const year = new Date().getFullYear();
  const referenceCode =
    input.referenceCode?.trim() ||
    `${kind === 'edital' ? 'EDITAL' : 'DEM'}-${year}-${String(nowMs).slice(-4)}`;

  const existing = readUnifiedAnnouncementsCache().find((a) => a.id === id);
  const demandType = normalizeDemandType(input.demandType, input.title);

  const item = normalizeUnifiedAnnouncement({
    id,
    referenceCode,
    kind,
    demandType,
    title: input.title.trim(),
    description: input.description.trim(),
    headline: input.title.trim(),
    status: input.status || existing?.status || 'aberto',
    priority: normalizeDemandPriority(input.priority),
    targetSchoolIds: input.targetSchoolIds || [],
    targetSchoolNames: input.targetSchoolNames || [],
    targetAudiences: normalizeAudiences(input.targetAudiences),
    dueDate: input.dueDate || undefined,
    expirationDate: computeExpirationIso(input.dueDate, input.expirationDate),
    publishToBroadcast: input.publishToBroadcast !== false,
    schoolReceipts: existing?.schoolReceipts || {},
    issuedBy: actor.name || actor.email || 'Direcção Municipal da Educação do Quêssua',
    issuedByRole: actor.cargoTitle || actor.adminRole || actor.role || 'Direcção Municipal',
    createdBy: actor.name || actor.email || 'Direcção Municipal da Educação do Quêssua',
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
    _updatedAt: nowMs,
  })!;

  if (existing && isNoOpWrite('announcements', item.id, item, existing)) {
    return existing;
  }

  removeEntityTombstone('announcements', item.id);
  const current = readUnifiedAnnouncementsCache();
  const nextList = [item, ...current.filter((a) => a.id !== item.id)];
  writeUnifiedAnnouncementsCache(nextList);

  const payloadForDb = demandToSchoolAnnouncement(item);
  const cloudRes = await saveAnnouncementToFirestore(payloadForDb);
  if (!cloudRes.ok && isSupabaseConfigured()) {
    const directRes = await supabaseSetDocDetailed('announcements', item.id, payloadForDb, false, {
      skipNoOpGuard: true,
    });
    if (!directRes.ok && !directRes.queued) {
      throw new Error(directRes.error || 'Erro ao gravar comunicado no Supabase.');
    }
  }
  recordConfirmedDocHash('announcements', item.id, payloadForDb);

  // Integrações automáticas pós-publicação (sino em tempo real + canal Broadcast oficial)
  if (!existing) {
    void dispatchNotificationsOnPublish(item);

    if (item.publishToBroadcast !== false) {
      const targetAddr = resolveTargetSchoolsAddress(item.targetSchoolNames);
      void publishOfficialBroadcastAnnouncement({
        actor: {
          id: actor.id || actor.email || 'dme-quessua',
          name: actor.name || 'Direcção Municipal da Educação',
          email: actor.email,
          role: 'admin',
          scope: 'administracao',
          adminRole: actor.adminRole,
          adminStaffRole: actor.adminStaffRole,
          cargoTitle: actor.cargoTitle,
          avatarUrl: actor.avatarUrl,
        },
        title: item.title,
        referenceCode: item.referenceCode,
        kind: item.kind,
        dueDate: item.dueDate,
        priority: item.priority,
        targetSchoolsLabel: targetAddr.headingTarget,
        body: item.description,
      }).catch(() => {});
    }
  }

  return item;
}

export async function updateUnifiedAnnouncementStatus(
  id: string,
  nextStatus: DemandStatus,
  actor: UnifiedAnnouncementActor
): Promise<DemandEditalItem> {
  const cleanId = String(id || '').trim();
  const isDme = canActorManageDmeAnnouncements(actor);
  const isDirector = canActorConfirmSchoolAnnouncement(actor);

  if (!isDme && !isDirector) {
    throw new Error('Sem permissão para alterar o estado deste comunicado. O perfil docente é apenas de leitura.');
  }

  const list = readUnifiedAnnouncementsCache();
  let current = list.find((a) => a.id === cleanId);

  if (!current && isSupabaseConfigured()) {
    const remoteRow = await supabaseGetDoc<any>('announcements', cleanId);
    if (remoteRow) {
      current = normalizeUnifiedAnnouncement(remoteRow) || undefined;
    }
  }

  if (!current) {
    throw new Error('Comunicado não encontrado.');
  }

  const nowIso = new Date().toISOString();
  const nowMs = Date.now();

  if (isDme) {
    const updated: DemandEditalItem = {
      ...current,
      status: normalizeDemandStatus(nextStatus),
      updatedAt: nowIso,
      _updatedAt: nowMs,
    };
    writeUnifiedAnnouncementsCache(list.map((a) => (a.id === cleanId ? updated : a)));
    const payload = demandToSchoolAnnouncement(updated);
    const res = await saveAnnouncementToFirestore(payload);
    if (!res.ok && isSupabaseConfigured()) {
      await supabaseSetDocDetailed('announcements', cleanId, payload, false, { skipNoOpGuard: true });
    }
    return updated;
  }

  // Director: apenas confirmação por escola (em_curso | concluido), sem sobrescrever outras escolas
  if (nextStatus !== 'em_curso' && nextStatus !== 'concluido') {
    throw new Error('A Direcção da Escola apenas pode tomar conhecimento ou confirmar o cumprimento.');
  }

  const schoolName = String(actor.schoolName || 'Escola da Rede').trim();
  const schoolKey = buildAnnouncementSchoolKey(actor.schoolId, schoolName);
  const receipt: AnnouncementSchoolReceipt = {
    schoolKey,
    schoolId: actor.schoolId,
    schoolName,
    status: nextStatus,
    updatedByEmail: actor.email,
    updatedByName: actor.name,
    updatedAt: nowIso,
  };

  // Busca última versão remota antes de mesclar para preservar confirmações simultâneas de outras escolas
  let baseForMerge = current;
  if (isSupabaseConfigured()) {
    try {
      const latestRemote = await supabaseGetDoc<any>('announcements', cleanId);
      const parsedLatest = normalizeUnifiedAnnouncement(latestRemote);
      if (parsedLatest) {
        baseForMerge = mergeAnnouncementRecords(current, parsedLatest);
      }
    } catch {
      // Segue com versão local
    }
  }

  const updatedReceipts: Record<string, AnnouncementSchoolReceipt> = {
    ...(baseForMerge.schoolReceipts || {}),
    [schoolKey]: receipt,
  };

  const updated: DemandEditalItem = {
    ...baseForMerge,
    schoolReceipts: updatedReceipts,
    updatedAt: nowIso,
    _updatedAt: nowMs,
  };

  writeUnifiedAnnouncementsCache(
    list.some((a) => a.id === cleanId)
      ? list.map((a) => (a.id === cleanId ? updated : a))
      : [updated, ...list]
  );

  // Grava recibo dedicado (quando tabela existir) + actualiza metadata no documento principal
  if (isSupabaseConfigured()) {
    await ensureRelaySessionIfExpress(2000);
    const client = getSupabaseClient();
    const relayMode = shouldRelayViaSigreServer();
    if ((client || relayMode) && !cachedReceiptTableMissing && (relayMode || !isSupabaseFirebaseJwtEnabled() || hasActiveSupabaseAuthSession())) {
      const receiptId = `${cleanId}__${schoolKey}`;
      const receiptRow = {
        id: receiptId,
        announcement_id: cleanId,
        school_key: schoolKey,
        school_id: actor.schoolId || null,
        school_name: schoolName,
        status: nextStatus,
        updated_by_email: actor.email || null,
        updated_by_name: actor.name || null,
        updated_at: nowIso,
        updated_at_ms: nowMs,
      };
      let receiptErr: any = null;
      if (relayMode || !client) {
        const res = await relaySupabaseRawWrite({
          table: 'announcement_receipts',
          mode: 'upsert',
          id: receiptId,
          row: receiptRow,
          onConflict: 'announcement_id,school_key',
        });
        receiptErr = res.error;
      } else {
        const res = await client.from('announcement_receipts').upsert(receiptRow, { onConflict: 'announcement_id,school_key' });
        receiptErr = res.error;
        if (receiptErr && isAnonOrJwtAuthError(receiptErr)) {
          const r2 = await relaySupabaseRawWrite({
            table: 'announcement_receipts',
            mode: 'upsert',
            id: receiptId,
            row: receiptRow,
            onConflict: 'announcement_id,school_key',
          });
          receiptErr = r2.error;
        }
      }
      if (receiptErr && isMissingReceiptsTableError(receiptErr)) {
        cachedReceiptTableMissing = true;
      }
    }

    const payload = demandToSchoolAnnouncement(updated);
    const res = await saveAnnouncementToFirestore(payload);
    if (!res.ok) {
      await supabaseSetDocDetailed('announcements', cleanId, payload, false, { skipNoOpGuard: true });
    }
  }

  // Notifica a DME no sino operacional quando a escola confirma cumprimento
  if (nextStatus === 'concluido') {
    void createOperationalNotificationConfirmed({
      roleDestino: 'admin',
      schoolId: actor.schoolId,
      schoolName,
      tipo: 'comunicado_cumprido' as OperationalNotificationRecord['tipo'],
      entidadeId: cleanId,
      titulo: `Cumprimento Confirmado · ${schoolName}`.slice(0, 140),
      mensagem: `${actor.name || 'Direcção Escolar'} confirmou o cumprimento do comunicado "${updated.title}".`,
      classe: '',
      turma: '',
      disciplina: '',
      trimestre: 'I',
    });
  }

  return updated;
}

export async function deleteUnifiedAnnouncement(
  id: string,
  actor: UnifiedAnnouncementActor
): Promise<void> {
  if (!canActorManageDmeAnnouncements(actor)) {
    throw new Error('Apenas perfis autorizados da Direcção Municipal podem eliminar comunicados.');
  }
  const cleanId = String(id || '').trim();
  if (!cleanId) return;

  addEntityTombstone('announcements', cleanId, true);
  const current = readUnifiedAnnouncementsCache().filter((a) => a.id !== cleanId);
  writeUnifiedAnnouncementsCache(current);

  if (isSupabaseConfigured()) {
    await deleteAnnouncementFromFirestore(cleanId);
    await supabaseDeleteDoc('announcements', cleanId, { recordTombstone: true }).catch(() => {});
  }
}
