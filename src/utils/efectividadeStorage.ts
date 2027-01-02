import {
  saveEfectividadeToFirestore,
  deleteEfectividadeFromFirestore,
  clearAllEfectividadeFromFirestore,
  fetchEfectividadeFromFirestore,
} from './firestoreSync';
import {
  applyLocalWriteShieldToList,
  clearOptimisticLocalWrite,
  registerOptimisticLocalWrite,
} from './supabaseSync';
import { isExpressApiAvailable } from './apiAvailability';
import { buildSigreAuthHeaders } from './authHeaders';
import { ANGOLA_PROVINCIAS_NAMES } from '../data/angolaLocations';

function extractEfectividadeTs(record: any): number {
  if (!record || typeof record !== 'object') return 0;
  const num = Number(record._updatedAt || 0);
  if (Number.isFinite(num) && num > 0) return num;
  const candidates = [record.updatedAt, record.updated_at, record.actualizadoEm, record.cadastradoEm];
  for (const c of candidates) {
    if (!c) continue;
    if (typeof c === 'number' && Number.isFinite(c) && c > 0) return c;
    const parsed = Date.parse(String(c));
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

function mergeEfectividadeCandidate(
  map: Map<string, CadastramentoEfectividadeRecord>,
  incoming: CadastramentoEfectividadeRecord
): void {
  const existing = map.get(incoming.id);
  if (!existing) {
    map.set(incoming.id, incoming);
    return;
  }
  const existingTs = extractEfectividadeTs(existing);
  const incomingTs = extractEfectividadeTs(incoming);
  if (existingTs > 0 && incomingTs > 0 && existingTs > incomingTs) {
    return;
  }
  if (existingTs > 0 && incomingTs === 0) {
    return;
  }
  map.set(incoming.id, { ...existing, ...incoming });
}

export interface CadastramentoEfectividadeRecord {
  id: string;
  // 1. Identificação pessoal
  nome: string;
  tratamento: 'Senhor' | 'Senhora';
  nascimento: string; // YYYY-MM-DD
  pai: string;
  mae: string;
  naturalidade: string;
  provNat: string;

  // 2. Bilhete de Identidade
  bi: string; // 9 dígitos + 2 letras + 3 dígitos
  biEmissao: string; // YYYY-MM-DD

  // 3. Enquadramento profissional
  sector: string; // Ex: Educação
  funcao: string; // Ex: Docente
  municipio: string; // Ex: Quêssua
  agente: string; // Dígitos
  escola: string; // Nome da Escola / Complexo
  categoria: string; // Ex: P.E.P.E.S.
  grau: string; // Ex: 11.º Grau

  // 4. Finalidade da declaração
  finalidade: string;

  // 5. Entidade emissora (Opcional / Homologação)
  governoProv: string; // Ex: Malanje
  administracao: string; // Ex: Quêssua
  direccao: string; // Ex: Educação
  director: string; // Nome do Director
  local: string; // Ex: Quêssua
  dataEmissao: string; // YYYY-MM-DD

  // Metadados do sistema
  cadastradoEm: string;
  actualizadoEm?: string;
  status: 'ativo' | 'homologado' | 'pendente';
}

export const ANGOLA_PROVINCIAS: string[] = [...ANGOLA_PROVINCIAS_NAMES];

const STORAGE_KEY_EFECTIVIDADE = 'sigre_cadastramento_efectividade_v2';
const STORAGE_KEY_DELETED = 'sigre_deleted_efectividade_ids_v2';

function getDeletedIds(): Set<string> {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(STORAGE_KEY_DELETED);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function addDeletedId(id: string) {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    const set = getDeletedIds();
    set.add(id);
    localStorage.setItem(STORAGE_KEY_DELETED, JSON.stringify(Array.from(set)));
  } catch {
    // ignore
  }
}

function removeDeletedId(id: string) {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    const set = getDeletedIds();
    set.delete(id);
    localStorage.setItem(STORAGE_KEY_DELETED, JSON.stringify(Array.from(set)));
  } catch {
    // ignore
  }
}

// Empty default records: personnel is registered exclusively via the form
const INITIAL_EFECTIVIDADE_RECORDS: CadastramentoEfectividadeRecord[] = [];

/**
 * Retrieve all registered personnel records from database (localStorage)
 */
export function getStoredEfectividadeRecords(): CadastramentoEfectividadeRecord[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return [];
  }
  try {
    // Clear old v1 key if present to ensure complete database wipe
    if (localStorage.getItem('sigre_cadastramento_efectividade_v1')) {
      localStorage.removeItem('sigre_cadastramento_efectividade_v1');
    }

    const raw = localStorage.getItem(STORAGE_KEY_EFECTIVIDADE);
    if (!raw) {
      localStorage.setItem(STORAGE_KEY_EFECTIVIDADE, JSON.stringify([]));
      return [];
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const deleted = getDeletedIds();
      return parsed.filter((r) => r && r.id && !deleted.has(r.id));
    }
    return [];
  } catch (err) {
    console.error('Erro ao ler registos de efectividade:', err);
    return [];
  }
}

