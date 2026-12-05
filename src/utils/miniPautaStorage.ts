import {
  saveMiniPautaToFirestore,
  isBannedSchoolOrEntity,
  isEntityTombstoned,
} from './firestoreSync';
import { areSameCanonicalSchool, isPlaceholderSchoolName, resolveCanonicalSchool } from './schoolMatcher';
import {
  getStudentsForTurma,
  normalizeClasseName,
  normalizeTurmaName,
  type TurmaStudentItem,
} from './turmaStudentsService';
import {
  getStoredTeachers,
  isSubdirectorOrNonTeachingRole,
  stripTeacherIdPrefix,
  isSameCanonicalTeacher,
} from './teacherStorage';
import { resolveSchoolDirectorName, resolveSchoolSubdirectorPedagogicoName } from './authApprovalStorage';
import { getAngolaEmblemPngDataUrl } from './angolaEmblem';

export type ClassGradingScaleType = 'qualitativo' | 'escala_0_10' | 'escala_0_20';

export type QualitativeRatingLabel =
  | 'Muito Bom'
  | 'Bom'
  | 'Suficiente'
  | 'Mau'
  | 'Péssimo';

export interface ClassGradingScaleConfig {
  type: ClassGradingScaleType;
  scaleType: ClassGradingScaleType;
  min: number;
  max: number;
  maxNumeric: number;
  passingScore: number;
  minPassNumeric: number;
  honorScore: number;
  badgeLabel: string;
  badgeText: string;
  shortScaleLabel: string;
  description: string;
}

export const QUALITATIVE_SCALE_OPTIONS: {
  label: QualitativeRatingLabel;
  sigla: 'MB' | 'B' | 'S' | 'M' | 'P';
  shortLabel: 'MB' | 'B' | 'S' | 'M' | 'P';
  score: number;
  isPositive: boolean;
}[] = [
  { label: 'Muito Bom', sigla: 'MB', shortLabel: 'MB', score: 5, isPositive: true },
  { label: 'Bom', sigla: 'B', shortLabel: 'B', score: 4, isPositive: true },
  { label: 'Suficiente', sigla: 'S', shortLabel: 'S', score: 3, isPositive: true },
  { label: 'Mau', sigla: 'M', shortLabel: 'M', score: 2, isPositive: false },
  { label: 'Péssimo', sigla: 'P', shortLabel: 'P', score: 1, isPositive: false },
];

/**
 * Grelha oficial de disciplinas do Sistema de Educação e Ensino de Angola (MED / INIDE):
 * - Classe de Iniciação (Educação Pré-Escolar):
 *   Comunicação Linguística, Representação Matemática, Meio Físico e Social, Expressão Manual e Plástica, Expressão Musical, Expressão Motora
 * - 1ª, 2ª, 3ª e 4ª Classe (Ensino Primário — 1.º e 2.º Ciclos de Aprendizagem):
 *   Língua Portuguesa, Matemática, Estudo do Meio, Educação Manual e Plástica, Educação Musical, Educação Física
 * - 5ª e 6ª Classe (Ensino Primário — 3.º Ciclo de Aprendizagem):
 *   Língua Portuguesa, Matemática, Ciências da Natureza, História, Geografia, Educação Moral e Cívica, Educação Manual e Plástica, Educação Musical, Educação Física
 * - 7ª, 8ª e 9ª Classe (I.º Ciclo do Ensino Secundário Geral):
 *   Língua Portuguesa, Língua Estrangeira (Inglês), Matemática, Biologia, Física, Química, História, Geografia, Educação Moral e Cívica, Educação Visual e Plástica (EVP), Educação Laboral, Educação Física
 * - 10ª, 11ª, 12ª e 13ª Classe (II.º Ciclo do Ensino Secundário):
 *   Língua Portuguesa, Língua Estrangeira (Inglês), Matemática, Física, Química, Biologia, Informática, Filosofia, Educação Física
 * - PRAEER 1ª Etapa e 2ª Etapa (Recuperação do Atraso Escolar — 1ª a 4ª Classe):
 *   Língua Portuguesa, Matemática, Estudo do Meio, Educação Manual e Plástica, Educação Musical, Educação Física
 * - PRAEER 3ª Etapa (Recuperação do Atraso Escolar — 5ª e 6ª Classe):
 *   Língua Portuguesa, Matemática, Ciências da Natureza, História, Geografia, Educação Moral e Cívica, Educação Manual e Plástica, Educação Musical, Educação Física
 * - Módulo 1 e Módulo 2 (Educação de Jovens e Adultos — EJA / PAA):
 *   Língua Portuguesa, Matemática, Estudo do Meio, Educação Moral e Cívica
 * - Módulo 3 (Educação de Jovens e Adultos — EJA / PAA):
 *   Língua Portuguesa, Matemática, Ciências da Natureza, História, Geografia, Educação Moral e Cívica
 */
export function getDisciplinasForClass(classe: string = ''): string[] {
  const norm = classe
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  // Classe de Iniciação / Pré-Escolar (INIDE / MED Angola)
  if (
    norm.includes('iniciacao') ||
    norm.includes('pre-escolar') ||
    norm.includes('pre escolar') ||
    norm === 'pre'
  ) {
    return [
      'Comunicação Linguística',
      'Representação Matemática',
      'Meio Físico e Social',
      'Expressão Manual e Plástica',
      'Expressão Musical',
      'Expressão Motora',
    ];
  }

  // Módulo 1, 2, 3 (Subsistema de Educação de Adultos — EJA / PAA)
  if (norm.includes('modulo')) {
    if (norm.includes('3')) {
      return [
        'Língua Portuguesa',
        'Matemática',
        'Ciências da Natureza',
        'História',
        'Geografia',
        'Educação Moral e Cívica',
      ];
    }
    // Módulo 1 e Módulo 2
    return [
      'Língua Portuguesa',
      'Matemática',
      'Estudo do Meio',
      'Educação Moral e Cívica',
    ];
  }

  // PRAEER Etapa 1, 2, 3
  if (norm.includes('praeer') || norm.includes('praaer') || norm.includes('etapa')) {
    if (norm.includes('3')) {
      return [
        'Língua Portuguesa',
        'Matemática',
        'Ciências da Natureza',
        'História',
        'Geografia',
        'Educação Moral e Cívica',
        'Educação Manual e Plástica',
        'Educação Musical',
        'Educação Física',
      ];
    }
    // PRAEER 1ª Etapa e 2ª Etapa
    return [
      'Língua Portuguesa',
      'Matemática',
      'Estudo do Meio',
      'Educação Manual e Plástica',
      'Educação Musical',
      'Educação Física',
    ];
  }

  // 10ª, 11ª, 12ª, 13ª Classe (II.º Ciclo do Ensino Secundário)
  if (
    norm.startsWith('10') ||
    norm.startsWith('11') ||
    norm.startsWith('12') ||
    norm.startsWith('13') ||
    norm.includes('ii ciclo') ||
    norm.includes('2º ciclo') ||
    norm.includes('2o ciclo')
  ) {
    return [
      'Língua Portuguesa',
      'Língua Estrangeira (Inglês)',
      'Matemática',
      'Física',
      'Química',
      'Biologia',
      'Informática',
      'Filosofia',
      'Educação Física',
    ];
  }

  // 7ª, 8ª, 9ª Classe (I.º Ciclo do Ensino Secundário Geral)
  if (norm.startsWith('7') || norm.startsWith('8') || norm.startsWith('9')) {
    return [
      'Língua Portuguesa',
      'Língua Estrangeira (Inglês)',
      'Matemática',
      'Biologia',
      'Física',
      'Química',
      'História',
      'Geografia',
      'Educação Moral e Cívica',
      'Educação Visual e Plástica (EVP)',
      'Educação Laboral',
      'Educação Física',
    ];
  }

  // 5ª e 6ª Classe (Ensino Primário — 3.º Ciclo de Aprendizagem)
  if (norm.startsWith('5') || norm.startsWith('6')) {
    return [
      'Língua Portuguesa',
      'Matemática',
      'Ciências da Natureza',
      'História',
      'Geografia',
      'Educação Moral e Cívica',
      'Educação Manual e Plástica',
      'Educação Musical',
      'Educação Física',
    ];
  }

  // 1ª, 2ª, 3ª, 4ª Classe (Ensino Primário — 1.º e 2.º Ciclos de Aprendizagem)
  return [
    'Língua Portuguesa',
    'Matemática',
    'Estudo do Meio',
    'Educação Manual e Plástica',
    'Educação Musical',
    'Educação Física',
  ];
}

/**
 * Regras oficiais de avaliação por classe:
 * - Iniciação, 1ª Classe, 2ª Classe -> Qualitativo: Muito Bom, Bom, Suficiente, Mau, Péssimo
 * - 3ª, 4ª, 5ª, 6ª Classe e PRAEER Etapa 1, 2, 3 -> Quantitativo de 0 até 10 (Positiva >= 5)
 * - 7ª, 8ª, 9ª Classe e Módulo 1, 2, 3 -> Quantitativo de 0 até 20 (Positiva >= 10)
 */
export function getGradingScaleForClass(classe: string = ''): ClassGradingScaleConfig {
  const norm = classe
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  // 1. 7ª à 13ª Classe (I e II Ciclo do Ensino Secundário) e Módulos 1, 2, 3 -> 0 a 20 valores
  if (
    norm.startsWith('10') ||
    norm.startsWith('11') ||
    norm.startsWith('12') ||
    norm.startsWith('13') ||
    norm.startsWith('7') ||
    norm.startsWith('8') ||
    norm.startsWith('9') ||
    norm.includes('modulo') ||
    norm.includes('ii ciclo') ||
    norm.includes('secundario')
  ) {
    return {
      type: 'escala_0_20',
      scaleType: 'escala_0_20',
      min: 0,
      max: 20,
      maxNumeric: 20,
      passingScore: 10,
      minPassNumeric: 10,
      honorScore: 16,
      badgeLabel: 'Escala de 0 a 20 Valores (Positiva ≥ 10)',
      badgeText: '0 a 20 valores',
      shortScaleLabel: '0 a 20 valores',
      description: '7ª a 12ª Classe e Módulos 1, 2, 3 · Positiva ≥ 10',
    };
  }

  // 2. Iniciação, 1ª Classe, 2ª Classe -> Muito Bom, Bom, Suficiente, Mau, Péssimo
  if (
    norm.includes('iniciacao') ||
    norm.includes('pre-escolar') ||
    norm.startsWith('1ª') ||
    norm.startsWith('1a') ||
    norm === '1' ||
    norm === '1 classe' ||
    norm.startsWith('2ª') ||
    norm.startsWith('2a') ||
    norm === '2' ||
    norm === '2 classe'
  ) {
    return {
      type: 'qualitativo',
      scaleType: 'qualitativo',
      min: 1,
      max: 5,
      maxNumeric: 10,
      passingScore: 2.5,
      minPassNumeric: 5,
      honorScore: 4.5,
      badgeLabel: 'Avaliação Qualitativa (Muito Bom, Bom, Suficiente, Mau, Péssimo)',
      badgeText: 'Muito Bom a Péssimo',
      shortScaleLabel: 'Muito Bom a Péssimo',
      description: 'Iniciação, 1ª e 2ª Classe · Qualitativa',
    };
  }

  // 3. 3ª, 4ª, 5ª, 6ª Classe e PRAEER Etapa 1, 2, 3 -> 0 até 10 valores
  return {
    type: 'escala_0_10',
    scaleType: 'escala_0_10',
    min: 0,
    max: 10,
    maxNumeric: 10,
    passingScore: 5,
    minPassNumeric: 5,
    honorScore: 8,
    badgeLabel: 'Escala de 0 a 10 Valores (Positiva ≥ 5)',
    badgeText: '0 a 10 valores',
    shortScaleLabel: '0 a 10 valores',
    description: '3ª a 6ª Classe e PRAEER Etapas 1, 2, 3 · Positiva ≥ 5',
  };
}

/**
 * Fórmula oficial do MED Angola para Média Trimestral (MT): (MAC + NPP + NPT) / 3.
 */
export function calculateTrimesterAverage(mac: number, npp: number, npt: number): number {
  const safeMac = Number.isFinite(mac) ? mac : 0;
  const safeNpp = Number.isFinite(npp) ? npp : 0;
  const safeNpt = Number.isFinite(npt) ? npt : 0;
  return Number(((safeMac + safeNpp + safeNpt) / 3).toFixed(1));
}

/**
 * Normaliza uma nota para o limite da escala da classe sem nunca duplicar notas negativas (0-20).
 */
