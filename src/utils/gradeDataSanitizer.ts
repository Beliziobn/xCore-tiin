import type {
  StudentMiniPautaRow,
  TeacherMiniPautaRecord,
  TrimestreGrades,
} from './miniPautaStorage';
import type {
  MiniPautaHistoryEntry,
  MiniPautaWorkflowMeta,
  MiniPautaWorkflowStatus,
  OperationalNotificationRecord,
  OperationalNotificationType,
} from '../services/miniPautaWorkflowService';
import type { StudentGrade } from '../data/teacherData';
import type { EducationLevelId, QualitativeGradeLabel } from '../data/educationStructure';

// ============================================================================
// 1. PRIMITIVAS DEFENSIVAS (ZERO UNDEFINED .length / .map / .trim CRASHES)
// ============================================================================

export function safeArray<T = any>(value: readonly T[] | null | undefined): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export function safeLength(value: unknown): number {
  if (Array.isArray(value) || typeof value === 'string') {
    return value.length;
  }
  return 0;
}

export function safeString(value: unknown, fallback: string = ''): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return fallback;
}

export function safeTrim(value: unknown, fallback: string = ''): string {
  const s = safeString(value, '').trim();
  return s.length > 0 ? s : fallback;
}

export function safeNumber(value: unknown, fallback: number = 0): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : fallback;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim().replace(',', '.');
    if (!trimmed) return fallback;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

export function safeOptionalNumber(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const n = safeNumber(value, Number.NaN);
  return Number.isFinite(n) ? n : undefined;
}

export function safeBoolean(value: unknown, fallback: boolean = false): boolean {
  if (typeof value === 'boolean') return value;
  return fallback;
}

