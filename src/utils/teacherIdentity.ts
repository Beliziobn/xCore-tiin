import type { TeacherAuditLog, TeacherProfileStatus, TeacherRegistrationData, TeacherTurmaAssignment } from '../types';

export type TeacherMergeMode = 'director_update' | 'account_link' | 'teacher_self_update';

export type TeacherIdentityMatchReason = 'id' | 'userId' | 'bi' | 'numeroAgente' | 'email';

export interface TeacherIdentityKeys {
  id: string;
  userId: string;
  bi: string;
  numeroAgente: string;
  email: string;
}

export interface TeacherCompletenessField {
  key: string;
  label: string;
  required: boolean;
}

export interface TeacherCompletenessResult {
  status: TeacherProfileStatus;
  percent: number;
  filledCount: number;
  totalCount: number;
  missingFields: TeacherCompletenessField[];
}

export interface TeacherMatchResult<T = any> {
  match: T;
  index: number;
  matchedBy: TeacherIdentityMatchReason;
}

export interface DuplicateTeacherGroup<T = any> {
  keyType: Exclude<TeacherIdentityMatchReason, 'id' | 'userId'>;
  keyValue: string;
  records: T[];
}

const INVALID_BI_TOKENS = new Set([
  '',
  'SEMDOCUMENTO',
  'SEMBI',
  'NA',
  'NAOAPLICAVEL',
  'PENDENTE',
  'DESCONHECIDO',
  'ADEFINIR',
  '00000',
]);

const INVALID_AGENT_TOKENS = new Set([
  '',
  'NA',
  'SN',
  'SEMNUMERO',
  'PENDENTE',
  'DESCONHECIDO',
  'ADEFINIR',
  '0',
  '00',
  '000',
]);

const INSTITUTIONAL_PLACEHOLDER_EMAIL_PATTERNS = [
  /@ucore\.edu\.ao$/i,
  /@sigre\.med\.gov\.ao$/i,
  /\.local$/i,
  /^sem[-_.]?email@/i,
];

function stripAppPrefix(id: string): string {
  return String(id || '')
    .trim()
    .replace(/^(app-professor-|app-teacher-|app-diretor-|app-director-|app-|tch-|doc-)/i, '');
}

/**
 * Normalizes an Angolan BI / NIF string for canonical matching.
 * Returns empty string for placeholders or values shorter than 5 chars.
 */
export function normalizeBiKey(raw?: unknown): string {
  const cleaned = String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[\s\-./\\]+/g, '')
    .trim();
  if (!cleaned || cleaned.length < 5 || INVALID_BI_TOKENS.has(cleaned)) return '';
  return cleaned;
}

/**
 * Normalizes a teacher agent number (número de agente / mecanográfico).
 * Returns empty string for placeholders or values shorter than 3 chars.
 */
export function normalizeAgentNumberKey(raw?: unknown): string {
  const cleaned = String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[\s\-./\\]+/g, '')
    .trim();
  if (!cleaned || cleaned.length < 3 || INVALID_AGENT_TOKENS.has(cleaned)) return '';
  return cleaned;
}

/**
 * Returns true if an email address is empty or an auto-generated placeholder/institutional fallback.
 */
export function isPlaceholderSchoolEmail(email?: unknown): boolean {
  const norm = String(email ?? '').trim().toLowerCase();
  if (!norm || !norm.includes('@')) return true;
  return INSTITUTIONAL_PLACEHOLDER_EMAIL_PATTERNS.some((re) => re.test(norm));
}

/**
 * Normalizes an email address for identity matching, ignoring placeholders.
 */
export function normalizeEmailKey(raw?: unknown): string {
  const norm = String(raw ?? '').trim().toLowerCase();
  if (!norm || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(norm)) return '';
  if (isPlaceholderSchoolEmail(norm)) return '';
  return norm;
}

function isNonEmptyValue(val: unknown): boolean {
  if (val === undefined || val === null) return false;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return false;
    if (trimmed === '---' || trimmed === 'A definir' || trimmed === 'Sem turma atribuída') return false;
    return true;
  }
  if (typeof val === 'number') return Number.isFinite(val);
  if (Array.isArray(val)) return val.length > 0;
  return true;
}

function getNestedField(record: any, ...keys: string[]): any {
  if (!record || typeof record !== 'object') return undefined;
  const reg = record.registrationData && typeof record.registrationData === 'object' ? record.registrationData : undefined;
  for (const k of keys) {
    if (isNonEmptyValue(record[k])) return record[k];
    if (reg && isNonEmptyValue(reg[k])) return reg[k];
  }
  return undefined;
}

