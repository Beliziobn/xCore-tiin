import { getStoredStudents } from './studentStorage';
import { ALL_SCHOOL_CLASSES, STANDARD_TURMAS } from '../data/classesConfig';
import { resolveSchoolDirectorName, resolveSchoolSubdirectorPedagogicoName } from './authApprovalStorage';
import {
  areSameCanonicalSchool,
  doesStudentBelongToSchool,
  isPlaceholderSchoolName,
  resolveCanonicalSchool,
} from './schoolMatcher';
import { isBannedSchoolOrEntity, isEntityTombstoned } from './firestoreSync';
import {
  isFifthOrSixthClass,
  normalizeRegimePedagogico,
  type RegimePedagogico,
} from '../data/educationStructure';

export interface TurmaStudentItem {
  id: string;
  numeroOrdem: number;
  codigoMatricula: string;
  nomeCompleto: string;
  genero: 'M' | 'F';
  dataNascimento: string;
  idade: number;
  tipoDocumento: string;
  numeroDocumento: string;
  temDocumento: boolean;
  albinismo?: boolean;
  classe?: string;
  turma?: string;
  escola?: string;
  encarregado: string;
  telefone: string;
  condicaoMatricula: 'Novo' | 'Repetente' | 'Transferido';
  endereco: string;
  sala?: string;
  turno?: string;
  observacoes?: string;
  turmaId?: string;
  regimePedagogico?: RegimePedagogico;
  nivelEnsino?: string;
}

export const ALL_FILTER_SENTINEL = 'ALL';

export function isAllFilterValue(value?: string | null): boolean {
  const clean = String(value || '').trim().toLowerCase();
  return (
    clean === 'all' ||
    clean === 'todas' ||
    clean === 'todos' ||
    clean === 'todas as classes' ||
    clean === 'todas as turmas' ||
    clean === 'todas as escolas' ||
    clean === 'todos os alunos'
  );
}

export interface TurmaStats {
  total: number;
  meninos: number;
  meninas: number;
  percentualM: string;
  percentualF: string;
  comDocumentos: number;
  semDocumentos: number;
  repetentes: number;
  idadeMedia: string;
}

export interface TurmaMetadata {
  pais: string;
  ministerio: string;
  provincia: string;
  municipio: string;
  direccao: string;
  escola: string;
  anoLectivo: string;
  classe: string;
  turma: string;
  turno: string;
  sala: string;
  professorTitular: string;
  diretorEscola: string;
  subdiretorPedagogico: string;
  dataEmissao: string;
  codigoAutenticacao: string;
}

export interface TurmaStudentListResult {
  metadata: TurmaMetadata;
  students: TurmaStudentItem[];
  stats: TurmaStats;
}

/**
 * Normalizes class strings so "4ª", "4ª Classe", "4.ª Classe", "Classe de Iniciação",
 * "10.ª Classe" .. "13.ª Classe", "Etapa 1", etc. match consistently.
 */