export function normalizeGradeForClassScale(raw: number, maxNumeric: number): number {
  const safeRaw = Number.isFinite(raw) ? raw : 0;
  if (safeRaw <= 0) return 0;
  if (maxNumeric === 10 && safeRaw > 10 && safeRaw <= 20) {
    return Number((safeRaw / 2).toFixed(1));
  }
  return Number(Math.min(maxNumeric, Math.max(0, safeRaw)).toFixed(1));
}

export function numericToQualitativeLabel(score: number, scaleMax = 5): QualitativeRatingLabel {
  const normalized =
    scaleMax === 10
      ? score / 2
      : scaleMax === 20
      ? score / 4
      : score > 5
      ? score <= 10
        ? score / 2
        : score / 4
      : score;
  if (normalized >= 4.4) return 'Muito Bom';
  if (normalized >= 3.4) return 'Bom';
  if (normalized >= 2.5) return 'Suficiente';
  if (normalized >= 1.6) return 'Mau';
  return 'Péssimo';
}

export function numericToQualitativeSigla(score: number): 'MB' | 'B' | 'S' | 'M' | 'P' {
  const label = numericToQualitativeLabel(score);
  return QUALITATIVE_SCALE_OPTIONS.find((o) => o.label === label)?.sigla || 'S';
}

export function qualitativeLabelToNumeric(label: QualitativeRatingLabel, scaleMax = 5): number {
  const base5 = QUALITATIVE_SCALE_OPTIONS.find((o) => o.label === label)?.score ?? 3;
  if (scaleMax === 10) return base5 * 2;
  if (scaleMax === 20) return base5 * 4;
  return base5;
}

export function isPassingGradeForClass(score: number, classe: string): boolean {
  const scale = getGradingScaleForClass(classe);
  if (scale.type === 'qualitativo') {
    const label = numericToQualitativeLabel(score);
    return label === 'Muito Bom' || label === 'Bom' || label === 'Suficiente';
  }
  return score >= scale.passingScore;
}

export function formatGradeForClass(
  score: number,
  classe: string,
  mode: 'full' | 'compact' = 'full'
): string {
  const scale = getGradingScaleForClass(classe);
  if (scale.type === 'qualitativo') {
    const label = numericToQualitativeLabel(score);
    if (mode === 'compact') {
      return label;
    }
    return label;
  }
  return Number(score || 0).toFixed(1);
}

export function clampScoreForClass(score: number, classe: string): number {
  const scale = getGradingScaleForClass(classe);
  const clamped = Math.max(scale.min, Math.min(scale.max, Number(score) || 0));
  return Math.round(clamped * 10) / 10;
}

export interface TrimestreGrades {
  mac: number;
  npp: number;
  npt: number;
  mt: number;
}

export interface StudentMiniPautaRow {
  studentId: string;
  numero: number;
  codigo: string;
  nomeCompleto: string;
  genero: 'M' | 'F';
  sala?: string;
  t1: TrimestreGrades;
  t2: TrimestreGrades;
  t3: TrimestreGrades;
  mfd: number;
  observacao: string;
}

export interface TeacherMiniPautaRecord {
  id: string;
  teacherId: string;
  teacherName: string;
  schoolName: string;
  classe: string;
  turma: string;
  sala: string;
  turno: 'Manhã' | 'Tarde' | 'Noite';
  anoLectivo: string;
  regimeClasse: 'monodocente' | 'pluridocente';
  disciplina: string;
  trimestresSubmetidos: ('I' | 'II' | 'III')[];
  status: 'rascunho' | 'submetida' | 'homologada';
  updatedAt: string;
  _updatedAt?: number;
  rows: StudentMiniPautaRow[];
}

export interface ConsolidatedStudentRecord {
  studentId: string;
  numero: number;
  codigo: string;
  nomeCompleto: string;
  genero: 'M' | 'F';
  sala?: string;
  byDiscipline: Record<
    string,
    {
      t1: TrimestreGrades;
      t2: TrimestreGrades;
      t3: TrimestreGrades;
      mfd: number;
      teacherName: string;
      trimestresSubmetidos?: ('I' | 'II' | 'III')[];
    }
  >;
  mediaTrimestral: {
    t1: TrimestreGrades;
    t2: TrimestreGrades;
    t3: TrimestreGrades;
  };
  mediaFinalGeral: number;
  comportamento: string;
  observacaoFinal: 'Transita' | 'Não Transita';
}

export interface ConsolidatedTurmaPauta {
  classe: string;
  turma: string;
  sala: string;
  availableSalas?: string[];
  responsibleTeacherName?: string;
  turno: 'Manhã' | 'Tarde' | 'Noite';
  anoLectivo: string;
  schoolName: string;
  regimeClasse: 'monodocente' | 'pluridocente';
  gradingScale: ClassGradingScaleConfig;
  isAutomaticTransitionClass: boolean;
  disciplinas: string[];
  teachersByDiscipline: Record<string, string>;
  contributingTeachers: {
    teacherId: string;
    teacherName: string;
    disciplinas: string[];
    updatedAt: string;
    status: 'rascunho' | 'submetida' | 'homologada';
  }[];
  students: ConsolidatedStudentRecord[];
}

const STORAGE_KEY = 'sigre_teacher_mini_pautas_v5_blank';
const LEGACY_STORAGE_KEYS = [
  'sigre_teacher_mini_pautas_v1',
  'sigre_teacher_mini_pautas_v2',
  'sigre_teacher_mini_pautas_v3',
  'sigre_teacher_mini_pautas_v4',
];

export function calcMT(mac: number, npp: number, npt: number): number {
  return Math.round(((Number(mac) + Number(npp) + Number(npt)) / 3) * 10) / 10;
}

export function calcMFD(
  mt1: number,
  mt2: number,
  mt3: number,
  activeTrimestres?: ('I' | 'II' | 'III')[]
): number {
  if (activeTrimestres && activeTrimestres.length > 0 && activeTrimestres.length < 3) {
    const activeValues: number[] = [];
    if (activeTrimestres.includes('I')) activeValues.push(Number(mt1) || 0);
    if (activeTrimestres.includes('II')) activeValues.push(Number(mt2) || 0);
    if (activeTrimestres.includes('III')) activeValues.push(Number(mt3) || 0);
    if (activeValues.length > 0) {
      const sum = activeValues.reduce((acc, v) => acc + v, 0);
      return Math.round((sum / activeValues.length) * 10) / 10;
    }
  }
  return Math.round(((Number(mt1) + Number(mt2) + Number(mt3)) / 3) * 10) / 10;
}

export function normalizeSalaLabel(rawSala: string = ''): string {
  const s = String(rawSala || '').trim();
  if (!s) return 'Sala 01';
  const numMatch = s.match(/(\d+)/);
  if (numMatch) {
    const num = parseInt(numMatch[1], 10);
    return `Sala ${num < 10 ? `0${num}` : num}`;
  }
  return s;
}