export function clampScore(value: unknown, maxNumeric: number = 20): number {
  const n = safeNumber(value, 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const clamped = Math.min(maxNumeric, Math.max(0, n));
  return Number(clamped.toFixed(2));
}

// ============================================================================
// 2. AUTO-CURA DE STORAGE LOCAL (localStorage / sessionStorage)
// ============================================================================

export interface SelfHealingArrayResult<T> {
  items: T[];
  wasCorrupted: boolean;
  healed: boolean;
}

export interface SelfHealingObjectResult<T> {
  value: T;
  wasCorrupted: boolean;
  healed: boolean;
}

function getSafeBrowserStorage(kind: 'local' | 'session'): Storage | null {
  try {
    if (typeof window !== 'undefined') {
      const winStorage = kind === 'local' ? window.localStorage : window.sessionStorage;
      if (winStorage) return winStorage;
    }
    const g = globalThis as { localStorage?: Storage; sessionStorage?: Storage };
    return (kind === 'local' ? g.localStorage : g.sessionStorage) ?? null;
  } catch {
    return null;
  }
}

export function safeRemoveStorageKey(kind: 'local' | 'session', key: string): void {
  try {
    const storage = getSafeBrowserStorage(kind);
    storage?.removeItem(key);
  } catch {
    // Ignorar indisponibilidade de storage em contextos restritos
  }
}

export function safeWriteStorageJson(
  kind: 'local' | 'session',
  key: string,
  value: unknown
): boolean {
  try {
    const storage = getSafeBrowserStorage(kind);
    if (!storage) return false;
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

const _safeArrayReadCache = new Map<string, { raw: string; parsed: any[] }>();
const SAFE_ARRAY_CACHE_MAX = 48;

/**
 * Lê um array JSON de localStorage/sessionStorage sem quebrar em caso de corrupção,
 * removendo automaticamente a chave corrompida ou não-array.
 * Usa cache em memória indexada pelo texto bruto para eliminar JSON.parse repetidos na thread principal.
 */
export function safeReadLocalStorageArray<T = any>(
  key: string,
  kind: 'local' | 'session' = 'local'
): T[] {
  const storage = getSafeBrowserStorage(kind);
  if (!storage) return [];
  const cacheKey = `${kind}::${key}`;
  try {
    const raw = storage.getItem(key);
    if (!raw || raw.trim() === '') {
      _safeArrayReadCache.delete(cacheKey);
      return [];
    }
    const cached = _safeArrayReadCache.get(cacheKey);
    if (cached && cached.raw === raw) {
      return cached.parsed.slice() as T[];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      _safeArrayReadCache.delete(cacheKey);
      storage.removeItem(key);
      return [];
    }
    if (_safeArrayReadCache.size >= SAFE_ARRAY_CACHE_MAX) {
      const oldestKey = _safeArrayReadCache.keys().next().value;
      if (oldestKey) _safeArrayReadCache.delete(oldestKey);
    }
    _safeArrayReadCache.set(cacheKey, { raw, parsed });
    return parsed.slice() as T[];
  } catch {
    _safeArrayReadCache.delete(cacheKey);
    try {
      storage.removeItem(key);
    } catch {
      // ignore
    }
    return [];
  }
}

/**
 * Lê um array JSON do localStorage/sessionStorage com validação de esquema e auto-cura.
 * Se o valor guardado estiver corrompido (JSON inválido, tipo não-array ou todos os itens inválidos),
 * remove automaticamente APENAS a chave corrompida para permitir recarregamento limpo da API.
 */
export function readSelfHealingStorageArray<T>(
  kind: 'local' | 'session',
  key: string,
  itemNormalizer: (raw: unknown, index: number) => T | null,
  options?: {
    expectedVersion?: string;
    versionKey?: string;
    healIfPartiallyCorrupted?: boolean;
  }
): SelfHealingArrayResult<T> {
  const storage = getSafeBrowserStorage(kind);
  if (!storage) {
    return { items: [], wasCorrupted: false, healed: false };
  }

  try {
    if (options?.versionKey && options?.expectedVersion) {
      const storedVer = storage.getItem(options.versionKey);
      if (storedVer && storedVer !== options.expectedVersion) {
        storage.removeItem(key);
        storage.setItem(options.versionKey, options.expectedVersion);
        return { items: [], wasCorrupted: true, healed: true };
      }
    }

    const rawText = storage.getItem(key);
    if (rawText === null || rawText.trim() === '') {
      return { items: [], wasCorrupted: false, healed: false };
    }

    const parsed: unknown = JSON.parse(rawText);
    if (!Array.isArray(parsed)) {
      console.warn(`[GradeSanitizer] Chave "${key}" continha estrutura inválida (não-array). A limpar chave corrompida.`);
      storage.removeItem(key);
      return { items: [], wasCorrupted: true, healed: true };
    }

    const normalized: T[] = [];
    let droppedCount = 0;
    for (let i = 0; i < parsed.length; i++) {
      try {
        const item = itemNormalizer(parsed[i], i);
        if (item !== null) {
          normalized.push(item);
        } else {
          droppedCount += 1;
        }
      } catch {
        droppedCount += 1;
      }
    }

    // Se havia itens mas TODOS eram inválidos/corrompidos, apaga a chave corrompida
    if (parsed.length > 0 && normalized.length === 0) {
      console.warn(`[GradeSanitizer] Todos os registos em "${key}" estavam corrompidos. A remover chave.`);
      storage.removeItem(key);
      return { items: [], wasCorrupted: true, healed: true };
    }

    // Se houve corrupção parcial e healIfPartiallyCorrupted estiver activo, reescreve versão limpa
    if (droppedCount > 0 && options?.healIfPartiallyCorrupted) {
      try {
        storage.setItem(key, JSON.stringify(normalized));
      } catch {
        // Quota excedida — mantém dados normalizados em memória
      }
      return { items: normalized, wasCorrupted: true, healed: true };
    }

    return { items: normalized, wasCorrupted: droppedCount > 0, healed: false };
  } catch (err) {
    console.warn(`[GradeSanitizer] JSON corrompido na chave "${key}". A executar auto-cura:`, err);
    try {
      storage.removeItem(key);
    } catch {
      // ignore
    }
    return { items: [], wasCorrupted: true, healed: true };
  }
}

/**
 * Lê um objecto JSON do localStorage/sessionStorage com validação de esquema e auto-cura.
 */
export function readSelfHealingStorageObject<T>(
  kind: 'local' | 'session',
  key: string,
  validator: (raw: unknown) => T | null,
  fallback: T
): SelfHealingObjectResult<T> {
  const storage = getSafeBrowserStorage(kind);
  if (!storage) {
    return { value: fallback, wasCorrupted: false, healed: false };
  }

  try {
    const rawText = storage.getItem(key);
    if (rawText === null || rawText.trim() === '') {
      return { value: fallback, wasCorrupted: false, healed: false };
    }

    const parsed: unknown = JSON.parse(rawText);
    const validated = validator(parsed);
    if (validated === null) {
      console.warn(`[GradeSanitizer] Esquema inválido na chave "${key}". A remover chave corrompida.`);
      storage.removeItem(key);
      return { value: fallback, wasCorrupted: true, healed: true };
    }

    return { value: validated, wasCorrupted: false, healed: false };
  } catch (err) {
    console.warn(`[GradeSanitizer] JSON corrompido na chave "${key}". A remover chave:`, err);
    try {
      storage.removeItem(key);
    } catch {
      // ignore
    }
    return { value: fallback, wasCorrupted: true, healed: true };
  }
}

// ============================================================================
// 3. ADAPTADORES / NORMALIZADORES ESTRITOS DE DADOS DE NOTAS E MINI-PAUTAS
// ============================================================================

const VALID_TRIMESTRES = new Set<'I' | 'II' | 'III'>(['I', 'II', 'III']);

export function normalizeTrimestreToken(raw: unknown): 'I' | 'II' | 'III' | null {
  const s = safeTrim(raw).toUpperCase();
  if (s === 'I' || s === '1' || s === 'T1' || s === '1º' || s === 'Iº') return 'I';
  if (s === 'II' || s === '2' || s === 'T2' || s === '2º' || s === 'IIº') return 'II';
  if (s === 'III' || s === '3' || s === 'T3' || s === '3º' || s === 'IIIº') return 'III';
  return null;
}

export function normalizeTrimestresSubmetidos(raw: unknown): Array<'I' | 'II' | 'III'> {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<'I' | 'II' | 'III'>();
  const out: Array<'I' | 'II' | 'III'> = [];
  for (const item of raw) {
    const tok = normalizeTrimestreToken(item);
    if (tok && VALID_TRIMESTRES.has(tok) && !seen.has(tok)) {
      seen.add(tok);
      out.push(tok);
    }
  }
  return out;
}

export function createEmptyTrimestreGrades(): TrimestreGrades {
  return {
    mac: 0,
    nt: 0,
    npt: 0,
    mt: 0,
  };
}

const VALID_QUALITATIVE_LABELS = new Set<QualitativeGradeLabel>([
  'Excelente',
  'Bom',
  'Suficiente',
  'Insuficiente',
]);

export function normalizeTrimestreGrades(raw: unknown, maxNumeric: number = 20): TrimestreGrades {
  if (!raw || typeof raw !== 'object') {
    return createEmptyTrimestreGrades();
  }
  const obj = raw as Record<string, unknown>;
  const mac = clampScore(obj.mac, maxNumeric);
  const rawNpt = obj.npt !== undefined ? obj.npt : obj.nt;
  const npt = clampScore(rawNpt, maxNumeric);
  const nt = clampScore(obj.nt !== undefined ? obj.nt : npt, maxNumeric);
  const mt = clampScore(obj.mt, maxNumeric);

  const result: TrimestreGrades = {
    mac,
    nt,
    npt,
    mt,
  };

  const npp = safeOptionalNumber(obj.npp);
  if (npp !== undefined) {
    result.npp = clampScore(npp, maxNumeric);
  }
  if (typeof obj.qualitativa === 'string') {
    const q = obj.qualitativa.trim() as QualitativeGradeLabel;
    if (VALID_QUALITATIVE_LABELS.has(q)) {
      result.qualitativa = q;
    } else if (q === ('' as any)) {
      result.qualitativa = '';
    }
  }
  if (typeof obj.qualitativaManual === 'boolean') {
    result.qualitativaManual = obj.qualitativaManual;
  }
  if (Array.isArray(obj.continuousEvals)) {
    result.continuousEvals = obj.continuousEvals
      .map((v) => clampScore(v, maxNumeric))
      .filter((v) => Number.isFinite(v));
  }
  const faltas = safeOptionalNumber(obj.faltasInjustificadas);
  if (faltas !== undefined && faltas >= 0) {
    result.faltasInjustificadas = Math.floor(faltas);
  }

  return result;
}

export function normalizeStudentMiniPautaRow(
  raw: unknown,
  index: number = 0,
  fallbackSala: string = 'Sala 01',
  maxNumeric: number = 20
): StudentMiniPautaRow | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const nomeCompleto = safeTrim(
    obj.nomeCompleto ?? obj.name ?? obj.nome ?? obj.studentName ?? '',
    ''
  );
  const studentId = safeTrim(
    obj.studentId ?? obj.id ?? obj.alunoId ?? '',
    ''
  );

  // Registo completamente sem identidade de aluno é descartado
  if (!nomeCompleto && !studentId) return null;

  const numeroRaw = safeNumber(obj.numero ?? obj.numeroChamada, index + 1);
  const numero = numeroRaw > 0 ? Math.floor(numeroRaw) : index + 1;
  const codigo = safeTrim(
    obj.codigo ?? obj.code ?? obj.numeroProcesso ?? '',
    `AL-${String(numero).padStart(3, '0')}`
  );
  const genRaw = safeTrim(obj.genero ?? obj.gender ?? 'M', 'M').toUpperCase();
  const genero: 'M' | 'F' = genRaw.startsWith('F') ? 'F' : 'M';
  const sala = safeTrim(obj.sala, fallbackSala || 'Sala 01');

  const t1 = normalizeTrimestreGrades(obj.t1, maxNumeric);
  const t2 = normalizeTrimestreGrades(obj.t2, maxNumeric);
  const t3 = normalizeTrimestreGrades(obj.t3, maxNumeric);
  const mfd = clampScore(obj.mfd, maxNumeric);

  const row: StudentMiniPautaRow = {
    studentId: studentId || `stu-${index + 1}`,
    numero,
    codigo,
    nomeCompleto: nomeCompleto || `Aluno ${numero}`,
    genero,
    sala,
    t1,
    t2,
    t3,
    mfd,
    observacao: safeTrim(obj.observacao, 'Em Avaliação'),
  };

  const exameNacional = safeOptionalNumber(obj.exameNacional);
  if (exameNacional !== undefined) row.exameNacional = clampScore(exameNacional, maxNumeric);
  if (typeof obj.isExameCombinado === 'boolean') row.isExameCombinado = obj.isExameCombinado;
  const notaCombinada1 = safeOptionalNumber(obj.notaCombinada1);
  if (notaCombinada1 !== undefined) row.notaCombinada1 = clampScore(notaCombinada1, maxNumeric);
  const notaCombinada2 = safeOptionalNumber(obj.notaCombinada2);
  if (notaCombinada2 !== undefined) row.notaCombinada2 = clampScore(notaCombinada2, maxNumeric);
  const mec = safeOptionalNumber(obj.mec);
  if (mec !== undefined) row.mec = clampScore(mec, maxNumeric);
  const mfed = safeOptionalNumber(obj.mfed);
  if (mfed !== undefined) row.mfed = clampScore(mfed, maxNumeric);
  const exameRecurso = safeOptionalNumber(obj.exameRecurso);
  if (exameRecurso !== undefined) row.exameRecurso = clampScore(exameRecurso, maxNumeric);
  const exameExtraordinario = safeOptionalNumber(obj.exameExtraordinario);
  if (exameExtraordinario !== undefined) {
    row.exameExtraordinario = clampScore(exameExtraordinario, maxNumeric);
  }
  const exameMelhoria = safeOptionalNumber(obj.exameMelhoria);
  if (exameMelhoria !== undefined) row.exameMelhoria = clampScore(exameMelhoria, maxNumeric);
  if (typeof obj.apreciacaoDescritiva === 'string' && obj.apreciacaoDescritiva.trim()) {
    row.apreciacaoDescritiva = obj.apreciacaoDescritiva.trim();
  }

  return row;
}

function normalizeTurno(raw: unknown): 'Manhã' | 'Tarde' | 'Noite' {
  const s = safeTrim(raw, 'Manhã').toLowerCase();
  if (s.includes('tarde')) return 'Tarde';
  if (s.includes('noite') || s.includes('noturn')) return 'Noite';
  return 'Manhã';
}

function normalizeRegimeClasse(
  raw: unknown
): 'monodocente' | 'monodocencia_coadjuvada' | 'pluridocente' {
  const s = safeTrim(raw, 'pluridocente').toLowerCase();
  if (s === 'monodocente') return 'monodocente';
  if (s === 'monodocencia_coadjuvada') return 'monodocencia_coadjuvada';
  return 'pluridocente';
}

export function normalizeMiniPautaRecord(raw: unknown): TeacherMiniPautaRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const classe = safeTrim(obj.classe ?? obj.className ?? obj.gradeClass, '');
  const turma = safeTrim(obj.turma, '');
  const disciplina = safeTrim(obj.disciplina ?? obj.subject, '');
  const id = safeTrim(obj.id, '');

  // Se o registo não tiver sequer identificação mínima nem id, descarta
  if (!id && (!classe || !disciplina)) return null;

  const sala = safeTrim(obj.sala, 'Sala 01');
  const rawRows = Array.isArray(obj.rows) ? obj.rows : [];
  const normalizedRows: StudentMiniPautaRow[] = [];
  for (let i = 0; i < rawRows.length; i++) {
    const row = normalizeStudentMiniPautaRow(rawRows[i], i, sala);
    if (row) normalizedRows.push(row);
  }

  const trimestresSubmetidos = normalizeTrimestresSubmetidos(obj.trimestresSubmetidos);
  const statusRaw = safeTrim(obj.status, 'rascunho').toLowerCase();
  const status: 'rascunho' | 'submetida' | 'homologada' =
    statusRaw === 'homologada'
      ? 'homologada'
      : statusRaw === 'submetida' || trimestresSubmetidos.length > 0
      ? 'submetida'
      : 'rascunho';

  const updatedAt = safeTrim(obj.updatedAt, new Date().toISOString());

  const record: TeacherMiniPautaRecord = {
    id: id || `mp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    teacherId: safeTrim(obj.teacherId, 'teacher-unknown'),
    teacherName: safeTrim(obj.teacherName, 'Docente'),
    schoolName: safeTrim(obj.schoolName, ''),
    classe: classe || '1ª Classe',
    turma: turma || 'Turma A',
    sala,
    turno: normalizeTurno(obj.turno),
    anoLectivo: safeTrim(obj.anoLectivo, '2026/2027'),
    regimeClasse: normalizeRegimeClasse(obj.regimeClasse),
    disciplina: disciplina || 'Disciplina',
    trimestresSubmetidos,
    status,
    updatedAt,
    rows: normalizedRows,
  };

  if (typeof obj.nivelEnsino === 'string' && obj.nivelEnsino.trim()) {
    record.nivelEnsino = obj.nivelEnsino.trim() as EducationLevelId;
  }
  if (typeof obj.opcaoNivel === 'string' && obj.opcaoNivel.trim()) {
    record.opcaoNivel = obj.opcaoNivel.trim();
  }
  const rawRegime = obj.regimePedagogico ?? obj.regime_pedagogico;
  if (typeof rawRegime === 'string' && rawRegime.trim()) {
    (record as any).regimePedagogico = rawRegime.trim();
    (record as any).regime_pedagogico = rawRegime.trim();
  }
  if (typeof obj.turmaId === 'string' && obj.turmaId.trim()) {
    (record as any).turmaId = obj.turmaId.trim();
  }
  if (
    obj.escalaAvaliacao === 'qualitativa_0_10' ||
    obj.escalaAvaliacao === '0_10' ||
    obj.escalaAvaliacao === '0_20'
  ) {
    record.escalaAvaliacao = obj.escalaAvaliacao;
  }
  if (typeof obj._updatedAt === 'number' && Number.isFinite(obj._updatedAt)) {
    record._updatedAt = obj._updatedAt;
  }
  if (typeof obj.launchedByLeadership === 'boolean') {
    record.launchedByLeadership = obj.launchedByLeadership;
  }
  if (typeof obj.lastEditedByName === 'string' && obj.lastEditedByName.trim()) {
    record.lastEditedByName = obj.lastEditedByName.trim();
  }
  if (typeof obj.lastEditedByRole === 'string' && obj.lastEditedByRole.trim()) {
    record.lastEditedByRole = obj.lastEditedByRole.trim();
  }
  if (typeof obj.schoolId === 'string' && obj.schoolId.trim()) {
    (record as any).schoolId = obj.schoolId.trim();
  }

  return record;
}

export function normalizeMiniPautaList(raw: unknown): TeacherMiniPautaRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: TeacherMiniPautaRecord[] = [];
  for (const item of raw) {
    const norm = normalizeMiniPautaRecord(item);
    if (norm) out.push(norm);
  }
  return out;
}

// ============================================================================
// 4. ADAPTADORES DE WORKFLOW & NOTIFICAÇÕES OPERACIONAIS
// ============================================================================

const VALID_WORKFLOW_STATES = new Set<MiniPautaWorkflowStatus>([
  'rascunho',
  'submetida',
  'devolvida',
  'reenviada',
  'aprovada',
]);

export function normalizeWorkflowHistoryEntry(raw: unknown): MiniPautaHistoryEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const accaoRaw = safeTrim(obj.accao ?? obj.acao, 'submetida');
  const validActions = new Set<MiniPautaHistoryEntry['accao']>([
    'submetida',
    'devolvida',
    'reenviada',
    'aprovada',
    'reaberta',
  ]);
  const accao: MiniPautaHistoryEntry['accao'] = validActions.has(accaoRaw as MiniPautaHistoryEntry['accao'])
    ? (accaoRaw as MiniPautaHistoryEntry['accao'])
    : 'submetida';

  const antRaw = safeTrim(obj.estadoAnterior, 'rascunho') as MiniPautaWorkflowStatus;
  const novoRaw = safeTrim(obj.estadoNovo, 'submetida') as MiniPautaWorkflowStatus;

  return {
    autorId: safeTrim(obj.autorId ?? obj.actorId, 'anon'),
    autorNome: safeTrim(obj.autorNome ?? obj.actorName, 'Utilizador SIGRE'),
    autorCargo: safeTrim(obj.autorCargo ?? obj.actorRole, 'Utilizador'),
    accao,
    estadoAnterior: VALID_WORKFLOW_STATES.has(antRaw) ? antRaw : 'rascunho',
    estadoNovo: VALID_WORKFLOW_STATES.has(novoRaw) ? novoRaw : 'submetida',
    versao: Math.max(1, Math.floor(safeNumber(obj.versao, 1))),
    motivo: safeTrim(obj.motivo, '') || undefined,
    alunosComErro: Array.isArray(obj.alunosComErro)
      ? obj.alunosComErro.map((v) => safeTrim(v)).filter(Boolean)
      : undefined,
    timestamp: safeTrim(obj.timestamp, new Date().toISOString()),
  };
}

export function normalizeWorkflowMeta(raw: unknown): MiniPautaWorkflowMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = safeTrim(obj.id, '');
  const miniPautaId = safeTrim(obj.miniPautaId, '');
  if (!id && !miniPautaId) return null;

  const trimestre = normalizeTrimestreToken(obj.trimestre) ?? 'I';
  const estadoRaw = safeTrim(obj.estado ?? obj.status, 'rascunho').toLowerCase() as MiniPautaWorkflowStatus;
  const estado: MiniPautaWorkflowStatus = VALID_WORKFLOW_STATES.has(estadoRaw)
    ? estadoRaw
    : 'rascunho';

  const historico = Array.isArray(obj.historico)
    ? obj.historico
        .map((entry) => normalizeWorkflowHistoryEntry(entry))
        .filter((e): e is MiniPautaHistoryEntry => e !== null)
    : [];

  const ultimosAlunosComErro = Array.isArray(obj.ultimosAlunosComErro)
    ? obj.ultimosAlunosComErro.map((v) => safeTrim(v)).filter(Boolean)
    : undefined;

  const updatedAt = safeTrim(obj.updatedAt, new Date().toISOString());
  const updatedMs = safeNumber(obj._updatedAt, Date.parse(updatedAt) || Date.now());

  return {
    id: id || `${miniPautaId}::T${trimestre}`,
    miniPautaId: miniPautaId || id.split('::T')[0] || id,
    schoolId: safeTrim(obj.schoolId, '') || undefined,
    schoolName: safeTrim(obj.schoolName, ''),
    anoLectivo: safeTrim(obj.anoLectivo, '2026/2027'),
    trimestre,
    turmaId: safeTrim(obj.turmaId, '') || undefined,
    classe: safeTrim(obj.classe, ''),
    turma: safeTrim(obj.turma, ''),
    disciplina: safeTrim(obj.disciplina, ''),
    teacherId: safeTrim(obj.teacherId, ''),
    teacherName: safeTrim(obj.teacherName, 'Docente'),
    estado,
    versao: Math.max(1, Math.floor(safeNumber(obj.versao, 1))),
    ultimoMotivoDevolucao: safeTrim(obj.ultimoMotivoDevolucao ?? obj.ultimoMotivo, '') || undefined,
    ultimosAlunosComErro,
    ultimaRespostaProfessor: safeTrim(obj.ultimaRespostaProfessor, '') || undefined,
    devolvidaPor: safeTrim(obj.devolvidaPor, '') || undefined,
    devolvidaPorCargo: safeTrim(obj.devolvidaPorCargo, '') || undefined,
    devolvidaEm: safeTrim(obj.devolvidaEm, '') || undefined,
    aprovadaPor: safeTrim(obj.aprovadaPor ?? obj.aprovadoPor, '') || undefined,
    aprovadaPorCargo: safeTrim(obj.aprovadaPorCargo, '') || undefined,
    aprovadaEm: safeTrim(obj.aprovadaEm ?? obj.aprovadoEm, '') || undefined,
    historico,
    updatedAt,
    _updatedAt: updatedMs,
  };
}

export function normalizeOperationalNotification(raw: unknown): OperationalNotificationRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = safeTrim(obj.id, '');
  if (!id) return null;

  const tipoRaw = safeTrim(obj.tipo, 'mini_pauta_submetida');
  const validTypes = new Set<OperationalNotificationType>([
    'mini_pauta_submetida',
    'mini_pauta_devolvida',
    'mini_pauta_reenviada',
    'mini_pauta_aprovada',
    'relatorio_faltas_submetido',
    'relatorio_faltas_homologado',
    'relatorio_faltas_devolvido',
    'comunicado_dme',
    'comunicado_cumprido',
  ]);
  const tipo: OperationalNotificationType = validTypes.has(tipoRaw as OperationalNotificationType)
    ? (tipoRaw as OperationalNotificationType)
    : 'mini_pauta_submetida';

  const roleRaw = safeTrim(obj.roleDestino ?? obj.role_destino, 'diretor').toLowerCase();
  const roleDestino: 'admin' | 'diretor' | 'professor' =
    roleRaw === 'admin' ? 'admin' : roleRaw === 'professor' ? 'professor' : 'diretor';

  const nowIso = new Date().toISOString();
  const createdAt = safeTrim(obj.createdAt ?? obj.created_at, nowIso);
  const updatedAt = safeTrim(obj.updatedAt ?? obj.updated_at, createdAt);

  return {
    id,
    userId: safeTrim(obj.userId ?? obj.user_id, '') || undefined,
    roleDestino,
    schoolId: safeTrim(obj.schoolId ?? obj.school_id, '') || undefined,
    schoolName: safeTrim(obj.schoolName ?? obj.school_name, ''),
    tipo,
    entidadeId: safeTrim(obj.entidadeId ?? obj.entidade_id, ''),
    titulo: safeTrim(obj.titulo, 'Notificação Pedagógica'),
    mensagem: safeTrim(obj.mensagem, ''),
    classe: safeTrim(obj.classe, ''),
    turma: safeTrim(obj.turma, ''),
    disciplina: safeTrim(obj.disciplina, ''),
    trimestre: normalizeTrimestreToken(obj.trimestre) ?? 'I',
    lida: safeBoolean(obj.lida, false),
    createdAt,
    updatedAt,
    _updatedAt: safeNumber(obj._updatedAt ?? obj.updated_at_ms, Date.parse(updatedAt) || Date.now()),
  };
}

export function normalizeStudentGradeList(raw: unknown): StudentGrade[] {
  if (!Array.isArray(raw)) return [];
  const out: StudentGrade[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const subject = safeTrim(obj.subject ?? obj.disciplina, '');
    if (!subject) continue;
    const p1 = clampScore(obj.p1, 20);
    const p2 = clampScore(obj.p2, 20);
    const trabalho = clampScore(obj.trabalho, 20);
    const media = clampScore(obj.media, 20);
    const statusRaw = safeTrim(obj.status, '');
    const status: StudentGrade['status'] =
      statusRaw === 'Aprovado' || statusRaw === 'Recuperação' || statusRaw === 'Reprovado'
        ? statusRaw
        : media >= 10
          ? 'Aprovado'
          : media >= 7
            ? 'Recuperação'
            : 'Reprovado';
    const normalizedGrade: StudentGrade = {
      subject,
      p1,
      p2,
      trabalho,
      media,
      status,
    };
    const exameNacional = safeOptionalNumber(obj.exameNacional);
    if (exameNacional !== undefined) normalizedGrade.exameNacional = clampScore(exameNacional, 20);
    const exameRecurso = safeOptionalNumber(obj.exameRecurso);
    if (exameRecurso !== undefined) normalizedGrade.exameRecurso = clampScore(exameRecurso, 20);
    const exameExtraordinario = safeOptionalNumber(obj.exameExtraordinario);
    if (exameExtraordinario !== undefined) normalizedGrade.exameExtraordinario = clampScore(exameExtraordinario, 20);
    const exameMelhoria = safeOptionalNumber(obj.exameMelhoria);
    if (exameMelhoria !== undefined) normalizedGrade.exameMelhoria = clampScore(exameMelhoria, 20);
    if (typeof obj.apreciacaoDescritiva === 'string' && obj.apreciacaoDescritiva.trim().length > 0) {
      normalizedGrade.apreciacaoDescritiva = obj.apreciacaoDescritiva;
    }
    out.push(normalizedGrade);
  }
  return out;
}

// ============================================================================
// 5. VALIDAÇÃO E SANITIZAÇÃO DE PAYLOAD NO ENVIO (SUBMIT / GRAVAÇÃO DE NOTAS)
// ============================================================================

export interface SanitizedSubmitResult {
  ok: boolean;
  sanitizedRecord: TeacherMiniPautaRecord | null;
  removedInvalidRows: number;
  errors: string[];
}

/**
 * Valida e sanitiza rigorosamente o payload de uma mini-pauta antes de enviar ao Supabase.
 * - Garante campos obrigatórios de cabeçalho (Classe, Turma, Disciplina).
 * - Remove registos de alunos sem identidade válida.
 * - Normaliza e limita todas as notas ao contrato numérico esperado pelo backend.
 * - Garante arrays válidos (rows, trimestresSubmetidos) sem undefined/NaN.
 */
export function sanitizeMiniPautaPayloadForSubmit(
  rawRecord: Partial<TeacherMiniPautaRecord> | null | undefined,
  options?: {
    maxNumeric?: number;
    requireAtLeastOneRow?: boolean;
  }
): SanitizedSubmitResult {
  const errors: string[] = [];
  if (!rawRecord || typeof rawRecord !== 'object') {
    return {
      ok: false,
      sanitizedRecord: null,
      removedInvalidRows: 0,
      errors: ['Registo de notas inválido ou vazio.'],
    };
  }

  const maxNumeric = safeNumber(options?.maxNumeric, 20) || 20;
  const classe = safeTrim(rawRecord.classe, '');
  const turma = safeTrim(rawRecord.turma, '');
  const disciplina = safeTrim(rawRecord.disciplina, '');

  if (!classe) errors.push('A classe é obrigatória para gravar notas.');
  if (!turma) errors.push('A turma é obrigatória para gravar notas.');
  if (!disciplina) errors.push('A disciplina é obrigatória para gravar notas.');

  const inputRows = Array.isArray(rawRecord.rows) ? rawRecord.rows : [];
  const fallbackSala = safeTrim(rawRecord.sala, 'Sala 01');
  const sanitizedRows: StudentMiniPautaRow[] = [];
  let removedInvalidRows = 0;

  for (let i = 0; i < inputRows.length; i++) {
    const cleanRow = normalizeStudentMiniPautaRow(inputRows[i], i, fallbackSala, maxNumeric);
    if (cleanRow) {
      sanitizedRows.push({
        ...cleanRow,
        numero: sanitizedRows.length + 1,
      });
    } else {
      removedInvalidRows += 1;
    }
  }

  if (options?.requireAtLeastOneRow && sanitizedRows.length === 0) {
    errors.push('Nenhum aluno válido disponível para gravar notas nesta pauta.');
  }

  if (errors.length > 0) {
    return {
      ok: false,
      sanitizedRecord: null,
      removedInvalidRows,
      errors,
    };
  }

  const trimestresSubmetidos = normalizeTrimestresSubmetidos(rawRecord.trimestresSubmetidos);
  const statusRaw = safeTrim(rawRecord.status, 'rascunho').toLowerCase();
  const status: 'rascunho' | 'submetida' | 'homologada' =
    statusRaw === 'homologada'
      ? 'homologada'
      : statusRaw === 'submetida' || trimestresSubmetidos.length > 0
      ? 'submetida'
      : 'rascunho';

  const sanitizedRecord: TeacherMiniPautaRecord = {
    id: safeTrim(rawRecord.id, `mp-${Date.now()}`),
    teacherId: safeTrim(rawRecord.teacherId, 'teacher-unknown'),
    teacherName: safeTrim(rawRecord.teacherName, 'Docente'),
    schoolName: safeTrim(rawRecord.schoolName, ''),
    nivelEnsino: rawRecord.nivelEnsino,
    opcaoNivel: safeTrim(rawRecord.opcaoNivel, '') || undefined,
    escalaAvaliacao: rawRecord.escalaAvaliacao,
    classe,
    turma,
    sala: fallbackSala,
    turno: normalizeTurno(rawRecord.turno),
    anoLectivo: safeTrim(rawRecord.anoLectivo, '2026/2027'),
    regimeClasse: normalizeRegimeClasse(rawRecord.regimeClasse),
    disciplina,
    trimestresSubmetidos,
    status,
    updatedAt: safeTrim(rawRecord.updatedAt, new Date().toISOString()),
    _updatedAt:
      typeof rawRecord._updatedAt === 'number' && Number.isFinite(rawRecord._updatedAt)
        ? rawRecord._updatedAt
        : Date.now(),
    launchedByLeadership: rawRecord.launchedByLeadership,
    lastEditedByName: safeTrim(rawRecord.lastEditedByName, '') || undefined,
    lastEditedByRole: safeTrim(rawRecord.lastEditedByRole, '') || undefined,
    rows: sanitizedRows,
  };

  if (typeof (rawRecord as any).schoolId === 'string' && (rawRecord as any).schoolId.trim()) {
    (sanitizedRecord as any).schoolId = (rawRecord as any).schoolId.trim();
  }
  const submitRegime = (rawRecord as any).regimePedagogico ?? (rawRecord as any).regime_pedagogico;
  if (typeof submitRegime === 'string' && submitRegime.trim()) {
    (sanitizedRecord as any).regimePedagogico = submitRegime.trim();
    (sanitizedRecord as any).regime_pedagogico = submitRegime.trim();
  }
  if (typeof (rawRecord as any).turmaId === 'string' && (rawRecord as any).turmaId.trim()) {
    (sanitizedRecord as any).turmaId = (rawRecord as any).turmaId.trim();
  }

  return {
    ok: true,
    sanitizedRecord,
    removedInvalidRows,
    errors: [],
  };
}