export function normalizeClasseName(c: unknown): string {
  const str = typeof c === 'string' ? c : typeof c === 'number' && Number.isFinite(c) ? String(c) : '';
  if (!str || !str.trim()) return '';
  const clean = str.trim();
  const low = clean.toLowerCase();

  // If formatted like "4.ª Classe - Turma B", extract only the class portion
  const splitParts = clean.split(/\s+-\s+/);
  if (splitParts.length > 1 && /turma/i.test(splitParts[splitParts.length - 1])) {
    return normalizeClasseName(splitParts.slice(0, -1).join(' - '));
  }

  if (low.includes('iniciação especial') || low.includes('iniciacao especial')) {
    return 'Iniciação Especial';
  }
  if (
    low.includes('iniciação') ||
    low.includes('iniciacao') ||
    low.includes('pré-escolar') ||
    low.includes('pre-escolar')
  ) {
    return 'Iniciação';
  }

  // PRAEER (1.ª, 2.ª e 3.ª Etapa) — MUST run BEFORE numeric 1ª–13ª classe regexes
  // so "1.ª Etapa", "2.ª Etapa", "3.ª Etapa" never collapse into "1ª/2ª/3ª Classe"
  if (low.includes('praeer') || low.includes('praaer') || low.includes('etapa')) {
    if (/(?:\b3\b|3\s*[.ªaºo]|etapa\s*3|\biii\b)/i.test(clean)) return 'PRAEER Etapa 3';
    if (/(?:\b2\b|2\s*[.ªaºo]|etapa\s*2|\bii\b)/i.test(clean)) return 'PRAEER Etapa 2';
    return 'PRAEER Etapa 1';
  }

  // Módulos (Ensino Primário de Adultos) — run BEFORE numeric regexes too
  if (low.includes('módulo') || low.includes('modulo')) {
    if (/(?:\b3\b|3\s*[.ºoªa]|m[oó]dulo\s*3|\biii\b)/i.test(clean)) return 'Módulo 3';
    if (/(?:\b2\b|2\s*[.ºoªa]|m[oó]dulo\s*2|\bii\b)/i.test(clean)) return 'Módulo 2';
    return 'Módulo 1';
  }

  if (low.includes('1.º ano') || low.includes('1º ano') || /\b(?:1|i)\s*[.ºo°]?\s*ano\b/i.test(clean)) {
    return '1.º Ano';
  }
  if (low.includes('2.º ano') || low.includes('2º ano') || /\b(?:2|ii)\s*[.ºo°]?\s*ano\b/i.test(clean)) {
    return '2.º Ano';
  }

  // Check two-digit classes BEFORE single-digit classes so "11.ª" never matches "1ª"
  if (/\b13[ªaºo.]*/i.test(clean)) return '13ª Classe';
  if (/\b12[ªaºo.]*/i.test(clean)) return '12ª Classe';
  if (/\b11[ªaºo.]*/i.test(clean)) return '11ª Classe';
  if (/\b10[ªaºo.]*/i.test(clean)) return '10ª Classe';

  if (/\b1\s*[.ªaºo]/i.test(clean) && !/ano/i.test(clean)) return '1ª Classe';
  if (/\b2\s*[.ªaºo]/i.test(clean) && !/ano/i.test(clean)) return '2ª Classe';
  if (/\b3\s*[.ªaºo]/i.test(clean) && !/ano/i.test(clean)) return '3ª Classe';
  if (/\b4\s*[.ªaºo]/i.test(clean) && !/ano/i.test(clean)) return '4ª Classe';
  if (/\b5\s*[.ªaºo]/i.test(clean) && !/ano/i.test(clean)) return '5ª Classe';
  if (/\b6\s*[.ªaºo]/i.test(clean) && !/ano/i.test(clean)) return '6ª Classe';
  if (/\b7\s*[.ªaºo]/i.test(clean) && !/ano/i.test(clean)) return '7ª Classe';
  if (/\b8\s*[.ªaºo]/i.test(clean) && !/ano/i.test(clean)) return '8ª Classe';
  if (/\b9\s*[.ªaºo]/i.test(clean) && !/ano/i.test(clean)) return '9ª Classe';

  // Bare digit classes ("1".."13")
  if (/^\d{1,2}$/.test(clean)) {
    return `${clean}ª Classe`;
  }

  return clean;
}

/**
 * Normalizes turma strings so "Turma 1" or "1" or "A" -> "Turma A",
 * "Turma B" / "2" -> "Turma B", etc., without false positives on the 'a' inside "turma".
 */
export function normalizeTurmaName(t: unknown): string {
  const str = typeof t === 'string' ? t : typeof t === 'number' && Number.isFinite(t) ? String(t) : '';
  if (!str || !str.trim()) return 'Turma A';
  let clean = str.trim();

  // Handle composite teacher format like "4.ª Classe - Turma B"
  const turmaSegmentMatch = clean.match(/turma\s+([a-f1-6])\b/i);
  if (turmaSegmentMatch) {
    clean = turmaSegmentMatch[1];
  } else {
    clean = clean.replace(/^turma\s+/i, '').trim();
  }

  const upper = clean.toUpperCase();
  if (upper === '1' || upper === 'A') return 'Turma A';
  if (upper === '2' || upper === 'B') return 'Turma B';
  if (upper === '3' || upper === 'C') return 'Turma C';
  if (upper === '4' || upper === 'D') return 'Turma D';
  if (upper === '5' || upper === 'E') return 'Turma E';
  if (upper === '6' || upper === 'F') return 'Turma F';

  if (/^turma\s+/i.test(str.trim())) return str.trim();
  return `Turma ${clean}`;
}

function safeReadLocalArray(key: string): any[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return [];
  }
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      localStorage.removeItem(key);
      return [];
    }
    return parsed;
  } catch {
    try {
      localStorage.removeItem(key);
    } catch {}
    return [];
  }
}