/**
 * Extracts strong canonical identity keys from any teacher record shape
 * (TeacherRegistrationData, AdminTeacher, DirectorTeacher, PendingApplication, UserAccount).
 * Intentionally NEVER uses full name as an identity key.
 */
export function getTeacherIdentityKeys(record: any): TeacherIdentityKeys {
  if (!record || typeof record !== 'object') {
    return { id: '', userId: '', bi: '', numeroAgente: '', email: '' };
  }
  const rawId = String(record.linkedTeacherId || record.id || '').trim();
  const rawUserId = String(record.userId || record.registrationData?.userId || '').trim();
  const rawBi = getNestedField(record, 'biNif', 'bi', 'biNumber');
  const rawAgent = getNestedField(
    record,
    'numeroAgente',
    'agentNumber',
    'numeroMecanograficoOuNif',
    'numeroMecanografico'
  );
  const rawEmail = getNestedField(record, 'email', 'emailPessoal');

  return {
    id: rawId,
    userId: rawUserId,
    bi: normalizeBiKey(rawBi),
    numeroAgente: normalizeAgentNumberKey(rawAgent),
    email: normalizeEmailKey(rawEmail),
  };
}

/**
 * Determines whether a teacher dossier already has an active linked login account.
 * A dossier registered by a Director/Subdirector WITH an email typed manually
 * is NOT considered linked unless hasAccount === true, userId is set, or its ID is a user account ID.
 */
export function hasLinkedLoginAccount(record: any): boolean {
  if (!record || typeof record !== 'object') return false;
  const reg = record.registrationData && typeof record.registrationData === 'object' ? record.registrationData : undefined;
  if (record.hasAccount === true || reg?.hasAccount === true) return true;
  if (record.hasAccount === false || reg?.hasAccount === false) return false;
  const userId = String(record.userId || reg?.userId || '').trim();
  if (userId) return true;
  const id = String(record.id || '').trim();
  if (/^usr_/i.test(id)) return true;
  return false;
}

/**
 * Computes dossier completeness & status ('parcial' | 'completa') for a teacher record.
 * `numeroAgente` is always tracked in missingFields for visibility, and required for `completa`
 * when regimeTrabalho is 'Efectivo' (or unspecified).
 */
export function computeTeacherProfileCompleteness(record: any): TeacherCompletenessResult {
  const nomeCompleto = getNestedField(record, 'nomeCompleto', 'name', 'fullName');
  const biNif = normalizeBiKey(getNestedField(record, 'biNif', 'bi', 'biNumber'));
  const sexo = getNestedField(record, 'sexo', 'gender');
  const dataNascimento = getNestedField(record, 'dataNascimento');
  const telefone = getNestedField(record, 'telefone', 'phone');
  const email = normalizeEmailKey(getNestedField(record, 'email', 'emailPessoal'));
  const nomeEscola = getNestedField(record, 'nomeEscola', 'schoolName', 'school');
  const nivelAcademico = getNestedField(record, 'nivelAcademico', 'qualification');
  const regimeTrabalho = getNestedField(record, 'regimeTrabalho', 'category');
  const disciplinas = getNestedField(record, 'disciplinas', 'subject');
  const anosServicoRaw = getNestedField(record, 'anosServico');
  const hasAnosServico =
    typeof anosServicoRaw === 'number'
      ? Number.isFinite(anosServicoRaw) && anosServicoRaw >= 0
      : typeof anosServicoRaw === 'string' && anosServicoRaw.trim() !== '' && Number.isFinite(Number(anosServicoRaw));
  const numeroAgente = normalizeAgentNumberKey(
    getNestedField(record, 'numeroAgente', 'agentNumber', 'numeroMecanograficoOuNif', 'numeroMecanografico')
  );

  const isEfectivo =
    !regimeTrabalho || String(regimeTrabalho).toLowerCase().includes('efectiv') || String(regimeTrabalho).toLowerCase().includes('efetiv');

  const checks: Array<{ key: string; label: string; filled: boolean; required: boolean }> = [
    { key: 'nomeCompleto', label: 'Nome completo', filled: isNonEmptyValue(nomeCompleto), required: true },
    { key: 'biNif', label: 'Bilhete de Identidade / NIF', filled: Boolean(biNif), required: true },
    { key: 'sexo', label: 'Sexo', filled: isNonEmptyValue(sexo), required: true },
    { key: 'dataNascimento', label: 'Data de nascimento', filled: isNonEmptyValue(dataNascimento), required: true },
    { key: 'telefone', label: 'Contacto telefónico', filled: isNonEmptyValue(telefone), required: true },
    { key: 'email', label: 'E-mail', filled: Boolean(email), required: true },
    { key: 'nomeEscola', label: 'Escola de colocação', filled: isNonEmptyValue(nomeEscola), required: true },
    { key: 'nivelAcademico', label: 'Habilitação literária / nível académico', filled: isNonEmptyValue(nivelAcademico), required: true },
    { key: 'regimeTrabalho', label: 'Regime de trabalho', filled: isNonEmptyValue(regimeTrabalho), required: true },
    { key: 'disciplinas', label: 'Disciplinas / área de leccionação', filled: isNonEmptyValue(disciplinas), required: true },
    { key: 'anosServico', label: 'Anos de serviço', filled: hasAnosServico, required: true },
    { key: 'numeroAgente', label: 'Número de agente', filled: Boolean(numeroAgente), required: isEfectivo },
  ];

  const filledCount = checks.filter((c) => c.filled).length;
  const totalCount = checks.length;
  const percent = Math.round((filledCount / totalCount) * 100);
  const missingFields = checks
    .filter((c) => !c.filled)
    .map(({ key, label, required }) => ({ key, label, required }));
  const allRequiredFilled = checks.every((c) => !c.required || c.filled);

  return {
    status: allRequiredFilled ? 'completa' : 'parcial',
    percent,
    filledCount,
    totalCount,
    missingFields,
  };
}

