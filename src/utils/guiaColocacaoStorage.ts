/**
 * Storage and helper utilities for Guia de Colocação (Serviços SIGRE)
 * República de Angola, Governo Provincial de Malanje, Direcção Municipal de Educação
 */
import {
  saveGuiaColocacaoToFirestore,
  deleteGuiaColocacaoFromFirestore,
  fetchGuiasColocacaoFromFirestore,
  isEntityTombstoned,
  isBannedSchoolOrEntity,
} from './firestoreSync';
import {
  applyLocalWriteShieldToList,
  clearOptimisticLocalWrite,
  registerOptimisticLocalWrite,
} from './supabaseSync';
import { isExpressApiAvailable } from './apiAvailability';

function extractGuiaColocacaoTs(record: any): number {
  if (!record || typeof record !== 'object') return 0;
  const num = Number(record._updatedAt || 0);
  if (Number.isFinite(num) && num > 0) return num;
  const candidates = [record.updatedAt, record.updated_at, record.criado];
  for (const c of candidates) {
    if (!c) continue;
    if (typeof c === 'number' && Number.isFinite(c) && c > 0) return c;
    const parsed = Date.parse(String(c));
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

export type GuiaColocacaoTratamento =
  | 'M'
  | 'F'
  | 'AUX_LIMP_M'
  | 'AUX_LIMP_F'
  | 'AUX_ADM_M'
  | 'AUX_ADM_F'
  | 'TEC_M'
  | 'TEC_F'
  | 'SEC_M'
  | 'SEC_F'
  | 'VIG_M'
  | 'VIG_F'
  | 'OP_M'
  | 'OP_F'
  | 'DIR_M'
  | 'DIR_F'
  | 'FUNC_M'
  | 'FUNC_F';

export interface GuiaColocacaoTratamentoOption {
  value: GuiaColocacaoTratamento;
  label: string;
  bodyText: string;
  funcao: string;
  roleTitle: string;
}

export const GUIA_COLOCACAO_TRATAMENTO_OPTIONS: GuiaColocacaoTratamentoOption[] = [
  {
    value: 'M',
    label: 'Senhor professor',
    bodyText: 'o senhor professor',
    funcao: 'professor',
    roleTitle: 'Professor',
  },
  {
    value: 'F',
    label: 'Senhora professora',
    bodyText: 'a senhora professora',
    funcao: 'professora',
    roleTitle: 'Professora',
  },
  {
    value: 'AUX_LIMP_M',
    label: 'Senhor auxiliar de limpeza',
    bodyText: 'o senhor auxiliar de limpeza',
    funcao: 'auxiliar de limpeza',
    roleTitle: 'Auxiliar de Limpeza',
  },
  {
    value: 'AUX_LIMP_F',
    label: 'Senhora auxiliar de limpeza',
    bodyText: 'a senhora auxiliar de limpeza',
    funcao: 'auxiliar de limpeza',
    roleTitle: 'Auxiliar de Limpeza',
  },
  {
    value: 'AUX_ADM_M',
    label: 'Senhor auxiliar administrativo',
    bodyText: 'o senhor auxiliar administrativo',
    funcao: 'auxiliar administrativo',
    roleTitle: 'Auxiliar Administrativo',
  },
  {
    value: 'AUX_ADM_F',
    label: 'Senhora auxiliar administrativa',
    bodyText: 'a senhora auxiliar administrativa',
    funcao: 'auxiliar administrativa',
    roleTitle: 'Auxiliar Administrativa',
  },
  {
    value: 'TEC_M',
    label: 'Senhor técnico administrativo',
    bodyText: 'o senhor técnico administrativo',
    funcao: 'técnico administrativo',
    roleTitle: 'Técnico Administrativo',
  },
  {
    value: 'TEC_F',
    label: 'Senhora técnica administrativa',
    bodyText: 'a senhora técnica administrativa',
    funcao: 'técnica administrativa',
    roleTitle: 'Técnica Administrativa',
  },
  {
    value: 'SEC_M',
    label: 'Senhor secretário',
    bodyText: 'o senhor secretário',
    funcao: 'secretário',
    roleTitle: 'Secretário',
  },
  {
    value: 'SEC_F',
    label: 'Senhora secretária',
    bodyText: 'a senhora secretária',
    funcao: 'secretária',
    roleTitle: 'Secretária',
  },
  {
    value: 'VIG_M',
    label: 'Senhor vigilante',
    bodyText: 'o senhor vigilante',
    funcao: 'vigilante',
    roleTitle: 'Vigilante',
  },
  {
    value: 'VIG_F',
    label: 'Senhora vigilante',
    bodyText: 'a senhora vigilante',
    funcao: 'vigilante',
    roleTitle: 'Vigilante',
  },
  {
    value: 'OP_M',
    label: 'Senhor operário qualificado',
    bodyText: 'o senhor operário qualificado',
    funcao: 'operário qualificado',
    roleTitle: 'Operário Qualificado',
  },
  {
    value: 'OP_F',
    label: 'Senhora operária qualificada',
    bodyText: 'a senhora operária qualificada',
    funcao: 'operária qualificada',
    roleTitle: 'Operária Qualificada',
  },
  {
    value: 'DIR_M',
    label: 'Senhor director',
    bodyText: 'o senhor director',
    funcao: 'director',
    roleTitle: 'Director',
  },
  {
    value: 'DIR_F',
    label: 'Senhora directora',
    bodyText: 'a senhora directora',
    funcao: 'directora',
    roleTitle: 'Directora',
  },
  {
    value: 'FUNC_M',
    label: 'Senhor funcionário',
    bodyText: 'o senhor funcionário',
    funcao: 'funcionário',
    roleTitle: 'Funcionário',
  },
  {
    value: 'FUNC_F',
    label: 'Senhora funcionária',
    bodyText: 'a senhora funcionária',
    funcao: 'funcionária',
    roleTitle: 'Funcionária',
  },
];

export function resolveGuiaColocacaoTratamento(trat?: string): GuiaColocacaoTratamentoOption {
  const found = GUIA_COLOCACAO_TRATAMENTO_OPTIONS.find((opt) => opt.value === trat);
  return found || GUIA_COLOCACAO_TRATAMENTO_OPTIONS[0];
}

export interface GuiaColocacaoRecord {
  id: string;
  num: string; // Número da guia (opcional, pode ficar em branco na emissão)
  ano: string; // Ano da guia (ex: 2026)
  trat: GuiaColocacaoTratamento;
  nome: string; // Nome completo do agente
  cat: string; // Categoria profissional (ex: P.E.P.E.S.)
  grau: string; // Grau (ex: 13º Grau, Auxiliar 3º Grau)
  agente: string; // Número de agente (apenas algarismos)
  escola: string; // Escola de destino
  local: string; // Local de emissão (ex: Quêssua / Mucari / Caculama)
  data: string; // Data de emissão (YYYY-MM-DD)
  dir: string; // Nome do Director Municipal
  prov: string; // Província (ex: Malanje)
  mun: string; // Município (ex: Quêssua / Mucari)
  criado: string;
}

const STORAGE_KEY = 'sigre_guias_colocacao_records_v1';

const MESES = [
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

export const GRAUS_COLOCACAO_SUGGESTIONS = [
  'Auxiliar 3º Grau',
  '5º Grau',
  '6º Grau',
  '10º Grau',
  '11º Grau',
  '12º Grau',
  '13º Grau',
];

export const ESCOLAS_COLOCACAO_SUGGESTIONS = [
  'Liceu Nº 314 MJE - 4 de Janeiro – Quêssua',
  'Instituto Técnico Agrário do Quêssua-27009 - MJE',
  'Complexo Escolar Católico n.º 166 MJE São Pedro – Quêssua',
  'Complexo Escolar Católico n.º 269 MJE – Lar Nazaré – Quêssua',
  'Complexo Escolar Católico n.º 274 MJE – Nossa Senhora de Guadalupe – Quêssua',
  'Complexo Escolar Católico n.º 282 MJE – Kudyelela – Quêssua',
  'Complexo Escolar Católico n.º 290 MJE – Paz e Amor – Quêssua',
  'Complexo Escolar Católico n.º 293 MJE – São Francisco de Assis – Quêssua',
  'Complexo Escolar Metodista n.º 294 MJE – Missão do Quêssua – Quêssua',
  'Complexo Escolar Metodista Sião n.º 288 MJE – Episcopal Africana – Quêssua',
  'Complexo Escolar Metodista Sião n.º 289 MJE – Monte Sinai – Quêssua',
  'Complexo Escolar Missionário n.º 263 MJE – Bom Deus – Quêssua',
  'Complexo Escolar n.º 285 MJE – Cambondo – Quêssua',
  'Complexo Escolar n.º 291 MJE – Quissol – Quêssua',
  'Complexo Escolar n.º 292 MJE – Samora Machel – Quêssua',
  'Escola Primária Metodista n.º 209 MJE – São Paulo – Quêssua',
  'Escola Primária Metodista Sião n.º 207 MJE – Rei Salomão – Quêssua',
  'Escola Primária Católica n.º 202 MJE – Edith Almeida De Sousa – Quêssua',
  'Escola Primária Católica n.º 208 MJE – Santa Teresinha – Quêssua',
  'Escola Primária Católica n.º 210 MJE – Vila Matilde – Quêssua',
  'Escola Primária IEPA n.º 163 MJE – Rev. Ferreira Francisco – Quêssua',
  'Escola Primária n.º 115 MJE – Cabuabuata – Quêssua',
  'Escola Primária n.º 199 MJE – Campo da Vitória – Quêssua',
  'Escola Primária n.º 200 MJE – Comandante Gika – Quêssua',
  'Escola Primária n.º 201 MJE – Dr. António Agostinho Neto – Quêssua',
  'Escola Primária n.º 203 MJE – Luzia Inglês Van – Quêssua',
  'Escola Primária n.º 204 MJE – Major Kanhangulo – Quêssua',
  'Escola Primária n.º 205 MJE – Quizanga – Quêssua',
  'Escola Primária n.º 206 MJE – Quizanga da Barraca – Quêssua',
  'Escola Primária n.º 125 – Cazeta – Quêssua',
  'Escola Primária nº 9 – 1 de Junho',
  'Escola Primária nº 12 – 28 de Agosto',
  'Escola Primária nº 06 / Comandante Hoje-Ya-Henda',
  'Escola Primária nº 05 / 11 de Novembro',
  'Complexo Escolar Rei Ngola Kiluanje de Mucari nº 15',
];

export function getTodayIsoColocacao(): string {
  const now = new Date();
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function formatColocacaoDateExtenso(v: string): string {
  if (!v) return '';
  const parts = v.split('-');
  if (parts.length < 3) return '';
  const a = parts[0];
  const m = parseInt(parts[1], 10);
  const d = parseInt(parts[2], 10);
  if (!m || m < 1 || m > 12 || !d) return '';
  return `${d} de ${MESES[m - 1]} de ${a}`;
}

export function formatColocacaoDateShort(v: string): string {
  if (!v || v.length < 10) return '';
  const [a, m, d] = v.split('-');
  return `${d}/${m}/${a}`;
}

export function formatCategoriaGrauColocacao(cat: string, grau: string): string {
  const c = (cat || '').trim();
  const g = (grau || '').trim();
  if (!c && !g) return '';
  if (!c) return g;
  if (!g) return c;
  return `${c} ${g}`;
}

export function getStoredGuiaColocacaoRecords(): GuiaColocacaoRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r: any) =>
        r &&
        r.id &&
        r.id !== 'guia-colocacao-default-1' &&
        !isEntityTombstoned('guias_colocacao', r.id) &&
        !isBannedSchoolOrEntity(r)
    );
  } catch {
    return [];
  }
}

