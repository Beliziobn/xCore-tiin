/**
 * SIGRE — Fonte Única de Verdade para os 8 Níveis de Ensino
 * e Motor de Classificação da Mini-Pauta (xCore-tiin / MED Angola).
 *
 * Regras oficiais:
 * 1. Pré-escolar → Iniciação | Qualitativa (Excelente, Bom, Suficiente, Insuficiente) + Quantitativa (0–10)
 * 2. Ensino Primário Regular → 1.ª a 6.ª Classe | 1.ª: Qualitativa + 0–10; 2.ª a 6.ª: 0–10
 * 3. Ensino Primário – Monodocência Assistida ou Coadjuvada → 5.ª e 6.ª Classe | 0–10 (permite >1 docente/turma)
 * 4. Ensino Primário de Adultos → Módulo 1, Módulo 2, Módulo 3 | 0–10 // confirmar escala com administração
 * 5. PRAEER → 1.ª Etapa, 2.ª Etapa, 3.ª Etapa | 0–10
 * 6. Ensino Secundário (I.º Ciclo) → 7.ª, 8.ª, 9.ª Classe | 0–20
 * 7. Ensino Secundário de Adultos (I.º Ciclo) → I.º Ano do EJA, II.º Ano do EJA | 0–20
 * 8. Ensino Secundário (II.º Ciclo) → Ciências Físicas e Biológicas, Ciências Económicas e Jurídicas, Ciências Humanas | 0–20 (+ 10.ª–13.ª Classe encadeada)
 */

import type {
  SchoolOfertaEducativa,
  StudentModalidadeKey,
  TeacherTeachingLevel,
} from '../types';

export type EducationLevelId =
  | 'pre_escolar'
  | 'primario_regular'
  | 'primario_monodocencia_assistida'
  | 'primario_adultos'
  | 'praeer'
  | 'secundario_i_ciclo'
  | 'secundario_adultos_i_ciclo'
  | 'secundario_ii_ciclo';

export type EvaluationScaleMode =
  | 'qualitativa_e_0_10'
  | 'quantitativa_0_10'
  | 'quantitativa_0_20';

export type QualitativeGradeLabel =
  | 'Excelente'
  | 'Bom'
  | 'Suficiente'
  | 'Insuficiente';

export const QUALITATIVE_GRADES: readonly QualitativeGradeLabel[] = [
  'Excelente',
  'Bom',
  'Suficiente',
  'Insuficiente',
] as const;

export const QUALITATIVE_GRADE_SHORT: Record<QualitativeGradeLabel, string> = {
  Excelente: 'Exc.',
  Bom: 'Bom',
  Suficiente: 'Suf.',
  Insuficiente: 'Insuf.',
};

export const II_CICLO_COURSES: readonly string[] = [
  'Ciências Físicas e Biológicas',
  'Ciências Económicas e Jurídicas',
  'Ciências Humanas',
] as const;

export const II_CICLO_CLASSES: readonly string[] = [
  '10.ª Classe',
  '11.ª Classe',
  '12.ª Classe',
  '13.ª Classe',
] as const;

export type RegimePedagogico = 'REGIME_REGULAR' | 'MONODOCENCIA_ASSISTIDA';

/** Matriz oficial 5.ª e 6.ª Classes — Regime Regular (exatamente 9 disciplinas) */
export const PRIMARIO_5_6_REGULAR_DISCIPLINAS: readonly string[] = [
  'Língua Portuguesa',
  'Matemática',
  'Ciências da Natureza',
  'História',
  'Geografia',
  'Educação Moral e Cívica',
  'Educação Manual e Plástica',
  'Educação Musical',
  'Educação Física',
] as const;

/** Matriz oficial 5.ª e 6.ª Classes — Monodocência Assistida / Co-adjuvada (exatamente 7 disciplinas) */
export const MONODOCENCIA_ASSISTIDA_DISCIPLINAS: readonly string[] = [
  'Língua Portuguesa',
  'Ciências Integradas',
  'Matemática',
  'Cidadania e Desenvolvimento',
  'Educação Física e Artística',
  'Língua Francesa',
  'Língua de Angola',
] as const;