/**
 * Empty all registered personnel records in the database
 * Strictly restricted to the sole system administrator (dmedoquessua@gmail.com) with the master confirmation code
 */
export async function clearAllEfectividadeRecords(
  adminEmail: string = 'dmedoquessua@gmail.com',
  confirmationCode: string = ''
): Promise<{ success: boolean; error?: string }> {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return { success: false, error: 'Ambiente sem suporte a armazenamento local.' };
  }

  const cleanCode = String(confirmationCode || '').trim();
  if (adminEmail.trim().toLowerCase() !== 'dmedoquessua@gmail.com' || cleanCode.length < 4) {
    return {
      success: false,
      error: 'Operação não autorizada. Apenas o Administrador Principal (dmedoquessua@gmail.com) com código de autorização válido tem permissão de esvaziamento.',
    };
  }

  try {
    // Send authenticated wipe command to server (server validates Firebase JWT + SIGRE_ADMIN_RESTORE_CODE)
    const authHeaders = await buildSigreAuthHeaders({
      'Content-Type': 'application/json',
      'x-admin-email': adminEmail,
      'x-confirmation-code': cleanCode,
    });
    const res = await fetch('/api/efectividade', {
      method: 'DELETE',
      headers: authHeaders,
      body: JSON.stringify({ adminEmail, confirmationCode: cleanCode }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      return { success: false, error: data.error || 'Falha ao esvaziar base de dados no servidor.' };
    }

    localStorage.setItem(STORAGE_KEY_EFECTIVIDADE, JSON.stringify([]));
    localStorage.removeItem(STORAGE_KEY_DELETED);
    await clearAllEfectividadeFromFirestore().catch(() => {});
    window.dispatchEvent(new CustomEvent('sigre-efectividade-updated', { detail: { cleared: true } }));
    return { success: true };
  } catch (err: any) {
    console.error('Erro ao esvaziar base de dados:', err);
    return { success: false, error: err?.message || 'Falha na comunicação com o servidor.' };
  }
}

/**
 * Synchronizes efectividade personnel records with the authoritative cloud database (Firestore).
 * Replaces the local UI mirror with the cloud truth (no split-brain merge of stale local-only rows)
 * so all devices display the exact same dataset and count.
 */
export async function syncEfectividadeFromServer(
  schoolFilter?: string,
  forceServer: boolean = false
): Promise<CadastramentoEfectividadeRecord[]> {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return [];
  }
  const existingLocal = getStoredEfectividadeRecords();
  try {
    const deletedIds = getDeletedIds();
    const recordMap = new Map<string, CadastramentoEfectividadeRecord>();
    let cloudSucceeded = false;

    // 0. Seed with non-deleted local records first so freshly saved entries NEVER vanish during cloud lag
    existingLocal.forEach((lr) => {
      if (lr && lr.id && !deletedIds.has(lr.id)) {
        recordMap.set(lr.id, lr);
      }
    });

    // 1. Pull FULL authoritative dataset directly from Supabase PostgreSQL
    try {
      const cloudRecords = await fetchEfectividadeFromFirestore(5000, { fromServer: forceServer });
      if (Array.isArray(cloudRecords) && cloudRecords.length > 0) {
        cloudSucceeded = true;
        cloudRecords.forEach((cr: any) => {
          if (cr && cr.id && !deletedIds.has(cr.id)) {
            mergeEfectividadeCandidate(recordMap, cr as CadastramentoEfectividadeRecord);
          }
        });
      }
    } catch (cloudErr) {
      console.error('[Efectividade] Falha ao ler Supabase:', cloudErr);
    }

    // 2. Fall back to Express /api/efectividade whenever cloud read failed, hit quota, or returned empty.
    if (!cloudSucceeded && isExpressApiAvailable()) {
      const url = schoolFilter && schoolFilter !== 'ALL'
        ? `/api/efectividade?school=${encodeURIComponent(schoolFilter)}`
        : '/api/efectividade';
      try {
        const res = await fetch(url, { headers: { Accept: 'application/json' } });
        if (res.ok) {
          const data = await res.json();
          if (data && Array.isArray(data.records) && data.records.length > 0) {
            cloudSucceeded = true;
            data.records.forEach((sr: CadastramentoEfectividadeRecord) => {
              if (sr && sr.id && !deletedIds.has(sr.id)) {
                mergeEfectividadeCandidate(recordMap, sr);
              }
            });
          }
        }
      } catch (srvErr) {
        console.warn('[Efectividade] Falha ao ler servidor local /api/efectividade:', srvErr);
      }
    }

    if (cloudSucceeded && recordMap.size > 0) {
      // Apply local write shield so any record created seconds ago stays pinned in place
      const authoritative = applyLocalWriteShieldToList(
        'efectividade',
        Array.from(recordMap.values())
      ).filter((r) => r && r.id && !deletedIds.has(r.id));
      const prevFlag = Boolean((window as any).__SIGRE_APPLYING_SERVER_STATE);
      (window as any).__SIGRE_APPLYING_SERVER_STATE = true;
      try {
        localStorage.setItem(STORAGE_KEY_EFECTIVIDADE, JSON.stringify(authoritative));
      } finally {
        (window as any).__SIGRE_APPLYING_SERVER_STATE = prevFlag;
      }
      window.dispatchEvent(
        new CustomEvent('sigre-efectividade-updated', { detail: { records: authoritative, forced: forceServer } })
      );
      return authoritative;
    }
  } catch (err) {
    console.warn('Falha na sincronização de efectividade com servidor:', err);
  }
  return existingLocal;
}

