import type { UserAccount } from '../types';
import {
  fetchCadastroDocenteFromFirestore,
  isEntityTombstoned,
  isBannedSchoolOrEntity,
} from './firestoreSync';
import { isExpressApiAvailable } from './apiAvailability';

export type VagaDocenteStatusFluxo =
  | 'Aguardando Direção da Escola'
  | 'Encaminhado à Direção Municipal'
  | 'Parecer Favorável'
  | 'Parecer Não Favorável';

export interface CadastroDocenteVagaRecord {
  id: string;
  criado: string;
  trat: 'Senhor' | 'Senhora';
  nome: string;
  agente: string;
  grau: string;
  cat: string;
  instAct: string;
  munAct: string;
  munDest: string;
  escola: string;
  interesse: boolean;
  motivo: string;
  proxRes: boolean;
  motivoDet: string;
  parecer: 'Favorável' | 'Não favorável' | 'Desfavorável' | 'Pendente';
  dataParecer: string;
  localParecer: string;
  director: string;
  destinatarioPrep?: 'À' | 'Ao';
  destinatario?: string;
  destinatarioLocal?: string;
  notaNumero?: string;
  notaSufixo?: string;
  assunto?: string;
  saudacao?: string;
  cargoDirector?: string;
  rodapeEndereco?: string;
  rodapeEmail?: string;
  statusFluxo?: VagaDocenteStatusFluxo;
  disciplina?: string;
  tipoSolicitacao?: string;
  justificativaParecer?: string;
  solicitadoPorId?: string;
  solicitadoPorEmail?: string;
  solicitadoPorNome?: string;
  solicitadoEm?: string;
  encaminhadoPorNome?: string;
  encaminhadoPorEscola?: string;
  encaminhadoEm?: string;
  avaliadoEm?: string;
}

export const CADASTRO_DOCENTE_STORAGE_KEY = 'cadastro-docente-registos';