export function normalizeStudentMatchKey(name: string = ''): string {
  return String(name || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

export type RegisteredTurmaStudent = TurmaStudentItem & {
  sala?: string;
  turno?: 'Manhã' | 'Tarde' | 'Noite';
};

export interface TurmaRosterAndTeacherInfo {
  classe: string;
  turma: string;
  sala: string;
  availableSalas: string[];
  turno: 'Manhã' | 'Tarde' | 'Noite';
  responsibleTeacherId: string;
  responsibleTeacherName: string;
  students: RegisteredTurmaStudent[];
}

/**
 * Obtém os alunos já matriculados na Escola para uma determinada Classe, Turma (e opcionalmente Sala),
 * bem como o Professor e a Sala vinculados a essa Turma.
 */
export function getTurmaRosterAndTeacherInfo(
  schoolName: string,
  classe: string,
  turma: string,
  salaFilter?: string,
  schoolId?: string
): TurmaRosterAndTeacherInfo {
  const normClasse = normalizeClasseName(classe || '4ª Classe');
  const normTurma = normalizeTurmaName(turma || 'Turma A');

  let canonicalSchoolName = (schoolName || '').trim();
  let canonicalSchoolId = (schoolId || '').trim();
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      const rawSchools = localStorage.getItem('ucore_admin_schools');
      const parsedSchools = rawSchools ? JSON.parse(rawSchools) : [];
      if (Array.isArray(parsedSchools) && parsedSchools.length > 0) {
        const matched = resolveCanonicalSchool(parsedSchools, {
          schoolId: canonicalSchoolId || undefined,
          schoolName: !isPlaceholderSchoolName(canonicalSchoolName) ? canonicalSchoolName : undefined,
        });
        if (matched?.name) canonicalSchoolName = matched.name;
        if (matched?.id) canonicalSchoolId = matched.id;
      }
    } catch {}
  }

  const rawResult = getStudentsForTurma({
    schoolId: canonicalSchoolId || undefined,
    schoolName: canonicalSchoolName,
    gradeClass: normClasse,
    turma: normTurma,
  });
  const rawRoster: RegisteredTurmaStudent[] = (rawResult.students || []).map((st: any) => ({
    ...st,
    sala: st.sala || rawResult.metadata?.sala || 'Sala 01',
    turno:
      st.turno === 'Tarde' || st.turno === 'Noite'
        ? st.turno
        : rawResult.metadata?.turno === 'Tarde' || rawResult.metadata?.turno === 'Noite'
        ? rawResult.metadata.turno
        : 'Manhã',
  }));

  const salaCounts = new Map<string, number>();
  const turnoCounts = new Map<'Manhã' | 'Tarde' | 'Noite', number>();

  rawRoster.forEach((st) => {
    const s = normalizeSalaLabel(st.sala || 'Sala 01');
    salaCounts.set(s, (salaCounts.get(s) || 0) + 1);
    const t = st.turno === 'Tarde' || st.turno === 'Noite' ? st.turno : 'Manhã';
    turnoCounts.set(t, (turnoCounts.get(t) || 0) + 1);
  });

  let primarySala = normalizeSalaLabel(rawResult.metadata?.sala || 'Sala 01');
  let maxSalaCount = -1;
  salaCounts.forEach((cnt, s) => {
    if (cnt > maxSalaCount) {
      maxSalaCount = cnt;
      primarySala = s;
    }
  });

  let primaryTurno: 'Manhã' | 'Tarde' | 'Noite' = 'Manhã';
  let maxTurnoCount = -1;
  turnoCounts.forEach((cnt, t) => {
    if (cnt > maxTurnoCount) {
      maxTurnoCount = cnt;
      primaryTurno = t;
    }
  });

  // Procurar também em ucore_director_classes e getStoredTeachers() para professor titular e sala
  let responsibleTeacherId = 'prof-titular';
  let responsibleTeacherName = '';

  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      const rawClasses = localStorage.getItem('ucore_director_classes');
      if (rawClasses) {
        const parsedClasses = JSON.parse(rawClasses);
        if (Array.isArray(parsedClasses)) {
          const matchedClass = parsedClasses.find((c: any) => {
            if (!c || isBannedSchoolOrEntity(c)) return false;
            const cClasse = normalizeClasseName(c.name || c.gradeLevel || c.classe || '');
            if (cClasse !== normClasse) return false;
            if (
              canonicalSchoolName &&
              !isPlaceholderSchoolName(canonicalSchoolName) &&
              c.schoolName &&
              !isPlaceholderSchoolName(c.schoolName)
            ) {
              return areSameCanonicalSchool(
                { id: c.schoolId, name: c.schoolName },
                { id: canonicalSchoolId || undefined, name: canonicalSchoolName }
              );
            }
            return true;
          });
          if (matchedClass) {
            const matchedDetail = Array.isArray(matchedClass.turmasDetails)
              ? matchedClass.turmasDetails.find(
                  (td: any) => td && normalizeTurmaName(td.name) === normTurma
                )
              : undefined;
            const candidateRoom = matchedDetail?.room || matchedClass.room;
            if (candidateRoom && maxSalaCount <= 0) {
              primarySala = normalizeSalaLabel(candidateRoom);
            }
            if (matchedDetail?.shift && maxTurnoCount <= 0) {
              primaryTurno =
                matchedDetail.shift === 'Tarde' || matchedDetail.shift === 'Noite'
                  ? matchedDetail.shift
                  : 'Manhã';
            }
            if (matchedDetail?.responsibleTeacherId) {
              responsibleTeacherId = matchedDetail.responsibleTeacherId;
            }
            if (
              matchedDetail?.responsibleTeacherName &&
              !String(matchedDetail.responsibleTeacherName).toLowerCase().includes('sem professor')
            ) {
              responsibleTeacherName = String(matchedDetail.responsibleTeacherName).trim();
            } else if (
              matchedClass.teacherName &&
              !String(matchedClass.teacherName).toLowerCase().includes('sem professor')
            ) {
              responsibleTeacherName = String(matchedClass.teacherName).trim();
            }
          }
        }
      }
    } catch {
      // ignore
    }
  }

  let activeSchoolTeachers: ReturnType<typeof getStoredTeachers> = [];
  const isTeacherStillActiveInRegistry = (teacherId?: string, teacherName?: string): boolean => {
    const cleanId = String(teacherId || '').trim();
    const cleanName = normalizeStudentMatchKey(teacherName || '');
    if (!cleanId && !cleanName) return true;
    const allStored = getStoredTeachers();
    const found = allStored.find((t) =>
      isSameCanonicalTeacher(t, { id: cleanId || undefined, name: teacherName })
    );
    if (!found) return true;
    if (String((found as any).status || '').trim().toLowerCase() === 'inativo') return false;
    if (isSubdirectorOrNonTeachingRole(found)) return false;
    return true;
  };

  try {
    activeSchoolTeachers = getStoredTeachers()
      .filter((t) => {
        if (!t || isBannedSchoolOrEntity(t) || isSubdirectorOrNonTeachingRole(t)) return false;
        if (String((t as any).status || '').trim().toLowerCase() === 'inativo') return false;
        const tSchool =
          t.nomeEscola || (t as any).schoolName || (t as any).escola || (t as any).escolaNome || '';
        const tSchoolId = t.escolaId || (t as any).schoolId || '';
        if (canonicalSchoolId && tSchoolId && canonicalSchoolId.toLowerCase() === String(tSchoolId).toLowerCase()) {
          return true;
        }
        if (canonicalSchoolName && !isPlaceholderSchoolName(canonicalSchoolName) && tSchool && !isPlaceholderSchoolName(tSchool)) {
          return areSameCanonicalSchool(
            { id: tSchoolId || undefined, name: tSchool },
            { id: canonicalSchoolId || undefined, name: canonicalSchoolName }
          );
        }
        return !canonicalSchoolName || isPlaceholderSchoolName(canonicalSchoolName);
      })
      .sort((a, b) => {
        const tsA = Number((a as any)._assignmentsUpdatedAt || (a as any)._updatedAt || 0);
        const tsB = Number((b as any)._assignmentsUpdatedAt || (b as any)._updatedAt || 0);
        return tsB - tsA;
      });

    const matchesTurmaDirect = (t: ReturnType<typeof getStoredTeachers>[number]): boolean => {
      if (Array.isArray(t.assignedTurmas) && t.assignedTurmas.length > 0) {
        return t.assignedTurmas.some(
          (a) =>
            normalizeClasseName(a.gradeClass) === normClasse &&
            normalizeTurmaName(a.turma) === normTurma
        );
      }
      if ((t as any)._clearAssignments) return false;
      const primaryClasse = normalizeClasseName(
        t.primaryGradeClass || (t as any).classe || t.niveisLecciona?.[0]?.nome || ''
      );
      const primaryTurma = normalizeTurmaName(t.primaryTurma || (t as any).turma || '');
      if (primaryClasse === normClasse && primaryTurma === normTurma) return true;
      const rawClassesList = (t as any).classesLeccionadas || (t as any).classes || [];
      const tClasses = Array.isArray(rawClassesList)
        ? rawClassesList.map((c: string) => normalizeClasseName(c))
        : [];
      return tClasses.includes(normClasse) && primaryTurma === normTurma;
    };

    const liveAssignedTeachers = activeSchoolTeachers.filter(matchesTurmaDirect);
    const matchedTeacher =
      liveAssignedTeachers.find((t) =>
        t.assignedTurmas?.some(
          (a) =>
            normalizeClasseName(a.gradeClass) === normClasse &&
            normalizeTurmaName(a.turma) === normTurma &&
            a.isClassRegent
        )
      ) ||
      liveAssignedTeachers[0] ||
      (responsibleTeacherId && responsibleTeacherId !== 'prof-titular'
        ? activeSchoolTeachers.find((t) => t.id === responsibleTeacherId)
        : undefined);

    if (matchedTeacher) {
      responsibleTeacherId = matchedTeacher.id || responsibleTeacherId;
      responsibleTeacherName = matchedTeacher.nomeCompleto || (matchedTeacher as any).name || responsibleTeacherName;
      const matchedAsg = matchedTeacher.assignedTurmas?.find(
        (a) =>
          normalizeClasseName(a.gradeClass) === normClasse &&
          normalizeTurmaName(a.turma) === normTurma
      );
      const fallbackRoom = matchedAsg?.room || matchedTeacher.primaryRoom || (matchedTeacher as any).sala;
      if (fallbackRoom && maxSalaCount <= 0) {
        primarySala = normalizeSalaLabel(fallbackRoom);
      }
    } else if (
      responsibleTeacherName &&
      !isTeacherStillActiveInRegistry(responsibleTeacherId, responsibleTeacherName)
    ) {
      responsibleTeacherName = '';
      responsibleTeacherId = 'prof-titular';
    }
  } catch {
    // ignore
  }

  // Verificar se já existe mini-pauta gravada para esta turma
  const existingPautas = getStoredMiniPautas().filter((r) => {
    if (!r || isBannedSchoolOrEntity(r)) return false;
    const cMatch = normalizeClasseName(r.classe) === normClasse;
    const tMatch = normalizeTurmaName(r.turma) === normTurma;
    if (!cMatch || !tMatch) return false;
    if (canonicalSchoolName && !isPlaceholderSchoolName(canonicalSchoolName) && r.schoolName && !isPlaceholderSchoolName(r.schoolName)) {
      return areSameCanonicalSchool(
        { id: (r as any).schoolId, name: r.schoolName },
        { id: canonicalSchoolId || undefined, name: canonicalSchoolName }
      );
    }
    return true;
  });

  if (existingPautas.length > 0) {
    if (
      !responsibleTeacherName &&
      existingPautas[0].teacherName &&
      isTeacherStillActiveInRegistry(existingPautas[0].teacherId, existingPautas[0].teacherName)
    ) {
      responsibleTeacherName = existingPautas[0].teacherName;
      responsibleTeacherId = existingPautas[0].teacherId || responsibleTeacherId;
    }
    if (maxSalaCount <= 0 && existingPautas[0].sala) {
      primarySala = normalizeSalaLabel(existingPautas[0].sala);
    }
  }

  const availableSalas = Array.from(
    new Set([
      ...Array.from(salaCounts.keys()),
      ...(primarySala ? [primarySala] : []),
    ])
  ).sort((a, b) => a.localeCompare(b, 'pt'));

  const cleanSalaFilter =
    salaFilter && salaFilter !== 'Todas' && salaFilter !== 'Todas as Salas'
      ? normalizeSalaLabel(salaFilter)
      : '';

  const filteredStudents =
    cleanSalaFilter && salaCounts.size > 1
      ? rawRoster
          .filter((st) => normalizeSalaLabel(st.sala || primarySala) === cleanSalaFilter)
          .map((st, idx) => ({ ...st, numeroOrdem: idx + 1 }))
      : rawRoster.map((st, idx) => ({
          ...st,
          sala: normalizeSalaLabel(st.sala || primarySala),
          numeroOrdem: idx + 1,
        }));

  return {
    classe: normClasse,
    turma: normTurma,
    sala: cleanSalaFilter || primarySala || 'Sala 01',
    availableSalas: availableSalas.length > 0 ? availableSalas : ['Sala 01'],
    turno: primaryTurno,
    responsibleTeacherId,
    responsibleTeacherName: responsibleTeacherName || '',
    students: filteredStudents,
  };
}

// Inicializado em branco: nenhum professor enviou ou anexou notas ainda
export const INITIAL_TEACHER_MINI_PAUTAS: TeacherMiniPautaRecord[] = [];

export function getStoredMiniPautas(): TeacherMiniPautaRecord[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return INITIAL_TEACHER_MINI_PAUTAS;
  }
  try {
    LEGACY_STORAGE_KEYS.forEach((k) => {
      try {
        localStorage.removeItem(k);
      } catch {
        // ignore
      }
    });
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(INITIAL_TEACHER_MINI_PAUTAS));
      return INITIAL_TEACHER_MINI_PAUTAS;
    }
    const parsed: TeacherMiniPautaRecord[] = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return INITIAL_TEACHER_MINI_PAUTAS;
    }
    return parsed;
  } catch {
    return INITIAL_TEACHER_MINI_PAUTAS;
  }
}

export interface SaveMiniPautaOptions {
  /**
   * Quando definido ('I' | 'II' | 'III'), preserva integralmente as notas já lançadas
   * nos outros trimestres para cada aluno, atualizando apenas o trimestre selecionado.
   * Quando 'TODOS' ou omitido, mescla qualquer trimestre já existente caso o novo venha zerado
   * e não esteja listado em `trimestresSubmetidos`.
   */
  activeTrimestre?: 'I' | 'II' | 'III' | 'TODOS';
}

function normalizeMiniPautaToken(value: string = ''): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\bn\s*\.?\s*[ºªo°]\b/gi, 'n')
    .replace(/[ºª°]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function parseMiniPautaTimestamp(record: any): number {
  if (!record || typeof record !== 'object') return 0;
  const numericTs = Number(record._updatedAt || 0);
  if (Number.isFinite(numericTs) && numericTs > 0) return numericTs;
  const rawStr = String(record.updatedAt || '').trim();
  if (!rawStr) return 0;
  const isoParsed = Date.parse(rawStr);
  if (Number.isFinite(isoParsed) && isoParsed > 0) return isoParsed;
  // Support legacy pt-AO locale strings like "04/12/2026, 13:31:52"
  const m = rawStr.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) {
    const day = parseInt(m[1], 10);
    const month = parseInt(m[2], 10) - 1;
    const year = parseInt(m[3], 10);
    const hour = m[4] ? parseInt(m[4], 10) : 0;
    const min = m[5] ? parseInt(m[5], 10) : 0;
    const sec = m[6] ? parseInt(m[6], 10) : 0;
    const dt = new Date(year, month, day, hour, min, sec).getTime();
    if (Number.isFinite(dt) && dt > 0) return dt;
  }
  return 0;
}

export function buildCanonicalMiniPautaId(
  schoolName: string = '',
  classe: string = '',
  turma: string = '',
  disciplina: string = ''
): string {
  const cleanSchool = (schoolName || '').trim();
  const schoolSlug =
    cleanSchool && !isPlaceholderSchoolName(cleanSchool)
      ? normalizeMiniPautaToken(cleanSchool)
      : 'escola-geral';
  const classeSlug = normalizeMiniPautaToken(normalizeClasseName(classe || '4ª Classe'));
  const turmaSlug = normalizeMiniPautaToken(normalizeTurmaName(turma || 'Turma A'));
  const discSlug = normalizeMiniPautaToken(disciplina || 'disciplina');
  return `mp-${schoolSlug}-${classeSlug}-${turmaSlug}-${discSlug}`;
}

export function buildMiniPautaCanonicalKey(record: any): string {
  if (!record || typeof record !== 'object') return '';
  const classe = normalizeMiniPautaToken(normalizeClasseName(record.classe || record.className || ''));
  const turma = normalizeMiniPautaToken(normalizeTurmaName(record.turma || ''));
  const disc = normalizeMiniPautaToken(record.disciplina || record.subject || '');
  const rawSchool = String(record.schoolName || '').trim();
  const schoolPart =
    rawSchool && !isPlaceholderSchoolName(rawSchool)
      ? normalizeMiniPautaToken(rawSchool)
      : '';
  if (classe && turma && disc) {
    return `${schoolPart}::${classe}::${turma}::${disc}`;
  }
  return String(record.id || '').trim().toLowerCase();
}

function isSameMiniPautaTarget(a: TeacherMiniPautaRecord, b: TeacherMiniPautaRecord): boolean {
  const sameClasse = normalizeClasseName(a.classe) === normalizeClasseName(b.classe);
  const sameTurma = normalizeTurmaName(a.turma) === normalizeTurmaName(b.turma);
  const sameDisc = a.disciplina.trim().toLowerCase() === b.disciplina.trim().toLowerCase();
  if (!sameClasse || !sameTurma || !sameDisc) return false;

  const schoolA = (a.schoolName || '').trim();
  const schoolB = (b.schoolName || '').trim();
  if (schoolA && schoolB && !isPlaceholderSchoolName(schoolA) && !isPlaceholderSchoolName(schoolB)) {
    return areSameCanonicalSchool({ name: schoolA }, { name: schoolB });
  }
  if ((!schoolA || isPlaceholderSchoolName(schoolA)) && (!schoolB || isPlaceholderSchoolName(schoolB))) {
    return true;
  }
  // If one record is from an empty/placeholder school and the other belongs to a real school, allow linking when both match target
  return !schoolA || !schoolB || isPlaceholderSchoolName(schoolA) || isPlaceholderSchoolName(schoolB);
}