export function mergeGuiaColocacaoCloudSnapshot(cloudRecords: any[]): GuiaColocacaoRecord[] {
  const local = getStoredGuiaColocacaoRecords();
  const mergedMap = new Map<string, GuiaColocacaoRecord>();
  local.forEach((r) => {
    if (
      r &&
      r.id &&
      r.id !== 'guia-colocacao-default-1' &&
      !isEntityTombstoned('guias_colocacao', r.id) &&
      !isBannedSchoolOrEntity(r)
    ) {
      mergedMap.set(r.id, r);
    }
  });
  (Array.isArray(cloudRecords) ? cloudRecords : []).forEach((r: GuiaColocacaoRecord) => {
    if (
      r &&
      r.id &&
      r.id !== 'guia-colocacao-default-1' &&
      !isEntityTombstoned('guias_colocacao', r.id) &&
      !isBannedSchoolOrEntity(r)
    ) {
      const existing = mergedMap.get(r.id);
      if (existing) {
        const existingTs = extractGuiaColocacaoTs(existing);
        const incomingTs = extractGuiaColocacaoTs(r);
        if (existingTs > 0 && (incomingTs === 0 || existingTs > incomingTs)) {
          return;
        }
      }
      mergedMap.set(r.id, existing ? { ...existing, ...r } : r);
    }
  });
  const merged = applyLocalWriteShieldToList(
    'guias_colocacao',
    Array.from(mergedMap.values())
  ).filter(
    (r) =>
      r &&
      r.id &&
      r.id !== 'guia-colocacao-default-1' &&
      !isEntityTombstoned('guias_colocacao', r.id) &&
      !isBannedSchoolOrEntity(r)
  );
  if (typeof window !== 'undefined') {
    const prevRaw = localStorage.getItem(STORAGE_KEY);
    const nextRaw = JSON.stringify(merged);
    if (prevRaw !== nextRaw) {
      localStorage.setItem(STORAGE_KEY, nextRaw);
    }
  }
  return merged;
}

