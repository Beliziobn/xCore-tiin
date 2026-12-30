/**
 * Registo Central de Assinaturas Digitais do SIGRE (APENAS assinatura — sem carimbos).
 * Fonte única de verdade para:
 *  - Persistência segura por utilizador (localStorage vault + eventos reactivos)
 *  - Mapa oficial de onde cada perfil vê a sua assinatura reflectida
 *  - Resolução automática para todos os geradores de PDF e pré-visualizações A4
 */
import type { UserAccount } from '../types';
import { isSafeSignatureDataUrl } from './inkProcessing';

export type SignatureProfileScope =
  | 'admin'
  | 'diretor'
  | 'subdiretor'
  | 'secretario'
  | 'professor';

export interface StoredSignatureRecord {
  key: string;
  email?: string;
  userId?: string;
  name?: string;
  role: string;
  schoolRole?: string;
  adminRole?: string;
  schoolName?: string;
  schoolId?: string;
  signatureDataUrl: string;
  autoApplySignatureOnPdf: boolean;
  updatedAt: string;
}

export interface ResolvedSignatureResult {
  dataUrl?: string;
  autoApply: boolean;
  shouldRender: boolean;
  signerName?: string;
  source: 'user' | 'vault' | 'profile' | 'none';
}

export interface SignatureReflectionTarget {
  id: string;
  label: string;
  format: 'PDF' | 'A4 + PDF';
  roleNote: string;
}

export const SIGNATURE_VAULT_STORAGE_KEY = 'sigre_signature_vault_v1';
export const SIGNATURE_UPDATED_EVENT = 'sigre-signature-updated';

/**
 * Mapa oficial e transparente de todos os documentos onde cada perfil
 * tem a sua assinatura digital aplicada automaticamente.
 */
export const SIGNATURE_REFLECTION_MAP: Record<SignatureProfileScope, SignatureReflectionTarget[]> = {
  admin: [
    {
      id: 'decl-efectividade',
      label: 'Declaração de Efectividade',
      format: 'A4 + PDF',
      roleNote: 'O Director Municipal',
    },
    {
      id: 'decl-servico',
      label: 'Declaração de Serviço',
      format: 'A4 + PDF',
      roleNote: 'O Director Municipal',
    },
    {
      id: 'guia-ferias',
      label: 'Guia de Férias',
      format: 'A4 + PDF',
      roleNote: 'O Director Municipal',
    },
    {
      id: 'guia-colocacao',
      label: 'Guia de Colocação',
      format: 'A4 + PDF',
      roleNote: 'O Director Municipal',
    },
    {
      id: 'pedido-vaga',
      label: 'Parecer de Pedido de Vaga Docente',
      format: 'A4 + PDF',
      roleNote: 'Despacho da Direcção Municipal',
    },
    {
      id: 'mapa-faltas-dmeq',
      label: 'Relatório / Mapa de Faltas (Homologação DMEQ)',
      format: 'PDF',
      roleNote: 'Direcção Municipal da Educação',
    },
  ],
  diretor: [
    {
      id: 'sec-docs',
      label: 'Secretaria Escolar (6 documentos oficiais)',
      format: 'A4 + PDF',
      roleNote: 'O(A) Director(a) da Escola',
    },
    {
      id: 'pauta-final',
      label: 'Mini-Pautas Consolidadas & Pauta Final',
      format: 'PDF',
      roleNote: 'O(A) Director(a) da Escola',
    },
    {
      id: 'boletim-notas',
      label: 'Boletim Individual de Notas',
      format: 'PDF',
      roleNote: 'O(A) Director(a) da Escola',
    },
    {
      id: 'servicos-rapidos-escola',
      label: 'Guia de Transferência & Boletim (Serviços Rápidos)',
      format: 'A4 + PDF',
      roleNote: 'O Director da Escola',
    },
    {
      id: 'mapa-faltas-escola',
      label: 'Relatório de Faltas da Unidade Escolar',
      format: 'PDF',
      roleNote: 'Direcção da Escola',
    },
  ],
  subdiretor: [
    {
      id: 'pauta-sub',
      label: 'Mini-Pautas & Pauta Final',
      format: 'PDF',
      roleNote: 'O(A) Subdirector(a) Pedagógico(a)',
    },
    {
      id: 'lista-az-sub',
      label: 'Lista Oficial de Alunos (Ordem A–Z)',
      format: 'PDF',
      roleNote: 'O(A) Subdirector(a) Pedagógico(a)',
    },
    {
      id: 'sec-docs-sub',
      label: 'Documentos da Secretaria Escolar (quando titular)',
      format: 'A4 + PDF',
      roleNote: 'Direcção da Escola',
    },
  ],
  secretario: [
    {
      id: 'sec-docs-sec',
      label: 'Secretaria Escolar (Declaração, Boletim, Certificado, Transferência, Histórico, Convocatória)',
      format: 'A4 + PDF',
      roleNote: 'O(A) Secretário(a) Escolar',
    },
  ],
  professor: [
    {
      id: 'mini-pautas-prof',
      label: 'Mini-Pautas Trimestrais (Disciplina)',
      format: 'PDF',
      roleNote: 'O(A) Professor(a)',
    },
    {
      id: 'boletim-prof',
      label: 'Boletim Individual de Notas',
      format: 'PDF',
      roleNote: 'O(A) Professor(a) Titular',
    },
    {
      id: 'lista-az-prof',
      label: 'Lista Oficial de Alunos da Turma (Ordem A–Z)',
      format: 'PDF',
      roleNote: 'O(A) Professor(a) da Turma',
    },
  ],
};