export function saveTeacherMiniPauta(
  record: TeacherMiniPautaRecord,
  options?: SaveMiniPautaOptions
): TeacherMiniPautaRecord[] {
  const current = getStoredMiniPautas();
  const normClasse = normalizeClasseName(record.classe || '4ª Classe');
  const normTurma = normalizeTurmaName(record.turma || 'Turma A');
  const normSala = normalizeSalaLabel(record.sala || 'Sala 01');

  const normalizedIncoming: TeacherMiniPautaRecord = {
    ...record,
    classe: normClasse,
    turma: normTurma,
    sala: normSala,
  };

  // Procurar registo anterior para a mesma (Escola, Classe, Turma, Disciplina)
  const existingRecord = current.find(
    (item) => item.id === normalizedIncoming.id || isSameMiniPautaTarget(item, normalizedIncoming)
  );

  const existingRowMapById = new Map<string, StudentMiniPautaRow>();
  const existingRowMapByName = new Map<string, StudentMiniPautaRow>();
  if (existingRecord && Array.isArray(existingRecord.rows)) {
    existingRecord.rows.forEach((er) => {
      if (er.studentId) existingRowMapById.set(er.studentId, er);
      const nk = normalizeStudentMatchKey(er.nomeCompleto);
      if (nk) existingRowMapByName.set(nk, er);
    });
  }

  const combinedTrimestres = Array.from(
    new Set<'I' | 'II' | 'III'>([
      ...(existingRecord?.trimestresSubmetidos || []),
      ...(normalizedIncoming.trimestresSubmetidos || []),
      ...(options?.activeTrimestre && options.activeTrimestre !== 'TODOS'
        ? [options.activeTrimestre]
        : []),
    ])
  );
  if (combinedTrimestres.length === 0) {
    combinedTrimestres.push('I');
  }

  const activeTrim = options?.activeTrimestre;

  // Garantir que todos os alunos matriculados na turma estão presentes na mini-pauta, sem perder linhas já existentes
  const incomingRowMapById = new Map<string, StudentMiniPautaRow>();
  const incomingRowMapByName = new Map<string, StudentMiniPautaRow>();
  normalizedIncoming.rows.forEach((ir) => {
    if (ir.studentId) incomingRowMapById.set(ir.studentId, ir);
    const nk = normalizeStudentMatchKey(ir.nomeCompleto);
    if (nk) incomingRowMapByName.set(nk, ir);
  });

  // Se havia alunos no existingRecord que não vieram no payload parcial, preservá-los também
  const mergedInputRows: StudentMiniPautaRow[] = [...normalizedIncoming.rows];
  if (existingRecord && Array.isArray(existingRecord.rows)) {
    existingRecord.rows.forEach((er) => {
      const nk = normalizeStudentMatchKey(er.nomeCompleto);
      const alreadyInIncoming =
        (er.studentId && incomingRowMapById.has(er.studentId)) ||
        (nk && incomingRowMapByName.has(nk));
      if (!alreadyInIncoming) {
        mergedInputRows.push(er);
      }
    });
  }

  const hasNonZeroTrimestre = (t?: TrimestreGrades) =>
    Boolean(t && (Number(t.mac) > 0 || Number(t.npp) > 0 || Number(t.npt) > 0 || Number(t.mt) > 0));

  const reindexedRows = mergedInputRows
    .sort((a, b) => a.nomeCompleto.localeCompare(b.nomeCompleto, 'pt'))
    .map((r, i) => {
      const prevRow =
        (r.studentId && existingRowMapById.get(r.studentId)) ||
        existingRowMapByName.get(normalizeStudentMatchKey(r.nomeCompleto));

      // Decidir qual trimestre atualizar vs preservar do registo anterior
      const shouldUpdateT1 =
        !prevRow ||
        activeTrim === 'I' ||
        activeTrim === 'TODOS' ||
        (!activeTrim &&
          (normalizedIncoming.trimestresSubmetidos?.includes('I') ||
            hasNonZeroTrimestre(r.t1) ||
            !hasNonZeroTrimestre(prevRow.t1)));

      const shouldUpdateT2 =
        !prevRow ||
        activeTrim === 'II' ||
        activeTrim === 'TODOS' ||
        (!activeTrim &&
          (normalizedIncoming.trimestresSubmetidos?.includes('II') ||
            hasNonZeroTrimestre(r.t2)) &&
          !(
            existingRecord?.trimestresSubmetidos?.includes('II') &&
            normalizedIncoming.trimestresSubmetidos?.length === 1 &&
            normalizedIncoming.trimestresSubmetidos[0] === 'I'
          ));

      const shouldUpdateT3 =
        !prevRow ||
        activeTrim === 'III' ||
        activeTrim === 'TODOS' ||
        (!activeTrim &&
          (normalizedIncoming.trimestresSubmetidos?.includes('III') ||
            hasNonZeroTrimestre(r.t3)) &&
          !(
            existingRecord?.trimestresSubmetidos?.includes('III') &&
            normalizedIncoming.trimestresSubmetidos?.length === 1 &&
            normalizedIncoming.trimestresSubmetidos[0] === 'I'
          ));

      const srcT1 = shouldUpdateT1 ? r.t1 : prevRow!.t1;
      const srcT2 = shouldUpdateT2 ? r.t2 : prevRow!.t2;
      const srcT3 = shouldUpdateT3 ? r.t3 : prevRow!.t3;

      const mac1 = clampScoreForClass(srcT1?.mac ?? 0, normClasse);
      const npp1 = clampScoreForClass(srcT1?.npp ?? 0, normClasse);
      const npt1 = clampScoreForClass(srcT1?.npt ?? 0, normClasse);
      const mt1 = calcMT(mac1, npp1, npt1);

      const mac2 = clampScoreForClass(srcT2?.mac ?? 0, normClasse);
      const npp2 = clampScoreForClass(srcT2?.npp ?? 0, normClasse);
      const npt2 = clampScoreForClass(srcT2?.npt ?? 0, normClasse);
      const mt2 = calcMT(mac2, npp2, npt2);

      const mac3 = clampScoreForClass(srcT3?.mac ?? 0, normClasse);
      const npp3 = clampScoreForClass(srcT3?.npp ?? 0, normClasse);
      const npt3 = clampScoreForClass(srcT3?.npt ?? 0, normClasse);
      const mt3 = calcMT(mac3, npp3, npt3);

      // Calcular MFD considerando os trimestres efetivamente lançados para este aluno
      const studentActiveTrims: ('I' | 'II' | 'III')[] = [];
      if (combinedTrimestres.includes('I') && (mac1 > 0 || npp1 > 0 || npt1 > 0)) {
        studentActiveTrims.push('I');
      }
      if (combinedTrimestres.includes('II') && (mac2 > 0 || npp2 > 0 || npt2 > 0)) {
        studentActiveTrims.push('II');
      }
      if (combinedTrimestres.includes('III') && (mac3 > 0 || npp3 > 0 || npt3 > 0)) {
        studentActiveTrims.push('III');
      }

      const mfd = calcMFD(
        mt1,
        mt2,
        mt3,
        studentActiveTrims.length > 0 ? studentActiveTrims : combinedTrimestres
      );

      return {
        ...prevRow,
        ...r,
        studentId: r.studentId || prevRow?.studentId || `stu-${i + 1}`,
        codigo: r.codigo || prevRow?.codigo || `SIGRE-${String(i + 1).padStart(3, '0')}`,
        sala: normalizeSalaLabel(r.sala || prevRow?.sala || normSala),
        numero: i + 1,
        t1: { mac: mac1, npp: npp1, npt: npt1, mt: mt1 },
        t2: { mac: mac2, npp: npp2, npt: npt2, mt: mt2 },
        t3: { mac: mac3, npp: npp3, npt: npt3, mt: mt3 },
        mfd,
        observacao: isPassingGradeForClass(mfd, normClasse) ? 'Transita' : 'Não Transita',
      };
    });

  const resolvedSchoolForId =
    (normalizedIncoming.schoolName && !isPlaceholderSchoolName(normalizedIncoming.schoolName)
      ? normalizedIncoming.schoolName
      : '') ||
    (existingRecord?.schoolName && !isPlaceholderSchoolName(existingRecord.schoolName)
      ? existingRecord.schoolName
      : '') ||
    normalizedIncoming.schoolName ||
    existingRecord?.schoolName ||
    '';

  const canonicalId = buildCanonicalMiniPautaId(
    resolvedSchoolForId,
    normClasse,
    normTurma,
    normalizedIncoming.disciplina
  );

  const nowTs = Date.now();
  const nowIso = new Date(nowTs).toISOString();

  const updatedRecord: TeacherMiniPautaRecord = {
    ...existingRecord,
    ...normalizedIncoming,
    id: canonicalId,
    schoolName: resolvedSchoolForId,
    classe: normClasse,
    turma: normTurma,
    sala: normSala,
    trimestresSubmetidos: combinedTrimestres,
    rows: reindexedRows,
    updatedAt: nowIso,
    _updatedAt: nowTs,
  };

  const filtered = current.filter(
    (item) =>
      item.id !== canonicalId &&
      item.id !== normalizedIncoming.id &&
      item.id !== existingRecord?.id &&
      !isSameMiniPautaTarget(item, updatedRecord)
  );
  const next = [updatedRecord, ...filtered];

  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));

      // Sincronizar também as notas com ucore_teacher_students para manter o perfil do aluno e vistas do professor 100% consistentes
      try {
        const rawTeacherStudents = localStorage.getItem('ucore_teacher_students');
        if (rawTeacherStudents) {
          const parsedStudents = JSON.parse(rawTeacherStudents);
          if (Array.isArray(parsedStudents)) {
            let changed = false;
            const activeTrimForProfile =
              activeTrim === 'II'
                ? 't2'
                : activeTrim === 'III'
                ? 't3'
                : combinedTrimestres.includes('III')
                ? 't3'
                : combinedTrimestres.includes('II')
                ? 't2'
                : 't1';

            const updatedTeacherStudents = parsedStudents.map((st: any) => {
              if (!st) return st;
              const stClasse = normalizeClasseName(st.classe || st.gradeClass || '');
              const stTurma = normalizeTurmaName(st.turma || '');
              if (stClasse !== normClasse || stTurma !== normTurma) return st;
              const stSchool = st.escola || st.schoolName || st.registrationData?.escola || '';
              if (
                stSchool &&
                updatedRecord.schoolName &&
                !isPlaceholderSchoolName(stSchool) &&
                !isPlaceholderSchoolName(updatedRecord.schoolName) &&
                !areSameCanonicalSchool({ name: stSchool }, { name: updatedRecord.schoolName })
              ) {
                return st;
              }
              const matchedRow = reindexedRows.find(
                (row) =>
                  (row.studentId && row.studentId === st.id) ||
                  normalizeStudentMatchKey(row.nomeCompleto) ===
                    normalizeStudentMatchKey(st.name || st.nomeCompleto || '')
              );
              if (!matchedRow) return st;

              changed = true;
              const existingGrades = Array.isArray(st.grades) ? [...st.grades] : [];
              const activeTrimData = matchedRow[activeTrimForProfile];
              const gradeEntry = {
                subject: updatedRecord.disciplina,
                p1: activeTrimData.mac,
                p2: activeTrimData.npp,
                trabalho: activeTrimData.npt,
                media: matchedRow.mfd,
                t1: matchedRow.t1,
                t2: matchedRow.t2,
                t3: matchedRow.t3,
                mfd: matchedRow.mfd,
                status: isPassingGradeForClass(matchedRow.mfd, normClasse)
                  ? ('Aprovado' as const)
                  : ('Em Recuperação' as const),
              };
              const idx = existingGrades.findIndex(
                (g: any) =>
                  String(g?.subject || '').trim().toLowerCase() ===
                  updatedRecord.disciplina.trim().toLowerCase()
              );
              if (idx >= 0) {
                existingGrades[idx] = { ...existingGrades[idx], ...gradeEntry };
              } else {
                existingGrades.push(gradeEntry);
              }
              const disciplinas = Array.isArray(st.disciplinas)
                ? Array.from(new Set([...st.disciplinas, updatedRecord.disciplina]))
                : [updatedRecord.disciplina];

              return {
                ...st,
                disciplinas,
                grades: existingGrades,
              };
            });

            if (changed) {
              localStorage.setItem('ucore_teacher_students', JSON.stringify(updatedTeacherStudents));
              window.dispatchEvent(new CustomEvent('ucore-students-updated'));
            }
          }
        }
      } catch {
        // ignore secondary sync errors
      }

      saveMiniPautaToFirestore(updatedRecord).catch(() => {});
      if (typeof fetch === 'function') {
        fetch('/api/network/sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Sigre-Client-Request': 'sigre-quessua-2026',
          },
          body: JSON.stringify({ miniPautas: [updatedRecord] }),
        }).catch(() => {});
      }
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          const bc = new BroadcastChannel('sigre_realtime_channel');
          bc.postMessage({
            type: 'MINI_PAUTAS_UPDATED',
            id: updatedRecord.id,
            timestamp: nowTs,
          });
          bc.close();
        }
      } catch {
        // ignore BroadcastChannel errors
      }
      window.dispatchEvent(new CustomEvent('sigre-minipautas-updated'));
      window.dispatchEvent(new CustomEvent('sigre-data-synced'));
    } catch {
      // ignore
    }
  }
  return next;
}