function computeAgeFromDob(dob?: string): number {
  if (!dob) return 9;
  const parsed = new Date(dob);
  if (Number.isNaN(parsed.getTime())) return 9;
  const now = new Date();
  let age = now.getFullYear() - parsed.getFullYear();
  const m = now.getMonth() - parsed.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < parsed.getDate())) {
    age--;
  }
  return Math.max(1, age);
}

function resolveCondicaoLabel(rawCondicao?: string, transferido?: boolean, alunoRepetente?: boolean): 'Novo' | 'Repetente' | 'Transferido' {
  if (transferido) return 'Transferido';
  const low = (rawCondicao || '').trim().toLowerCase();
  if (alunoRepetente || low === 'repetente') return 'Repetente';
  if (low === 'transferido') return 'Transferido';
  return 'Novo';
}

export type TurmaDocFilter = 'all' | 'with-docs' | 'without-docs' | 'albino';

export interface GetTurmaStudentsOptions {
  schoolId?: string;
  schoolName?: string;
  gradeClass?: string;
  turma?: string;
  regimePedagogico?: RegimePedagogico | string | null;
  turmaId?: string;
  docFilter?: TurmaDocFilter;
  searchTerm?: string;
  extraStudents?: any[];
  minStudents?: number;
  maxStudents?: number;
  sortByAZ?: boolean;
  professorTitular?: string;
}

/**
 * Returns dynamic class and turma options combining standard catalog options
 * with any classes/turmas present on live registered students (both React state and localStorage).
 */
export function getAvailableClassesAndTurmasFromStudents(extraStudents: any[] = []): {
  classes: string[];
  turmas: string[];
} {
  const classSet = new Set<string>(ALL_SCHOOL_CLASSES);
  const turmaSet = new Set<string>(STANDARD_TURMAS);

  const inspectRecord = (item: any) => {
    if (!item || typeof item !== 'object' || isBannedSchoolOrEntity(item)) return;
    const rawCls =
      item.classeEtapaModulo ||
      item.classe ||
      item.gradeClass ||
      item.registrationData?.classeEtapaModulo ||
      item.registrationData?.classe ||
      '';
    const rawTur = item.turma || item.registrationData?.turma || '';

    const normCls = normalizeClasseName(rawCls || rawTur);
    if (normCls && !isAllFilterValue(normCls)) classSet.add(normCls);

    if (rawTur) {
      const normTur = normalizeTurmaName(rawTur);
      if (normTur && !isAllFilterValue(normTur)) turmaSet.add(normTur);
    }
  };

  if (Array.isArray(extraStudents)) {
    extraStudents.forEach(inspectRecord);
  }
  getStoredStudents().forEach(inspectRecord);
  safeReadLocalArray('ucore_admin_students').forEach(inspectRecord);
  safeReadLocalArray('ucore_director_students').forEach(inspectRecord);
  safeReadLocalArray('ucore_teacher_students').forEach(inspectRecord);

  return {
    classes: Array.from(classSet),
    turmas: Array.from(turmaSet),
  };
}