export function resolveSignatureProfileScope(
  user?: Pick<UserAccount, 'role' | 'schoolRole'> | null
): SignatureProfileScope {
  if (!user) return 'professor';
  if (user.role === 'admin') return 'admin';
  if (user.role === 'diretor') {
    if (user.schoolRole === 'secretario_escolar') return 'secretario';
    if (
      user.schoolRole === 'subdiretor_pedagogico' ||
      user.schoolRole === 'subdiretor_administrativo' ||
      user.schoolRole === 'coordenador_pedagogico'
    ) {
      return 'subdiretor';
    }
    return 'diretor';
  }
  return 'professor';
}

function norm(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function readVault(): Record<string, StoredSignatureRecord> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(SIGNATURE_VAULT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, StoredSignatureRecord>;
  } catch {
    return {};
  }
}

function writeVault(vault: Record<string, StoredSignatureRecord>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(SIGNATURE_VAULT_STORAGE_KEY, JSON.stringify(vault));
  } catch {
    // quota safe: falha silenciosa sem travar UI
  }
}

function buildRecordKey(user?: Partial<UserAccount> | null): string {
  const email = norm(user?.email);
  if (email) return `email:${email}`;
  const id = String(user?.id || '').trim().toLowerCase();
  if (id) return `id:${id}`;
  const role = norm(user?.role || 'user');
  const school = norm(user?.schoolName || 'global');
  return `role:${role}:${school}`;
}

export function emitSignatureUpdated(detail?: Partial<StoredSignatureRecord>): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  try {
    window.dispatchEvent(new CustomEvent(SIGNATURE_UPDATED_EVENT, { detail }));
  } catch {}
}

/**
 * Grava a assinatura pessoal no cofre local leve (`sigre_signature_vault_v1`)
 * e notifica instantaneamente todas as pré-visualizações e geradores abertos.
 */