export async function syncGuiaColocacaoFromServer(): Promise<GuiaColocacaoRecord[]> {
  if (typeof window === 'undefined') return [];
  const local = getStoredGuiaColocacaoRecords();

  // 1. Primary source of truth: Supabase PostgreSQL
  try {
    const cloudRecords = await fetchGuiasColocacaoFromFirestore(200);
    if (Array.isArray(cloudRecords) && cloudRecords.length > 0) {
      const merged = mergeGuiaColocacaoCloudSnapshot(cloudRecords);
      window.dispatchEvent(new CustomEvent('sigre-guia-colocacao-updated'));
      return merged;
    }
  } catch (cloudErr) {
    console.error('[GuiaColocacaoStorage] Falha ao ler Supabase:', cloudErr);
  }

  // 2. Non-destructive Express fallback via GET /api/network/state
  if (!isExpressApiAvailable()) {
    return local;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort('sync-timeout'), 12000);
  try {
    const res = await fetch('/api/network/state?collections=guiasColocacao', {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) return local;
    const data = await res.json();
    if (Array.isArray(data.guiasColocacao) && data.guiasColocacao.length > 0) {
      const merged = mergeGuiaColocacaoCloudSnapshot(data.guiasColocacao);
      window.dispatchEvent(new CustomEvent('sigre-guia-colocacao-updated'));
      return merged;
    }
  } catch (err: any) {
    const isAbort = err?.name === 'AbortError' || String(err).includes('sync-timeout');
    if (isAbort) {
      console.warn('[GuiaColocacaoStorage] Sincronização com servidor local expirou; a usar dados da nuvem/cache.');
    } else {
      console.warn('[GuiaColocacaoStorage] Aviso ao sincronizar com servidor local:', err);
    }
  } finally {
    clearTimeout(timeoutId);
  }
  return local;
}

export function saveGuiaColocacaoRecord(
  record: Omit<GuiaColocacaoRecord, 'id' | 'criado'> & { id?: string }
): {
  success: boolean;
  record: GuiaColocacaoRecord;
} {
  const existing = getStoredGuiaColocacaoRecords();
  const nowTs = Date.now();
  const nowIso = new Date(nowTs).toISOString();

  const targetId =
    record.id || `guia-colocacao-${nowTs}-${Math.floor(100 + Math.random() * 900)}`;

  const previousRecord = record.id ? existing.find((r) => r.id === record.id) : undefined;
  const finalRecord: GuiaColocacaoRecord = {
    ...(previousRecord || {}),
    ...record,
    id: targetId,
    criado: previousRecord?.criado || nowIso,
    updatedAt: nowIso,
    _updatedAt: nowTs,
  } as GuiaColocacaoRecord;

  const filtered = existing.filter((r) => r.id !== targetId);
  const updated = [finalRecord, ...filtered];

  try {
    registerOptimisticLocalWrite('guias_colocacao', finalRecord);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    saveGuiaColocacaoToFirestore(finalRecord).catch((err) =>
      console.error('[GuiaColocacaoStorage] Erro ao gravar no Firestore:', err)
    );
    if (isExpressApiAvailable()) {
      fetch('/api/network/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guiasColocacao: updated }),
      }).catch((err) => console.error('[GuiaColocacaoStorage] Erro ao sincronizar gravação:', err));
    }
    window.dispatchEvent(new CustomEvent('sigre-guia-colocacao-updated', { detail: finalRecord }));
  } catch (err) {
    console.error('[GuiaColocacaoStorage] Erro ao guardar localmente:', err);
  }

  return { success: true, record: finalRecord };
}