function normalizeStudentDedupeName(name: string): string {
  return String(name || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

/**
 * Retrieves the complete, official student roster for a specific turma and class,
 * strictly including only real registered/synced students (from localStorage + Firestore sync)
 * belonging to the target school, classe, and turma, organized alphabetically from A to Z.
 */
export function getStudentsForTurma(options: GetTurmaStudentsOptions = {}): TurmaStudentListResult {
  const isAllClasses = isAllFilterValue(options.gradeClass);
  const isAllTurmas = isAllFilterValue(options.turma);
  const normalizedClass = isAllClasses
    ? 'Todas as Classes'
    : normalizeClasseName(options.gradeClass || '4ª Classe') || '4ª Classe';
  const normalizedTurma = isAllTurmas
    ? 'Todas as Turmas'
    : normalizeTurmaName(options.turma || 'Turma A');
  const parsedSchools = safeReadLocalArray('ucore_admin_schools');

  const rawSchoolFilter = isAllFilterValue(options.schoolName)
    ? ''
    : (options.schoolName || '').trim();
  const rawSchoolId = isAllFilterValue(options.schoolId) ? '' : (options.schoolId || '').trim();
  const canonicalSchool = resolveCanonicalSchool(parsedSchools, {
    schoolId: rawSchoolId || undefined,
    schoolName: !isPlaceholderSchoolName(rawSchoolFilter) ? rawSchoolFilter : undefined,
  });

  const effectiveTargetName = canonicalSchool?.name || rawSchoolFilter;
  const effectiveTargetId = canonicalSchool?.id || rawSchoolId;
  let resolvedSchoolName =
    effectiveTargetName && !isPlaceholderSchoolName(effectiveTargetName)
      ? effectiveTargetName
      : isAllFilterValue(options.schoolName)
      ? 'Todas as Escolas'
      : 'Unidade Escolar';

  const hasExplicitSchoolFilter = Boolean(
    !isAllFilterValue(options.schoolName) &&
      (effectiveTargetId ||
        (effectiveTargetName &&
          !isPlaceholderSchoolName(effectiveTargetName) &&
          effectiveTargetName !== 'Unidade Escolar Municipal' &&
          effectiveTargetName !== 'Unidade Escolar Municipal de Quêssua' &&
          effectiveTargetName !== 'Unidade Escolar da Direção'))
  );

  const targetSchoolObj = hasExplicitSchoolFilter
    ? { id: effectiveTargetId || undefined, name: effectiveTargetName || undefined }
    : undefined;

  // Gather exclusively real registered/synced students across React props + live storages (zero static fixtures)
  const extraStudents = Array.isArray(options.extraStudents) ? options.extraStudents : [];
  const storedDetailed = getStoredStudents();
  const localAdminStudents = safeReadLocalArray('ucore_admin_students');
  const localDirectorStudents = safeReadLocalArray('ucore_director_students');
  const localTeacherStudents = safeReadLocalArray('ucore_teacher_students');

  const targetRegime56: RegimePedagogico | undefined =
    !isAllClasses && isFifthOrSixthClass(normalizedClass) && options.regimePedagogico
      ? normalizeRegimePedagogico(options.regimePedagogico, 'REGIME_REGULAR')
      : undefined;
  const targetTurmaId = String(options.turmaId || '').trim();
  const docFilter: TurmaDocFilter = options.docFilter || 'all';
  const searchTermLower = String(options.searchTerm || '').trim().toLowerCase();

  // Verificar se existem ambos os regimes registados para a mesma (Classe, Turma) nesta escola
  let hasRegularPeerForSameTurma = false;
  if (targetRegime56 === 'MONODOCENCIA_ASSISTIDA' && !isAllTurmas && typeof localStorage !== 'undefined') {
    try {
      const rawRealTurmas = localStorage.getItem('sigre_real_turmas_v1');
      if (rawRealTurmas) {
        const parsedTurmas = JSON.parse(rawRealTurmas);
        if (Array.isArray(parsedTurmas)) {
          hasRegularPeerForSameTurma = parsedTurmas.some((t: any) => {
            if (!t || String(t.status || '').toLowerCase() === 'inativa') return false;
            if (normalizeClasseName(t.classe) !== normalizedClass) return false;
            if (normalizeTurmaName(t.designacao || t.nome || '') !== normalizedTurma) return false;
            if (targetSchoolObj) {
              const tSchoolId = String(t.schoolId || t.school_id || '').trim();
              const tSchoolName = String(t.schoolName || t.school_name || '').trim();
              const byId = Boolean(effectiveTargetId && tSchoolId && effectiveTargetId === tSchoolId);
              const byName = Boolean(
                effectiveTargetName &&
                  tSchoolName &&
                  areSameCanonicalSchool(
                    { id: tSchoolId || undefined, name: tSchoolName },
                    { id: effectiveTargetId || undefined, name: effectiveTargetName }
                  )
              );
              if (!byId && !byName) return false;
            }
            const tReg = t.regimePedagogico || t.regime_pedagogico;
            const tNivel = t.nivelEnsino || t.nivel_ensino;
            const resolvedTReg = tReg
              ? normalizeRegimePedagogico(tReg, 'REGIME_REGULAR')
              : tNivel === 'primario_monodocencia_assistida'
                ? 'MONODOCENCIA_ASSISTIDA'
                : 'REGIME_REGULAR';
            return resolvedTReg === 'REGIME_REGULAR';
          });
        }
      }
    } catch {}
  }

  const collectedMap = new Map<string, TurmaStudentItem>();
  const idToKey = new Map<string, string>();
  const docToKey = new Map<string, string>();
  let detectedTurno = '';
  let detectedSala = '';
  let detectedSchool = '';

  const addStudentCandidate = (candidate: any) => {
    if (!candidate || typeof candidate !== 'object') return;
    if (isBannedSchoolOrEntity(candidate)) return;

    const reg =
      candidate.registrationData && typeof candidate.registrationData === 'object'
        ? candidate.registrationData
        : null;
    if (reg && isBannedSchoolOrEntity(reg)) return;

    const rawName = (
      candidate.nomeCompleto ||
      candidate.name ||
      reg?.nomeCompleto ||
      reg?.name ||
      ''
    ).trim();
    if (!rawName) return;

    const rawId = String(candidate.id || reg?.id || '').trim();
    if (
      (rawId && isEntityTombstoned('students', rawId)) ||
      isEntityTombstoned('students', rawName)
    ) {
      return;
    }

    const rawTurmaField = String(candidate.turma || reg?.turma || '').trim();
    const rawClassField = String(
      candidate.classeEtapaModulo ||
      candidate.classe ||
      candidate.gradeClass ||
      reg?.classeEtapaModulo ||
      reg?.classe ||
      ''
    ).trim();

    // If rawClassField is missing but rawTurmaField is composite ("4.ª Classe - Turma B")
    const candClass = normalizeClasseName(rawClassField || rawTurmaField);
    const candTurma = normalizeTurmaName(rawTurmaField || 'Turma A');

    if (!isAllClasses && candClass !== normalizedClass) {
      return;
    }
    if (!isAllTurmas && candTurma !== normalizedTurma) {
      return;
    }

    const candTurmaId = String(
      candidate.turmaId || candidate.turma_id || reg?.turmaId || reg?.turma_id || ''
    ).trim();
    const candRawRegime =
      candidate.regimePedagogico ||
      candidate.regime_pedagogico ||
      reg?.regimePedagogico ||
      reg?.regime_pedagogico;
    const candNivel =
      candidate.nivelEnsino ||
      candidate.nivel_ensino ||
      reg?.nivelEnsino ||
      reg?.nivel_ensino;
    const candExplicitRegime: RegimePedagogico | undefined = candRawRegime
      ? normalizeRegimePedagogico(candRawRegime, 'REGIME_REGULAR')
      : candNivel === 'primario_monodocencia_assistida'
        ? 'MONODOCENCIA_ASSISTIDA'
        : candNivel === 'primario_regular'
          ? 'REGIME_REGULAR'
          : undefined;

    if (targetTurmaId && candTurmaId && candTurmaId !== targetTurmaId) {
      return;
    }
    if (targetRegime56) {
      if (candExplicitRegime && candExplicitRegime !== targetRegime56) {
        return;
      }
      if (
        !candExplicitRegime &&
        !candTurmaId &&
        targetRegime56 === 'MONODOCENCIA_ASSISTIDA' &&
        hasRegularPeerForSameTurma
      ) {
        return;
      }
    }

    const candidateEscola = String(
      candidate.escola ||
      candidate.nomeEscola ||
      candidate.schoolName ||
      reg?.escola ||
      reg?.nomeEscola ||
      ''
    ).trim();
    const candidateSchoolId = String(
      candidate.schoolId || reg?.schoolId || ''
    ).trim();
    if (candidateEscola && isBannedSchoolOrEntity(candidateEscola)) return;

    if (targetSchoolObj) {
      if (
        !doesStudentBelongToSchool(
          {
            schoolId: candidateSchoolId || undefined,
            schoolName: candidateEscola || undefined,
            escola: candidateEscola || undefined,
            registrationData: reg
              ? {
                  schoolId: reg.schoolId,
                  escola: reg.escola,
                }
              : undefined,
          },
          targetSchoolObj,
          parsedSchools.length > 0 ? parsedSchools : undefined
        )
      ) {
        return;
      }
    }

    const rawDocType = candidate.tipoDocumento || candidate.documentType || reg?.tipoDocumento;
    const hasDocs =
      candidate.hasDocuments ??
      candidate.temDocumentos ??
      candidate.possuiDocumento ??
      (rawDocType ? String(rawDocType).trim().toLowerCase() !== 'sem documento' : true);
    const isAlbino = Boolean(candidate.albinismo || reg?.albinismo);

    if (docFilter === 'with-docs' && !hasDocs) return;
    if (docFilter === 'without-docs' && hasDocs) return;
    if (docFilter === 'albino' && !isAlbino) return;

    const encarregadoVal =
      candidate.encarregado ||
      candidate.guardianName ||
      candidate.guardian ||
      reg?.encarregado ||
      'Encarregado Institucional';
    const enderecoVal =
      candidate.endereco ||
      candidate.location ||
      reg?.endereco ||
      'Quêssua, Malanje';
    const rawCodigoInput = candidate.codigoMatricula || reg?.codigoMatricula || '';
    const numDocInput = candidate.numeroDocumento || reg?.numeroDocumento || '';

    if (searchTermLower) {
      const haystack = `${rawName} ${encarregadoVal} ${candidateEscola} ${enderecoVal} ${candClass} ${candTurma} ${rawCodigoInput} ${numDocInput}`.toLowerCase();
      if (!haystack.includes(searchTermLower)) {
        return;
      }
    }

    const normNameKey = normalizeStudentDedupeName(rawName);
    const cleanDocKey = String(numDocInput || '')
      .replace(/[\s./-]+/g, '')
      .trim()
      .toUpperCase();
    const validDocKey =
      cleanDocKey && cleanDocKey !== 'SEMDOCUMENTO' && cleanDocKey !== 'REGULARIZADO' && cleanDocKey !== 'EMEMISSAO'
        ? cleanDocKey
        : '';
    const scopedCompositeKey = `${normNameKey}::${candClass || ''}::${candTurma || ''}::${normalizeStudentDedupeName(candidateSchoolId || candidateEscola)}`;
    const dedupeKey =
      (rawId && idToKey.get(rawId)) ||
      (validDocKey && docToKey.get(`${validDocKey}::${normNameKey}`)) ||
      (isAllClasses || isAllTurmas || !hasExplicitSchoolFilter ? scopedCompositeKey : normNameKey);
    const existing = collectedMap.get(dedupeKey);

    const rawGender = String(candidate.genero || candidate.gender || reg?.genero || '').trim().toLowerCase();
    const resolvedGenero: 'M' | 'F' =
      rawGender === 'm' || rawGender === 'masculino'
        ? 'M'
        : rawGender === 'f' || rawGender === 'feminino'
        ? 'F'
        : ['a', 'e', 'ia'].some((end) => rawName.split(' ')[0].toLowerCase().endsWith(end))
        ? 'F'
        : 'M';

    const tipoDoc = rawDocType || existing?.tipoDocumento || (hasDocs ? 'BI' : 'Pendente de Certidão');
    const numDoc =
      numDocInput ||
      existing?.numeroDocumento ||
      (hasDocs ? 'Regularizado' : 'Em emissão');

    const dob = candidate.dataNascimento || reg?.dataNascimento || existing?.dataNascimento || '';
    const numericAge = Number(candidate.idade ?? candidate.age ?? reg?.idade);
    const resolvedAge =
      Number.isFinite(numericAge) && numericAge > 0
        ? numericAge
        : existing?.idade || computeAgeFromDob(dob);

    const rawCodigo = rawCodigoInput || existing?.codigoMatricula || '';
    const condicao = resolveCondicaoLabel(
      candidate.condicaoMatricula || reg?.condicaoMatricula || existing?.condicaoMatricula,
      Boolean(candidate.transferido || reg?.transferido),
      Boolean(candidate.alunoRepetente || reg?.alunoRepetente)
    );

    const candidateTurno = candidate.turno || candidate.periodo || reg?.turno || reg?.periodo;
    const candidateSala = candidate.sala || candidate.room || reg?.sala;
    if (!detectedTurno && candidateTurno) detectedTurno = String(candidateTurno);
    if (!detectedSala && candidateSala) detectedSala = String(candidateSala);
    if (
      !detectedSchool &&
      candidateEscola &&
      !isPlaceholderSchoolName(candidateEscola)
    ) {
      detectedSchool = String(candidateEscola);
    }

    const stableId = rawId || existing?.id || `st_${dedupeKey.replace(/[^a-z0-9]+/g, '_')}`;
    if (rawId) {
      idToKey.set(rawId, dedupeKey);
    }
    if (validDocKey) {
      docToKey.set(`${validDocKey}::${normNameKey}`, dedupeKey);
    }

    collectedMap.set(dedupeKey, {
      id: stableId,
      numeroOrdem: existing?.numeroOrdem || 0,
      codigoMatricula: rawCodigo,
      nomeCompleto: rawName,
      genero: resolvedGenero,
      dataNascimento: dob,
      idade: resolvedAge,
      tipoDocumento: tipoDoc,
      numeroDocumento: numDoc,
      temDocumento: Boolean(hasDocs),
      albinismo: isAlbino || existing?.albinismo,
      classe: candClass || existing?.classe,
      turma: candTurma || existing?.turma,
      escola: candidateEscola || existing?.escola,
      encarregado: encarregadoVal || existing?.encarregado || 'Encarregado Institucional',
      telefone: candidate.telefone || candidate.phone || reg?.telefone || existing?.telefone || '',
      condicaoMatricula: condicao,
      endereco: enderecoVal || existing?.endereco || 'Quêssua, Malanje',
      sala: candidateSala ? String(candidateSala) : existing?.sala,
      turno: candidateTurno ? String(candidateTurno) : existing?.turno,
      observacoes: candidate.observacoes || reg?.observacoes || existing?.observacoes,
      ...(candTurmaId || existing?.turmaId ? { turmaId: candTurmaId || existing?.turmaId } : {}),
      ...(candExplicitRegime || existing?.regimePedagogico
        ? { regimePedagogico: candExplicitRegime || existing?.regimePedagogico }
        : {}),
      ...(candNivel || existing?.nivelEnsino ? { nivelEnsino: String(candNivel || existing?.nivelEnsino) } : {}),
    });
  };

  extraStudents.forEach(addStudentCandidate);
  localTeacherStudents.forEach(addStudentCandidate);
  localDirectorStudents.forEach(addStudentCandidate);
  localAdminStudents.forEach(addStudentCandidate);
  storedDetailed.forEach(addStudentCandidate);

  // Strict A-Z sorting
  const studentList = Array.from(collectedMap.values());
  studentList.sort((a, b) =>
    a.nomeCompleto.localeCompare(b.nomeCompleto, 'pt-PT', { sensitivity: 'base' })
  );

  // Assign sequential number based on strict alphabetical A-Z order, preserving registered matrícula codes
  studentList.forEach((st, idx) => {
    st.numeroOrdem = idx + 1;
    if (!st.codigoMatricula) {
      st.codigoMatricula = `MAT-2026/${String(idx + 1).padStart(3, '0')}`;
    }
  });

  // Compute accurate statistics
  const total = studentList.length;
  const meninos = studentList.filter((s) => s.genero === 'M').length;
  const meninas = studentList.filter((s) => s.genero === 'F').length;
  const comDocumentos = studentList.filter((s) => s.temDocumento).length;
  const semDocumentos = total - comDocumentos;
  const repetentes = studentList.filter((s) => s.condicaoMatricula === 'Repetente').length;
  const avgAge =
    total > 0 ? (studentList.reduce((acc, s) => acc + s.idade, 0) / total).toFixed(1) : '0';

  const stats: TurmaStats = {
    total,
    meninos,
    meninas,
    percentualM: total > 0 ? `${Math.round((meninos / total) * 100)}%` : '0%',
    percentualF: total > 0 ? `${Math.round((meninas / total) * 100)}%` : '0%',
    comDocumentos,
    semDocumentos,
    repetentes,
    idadeMedia: `${avgAge} anos`,
  };

  if (
    !isAllFilterValue(options.schoolName) &&
    (!options.schoolName || isPlaceholderSchoolName(options.schoolName)) &&
    detectedSchool &&
    !isPlaceholderSchoolName(detectedSchool)
  ) {
    resolvedSchoolName = detectedSchool;
  } else if (!isAllFilterValue(options.schoolName) && parsedSchools.length > 0) {
    const canonical = resolveCanonicalSchool(parsedSchools, {
      schoolId: effectiveTargetId || undefined,
      schoolName: resolvedSchoolName,
    });
    if (canonical?.name) {
      resolvedSchoolName = canonical.name;
    }
  }

  const room = isAllClasses || isAllTurmas
    ? 'Todas'
    : detectedSala || (normalizedTurma.includes('A') ? 'Sala 01' : 'Sala 02');
  const shift = isAllClasses || isAllTurmas
    ? 'Todos os turnos'
    : detectedTurno ||
      (normalizedTurma.includes('B') ? 'Tarde (13h00 - 17h30)' : 'Manhã (07h30 - 12h30)');

  // Resolve real assigned teacher for this class/turma/school if registered
  let resolvedTeacherName = '';
  try {
    const rawClasses = localStorage.getItem('ucore_director_classes');
    const parsedClasses = rawClasses ? JSON.parse(rawClasses) : [];
    if (Array.isArray(parsedClasses)) {
      const mc = parsedClasses.find((c: any) => {
        if (!c) return false;
        if (normalizeClasseName(c.name || c.gradeLevel || c.classe || '') !== normalizedClass) return false;
        if (hasExplicitSchoolFilter && c.schoolName && !isPlaceholderSchoolName(c.schoolName)) {
          return areSameCanonicalSchool({ name: c.schoolName }, { name: resolvedSchoolName });
        }
        return true;
      });
      const td = Array.isArray(mc?.turmasDetails)
        ? mc.turmasDetails.find((x: any) => x && normalizeTurmaName(x.name) === normalizedTurma)
        : undefined;
      const cand = td?.responsibleTeacherName || mc?.teacherName || '';
      if (cand && !String(cand).toLowerCase().includes('sem professor') && !String(cand).toLowerCase().includes('santar goes')) {
        resolvedTeacherName = String(cand).trim();
      }
    }
    if (!resolvedTeacherName) {
      const rawTeachers = localStorage.getItem('ucore_registered_teachers_v2') || localStorage.getItem('ucore_admin_teachers');
      const parsedTeachers = rawTeachers ? JSON.parse(rawTeachers) : [];
      if (Array.isArray(parsedTeachers)) {
        const mt = parsedTeachers.find((t: any) => {
          if (!t || t.status === 'Inativo') return false;
          const tSchool = t.nomeEscola || t.schoolName || '';
          if (hasExplicitSchoolFilter && tSchool && !isPlaceholderSchoolName(tSchool)) {
            if (!areSameCanonicalSchool({ name: tSchool }, { name: resolvedSchoolName })) return false;
          }
          if (Array.isArray(t.assignedTurmas) && t.assignedTurmas.length > 0) {
            return t.assignedTurmas.some(
              (a: any) =>
                normalizeClasseName(a.gradeClass) === normalizedClass &&
                normalizeTurmaName(a.turma) === normalizedTurma
            );
          }
          return (
            normalizeClasseName(t.primaryGradeClass || t.gradeClass || '') === normalizedClass &&
            normalizeTurmaName(t.primaryTurma || t.turma || '') === normalizedTurma
          );
        });
        const candName = mt?.nomeCompleto || mt?.name || '';
        if (candName && !String(candName).toLowerCase().includes('santar goes')) {
          resolvedTeacherName = String(candName).trim();
        }
      }
    }
  } catch {}

  const teacher =
    resolvedTeacherName ||
    (options.professorTitular &&
    !options.professorTitular.toLowerCase().includes('professor(a) titular')
      ? options.professorTitular.trim()
      : '') ||
    (isAllClasses || isAllTurmas ? 'Equipa Docente / Direcção' : 'Sem docente atribuído');

  const monthsPt = [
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
  const now = new Date();
  const dataEmissao = `${now.getDate()} de ${monthsPt[now.getMonth()]} de ${now.getFullYear()}`;

  const safeClsCode = normalizedClass.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase();
  const safeTurCode = normalizedTurma.replace(/[^a-zA-Z0-9]/g, '').slice(0, 3).toUpperCase();
  const codigoAutenticacao = `MED-AO/MAL-QSS-2026-${safeClsCode}-${safeTurCode}-${Math.floor(1000 + Math.random() * 9000)}`;

  const resolvedDirector = resolveSchoolDirectorName(null, resolvedSchoolName);
  const resolvedSubdirector = resolveSchoolSubdirectorPedagogicoName(null, resolvedSchoolName);

  const metadata: TurmaMetadata = {
    pais: 'REPÚBLICA DE ANGOLA',
    ministerio: 'MINISTÉRIO DA EDUCAÇÃO',
    provincia: 'GOVERNO PROVINCIAL DE MALANJE',
    municipio: 'ADMINISTRAÇÃO MUNICIPAL DE QUÊSSUA',
    direccao: 'DIRECÇÃO MUNICIPAL DA EDUCAÇÃO',
    escola: resolvedSchoolName,
    anoLectivo: '2026/2027',
    classe: normalizedClass,
    turma: normalizedTurma,
    turno: shift,
    sala: room,
    professorTitular: teacher,
    diretorEscola: resolvedDirector,
    subdiretorPedagogico: resolvedSubdirector,
    dataEmissao,
    codigoAutenticacao,
  };

  return {
    metadata,
    students: studentList,
    stats,
  };
}