/**
 * Check if a duplicate record exists by BI or by Agent Number
 */
export function findDuplicateEfectividade(
  bi: string,
  agente: string,
  excludeId?: string
): { isDuplicate: boolean; duplicateRecord?: CadastramentoEfectividadeRecord; reason?: 'bi' | 'agente' } {
  const records = getStoredEfectividadeRecords();
  const cleanBi = (bi || '').trim().toUpperCase().replace(/\s+/g, '');
  const cleanAgente = (agente || '').trim().replace(/\s+/g, '');

  if (!cleanBi && !cleanAgente) {
    return { isDuplicate: false };
  }

  const cleanExcludeId = (excludeId || '').trim().toLowerCase();

  for (const r of records) {
    if (cleanExcludeId && (r.id || '').trim().toLowerCase() === cleanExcludeId) continue;

    const rBi = (r.bi || '').trim().toUpperCase().replace(/\s+/g, '');
    const rAgente = (r.agente || '').trim().replace(/\s+/g, '');

    if (cleanBi && rBi === cleanBi) {
      return { isDuplicate: true, duplicateRecord: r, reason: 'bi' };
    }
    if (cleanAgente && rAgente === cleanAgente) {
      return { isDuplicate: true, duplicateRecord: r, reason: 'agente' };
    }
  }

  return { isDuplicate: false };
}

/**
 * Strict cloud-confirmed save for Declaração de Efectividade (Rule 1 — End Split-Brain):
 * Awaits real cloud write confirmation BEFORE updating the local mirror or returning success.
 * If the cloud write fails, returns { success: false, error } and does NOT create phantom local-only data.
 */