/**
 * Finds an existing teacher record strictly by strong identity keys in priority order:
 * 1. linkedTeacherId / exact id (or stripped prefix match)
 * 2. userId
 * 3. normalized BI
 * 4. normalized numeroAgente
 * 5. normalized email
 *
 * NEVER matches solely by person name.
 */
export function findMatchingTeacherRecord<T = any>(
  list: T[],
  candidate: any
): TeacherMatchResult<T> | null {
  if (!Array.isArray(list) || list.length === 0 || !candidate || typeof candidate !== 'object') {
    return null;
  }

  const targetKeys = getTeacherIdentityKeys(candidate);
  const targetBaseId = stripAppPrefix(targetKeys.id);

  // 1. Exact ID or linkedTeacherId
  if (targetKeys.id) {
    const idx = list.findIndex((item) => {
      if (!item || typeof item !== 'object') return false;
      const k = getTeacherIdentityKeys(item);
      if (k.id && k.id === targetKeys.id) return true;
      if (targetBaseId && k.id && stripAppPrefix(k.id) === targetBaseId) return true;
      return false;
    });
    if (idx >= 0) return { match: list[idx], index: idx, matchedBy: 'id' };
  }

  // 2. Linked userId
  if (targetKeys.userId) {
    const idx = list.findIndex((item) => {
      if (!item || typeof item !== 'object') return false;
      const k = getTeacherIdentityKeys(item);
      return Boolean(k.userId && k.userId === targetKeys.userId);
    });
    if (idx >= 0) return { match: list[idx], index: idx, matchedBy: 'userId' };
  }

  // 3. Normalized BI
  if (targetKeys.bi) {
    const idx = list.findIndex((item) => {
      if (!item || typeof item !== 'object') return false;
      const k = getTeacherIdentityKeys(item);
      return Boolean(k.bi && k.bi === targetKeys.bi);
    });
    if (idx >= 0) return { match: list[idx], index: idx, matchedBy: 'bi' };
  }

  // 4. Normalized Agent Number
  if (targetKeys.numeroAgente) {
    const idx = list.findIndex((item) => {
      if (!item || typeof item !== 'object') return false;
      const k = getTeacherIdentityKeys(item);
      return Boolean(k.numeroAgente && k.numeroAgente === targetKeys.numeroAgente);
    });
    if (idx >= 0) return { match: list[idx], index: idx, matchedBy: 'numeroAgente' };
  }

  // 5. Normalized Email (non-placeholder)
  if (targetKeys.email) {
    const idx = list.findIndex((item) => {
      if (!item || typeof item !== 'object') return false;
      const k = getTeacherIdentityKeys(item);
      return Boolean(k.email && k.email === targetKeys.email);
    });
    if (idx >= 0) return { match: list[idx], index: idx, matchedBy: 'email' };
  }

  return null;
}

const PROTECTED_INSTITUTIONAL_FIELDS = new Set([
  'id',
  'escolaId',
  'schoolId',
  'nomeEscola',
  'schoolName',
  'school',
  'codigoEscola',
  'naturezaEscola',
  'provinciaEscola',
  'municipioEscola',
  'regimeTrabalho',
  'funcaoCategoria',
  'category',
  'status',
  'assignedTurmas',
  'numeroTurmas',
  'numeroAlunosAproximado',
  'primaryGradeClass',
  'primaryTurma',
  'primaryRoom',
  'primaryShift',
  'possuiValidacaoHabilitacoes',
  'numeroAgente',
  'agentNumber',
  'criadoEm',
]);