export function deleteGuiaColocacaoRecord(id: string): boolean {
  const existing = getStoredGuiaColocacaoRecords();
  const filtered = existing.filter((r) => r.id !== id);
  clearOptimisticLocalWrite('guias_colocacao', id);
  try {
    deleteGuiaColocacaoFromFirestore(id).catch((err) =>
      console.error('[GuiaColocacaoStorage] Erro ao eliminar no Firestore:', err)
    );
    localStorage.setItem(STORAGE_KEY, JSON.stringify(filtered));
    if (isExpressApiAvailable()) {
      fetch('/api/network/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guiasColocacao: filtered }),
      }).catch((err) => console.error('[GuiaColocacaoStorage] Erro ao sincronizar eliminação:', err));
    }
    window.dispatchEvent(new CustomEvent('sigre-guia-colocacao-updated'));
    return true;
  } catch (err) {
    console.error('[GuiaColocacaoStorage] Erro ao eliminar registo:', err);
    return false;
  }
}

export function findDuplicateGuiaColocacao(
  agente: string,
  escola: string,
  data: string,
  num?: string,
  ano?: string,
  excludeId?: string
): { isDuplicate: boolean; reason?: 'agente_escola_data' | 'guia'; duplicateRecord?: GuiaColocacaoRecord } {
  const records = getStoredGuiaColocacaoRecords();
  const cleanAgente = (agente || '').trim().toLowerCase();
  const cleanEscola = (escola || '').trim().toLowerCase();
  const cleanData = (data || '').trim();
  const cleanNum = (num || '').trim().toLowerCase();
  const cleanAno = (ano || '').trim().toLowerCase();

  const cleanExcludeId = (excludeId || '').trim().toLowerCase();

  for (const r of records) {
    if (cleanExcludeId && (r.id || '').trim().toLowerCase() === cleanExcludeId) continue;
    if (
      cleanNum &&
      cleanAno &&
      r.num.trim().toLowerCase() === cleanNum &&
      r.ano.trim().toLowerCase() === cleanAno
    ) {
      return { isDuplicate: true, reason: 'guia', duplicateRecord: r };
    }
    if (
      cleanAgente &&
      cleanEscola &&
      cleanData &&
      r.agente.trim().toLowerCase() === cleanAgente &&
      r.escola.trim().toLowerCase() === cleanEscola &&
      r.data.trim() === cleanData
    ) {
      return { isDuplicate: true, reason: 'agente_escola_data', duplicateRecord: r };
    }
  }

  return { isDuplicate: false };
}