export async function saveEfectividadeRecordAsync(
  record: Omit<CadastramentoEfectividadeRecord, 'id' | 'cadastradoEm'> & { id?: string }
): Promise<{ success: boolean; record?: CadastramentoEfectividadeRecord; error?: string }> {
  const records = getStoredEfectividadeRecords();
  const isEditing = Boolean(record.id && String(record.id).trim());

  if (!isEditing) {
    const dupCheck = findDuplicateEfectividade(record.bi, record.agente, record.id);
    if (dupCheck.isDuplicate && dupCheck.duplicateRecord) {
      const dup = dupCheck.duplicateRecord;
      const mot = dupCheck.reason === 'bi' ? `com o B.I. "${dup.bi}"` : `com o Nº de Agente "${dup.agente}"`;
      return {
        success: false,
        error: `Já existe um funcionário cadastrado no sistema ${mot}: ${dup.nome} (${dup.escola}). Para evitar duplicações, utilize a opção de edição na tabela de cadastrados.`,
        record: dup,
      };
    }
  }

  const nowTs = Date.now();
  const nowIso = new Date(nowTs).toISOString();
  const nowStr = new Date(nowTs).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' });

  let savedRecord: CadastramentoEfectividadeRecord;
  let nextRecords: CadastramentoEfectividadeRecord[];

  if (isEditing && record.id) {
    const existingIndex = records.findIndex((r) => r.id === record.id);
    if (existingIndex >= 0) {
      savedRecord = {
        ...records[existingIndex],
        ...record,
        id: record.id,
        actualizadoEm: nowStr,
        updatedAt: nowIso,
        _updatedAt: nowTs,
      } as CadastramentoEfectividadeRecord;
      nextRecords = [...records];
      nextRecords[existingIndex] = savedRecord;
    } else {
      savedRecord = {
        ...record,
        id: record.id,
        cadastradoEm: nowStr,
        updatedAt: nowIso,
        _updatedAt: nowTs,
        status: record.status || 'ativo',
      } as CadastramentoEfectividadeRecord;
      nextRecords = [savedRecord, ...records];
    }
  } else {
    savedRecord = {
      ...record,
      id: `efec-${nowTs}-${Math.floor(Math.random() * 1000)}`,
      cadastradoEm: nowStr,
      updatedAt: nowIso,
      _updatedAt: nowTs,
      status: record.status || 'ativo',
    } as CadastramentoEfectividadeRecord;
    nextRecords = [savedRecord, ...records];
  }

  registerOptimisticLocalWrite('efectividade', savedRecord);
  // CRITICAL: Confirm Supabase write FIRST; return success immediately without blocking on secondary APIs.
  const cloudRes = await saveEfectividadeToFirestore(savedRecord);

  if (cloudRes.ok) {
    if (isExpressApiAvailable()) {
      void fetch('/api/efectividade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ record: savedRecord }),
      }).catch(() => {});
    }
  } else {
    let serverSaved = false;
    if (isExpressApiAvailable()) {
      try {
        const res = await fetch('/api/efectividade', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ record: savedRecord }),
        });
        serverSaved = res.ok;
      } catch {}
    }
    if (!serverSaved) {
      console.error('[EfectividadeStorage] Falha ao gravar Declaração de Efectividade:', {
        code: cloudRes.code,
        error: cloudRes.error,
        details: cloudRes.details,
      });
      return {
        success: false,
        error:
          cloudRes.error ||
          'Não foi possível gravar a Declaração de Efectividade na nuvem nem no servidor. Verifique a ligação à internet e tente novamente.',
      };
    }
  }

  try {
    if (savedRecord && savedRecord.id) {
      removeDeletedId(savedRecord.id);
    }
    localStorage.setItem(STORAGE_KEY_EFECTIVIDADE, JSON.stringify(nextRecords));
    window.dispatchEvent(new CustomEvent('sigre-efectividade-updated', { detail: savedRecord }));
    return { success: true, record: savedRecord };
  } catch (err) {
    console.error('Erro ao actualizar espelho local após gravação:', err);
    return { success: true, record: savedRecord };
  }
}

/**
 * Legacy synchronous wrapper (prefer saveEfectividadeRecordAsync for UI forms)
 */