export function formatDateTimePt(isoOrDate?: string): string {
  if (!isoOrDate) return 'Agora';
  try {
    const d = new Date(isoOrDate);
    if (isNaN(d.getTime())) return isoOrDate;
    return d.toLocaleDateString('pt-PT', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  } catch {
    return isoOrDate;
  }
}

let _vagaRawSnap: string | null = null;
let _vagaTombSnap: string | null = null;
let _vagaCachedList: CadastroDocenteVagaRecord[] = [];

export function loadVagaDocenteRecords(): CadastroDocenteVagaRecord[] {
  try {
    const raw = localStorage.getItem(CADASTRO_DOCENTE_STORAGE_KEY);
    if (!raw) {
      _vagaRawSnap = null;
      _vagaTombSnap = null;
      _vagaCachedList = [];
      return [];
    }
    const tombRaw = localStorage.getItem('sigre_deleted_entities_tombstones_v1');
    if (raw === _vagaRawSnap && tombRaw === _vagaTombSnap) {
      return [..._vagaCachedList];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const filtered = parsed.filter(
      (r: any) =>
        r &&
        r.id &&
        !isEntityTombstoned('cadastro_docente', String(r.id)) &&
        !isBannedSchoolOrEntity(r)
    );
    _vagaRawSnap = raw;
    _vagaTombSnap = tombRaw;
    _vagaCachedList = filtered;
    return [...filtered];
  } catch {
    return [];
  }
}

export function recordBelongsToProfessor(
  record: CadastroDocenteVagaRecord,
  user?: UserAccount | null
): boolean {
  if (!user) return false;
  if (record.solicitadoPorId && user.id && record.solicitadoPorId === user.id) return true;
  if (
    record.solicitadoPorEmail &&
    user.email &&
    record.solicitadoPorEmail.trim().toLowerCase() === user.email.trim().toLowerCase()
  ) {
    return true;
  }
  const fullName = `${user.firstName || ''} ${user.lastName || ''}`.trim().toLowerCase();
  if (fullName && record.nome?.trim().toLowerCase() === fullName) return true;
  return false;
}

export function recordBelongsToDirectorSchool(
  record: CadastroDocenteVagaRecord,
  user?: UserAccount | null
): boolean {
  if (!user || !user.schoolName) return false;
  const userSchool = user.schoolName.trim().toLowerCase();
  const targetSchool = (record.escola || '').trim().toLowerCase();
  const originSchool = (record.instAct || '').trim().toLowerCase();
  return (
    Boolean(userSchool) &&
    (targetSchool.includes(userSchool) ||
      userSchool.includes(targetSchool) ||
      originSchool.includes(userSchool) ||
      userSchool.includes(originSchool))
  );
}

export function mergeCadastroDocenteCloudSnapshot(
  cloudRecords: any[]
): CadastroDocenteVagaRecord[] {
  const local = loadVagaDocenteRecords();
  const mergedMap = new Map<string, CadastroDocenteVagaRecord>();
  local.forEach((r) => {
    if (r && r.id && !isEntityTombstoned('cadastro_docente', r.id) && !isBannedSchoolOrEntity(r)) {
      mergedMap.set(r.id, r);
    }
  });
  (Array.isArray(cloudRecords) ? cloudRecords : []).forEach((r: CadastroDocenteVagaRecord) => {
    if (r && r.id && !isEntityTombstoned('cadastro_docente', r.id) && !isBannedSchoolOrEntity(r)) {
      mergedMap.set(r.id, r);
    }
  });
  const merged = Array.from(mergedMap.values());
  if (typeof window !== 'undefined') {
    const prevRaw = localStorage.getItem(CADASTRO_DOCENTE_STORAGE_KEY);
    const nextRaw = JSON.stringify(merged);
    if (prevRaw !== nextRaw) {
      localStorage.setItem(CADASTRO_DOCENTE_STORAGE_KEY, nextRaw);
    }
  }
  return merged;
}

let vagasInFlightPromise: Promise<CadastroDocenteVagaRecord[]> | null = null;
let lastVagasSyncCompletedAt = 0;
const VAGAS_SYNC_COOLDOWN_MS = 45_000;

export async function syncVagasDocentesFromFirestore(
  options?: { force?: boolean }
): Promise<CadastroDocenteVagaRecord[]> {
  if (typeof window === 'undefined') return [];
  const local = loadVagaDocenteRecords();

  if (vagasInFlightPromise) {
    return vagasInFlightPromise;
  }
  if (!options?.force && lastVagasSyncCompletedAt > 0 && Date.now() - lastVagasSyncCompletedAt < VAGAS_SYNC_COOLDOWN_MS) {
    return local;
  }

  vagasInFlightPromise = (async () => {
    try {
      const cloudRecords = await fetchCadastroDocenteFromFirestore(100);
      if (Array.isArray(cloudRecords) && cloudRecords.length > 0) {
        const merged = mergeCadastroDocenteCloudSnapshot(cloudRecords);
        lastVagasSyncCompletedAt = Date.now();
        window.dispatchEvent(new CustomEvent('sigre-cadastro-docente-updated'));
        window.dispatchEvent(new CustomEvent('sigre-vagas-docentes-updated'));
        return merged;
      }
      lastVagasSyncCompletedAt = Date.now();
    } catch (err) {
      console.error('[VagaDocenteStorage] Falha ao ler Supabase:', err);
    }

    if (!isExpressApiAvailable()) {
      return local;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort('sync-timeout'), 12000);
    try {
      const res = await fetch('/api/network/state?collections=cadastroDocente', {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!res.ok) return local;
      const data = await res.json();
      if (Array.isArray(data.cadastroDocente) && data.cadastroDocente.length > 0) {
        const merged = mergeCadastroDocenteCloudSnapshot(data.cadastroDocente);
        lastVagasSyncCompletedAt = Date.now();
        window.dispatchEvent(new CustomEvent('sigre-cadastro-docente-updated'));
        window.dispatchEvent(new CustomEvent('sigre-vagas-docentes-updated'));
        return merged;
      }
    } catch (err: any) {
      console.warn('[VagaDocenteStorage] Sincronização adiada (usando dados locais):', err?.message || err);
    } finally {
      clearTimeout(timeoutId);
    }
    return local;
  })().finally(() => {
    vagasInFlightPromise = null;
  });

  return vagasInFlightPromise;
}