export function consolidateTurmaPauta(
  classe: string,
  turma: string,
  schoolNameFallback = '',
  salaFilter?: string,
  schoolIdFallback?: string
): ConsolidatedTurmaPauta {
  const normClasse = normalizeClasseName(classe || '4ª Classe');
  const normTurma = normalizeTurmaName(turma || 'Turma A');
  const all = getStoredMiniPautas();
  const gradingScale = getGradingScaleForClass(normClasse);
  const officialDisciplinas = getDisciplinasForClass(normClasse);

  let targetSchool = (schoolNameFallback || '').trim();
  let targetSchoolId = (schoolIdFallback || '').trim();
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      const rawSchools = localStorage.getItem('ucore_admin_schools');
      const parsedSchools = rawSchools ? JSON.parse(rawSchools) : [];
      if (Array.isArray(parsedSchools) && parsedSchools.length > 0) {
        const matched = resolveCanonicalSchool(parsedSchools, {
          schoolId: targetSchoolId || undefined,
          schoolName: !isPlaceholderSchoolName(targetSchool) ? targetSchool : undefined,
        });
        if (matched?.name) targetSchool = matched.name;
        if (matched?.id) targetSchoolId = matched.id;
      }
    } catch {}
  }

  const hasRealSchoolFilter = Boolean(
    targetSchoolId || (targetSchool && !isPlaceholderSchoolName(targetSchool))
  );

  const matching = all.filter((r) => {
    if (!r || isBannedSchoolOrEntity(r)) return false;
    const classMatches = normalizeClasseName(r.classe) === normClasse;
    const turmaMatches = normalizeTurmaName(r.turma) === normTurma;
    if (!classMatches || !turmaMatches) return false;
    if (!hasRealSchoolFilter) return true;
    const recSchool = (r.schoolName || '').trim();
    const recSchoolId = ((r as any).schoolId || '').trim();
    if (targetSchoolId && recSchoolId && targetSchoolId.toLowerCase() === recSchoolId.toLowerCase()) {
      return true;
    }
    if (!recSchool || isPlaceholderSchoolName(recSchool)) return false;
    return areSameCanonicalSchool(
      { id: recSchoolId || undefined, name: recSchool },
      { id: targetSchoolId || undefined, name: targetSchool }
    );
  });

  const finalRecords: TeacherMiniPautaRecord[] = matching;

  // Carregar os alunos efetivamente matriculados na Escola para esta Classe, Turma (e Sala)
  const rosterInfo = getTurmaRosterAndTeacherInfo(
    targetSchool,
    normClasse,
    normTurma,
    salaFilter,
    targetSchoolId || undefined
  );

  const first = finalRecords[0];
  const disciplinas: string[] = [...officialDisciplinas];
  const teachersByDiscipline: Record<string, string> = {};
  const teacherMap = new Map<
    string,
    {
      teacherId: string;
      teacherName: string;
      disciplinas: string[];
      updatedAt: string;
      status: 'rascunho' | 'submetida' | 'homologada';
    }
  >();

  finalRecords.forEach((rec) => {
    if (!disciplinas.includes(rec.disciplina)) {
      disciplinas.push(rec.disciplina);
    }
    teachersByDiscipline[rec.disciplina] = rec.teacherName;

    const existingT = teacherMap.get(rec.teacherName);
    if (existingT) {
      if (!existingT.disciplinas.includes(rec.disciplina)) {
        existingT.disciplinas.push(rec.disciplina);
      }
    } else {
      teacherMap.set(rec.teacherName, {
        teacherId: rec.teacherId,
        teacherName: rec.teacherName,
        disciplinas: [rec.disciplina],
        updatedAt: rec.updatedAt,
        status: rec.status,
      });
    }
  });

  // Resolver em tempo real os professores actualmente atribuídos a esta Escola, Classe e Turma
  // para que reatribuições ou actualizações de cadastro reflictam imediatamente mesmo em pautas já gravadas.
  try {
    const liveTeachers = getStoredTeachers()
      .filter((t) => {
        if (!t || isBannedSchoolOrEntity(t) || isSubdirectorOrNonTeachingRole(t)) return false;
        if (String((t as any).status || '').trim().toLowerCase() === 'inativo') return false;
        if (hasRealSchoolFilter) {
          const tSchool =
            t.nomeEscola || (t as any).schoolName || (t as any).escola || (t as any).escolaNome || '';
          const tSchoolId = t.escolaId || (t as any).schoolId || '';
          if (targetSchoolId && tSchoolId && targetSchoolId.toLowerCase() === String(tSchoolId).toLowerCase()) {
            return true;
          }
          if (tSchool && !isPlaceholderSchoolName(tSchool)) {
            return areSameCanonicalSchool(
              { id: tSchoolId || undefined, name: tSchool },
              { id: targetSchoolId || undefined, name: targetSchool }
            );
          }
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const tsA = Number((a as any)._assignmentsUpdatedAt || (a as any)._updatedAt || 0);
        const tsB = Number((b as any)._assignmentsUpdatedAt || (b as any)._updatedAt || 0);
        return tsB - tsA;
      });

    liveTeachers.forEach((t) => {
      const tFullName = (t.nomeCompleto || (t as any).name || '').trim();
      if (!tFullName) return;
      const matchingAsgs = (Array.isArray(t.assignedTurmas) ? t.assignedTurmas : []).filter(
        (a) =>
          normalizeClasseName(a.gradeClass) === normClasse &&
          normalizeTurmaName(a.turma) === normTurma
      );

      let coveredDiscs: string[] = [];
      if (matchingAsgs.length > 0) {
        matchingAsgs.forEach((asg) => {
          const assigned = getAssignedDisciplinasForTeacherTurma(
            asg.subject,
            t.disciplinas,
            normClasse
          );
          assigned.forEach((d) => {
            if (!coveredDiscs.includes(d)) coveredDiscs.push(d);
          });
        });
      } else if (!(t as any)._clearAssignments) {
        const primaryClasse = normalizeClasseName(t.primaryGradeClass || (t as any).classe || '');
        const primaryTurma = normalizeTurmaName(t.primaryTurma || (t as any).turma || '');
        if (primaryClasse === normClasse && primaryTurma === normTurma) {
          coveredDiscs = getAssignedDisciplinasForTeacherTurma(
            t.disciplinas,
            t.disciplinas,
            normClasse
          );
        }
      }

      coveredDiscs.forEach((disc) => {
        const matchedOfficial =
          disciplinas.find((od) => normalizeDisciplineToken(od) === normalizeDisciplineToken(disc)) ||
          disc;
        teachersByDiscipline[matchedOfficial] = tFullName;
        if (!disciplinas.includes(matchedOfficial)) {
          disciplinas.push(matchedOfficial);
        }
      });
    });
  } catch {
    // ignore
  }

  // Se houver professor titular vinculado à turma mas ainda sem mini-pauta submetida para alguma disciplina,
  // preencher teachersByDiscipline com o professor titular como referência
  if (rosterInfo.responsibleTeacherName) {
    disciplinas.forEach((d) => {
      if (!teachersByDiscipline[d]) {
        teachersByDiscipline[d] = rosterInfo.responsibleTeacherName;
      }
    });
  }

  const studentMap = new Map<string, ConsolidatedStudentRecord>();
  const studentIdToKey = new Map<string, string>();

  // 1. Semear primeiro com os alunos oficialmente matriculados nesta Classe, Turma e Sala da Escola
  rosterInfo.students.forEach((regStu) => {
    const key = normalizeStudentMatchKey(regStu.nomeCompleto);
    if (!key) return;
    if (regStu.id) {
      studentIdToKey.set(regStu.id, key);
    }
    studentMap.set(key, {
      studentId: regStu.id,
      numero: regStu.numeroOrdem,
      codigo: regStu.codigoMatricula,
      nomeCompleto: regStu.nomeCompleto,
      genero: regStu.genero,
      sala: normalizeSalaLabel(regStu.sala || rosterInfo.sala),
      byDiscipline: {},
      mediaTrimestral: {
        t1: { mac: 0, npp: 0, npt: 0, mt: 0 },
        t2: { mac: 0, npp: 0, npt: 0, mt: 0 },
        t3: { mac: 0, npp: 0, npt: 0, mt: 0 },
      },
      mediaFinalGeral: 0,
      comportamento: 'Bom',
      observacaoFinal: 'Transita',
    });
  });

  const cleanSalaFilter =
    salaFilter && salaFilter !== 'Todas' && salaFilter !== 'Todas as Salas'
      ? normalizeSalaLabel(salaFilter)
      : '';

  // 2. Anexar todas as notas lançadas nas Mini-Pautas exclusivamente para os alunos matriculados nesta turma
  finalRecords.forEach((rec) => {
    rec.rows.forEach((row) => {
      if (!row || isBannedSchoolOrEntity(row)) return;
      if (
        (row.studentId && isEntityTombstoned('students', row.studentId)) ||
        isEntityTombstoned('students', row.nomeCompleto)
      ) {
        return;
      }
      const keyById = row.studentId ? studentIdToKey.get(row.studentId) : undefined;
      const keyByName = normalizeStudentMatchKey(row.nomeCompleto);
      const key = keyById || keyByName;
      if (!key) return;

      let stu = studentMap.get(key);
      if (!stu) {
        // Nunca injetar alunos fantasma/transferidos/de outra turma quando há lista oficial ou filtro de escola ativo
        if (rosterInfo.students.length > 0 || hasRealSchoolFilter) {
          return;
        }
        const rowSala = normalizeSalaLabel(row.sala || rec.sala || rosterInfo.sala);
        if (cleanSalaFilter && rosterInfo.availableSalas.length > 1 && rowSala !== cleanSalaFilter) {
          return;
        }
        stu = {
          studentId: row.studentId,
          numero: row.numero,
          codigo: row.codigo,
          nomeCompleto: row.nomeCompleto,
          genero: row.genero,
          sala: rowSala,
          byDiscipline: {},
          mediaTrimestral: {
            t1: { mac: 0, npp: 0, npt: 0, mt: 0 },
            t2: { mac: 0, npp: 0, npt: 0, mt: 0 },
            t3: { mac: 0, npp: 0, npt: 0, mt: 0 },
          },
          mediaFinalGeral: 0,
          comportamento: 'Bom',
          observacaoFinal: 'Transita',
        };
        studentMap.set(key, stu);
        if (row.studentId) {
          studentIdToKey.set(row.studentId, key);
        }
      }
      stu.byDiscipline[rec.disciplina] = {
        t1: row.t1,
        t2: row.t2,
        t3: row.t3,
        mfd: row.mfd,
        teacherName: rec.teacherName,
        trimestresSubmetidos: rec.trimestresSubmetidos,
      };
    });
  });

  const students = Array.from(studentMap.values())
    .sort((a, b) => a.nomeCompleto.localeCompare(b.nomeCompleto, 'pt'))
    .map((stu, idx) => {
      const discValues = Object.values(stu.byDiscipline);
      const count = discValues.length || 1;
      const round1 = (v: number) => Math.round(v * 10) / 10;

      const t1Mac = discValues.length > 0 ? round1(discValues.reduce((s, d) => s + d.t1.mac, 0) / count) : 0;
      const t1Npp = discValues.length > 0 ? round1(discValues.reduce((s, d) => s + d.t1.npp, 0) / count) : 0;
      const t1Npt = discValues.length > 0 ? round1(discValues.reduce((s, d) => s + d.t1.npt, 0) / count) : 0;
      const t1Mt = discValues.length > 0 ? round1(discValues.reduce((s, d) => s + d.t1.mt, 0) / count) : 0;

      const t2Mac = discValues.length > 0 ? round1(discValues.reduce((s, d) => s + d.t2.mac, 0) / count) : 0;
      const t2Npp = discValues.length > 0 ? round1(discValues.reduce((s, d) => s + d.t2.npp, 0) / count) : 0;
      const t2Npt = discValues.length > 0 ? round1(discValues.reduce((s, d) => s + d.t2.npt, 0) / count) : 0;
      const t2Mt = discValues.length > 0 ? round1(discValues.reduce((s, d) => s + d.t2.mt, 0) / count) : 0;

      const t3Mac = discValues.length > 0 ? round1(discValues.reduce((s, d) => s + d.t3.mac, 0) / count) : 0;
      const t3Npp = discValues.length > 0 ? round1(discValues.reduce((s, d) => s + d.t3.npp, 0) / count) : 0;
      const t3Npt = discValues.length > 0 ? round1(discValues.reduce((s, d) => s + d.t3.npt, 0) / count) : 0;
      const t3Mt = discValues.length > 0 ? round1(discValues.reduce((s, d) => s + d.t3.mt, 0) / count) : 0;

      const mediaFinalGeral =
        discValues.length > 0 ? round1(discValues.reduce((s, d) => s + d.mfd, 0) / count) : 0;

      return {
        ...stu,
        numero: idx + 1,
        mediaTrimestral: {
          t1: { mac: t1Mac, npp: t1Npp, npt: t1Npt, mt: t1Mt },
          t2: { mac: t2Mac, npp: t2Npp, npt: t2Npt, mt: t2Mt },
          t3: { mac: t3Mac, npp: t3Npp, npt: t3Npt, mt: t3Mt },
        },
        mediaFinalGeral,
        observacaoFinal: (isPassingGradeForClass(mediaFinalGeral, normClasse)
          ? 'Transita'
          : 'Não Transita') as 'Transita' | 'Não Transita',
      };
    });

  const contributingTeachers = Array.from(teacherMap.values());
  const isAutomaticTransitionClass = ['Iniciação', '1ª Classe', '3ª Classe', '5ª Classe'].includes(
    normClasse
  );

  let canonicalSchoolName = '';
  const candidateSchoolNames = [schoolNameFallback, first?.schoolName].filter(
    (s): s is string => Boolean(s && s.trim() && !isPlaceholderSchoolName(s))
  );
  if (candidateSchoolNames.length > 0) {
    canonicalSchoolName = candidateSchoolNames[0].trim();
    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      try {
        const rawSchools = localStorage.getItem('ucore_admin_schools');
        const parsedSchools = rawSchools ? JSON.parse(rawSchools) : [];
        if (Array.isArray(parsedSchools) && parsedSchools.length > 0) {
          const matched = resolveCanonicalSchool(parsedSchools, { schoolName: canonicalSchoolName });
          if (matched?.name) {
            canonicalSchoolName = matched.name;
          }
        }
      } catch {}
    }
  } else {
    canonicalSchoolName = (first?.schoolName || schoolNameFallback || 'Unidade Escolar').trim();
  }

  return {
    classe: normClasse,
    turma: normTurma,
    sala: cleanSalaFilter || first?.sala || rosterInfo.sala || 'Sala 01',
    availableSalas: rosterInfo.availableSalas,
    responsibleTeacherName: rosterInfo.responsibleTeacherName,
    turno: first?.turno || rosterInfo.turno || 'Manhã',
    anoLectivo: first?.anoLectivo || '2026/2027',
    schoolName: canonicalSchoolName,
    regimeClasse:
      contributingTeachers.length > 1
        ? 'pluridocente'
        : first?.regimeClasse || 'monodocente',
    gradingScale,
    isAutomaticTransitionClass,
    disciplinas,
    teachersByDiscipline,
    contributingTeachers,
    students,
  };
}