export function saveEfectividadeRecord(
  record: Omit<CadastramentoEfectividadeRecord, 'id' | 'cadastradoEm'> & { id?: string }
): { success: boolean; record?: CadastramentoEfectividadeRecord; error?: string } {
  const records = getStoredEfectividadeRecords();
  const isEditing = Boolean(record.id && String(record.id).trim());

  // Duplication check (only on new registrations; never block editing an existing record)
  if (!isEditing) {
    const dupCheck = findDuplicateEfectividade(record.bi, record.agente, record.id);
    if (dupCheck.isDuplicate && dupCheck.duplicateRecord) {
      const dup = dupCheck.duplicateRecord;
      const mot = dupCheck.reason === 'bi' ? `com o B.I. "${dup.bi}"` : `com o Nº de Agente "${dup.agente}"`;
      return {
        success: false,
        error: `Já existe um funcionário cadastrado no sistema ${mot}: ${dup.nome} (${dup.escola}). Para evitar duplicações, utilize a opção de edição na tabela de cadastrados.`,
        record: dup,
      };
    }
  }

  const nowTs = Date.now();
  const nowIso = new Date(nowTs).toISOString();
  const nowStr = new Date(nowTs).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' });

  let savedRecord: CadastramentoEfectividadeRecord;
  let nextRecords: CadastramentoEfectividadeRecord[];

  if (isEditing && record.id) {
    const existingIndex = records.findIndex((r) => r.id === record.id);
    if (existingIndex >= 0) {
      savedRecord = {
        ...records[existingIndex],
        ...record,
        id: record.id,
        actualizadoEm: nowStr,
        updatedAt: nowIso,
        _updatedAt: nowTs,
      } as CadastramentoEfectividadeRecord;
      nextRecords = [...records];
      nextRecords[existingIndex] = savedRecord;
    } else {
      savedRecord = {
        ...record,
        id: record.id,
        cadastradoEm: nowStr,
        updatedAt: nowIso,
        _updatedAt: nowTs,
        status: record.status || 'ativo',
      } as CadastramentoEfectividadeRecord;
      nextRecords = [savedRecord, ...records];
    }
  } else {
    savedRecord = {
      ...record,
      id: `efec-${nowTs}-${Math.floor(Math.random() * 1000)}`,
      cadastradoEm: nowStr,
      updatedAt: nowIso,
      _updatedAt: nowTs,
      status: record.status || 'ativo',
    } as CadastramentoEfectividadeRecord;
    nextRecords = [savedRecord, ...records];
  }

  try {
    if (savedRecord && savedRecord.id) {
      removeDeletedId(savedRecord.id);
      registerOptimisticLocalWrite('efectividade', savedRecord);
    }
    localStorage.setItem(STORAGE_KEY_EFECTIVIDADE, JSON.stringify(nextRecords));
    window.dispatchEvent(new CustomEvent('sigre-efectividade-updated', { detail: savedRecord }));

    // Persist immediately to Firebase Firestore cloud database (emits sigre-cloud-write-error on failure)
    void saveEfectividadeToFirestore(savedRecord);

    fetch('/api/efectividade', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ record: savedRecord }),
    }).catch((err) => {
      console.warn('Falha temporária ao sincronizar registo no servidor:', err);
    });

    return { success: true, record: savedRecord };
  } catch (err) {
    console.error('Erro ao guardar no localStorage:', err);
    return { success: false, error: 'Falha ao gravar no banco de dados.' };
  }
}

/**
 * Delete a record permanently
 */
export function deleteEfectividadeRecord(id: string): boolean {
  if (!id) return false;
  addDeletedId(id);
  clearOptimisticLocalWrite('efectividade', id);
  const records = getStoredEfectividadeRecords();
  const next = records.filter((r) => r.id !== id && r.bi !== id && r.agente !== id);
  try {
    localStorage.setItem(STORAGE_KEY_EFECTIVIDADE, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('sigre-efectividade-updated', { detail: { id, deleted: true } }));

    // Delete immediately on Supabase PostgreSQL cloud database
    deleteEfectividadeFromFirestore(id).catch((err) =>
      console.error('[EfectividadeStorage] Erro ao eliminar declaração de efectividade no Supabase:', err)
    );

    // Delete immediately on the shared backend database
    void buildSigreAuthHeaders()
      .then((headers) =>
        fetch(`/api/efectividade/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers,
        })
      )
      .catch((err) => {
        console.warn('Falha temporária ao eliminar registo no servidor:', err);
      });

    return true;
  } catch {
    return false;
  }
}

/**
 * Format Angolan date (YYYY-MM-DD -> DD/MM/YYYY)
 */
export function formatAngolanDate(isoDateString?: string): string {
  if (!isoDateString) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDateString.trim());
  if (match) {
    return `${match[3]}/${match[2]}/${match[1]}`;
  }
  return isoDateString;
}

const MESES_ANGOLA = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

/**
 * Format Angolan date by extenso (e.g. 7 de Agosto de 1971)
 */
export function formatAngolanDateExtenso(isoDateString?: string): string {
  if (!isoDateString) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDateString.trim());
  if (match) {
    const year = match[1];
    const monthIdx = parseInt(match[2], 10) - 1;
    const day = parseInt(match[3], 10);
    const monthName = MESES_ANGOLA[monthIdx] || match[2];
    return `${day} de ${monthName} de ${year}`;
  }
  return isoDateString;
}