function mergeAuditLogs(existingLogs: unknown, incomingLogs: unknown): TeacherAuditLog[] {
  const map = new Map<string, TeacherAuditLog>();
  const add = (list: unknown) => {
    if (!Array.isArray(list)) return;
    for (const entry of list) {
      if (!entry || typeof entry !== 'object') continue;
      const log = entry as TeacherAuditLog;
      const key = log.id || `${log.data || ''}-${log.acao || ''}-${log.detalhes || ''}`;
      if (!map.has(key)) map.set(key, log);
    }
  };
  add(incomingLogs);
  add(existingLogs);
  return Array.from(map.values());
}

/**
 * Non-destructive smart merge of two teacher dossier objects.
 *
 * Modes:
 * - 'director_update': Director/DME edits win when non-empty; preserves existing login link (userId/hasAccount) if incoming omits them.
 * - 'account_link': Links a user account to an existing teacher dossier WITHOUT overwriting official fields filled by Director/DME.
 * - 'teacher_self_update': Teacher completes/updates their own profile; enriches empty dossier fields and personal contact fields,
 *   while protecting institutional fields already established by Director/DME.
 */
export function mergeTeacherRecords<T extends Record<string, any>>(
  existing: Partial<T> | undefined | null,
  incoming: Partial<T>,
  options?: {
    mode?: TeacherMergeMode;
    preserveAssignedTurmas?: boolean;
  }
): T {
  const mode: TeacherMergeMode = options?.mode || 'director_update';
  const base = existing && typeof existing === 'object' ? { ...existing } : ({} as Partial<T>);
  const next = incoming && typeof incoming === 'object' ? { ...incoming } : ({} as Partial<T>);

  const merged: Record<string, any> = { ...base };

  // Keep canonical existing ID when linking or self-updating so foreign references (turmas, grades, attendance) never break
  const canonicalId =
    (mode === 'account_link' || mode === 'teacher_self_update')
      ? (base.id || next.id)
      : (base.id || next.id);
  if (canonicalId) {
    merged.id = canonicalId;
  }

  for (const [key, val] of Object.entries(next)) {
    if (key === 'id' || key === 'historicoAlteracoes' || key === 'assignedTurmas' || key === 'registrationData') {
      continue;
    }

    // Never overwrite a filled field with empty/placeholder data
    if (!isNonEmptyValue(val)) {
      continue;
    }

    if (mode === 'account_link' || mode === 'teacher_self_update') {
      // Account link always updates account-level fields
      if (key === 'userId' || key === 'hasAccount' || key === 'email' || key === 'emailPessoal' || key === 'foto') {
        merged[key] = val;
        continue;
      }
      if (key === 'telefone' || key === 'phone') {
        if (mode === 'teacher_self_update' || !isNonEmptyValue(base[key])) {
          merged[key] = val;
        }
        continue;
      }
      // Protect institutional fields already filled by Director/DME
      if (PROTECTED_INSTITUTIONAL_FIELDS.has(key) && isNonEmptyValue(base[key])) {
        continue;
      }
      // During initial account link, prefer existing dossier values whenever already present
      if (mode === 'account_link' && isNonEmptyValue(base[key])) {
        continue;
      }
      merged[key] = val;
    } else {
      // director_update: incoming non-empty values win, except never strip an existing linked account
      if ((key === 'userId' || key === 'hasAccount') && isNonEmptyValue(base[key])) {
        if (key === 'hasAccount' && base[key] === true) {
          merged.hasAccount = true;
          continue;
        }
        if (key === 'userId' && !val) {
          continue;
        }
      }
      merged[key] = val;
    }
  }

  // Merge assignedTurmas safely
  const existingTurmas = Array.isArray(base.assignedTurmas) ? (base.assignedTurmas as TeacherTurmaAssignment[]) : [];
  const incomingTurmas = Array.isArray(next.assignedTurmas) ? (next.assignedTurmas as TeacherTurmaAssignment[]) : [];
  const explicitClear = Boolean((next as any)._clearAssignments) && mode === 'director_update';

  if (mode === 'account_link' || mode === 'teacher_self_update' || options?.preserveAssignedTurmas) {
    merged.assignedTurmas = existingTurmas.length > 0 ? existingTurmas : incomingTurmas;
  } else if (explicitClear) {
    merged.assignedTurmas = [];
  } else if (incomingTurmas.length > 0) {
    merged.assignedTurmas = incomingTurmas;
  } else if (existingTurmas.length > 0) {
    merged.assignedTurmas = existingTurmas;
  } else {
    merged.assignedTurmas = [];
  }
  merged._clearAssignments = merged.assignedTurmas.length === 0;

  // Preserve & combine audit history without losing older entries
  const combinedLogs = mergeAuditLogs(base.historicoAlteracoes, next.historicoAlteracoes);
  if (combinedLogs.length > 0) {
    merged.historicoAlteracoes = combinedLogs;
  }

  // Normalize account link flags
  const resolvedUserId = String(merged.userId || base.userId || (next as any).userId || '').trim();
  if (resolvedUserId) {
    merged.userId = resolvedUserId;
  }
  merged.hasAccount =
    mode === 'account_link'
      ? true
      : Boolean(merged.hasAccount || base.hasAccount || resolvedUserId || /^usr_/i.test(String(merged.id || '')));

  // Compute accurate completeness & status
  const completeness = computeTeacherProfileCompleteness(merged);
  merged.profileStatus = completeness.status;
  merged.profileCompleteness = completeness.percent;

  // Keep timestamps consistent
  if (!merged.criadoEm) {
    merged.criadoEm = (base as any).criadoEm || (next as any).criadoEm || new Date().toISOString();
  }
  merged.atualizadoEm = new Date().toISOString();
  merged._updatedAt = Math.max(Number((base as any)._updatedAt || 0), Number((next as any)._updatedAt || 0), Date.now());

  return merged as T;
}