export function savePersonalSignatureRecord(
  user: Partial<UserAccount> | null | undefined,
  payload: { signatureDataUrl?: string; autoApplySignatureOnPdf: boolean }
): StoredSignatureRecord {
  const safeUrl =
    payload.signatureDataUrl && isSafeSignatureDataUrl(payload.signatureDataUrl)
      ? payload.signatureDataUrl
      : '';
  const key = buildRecordKey(user);
  const fullName = `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.fullName || '';

  const record: StoredSignatureRecord = {
    key,
    email: user?.email ? String(user.email).trim().toLowerCase() : undefined,
    userId: user?.id ? String(user.id).trim() : undefined,
    name: fullName || undefined,
    role: String(user?.role || 'professor').toLowerCase(),
    schoolRole: user?.schoolRole ? String(user.schoolRole).toLowerCase() : undefined,
    adminRole: user?.adminRole || user?.adminStaffRole || undefined,
    schoolName: user?.schoolName ? String(user.schoolName).trim() : undefined,
    schoolId: user?.schoolId ? String(user.schoolId).trim() : undefined,
    signatureDataUrl: safeUrl,
    autoApplySignatureOnPdf: payload.autoApplySignatureOnPdf !== false,
    updatedAt: new Date().toISOString(),
  };

  const vault = readVault();
  vault[key] = record;
  writeVault(vault);
  emitSignatureUpdated(record);
  return record;
}

function toResult(
  dataUrl: string | undefined,
  autoApply: boolean,
  source: ResolvedSignatureResult['source'],
  signerName?: string
): ResolvedSignatureResult {
  const cleanUrl = dataUrl && isSafeSignatureDataUrl(dataUrl) ? dataUrl : undefined;
  return {
    dataUrl: cleanUrl,
    autoApply,
    shouldRender: Boolean(cleanUrl && autoApply),
    signerName,
    source,
  };
}

function readActiveLocalUser(): Partial<UserAccount> | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem('ucore_active_user');
    return raw ? (JSON.parse(raw) as Partial<UserAccount>) : null;
  } catch {
    return null;
  }
}

function readDirectorProfileLocal(): {
  name?: string;
  schoolName?: string;
  signatureDataUrl?: string;
  autoApplySignatureOnPdf?: boolean;
} | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem('ucore_director_profile');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function resolveSignatureForUser(
  user?: Partial<UserAccount> | null
): ResolvedSignatureResult {
  if (!user) {
    return { autoApply: true, shouldRender: false, source: 'none' };
  }
  const vault = readVault();
  const key = buildRecordKey(user);
  const byKey = vault[key];
  const byId = user.id
    ? Object.values(vault).find((r) => r.userId && r.userId === String(user.id).trim())
    : undefined;
  const vaultRec = byKey || byId;

  if (user.signatureDataUrl !== undefined || user.autoApplySignatureOnPdf !== undefined) {
    const autoApply =
      user.autoApplySignatureOnPdf !== undefined
        ? user.autoApplySignatureOnPdf !== false
        : vaultRec
          ? vaultRec.autoApplySignatureOnPdf !== false
          : true;
    const url = user.signatureDataUrl || vaultRec?.signatureDataUrl;
    if (url && isSafeSignatureDataUrl(url)) {
      return toResult(
        url,
        autoApply,
        user.signatureDataUrl ? 'user' : 'vault',
        `${user.firstName || ''} ${user.lastName || ''}`.trim() || vaultRec?.name
      );
    }
    return { autoApply, shouldRender: false, source: 'none' };
  }

  if (vaultRec) {
    return toResult(
      vaultRec.signatureDataUrl,
      vaultRec.autoApplySignatureOnPdf !== false,
      'vault',
      vaultRec.name
    );
  }

  return { autoApply: true, shouldRender: false, source: 'none' };
}

/**
 * Resolve a assinatura do Director Municipal (DMEQ) para Declarações, Guias e Despachos.
 */
export function resolveMunicipalDirectorSignature(): ResolvedSignatureResult {
  const activeUser = readActiveLocalUser();
  if (activeUser?.role === 'admin') {
    const fromActive = resolveSignatureForUser(activeUser);
    if (fromActive.dataUrl || !fromActive.autoApply) return fromActive;
  }

  const vault = Object.values(readVault()).sort((a, b) =>
    String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
  );
  const municipalRec =
    vault.find(
      (r) =>
        r.role === 'admin' &&
        (r.adminRole === 'diretor_municipal' ||
          r.adminRole === 'admin_sistema' ||
          r.email === 'dmedoquessua@gmail.com')
    ) || vault.find((r) => r.role === 'admin');

  if (municipalRec) {
    return toResult(
      municipalRec.signatureDataUrl,
      municipalRec.autoApplySignatureOnPdf !== false,
      'vault',
      municipalRec.name
    );
  }

  return { autoApply: true, shouldRender: false, source: 'none' };
}

function schoolMatches(a?: string, b?: string): boolean {
  const na = norm(a);
  const nb = norm(b);
  if (!na || !nb) return false;
  return na === nb || na.includes(nb) || nb.includes(na);
}

/**
 * Resolve a assinatura do Director(a) da Escola para Pautas, Boletins, Secretaria e Transferências.
 */
export function resolveSchoolDirectorSignature(
  schoolName?: string,
  schoolId?: string
): ResolvedSignatureResult {
  const activeUser = readActiveLocalUser();
  if (
    activeUser?.role === 'diretor' &&
    (!activeUser.schoolRole || activeUser.schoolRole === 'diretor_geral') &&
    ((schoolId && activeUser.schoolId === schoolId) ||
      !schoolName ||
      schoolMatches(activeUser.schoolName, schoolName))
  ) {
    const fromActive = resolveSignatureForUser(activeUser);
    if (fromActive.dataUrl || !fromActive.autoApply) return fromActive;
  }

  const vault = Object.values(readVault()).sort((a, b) =>
    String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
  );
  const matched = vault.find(
    (r) =>
      r.role === 'diretor' &&
      (!r.schoolRole || r.schoolRole === 'diretor_geral') &&
      ((schoolId && r.schoolId === schoolId) ||
        (schoolName && schoolMatches(r.schoolName, schoolName)))
  );
  if (matched) {
    return toResult(
      matched.signatureDataUrl,
      matched.autoApplySignatureOnPdf !== false,
      'vault',
      matched.name
    );
  }

  const dirProfile = readDirectorProfileLocal();
  if (
    dirProfile &&
    (dirProfile.signatureDataUrl || dirProfile.autoApplySignatureOnPdf === false) &&
    (!schoolName || schoolMatches(dirProfile.schoolName, schoolName))
  ) {
    return toResult(
      dirProfile.signatureDataUrl,
      dirProfile.autoApplySignatureOnPdf !== false,
      'profile',
      dirProfile.name
    );
  }

  return { autoApply: true, shouldRender: false, source: 'none' };
}

/**
 * Resolve a assinatura do Subdirector(a) Pedagógico(a) / Administrativo(a).
 */
export function resolveSchoolSubdirectorSignature(
  schoolName?: string,
  schoolId?: string
): ResolvedSignatureResult {
  const activeUser = readActiveLocalUser();
  if (
    activeUser?.role === 'diretor' &&
    (activeUser.schoolRole === 'subdiretor_pedagogico' ||
      activeUser.schoolRole === 'subdiretor_administrativo' ||
      activeUser.schoolRole === 'coordenador_pedagogico') &&
    ((schoolId && activeUser.schoolId === schoolId) ||
      !schoolName ||
      schoolMatches(activeUser.schoolName, schoolName))
  ) {
    const fromActive = resolveSignatureForUser(activeUser);
    if (fromActive.dataUrl || !fromActive.autoApply) return fromActive;
  }

  const vault = Object.values(readVault()).sort((a, b) =>
    String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
  );
  const matched = vault.find(
    (r) =>
      r.role === 'diretor' &&
      (r.schoolRole === 'subdiretor_pedagogico' ||
        r.schoolRole === 'subdiretor_administrativo' ||
        r.schoolRole === 'coordenador_pedagogico') &&
      ((schoolId && r.schoolId === schoolId) ||
        (schoolName && schoolMatches(r.schoolName, schoolName)))
  );
  if (matched) {
    return toResult(
      matched.signatureDataUrl,
      matched.autoApplySignatureOnPdf !== false,
      'vault',
      matched.name
    );
  }

  return { autoApply: true, shouldRender: false, source: 'none' };
}

/**
 * Resolve a assinatura do Secretário(a) Escolar.
 */
export function resolveSchoolSecretarySignature(
  schoolName?: string,
  schoolId?: string
): ResolvedSignatureResult {
  const activeUser = readActiveLocalUser();
  if (
    activeUser?.schoolRole === 'secretario_escolar' &&
    ((schoolId && activeUser.schoolId === schoolId) ||
      !schoolName ||
      schoolMatches(activeUser.schoolName, schoolName))
  ) {
    const fromActive = resolveSignatureForUser(activeUser);
    if (fromActive.dataUrl || !fromActive.autoApply) return fromActive;
  }

  const vault = Object.values(readVault()).sort((a, b) =>
    String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
  );
  const matched = vault.find(
    (r) =>
      r.schoolRole === 'secretario_escolar' &&
      ((schoolId && r.schoolId === schoolId) ||
        (schoolName && schoolMatches(r.schoolName, schoolName)))
  );
  if (matched) {
    return toResult(
      matched.signatureDataUrl,
      matched.autoApplySignatureOnPdf !== false,
      'vault',
      matched.name
    );
  }

  return { autoApply: true, shouldRender: false, source: 'none' };
}

/**
 * Resolve a assinatura de um Professor(a) para Mini-Pautas, Boletins e Listas A–Z.
 */
export function resolveTeacherSignature(params: {
  name?: string;
  email?: string;
  userId?: string;
  schoolName?: string;
}): ResolvedSignatureResult {
  const activeUser = readActiveLocalUser();
  if (activeUser?.role === 'professor') {
    const matchesActive =
      (params.email && norm(activeUser.email) === norm(params.email)) ||
      (params.userId && activeUser.id === params.userId) ||
      (params.name &&
        norm(`${activeUser.firstName || ''} ${activeUser.lastName || ''}`) === norm(params.name));
    if (matchesActive) {
      const fromActive = resolveSignatureForUser(activeUser);
      if (fromActive.dataUrl || !fromActive.autoApply) return fromActive;
    }
  }

  const vault = Object.values(readVault()).sort((a, b) =>
    String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
  );
  const matched = vault.find((r) => {
    if (r.role !== 'professor') return false;
    if (params.email && r.email && norm(r.email) === norm(params.email)) return true;
    if (params.userId && r.userId && r.userId === params.userId) return true;
    if (params.name && r.name && norm(r.name) === norm(params.name)) return true;
    return false;
  });

  if (matched) {
    return toResult(
      matched.signatureDataUrl,
      matched.autoApplySignatureOnPdf !== false,
      'vault',
      matched.name
    );
  }

  return { autoApply: true, shouldRender: false, source: 'none' };
}

/**
 * Helper universal para desenhar uma assinatura digital em qualquer documento jsPDF
 * com proporção preservada e alinhada pela base logo acima da linha de assinatura.
 */
export function drawSignatureInPdf(
  doc: any,
  dataUrl: string | undefined,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number
): boolean {
  if (!dataUrl || !isSafeSignatureDataUrl(dataUrl)) return false;
  try {
    const props = doc.getImageProperties(dataUrl);
    const iw = props?.width || 1;
    const ih = props?.height || 1;
    const scale = Math.min(boxW / iw, boxH / ih);
    const drawW = iw * scale;
    const drawH = ih * scale;
    const drawX = boxX + (boxW - drawW) / 2;
    const drawY = boxY + (boxH - drawH);
    const fmt =
      dataUrl.includes('image/jpeg') || dataUrl.includes('image/jpg') ? 'JPEG' : 'PNG';
    doc.addImage(dataUrl, fmt, drawX, drawY, drawW, drawH);
    return true;
  } catch {
    return false;
  }
}
