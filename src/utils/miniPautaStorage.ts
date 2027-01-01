import {
  saveMiniPautaToFirestore,
  saveMiniPautasBatchToFirestore,
  isBannedSchoolOrEntity,
  isEntityTombstoned,
  type CloudWriteResult,
} from './firestoreSync';
import { areSameCanonicalSchool, isPlaceholderSchoolName, resolveCanonicalSchool } from './schoolMatcher';
import { postSigreBroadcast } from './realtimeBroadcast';
import { supabaseDeleteConfirmed } from './supabaseSync';
import {
  getStudentsForTurma,
  normalizeClasseName,
  normalizeTurmaName,
  type TurmaStudentItem,
} from './turmaStudentsService';
import {
  getStoredTeachers,
  getEffectiveTeacherAssignments,
  isSubdirectorOrNonTeachingRole,
  stripTeacherIdPrefix,
  isSameCanonicalTeacher,
} from './teacherStorage';
import { resolveSchoolDirectorName, resolveSchoolSubdirectorPedagogicoName } from './authApprovalStorage';
import { getAngolaEmblemPngDataUrl } from './angolaEmblem';
import { isMonodocenciaCoadjuvadaClass } from '../data/classesConfig';
import { hasSchoolCargoCapability } from './roleCargoService';
import type { UserAccount } from '../types';
import {
  normalizeMiniPautaRecord,
  readSelfHealingStorageArray,
  safeArray,
  safeTrim,
} from './gradeDataSanitizer';
import {
  getEvaluationRule,
  getDisciplinasFor5And6ByRegime,
  inferRegime56FromDiscipline,
  inferSchoolDefaultRegime56,
  isFifthOrSixthClass,
  normalizeRegimePedagogico,
  normalizeLegacyEducationLevel,
  suggestQualitativeFromScore,
  isValidQualitativeGrade,
  type EducationLevelId,
  type EvaluationScaleMode,
  type QualitativeGradeLabel,
  type RegimePedagogico,
} from '../data/educationStructure';
import {
  roundOfficialUnit,
  getDecretoCycleLevel,
  isNationalExamClass,
  isTwelfthGradeExamClass,
  isSecondGradeClass,
  isExclusivelyQualitativeClass,
  isNoRetentionClass,
  calcMACFromEvaluations,
  calcOfficialMT,
  calcOfficialMT3ExamClass,
  calcOfficialMFD,
  calcOfficialMFED,
  calcOfficialMEC,
  calcOfficialMFDCombined,
  applySpecialExamOverride,
  getOfficialQualitativeLabel,
  getOfficialQualitativeSigla,
  getMaxUnjustifiedAbsencesPerTrimester,
  evaluateStudentDecretoOutcome,
  isArt35NegativeMention,
  getOfficialReportMetadata,
  getSpecialEvaluationAccommodations,
  type DecretoCycleLevel,
  type AnexoIQualitativeLabel,
  type AnexoIIQualitativeLabel,
  type OfficialQualitativeLabel,
  type OfficialOutcomeStatus,
  type SpecialExamScores,
  type StudentOutcomeEvaluation,
  type OfficialReportMetadata,
} from './decreto424Engine';

export {
  roundOfficialUnit,
  getDecretoCycleLevel,
  isNationalExamClass,
  isTwelfthGradeExamClass,
  isSecondGradeClass,
  isExclusivelyQualitativeClass,
  isNoRetentionClass,
  calcMACFromEvaluations,
  calcOfficialMT,
  calcOfficialMT3ExamClass,
  calcOfficialMFD,
  calcOfficialMFED,
  calcOfficialMEC,
  calcOfficialMFDCombined,
  applySpecialExamOverride,
  getOfficialQualitativeLabel,
  getOfficialQualitativeSigla,
  getMaxUnjustifiedAbsencesPerTrimester,
  evaluateStudentDecretoOutcome,
  isArt35NegativeMention,
  getOfficialReportMetadata,
  getSpecialEvaluationAccommodations,
  type DecretoCycleLevel,
  type AnexoIQualitativeLabel,
  type AnexoIIQualitativeLabel,
  type OfficialQualitativeLabel,
  type OfficialOutcomeStatus,
  type SpecialExamScores,
  type StudentOutcomeEvaluation,
  type OfficialReportMetadata,
};

export type ClassGradingScaleType = 'qualitativo' | 'escala_0_10' | 'escala_0_20';

export type QualitativeRatingLabel =
  | 'Excelente'
  | 'Bom'
  | 'Suficiente'
  | 'Insuficiente'
  | 'Mau';