async function getJsPDFCtor(): Promise<any> {
  const mod: any = await import('jspdf');
  const jsPDF = mod?.jsPDF || mod?.default || mod;
  if (typeof jsPDF?.jsPDF === 'function') return jsPDF.jsPDF;
  if (typeof jsPDF === 'function') return jsPDF;
  return jsPDF?.default || jsPDF;
}

export async function exportConsolidatedPautaToPDF(options: {
  consolidated: ConsolidatedTurmaPauta;
  documentType?: 'pauta_final' | 'mapa_trimestral' | 'mini_pauta_disciplina';
  periodo?: 'I' | 'II' | 'III' | 'FINAL';
  trimestre?: 'I' | 'II' | 'III';
  disciplina?: string;
  disciplinaFilter?: 'TODAS' | string;
  directorName?: string;
  subDirectorName?: string;
}): Promise<void> {
  const {
    consolidated,
    documentType = 'mapa_trimestral',
    periodo,
    trimestre = 'I',
    disciplina,
    disciplinaFilter,
    directorName = 'O Director da Escola',
    subDirectorName = 'O Sub-Director Pedagógico(a)',
  } = options;

  // Resolve active period ('I' | 'II' | 'III' | 'FINAL')
  const resolvedPeriodo: 'I' | 'II' | 'III' | 'FINAL' =
    periodo ||
    (documentType === 'pauta_final' ? 'FINAL' : trimestre || 'I');

  // Resolve active discipline scope ('TODAS' or a specific discipline name)
  const resolvedDiscScope: 'TODAS' | string =
    disciplinaFilter ||
    (documentType === 'mini_pauta_disciplina'
      ? disciplina || consolidated.disciplinas[0] || 'Língua Portuguesa'
      : 'TODAS');

  const isSingleDiscipline = resolvedDiscScope !== 'TODAS';
  const targetDisciplina = isSingleDiscipline
    ? resolvedDiscScope
    : consolidated.disciplinas[0] || 'Língua Portuguesa';

  const isQual = consolidated.gradingScale.type === 'qualitativo';
  const formatPdfCell = (val: number, compact = false) => {
    if (isQual) {
      return compact ? numericToQualitativeSigla(val) : numericToQualitativeLabel(val);
    }
    return val.toFixed(1);
  };

  const [Ctor, emblemData] = await Promise.all([
    getJsPDFCtor(),
    getAngolaEmblemPngDataUrl(),
  ]);
  const pdf = new Ctor({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = 297;
  const pageHeight = 210;
  const marginX = 8;
  const contentWidth = pageWidth - marginX * 2;

  let headerY = 9.5;
  if (emblemData) {
    const emblemH = 12;
    const emblemW = emblemH * emblemData.ratio;
    pdf.addImage(
      emblemData.dataUrl,
      'PNG',
      pageWidth / 2 - emblemW / 2,
      4.5,
      emblemW,
      emblemH
    );
    headerY = 19.5;
  }

  // Header (Standardized Hierarchy & Rules)
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(15, 23, 42);
  pdf.text('REPÚBLICA DE ANGOLA', pageWidth / 2, headerY, { align: 'center' });
  pdf.setFontSize(8);
  pdf.text('GOVERNO PROVINCIAL DE MALANJE', pageWidth / 2, headerY + 3.7, { align: 'center' });
  pdf.text(
    'ADMINISTRAÇÃO MUNICIPAL DE QUÊSSUA · DIRECÇÃO MUNICIPAL DA EDUCAÇÃO',
    pageWidth / 2,
    headerY + 7.4,
    { align: 'center' }
  );
  pdf.setFontSize(9.2);
  pdf.text((consolidated.schoolName || 'UNIDADE ESCOLAR').toUpperCase(), pageWidth / 2, headerY + 11.7, { align: 'center' });

  let docTitle = '';
  if (isSingleDiscipline) {
    docTitle =
      resolvedPeriodo === 'FINAL'
        ? `PAUTA FINAL — ${targetDisciplina.toUpperCase()}`
        : `MINI-PAUTA DO ${resolvedPeriodo}º TRIMESTRE`;
  } else {
    docTitle =
      resolvedPeriodo === 'FINAL'
        ? 'PAUTA FINAL GERAL'
        : `PAUTA TRIMESTRAL — ${resolvedPeriodo}º TRIMESTRE`;
  }

  pdf.setFillColor(24, 24, 27);
  pdf.rect(marginX, headerY + 14, contentWidth, 6, 'F');
  pdf.setTextColor(255, 255, 255);
  pdf.setFontSize(8.2);
  pdf.text(docTitle, pageWidth / 2, headerY + 18.1, { align: 'center' });

  const profLabel = isSingleDiscipline
    ? consolidated.teachersByDiscipline[targetDisciplina] ||
      consolidated.responsibleTeacherName ||
      consolidated.contributingTeachers[0]?.teacherName ||
      'Sem docente atribuído'
    : consolidated.contributingTeachers.length > 0
    ? consolidated.contributingTeachers.map((t) => t.teacherName).join(' · ')
    : consolidated.responsibleTeacherName || 'Sem docente atribuído';

  // Quadro Estruturado MED Angola (2 linhas x células delimitadas)
  const metaBoxY = headerY + 21;
  const metaRowH = 5.4;
  pdf.setDrawColor(24, 24, 27);
  pdf.setLineWidth(0.25);
  pdf.rect(marginX, metaBoxY, contentWidth, metaRowH * 2, 'D');
  pdf.line(marginX, metaBoxY + metaRowH, marginX + contentWidth, metaBoxY + metaRowH);

  const col5W = contentWidth / 5;
  for (let i = 1; i < 5; i++) {
    pdf.line(marginX + col5W * i, metaBoxY, marginX + col5W * i, metaBoxY + metaRowH);
  }
  const col3W = contentWidth / 3;
  for (let i = 1; i < 3; i++) {
    pdf.line(marginX + col3W * i, metaBoxY + metaRowH, marginX + col3W * i, metaBoxY + metaRowH * 2);
  }

  pdf.setTextColor(15, 23, 42);
  pdf.setFontSize(7.1);
  pdf.text(`CLASSE: ${consolidated.classe}`, marginX + 2, metaBoxY + 3.7);
  pdf.text(`TURMA: ${consolidated.turma.replace(/^Turma\s+/i, '')}`, marginX + col5W + 2, metaBoxY + 3.7);
  pdf.text(`SALA: ${consolidated.sala}`, marginX + col5W * 2 + 2, metaBoxY + 3.7);
  pdf.text(`TURNO: ${consolidated.turno || 'Manhã'}`, marginX + col5W * 3 + 2, metaBoxY + 3.7);
  pdf.text(`ANO LECTIVO: ${consolidated.anoLectivo}`, marginX + col5W * 4 + 2, metaBoxY + 3.7);

  const discDisplay = isSingleDiscipline ? targetDisciplina : 'Todas as Disciplinas';
  pdf.text(`DISCIPLINA(S): ${discDisplay.slice(0, 34)}`, marginX + 2, metaBoxY + metaRowH + 3.7);
  pdf.text(`ESCALA: ${consolidated.gradingScale.shortScaleLabel}`, marginX + col3W + 2, metaBoxY + metaRowH + 3.7);
  pdf.text(`PROFESSOR(A): ${profLabel.slice(0, 38)}`, marginX + col3W * 2 + 2, metaBoxY + metaRowH + 3.7);

  let y = metaBoxY + metaRowH * 2 + 2.5;
  const rowH = 6.2;

  if (isSingleDiscipline && resolvedPeriodo !== 'FINAL') {
    // =========================================================================
    // CASE 1: SINGLE DISCIPLINE + SPECIFIC TRIMESTER (Iº, IIº, or IIIº ONLY!)
    // =========================================================================
    const mtLabel = `MT${resolvedPeriodo === 'I' ? '1' : resolvedPeriodo === 'II' ? '2' : '3'}`;
    const cols = [
      { label: 'Nº', w: 14 },
      { label: 'CÓDIGO', w: 22 },
      { label: 'NOME COMPLETO DO ALUNO', w: 95 },
      { label: 'GÉN.', w: 16 },
      { label: `MAC (${resolvedPeriodo}º TRIM.)`, w: 26 },
      { label: `NPP (${resolvedPeriodo}º TRIM.)`, w: 26 },
      { label: `NPT (${resolvedPeriodo}º TRIM.)`, w: 26 },
      { label: `${mtLabel} (${resolvedPeriodo}º TRIM.)`, w: 26 },
      { label: `OBSERVAÇÃO (${resolvedPeriodo}º TRIM.)`, w: 30 },
    ];
    let x = marginX;
    pdf.setFillColor(235, 235, 235);
    pdf.rect(marginX, y, contentWidth, rowH, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(6.8);
    cols.forEach((c) => {
      pdf.rect(x, y, c.w, rowH, 'S');
      pdf.text(c.label, x + c.w / 2, y + 4.2, { align: 'center' });
      x += c.w;
    });
    y += rowH;

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(6.8);
    if (consolidated.students.length === 0) {
      for (let i = 0; i < 8; i++) {
        let cx = marginX;
        cols.forEach((c, idx) => {
          pdf.rect(cx, y, c.w, rowH, 'S');
          pdf.setTextColor(140, 140, 140);
          pdf.text(idx === 0 ? String(i + 1) : '—', cx + c.w / 2, y + 4.2, { align: 'center' });
          cx += c.w;
        });
        y += rowH;
      }
    } else {
      consolidated.students.forEach((stu) => {
        const d = stu.byDiscipline[targetDisciplina];
        if (!d) {
          let cx = marginX;
          const blankVals = [String(stu.numero), stu.codigo, stu.nomeCompleto, stu.genero, '—', '—', '—', '—', '—'];
          blankVals.forEach((v, idx) => {
            const w = cols[idx].w;
            pdf.rect(cx, y, w, rowH, 'S');
            pdf.setTextColor(100, 100, 100);
            pdf.text(v, idx === 2 ? cx + 2 : cx + w / 2, y + 4.2, { align: idx === 2 ? 'left' : 'center' });
            cx += w;
          });
          y += rowH;
          return;
        }
        const tObj =
          resolvedPeriodo === 'I' ? d.t1 : resolvedPeriodo === 'II' ? d.t2 : d.t3;
        const rawScores = [tObj.mac, tObj.npp, tObj.npt, tObj.mt];
        const passedTrim = isPassingGradeForClass(tObj.mt, consolidated.classe);

        const vals = [
          String(stu.numero),
          stu.codigo,
          stu.nomeCompleto,
          stu.genero,
          ...rawScores.map((s, idx) => formatPdfCell(s, idx < 3)),
          passedTrim ? 'Transita' : 'Não Transita',
        ];

        let cx = marginX;
        vals.forEach((v, idx) => {
          const w = cols[idx].w;
          if (idx === 7 || idx === 8) {
            pdf.setFillColor(245, 245, 245);
            pdf.rect(cx, y, w, rowH, 'FD');
          } else {
            pdf.rect(cx, y, w, rowH, 'S');
          }
          pdf.setFont('helvetica', idx >= 7 ? 'bold' : 'normal');
          pdf.setTextColor(15, 23, 42);
          pdf.text(v, idx === 2 ? cx + 2 : cx + w / 2, y + 4.2, {
            align: idx === 2 ? 'left' : 'center',
          });
          cx += w;
        });
        y += rowH;
      });
    }
  } else if (isSingleDiscipline && resolvedPeriodo === 'FINAL') {
    // =========================================================================
    // CASE 2: SINGLE DISCIPLINE + PAUTA FINAL (Iº, IIº, IIIº Trim + MFD of ONLY that discipline)
    // =========================================================================
    const cols = [
      { label: 'Nº', w: 10 },
      { label: 'NOME COMPLETO', w: 75 },
      { label: 'MAC1', w: 12 },
      { label: 'NPP1', w: 12 },
      { label: 'NPT1', w: 12 },
      { label: 'MT1', w: 13 },
      { label: 'MAC2', w: 12 },
      { label: 'NPP2', w: 12 },
      { label: 'NPT2', w: 12 },
      { label: 'MT2', w: 13 },
      { label: 'MAC3', w: 12 },
      { label: 'NPP3', w: 12 },
      { label: 'NPT3', w: 12 },
      { label: 'MT3', w: 13 },
      { label: 'MFD', w: 15 },
      { label: 'OBSERVAÇÃO', w: 32 },
    ];
    let x = marginX;
    pdf.setFillColor(235, 235, 235);
    pdf.rect(marginX, y, contentWidth, rowH, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(6.5);
    cols.forEach((c) => {
      pdf.rect(x, y, c.w, rowH, 'S');
      pdf.text(c.label, x + c.w / 2, y + 4, { align: 'center' });
      x += c.w;
    });
    y += rowH;

    pdf.setFont('helvetica', 'normal');
    if (consolidated.students.length === 0) {
      for (let i = 0; i < 8; i++) {
        let cx = marginX;
        cols.forEach((c, idx) => {
          pdf.rect(cx, y, c.w, rowH, 'S');
          pdf.setTextColor(140, 140, 140);
          pdf.text(idx === 0 ? String(i + 1) : '—', cx + c.w / 2, y + 4, { align: 'center' });
          cx += c.w;
        });
        y += rowH;
      }
    } else {
      consolidated.students.forEach((stu) => {
        const d = stu.byDiscipline[targetDisciplina];
        let cx = marginX;
        if (!d) {
          cols.forEach((c, idx) => {
            pdf.rect(cx, y, c.w, rowH, 'S');
            pdf.setTextColor(100, 100, 100);
            const txt = idx === 0 ? String(stu.numero) : idx === 1 ? stu.nomeCompleto : '—';
            pdf.text(txt, idx === 1 ? cx + 2 : cx + c.w / 2, y + 4, { align: idx === 1 ? 'left' : 'center' });
            cx += c.w;
          });
          y += rowH;
          return;
        }
        const rawScores = [
          d.t1.mac,
          d.t1.npp,
          d.t1.npt,
          d.t1.mt,
          d.t2.mac,
          d.t2.npp,
          d.t2.npt,
          d.t2.mt,
          d.t3.mac,
          d.t3.npp,
          d.t3.npt,
          d.t3.mt,
          d.mfd,
        ];
        const vals = [
          String(stu.numero),
          stu.nomeCompleto,
          ...rawScores.map((s) => formatPdfCell(s, true)),
          isPassingGradeForClass(d.mfd, consolidated.classe) ? 'Transita' : 'Não Transita',
        ];
        vals.forEach((v, idx) => {
          const w = cols[idx].w;
          const isSummaryCol = idx === 5 || idx === 9 || idx === 13 || idx === 14 || idx === 15;
          if (isSummaryCol) {
            pdf.setFillColor(245, 245, 245);
            pdf.rect(cx, y, w, rowH, 'FD');
          } else {
            pdf.rect(cx, y, w, rowH, 'S');
          }
          pdf.setFont('helvetica', isSummaryCol ? 'bold' : 'normal');
          pdf.setTextColor(15, 23, 42);
          pdf.text(v, idx === 1 ? cx + 2 : cx + w / 2, y + 4, {
            align: idx === 1 ? 'left' : 'center',
          });
          cx += w;
        });
        y += rowH;
      });
    }
  } else {
    // =========================================================================
    // CASE 3 & 4: TODAS AS DISCIPLINAS (for Iº Trimestre only, IIº Trimestre only, IIIº Trimestre only, OR Pauta Final)
    // =========================================================================
    const subjects = consolidated.disciplinas;
    const isManySubjects = subjects.length > 6;
    const fixedLeft = isManySubjects ? 7 + 11 + 42 + 7 : 10 + 14 + 54 + 10;
    const fixedMediaW = isManySubjects ? 13 : 16;
    const fixedRight = isManySubjects ? 19 : 23;
    const availForSubjects = contentWidth - fixedLeft - fixedMediaW - fixedRight;
    const subW = availForSubjects / Math.max(1, subjects.length);

    const shortSubjectTitle = (s: string) => {
      const map: Record<string, string> = {
        'Comunicação Linguística': 'COM. LING.',
        'Representação Matemática': 'REP. MAT.',
        'Meio Físico e Social': 'M. FÍS/SOC',
        'Expressão Manual e Plástica': 'EXP. M.P.',
        'Expressão Musical': 'EXP. MUS.',
        'Expressão Motora': 'EXP. MOT.',
        'Língua Portuguesa': 'L. PORT.',
        'Matemática': 'MAT.',
        'Estudo do Meio': 'EST. MEIO',
        'Educação Manual e Plástica': 'E.M.P.',
        'Educação Musical': 'ED. MUS.',
        'Educação Física': 'ED. FÍS.',
        'Ciências da Natureza': 'C. NAT.',
        'História': 'HIST.',
        'Geografia': 'GEOG.',
        'Educação Moral e Cívica': 'E.M.C.',
        'Educação Visual e Plástica (EVP)': 'E.V.P.',
        'Língua Estrangeira (Inglês)': 'INGLÊS',
        'Biologia': 'BIOL.',
        'Física': 'FÍS.',
        'Química': 'QUÍM.',
        'Educação Laboral': 'ED. LAB.',
        'Informática': 'INFORM.',
        'Informática / TIC': 'INFORM.',
        'Filosofia': 'FILOS.',
      };
      return map[s] || s.slice(0, isManySubjects ? 8 : 14).toUpperCase();
    };

    const wNum = isManySubjects ? 7 : 10;
    const wCod = isManySubjects ? 11 : 14;
    const wName = isManySubjects ? 42 : 54;
    const wGen = isManySubjects ? 7 : 10;

    let x = marginX;
    pdf.setFillColor(235, 235, 235);
    pdf.rect(marginX, y, contentWidth, rowH * 2, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(isManySubjects ? 4.8 : 6);

    pdf.rect(x, y, wNum, rowH * 2, 'S');
    pdf.text('Nº', x + wNum / 2, y + 7, { align: 'center' });
    x += wNum;

    pdf.rect(x, y, wCod, rowH * 2, 'S');
    pdf.text('Código', x + wCod / 2, y + 7, { align: 'center' });
    x += wCod;

    pdf.rect(x, y, wName, rowH * 2, 'S');
    pdf.text('NOME COMPLETO', x + wName / 2, y + 7, { align: 'center' });
    x += wName;

    pdf.rect(x, y, wGen, rowH * 2, 'S');
    pdf.text('Gén.', x + wGen / 2, y + 7, { align: 'center' });
    x += wGen;

    const subCols =
      resolvedPeriodo === 'FINAL'
        ? ['MT1', 'MT2', 'MT3', 'MFD']
        : ['MAC', 'NPP', 'NPT', `MT${resolvedPeriodo === 'I' ? '1' : resolvedPeriodo === 'II' ? '2' : '3'}`];

    subjects.forEach((subj) => {
      pdf.rect(x, y, subW, rowH, 'S');
      pdf.text(shortSubjectTitle(subj), x + subW / 2, y + 4, { align: 'center' });
      const cellW = subW / 4;
      subCols.forEach((sc, scIdx) => {
        pdf.rect(x + scIdx * cellW, y + rowH, cellW, rowH, 'S');
        pdf.text(sc, x + scIdx * cellW + cellW / 2, y + rowH + 4, { align: 'center' });
      });
      x += subW;
    });

    pdf.rect(x, y, fixedMediaW, rowH * 2, 'S');
    pdf.text(resolvedPeriodo === 'FINAL' ? 'MÉDIA' : `MÉD. ${resolvedPeriodo}º`, x + fixedMediaW / 2, y + 7, { align: 'center' });
    x += fixedMediaW;

    pdf.rect(x, y, fixedRight, rowH * 2, 'S');
    pdf.text('OBSERV.', x + fixedRight / 2, y + 7, { align: 'center' });
    y += rowH * 2;

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(isManySubjects ? 4.8 : 6);
    if (consolidated.students.length === 0) {
      for (let i = 0; i < 8; i++) {
        let cx = marginX;
        pdf.setTextColor(140, 140, 140);
        pdf.rect(cx, y, wNum, rowH, 'S');
        pdf.text(String(i + 1), cx + wNum / 2, y + 4, { align: 'center' });
        cx += wNum;

        pdf.rect(cx, y, wCod, rowH, 'S');
        pdf.text('—', cx + wCod / 2, y + 4, { align: 'center' });
        cx += wCod;

        pdf.rect(cx, y, wName, rowH, 'S');
        pdf.text('—', cx + wName / 2, y + 4, { align: 'center' });
        cx += wName;

        pdf.rect(cx, y, wGen, rowH, 'S');
        pdf.text('—', cx + wGen / 2, y + 4, { align: 'center' });
        cx += wGen;

        subjects.forEach(() => {
          const cellW = subW / 4;
          for (let nIdx = 0; nIdx < 4; nIdx++) {
            pdf.rect(cx + nIdx * cellW, y, cellW, rowH, 'S');
            pdf.text('—', cx + nIdx * cellW + cellW / 2, y + 4, { align: 'center' });
          }
          cx += subW;
        });

        pdf.rect(cx, y, fixedMediaW, rowH, 'S');
        pdf.text('—', cx + fixedMediaW / 2, y + 4, { align: 'center' });
        cx += fixedMediaW;

        pdf.rect(cx, y, fixedRight, rowH, 'S');
        pdf.text('—', cx + fixedRight / 2, y + 4, { align: 'center' });
        y += rowH;
      }
    } else {
      consolidated.students.forEach((stu) => {
        let cx = marginX;
        pdf.setTextColor(15, 23, 42);
        pdf.rect(cx, y, wNum, rowH, 'S');
        pdf.text(String(stu.numero), cx + wNum / 2, y + 4, { align: 'center' });
        cx += wNum;

        pdf.rect(cx, y, wCod, rowH, 'S');
        pdf.text(stu.codigo, cx + wCod / 2, y + 4, { align: 'center' });
        cx += wCod;

        pdf.rect(cx, y, wName, rowH, 'S');
        pdf.text(stu.nomeCompleto.slice(0, isManySubjects ? 24 : 31), cx + 1.2, y + 4);
        cx += wName;

        pdf.rect(cx, y, wGen, rowH, 'S');
        pdf.text(stu.genero, cx + wGen / 2, y + 4, { align: 'center' });
        cx += wGen;

        subjects.forEach((subj) => {
          const d = stu.byDiscipline[subj];
          const cellW = subW / 4;
          if (!d) {
            for (let nIdx = 0; nIdx < 4; nIdx++) {
              pdf.rect(cx + nIdx * cellW, y, cellW, rowH, 'S');
              pdf.setTextColor(140, 140, 140);
              pdf.text('—', cx + nIdx * cellW + cellW / 2, y + 4, { align: 'center' });
            }
            cx += subW;
            return;
          }
          const tObj = resolvedPeriodo === 'I' ? d.t1 : resolvedPeriodo === 'II' ? d.t2 : d.t3;
          const nums =
            resolvedPeriodo === 'FINAL'
              ? [d.t1.mt, d.t2.mt, d.t3.mt, d.mfd]
              : [tObj.mac, tObj.npp, tObj.npt, tObj.mt];

          nums.forEach((n, nIdx) => {
            if (nIdx === 3) {
              pdf.setFillColor(245, 245, 245);
              pdf.rect(cx + nIdx * cellW, y, cellW, rowH, 'FD');
              pdf.setFont('helvetica', 'bold');
            } else {
              pdf.rect(cx + nIdx * cellW, y, cellW, rowH, 'S');
              pdf.setFont('helvetica', 'normal');
            }
            pdf.setTextColor(15, 23, 42);
            pdf.text(formatPdfCell(n, true), cx + nIdx * cellW + cellW / 2, y + 4, {
              align: 'center',
            });
          });
          cx += subW;
        });

        const periodAvg =
          resolvedPeriodo === 'FINAL'
            ? stu.mediaFinalGeral
            : resolvedPeriodo === 'I'
            ? stu.mediaTrimestral.t1.mt
            : resolvedPeriodo === 'II'
            ? stu.mediaTrimestral.t2.mt
            : stu.mediaTrimestral.t3.mt;
        const periodPassed = isPassingGradeForClass(periodAvg, consolidated.classe);

        pdf.setFillColor(242, 242, 242);
        pdf.rect(cx, y, fixedMediaW, rowH, 'FD');
        pdf.setFont('helvetica', 'bold');
        pdf.setTextColor(15, 23, 42);
        pdf.text(formatPdfCell(periodAvg, true), cx + fixedMediaW / 2, y + 4, { align: 'center' });
        cx += fixedMediaW;

        pdf.setFillColor(242, 242, 242);
        pdf.rect(cx, y, fixedRight, rowH, 'FD');
        pdf.setTextColor(15, 23, 42);
        pdf.text(periodPassed ? 'Transita' : 'Não Transita', cx + fixedRight / 2, y + 4, {
          align: 'center',
        });
        pdf.setFont('helvetica', 'normal');
        y += rowH;
      });
    }
  }

  if (isQual) {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(6.5);
    pdf.setTextColor(71, 85, 105);
    pdf.text(
      'LEGENDA QUALITATIVA (Iniciação, 1ª e 2ª Classe): MB = Muito Bom  |  B = Bom  |  S = Suficiente  |  M = Mau  |  P = Péssimo',
      marginX,
      y + 5
    );
  }

  if (y + 28 > pageHeight - 6) {
    pdf.addPage();
    y = 14;
  }

  const sigY = Math.min(185, y + 11);
  const resolvedSchoolDirector = resolveSchoolDirectorName(null, consolidated.schoolName);
  const resolvedSubDirector = resolveSchoolSubdirectorPedagogicoName(null, consolidated.schoolName);

  pdf.setTextColor(0, 0, 0);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(7.8);

  if (isSingleDiscipline) {
    const col1X = pageWidth * 0.19;
    const col2X = pageWidth * 0.50;
    const col3X = pageWidth * 0.81;

    pdf.text('O(A) PROFESSOR(A)', col1X, sigY, { align: 'center' });
    pdf.text('VISTO: O(A) SUBDIRECTOR(A) PEDAGÓGICO(A)', col2X, sigY, { align: 'center' });
    pdf.text('VISTO: O(A) DIRECTOR(A) DA ESCOLA', col3X, sigY, { align: 'center' });

    pdf.setDrawColor(0, 0, 0);
    pdf.setLineWidth(0.45);
    pdf.line(col1X - 32, sigY + 12, col1X + 32, sigY + 12);
    pdf.line(col2X - 32, sigY + 12, col2X + 32, sigY + 12);
    pdf.line(col3X - 32, sigY + 12, col3X + 32, sigY + 12);

    pdf.setFont('helvetica', 'bold');
    pdf.text(profLabel.slice(0, 36), col1X, sigY + 16.5, { align: 'center' });
    pdf.text(resolvedSubDirector.slice(0, 36), col2X, sigY + 16.5, { align: 'center' });
    pdf.text(resolvedSchoolDirector.slice(0, 36), col3X, sigY + 16.5, { align: 'center' });
  } else {
    const leftSigX = pageWidth * 0.28;
    const rightSigX = pageWidth * 0.72;

    pdf.text('O(A) SUBDIRECTOR(A) PEDAGÓGICO(A)', leftSigX, sigY, { align: 'center' });
    pdf.text('O(A) DIRECTOR(A) DA ESCOLA', rightSigX, sigY, { align: 'center' });

    pdf.setDrawColor(0, 0, 0);
    pdf.setLineWidth(0.45);
    pdf.line(leftSigX - 38, sigY + 12, leftSigX + 38, sigY + 12);
    pdf.line(rightSigX - 38, sigY + 12, rightSigX + 38, sigY + 12);

    pdf.setFont('helvetica', 'bold');
    pdf.text(resolvedSubDirector.slice(0, 42), leftSigX, sigY + 16.5, { align: 'center' });
    pdf.text(resolvedSchoolDirector.slice(0, 42), rightSigX, sigY + 16.5, { align: 'center' });
  }

  const discSlug = isSingleDiscipline ? targetDisciplina : 'todas_disciplinas';
  const perSlug =
    resolvedPeriodo === 'FINAL'
      ? 'pauta_final'
      : isSingleDiscipline
      ? `minipauta_${resolvedPeriodo}_trimestre`
      : `pauta_final_${resolvedPeriodo}_trimestre`;
  const fileSlug = `${perSlug}_${discSlug}_${consolidated.classe}_${consolidated.turma}`
    .replace(/\s+/g, '_')
    .toLowerCase();
  pdf.save(`${fileSlug}.pdf`);
}

function normalizeDisciplineToken(value: string = ''): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getAssignedDisciplinasForTeacherTurma(
  assignmentSubject: string | undefined,
  teacherFallbackDisciplinas: string | undefined,
  classe: string
): string[] {
  const official = getDisciplinasForClass(classe);
  const raw = (assignmentSubject || teacherFallbackDisciplinas || '').trim();
  const normRaw = normalizeDisciplineToken(raw);

  if (
    !normRaw ||
    normRaw.includes('regente') ||
    normRaw.includes('ensino geral') ||
    normRaw.includes('todas') ||
    normRaw.includes('monodocente') ||
    normRaw.includes('geral')
  ) {
    return official;
  }

  const tokens = raw
    .split(/[,;&/|]+/)
    .map((t) => normalizeDisciplineToken(t))
    .filter(Boolean);

  if (tokens.length === 0) return official;

  const aliases: Record<string, string[]> = {
    'comunicacao linguistica': ['comunicacao linguistica', 'literatura infantil', 'linguagem'],
    'representacao matematica': ['representacao matematica', 'matematica iniciacao'],
    'meio fisico e social': ['meio fisico e social', 'meio fisico', 'meio social'],
    'expressao manual e plastica': ['expressao manual e plastica', 'expressao plastica'],
    'expressao musical': ['expressao musical'],
    'expressao motora': ['expressao motora', 'psicomotricidade'],
    'lingua portuguesa': ['portugues', 'lingua portuguesa', 'lp'],
    'matematica': ['matematica', 'mat'],
    'estudo do meio': ['estudo do meio', 'meio'],
    'educacao manual e plastica': ['educacao manual', 'emp', 'manual e plastica'],
    'educacao musical': ['musica', 'educacao musical'],
    'educacao fisica': ['educacao fisica', 'ed fisica', 'ef'],
    'ciencias da natureza': ['ciencias', 'ciencias da natureza', 'ciencias naturais', 'cn'],
    'historia': ['historia', 'hist'],
    'geografia': ['geografia', 'geo'],
    'educacao moral e civica': ['moral', 'civica', 'emc', 'educacao moral'],
    'educacao visual e plastica (evp)': ['evp', 'visual e plastica', 'educacao visual'],
    'lingua estrangeira (ingles)': ['ingles', 'lingua estrangeira', 'lingua inglesa', 'english'],
    'biologia': ['biologia', 'bio'],
    'fisica': ['fisica', 'fis'],
    'quimica': ['quimica', 'quim'],
    'educacao laboral': ['laboral', 'educacao laboral'],
    'informatica': ['informatica', 'tic', 'informatica tic'],
    'filosofia': ['filosofia', 'fil'],
  };

  const matched = official.filter((disc) => {
    const normDisc = normalizeDisciplineToken(disc);
    const discAliases = aliases[normDisc] || [];
    return tokens.some((tok) => {
      if (tok === normDisc || normDisc.includes(tok) || tok.includes(normDisc)) return true;
      return discAliases.some((al) => tok === al || tok.includes(al) || al.includes(tok));
    });
  });

  if (matched.length > 0) return matched;
  return [raw];
}

export function getExistingMiniPautaRecord(
  schoolName: string,
  classe: string,
  turma: string,
  disciplina: string
): TeacherMiniPautaRecord | undefined {
  const normC = normalizeClasseName(classe);
  const normT = normalizeTurmaName(turma);
  const normDisc = (disciplina || '').trim().toLowerCase();
  const cleanSchool = (schoolName || '').trim();
  const hasRealSchool = Boolean(cleanSchool && !isPlaceholderSchoolName(cleanSchool));

  return getStoredMiniPautas().find((r) => {
    if (normalizeClasseName(r.classe) !== normC) return false;
    if (normalizeTurmaName(r.turma) !== normT) return false;
    if ((r.disciplina || '').trim().toLowerCase() !== normDisc) return false;
    if (!hasRealSchool) return true;
    const recSchool = (r.schoolName || '').trim();
    if (!recSchool || isPlaceholderSchoolName(recSchool)) return false;
    return areSameCanonicalSchool({ name: recSchool }, { name: cleanSchool });
  });
}

export function isTeacherOwnerOfMiniPautaRecord(
  record: TeacherMiniPautaRecord | undefined,
  teacherId: string,
  teacherName: string,
  extraIdentity?: { email?: string; biNif?: string; schoolName?: string }
): boolean {
  if (!record) return true;
  const recId = (record.teacherId || '').trim();
  const userId = (teacherId || '').trim();
  if (recId && userId) {
    if (recId === userId) return true;
    const baseRecId = stripTeacherIdPrefix(recId);
    const baseUserId = stripTeacherIdPrefix(userId);
    if (baseRecId && baseUserId && baseRecId === baseUserId) return true;
  }

  const normRecName = normalizeStudentMatchKey(record.teacherName || '');
  const normUserName = normalizeStudentMatchKey(teacherName || '');
  if (normRecName && normUserName && normRecName === normUserName) return true;

  if (!recId || recId === 'prof-titular' || !normRecName || normRecName.includes('professor a titular')) {
    return true;
  }

  if (
    isSameCanonicalTeacher(
      {
        id: record.teacherId,
        name: record.teacherName,
        schoolName: record.schoolName,
      },
      {
        id: teacherId,
        name: teacherName,
        email: extraIdentity?.email,
        biNif: extraIdentity?.biNif,
        schoolName: extraIdentity?.schoolName,
      }
    )
  ) {
    return true;
  }

  return false;
}