/**
 * Deduplicates a list of teacher records strictly by strong identity keys
 * (id / userId / BI / numeroAgente / email), merging colliding rows without losing data.
 */
export function deduplicateTeacherRecords<T extends Record<string, any>>(list: T[]): T[] {
  if (!Array.isArray(list) || list.length === 0) return [];
  const result: T[] = [];

  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const found = findMatchingTeacherRecord(result, raw);
    if (!found) {
      result.push(raw);
      continue;
    }
    const existing = result[found.index];
    const existingComp = computeTeacherProfileCompleteness(existing);
    const incomingComp = computeTeacherProfileCompleteness(raw);

    // Richer dossier stays as base; if incoming brings a login link, preserve it via 'account_link' or 'director_update'
    const baseRecord = incomingComp.filledCount > existingComp.filledCount ? raw : existing;
    const secondaryRecord = incomingComp.filledCount > existingComp.filledCount ? existing : raw;
    const secondaryHasAccount = hasLinkedLoginAccount(secondaryRecord);
    const baseHasAccount = hasLinkedLoginAccount(baseRecord);

    result[found.index] = mergeTeacherRecords<T>(baseRecord, secondaryRecord, {
      mode: secondaryHasAccount && !baseHasAccount ? 'account_link' : 'director_update',
      preserveAssignedTurmas: true,
    });
  }

  return result;
}

/**
 * Detects potential duplicate teacher groups sharing normalized BI, numeroAgente, or email.
 * Ready for Phase 4 admin/director 1-click reconciliation UI.
 */
export function findDuplicateTeacherGroups<T = any>(list: T[]): DuplicateTeacherGroup<T>[] {
  if (!Array.isArray(list) || list.length < 2) return [];
  const groups: DuplicateTeacherGroup<T>[] = [];
  const seenGroupIds = new Set<string>();

  const checkBy = (keyType: Exclude<TeacherIdentityMatchReason, 'id' | 'userId'>, extractor: (k: TeacherIdentityKeys) => string) => {
    const buckets = new Map<string, T[]>();
    for (const item of list) {
      const k = extractor(getTeacherIdentityKeys(item));
      if (!k) continue;
      const arr = buckets.get(k) || [];
      arr.push(item);
      buckets.set(k, arr);
    }
    for (const [keyValue, records] of buckets.entries()) {
      if (records.length < 2) continue;
      const sig = records
        .map((r: any) => String(r?.id || ''))
        .sort()
        .join('|');
      if (sig && seenGroupIds.has(sig)) continue;
      if (sig) seenGroupIds.add(sig);
      groups.push({ keyType, keyValue, records });
    }
  };

  checkBy('bi', (k) => k.bi);
  checkBy('numeroAgente', (k) => k.numeroAgente);
  checkBy('email', (k) => k.email);

  return groups;
}

export type TeacherRegistrationDataWithLink = Partial<TeacherRegistrationData> & {
  id: string;
  userId?: string;
  hasAccount?: boolean;
  numeroAgente?: string;
  profileStatus?: TeacherProfileStatus;
  profileCompleteness?: number;
};