export interface ClassGradingScaleConfig {
  type: ClassGradingScaleType;
  scaleType: ClassGradingScaleType;
  evaluationMode: EvaluationScaleMode;
  escalaCodigo: 'qualitativa_0_10' | '0_10' | '0_20';
  levelId: EducationLevelId;
  optionId: string;
  showQualitative: boolean;
  requiresQualitativeOnSubmit: boolean;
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

/**
 * Anexo I — Decreto Executivo n.º 424/25 (4 níveis qualitativos para Pré-Escolar e Ensino Primário)
 * Valores numéricos ancorados na escala oficial 1–10 (E: 9–10, B: 7–8, S: 5–6, I: 1–4).
 */
export const QUALITATIVE_SCALE_OPTIONS: {
  label: AnexoIQualitativeLabel;
  sigla: 'E' | 'B' | 'S' | 'I';
  shortLabel: 'E' | 'B' | 'S' | 'I';
  score: number;
  isPositive: boolean;
}[] = [
  { label: 'Excelente', sigla: 'E', shortLabel: 'E', score: 9, isPositive: true },
  { label: 'Bom', sigla: 'B', shortLabel: 'B', score: 7, isPositive: true },
  { label: 'Suficiente', sigla: 'S', shortLabel: 'S', score: 5, isPositive: true },
  { label: 'Insuficiente', sigla: 'I', shortLabel: 'I', score: 3, isPositive: false },
];

/**
 * Grelha oficial de disciplinas do Sistema de Educação e Ensino de Angola (MED / INIDE):
 * - Classe de Iniciação (Educação Pré-Escolar):
 *   Comunicação Linguística, Representação Matemática, Meio Físico e Social, Expressão Manual e Plástica, Expressão Musical, Expressão Motora
 * - 1ª, 2ª, 3ª e 4ª Classe (Ensino Primário — Monodocência):
 *   Língua Portuguesa, Matemática, Estudo do Meio, Educação Manual e Plástica, Educação Musical, Educação Física
 * - 5ª e 6ª Classe (Ensino Primário — Monodocência Assistida / Coadjuvada):
 *   Língua Portuguesa, Ciências Integradas, Matemática, Cidadania e Desenvolvimento, Educação Física e Artística, Língua Francesa, Língua de Angola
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
export function getDisciplinasForClass(
  classe: string = '',
  regimePedagogico?: RegimePedagogico | string | null
): string[] {
  const norm = String(classe ?? '')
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
    if (/(?:\b3\b|3\s*[.ªaºo]|etapa\s*3|\biii\b)/i.test(norm)) {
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

  // 7ª, 8ª, 9ª Classe e I.º/II.º Ano do EJA (I.º Ciclo do Ensino Secundário / Adultos)
  if (
    norm.startsWith('7') ||
    norm.startsWith('8') ||
    norm.startsWith('9') ||
    norm.includes('eja')
  ) {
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

  // 5ª e 6ª Classe: separa rigorosamente REGIME_REGULAR (9) vs MONODOCENCIA_ASSISTIDA (7)
  if (norm.startsWith('5') || norm.startsWith('6')) {
    return getDisciplinasFor5And6ByRegime(regimePedagogico);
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

export const NO_DISCIPLINES_LABEL = 'Sem disciplinas atribuídas';

export function isZeroDisciplinesMarker(value?: string): boolean {
  const norm = String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (
    norm === 'sem disciplinas atribuidas' ||
    norm === 'sem disciplinas' ||
    norm === 'sem disciplina' ||
    norm === 'nenhuma' ||
    norm === 'nenhuma disciplina' ||
    norm === '0 disciplinas'
  );
}

/**
 * Lista de disciplinas atribuíveis a um docente na classe.
 * Mantém a grelha oficial do MED/INIDE e assegura que turmas monodocentes
 * possam ter 0, 1, 2, 3, 4, 5, 6 ou 7+ disciplinas atribuídas (incluindo
 * disciplinas complementares do Ensino Primário como Educação Moral e Cívica).
 */
export function getAssignableDisciplinasForClass(
  classe: string = '',
  regimePedagogico?: RegimePedagogico | string | null
): string[] {
  const official = getDisciplinasForClass(classe, regimePedagogico);
  if (isFifthOrSixthClass(classe) && regimePedagogico) {
    return Array.isArray(official) ? official : [];
  }
  const norm = classe
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  const complementaryMonodocente = [
    'Educação Moral e Cívica',
    'Ciências da Natureza',
    'História',
    'Geografia',
  ];

  const isPrimaryOrMono =
    norm.includes('iniciacao') ||
    norm.includes('pre-escolar') ||
    norm.includes('pre escolar') ||
    norm.startsWith('1') ||
    norm.startsWith('2') ||
    norm.startsWith('3') ||
    norm.startsWith('4') ||
    norm.includes('praeer') ||
    norm.includes('praaer') ||
    norm.includes('etapa') ||
    norm.includes('modulo');

  if (!isPrimaryOrMono || official.length >= 7) {
    return official;
  }

  const extended = [...official];
  for (const extra of complementaryMonodocente) {
    if (extended.length >= 7) break;
    if (!extended.includes(extra)) {
      extended.push(extra);
    }
  }
  return extended;
}

/**
 * Apenas Directores e Subdirectores escolares podem lançar notas de apoio
 * em turmas específicas quando um professor se atrasa.
 */
export function canDirectorOrSubdirectorLaunchGrades(
  user?: {
    role?: string;
    schoolRole?: string;
    cargoTitle?: string;
    adminRole?: string;
    adminStaffRole?: string;
    email?: string;
  } | null
): boolean {
  if (!user || String(user.role || '').toLowerCase() !== 'diretor') return false;
  return hasSchoolCargoCapability(user as Partial<UserAccount>, 'canApprovePautas');
}

/**
 * Regras oficiais de avaliação por nível/classe (fonte única: src/data/educationStructure.ts):
 * - Iniciação (Pré-escolar) e 1.ª Classe -> Qualitativa (Excelente, Bom, Suficiente, Insuficiente) + Quantitativa (0–10)
 * - Primário Regular (2.ª–6.ª), Monodocência Assistida/Coadjuvada (5.ª–6.ª), Primário de Adultos (Módulos 1–3), PRAEER (1.ª–3.ª Etapa) -> Quantitativa 0–10 apenas
 * - I.º Ciclo (7.ª–9.ª), Adultos I.º Ciclo (I.º e II.º Ano do EJA), II.º Ciclo (3 cursos / 10.ª–13.ª) -> Quantitativa 0–20 apenas
 */
export function getGradingScaleForClass(
  classe: string = '',
  levelId?: EducationLevelId | string | null
): ClassGradingScaleConfig {
  const rule = levelId
    ? getEvaluationRule({ levelId, classe, optionId: classe })
    : getEvaluationRule({ classe });

  if (rule.mode === 'quantitativa_0_20') {
    return {
      type: 'escala_0_20',
      scaleType: 'escala_0_20',
      evaluationMode: 'quantitativa_0_20',
      escalaCodigo: '0_20',
      levelId: rule.levelId,
      optionId: rule.optionId,
      showQualitative: false,
      requiresQualitativeOnSubmit: false,
      min: 0,
      max: 20,
      maxNumeric: 20,
      passingScore: 10,
      minPassNumeric: 10,
      honorScore: 17,
      badgeLabel: 'Escala Quantitativa de 0 a 20 Valores (Positiva ≥ 10)',
      badgeText: '0 a 20 valores',
      shortScaleLabel: '0–20 valores',
      description: `${rule.optionId || classe || 'Secundário'}, Quantitativa 0–20 (Positiva ≥ 10)`,
    };
  }

  if (rule.mode === 'qualitativa_e_0_10') {
    return {
      type: 'qualitativo',
      scaleType: 'qualitativo',
      evaluationMode: 'qualitativa_e_0_10',
      escalaCodigo: 'qualitativa_0_10',
      levelId: rule.levelId,
      optionId: rule.optionId,
      showQualitative: true,
      requiresQualitativeOnSubmit: true,
      min: 0,
      max: 10,
      maxNumeric: 10,
      passingScore: 5,
      minPassNumeric: 5,
      honorScore: 9,
      badgeLabel: 'Qualitativa (Excelente, Bom, Suficiente, Insuficiente) + Quantitativa (0–10)',
      badgeText: 'Qualitativa + 0–10',
      shortScaleLabel: 'Qualitativa + 0–10',
      description: `${rule.optionId || classe}, Qualitativa + Quantitativa 0–10`,
    };
  }

  return {
    type: 'escala_0_10',
    scaleType: 'escala_0_10',
    evaluationMode: 'quantitativa_0_10',
    escalaCodigo: '0_10',
    levelId: rule.levelId,
    optionId: rule.optionId,
    showQualitative: false,
    requiresQualitativeOnSubmit: false,
    min: 0,
    max: 10,
    maxNumeric: 10,
    passingScore: 5,
    minPassNumeric: 5,
    honorScore: 9,
    badgeLabel: 'Escala Quantitativa de 0 a 10 Valores (Positiva ≥ 5)',
    badgeText: '0 a 10 valores',
    shortScaleLabel: '0–10 valores',
    description: `${rule.optionId || classe || 'Ensino Primário'}, Quantitativa 0–10 (Positiva ≥ 5)`,
  };
}

/**
 * Fórmula oficial — Anexo III do Decreto Executivo n.º 424/25:
 * MT = (MAC + NPT) / 2, arredondada às unidades mais próximas (Art. 16.º n.º 2).
 */
export function calculateTrimesterAverage(mac: number, npt: number): number {
  return calcOfficialMT(mac, npt);
}

/**
 * Normaliza uma nota para o limite da escala da classe com arredondamento oficial às unidades.
 */
export function normalizeGradeForClassScale(raw: number, maxNumeric: number): number {
  const safeRaw = Number.isFinite(raw) ? raw : 0;
  if (safeRaw <= 0) return 0;
  if (maxNumeric === 10 && safeRaw > 10 && safeRaw <= 20) {
    return roundOfficialUnit(safeRaw / 2);
  }
  return roundOfficialUnit(Math.min(maxNumeric, Math.max(0, safeRaw)));
}

export function numericToQualitativeLabel(score: number, scaleMax = 10): QualitativeRatingLabel {
  const safeScore = Number(score) || 0;
  if (scaleMax === 20 || safeScore > 10) {
    return getOfficialQualitativeLabel(safeScore, '7ª Classe');
  }
  if (scaleMax === 5) {
    const mapped10 = safeScore * 2;
    return getOfficialQualitativeLabel(mapped10, '4ª Classe');
  }
  return getOfficialQualitativeLabel(safeScore, '4ª Classe');
}

export function numericToQualitativeSigla(
  score: number,
  scaleMax = 10
): 'E' | 'B' | 'S' | 'I' | 'M' {
  const label = numericToQualitativeLabel(score, scaleMax);
  switch (label) {
    case 'Excelente':
      return 'E';
    case 'Bom':
      return 'B';
    case 'Suficiente':
      return 'S';
    case 'Insuficiente':
      return 'I';
    case 'Mau':
      return 'M';
  }
}

export function qualitativeLabelToNumeric(
  label: QualitativeRatingLabel | 'Muito Bom' | 'Péssimo' | string,
  scaleMax = 10
): number {
  const norm = String(label || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  let base10 = 5;
  if (norm === 'excelente' || norm === 'muito bom' || norm === 'e' || norm === 'mb') {
    base10 = 9;
  } else if (norm === 'bom' || norm === 'b') {
    base10 = 7;
  } else if (norm === 'suficiente' || norm === 's') {
    base10 = 5;
  } else if (norm === 'insuficiente' || norm === 'i') {
    base10 = 3;
  } else if (norm === 'mau' || norm === 'pessimo' || norm === 'm' || norm === 'p') {
    base10 = 2;
  }

  if (scaleMax === 20) return base10 * 2;
  if (scaleMax === 5) return Math.max(1, Math.min(5, Math.round(base10 / 2)));
  return base10;
}

export function isPassingGradeForClass(score: number, classe: string): boolean {
  const scale = getGradingScaleForClass(classe);
  const rounded = roundOfficialUnit(score);
  if (scale.type === 'qualitativo') {
    const label = getOfficialQualitativeLabel(rounded, classe);
    return label === 'Excelente' || label === 'Bom' || label === 'Suficiente';
  }
  return rounded >= scale.passingScore;
}

export function formatNumericScoreClean(score: number): string {
  const num = Number(score || 0);
  if (!Number.isFinite(num) || num <= 0) return '0';
  return String(roundOfficialUnit(num));
}

export function formatGradeForClass(
  score: number,
  classe: string,
  mode: 'full' | 'compact' = 'full',
  explicitQualitativa?: QualitativeGradeLabel | '' | null,
  levelId?: EducationLevelId | string | null
): string {
  const scale = getGradingScaleForClass(classe, levelId);
  if (scale.showQualitative) {
    const hasScore = Number.isFinite(Number(score)) && Number(score) > 0;
    const qual = isValidQualitativeGrade(explicitQualitativa)
      ? explicitQualitativa
      : hasScore
      ? suggestQualitativeFromScore(score, 10)
      : '';
    if (!hasScore && !qual) return '—';
    const numStr = hasScore ? formatNumericScoreClean(score) : '';
    if (mode === 'compact') {
      const sigla = qual
        ? qual === 'Excelente'
          ? 'E'
          : qual === 'Bom'
          ? 'B'
          : qual === 'Suficiente'
          ? 'S'
          : 'I'
        : '';
      return numStr && sigla ? `${numStr} (${sigla})` : numStr || sigla || '—';
    }
    return numStr && qual ? `${numStr}, ${qual}` : qual || numStr || '—';
  }
  return formatNumericScoreClean(score);
}

export function clampScoreForClass(score: number, classe: string): number {
  const scale = getGradingScaleForClass(classe);
  const num = Number(score);
  if (!Number.isFinite(num) || num <= 0) return 0;
  const clamped = Math.max(scale.min, Math.min(scale.max, num));
  return roundOfficialUnit(clamped);
}

export interface TrimestreGrades {
  mac: number;
  nt?: number;
  npt: number;
  npp?: number;
  mt: number;
  /** Avaliação qualitativa explícita para Iniciação e 1.ª Classe */
  qualitativa?: QualitativeGradeLabel | '';
  /** Verdadeiro quando o docente escolheu/editou manualmente a menção qualitativa */
  qualitativaManual?: boolean;
  continuousEvals?: number[];
  faltasInjustificadas?: number;
}

export function getTrimestreNT(t?: Partial<TrimestreGrades> | null): number {
  return Number(t?.npt ?? t?.nt ?? 0);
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
  exameNacional?: number | null;
  isExameCombinado?: boolean;
  notaCombinada1?: number | null;
  notaCombinada2?: number | null;
  mec?: number | null;
  mfed?: number | null;
  exameRecurso?: number | null;
  exameExtraordinario?: number | null;
  exameMelhoria?: number | null;
  apreciacaoDescritiva?: string;
}

export interface TeacherMiniPautaRecord {
  id: string;
  teacherId: string;
  teacherName: string;
  schoolName: string;
  /** Identificador canónico dos 8 níveis de ensino (retro-compatível por inferência) */
  nivelEnsino?: EducationLevelId;
  /** Opção seleccionada do nível (ex.: 1.ª Classe, Módulo 1, 1.ª Etapa, curso do II.º Ciclo) */
  opcaoNivel?: string;
  /** Escala oficial gravada com a mini-pauta */
  escalaAvaliacao?: 'qualitativa_0_10' | '0_10' | '0_20';
  classe: string;
  turma: string;
  sala: string;
  turno: 'Manhã' | 'Tarde' | 'Noite';
  anoLectivo: string;
  regimeClasse: 'monodocente' | 'monodocencia_coadjuvada' | 'pluridocente';
  regimePedagogico?: RegimePedagogico | string | null;
  regime_pedagogico?: RegimePedagogico | string | null;
  turmaId?: string;
  disciplina: string;
  trimestresSubmetidos: ('I' | 'II' | 'III')[];
  status: 'rascunho' | 'submetida' | 'homologada';
  updatedAt: string;
  _updatedAt?: number;
  launchedByLeadership?: boolean;
  lastEditedByName?: string;
  lastEditedByRole?: string;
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
      exameNacional?: number | null;
      isExameCombinado?: boolean;
      notaCombinada1?: number | null;
      notaCombinada2?: number | null;
      mec?: number | null;
      mfed?: number | null;
      exameRecurso?: number | null;
      exameExtraordinario?: number | null;
      exameMelhoria?: number | null;
      apreciacaoDescritiva?: string;
      faltasInjustificadasMax?: number;
    }
  >;
  mediaTrimestral: {
    t1: TrimestreGrades;
    t2: TrimestreGrades;
    t3: TrimestreGrades;
  };
  mediaFinalGeral: number;
  comportamento: string;
  observacaoFinal: OfficialOutcomeStatus;
  outcome?: StudentOutcomeEvaluation;
  apreciacaoDescritiva?: string;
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
  regimeClasse: 'monodocente' | 'monodocencia_coadjuvada' | 'pluridocente';
  regimePedagogico?: RegimePedagogico;
  gradingScale: ClassGradingScaleConfig;
  isAutomaticTransitionClass: boolean;
  isNationalExamClass: boolean;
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

export function calcMT(mac: number, npt: number): number {
  return calcOfficialMT(mac, npt);
}

export function calcMFD(
  mt1: number,
  mt2: number,
  mt3: number,
  activeTrimestres?: ('I' | 'II' | 'III')[]
): number {
  return calcOfficialMFD(mt1, mt2, mt3, activeTrimestres);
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
  schoolId?: string,
  regimePedagogico?: RegimePedagogico | string | null,
  turmaId?: string
): TurmaRosterAndTeacherInfo {
  const normClasse = normalizeClasseName(classe || '4ª Classe');
  const normTurma = normalizeTurmaName(turma || 'Turma A');

  let canonicalSchoolName = (schoolName || '').trim();
  let canonicalSchoolId = (schoolId || '').trim();
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    const { items: parsedSchools } = readSelfHealingStorageArray<any>(
      'local',
      'ucore_admin_schools',
      (s) => (s && typeof s === 'object' ? s : null)
    );
    if (parsedSchools.length > 0) {
      const matched = resolveCanonicalSchool(parsedSchools, {
        schoolId: canonicalSchoolId || undefined,
        schoolName: !isPlaceholderSchoolName(canonicalSchoolName) ? canonicalSchoolName : undefined,
      });
      if (matched?.name) canonicalSchoolName = matched.name;
      if (matched?.id) canonicalSchoolId = matched.id;
    }
  }

  const rawResult = getStudentsForTurma({
    schoolId: canonicalSchoolId || undefined,
    schoolName: canonicalSchoolName,
    gradeClass: normClasse,
    turma: normTurma,
    regimePedagogico,
    turmaId,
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

let _legacyMiniPautaKeysCleaned = false;
let _cachedMiniPautasRaw: string | null = null;
let _cachedMiniPautasResult: TeacherMiniPautaRecord[] | null = null;

export function getStoredMiniPautas(): TeacherMiniPautaRecord[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return INITIAL_TEACHER_MINI_PAUTAS;
  }
  try {
    if (!_legacyMiniPautaKeysCleaned) {
      _legacyMiniPautaKeysCleaned = true;
      LEGACY_STORAGE_KEYS.forEach((k) => {
        try {
          localStorage.removeItem(k);
        } catch {
          // ignore
        }
      });
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      _cachedMiniPautasRaw = null;
      _cachedMiniPautasResult = INITIAL_TEACHER_MINI_PAUTAS;
      return INITIAL_TEACHER_MINI_PAUTAS;
    }
    if (raw === _cachedMiniPautasRaw && _cachedMiniPautasResult !== null) {
      return _cachedMiniPautasResult;
    }
    const { items, wasCorrupted } = readSelfHealingStorageArray<TeacherMiniPautaRecord>(
      'local',
      STORAGE_KEY,
      normalizeMiniPautaRecord,
      { healIfPartiallyCorrupted: true }
    );
    if (wasCorrupted) {
      _cachedMiniPautasRaw = localStorage.getItem(STORAGE_KEY);
    } else {
      _cachedMiniPautasRaw = raw;
    }
    _cachedMiniPautasResult = items;
    return items;
  } catch {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {}
    _cachedMiniPautasRaw = null;
    _cachedMiniPautasResult = INITIAL_TEACHER_MINI_PAUTAS;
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

function extractExplicitRecordRegime56(record: any): RegimePedagogico | undefined {
  if (!record || !isFifthOrSixthClass(normalizeClasseName(record.classe || record.className || ''))) {
    return undefined;
  }
  const raw = record.regimePedagogico || record.regime_pedagogico;
  if (raw) return normalizeRegimePedagogico(raw, 'REGIME_REGULAR');
  if (record.nivelEnsino === 'primario_monodocencia_assistida' || record.regimeClasse === 'monodocencia_coadjuvada') {
    return 'MONODOCENCIA_ASSISTIDA';
  }
  if (record.nivelEnsino === 'primario_regular') {
    return 'REGIME_REGULAR';
  }
  const idLow = String(record.id || '').toLowerCase();
  if (idLow.includes('monodocencia-assistida') || idLow.includes('monodocencia_assistida')) {
    return 'MONODOCENCIA_ASSISTIDA';
  }
  return inferRegime56FromDiscipline(record.disciplina || record.subject);
}

export function buildCanonicalMiniPautaId(
  schoolName: string = '',
  classe: string = '',
  turma: string = '',
  disciplina: string = '',
  regimePedagogico?: RegimePedagogico | string | null
): string {
  const cleanSchool = (schoolName || '').trim();
  const schoolSlug =
    cleanSchool && !isPlaceholderSchoolName(cleanSchool)
      ? normalizeMiniPautaToken(cleanSchool)
      : 'escola-geral';
  const normC = normalizeClasseName(classe || '4ª Classe');
  const classeSlug = normalizeMiniPautaToken(normC);
  const turmaSlug = normalizeMiniPautaToken(normalizeTurmaName(turma || 'Turma A'));
  const discSlug = normalizeMiniPautaToken(disciplina || 'disciplina');
  const isAssistida56 =
    isFifthOrSixthClass(normC) &&
    Boolean(regimePedagogico) &&
    normalizeRegimePedagogico(regimePedagogico, 'REGIME_REGULAR') === 'MONODOCENCIA_ASSISTIDA';
  return isAssistida56
    ? `mp-${schoolSlug}-${classeSlug}-${turmaSlug}-${discSlug}-monodocencia-assistida`
    : `mp-${schoolSlug}-${classeSlug}-${turmaSlug}-${discSlug}`;
}

export function buildMiniPautaCanonicalKey(record: any): string {
  if (!record || typeof record !== 'object') return '';
  const normC = normalizeClasseName(record.classe || record.className || '');
  const classe = normalizeMiniPautaToken(normC);
  const turma = normalizeMiniPautaToken(normalizeTurmaName(record.turma || ''));
  const disc = normalizeMiniPautaToken(record.disciplina || record.subject || '');
  const rawSchool = String(record.schoolName || '').trim();
  const schoolPart =
    rawSchool && !isPlaceholderSchoolName(rawSchool)
      ? normalizeMiniPautaToken(rawSchool)
      : '';
  if (classe && turma && disc) {
    const reg56 = extractExplicitRecordRegime56(record);
    return reg56 === 'MONODOCENCIA_ASSISTIDA'
      ? `${schoolPart}::${classe}::${turma}::${disc}::monodocencia_assistida`
      : `${schoolPart}::${classe}::${turma}::${disc}`;
  }
  return String(record.id || '').trim().toLowerCase();
}

function isSameMiniPautaTarget(a: TeacherMiniPautaRecord, b: TeacherMiniPautaRecord): boolean {
  const sameClasse = normalizeClasseName(a?.classe) === normalizeClasseName(b?.classe);
  const sameTurma = normalizeTurmaName(a?.turma) === normalizeTurmaName(b?.turma);
  const sameDisc = safeTrim(a?.disciplina).toLowerCase() === safeTrim(b?.disciplina).toLowerCase();
  if (!sameClasse || !sameTurma || !sameDisc) return false;

  const regA = extractExplicitRecordRegime56(a);
  const regB = extractExplicitRecordRegime56(b);
  if (regA && regB && regA !== regB) {
    return false;
  }

  const schoolA = safeTrim(a?.schoolName);
  const schoolB = safeTrim(b?.schoolName);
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
  const baseNormalized = normalizeMiniPautaRecord(record);
  if (!baseNormalized) return current;

  const normClasse = normalizeClasseName(baseNormalized.classe || '4ª Classe');
  const normTurma = normalizeTurmaName(baseNormalized.turma || 'Turma A');
  const normSala = normalizeSalaLabel(baseNormalized.sala || 'Sala 01');

  const normalizedIncoming: TeacherMiniPautaRecord = {
    ...baseNormalized,
    classe: normClasse,
    turma: normTurma,
    sala: normSala,
    rows: safeArray<StudentMiniPautaRow>(baseNormalized.rows),
    trimestresSubmetidos: safeArray<'I' | 'II' | 'III'>(baseNormalized.trimestresSubmetidos),
  };

  // Procurar registo anterior para a mesma (Escola, Classe, Turma, Disciplina)
  const existingRecord = current.find(
    (item) => item?.id === normalizedIncoming.id || isSameMiniPautaTarget(item, normalizedIncoming)
  );

  const existingRows = safeArray<StudentMiniPautaRow>(existingRecord?.rows);
  const existingRowMapById = new Map<string, StudentMiniPautaRow>();
  const existingRowMapByName = new Map<string, StudentMiniPautaRow>();
  existingRows.forEach((er) => {
    if (!er) return;
    if (er.studentId) existingRowMapById.set(er.studentId, er);
    const nk = normalizeStudentMatchKey(er.nomeCompleto || '');
    if (nk) existingRowMapByName.set(nk, er);
  });

  const combinedTrimestres = Array.from(
    new Set<'I' | 'II' | 'III'>([
      ...safeArray<'I' | 'II' | 'III'>(existingRecord?.trimestresSubmetidos),
      ...safeArray<'I' | 'II' | 'III'>(normalizedIncoming.trimestresSubmetidos),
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
    if (!ir) return;
    if (ir.studentId) incomingRowMapById.set(ir.studentId, ir);
    const nk = normalizeStudentMatchKey(ir.nomeCompleto || '');
    if (nk) incomingRowMapByName.set(nk, ir);
  });

  // Se havia alunos no existingRecord que não vieram no payload parcial, preservá-los também
  const mergedInputRows: StudentMiniPautaRow[] = [...normalizedIncoming.rows];
  existingRows.forEach((er) => {
    if (!er) return;
    const nk = normalizeStudentMatchKey(er.nomeCompleto || '');
    const alreadyInIncoming =
      (er.studentId && incomingRowMapById.has(er.studentId)) ||
      (nk && incomingRowMapByName.has(nk));
    if (!alreadyInIncoming) {
      mergedInputRows.push(er);
    }
  });

  const hasNonZeroTrimestre = (t?: TrimestreGrades) =>
    Boolean(t && (Number(t.mac) > 0 || Number(t.nt ?? t.npt) > 0 || Number(t.mt) > 0));

  const reindexedRows = mergedInputRows
    .sort((a, b) => safeTrim(a?.nomeCompleto).localeCompare(safeTrim(b?.nomeCompleto), 'pt'))
    .map((r, i) => {
      const prevRow =
        (r.studentId && existingRowMapById.get(r.studentId)) ||
        existingRowMapByName.get(normalizeStudentMatchKey(r.nomeCompleto || ''));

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

      const examClass = isNationalExamClass(normClasse);

      const mac1 = clampScoreForClass(srcT1?.mac ?? 0, normClasse);
      const nt1 = clampScoreForClass(srcT1?.npt ?? srcT1?.nt ?? 0, normClasse);
      const mt1 = calcMT(mac1, nt1);

      const mac2 = clampScoreForClass(srcT2?.mac ?? 0, normClasse);
      const nt2 = clampScoreForClass(srcT2?.npt ?? srcT2?.nt ?? 0, normClasse);
      const mt2 = calcMT(mac2, nt2);

      const mac3 = clampScoreForClass(srcT3?.mac ?? 0, normClasse);
      const nt3 = clampScoreForClass(srcT3?.npt ?? srcT3?.nt ?? 0, normClasse);
      // Anexo III: nas classes de exame (6.ª, 9.ª, 12.ª), no III Trimestre sem NPT, MT3 = (MT1 + MT2 + MACT3) / 3
      const mt3 =
        examClass && nt3 <= 0
          ? mac3 > 0 || mt1 > 0 || mt2 > 0
            ? calcOfficialMT3ExamClass(mt1, mt2, mac3)
            : 0
          : calcMT(mac3, nt3);

      const enRaw = r.exameNacional !== undefined ? r.exameNacional : prevRow?.exameNacional;
      const exameNacional =
        typeof enRaw === 'number' && enRaw > 0 ? clampScoreForClass(enRaw, normClasse) : null;

      const isExameCombinado =
        r.isExameCombinado !== undefined ? r.isExameCombinado : Boolean(prevRow?.isExameCombinado);
      const nc1Raw = r.notaCombinada1 !== undefined ? r.notaCombinada1 : prevRow?.notaCombinada1;
      const nc2Raw = r.notaCombinada2 !== undefined ? r.notaCombinada2 : prevRow?.notaCombinada2;
      const notaCombinada1 =
        typeof nc1Raw === 'number' && nc1Raw > 0 ? clampScoreForClass(nc1Raw, normClasse) : null;
      const notaCombinada2 =
        typeof nc2Raw === 'number' && nc2Raw > 0 ? clampScoreForClass(nc2Raw, normClasse) : null;
      const mec =
        isExameCombinado && ((notaCombinada1 ?? 0) > 0 || (notaCombinada2 ?? 0) > 0)
          ? calcOfficialMEC(notaCombinada1 ?? 0, notaCombinada2 ?? 0)
          : r.mec ?? prevRow?.mec ?? null;

      const recRaw = r.exameRecurso !== undefined ? r.exameRecurso : prevRow?.exameRecurso;
      const extRaw =
        r.exameExtraordinario !== undefined ? r.exameExtraordinario : prevRow?.exameExtraordinario;
      const melRaw = r.exameMelhoria !== undefined ? r.exameMelhoria : prevRow?.exameMelhoria;
      const exameRecurso =
        typeof recRaw === 'number' && recRaw > 0 ? clampScoreForClass(recRaw, normClasse) : null;
      const exameExtraordinario =
        typeof extRaw === 'number' && extRaw > 0 ? clampScoreForClass(extRaw, normClasse) : null;
      const exameMelhoria =
        typeof melRaw === 'number' && melRaw > 0 ? clampScoreForClass(melRaw, normClasse) : null;

      // Calcular MFD/MFED considerando os trimestres efetivamente lançados para este aluno
      const studentActiveTrims: ('I' | 'II' | 'III')[] = [];
      if (combinedTrimestres.includes('I') && (mac1 > 0 || nt1 > 0)) {
        studentActiveTrims.push('I');
      }
      if (combinedTrimestres.includes('II') && (mac2 > 0 || nt2 > 0)) {
        studentActiveTrims.push('II');
      }
      if (combinedTrimestres.includes('III') && (mac3 > 0 || nt3 > 0 || (exameNacional ?? 0) > 0)) {
        studentActiveTrims.push('III');
      }

      let mfed: number | null = null;
      let baseFinal = 0;

      if (isExameCombinado && mec && mec > 0) {
        baseFinal = calcOfficialMFDCombined(mac1, mac2, mac3, mec);
      } else if (examClass && exameNacional && exameNacional > 0) {
        mfed = calcOfficialMFED(mt3, exameNacional, normClasse);
        baseFinal = mfed;
      } else if (examClass && studentActiveTrims.includes('III') && nt3 <= 0) {
        baseFinal = mt3;
      } else {
        baseFinal = calcMFD(
          mt1,
          mt2,
          mt3,
          studentActiveTrims.length > 0 ? studentActiveTrims : combinedTrimestres
        );
      }

      const mfd = applySpecialExamOverride(baseFinal, {
        exameRecurso,
        exameExtraordinario,
        exameMelhoria,
      });

      const apreciacaoDescritiva =
        r.apreciacaoDescritiva !== undefined
          ? r.apreciacaoDescritiva
          : prevRow?.apreciacaoDescritiva;

      return {
        ...prevRow,
        ...r,
        studentId: r.studentId || prevRow?.studentId || `stu-${i + 1}`,
        codigo: r.codigo || prevRow?.codigo || `SIGRE-${String(i + 1).padStart(3, '0')}`,
        sala: normalizeSalaLabel(r.sala || prevRow?.sala || normSala),
        numero: i + 1,
        t1: {
          mac: mac1,
          nt: nt1,
          npt: nt1,
          mt: mt1,
          ...(srcT1?.continuousEvals ? { continuousEvals: srcT1.continuousEvals } : {}),
          ...(typeof srcT1?.faltasInjustificadas === 'number'
            ? { faltasInjustificadas: srcT1.faltasInjustificadas }
            : {}),
        },
        t2: {
          mac: mac2,
          nt: nt2,
          npt: nt2,
          mt: mt2,
          ...(srcT2?.continuousEvals ? { continuousEvals: srcT2.continuousEvals } : {}),
          ...(typeof srcT2?.faltasInjustificadas === 'number'
            ? { faltasInjustificadas: srcT2.faltasInjustificadas }
            : {}),
        },
        t3: {
          mac: mac3,
          nt: nt3,
          npt: nt3,
          mt: mt3,
          ...(srcT3?.continuousEvals ? { continuousEvals: srcT3.continuousEvals } : {}),
          ...(typeof srcT3?.faltasInjustificadas === 'number'
            ? { faltasInjustificadas: srcT3.faltasInjustificadas }
            : {}),
        },
        exameNacional,
        isExameCombinado,
        notaCombinada1,
        notaCombinada2,
        mec,
        mfed,
        exameRecurso,
        exameExtraordinario,
        exameMelhoria,
        apreciacaoDescritiva,
        mfd,
        observacao: isNoRetentionClass(normClasse)
          ? 'Transita'
          : mfd <= 0
          ? 'Em Avaliação'
          : isPassingGradeForClass(mfd, normClasse)
          ? 'Transita'
          : 'Não Transita',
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

  const incomingRegime56 = extractExplicitRecordRegime56(normalizedIncoming) || extractExplicitRecordRegime56(existingRecord);
  const canonicalId = buildCanonicalMiniPautaId(
    resolvedSchoolForId,
    normClasse,
    normTurma,
    normalizedIncoming.disciplina,
    incomingRegime56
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
    ...(incomingRegime56
      ? {
          regimePedagogico: incomingRegime56,
          regime_pedagogico: incomingRegime56,
        }
      : {}),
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
              const activeNt = getTrimestreNT(activeTrimData);
              const gradeEntry = {
                subject: updatedRecord.disciplina,
                p1: activeTrimData.mac,
                p2: 0,
                trabalho: activeNt,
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

      if (!(options as any)?._skipCloudSync) {
        saveMiniPautaToFirestore(updatedRecord).catch((err) =>
          console.error('[MiniPautaStorage] Erro ao gravar mini-pauta no Supabase:', err)
        );
      }
      postSigreBroadcast({
        type: 'MINI_PAUTAS_UPDATED',
        id: updatedRecord.id,
        timestamp: nowTs,
      });
      window.dispatchEvent(new CustomEvent('sigre-minipautas-updated'));
    } catch {
      // ignore
    }
  }
  return next;
}

/**
 * Grava uma mini-pauta aguardando confirmação real no Supabase (`public.grades`)
 * e devolve o resultado exacto (incluindo código e mensagem PostgreSQL em caso de falha).
 */
export async function saveTeacherMiniPautaAsync(
  record: TeacherMiniPautaRecord,
  options?: SaveMiniPautaOptions
): Promise<CloudWriteResult & { record?: TeacherMiniPautaRecord }> {
  const next = saveTeacherMiniPauta(record, { ...options, _skipCloudSync: true } as any);
  const saved = next[0] || record;
  const res = await saveMiniPautaToFirestore(saved);
  return { ...res, record: saved };
}

/**
 * Restaura um snapshot anterior de uma mini-pauta (usado pelo botão "Desfazer" de 8s).
 * Se `previousRecord` existir, repõe exactas as notas anteriores; se for null, remove o registo recém-criado.
 */
export async function restoreMiniPautaSnapshotAsync(params: {
  previousRecord: TeacherMiniPautaRecord | null;
  savedRecordId: string;
}): Promise<CloudWriteResult> {
  const current = getStoredMiniPautas();
  const nowTs = Date.now();
  const nowIso = new Date(nowTs).toISOString();

  if (params.previousRecord) {
    const restoredRecord: TeacherMiniPautaRecord = {
      ...JSON.parse(JSON.stringify(params.previousRecord)),
      updatedAt: nowIso,
      _updatedAt: nowTs,
    };
    const filtered = current.filter(
      (item) =>
        item.id !== restoredRecord.id &&
        item.id !== params.savedRecordId &&
        !isSameMiniPautaTarget(item, restoredRecord)
    );
    const next = [restoredRecord, ...filtered];
    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        postSigreBroadcast({
          type: 'MINI_PAUTAS_UPDATED',
          id: restoredRecord.id,
          timestamp: nowTs,
        });
        window.dispatchEvent(new CustomEvent('sigre-minipautas-updated'));
      } catch {}
    }
    return await saveMiniPautaToFirestore(restoredRecord);
  }

  const remaining = current.filter((item) => item.id !== params.savedRecordId);
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(remaining));
      postSigreBroadcast({
        type: 'MINI_PAUTAS_UPDATED',
        id: params.savedRecordId,
        timestamp: nowTs,
      });
      window.dispatchEvent(new CustomEvent('sigre-minipautas-updated'));
    } catch {}
  }
  try {
    await supabaseDeleteConfirmed('grades', params.savedRecordId, { recordTombstone: false });
  } catch (err) {
    console.warn('[MiniPautaStorage] Aviso ao reverter mini-pauta recém-criada na nuvem:', err);
  }
  return { ok: true, id: params.savedRecordId };
}

/**
 * Grava múltiplas mini-pautas (ex.: várias disciplinas no Perfil do Aluno)
 * enviando um ÚNICO pedido em lote ao Supabase em vez de dezenas de chamadas individuais.
 */
export async function saveTeacherMiniPautasBatchAsync(
  records: TeacherMiniPautaRecord[],
  options?: SaveMiniPautaOptions
): Promise<CloudWriteResult & { records?: TeacherMiniPautaRecord[] }> {
  if (!Array.isArray(records) || records.length === 0) {
    return { ok: true, records: [] };
  }
  const mergedRecords: TeacherMiniPautaRecord[] = [];
  for (const rec of records) {
    const next = saveTeacherMiniPauta(rec, { ...options, _skipCloudSync: true } as any);
    if (next[0]) mergedRecords.push(next[0]);
  }
  const res = await saveMiniPautasBatchToFirestore(mergedRecords);
  return { ...res, records: mergedRecords };
}

let _cachedSchoolsRawForPauta: string | null = null;
let _cachedSchoolsParsedForPauta: any[] = [];

function getCachedSchoolsForPauta(): any[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return [];
  const raw = localStorage.getItem('ucore_admin_schools');
  if (raw === _cachedSchoolsRawForPauta) return _cachedSchoolsParsedForPauta;
  try {
    const parsed = raw ? JSON.parse(raw) : [];
    _cachedSchoolsRawForPauta = raw;
    _cachedSchoolsParsedForPauta = Array.isArray(parsed) ? parsed : [];
  } catch {
    _cachedSchoolsRawForPauta = raw;
    _cachedSchoolsParsedForPauta = [];
  }
  return _cachedSchoolsParsedForPauta;
}

function readSavedTurmaRegimeFromCache(
  schoolId: string,
  schoolName: string,
  normClasse: string,
  normTurma: string
): RegimePedagogico | undefined {
  if (typeof localStorage === 'undefined') return undefined;
  try {
    const cleanSchoolId = String(schoolId || '').trim().toLowerCase();
    const cleanSchoolName = String(schoolName || '').trim();
    const raw = localStorage.getItem('sigre_real_turmas_v1');
    const turmas = raw ? JSON.parse(raw) : [];
    if (Array.isArray(turmas) && turmas.length > 0) {
      const candidates = turmas.filter((t: any) => {
        if (!t || String(t.status || '').toLowerCase() === 'inativa') return false;
        if (normalizeClasseName(String(t.classe || '')) !== normClasse) return false;
        if (cleanSchoolId || (cleanSchoolName && !isPlaceholderSchoolName(cleanSchoolName))) {
          const tId = String(t.schoolId || t.school_id || '').trim().toLowerCase();
          const tName = String(t.schoolName || t.school_name || '').trim();
          const byId = Boolean(cleanSchoolId && tId && cleanSchoolId === tId);
          const byName = Boolean(
            cleanSchoolName &&
              tName &&
              areSameCanonicalSchool(
                { id: tId || undefined, name: tName },
                { id: cleanSchoolId || undefined, name: cleanSchoolName }
              )
          );
          if (!byId && !byName) return false;
        }
        return true;
      });
      const exact = candidates.find(
        (t: any) => normalizeTurmaName(String(t.designacao || t.nome || '')) === normTurma
      );
      const chosen = exact || candidates[0];
      if (chosen) {
        const rawReg = chosen.regimePedagogico || chosen.regime_pedagogico;
        if (rawReg) return normalizeRegimePedagogico(rawReg, 'REGIME_REGULAR');
        if (
          chosen.nivelEnsino === 'primario_monodocencia_assistida' ||
          chosen.nivel_ensino === 'primario_monodocencia_assistida'
        ) {
          return 'MONODOCENCIA_ASSISTIDA';
        }
        if (chosen.nivelEnsino === 'primario_regular' || chosen.nivel_ensino === 'primario_regular') {
          return 'REGIME_REGULAR';
        }
      }
    }
    const schools = getCachedSchoolsForPauta();
    if (schools.length > 0) {
      const matchedSchool = resolveCanonicalSchool(schools, {
        schoolId: schoolId || undefined,
        schoolName: cleanSchoolName && !isPlaceholderSchoolName(cleanSchoolName) ? cleanSchoolName : undefined,
      });
      if (matchedSchool) {
        return inferSchoolDefaultRegime56(matchedSchool, normClasse);
      }
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function consolidateTurmaPauta(
  classe: string,
  turma: string,
  schoolNameFallback = '',
  salaFilter?: string,
  schoolIdFallback?: string,
  regimePedagogicoOverride?: RegimePedagogico | string | null
): ConsolidatedTurmaPauta {
  const normClasse = normalizeClasseName(classe || '4ª Classe');
  const normTurma = normalizeTurmaName(turma || 'Turma A');
  const all = getStoredMiniPautas();
  const gradingScale = getGradingScaleForClass(normClasse);

  let targetSchool = (schoolNameFallback || '').trim();
  let targetSchoolId = (schoolIdFallback || '').trim();
  const parsedSchools = getCachedSchoolsForPauta();
  if (parsedSchools.length > 0) {
    const matched = resolveCanonicalSchool(parsedSchools, {
      schoolId: targetSchoolId || undefined,
      schoolName: !isPlaceholderSchoolName(targetSchool) ? targetSchool : undefined,
    });
    if (matched?.name) targetSchool = matched.name;
    if (matched?.id) targetSchoolId = matched.id;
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

  const overrideRegime56 =
    isFifthOrSixthClass(normClasse) && regimePedagogicoOverride
      ? normalizeRegimePedagogico(regimePedagogicoOverride, 'REGIME_REGULAR')
      : undefined;

  const finalRecords: TeacherMiniPautaRecord[] = matching.filter((rec) => {
    if (!overrideRegime56) return true;
    const explicitRecRegime = extractExplicitRecordRegime56(rec);
    if (!explicitRecRegime) return true;
    return explicitRecRegime === overrideRegime56;
  });

  // Prioridade para 5.ª/6.ª: override explícito -> regime gravado na turma -> mini-pauta existente -> REGIME_REGULAR
  const savedTurmaRegime = isFifthOrSixthClass(normClasse)
    ? readSavedTurmaRegimeFromCache(targetSchoolId, targetSchool, normClasse, normTurma)
    : undefined;
  const savedRecordRegimeRaw = finalRecords.find(
    (r) =>
      (r as any)?.regimePedagogico ||
      (r as any)?.regime_pedagogico ||
      r.regimeClasse === 'monodocencia_coadjuvada'
  );
  const savedRecordRegime: RegimePedagogico | undefined = savedRecordRegimeRaw
    ? normalizeRegimePedagogico(
        (savedRecordRegimeRaw as any)?.regimePedagogico ||
          (savedRecordRegimeRaw as any)?.regime_pedagogico ||
          savedRecordRegimeRaw.regimeClasse,
        'REGIME_REGULAR'
      )
    : undefined;
  const resolvedRegimePedagogico: RegimePedagogico | undefined = isFifthOrSixthClass(normClasse)
    ? overrideRegime56 || savedTurmaRegime || savedRecordRegime || 'REGIME_REGULAR'
    : undefined;
  const officialDisciplinas = getDisciplinasForClass(normClasse, resolvedRegimePedagogico);
  const strictOfficialSet = resolvedRegimePedagogico
    ? new Set(officialDisciplinas.map((d) => normalizeDisciplineToken(d)))
    : null;

  // Carregar os alunos efetivamente matriculados na Escola para esta Classe, Turma (e Sala)
  const rosterInfo = getTurmaRosterAndTeacherInfo(
    targetSchool,
    normClasse,
    normTurma,
    salaFilter,
    targetSchoolId || undefined,
    resolvedRegimePedagogico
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
    const recDiscToken = normalizeDisciplineToken(rec.disciplina);
    const isAllowedForRegime = !strictOfficialSet || strictOfficialSet.has(recDiscToken);
    if (isAllowedForRegime && !disciplinas.includes(rec.disciplina)) {
      disciplinas.push(rec.disciplina);
    }
    if (isAllowedForRegime) {
      teachersByDiscipline[rec.disciplina] = rec.teacherName;
    }

    const tKey =
      normalizeStudentMatchKey(rec.teacherName || '') || rec.teacherId || rec.teacherName;
    const existingT = teacherMap.get(tKey);
    if (existingT) {
      if (!existingT.disciplinas.includes(rec.disciplina)) {
        existingT.disciplinas.push(rec.disciplina);
      }
      const existingTs = new Date(existingT.updatedAt || 0).getTime() || 0;
      const recTs = new Date(rec.updatedAt || 0).getTime() || 0;
      if (recTs > existingTs) {
        existingT.updatedAt = rec.updatedAt;
      }
      const statusRank = (st: string) =>
        st === 'homologada' ? 3 : st === 'submetida' ? 2 : 1;
      if (statusRank(rec.status) > statusRank(existingT.status)) {
        existingT.status = rec.status;
      }
    } else {
      teacherMap.set(tKey, {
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

    const resolvedLiveDiscs = new Set<string>();

    liveTeachers.forEach((t) => {
      const tFullName = (t.nomeCompleto || (t as any).name || '').trim();
      if (!tFullName) return;
      const effectiveAssignments = getEffectiveTeacherAssignments(t);
      const matchingAsgs = effectiveAssignments.filter(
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
            normClasse,
            resolvedRegimePedagogico
          );
          assigned.forEach((d) => {
            if (!coveredDiscs.includes(d)) coveredDiscs.push(d);
          });
        });
      } else if (!(t as any)._clearAssignments && effectiveAssignments.length === 0) {
        const primaryClasse = normalizeClasseName(t.primaryGradeClass || (t as any).classe || '');
        const primaryTurma = normalizeTurmaName(t.primaryTurma || (t as any).turma || '');
        if (primaryClasse === normClasse && primaryTurma === normTurma) {
          coveredDiscs = getAssignedDisciplinasForTeacherTurma(
            t.disciplinas,
            t.disciplinas,
            normClasse,
            resolvedRegimePedagogico
          );
        }
      }

      coveredDiscs.forEach((disc) => {
        const discToken = normalizeDisciplineToken(disc);
        const matchedOfficial =
          disciplinas.find((od) => normalizeDisciplineToken(od) === discToken) ||
          disc;
        const isAllowedForRegime = !strictOfficialSet || strictOfficialSet.has(discToken);
        if (!isAllowedForRegime) return;
        if (!resolvedLiveDiscs.has(matchedOfficial)) {
          teachersByDiscipline[matchedOfficial] = tFullName;
          resolvedLiveDiscs.add(matchedOfficial);
        }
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
        t1: { mac: 0, nt: 0, npt: 0, mt: 0 },
        t2: { mac: 0, nt: 0, npt: 0, mt: 0 },
        t3: { mac: 0, nt: 0, npt: 0, mt: 0 },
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

  const normalizeRowTrim = (t?: TrimestreGrades): TrimestreGrades => {
    const mac = Number(t?.mac || 0);
    const nt = getTrimestreNT(t);
    const mt = mac > 0 || nt > 0 ? calcMT(mac, nt) : Number(t?.mt || 0);
    return { mac, nt, npt: nt, mt };
  };

  // 2. Anexar todas as notas lançadas nas Mini-Pautas exclusivamente para os alunos matriculados nesta turma
  safeArray<TeacherMiniPautaRecord>(finalRecords).forEach((rec) => {
    const recRows = safeArray<StudentMiniPautaRow>(rec?.rows);
    recRows.forEach((row) => {
      if (!row || isBannedSchoolOrEntity(row)) return;
      if (
        (row.studentId && isEntityTombstoned('students', row.studentId)) ||
        isEntityTombstoned('students', row.nomeCompleto || '')
      ) {
        return;
      }
      const keyById = row.studentId ? studentIdToKey.get(row.studentId) : undefined;
      const keyByName = normalizeStudentMatchKey(row.nomeCompleto || '');
      const key = keyById || keyByName;
      if (!key) return;

      let stu = studentMap.get(key);
      if (!stu) {
        // Nunca injetar alunos fantasma/transferidos/de outra turma quando há lista oficial ou filtro de escola ativo
        if (safeArray(rosterInfo?.students).length > 0 || hasRealSchoolFilter) {
          return;
        }
        const rowSala = normalizeSalaLabel(row.sala || rec.sala || rosterInfo?.sala || 'Sala 01');
        if (cleanSalaFilter && safeArray(rosterInfo?.availableSalas).length > 1 && rowSala !== cleanSalaFilter) {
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
            t1: { mac: 0, nt: 0, npt: 0, mt: 0 },
            t2: { mac: 0, nt: 0, npt: 0, mt: 0 },
            t3: { mac: 0, nt: 0, npt: 0, mt: 0 },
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
      const normT1 = normalizeRowTrim(row.t1);
      if (typeof row.t1?.faltasInjustificadas === 'number') {
        normT1.faltasInjustificadas = row.t1.faltasInjustificadas;
      }
      if (row.t1?.qualitativa) {
        normT1.qualitativa = row.t1.qualitativa;
        normT1.qualitativaManual = Boolean(row.t1.qualitativaManual);
      }
      const normT2 = normalizeRowTrim(row.t2);
      if (typeof row.t2?.faltasInjustificadas === 'number') {
        normT2.faltasInjustificadas = row.t2.faltasInjustificadas;
      }
      if (row.t2?.qualitativa) {
        normT2.qualitativa = row.t2.qualitativa;
        normT2.qualitativaManual = Boolean(row.t2.qualitativaManual);
      }
      const examClass = isNationalExamClass(normClasse);
      const rawMac3 = Number(row.t3?.mac || 0);
      const rawNt3 = getTrimestreNT(row.t3);
      const computedMt3 =
        examClass && rawNt3 <= 0
          ? rawMac3 > 0 || normT1.mt > 0 || normT2.mt > 0
            ? calcOfficialMT3ExamClass(normT1.mt, normT2.mt, rawMac3)
            : Number(row.t3?.mt || 0)
          : rawMac3 > 0 || rawNt3 > 0
          ? calcMT(rawMac3, rawNt3)
          : Number(row.t3?.mt || 0);
      const normT3: TrimestreGrades = {
        mac: rawMac3,
        nt: rawNt3,
        npt: rawNt3,
        mt: computedMt3,
        ...(row.t3?.qualitativa
          ? {
              qualitativa: row.t3.qualitativa,
              qualitativaManual: Boolean(row.t3.qualitativaManual),
            }
          : {}),
        ...(typeof row.t3?.faltasInjustificadas === 'number'
          ? { faltasInjustificadas: row.t3.faltasInjustificadas }
          : {}),
      };

      const activeTrimsForMfd: ('I' | 'II' | 'III')[] = [];
      if (normT1.mac > 0 || normT1.npt > 0) activeTrimsForMfd.push('I');
      if (normT2.mac > 0 || normT2.npt > 0) activeTrimsForMfd.push('II');
      if (normT3.mac > 0 || normT3.npt > 0 || (row.exameNacional ?? 0) > 0) activeTrimsForMfd.push('III');

      let mfedVal: number | null = row.mfed ?? null;
      let baseMfd = 0;
      if (row.isExameCombinado && row.mec && row.mec > 0) {
        baseMfd = calcOfficialMFDCombined(normT1.mac, normT2.mac, normT3.mac, row.mec);
      } else if (examClass && row.exameNacional && row.exameNacional > 0) {
        mfedVal = calcOfficialMFED(normT3.mt, row.exameNacional, normClasse);
        baseMfd = mfedVal;
      } else if (examClass && activeTrimsForMfd.includes('III') && rawNt3 <= 0) {
        baseMfd = normT3.mt;
      } else {
        baseMfd =
          activeTrimsForMfd.length > 0
            ? calcMFD(normT1.mt, normT2.mt, normT3.mt, activeTrimsForMfd)
            : roundOfficialUnit(row.mfd);
      }

      const recomputedMfd = applySpecialExamOverride(baseMfd, {
        exameRecurso: row.exameRecurso,
        exameExtraordinario: row.exameExtraordinario,
        exameMelhoria: row.exameMelhoria,
      });

      const maxFaltasInjust = Math.max(
        Number(normT1.faltasInjustificadas || 0),
        Number(normT2.faltasInjustificadas || 0),
        Number(normT3.faltasInjustificadas || 0)
      );

      stu.byDiscipline[rec.disciplina] = {
        t1: normT1,
        t2: normT2,
        t3: normT3,
        mfd: recomputedMfd,
        teacherName: rec.teacherName,
        trimestresSubmetidos: rec.trimestresSubmetidos,
        exameNacional: row.exameNacional ?? null,
        isExameCombinado: Boolean(row.isExameCombinado),
        notaCombinada1: row.notaCombinada1 ?? null,
        notaCombinada2: row.notaCombinada2 ?? null,
        mec: row.mec ?? null,
        mfed: mfedVal,
        exameRecurso: row.exameRecurso ?? null,
        exameExtraordinario: row.exameExtraordinario ?? null,
        exameMelhoria: row.exameMelhoria ?? null,
        apreciacaoDescritiva: row.apreciacaoDescritiva,
        faltasInjustificadasMax: maxFaltasInjust,
      };
      if (row.apreciacaoDescritiva && !stu.apreciacaoDescritiva) {
        stu.apreciacaoDescritiva = row.apreciacaoDescritiva;
      }
    });
  });

  const students = Array.from(studentMap.values())
    .sort((a, b) => safeTrim(a?.nomeCompleto).localeCompare(safeTrim(b?.nomeCompleto), 'pt'))
    .map((stu, idx) => {
      const discEntries = Object.entries(stu?.byDiscipline || {});
      const discValues = discEntries.map(([, v]) => v).filter(Boolean);
      const count = discValues.length || 1;

      const t1Mac = discValues.length > 0 ? roundOfficialUnit(discValues.reduce((s, d) => s + Number(d?.t1?.mac || 0), 0) / count) : 0;
      const t1Nt = discValues.length > 0 ? roundOfficialUnit(discValues.reduce((s, d) => s + getTrimestreNT(d?.t1), 0) / count) : 0;
      const t1Mt = discValues.length > 0 ? roundOfficialUnit(discValues.reduce((s, d) => s + Number(d?.t1?.mt || 0), 0) / count) : 0;

      const t2Mac = discValues.length > 0 ? roundOfficialUnit(discValues.reduce((s, d) => s + Number(d?.t2?.mac || 0), 0) / count) : 0;
      const t2Nt = discValues.length > 0 ? roundOfficialUnit(discValues.reduce((s, d) => s + getTrimestreNT(d?.t2), 0) / count) : 0;
      const t2Mt = discValues.length > 0 ? roundOfficialUnit(discValues.reduce((s, d) => s + Number(d?.t2?.mt || 0), 0) / count) : 0;

      const t3Mac = discValues.length > 0 ? roundOfficialUnit(discValues.reduce((s, d) => s + Number(d?.t3?.mac || 0), 0) / count) : 0;
      const t3Nt = discValues.length > 0 ? roundOfficialUnit(discValues.reduce((s, d) => s + getTrimestreNT(d?.t3), 0) / count) : 0;
      const t3Mt = discValues.length > 0 ? roundOfficialUnit(discValues.reduce((s, d) => s + Number(d?.t3?.mt || 0), 0) / count) : 0;

      const mediaFinalGeral =
        discValues.length > 0 ? roundOfficialUnit(discValues.reduce((s, d) => s + Number(d?.mfd || 0), 0) / count) : 0;

      const outcome = evaluateStudentDecretoOutcome({
        classe: normClasse,
        subjectScores: discEntries.map(([subject, d]) => ({
          subject,
          finalScore: d.mfd,
          unjustifiedAbsencesInTrimester: d.faltasInjustificadasMax || 0,
        })),
      });

      return {
        ...stu,
        numero: idx + 1,
        mediaTrimestral: {
          t1: { mac: t1Mac, nt: t1Nt, npt: t1Nt, mt: t1Mt },
          t2: { mac: t2Mac, nt: t2Nt, npt: t2Nt, mt: t2Mt },
          t3: { mac: t3Mac, nt: t3Nt, npt: t3Nt, mt: t3Mt },
        },
        mediaFinalGeral,
        outcome,
        observacaoFinal: outcome.status,
      };
    });

  const contributingTeachers = Array.from(teacherMap.values());
  // Art. 19.º do Decreto Executivo n.º 424/25: transição automática sem retenção aplica-se exclusivamente à Educação Pré-Escolar
  const isAutomaticTransitionClass = isNoRetentionClass(normClasse);
  const examClassFlag = isNationalExamClass(normClasse);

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
    regimeClasse: isMonodocenciaCoadjuvadaClass(normClasse)
      ? resolvedRegimePedagogico === 'REGIME_REGULAR'
        ? 'pluridocente'
        : 'monodocencia_coadjuvada'
      : contributingTeachers.length > 1
      ? 'pluridocente'
      : first?.regimeClasse || 'monodocente',
    regimePedagogico: resolvedRegimePedagogico,
    gradingScale,
    isAutomaticTransitionClass,
    isNationalExamClass: examClassFlag,
    disciplinas: isFifthOrSixthClass(normClasse) && regimePedagogicoOverride
      ? [...officialDisciplinas]
      : Array.isArray(disciplinas)
      ? disciplinas
      : [],
    teachersByDiscipline,
    contributingTeachers,
    students,
  };
}

async function getJsPDFCtor(): Promise<any> {
  const { loadJsPdfSafe } = await import('./safeDynamicImport');
  const mod: any = await loadJsPdfSafe();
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
    return formatNumericScoreClean(val);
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
  pdf.setFont('times', 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(15, 23, 42);
  pdf.text('REPÚBLICA DE ANGOLA', pageWidth / 2, headerY, { align: 'center' });
  pdf.setFontSize(8);
  pdf.text('GOVERNO PROVINCIAL DE MALANJE', pageWidth / 2, headerY + 3.5, { align: 'center' });
  pdf.text(
    'ADMINISTRAÇÃO MUNICIPAL DE QUÊSSUA',
    pageWidth / 2,
    headerY + 7.0,
    { align: 'center' }
  );
  pdf.text(
    'DIRECÇÃO MUNICIPAL DA EDUCAÇÃO',
    pageWidth / 2,
    headerY + 10.5,
    { align: 'center' }
  );
  pdf.setFontSize(9.2);
  pdf.text((consolidated.schoolName || 'UNIDADE ESCOLAR').toUpperCase(), pageWidth / 2, headerY + 14.5, { align: 'center' });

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

  const regimeBadgeSuffix =
    isFifthOrSixthClass(consolidated.classe) && consolidated.regimePedagogico === 'MONODOCENCIA_ASSISTIDA'
      ? ' — MONODOCÊNCIA ASSISTIDA'
      : '';
  pdf.setFillColor(24, 24, 27);
  pdf.rect(marginX, headerY + 16.5, contentWidth, 6, 'F');
  pdf.setTextColor(255, 255, 255);
  pdf.setFontSize(8.2);
  pdf.text(`${docTitle}${regimeBadgeSuffix}`, pageWidth / 2, headerY + 20.6, { align: 'center' });

  const safeContributingTeachers = safeArray(consolidated?.contributingTeachers);
  const profLabel = isSingleDiscipline
    ? consolidated?.teachersByDiscipline?.[targetDisciplina] ||
      consolidated?.responsibleTeacherName ||
      safeContributingTeachers[0]?.teacherName ||
      'Sem docente atribuído'
    : safeContributingTeachers.length > 0
    ? safeContributingTeachers.map((t) => t?.teacherName || '').filter(Boolean).join(', ')
    : consolidated?.responsibleTeacherName || 'Sem docente atribuído';

  // Quadro Estruturado MED Angola (1 linha limpa x 6 células delimitadas, sem Escala e sem Professor)
  const metaBoxY = headerY + 23.5;
  const metaRowH = 5.6;
  pdf.setDrawColor(24, 24, 27);
  pdf.setLineWidth(0.25);
  pdf.rect(marginX, metaBoxY, contentWidth, metaRowH, 'D');

  const col6W = contentWidth / 6;
  for (let i = 1; i < 6; i++) {
    pdf.line(marginX + col6W * i, metaBoxY, marginX + col6W * i, metaBoxY + metaRowH);
  }

  const discDisplay = isSingleDiscipline ? targetDisciplina : 'Todas as Disciplinas';
  pdf.setTextColor(15, 23, 42);
  pdf.setFontSize(7.1);
  pdf.text(`CLASSE: ${consolidated.classe}`, marginX + 2, metaBoxY + 3.8);
  pdf.text(`TURMA: ${consolidated.turma.replace(/^Turma\s+/i, '')}`, marginX + col6W + 2, metaBoxY + 3.8);
  pdf.text(`SALA: ${consolidated.sala}`, marginX + col6W * 2 + 2, metaBoxY + 3.8);
  pdf.text(`TURNO: ${consolidated.turno || 'Manhã'}`, marginX + col6W * 3 + 2, metaBoxY + 3.8);
  pdf.text(`ANO LECTIVO: ${consolidated.anoLectivo}`, marginX + col6W * 4 + 2, metaBoxY + 3.8);
  pdf.text(`DISCIPLINA: ${discDisplay.slice(0, 22)}`, marginX + col6W * 5 + 2, metaBoxY + 3.8);

  let y = metaBoxY + metaRowH + 2.5;
  const rowH = 6.2;

  const isExamTurma = consolidated.isNationalExamClass || isNationalExamClass(consolidated.classe);
  const isNegativeGrade = (val: number) =>
    Number(val) > 0 && !isPassingGradeForClass(val, consolidated.classe);

  if (isSingleDiscipline && resolvedPeriodo !== 'FINAL') {
    // =========================================================================
    // CASE 1: SINGLE DISCIPLINE + SPECIFIC TRIMESTER (MAC, NPT, MT | ou MAC3, MT3, EN, MFED em IIIº Trim Classe de Exame)
    // =========================================================================
    const isExamThirdTrim = isExamTurma && resolvedPeriodo === 'III';
    const mtLabel = `MT${resolvedPeriodo === 'I' ? '1' : resolvedPeriodo === 'II' ? '2' : '3'}`;
    const showQualCol = consolidated.gradingScale.showQualitative && !isExamThirdTrim;
    const cols = isExamThirdTrim
      ? [
          { label: 'Nº', w: 12 },
          { label: 'CÓDIGO', w: 22 },
          { label: 'NOME COMPLETO DO ALUNO', w: 105 },
          { label: 'GÉN.', w: 14 },
          { label: 'MAC3', w: 22 },
          { label: 'MT3', w: 22 },
          { label: 'EN', w: 22 },
          { label: 'MFED', w: 24 },
          { label: 'OBSERVAÇÃO', w: 38 },
        ]
      : showQualCol
      ? [
          { label: 'Nº', w: 12 },
          { label: 'CÓDIGO', w: 20 },
          { label: 'NOME COMPLETO DO ALUNO', w: 99 },
          { label: 'GÉN.', w: 14 },
          { label: 'MAC', w: 22 },
          { label: 'NPT', w: 22 },
          { label: mtLabel, w: 22 },
          { label: 'QUALITATIVA', w: 36 },
          { label: 'OBSERVAÇÃO', w: 34 },
        ]
      : [
          { label: 'Nº', w: 14 },
          { label: 'CÓDIGO', w: 22 },
          { label: 'NOME COMPLETO DO ALUNO', w: 115 },
          { label: 'GÉN.', w: 16 },
          { label: 'MAC', w: 28 },
          { label: 'NPT', w: 28 },
          { label: mtLabel, w: 28 },
          { label: 'OBSERVAÇÃO', w: 30 },
        ];
    let x = marginX;
    pdf.setFillColor(235, 235, 235);
    pdf.rect(marginX, y, contentWidth, rowH, 'F');
    pdf.setFont('times', 'bold');
    pdf.setFontSize(6.8);
    cols.forEach((c) => {
      pdf.rect(x, y, c.w, rowH, 'S');
      pdf.text(c.label, x + c.w / 2, y + 4.2, { align: 'center' });
      x += c.w;
    });
    y += rowH;

    pdf.setFont('times', 'normal');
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
          cols.forEach((c, idx) => {
            const w = c.w;
            pdf.rect(cx, y, w, rowH, 'S');
            pdf.setTextColor(100, 100, 100);
            const v =
              idx === 0
                ? String(stu.numero)
                : idx === 1
                ? stu.codigo
                : idx === 2
                ? stu.nomeCompleto
                : idx === 3
                ? stu.genero
                : '—';
            pdf.text(v, idx === 2 ? cx + 2 : cx + w / 2, y + 4.2, { align: idx === 2 ? 'left' : 'center' });
            cx += w;
          });
          y += rowH;
          return;
        }
        const tObj =
          resolvedPeriodo === 'I' ? d.t1 : resolvedPeriodo === 'II' ? d.t2 : d.t3;
        const evalScore = isExamThirdTrim ? (d.mfed ?? d.mfd ?? tObj.mt) : tObj.mt;
        const passedTrim = evalScore <= 0 || isPassingGradeForClass(evalScore, consolidated.classe);
        const obsLabel =
          evalScore <= 0 ? 'Em Avaliação' : passedTrim ? 'Transita' : 'Não Transita';

        const numericCheck = isExamThirdTrim
          ? [tObj.mac, tObj.mt, d.exameNacional ?? 0, d.mfed ?? d.mfd ?? 0]
          : [tObj.mac, getTrimestreNT(tObj), tObj.mt];

        const resolvedQualText = showQualCol
          ? tObj.qualitativa ||
            (tObj.mt > 0 ? suggestQualitativeFromScore(tObj.mt, 10) : '—')
          : '';

        const vals = isExamThirdTrim
          ? [
              String(stu.numero),
              stu.codigo,
              stu.nomeCompleto,
              stu.genero,
              formatPdfCell(tObj.mac, true),
              formatPdfCell(tObj.mt, true),
              d.exameNacional ? formatPdfCell(d.exameNacional, true) : '—',
              formatPdfCell(d.mfed ?? d.mfd ?? 0, false),
              obsLabel,
            ]
          : showQualCol
          ? [
              String(stu.numero),
              stu.codigo,
              stu.nomeCompleto,
              stu.genero,
              tObj.mac > 0 ? formatNumericScoreClean(tObj.mac) : '—',
              getTrimestreNT(tObj) > 0 ? formatNumericScoreClean(getTrimestreNT(tObj)) : '—',
              tObj.mt > 0 ? formatNumericScoreClean(tObj.mt) : '—',
              resolvedQualText,
              obsLabel,
            ]
          : [
              String(stu.numero),
              stu.codigo,
              stu.nomeCompleto,
              stu.genero,
              formatPdfCell(tObj.mac, true),
              formatPdfCell(getTrimestreNT(tObj), true),
              formatPdfCell(tObj.mt, false),
              obsLabel,
            ];

        let cx = marginX;
        const summaryStartIdx = isExamThirdTrim ? 7 : 6;
        vals.forEach((v, idx) => {
          const w = cols[idx].w;
          const isSummary = idx >= summaryStartIdx;
          if (isSummary) {
            pdf.setFillColor(245, 245, 245);
            pdf.rect(cx, y, w, rowH, 'FD');
          } else {
            pdf.rect(cx, y, w, rowH, 'S');
          }
          const isRedNeg =
            (idx >= 4 &&
              idx < 4 + numericCheck.length &&
              isNegativeGrade(numericCheck[idx - 4])) ||
            (showQualCol && idx === 7 && v === 'Insuficiente') ||
            (idx === vals.length - 1 && isArt35NegativeMention(v));
          pdf.setFont('times', isSummary || isRedNeg ? 'bold' : 'normal');
          if (isRedNeg) {
            pdf.setTextColor(185, 28, 28);
          } else {
            pdf.setTextColor(15, 23, 42);
          }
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
    // CASE 2: SINGLE DISCIPLINE + PAUTA FINAL (Iº, IIº, IIIº Trim MAC/NPT/MT + MFD ou EN/MFED)
    // =========================================================================
    const cols = isExamTurma
      ? [
          { label: 'Nº', w: 9 },
          { label: 'NOME COMPLETO', w: 74 },
          { label: 'MAC1', w: 14 },
          { label: 'NPT1', w: 14 },
          { label: 'MT1', w: 14 },
          { label: 'MAC2', w: 14 },
          { label: 'NPT2', w: 14 },
          { label: 'MT2', w: 14 },
          { label: 'MAC3', w: 14 },
          { label: 'MT3', w: 14 },
          { label: 'EN', w: 14 },
          { label: 'MFED', w: 18 },
          { label: 'OBSERVAÇÃO', w: 54 },
        ]
      : [
          { label: 'Nº', w: 10 },
          { label: 'NOME COMPLETO', w: 86 },
          { label: 'MAC1', w: 14 },
          { label: 'NPT1', w: 14 },
          { label: 'MT1', w: 15 },
          { label: 'MAC2', w: 14 },
          { label: 'NPT2', w: 14 },
          { label: 'MT2', w: 15 },
          { label: 'MAC3', w: 14 },
          { label: 'NPT3', w: 14 },
          { label: 'MT3', w: 15 },
          { label: 'MFD', w: 18 },
          { label: 'OBSERVAÇÃO', w: 38 },
        ];
    let x = marginX;
    pdf.setFillColor(235, 235, 235);
    pdf.rect(marginX, y, contentWidth, rowH, 'F');
    pdf.setFont('times', 'bold');
    pdf.setFontSize(6.5);
    cols.forEach((c) => {
      pdf.rect(x, y, c.w, rowH, 'S');
      pdf.text(c.label, x + c.w / 2, y + 4, { align: 'center' });
      x += c.w;
    });
    y += rowH;

    pdf.setFont('times', 'normal');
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
        const rawScores = isExamTurma
          ? [
              d.t1.mac,
              getTrimestreNT(d.t1),
              d.t1.mt,
              d.t2.mac,
              getTrimestreNT(d.t2),
              d.t2.mt,
              d.t3.mac,
              d.t3.mt,
              d.exameNacional ?? 0,
              d.mfd,
            ]
          : [
              d.t1.mac,
              getTrimestreNT(d.t1),
              d.t1.mt,
              d.t2.mac,
              getTrimestreNT(d.t2),
              d.t2.mt,
              d.t3.mac,
              getTrimestreNT(d.t3),
              d.t3.mt,
              d.mfd,
            ];
        const discObs =
          d.mfd <= 0
            ? 'Em Avaliação'
            : isPassingGradeForClass(d.mfd, consolidated.classe)
            ? 'Transita'
            : 'Não Transita';
        const vals = [
          String(stu.numero),
          stu.nomeCompleto,
          ...rawScores.map((s, sIdx) =>
            isExamTurma && sIdx === 8 && s <= 0 ? '—' : formatPdfCell(s, true)
          ),
          discObs,
        ];
        vals.forEach((v, idx) => {
          const w = cols[idx].w;
          const isSummaryCol = isExamTurma
            ? idx === 4 || idx === 7 || idx === 9 || idx === 11 || idx === 12
            : idx === 4 || idx === 7 || idx === 10 || idx === 11 || idx === 12;
          if (isSummaryCol) {
            pdf.setFillColor(245, 245, 245);
            pdf.rect(cx, y, w, rowH, 'FD');
          } else {
            pdf.rect(cx, y, w, rowH, 'S');
          }
          const isRedNeg =
            (idx >= 2 && idx <= 11 && isNegativeGrade(rawScores[idx - 2])) ||
            (idx === 12 && isArt35NegativeMention(v));
          pdf.setFont('times', isSummaryCol || isRedNeg ? 'bold' : 'normal');
          if (isRedNeg) {
            pdf.setTextColor(185, 28, 28);
          } else {
            pdf.setTextColor(15, 23, 42);
          }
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
    // CASE 3 & 4: TODAS AS DISCIPLINAS (Trimestral: MAC/NPT/MT, Final: MT1/MT2/MT3/MFD)
    // =========================================================================
    const subjects = consolidated.disciplinas;
    const isManySubjects = subjects.length > 6;
    const fixedLeft = isManySubjects ? 7 + 11 + 42 + 7 : 10 + 14 + 54 + 10;
    const fixedMediaW = isManySubjects ? 13 : 16;
    const fixedRight = isManySubjects ? 22 : 26;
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
        'Ciências Integradas': 'C. INTEG.',
        'Cidadania e Desenvolvimento': 'CID. DES.',
        'Educação Física e Artística': 'ED. FÍS/ART',
        'Língua Francesa': 'FRANCÊS',
        'Língua de Angola': 'L. ANGOLA',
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
    pdf.setFont('times', 'bold');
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
        ? isExamTurma
          ? ['MT1', 'MT2', 'MT3', 'MFED']
          : ['MT1', 'MT2', 'MT3', 'MFD']
        : isExamTurma && resolvedPeriodo === 'III'
        ? ['MAC3', 'MT3', 'EN']
        : ['MAC', 'NPT', `MT${resolvedPeriodo === 'I' ? '1' : resolvedPeriodo === 'II' ? '2' : '3'}`];
    const subColCount = subCols.length;

    subjects.forEach((subj) => {
      pdf.rect(x, y, subW, rowH, 'S');
      pdf.text(shortSubjectTitle(subj), x + subW / 2, y + 4, { align: 'center' });
      const cellW = subW / subColCount;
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

    pdf.setFont('times', 'normal');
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
          const cellW = subW / subColCount;
          for (let nIdx = 0; nIdx < subColCount; nIdx++) {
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
          const cellW = subW / subColCount;
          if (!d) {
            for (let nIdx = 0; nIdx < subColCount; nIdx++) {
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
              : isExamTurma && resolvedPeriodo === 'III'
              ? [tObj.mac, tObj.mt, d.exameNacional ?? 0]
              : [tObj.mac, getTrimestreNT(tObj), tObj.mt];

          nums.forEach((n, nIdx) => {
            const isSummaryCell = nIdx === subColCount - 1;
            const isRedCell = isNegativeGrade(n);
            if (isSummaryCell) {
              pdf.setFillColor(245, 245, 245);
              pdf.rect(cx + nIdx * cellW, y, cellW, rowH, 'FD');
            } else {
              pdf.rect(cx + nIdx * cellW, y, cellW, rowH, 'S');
            }
            pdf.setFont('times', isSummaryCell || isRedCell ? 'bold' : 'normal');
            if (isRedCell) {
              pdf.setTextColor(185, 28, 28);
            } else {
              pdf.setTextColor(15, 23, 42);
            }
            pdf.text(n <= 0 && isExamTurma && resolvedPeriodo === 'III' && nIdx === 2 ? '—' : formatPdfCell(n, true), cx + nIdx * cellW + cellW / 2, y + 4, {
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

        const periodObs =
          resolvedPeriodo === 'FINAL'
            ? stu.observacaoFinal
            : periodAvg <= 0
            ? 'Em Avaliação'
            : isPassingGradeForClass(periodAvg, consolidated.classe)
            ? 'Transita'
            : 'Não Transita';

        const isAvgRed = isNegativeGrade(periodAvg);
        const isObsRed = isArt35NegativeMention(periodObs);

        pdf.setFillColor(242, 242, 242);
        pdf.rect(cx, y, fixedMediaW, rowH, 'FD');
        pdf.setFont('times', 'bold');
        if (isAvgRed) {
          pdf.setTextColor(185, 28, 28);
        } else {
          pdf.setTextColor(15, 23, 42);
        }
        pdf.text(formatPdfCell(periodAvg, true), cx + fixedMediaW / 2, y + 4, { align: 'center' });
        cx += fixedMediaW;

        pdf.setFillColor(242, 242, 242);
        pdf.rect(cx, y, fixedRight, rowH, 'FD');
        pdf.setFont('times', isObsRed ? 'bold' : 'bold');
        if (isObsRed) {
          pdf.setTextColor(185, 28, 28);
        } else {
          pdf.setTextColor(15, 23, 42);
        }
        pdf.text(periodObs.slice(0, 18), cx + fixedRight / 2, y + 4, {
          align: 'center',
        });
        pdf.setFont('times', 'normal');
        y += rowH;
      });
    }
  }

  if (isQual) {
    pdf.setFont('times', 'bold');
    pdf.setFontSize(6.5);
    pdf.setTextColor(71, 85, 105);
    pdf.text(
      'LEGENDA QUALITATIVA (Anexo I, Decreto Executivo n.º 424/25): E = Excelente  |  B = Bom  |  S = Suficiente  |  I = Insuficiente',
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
  pdf.setFont('times', 'bold');
  pdf.setFontSize(7.8);

  if (isSingleDiscipline && resolvedPeriodo !== 'FINAL') {
    const leftSigX = pageWidth * 0.28;
    const rightSigX = pageWidth * 0.72;

    pdf.text('O(A) PROFESSOR(A)', leftSigX, sigY, { align: 'center' });
    pdf.text('O(A) SUBDIRECTOR(A) PEDAGÓGICO(A)', rightSigX, sigY, { align: 'center' });

    pdf.setDrawColor(0, 0, 0);
    pdf.setLineWidth(0.45);
    pdf.line(leftSigX - 38, sigY + 12, leftSigX + 38, sigY + 12);
    pdf.line(rightSigX - 38, sigY + 12, rightSigX + 38, sigY + 12);

    pdf.setFont('times', 'bold');
    pdf.text(profLabel.slice(0, 42), leftSigX, sigY + 16.5, { align: 'center' });
    pdf.text(resolvedSubDirector.slice(0, 42), rightSigX, sigY + 16.5, { align: 'center' });
  } else {
    const leftSigX = pageWidth * 0.28;
    const rightSigX = pageWidth * 0.72;

    pdf.text('O(A) SUBDIRECTOR(A) PEDAGÓGICO(A)', leftSigX, sigY, { align: 'center' });
    pdf.text('O(A) DIRECTOR(A) DA ESCOLA', rightSigX, sigY, { align: 'center' });

    pdf.setDrawColor(0, 0, 0);
    pdf.setLineWidth(0.45);
    pdf.line(leftSigX - 38, sigY + 12, leftSigX + 38, sigY + 12);
    pdf.line(rightSigX - 38, sigY + 12, rightSigX + 38, sigY + 12);

    pdf.setFont('times', 'bold');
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
  classe: string,
  regimePedagogico?: RegimePedagogico | string | null
): string[] {
  const official = getDisciplinasForClass(classe, regimePedagogico);
  const assignable = getAssignableDisciplinasForClass(classe, regimePedagogico);

  if (isZeroDisciplinesMarker(assignmentSubject)) {
    return [];
  }
  if (!String(assignmentSubject || '').trim() && isZeroDisciplinesMarker(teacherFallbackDisciplinas)) {
    return [];
  }

  const rawSubjectStr = Array.isArray(assignmentSubject)
    ? assignmentSubject.join(', ')
    : typeof assignmentSubject === 'string'
      ? assignmentSubject
      : '';
  const rawFallbackStr = Array.isArray(teacherFallbackDisciplinas)
    ? teacherFallbackDisciplinas.join(', ')
    : typeof teacherFallbackDisciplinas === 'string'
      ? teacherFallbackDisciplinas
      : '';
  const raw = (rawSubjectStr || rawFallbackStr || '').trim();
  const normRaw = normalizeDisciplineToken(raw);

  if (isZeroDisciplinesMarker(raw)) {
    return [];
  }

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

  const aliases: Record<string, string[]> = {
    'comunicacao linguistica': ['comunicacao linguistica', 'literatura infantil', 'linguagem'],
    'representacao matematica': ['representacao matematica', 'matematica iniciacao'],
    'meio fisico e social': ['meio fisico e social', 'meio fisico', 'meio social'],
    'expressao manual e plastica': ['expressao manual e plastica', 'expressao plastica'],
    'expressao musical': ['expressao musical'],
    'expressao motora': ['expressao motora', 'psicomotricidade'],
    'lingua portuguesa': ['portugues', 'lingua portuguesa', 'lp'],
    'matematica': ['matematica', 'mat'],
    'estudo do meio': ['estudo do meio'],
    'educacao manual e plastica': ['educacao manual e plastica', 'educacao manual', 'emp', 'manual e plastica'],
    'educacao musical': ['musica', 'educacao musical'],
    'educacao fisica': ['educacao fisica', 'ed fisica', 'ef'],
    'ciencias da natureza': ['ciencias', 'ciencias da natureza', 'ciencias naturais', 'cn'],
    'historia': ['historia', 'hist'],
    'geografia': ['geografia', 'geo'],
    'educacao moral e civica': ['moral', 'civica', 'emc', 'educacao moral', 'educacao moral e civica'],
    'educacao visual e plastica evp': ['evp', 'visual e plastica', 'educacao visual', 'educacao visual e plastica'],
    'lingua estrangeira ingles': ['ingles', 'lingua estrangeira', 'lingua inglesa', 'english'],
    'biologia': ['biologia', 'bio'],
    'fisica': ['fisica', 'fis'],
    'quimica': ['quimica', 'quim'],
    'educacao laboral': ['laboral', 'educacao laboral'],
    'informatica': ['informatica', 'tic', 'informatica tic'],
    'filosofia': ['filosofia', 'fil'],
    'ciencias integradas': ['ciencias integradas', 'ciencia integrada', 'ciencias da natureza', 'ciencias naturais', 'cn'],
    'cidadania e desenvolvimento': ['cidadania e desenvolvimento', 'ciencia e desenvolvimento', 'cidadania', 'desenvolvimento'],
    'educacao fisica e artistica': ['educacao fisica e artistica', 'ed fisica e artistica', 'educacao artistica', 'efa'],
    'lingua francesa': ['lingua francesa', 'frances', 'francais'],
    'lingua de angola': ['lingua de angola', 'linguas de angola', 'lingua nacional', 'lingua angolana', 'kimbundu'],
  };

  const catalogPool = Array.from(new Set([...official, ...assignable]));

  const hasExactOrAliasMatch = (normTok: string): boolean => {
    if (!normTok) return false;
    return catalogPool.some((disc) => {
      const normDisc = normalizeDisciplineToken(disc);
      if (normDisc === normTok) return true;
      const discAliases = aliases[normDisc] || [];
      return discAliases.includes(normTok);
    });
  };

  const rawSegments = raw
    .split(/[,;&/|]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const tokens: string[] = [];
  for (const seg of rawSegments) {
    const normSeg = normalizeDisciplineToken(seg);
    if (!normSeg) continue;
    if (hasExactOrAliasMatch(normSeg)) {
      tokens.push(normSeg);
    } else if (/\s+e\s+/i.test(seg)) {
      const subParts = seg
        .split(/\s+e\s+/i)
        .map((p) => normalizeDisciplineToken(p))
        .filter(Boolean);
      tokens.push(...subParts);
    } else {
      tokens.push(normSeg);
    }
  }

  if (tokens.length === 0) return official;

  const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matchedSet = new Set<string>();

  for (const tok of tokens) {
    // 1. Exact normalized match
    const exactMatches = catalogPool.filter((disc) => normalizeDisciplineToken(disc) === tok);
    if (exactMatches.length > 0) {
      exactMatches.forEach((d) => matchedSet.add(d));
      continue;
    }

    // 2. Exact alias match
    const aliasMatches = catalogPool.filter((disc) => {
      const normDisc = normalizeDisciplineToken(disc);
      const discAliases = aliases[normDisc] || [];
      return discAliases.includes(tok);
    });
    if (aliasMatches.length > 0) {
      aliasMatches.forEach((d) => matchedSet.add(d));
      continue;
    }

    // 3. Safe fallback (word-boundary / non-colliding containment for tokens >= 4 chars)
    if (tok.length >= 4) {
      const tokIsEducacao = tok.includes('educacao') || tok.startsWith('ed ');
      const fallbackMatches = catalogPool.filter((disc) => {
        const normDisc = normalizeDisciplineToken(disc);
        const discAliases = aliases[normDisc] || [];
        // Guard against 'fisica' falsely unlocking 'educacao fisica' or 'educacao fisica e artistica'
        if (
          (normDisc === 'educacao fisica' || normDisc === 'educacao fisica e artistica') &&
          !tokIsEducacao &&
          tok.includes('fisica')
        ) {
          return false;
        }
        // Guard against 'educacao fisica' falsely unlocking 'fisica'
        if (normDisc === 'fisica' && tokIsEducacao) {
          return false;
        }
        const tokWordRegex = new RegExp(`(?:^|\\s)${escapeRegex(tok)}(?:$|\\s)`);
        if (tokWordRegex.test(normDisc)) return true;
        if (normDisc.length >= 5) {
          const discWordRegex = new RegExp(`(?:^|\\s)${escapeRegex(normDisc)}(?:$|\\s)`);
          if (discWordRegex.test(tok)) return true;
        }
        return discAliases.some((al) => {
          if (al.length < 4) return false;
          if (
            (normDisc === 'educacao fisica' || normDisc === 'educacao fisica e artistica') &&
            !tokIsEducacao &&
            tok.includes('fisica')
          ) {
            return false;
          }
          const alWordRegex = new RegExp(`(?:^|\\s)${escapeRegex(al)}(?:$|\\s)`);
          return alWordRegex.test(tok) || tokWordRegex.test(al);
        });
      });
      fallbackMatches.forEach((d) => matchedSet.add(d));
    }
  }

  const matched = catalogPool.filter((disc) => matchedSet.has(disc));
  if (matched.length > 0) return matched;
  return [raw];
}

export function getExistingMiniPautaRecord(
  schoolName: string,
  classe: string,
  turma: string,
  disciplina: string,
  regimePedagogico?: RegimePedagogico | string | null
): TeacherMiniPautaRecord | undefined {
  const normC = normalizeClasseName(classe);
  const normT = normalizeTurmaName(turma);
  const normDisc = (disciplina || '').trim().toLowerCase();
  const cleanSchool = (schoolName || '').trim();
  const hasRealSchool = Boolean(cleanSchool && !isPlaceholderSchoolName(cleanSchool));
  const targetRegime56 =
    isFifthOrSixthClass(normC) && regimePedagogico
      ? normalizeRegimePedagogico(regimePedagogico, 'REGIME_REGULAR')
      : undefined;

  const candidates = getStoredMiniPautas().filter((r) => {
    if (normalizeClasseName(r.classe) !== normC) return false;
    if (normalizeTurmaName(r.turma) !== normT) return false;
    if ((r.disciplina || '').trim().toLowerCase() !== normDisc) return false;
    if (targetRegime56) {
      const explicitReg = extractExplicitRecordRegime56(r);
      if (explicitReg && explicitReg !== targetRegime56) return false;
    }
    if (!hasRealSchool) return true;
    const recSchool = (r.schoolName || '').trim();
    if (!recSchool || isPlaceholderSchoolName(recSchool)) return false;
    return areSameCanonicalSchool({ name: recSchool }, { name: cleanSchool });
  });

  if (targetRegime56 && candidates.length > 1) {
    const exactRegimeMatch = candidates.find(
      (r) => extractExplicitRecordRegime56(r) === targetRegime56
    );
    if (exactRegimeMatch) return exactRegimeMatch;
  }
  return candidates[0];
}

export function isTeacherOwnerOfMiniPautaRecord(
  record: TeacherMiniPautaRecord | undefined,
  teacherId: string,
  teacherName: string,
  extraIdentity?: { email?: string; biNif?: string; schoolName?: string }
): boolean {
  if (!record) return true;
  if (record.launchedByLeadership) return true;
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