export function isFifthOrSixthClass(classe?: string | null): boolean {
  const norm = String(classe || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (!norm) return false;
  if (norm.includes('praeer') || norm.includes('praaer') || norm.includes('etapa') || norm.includes('modulo')) {
    return false;
  }
  return /^(5|6)(\.|\s|ª|a|$)/.test(norm);
}

export function normalizeRegimePedagogico(
  raw?: string | null,
  fallback: RegimePedagogico = 'REGIME_REGULAR'
): RegimePedagogico {
  const clean = String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (!clean) return fallback;
  if (
    clean === 'monodocencia_assistida' ||
    clean === 'monodocencia_coadjuvada' ||
    clean === 'primario_monodocencia_assistida' ||
    clean.includes('monodoc') ||
    clean.includes('coadjuv') ||
    clean.includes('assistid')
  ) {
    return 'MONODOCENCIA_ASSISTIDA';
  }
  if (clean === 'regime_regular' || clean === 'primario_regular' || clean.includes('regular')) {
    return 'REGIME_REGULAR';
  }
  return fallback;
}

export function getRegimePedagogicoLabel(regime: RegimePedagogico): string {
  return regime === 'MONODOCENCIA_ASSISTIDA'
    ? 'Monodocência Assistida / Co-adjuvada (7 disciplinas)'
    : 'Regime Regular (9 disciplinas)';
}

export function getRegimePedagogicoShortLabel(regime: RegimePedagogico): string {
  return regime === 'MONODOCENCIA_ASSISTIDA'
    ? 'Monodocência Assistida'
    : 'Regime Regular';
}

export function getDisciplinasFor5And6ByRegime(
  regime?: RegimePedagogico | string | null
): string[] {
  const norm = normalizeRegimePedagogico(regime, 'REGIME_REGULAR');
  return norm === 'REGIME_REGULAR'
    ? [...PRIMARIO_5_6_REGULAR_DISCIPLINAS]
    : [...MONODOCENCIA_ASSISTIDA_DISCIPLINAS];
}

function normDiscCompare(raw?: string | null): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

const ASSISTIDA_EXCLUSIVE_DISC_SET = new Set(
  MONODOCENCIA_ASSISTIDA_DISCIPLINAS
    .filter((d) => !PRIMARIO_5_6_REGULAR_DISCIPLINAS.includes(d))
    .map((d) => normDiscCompare(d))
);

const REGULAR_EXCLUSIVE_DISC_SET = new Set(
  PRIMARIO_5_6_REGULAR_DISCIPLINAS
    .filter((d) => !MONODOCENCIA_ASSISTIDA_DISCIPLINAS.includes(d))
    .map((d) => normDiscCompare(d))
);

/**
 * Infere o regime pedagógico da 5.ª/6.ª Classe quando a disciplina é exclusiva
 * de um dos regimes (ex.: "Ciências Integradas" → Monodocência Assistida;
 * "História" → Regime Regular). Devolve undefined para disciplinas comuns
 * como Língua Portuguesa ou Matemática.
 */
export function inferRegime56FromDiscipline(
  discipline?: string | null
): RegimePedagogico | undefined {
  const norm = normDiscCompare(discipline);
  if (!norm) return undefined;
  if (ASSISTIDA_EXCLUSIVE_DISC_SET.has(norm)) return 'MONODOCENCIA_ASSISTIDA';
  if (REGULAR_EXCLUSIVE_DISC_SET.has(norm)) return 'REGIME_REGULAR';
  if (
    norm.includes('monodocencia assistida') ||
    norm.includes('coadjuvada') ||
    norm.includes('ciencias integradas') ||
    norm.includes('cidadania e desenvolvimento') ||
    norm.includes('educacao fisica e artistica') ||
    norm.includes('lingua francesa') ||
    norm.includes('lingua de angola')
  ) {
    return 'MONODOCENCIA_ASSISTIDA';
  }
  return undefined;
}

function classListCovers5Or6(entries: unknown, targetDigit?: '5' | '6'): boolean {
  if (!Array.isArray(entries) || entries.length === 0) return false;
  return entries.some((item) => {
    const s = normDiscCompare(String(item || ''));
    if (!s) return false;
    if (targetDigit) return s.startsWith(targetDigit) || s.includes(`${targetDigit}a`) || s.includes(`${targetDigit}.`);
    return /\b[56](?:[ªa\.]|\s|$)/.test(s) || /^[56]/.test(s);
  });
}

/**
 * Infere o regime padrão da 5.ª/6.ª Classe configurado numa escola (ex.: quando
 * a escola activou apenas Monodocência Assistida e ainda não há turma gravada
 * no cache local `sigre_real_turmas_v1`).
 */
export function inferSchoolDefaultRegime56(
  school: any,
  classe?: string | null
): RegimePedagogico | undefined {
  if (!school || typeof school !== 'object') return undefined;
  const cNorm = normDiscCompare(classe);
  const targetDigit: '5' | '6' | undefined = cNorm.startsWith('5')
    ? '5'
    : cNorm.startsWith('6')
      ? '6'
      : undefined;

  const rawLevels: string[] = [];
  for (const field of [school.niveisEnsino, school.selectedLevels, school.educationLevels, school.niveis]) {
    if (Array.isArray(field)) {
      field.forEach((v) => {
        if (typeof v === 'string') rawLevels.push(normDiscCompare(v));
        else if (v && typeof v === 'object' && typeof (v as any).id === 'string') {
          rawLevels.push(normDiscCompare((v as any).id));
        }
      });
    }
  }
  if (typeof school.nivelEnsino === 'string') {
    rawLevels.push(normDiscCompare(school.nivelEnsino));
  }
  if (typeof school.regimePedagogico === 'string') {
    rawLevels.push(normDiscCompare(school.regimePedagogico));
  }
  if (typeof school.regime_pedagogico === 'string') {
    rawLevels.push(normDiscCompare(school.regime_pedagogico));
  }

  const byLevel =
    school.classesPorNivel && typeof school.classesPorNivel === 'object'
      ? school.classesPorNivel
      : school.selectedClassesByLevel && typeof school.selectedClassesByLevel === 'object'
        ? school.selectedClassesByLevel
        : null;

  const hasAssistidaLevel =
    rawLevels.some(
      (l) =>
        l === 'primario_monodocencia_assistida' ||
        l === 'monodocencia_assistida' ||
        l === 'monodocencia_coadjuvada' ||
        l.includes('monodoc') ||
        l.includes('coadjuv') ||
        l.includes('assistid')
    ) ||
    Boolean(
      byLevel &&
        classListCovers5Or6(
          byLevel.primario_monodocencia_assistida || byLevel.monodocencia_coadjuvada,
          targetDigit
        )
    );

  const hasRegular56InMap = Boolean(
    byLevel && classListCovers5Or6(byLevel.primario_regular, targetDigit)
  );
  const hasRegularLevel =
    byLevel && Array.isArray(byLevel.primario_regular) && byLevel.primario_regular.length > 0
      ? hasRegular56InMap
      : rawLevels.some((l) => l === 'primario_regular' || l === 'regime_regular');

  if (hasAssistidaLevel && !hasRegularLevel) return 'MONODOCENCIA_ASSISTIDA';
  if (hasRegularLevel && !hasAssistidaLevel) return 'REGIME_REGULAR';
  return undefined;
}


export interface EducationLevelOption {
  id: string;
  label: string;
  shortLabel: string;
  /** Classe canónica compatível com pautas/turmas existentes */
  canonicalClasse?: string;
}

export interface EducationLevelDefinition {
  id: EducationLevelId;
  order: number;
  label: string;
  shortLabel: string;
  optionGroupLabel: string;
  options: readonly EducationLevelOption[];
  /** Para o II.º Ciclo, as classes encadeadas 10.ª–13.ª preservam o ano académico sem misturar anos no mesmo curso */
  chainedClasses?: readonly string[];
  allowsMultipleTeachersPerTurma: boolean;
  defaultModalidadeKey: StudentModalidadeKey;
  evaluationNote?: string;
}

export interface EvaluationRule {
  levelId: EducationLevelId;
  optionId: string;
  mode: EvaluationScaleMode;
  escalaCodigo: 'qualitativa_0_10' | '0_10' | '0_20';
  min: number;
  max: number;
  passingScore: number;
  showQualitative: boolean;
  requiresQualitativeOnSubmit: boolean;
  qualitativeOptions: readonly QualitativeGradeLabel[];
  label: string;
  shortBadge: string;
  allowsMultipleTeachersPerTurma: boolean;
}

export const EDUCATION_LEVELS: readonly EducationLevelDefinition[] = [
  {
    id: 'pre_escolar',
    order: 1,
    label: 'Pré-escolar',
    shortLabel: 'Pré-escolar',
    optionGroupLabel: 'Classe',
    options: [
      { id: 'Iniciação', label: 'Iniciação', shortLabel: 'Iniciação', canonicalClasse: 'Iniciação' },
    ],
    allowsMultipleTeachersPerTurma: false,
    defaultModalidadeKey: 'pre_escolar',
    evaluationNote: 'Qualitativa + 0–10',
  },
  {
    id: 'primario_regular',
    order: 2,
    label: 'Ensino Primário Regular',
    shortLabel: 'Primário Regular',
    optionGroupLabel: 'Classes',
    options: [
      { id: '1.ª Classe', label: '1.ª Classe', shortLabel: '1.ª', canonicalClasse: '1.ª Classe' },
      { id: '2.ª Classe', label: '2.ª Classe', shortLabel: '2.ª', canonicalClasse: '2.ª Classe' },
      { id: '3.ª Classe', label: '3.ª Classe', shortLabel: '3.ª', canonicalClasse: '3.ª Classe' },
      { id: '4.ª Classe', label: '4.ª Classe', shortLabel: '4.ª', canonicalClasse: '4.ª Classe' },
      { id: '5.ª Classe', label: '5.ª Classe', shortLabel: '5.ª', canonicalClasse: '5.ª Classe' },
      { id: '6.ª Classe', label: '6.ª Classe', shortLabel: '6.ª', canonicalClasse: '6.ª Classe' },
    ],
    allowsMultipleTeachersPerTurma: false,
    defaultModalidadeKey: 'primario_regular',
    evaluationNote: '1.ª: Qualitativa + 0–10 · 2.ª–6.ª: 0–10',
  },
  {
    id: 'primario_monodocencia_assistida',
    order: 3,
    label: 'Ensino Primário – Monodocência Assistida ou Coadjuvada',
    shortLabel: 'Monodocência Assistida / Coadjuvada',
    optionGroupLabel: 'Classes',
    options: [
      { id: '5.ª Classe', label: '5.ª Classe', shortLabel: '5.ª', canonicalClasse: '5.ª Classe' },
      { id: '6.ª Classe', label: '6.ª Classe', shortLabel: '6.ª', canonicalClasse: '6.ª Classe' },
    ],
    allowsMultipleTeachersPerTurma: true,
    defaultModalidadeKey: 'primario_regular',
    evaluationNote: '0–10 · Permite coadjuvação docente',
  },
  {
    id: 'primario_adultos',
    order: 4,
    label: 'Ensino Primário de Adultos',
    shortLabel: 'Primário de Adultos',
    optionGroupLabel: 'Módulos',
    options: [
      { id: 'Módulo 1', label: 'Módulo 1', shortLabel: 'Módulo 1', canonicalClasse: 'Módulo 1' },
      { id: 'Módulo 2', label: 'Módulo 2', shortLabel: 'Módulo 2', canonicalClasse: 'Módulo 2' },
      { id: 'Módulo 3', label: 'Módulo 3', shortLabel: 'Módulo 3', canonicalClasse: 'Módulo 3' },
    ],
    allowsMultipleTeachersPerTurma: false,
    defaultModalidadeKey: 'primario_adultos',
    evaluationNote: '0–10', // confirmar escala com administração
  },
  {
    id: 'praeer',
    order: 5,
    label: 'PRAEER',
    shortLabel: 'PRAEER',
    optionGroupLabel: 'Etapas',
    options: [
      { id: '1.ª Etapa', label: '1.ª Etapa', shortLabel: '1.ª Etapa', canonicalClasse: '1.ª Etapa' },
      { id: '2.ª Etapa', label: '2.ª Etapa', shortLabel: '2.ª Etapa', canonicalClasse: '2.ª Etapa' },
      { id: '3.ª Etapa', label: '3.ª Etapa', shortLabel: '3.ª Etapa', canonicalClasse: '3.ª Etapa' },
    ],
    allowsMultipleTeachersPerTurma: false,
    defaultModalidadeKey: 'praeer',
    evaluationNote: '0–10',
  },
  {
    id: 'secundario_i_ciclo',
    order: 6,
    label: 'Ensino Secundário (I.º Ciclo)',
    shortLabel: 'Secundário (I.º Ciclo)',
    optionGroupLabel: 'Classes',
    options: [
      { id: '7.ª Classe', label: '7.ª Classe', shortLabel: '7.ª', canonicalClasse: '7.ª Classe' },
      { id: '8.ª Classe', label: '8.ª Classe', shortLabel: '8.ª', canonicalClasse: '8.ª Classe' },
      { id: '9.ª Classe', label: '9.ª Classe', shortLabel: '9.ª', canonicalClasse: '9.ª Classe' },
    ],
    allowsMultipleTeachersPerTurma: true,
    defaultModalidadeKey: 'ciclo1_geral',
    evaluationNote: '0–20',
  },
  {
    id: 'secundario_adultos_i_ciclo',
    order: 7,
    label: 'Ensino Secundário de Adultos (I.º Ciclo)',
    shortLabel: 'Secundário de Adultos (I.º Ciclo)',
    optionGroupLabel: 'Anos do EJA',
    options: [
      { id: 'I.º Ano do EJA', label: 'I.º Ano do EJA', shortLabel: 'I.º Ano EJA', canonicalClasse: 'I.º Ano do EJA' },
      { id: 'II.º Ano do EJA', label: 'II.º Ano do EJA', shortLabel: 'II.º Ano EJA', canonicalClasse: 'II.º Ano do EJA' },
    ],
    allowsMultipleTeachersPerTurma: true,
    defaultModalidadeKey: 'ciclo1_adultos_eja',
    evaluationNote: '0–20',
  },
  {
    id: 'secundario_ii_ciclo',
    order: 8,
    label: 'Ensino Secundário (II.º Ciclo)',
    shortLabel: 'Secundário (II.º Ciclo)',
    optionGroupLabel: 'Cursos',
    options: [
      { id: 'Ciências Físicas e Biológicas', label: 'Ciências Físicas e Biológicas', shortLabel: 'C. Físicas e Biológicas' },
      { id: 'Ciências Económicas e Jurídicas', label: 'Ciências Económicas e Jurídicas', shortLabel: 'C. Económicas e Jurídicas' },
      { id: 'Ciências Humanas', label: 'Ciências Humanas', shortLabel: 'Ciências Humanas' },
    ],
    chainedClasses: II_CICLO_CLASSES,
    allowsMultipleTeachersPerTurma: true,
    defaultModalidadeKey: 'ciclo2_geral',
    evaluationNote: '0–20',
  },
] as const;

export const EDUCATION_LEVEL_BY_ID: Record<EducationLevelId, EducationLevelDefinition> =
  EDUCATION_LEVELS.reduce((acc, lvl) => {
    acc[lvl.id] = lvl;
    return acc;
  }, {} as Record<EducationLevelId, EducationLevelDefinition>);

export function getLevelDefinition(levelId: EducationLevelId): EducationLevelDefinition {
  return EDUCATION_LEVEL_BY_ID[levelId] || EDUCATION_LEVEL_BY_ID.primario_regular;
}

export function getLevelOptions(levelId: EducationLevelId): readonly EducationLevelOption[] {
  return getLevelDefinition(levelId).options;
}

function normText(value?: string | null): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export interface LegacyEducationInput {
  levelId?: string | null;
  modalidade?: string | null;
  classe?: string | null;
  optionId?: string | null;
  curso?: string | null;
  regimeClasse?: string | null;
}

export interface NormalizedEducationResult {
  levelId: EducationLevelId;
  optionId: string;
  /** Classe académica real (para II.º Ciclo, ex.: '10.ª Classe'; nos restantes coincide com optionId) */
  classe: string;
  /** Curso do II.º Ciclo (vazio fora do II.º Ciclo) */
  curso: string;
  modalidadeKey: StudentModalidadeKey;
  wasLegacyMapped: boolean;
}

function normalizeCiclo2Course(raw?: string | null): string {
  const n = normText(raw);
  if (!n) return '';
  if (n.includes('fisic') || n.includes('biolog')) return 'Ciências Físicas e Biológicas';
  if (n.includes('econom') || n.includes('jurid')) return 'Ciências Económicas e Jurídicas';
  if (n.includes('human')) return 'Ciências Humanas';
  return '';
}

function normalizeCiclo2Class(raw?: string | null): string {
  const n = normText(raw);
  if (/\b13\b|13[aª°.]/.test(n)) return '13.ª Classe';
  if (/\b12\b|12[aª°.]/.test(n)) return '12.ª Classe';
  if (/\b11\b|11[aª°.]/.test(n)) return '11.ª Classe';
  if (/\b10\b|10[aª°.]/.test(n)) return '10.ª Classe';
  return '';
}

/**
 * Normaliza registos antigos (ex.: PRAEER com Módulo 1–3, "1.º ano do EJA",
 * "2.º ano do EJA", ciclo2_geral + 10.ª–13.ª, monodocência coadjuvada)
 * para a estrutura canónica dos 8 níveis sem perder compatibilidade de leitura.
 */
export function normalizeLegacyEducationLevel(
  input: LegacyEducationInput | string | null | undefined
): NormalizedEducationResult {
  const obj: LegacyEducationInput =
    typeof input === 'string' ? { classe: input } : input || {};

  const rawLevel = normText(obj.levelId);
  const rawMod = normText(obj.modalidade);
  const rawClasse = normText(obj.classe || obj.optionId);
  const rawOption = normText(obj.optionId || obj.classe);
  const rawCurso = normText(obj.curso);
  const rawRegime = normText(obj.regimeClasse);
  const combined = `${rawLevel} ${rawMod} ${rawClasse} ${rawOption} ${rawCurso}`.trim();

  // 1. Módulos 1–3 (mesmo se gravados antigamente sob PRAEER) -> Ensino Primário de Adultos
  const moduloMatch = `${rawOption} ${rawClasse}`.match(/modulo\s*([123])/);
  if (moduloMatch) {
    const modNum = moduloMatch[1];
    return {
      levelId: 'primario_adultos',
      optionId: `Módulo ${modNum}`,
      classe: `Módulo ${modNum}`,
      curso: '',
      modalidadeKey: 'primario_adultos',
      wasLegacyMapped: rawLevel !== 'primario_adultos',
    };
  }
  if (
    rawLevel === 'primario_adultos' ||
    rawMod === 'primario_adultos' ||
    rawLevel === 'alfabetizacao' ||
    combined.includes('primario de adultos')
  ) {
    return {
      levelId: 'primario_adultos',
      optionId: 'Módulo 1',
      classe: 'Módulo 1',
      curso: '',
      modalidadeKey: 'primario_adultos',
      wasLegacyMapped: rawLevel !== 'primario_adultos',
    };
  }

  // 2. PRAEER (Etapas 1–3)
  const etapaMatch = `${rawOption} ${rawClasse}`.match(/(?:([123])[aª°.]?\s*etapa|etapa\s*([123]))/);
  if (etapaMatch || rawLevel === 'praeer' || rawMod === 'praeer' || combined.includes('praeer')) {
    const num = etapaMatch?.[1] || etapaMatch?.[2] || '1';
    const label = `${num}.ª Etapa`;
    return {
      levelId: 'praeer',
      optionId: label,
      classe: label,
      curso: '',
      modalidadeKey: 'praeer',
      wasLegacyMapped: rawLevel !== 'praeer' || rawOption !== normText(label),
    };
  }

  // 3. Ensino Secundário de Adultos (I.º Ciclo) — EJA
  if (
    rawLevel === 'secundario_adultos_i_ciclo' ||
    rawMod === 'ciclo1_adultos_eja' ||
    rawLevel === 'eja' ||
    combined.includes('eja') ||
    combined.includes('secundario de adultos')
  ) {
    const isYear2 =
      /\b(ii|2)[º°.]?\s*ano/.test(`${rawOption} ${rawClasse}`) ||
      /\b2\b/.test(`${rawOption} ${rawClasse}`);
    const opt = isYear2 ? 'II.º Ano do EJA' : 'I.º Ano do EJA';
    return {
      levelId: 'secundario_adultos_i_ciclo',
      optionId: opt,
      classe: opt,
      curso: '',
      modalidadeKey: 'ciclo1_adultos_eja',
      wasLegacyMapped:
        rawLevel !== 'secundario_adultos_i_ciclo' ||
        (obj.optionId !== opt && obj.classe !== opt),
    };
  }

  // 4. Ensino Secundário (II.º Ciclo) — 3 cursos + classes 10.ª–13.ª
  const detectedCourse =
    normalizeCiclo2Course(obj.curso) ||
    normalizeCiclo2Course(obj.optionId) ||
    normalizeCiclo2Course(obj.classe);
  const detectedCiclo2Class =
    normalizeCiclo2Class(obj.classe) || normalizeCiclo2Class(obj.optionId);
  if (
    rawLevel === 'secundario_ii_ciclo' ||
    rawLevel.startsWith('ii_ciclo') ||
    rawMod.startsWith('ciclo2') ||
    Boolean(detectedCourse) ||
    Boolean(detectedCiclo2Class)
  ) {
    const course = detectedCourse || II_CICLO_COURSES[0];
    const cls = detectedCiclo2Class || '10.ª Classe';
    return {
      levelId: 'secundario_ii_ciclo',
      optionId: course,
      classe: cls,
      curso: course,
      modalidadeKey: 'ciclo2_geral',
      wasLegacyMapped: rawLevel !== 'secundario_ii_ciclo',
    };
  }

  // 5. Ensino Secundário (I.º Ciclo) — 7.ª, 8.ª, 9.ª
  const ciclo1Match = `${rawOption} ${rawClasse}`.match(/\b([789])[aª°.]?/);
  if (
    rawLevel === 'secundario_i_ciclo' ||
    rawLevel.startsWith('i_ciclo') ||
    rawMod.startsWith('ciclo1') ||
    Boolean(ciclo1Match)
  ) {
    const num = ciclo1Match?.[1] || '7';
    const cls = `${num}.ª Classe`;
    return {
      levelId: 'secundario_i_ciclo',
      optionId: cls,
      classe: cls,
      curso: '',
      modalidadeKey: 'ciclo1_geral',
      wasLegacyMapped: rawLevel !== 'secundario_i_ciclo',
    };
  }

  // 6. Pré-escolar — Iniciação
  if (
    rawLevel === 'pre_escolar' ||
    rawLevel === 'pre_escola' ||
    rawMod === 'pre_escolar' ||
    rawMod === 'iniciacao' ||
    rawMod === 'especial_pre_escolar' ||
    combined.includes('iniciacao') ||
    combined.includes('pre-escolar') ||
    combined.includes('pre escolar') ||
    combined.includes('creche') ||
    combined.includes('jardim')
  ) {
    return {
      levelId: 'pre_escolar',
      optionId: 'Iniciação',
      classe: 'Iniciação',
      curso: '',
      modalidadeKey: 'pre_escolar',
      wasLegacyMapped: rawLevel !== 'pre_escolar',
    };
  }

  // 7. Monodocência Assistida ou Coadjuvada (5.ª e 6.ª Classe)
  const primClassMatch = `${rawOption} ${rawClasse}`.match(/\b([1-6])[aª°.]?/);
  const primNum = primClassMatch?.[1];
  const isExplicitCoadjuvada =
    rawLevel === 'primario_monodocencia_assistida' ||
    rawLevel.includes('coadjuv') ||
    rawLevel.includes('assistida') ||
    rawRegime === 'monodocencia_coadjuvada' ||
    combined.includes('coadjuv') ||
    combined.includes('monodocencia assistida');

  if (isExplicitCoadjuvada) {
    const cls = primNum === '6' ? '6.ª Classe' : '5.ª Classe';
    return {
      levelId: 'primario_monodocencia_assistida',
      optionId: cls,
      classe: cls,
      curso: '',
      modalidadeKey: 'primario_regular',
      wasLegacyMapped: rawLevel !== 'primario_monodocencia_assistida',
    };
  }

  // 8. Ensino Primário Regular (1.ª a 6.ª Classe)
  const regularCls = primNum ? `${primNum}.ª Classe` : '1.ª Classe';
  return {
    levelId: 'primario_regular',
    optionId: regularCls,
    classe: regularCls,
    curso: '',
    modalidadeKey: 'primario_regular',
    wasLegacyMapped: rawLevel !== 'primario_regular' && rawLevel !== '',
  };
}

/**
 * Motor oficial de regras de classificação para a Mini-Pauta, Boletins e PDFs.
 *
 * - Iniciação & 1.ª Classe → Qualitativa (Excelente, Bom, Suficiente, Insuficiente) + Quantitativa (0–10)
 * - Primário Regular (2.ª–6.ª), Monodocência Assistida/Coadjuvada (5.ª–6.ª),
 *   Primário de Adultos (Módulo 1–3 // confirmar escala com administração), PRAEER (1.ª–3.ª Etapa) → Quantitativa 0–10 apenas
 * - I.º Ciclo (7.ª–9.ª), Adultos I.º Ciclo (I.º e II.º Ano do EJA), II.º Ciclo (3 cursos / 10.ª–13.ª) → Quantitativa 0–20 apenas
 */
export function getEvaluationRule(
  levelIdOrInput?: EducationLevelId | LegacyEducationInput | string | null,
  optionId?: string | null
): EvaluationRule {
  let resolvedLevel: EducationLevelId;
  let resolvedOption: string;

  if (
    typeof levelIdOrInput === 'string' &&
    levelIdOrInput in EDUCATION_LEVEL_BY_ID
  ) {
    resolvedLevel = levelIdOrInput as EducationLevelId;
    if (optionId) {
      const normalized = normalizeLegacyEducationLevel({
        levelId: resolvedLevel,
        optionId,
        classe: optionId,
      });
      resolvedLevel = normalized.levelId;
      resolvedOption = normalized.optionId;
    } else {
      resolvedOption = EDUCATION_LEVEL_BY_ID[resolvedLevel].options[0]?.id || '';
    }
  } else if (typeof levelIdOrInput === 'object' && levelIdOrInput !== null) {
    const normalized = normalizeLegacyEducationLevel({
      ...levelIdOrInput,
      optionId: optionId || levelIdOrInput.optionId,
    });
    resolvedLevel = normalized.levelId;
    resolvedOption = normalized.optionId;
  } else {
    const normalized = normalizeLegacyEducationLevel({
      classe: optionId || (typeof levelIdOrInput === 'string' ? levelIdOrInput : ''),
      optionId: optionId || undefined,
    });
    resolvedLevel = normalized.levelId;
    resolvedOption = normalized.optionId;
  }

  const def = getLevelDefinition(resolvedLevel);
  const optNorm = normText(resolvedOption);

  // Regra A: Pré-escolar (Iniciação) & 1.ª Classe -> Qualitativa + Quantitativa (0–10)
  const isIniciacaoOrFirst =
    resolvedLevel === 'pre_escolar' ||
    (resolvedLevel === 'primario_regular' &&
      (optNorm.startsWith('1') || optNorm.includes('primeira')));

  if (isIniciacaoOrFirst) {
    return {
      levelId: resolvedLevel,
      optionId: resolvedOption || (resolvedLevel === 'pre_escolar' ? 'Iniciação' : '1.ª Classe'),
      mode: 'qualitativa_e_0_10',
      escalaCodigo: 'qualitativa_0_10',
      min: 0,
      max: 10,
      passingScore: 5,
      showQualitative: true,
      requiresQualitativeOnSubmit: true,
      qualitativeOptions: QUALITATIVE_GRADES,
      label: 'Qualitativa (Excelente–Insuficiente) + 0–10 valores',
      shortBadge: 'Qualitativa + 0–10',
      allowsMultipleTeachersPerTurma: false,
    };
  }

  // Regra B: Quantitativa 0–10 apenas
  // (Primário Regular 2.ª–6.ª, Monodocência Assistida/Coadjuvada 5.ª–6.ª,
  //  Primário de Adultos Módulo 1–3 // confirmar escala com administração,
  //  PRAEER 1.ª–3.ª Etapa)
  if (
    resolvedLevel === 'primario_regular' ||
    resolvedLevel === 'primario_monodocencia_assistida' ||
    resolvedLevel === 'primario_adultos' || // confirmar escala com administração
    resolvedLevel === 'praeer'
  ) {
    return {
      levelId: resolvedLevel,
      optionId: resolvedOption || def.options[0]?.id || '',
      mode: 'quantitativa_0_10',
      escalaCodigo: '0_10',
      min: 0,
      max: 10,
      passingScore: 5,
      showQualitative: false,
      requiresQualitativeOnSubmit: false,
      qualitativeOptions: [],
      label: 'Quantitativa (0–10 valores)',
      shortBadge: '0–10 valores',
      allowsMultipleTeachersPerTurma: def.allowsMultipleTeachersPerTurma,
    };
  }

  // Regra C: Quantitativa 0–20 apenas
  // (Secundário I.º Ciclo 7.ª–9.ª, Secundário de Adultos I.º Ciclo EJA, Secundário II.º Ciclo 3 cursos / 10.ª–13.ª)
  return {
    levelId: resolvedLevel,
    optionId: resolvedOption || def.options[0]?.id || '',
    mode: 'quantitativa_0_20',
    escalaCodigo: '0_20',
    min: 0,
    max: 20,
    passingScore: 10,
    showQualitative: false,
    requiresQualitativeOnSubmit: false,
    qualitativeOptions: [],
    label: 'Quantitativa (0–20 valores)',
    shortBadge: '0–20 valores',
    allowsMultipleTeachersPerTurma: true,
  };
}

/**
 * Sugestão automática de menção qualitativa a partir da nota numérica 0–10.
 * É apenas sugestão editável — nunca deve sobrescrever uma escolha manual do professor.
 */
export function suggestQualitativeFromScore(
  score: number | null | undefined,
  maxScore: 10 | 20 = 10
): QualitativeGradeLabel {
  const num = Number(score);
  if (!Number.isFinite(num) || num <= 0) return 'Insuficiente';
  const normalized10 = maxScore === 20 ? num / 2 : num;
  if (normalized10 >= 9) return 'Excelente';
  if (normalized10 >= 7) return 'Bom';
  if (normalized10 >= 5) return 'Suficiente';
  return 'Insuficiente';
}

export function qualitativeToSuggestedNumeric(
  label: QualitativeGradeLabel,
  maxScore: 10 | 20 = 10
): number {
  const map10: Record<QualitativeGradeLabel, number> = {
    Excelente: 10,
    Bom: 8,
    Suficiente: 6,
    Insuficiente: 3,
  };
  const v = map10[label] ?? 5;
  return maxScore === 20 ? v * 2 : v;
}

export function isValidQualitativeGrade(value: unknown): value is QualitativeGradeLabel {
  return typeof value === 'string' && (QUALITATIVE_GRADES as readonly string[]).includes(value);
}

/**
 * Validação rigorosa antes de guardar/submeter notas na mini-pauta:
 * - Bloqueia notas negativas (< 0) ou acima do máximo permitido (> 10 ou > 20).
 * - Na Iniciação e 1.ª Classe, exige avaliação qualitativa válida ao submeter (ou quando há nota lançada).
 */
export interface MiniPautaRowValidationInput {
  studentName: string;
  scores: Array<{ label: string; value: number | null | undefined }>;
  qualitativa?: string | null;
  hasAnyNumericScore?: boolean;
}

export interface MiniPautaValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateMiniPautaRows(
  rule: EvaluationRule,
  rows: MiniPautaRowValidationInput[] | null | undefined,
  options?: { isSubmitting?: boolean }
): MiniPautaValidationResult {
  const errors: string[] = [];
  const isSubmitting = Boolean(options?.isSubmitting);
  const safeRows = Array.isArray(rows) ? rows : [];
  const safeRule = rule ?? { min: 0, max: 20, showQualitative: false, requiresQualitativeOnSubmit: false };

  for (const row of safeRows) {
    if (!row || typeof row !== 'object') continue;
    const studentLabel = String(row.studentName ?? 'Aluno');
    const safeScores = Array.isArray(row.scores) ? row.scores : [];
    let rowHasScore = Boolean(row.hasAnyNumericScore);
    for (const s of safeScores) {
      if (!s || s.value === null || s.value === undefined) continue;
      if (!Number.isFinite(s.value)) {
        errors.push(`${studentLabel}: valor inválido em ${s.label || 'nota'}.`);
        continue;
      }
      if (s.value < safeRule.min) {
        errors.push(`${studentLabel}: ${s.label || 'nota'} não pode ser negativa (${s.value}).`);
      } else if (s.value > safeRule.max) {
        errors.push(
          `${studentLabel}: ${s.label || 'nota'} (${s.value}) excede o máximo da escala (0–${safeRule.max}).`
        );
      }
      if (s.value > 0) rowHasScore = true;
    }

    if (safeRule.showQualitative && safeRule.requiresQualitativeOnSubmit) {
      const hasValidQual = isValidQualitativeGrade(row.qualitativa);
      if ((isSubmitting && rowHasScore && !hasValidQual) || (row.qualitativa && !hasValidQual)) {
        errors.push(
          `${studentLabel}: seleccione a classificação qualitativa (Excelente, Bom, Suficiente ou Insuficiente).`
        );
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Indica se a turma/classe permite mais de 1 docente simultâneo sem falso conflito de monodocência.
 * Cobre Monodocência Assistida ou Coadjuvada (5.ª e 6.ª Classe) e todo o Ensino Secundário (I.º/II.º Ciclo e EJA).
 */
export function allowsMultipleTeachersInTurma(
  input: LegacyEducationInput | string | null | undefined
): boolean {
  const norm = normalizeLegacyEducationLevel(input);
  if (norm.levelId === 'primario_monodocencia_assistida') return true;
  if (
    norm.levelId === 'secundario_i_ciclo' ||
    norm.levelId === 'secundario_adultos_i_ciclo' ||
    norm.levelId === 'secundario_ii_ciclo'
  ) {
    return true;
  }
  // 5.ª e 6.ª Classe no sistema angolano podem operar em Monodocência Coadjuvada / Assistida (>1 professor)
  if (
    norm.levelId === 'primario_regular' &&
    (norm.optionId === '5.ª Classe' || norm.optionId === '6.ª Classe')
  ) {
    return true;
  }
  return false;
}

/**
 * Mapeamento Idade -> (levelId, optionId, classe) para pré-sugestão na matrícula do aluno.
 */
export interface AgeEducationSuggestion {
  age: number;
  levelId: EducationLevelId;
  optionId: string;
  classe: string;
  curso?: string;
  modalidadeKey: StudentModalidadeKey;
  displayLabel: string;
}

export function getSuggestedEducationForAge(age: number): AgeEducationSuggestion | null {
  if (!Number.isFinite(age) || age < 3 || age > 75) return null;

  if (age <= 5) {
    return {
      age,
      levelId: 'pre_escolar',
      optionId: 'Iniciação',
      classe: 'Iniciação',
      modalidadeKey: 'pre_escolar',
      displayLabel: 'Pré-escolar · Iniciação',
    };
  }
  if (age === 6) {
    return {
      age,
      levelId: 'primario_regular',
      optionId: '1.ª Classe',
      classe: '1.ª Classe',
      modalidadeKey: 'primario_regular',
      displayLabel: 'Ensino Primário Regular · 1.ª Classe',
    };
  }
  if (age === 7) {
    return {
      age,
      levelId: 'primario_regular',
      optionId: '2.ª Classe',
      classe: '2.ª Classe',
      modalidadeKey: 'primario_regular',
      displayLabel: 'Ensino Primário Regular · 2.ª Classe',
    };
  }
  if (age === 8) {
    return {
      age,
      levelId: 'primario_regular',
      optionId: '3.ª Classe',
      classe: '3.ª Classe',
      modalidadeKey: 'primario_regular',
      displayLabel: 'Ensino Primário Regular · 3.ª Classe',
    };
  }
  if (age === 9) {
    return {
      age,
      levelId: 'primario_regular',
      optionId: '4.ª Classe',
      classe: '4.ª Classe',
      modalidadeKey: 'primario_regular',
      displayLabel: 'Ensino Primário Regular · 4.ª Classe',
    };
  }
  if (age === 10) {
    return {
      age,
      levelId: 'primario_regular',
      optionId: '5.ª Classe',
      classe: '5.ª Classe',
      modalidadeKey: 'primario_regular',
      displayLabel: 'Ensino Primário Regular · 5.ª Classe',
    };
  }
  if (age === 11) {
    return {
      age,
      levelId: 'primario_regular',
      optionId: '6.ª Classe',
      classe: '6.ª Classe',
      modalidadeKey: 'primario_regular',
      displayLabel: 'Ensino Primário Regular · 6.ª Classe',
    };
  }
  if (age === 12) {
    return {
      age,
      levelId: 'secundario_i_ciclo',
      optionId: '7.ª Classe',
      classe: '7.ª Classe',
      modalidadeKey: 'ciclo1_geral',
      displayLabel: 'Ensino Secundário (I.º Ciclo) · 7.ª Classe',
    };
  }
  if (age === 13) {
    return {
      age,
      levelId: 'secundario_i_ciclo',
      optionId: '8.ª Classe',
      classe: '8.ª Classe',
      modalidadeKey: 'ciclo1_geral',
      displayLabel: 'Ensino Secundário (I.º Ciclo) · 8.ª Classe',
    };
  }
  if (age === 14) {
    return {
      age,
      levelId: 'secundario_i_ciclo',
      optionId: '9.ª Classe',
      classe: '9.ª Classe',
      modalidadeKey: 'ciclo1_geral',
      displayLabel: 'Ensino Secundário (I.º Ciclo) · 9.ª Classe',
    };
  }
  if (age === 15) {
    return {
      age,
      levelId: 'secundario_ii_ciclo',
      optionId: II_CICLO_COURSES[0],
      classe: '10.ª Classe',
      curso: II_CICLO_COURSES[0],
      modalidadeKey: 'ciclo2_geral',
      displayLabel: 'Ensino Secundário (II.º Ciclo) · 10.ª Classe',
    };
  }
  if (age === 16) {
    return {
      age,
      levelId: 'secundario_ii_ciclo',
      optionId: II_CICLO_COURSES[0],
      classe: '11.ª Classe',
      curso: II_CICLO_COURSES[0],
      modalidadeKey: 'ciclo2_geral',
      displayLabel: 'Ensino Secundário (II.º Ciclo) · 11.ª Classe',
    };
  }
  if (age === 17) {
    return {
      age,
      levelId: 'secundario_ii_ciclo',
      optionId: II_CICLO_COURSES[0],
      classe: '12.ª Classe',
      curso: II_CICLO_COURSES[0],
      modalidadeKey: 'ciclo2_geral',
      displayLabel: 'Ensino Secundário (II.º Ciclo) · 12.ª Classe',
    };
  }
  return {
    age,
    levelId: 'secundario_adultos_i_ciclo',
    optionId: 'I.º Ano do EJA',
    classe: 'I.º Ano do EJA',
    modalidadeKey: 'ciclo1_adultos_eja',
    displayLabel: 'Ensino Secundário de Adultos (I.º Ciclo) · I.º Ano do EJA',
  };
}

// ---------------------------------------------------------------------------
// Conversores bidireccionais com estruturas existentes (School, Student, Teacher)
// ---------------------------------------------------------------------------

export type MultiLevelSelection = Partial<Record<EducationLevelId, string[]>>;

export function mapEducationLevelToModalidadeKey(
  levelId: EducationLevelId,
  isSpecialEducation = false
): StudentModalidadeKey {
  if (isSpecialEducation) {
    if (levelId === 'pre_escolar') return 'especial_pre_escolar';
    if (
      levelId === 'primario_regular' ||
      levelId === 'primario_monodocencia_assistida'
    ) {
      return 'primario_especial';
    }
    if (levelId === 'secundario_i_ciclo') return 'ciclo1_especial';
    if (levelId === 'secundario_ii_ciclo') return 'ciclo2_especial';
  }
  return getLevelDefinition(levelId).defaultModalidadeKey;
}

export function mapModalidadeKeyToEducationLevel(
  modalidadeKey?: StudentModalidadeKey | string | null,
  classe?: string | null,
  curso?: string | null
): NormalizedEducationResult {
  return normalizeLegacyEducationLevel({
    modalidade: modalidadeKey || undefined,
    classe: classe || undefined,
    curso: curso || undefined,
  });
}

/**
 * Converte SchoolOfertaEducativa (incluindo campo estruturado opcional niveisEstruturados)
 * para o mapa de selecção multi-nível dos 8 níveis.
 */
export function schoolOfertaToMultiSelection(
  oferta?: SchoolOfertaEducativa | null
): MultiLevelSelection {
  if (!oferta) return {};
  const structured = (oferta as any).niveisEstruturados as MultiLevelSelection | undefined;
  if (structured && typeof structured === 'object' && Object.keys(structured).length > 0) {
    const cleaned: MultiLevelSelection = {};
    for (const lvl of EDUCATION_LEVELS) {
      const vals = structured[lvl.id];
      if (Array.isArray(vals) && vals.length > 0) {
        const validIds = new Set(lvl.options.map((o) => o.id));
        const filtered = vals.filter((v) => validIds.has(v));
        if (filtered.length > 0) cleaned[lvl.id] = filtered;
      }
    }
    return cleaned;
  }

  const sel: MultiLevelSelection = {};
  if (oferta.preEscolar?.activo) {
    sel.pre_escolar = ['Iniciação'];
  }
  if (oferta.primario?.activo) {
    if (oferta.primario.regular1a6) {
      sel.primario_regular = ['1.ª Classe', '2.ª Classe', '3.ª Classe', '4.ª Classe', '5.ª Classe', '6.ª Classe'];
    }
    if ((oferta.primario as any).monodocenciaAssistida) {
      sel.primario_monodocencia_assistida = ['5.ª Classe', '6.ª Classe'];
    }
    if (oferta.primario.adultosModulos) {
      sel.primario_adultos = ['Módulo 1', 'Módulo 2', 'Módulo 3'];
    }
    if (oferta.primario.praeerEtapas) {
      sel.praeer = ['1.ª Etapa', '2.ª Etapa', '3.ª Etapa'];
    }
  }
  if (oferta.secundario?.activo) {
    if (oferta.secundario.ciclo1Geral || oferta.secundario.ciclo1TecnicoProfissional) {
      sel.secundario_i_ciclo = ['7.ª Classe', '8.ª Classe', '9.ª Classe'];
    }
    if (oferta.secundario.ciclo1AdultosEJA) {
      sel.secundario_adultos_i_ciclo = ['I.º Ano do EJA', 'II.º Ano do EJA'];
    }
    if (
      oferta.secundario.ciclo2Geral ||
      oferta.secundario.ciclo2TecnicoProfissional ||
      oferta.secundario.ciclo2FormacaoProfessores
    ) {
      sel.secundario_ii_ciclo = [...II_CICLO_COURSES];
    }
  }
  return sel;
}

/**
 * Aplica a selecção multi-nível dos 8 níveis sobre SchoolOfertaEducativa,
 * preservando retro-compatibilidade com os flags booleanos + Educação Especial separada.
 */
export function applyMultiSelectionToSchoolOferta(
  prev: SchoolOfertaEducativa,
  selection: MultiLevelSelection
): SchoolOfertaEducativa {
  const has = (id: EducationLevelId) => Array.isArray(selection[id]) && selection[id]!.length > 0;

  const preActive = has('pre_escolar');
  const primReg = has('primario_regular');
  const primCoadj = has('primario_monodocencia_assistida');
  const primAdult = has('primario_adultos');
  const praeerActive = has('praeer');
  const sec1 = has('secundario_i_ciclo');
  const sec1Adult = has('secundario_adultos_i_ciclo');
  const sec2 = has('secundario_ii_ciclo');

  const next: SchoolOfertaEducativa & { niveisEstruturados?: MultiLevelSelection } = {
    ...prev,
    preEscolar: {
      ...prev.preEscolar,
      activo: preActive,
      iniciacao: preActive,
    },
    primario: {
      ...prev.primario,
      activo: primReg || primCoadj || primAdult || praeerActive,
      regular1a6: primReg,
      adultosModulos: primAdult,
      praeerEtapas: praeerActive,
      ...(primCoadj ? { monodocenciaAssistida: true } : { monodocenciaAssistida: false }),
    } as any,
    secundario: {
      ...prev.secundario,
      activo: sec1 || sec1Adult || sec2,
      ciclo1Geral: sec1,
      ciclo1AdultosEJA: sec1Adult,
      ciclo2Geral: sec2,
    },
    ensinoEspecial: prev.ensinoEspecial,
    niveisEstruturados: selection,
  };
  return next;
}

/**
 * Converte TeacherTeachingLevel[] (inclusive registos antigos) -> MultiLevelSelection.
 */
export function teacherLevelsToMultiSelection(
  levels?: TeacherTeachingLevel[] | null
): MultiLevelSelection {
  if (!Array.isArray(levels) || levels.length === 0) return {};
  const result: MultiLevelSelection = {};

  const pushOption = (levelId: EducationLevelId, opt: string) => {
    const valid = getLevelOptions(levelId).map((o) => o.id);
    if (!valid.includes(opt)) return;
    const prev = result[levelId] || [];
    if (!prev.includes(opt)) result[levelId] = [...prev, opt];
  };

  for (const item of levels) {
    const detailParts = (item.detalhe || '')
      .split(/[,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (detailParts.length > 0) {
      for (const part of detailParts) {
        const norm = normalizeLegacyEducationLevel({
          levelId: item.id,
          classe: part,
          optionId: part,
        });
        pushOption(norm.levelId, norm.optionId);
      }
    } else {
      const norm = normalizeLegacyEducationLevel({
        levelId: item.id,
        classe: item.nome,
      });
      const opts = getLevelOptions(norm.levelId);
      if (opts.length > 0) {
        result[norm.levelId] = Array.from(
          new Set([...(result[norm.levelId] || []), ...opts.map((o) => o.id)])
        );
      }
    }
  }
  return result;
}

/**
 * Converte MultiLevelSelection -> TeacherTeachingLevel[] compatível com armazenamento existente.
 */
export function multiSelectionToTeacherLevels(
  selection: MultiLevelSelection
): TeacherTeachingLevel[] {
  const out: TeacherTeachingLevel[] = [];
  for (const lvl of EDUCATION_LEVELS) {
    const chosen = selection[lvl.id];
    if (!chosen || chosen.length === 0) continue;
    out.push({
      id: lvl.id,
      nome: lvl.label,
      detalhe: chosen.join(', '),
    });
  }
  return out;
}
