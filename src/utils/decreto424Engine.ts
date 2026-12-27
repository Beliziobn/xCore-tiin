/**
 * Motor Pedagógico Oficial — Decreto Executivo n.º 424/25, de 18 de Junho de 2025
 * Regulamento da Avaliação das Aprendizagens (RAA) — Ministério da Educação de Angola (MED)
 *
 * Cobre integralmente:
 * - Art. 16.º (n.º 1–3): Escalas por subsistema/ciclo e arredondamento obrigatório às unidades mais próximas
 * - Anexos I e II: Escala qualitativa de 4 níveis (Primário/Adultos) e 5 níveis (Secundário)
 * - Anexo III: Fórmulas oficiais MAC, NPT, MT, MFD, Exame Nacional (EN -> MFED 6.ª/9.ª 60/40 e 12.ª 50/50) e Exames Combinados (MEC)
 * - Arts. 19.º, 21.º e 25.º: Regras oficiais de transição, retenção, matrícula condicional e exclusão por faltas
 * - Arts. 30.º–34.º: Exame de Recurso, Exame Extraordinário e Exame de Melhoria de Nota
 * - Art. 29.º: Adaptações de avaliação na Educação Especial e Albinismo
 * - Art. 35.º, n.º 2: Destaque obrigatório em vermelho e negrito para estados negativos em pautas electrónicas
 * - Arts. 20.º, 23.º e 26.º: Instrumentos oficiais RDEC, RDEA e Relatório de Avaliação do Aluno
 */

import {
  getEvaluationRule,
  normalizeLegacyEducationLevel,
} from '../data/educationStructure';

export type DecretoCycleLevel =
  | 'pre_escolar'
  | 'primario_ciclo_1_2' // 1.ª–4.ª classes (exclusivamente qualitativa)
  | 'primario_ciclo_3'   // 5.ª–6.ª classes (mista: qualitativa + quantitativa 1–10)
  | 'secundario_i_ciclo' // 7.ª–9.ª classes (quantitativa 0–20 + qualitativa)
  | 'secundario_ii_ciclo'; // 10.ª–13.ª classes e Módulos (quantitativa 0–20 + qualitativa)

export type AnexoIQualitativeLabel = 'Excelente' | 'Bom' | 'Suficiente' | 'Insuficiente';
export type AnexoIIQualitativeLabel = 'Excelente' | 'Bom' | 'Suficiente' | 'Insuficiente' | 'Mau';
export type OfficialQualitativeLabel = AnexoIQualitativeLabel | AnexoIIQualitativeLabel;

export type OfficialOutcomeStatus =
  | 'Transita'
  | 'Transita Condicionalmente'
  | 'Admitido a Recurso'
  | 'Não Transita'
  | 'Retido'
  | 'Excluído por Faltas'
  | 'Em Avaliação';

export interface SpecialExamScores {
  /** Exame Nacional (EN) — classes de exame 6.ª, 9.ª e 12.ª (Anexo III) */
  exameNacional?: number | null;
  /** Exame Combinado: Nota da Prova Escrita/Oral/Prática (MEC = média das 2 provas) */
  notaCombinada1?: number | null;
  notaCombinada2?: number | null;
  mec?: number | null;
  /** Exame de Recurso (Art. 31.º) — substitui a nota anterior */
  exameRecurso?: number | null;
  /** Exame Extraordinário (Art. 32.º) — substitui a nota anterior */
  exameExtraordinario?: number | null;
  /** Exame de Melhoria de Nota (Art. 34.º) — prevalece sempre a nota mais alta */
  exameMelhoria?: number | null;
}

export interface StudentOutcomeEvaluation {
  status: OfficialOutcomeStatus;
  /** Art. 35.º, n.º 2: verdadeiro para estados que devem ser destacados em vermelho e negrito */
  isNegativeHighlight: boolean;
  isPassing: boolean;
  negativeSubjects: Array<{ subject: string; score: number }>;
  isEligibleForRecurso: boolean;
  recursoSubjects: string[];
  isEligibleForExtraordinario: boolean;
  extraordinarioSubjects: string[];
  isEligibleForMelhoria: boolean;
  melhoriaSubjects: string[];
  reason: string;
}

export interface OfficialReportMetadata {
  code: 'RDEC' | 'RDEA' | 'RELATORIO';
  title: string;
  shortTitle: string;
  legalBasis: string;
}

/**
 * Art. 16.º, n.º 2 — Arredondamento obrigatório às unidades mais próximas
 * Ex.: 4,5 -> 5; 9,5 -> 10; 9,4 -> 9.
 */
export function roundOfficialUnit(value: number): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.floor(num + 0.5 + 1e-9);
}

/**
 * Normaliza o nome de uma classe para detecção inequívoca de ciclo.
 */
function normClassText(classe: string = ''): string {
  return String(classe || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

/**
 * Identifica o nível/ciclo oficial conforme a estrutura canónica dos 8 níveis e Decreto 424/25.
 * - Módulos 1–3 (Ensino Primário de Adultos) e PRAEER (1.ª–3.ª Etapa) -> escala 0–10 (primario_ciclo_3)
 * - I.º e II.º Ano do EJA e 7.ª–9.ª -> secundario_i_ciclo (0–20)
 * - 10.ª–13.ª / Cursos do II.º Ciclo -> secundario_ii_ciclo (0–20)
 */
export function getDecretoCycleLevel(classe: string = ''): DecretoCycleLevel {
  const normalized = normalizeLegacyEducationLevel({ classe });
  switch (normalized.levelId) {
    case 'pre_escolar':
      return 'pre_escolar';
    case 'primario_regular':
      return normalized.optionId === '1.ª Classe'
        ? 'primario_ciclo_1_2'
        : 'primario_ciclo_3';
    case 'primario_monodocencia_assistida':
    case 'primario_adultos':
    case 'praeer':
      return 'primario_ciclo_3';
    case 'secundario_i_ciclo':
    case 'secundario_adultos_i_ciclo':
      return 'secundario_i_ciclo';
    case 'secundario_ii_ciclo':
      return 'secundario_ii_ciclo';
    default:
      return 'primario_ciclo_3';
  }
}

/**
 * Verifica se a classe é uma Classe de Exame Nacional (6.ª, 9.ª ou 12.ª classe — Anexo III).
 */
export function isNationalExamClass(classe: string = ''): boolean {
  const norm = normClassText(classe);
  return /(^|\s)(6|9|12)(ª|a|\b)/.test(norm);
}

/**
 * Verifica se é a 12.ª classe (peso 50% MT3 + 50% EN na MFED; 6.ª e 9.ª usam 60% MT3 + 40% EN).
 */
export function isTwelfthGradeExamClass(classe: string = ''): boolean {
  const norm = normClassText(classe);
  return /(^|\s)12(ª|a|\b)/.test(norm);
}

/**
 * Identifica especificamente a 2.ª Classe (excluindo 12.ª Classe, 2.º Ciclo, PRAEER 2.ª Etapa, Módulo 2 e Jardim 2).
 */
export function isSecondGradeClass(classe: string = ''): boolean {
  const norm = normClassText(classe);
  if (
    !norm ||
    norm.includes('praeer') ||
    norm.includes('etapa') ||
    norm.includes('ciclo') ||
    norm.includes('modulo') ||
    norm.includes('jardim') ||
    /(^|\s)12(\.?ª|\.?a|\b)/.test(norm)
  ) {
    return false;
  }
  return /(^|\s)2(\.?ª|\.?a|\b)/.test(norm);
}

/**
 * Verifica se a classe utiliza classificação qualitativa (Iniciação e 1.ª Classe — Qualitativa + 0–10).
 * Todas as restantes classes utilizam exclusivamente escala quantitativa (0–10 ou 0–20).
 */
export function isExclusivelyQualitativeClass(classe: string = ''): boolean {
  const rule = getEvaluationRule({ classe });
  return rule.showQualitative;
}

/**
 * Verifica se a classe tem transição automática sem retenção (Art. 19.º — apenas Educação Pré-Escolar).
 */
export function isNoRetentionClass(classe: string = ''): boolean {
  return getDecretoCycleLevel(classe) === 'pre_escolar';
}

/**
 * Anexo III — Cálculo da Média das Avaliações Contínuas (MAC) a partir de n avaliações contínuas.
 */
export function calcMACFromEvaluations(evaluations: number[] | null | undefined): number {
  const safeList = Array.isArray(evaluations) ? evaluations : [];
  const valid = safeList.filter((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0);
  if (valid.length === 0) return 0;
  const sum = valid.reduce((acc, v) => acc + v, 0);
  return roundOfficialUnit(sum / valid.length);
}

/**
 * Anexo III — Média Trimestral (MT) para Classes de Transição:
 * MT = (MAC + NPT) / 2, arredondada às unidades mais próximas (Art. 16.º n.º 2).
 */
export function calcOfficialMT(mac: number, npt: number): number {
  const safeMac = Number.isFinite(mac) ? mac : 0;
  const safeNpt = Number.isFinite(npt) ? npt : 0;
  if (safeMac <= 0 && safeNpt <= 0) return 0;
  return roundOfficialUnit((safeMac + safeNpt) / 2);
}

/**
 * Anexo III — Média do 3.º Trimestre nas Classes de Exame Nacional (6.ª, 9.ª e 12.ª):
 * MT3 = (MT1 + MT2 + MACT3) / 3 (sem NPT no III Trimestre).
 */
export function calcOfficialMT3ExamClass(mt1: number, mt2: number, mac3: number): number {
  const s1 = Number.isFinite(mt1) ? mt1 : 0;
  const s2 = Number.isFinite(mt2) ? mt2 : 0;
  const s3 = Number.isFinite(mac3) ? mac3 : 0;
  if (s1 <= 0 && s2 <= 0 && s3 <= 0) return 0;
  return roundOfficialUnit((s1 + s2 + s3) / 3);
}

/**
 * Anexo III — Média Final da Disciplina (MFD) para Classes de Transição:
 * MFD = (MT1 + MT2 + MT3) / 3, arredondada à unidade mais próxima.
 */
export function calcOfficialMFD(
  mt1: number,
  mt2: number,
  mt3: number,
  activeTrimestres?: ('I' | 'II' | 'III')[]
): number {
  if (activeTrimestres && activeTrimestres.length > 0 && activeTrimestres.length < 3) {
    const vals: number[] = [];
    if (activeTrimestres.includes('I')) vals.push(Number(mt1) || 0);
    if (activeTrimestres.includes('II')) vals.push(Number(mt2) || 0);
    if (activeTrimestres.includes('III')) vals.push(Number(mt3) || 0);
    if (vals.length > 0) {
      const sum = vals.reduce((a, b) => a + b, 0);
      return roundOfficialUnit(sum / vals.length);
    }
  }
  return roundOfficialUnit(((Number(mt1) || 0) + (Number(mt2) || 0) + (Number(mt3) || 0)) / 3);
}

/**
 * Anexo III — Média Final de Exame na Disciplina (MFED) para Classes de Exame Nacional:
 * - 6.ª e 9.ª classes: MFED = 0,6 × MT3 + 0,4 × EN
 * - 12.ª classe:       MFED = 0,5 × MT3 + 0,5 × EN
 */
export function calcOfficialMFED(mt3: number, en: number, classe: string): number {
  const safeMt3 = Number.isFinite(mt3) ? mt3 : 0;
  const safeEn = Number.isFinite(en) ? en : 0;
  if (safeMt3 <= 0 && safeEn <= 0) return 0;
  if (isTwelfthGradeExamClass(classe)) {
    return roundOfficialUnit(0.5 * safeMt3 + 0.5 * safeEn);
  }
  return roundOfficialUnit(0.6 * safeMt3 + 0.4 * safeEn);
}

/**
 * Anexo III — Média dos Exames Combinados (MEC):
 * MEC = (NEE + NEO) / 2  ou  (NEO + NEP) / 2
 */
export function calcOfficialMEC(nota1: number, nota2: number): number {
  const s1 = Number.isFinite(nota1) ? nota1 : 0;
  const s2 = Number.isFinite(nota2) ? nota2 : 0;
  if (s1 <= 0 && s2 <= 0) return 0;
  return roundOfficialUnit((s1 + s2) / 2);
}

/**
 * Anexo III — MFD com Exame Combinado:
 * MAC(A) = (MACT1 + MACT2 + MACT3) / 3
 * MFD = 0,6 × MAC(A) + 0,4 × MEC
 */
export function calcOfficialMFDCombined(
  mac1: number,
  mac2: number,
  mac3: number,
  mec: number
): number {
  const macA = ((Number(mac1) || 0) + (Number(mac2) || 0) + (Number(mac3) || 0)) / 3;
  const safeMec = Number.isFinite(mec) ? mec : 0;
  return roundOfficialUnit(0.6 * macA + 0.4 * safeMec);
}

/**
 * Aplica resultados de Época Especial (Arts. 31.º, 32.º e 34.º) sobre a nota final da disciplina:
 * - Exame de Recurso / Extraordinário substituem a classificação anterior;
 * - Exame de Melhoria mantém sempre a classificação mais elevada (Art. 34.º n.º 5).
 */
export function applySpecialExamOverride(
  baseFinalScore: number,
  exams?: SpecialExamScores | null
): number {
  let effective = roundOfficialUnit(baseFinalScore);
  if (!exams) return effective;
  if (typeof exams.exameRecurso === 'number' && Number.isFinite(exams.exameRecurso) && exams.exameRecurso > 0) {
    effective = roundOfficialUnit(exams.exameRecurso);
  }
  if (
    typeof exams.exameExtraordinario === 'number' &&
    Number.isFinite(exams.exameExtraordinario) &&
    exams.exameExtraordinario > 0
  ) {
    effective = roundOfficialUnit(exams.exameExtraordinario);
  }
  if (
    typeof exams.exameMelhoria === 'number' &&
    Number.isFinite(exams.exameMelhoria) &&
    exams.exameMelhoria > 0
  ) {
    effective = Math.max(effective, roundOfficialUnit(exams.exameMelhoria));
  }
  return effective;
}

/**
 * Anexo I (Ensino Primário & Adultos Primário — 4 níveis, 1–10) e
 * Anexo II (Ensino Secundário — 5 níveis, 0–20).
 */
export function getOfficialQualitativeLabel(
  score: number,
  classe: string
): OfficialQualitativeLabel {
  const level = getDecretoCycleLevel(classe);
  const rounded = roundOfficialUnit(score);

  if (level === 'secundario_i_ciclo' || level === 'secundario_ii_ciclo') {
    if (rounded >= 17) return 'Excelente';
    if (rounded >= 14) return 'Bom';
    if (rounded >= 10) return 'Suficiente';
    if (rounded >= 6) return 'Insuficiente';
    return 'Mau';
  }

  // Pré-Escolar e Ensino Primário (Anexo I — escala oficial 1 a 10 valores: E 9–10, B 7–8, S 5–6, I 1–4)
  if (rounded >= 9) return 'Excelente';
  if (rounded >= 7) return 'Bom';
  if (rounded >= 5) return 'Suficiente';
  return 'Insuficiente';
}

export function getOfficialQualitativeSigla(
  score: number,
  classe: string
): 'E' | 'B' | 'S' | 'I' | 'M' {
  const label = getOfficialQualitativeLabel(score, classe);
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

/**
 * Art. 25.º, n.º 8 e 16 — Limite máximo de faltas injustificadas por trimestre no Secundário:
 * - 1 tempo lectivo semanal -> 3 faltas injustificadas
 * - 2 tempos lectivos semanais -> 4 faltas injustificadas
 * - >2 tempos lectivos semanais -> 5 faltas injustificadas
 */
export function getMaxUnjustifiedAbsencesPerTrimester(weeklyPeriods: number = 3): number {
  if (weeklyPeriods <= 1) return 3;
  if (weeklyPeriods === 2) return 4;
  return 5;
}

/**
 * Helper para normalizar nome de disciplina para regras de combinação proibida (LP + Mat / Específica).
 */
function normalizeSubjectName(name: string = ''): string {
  return String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function isLinguaPortuguesa(subject: string): boolean {
  const n = normalizeSubjectName(subject);
  return n.includes('lingua portuguesa') || n === 'portugues';
}

function isMatematica(subject: string): boolean {
  const n = normalizeSubjectName(subject);
  return n.includes('matematica');
}

function isCoreSpecificSubjectIICiclo(subject: string): boolean {
  const n = normalizeSubjectName(subject);
  return (
    n.includes('matematica') ||
    n.includes('fisica') ||
    n.includes('quimica') ||
    n.includes('biologia') ||
    n.includes('informatica') ||
    n.includes('geografia') ||
    n.includes('historia')
  );
}

/**
 * Avalia oficialmente a situação final de um aluno conforme Arts. 19.º, 21.º, 25.º e 30.º–34.º
 * do Decreto Executivo n.º 424/25.
 */
export function evaluateStudentDecretoOutcome(params: {
  classe: string;
  subjectScores: Array<{
    subject: string;
    finalScore: number;
    unjustifiedAbsencesInTrimester?: number;
    weeklyPeriods?: number;
  }>;
  attendancePercent?: number;
}): StudentOutcomeEvaluation {
  const safeParams = params ?? ({ classe: '', subjectScores: [] } as typeof params);
  const classe = String(safeParams.classe ?? '');
  const subjectScores = Array.isArray(safeParams.subjectScores) ? safeParams.subjectScores : [];
  const attendancePercent = safeParams.attendancePercent;
  const level = getDecretoCycleLevel(classe);
  const normC = normClassText(classe);

  // Art. 19.º — Educação Pré-Escolar: sem retenção (progride sempre)
  if (level === 'pre_escolar') {
    return {
      status: 'Transita',
      isNegativeHighlight: false,
      isPassing: true,
      negativeSubjects: [],
      isEligibleForRecurso: false,
      recursoSubjects: [],
      isEligibleForExtraordinario: false,
      extraordinarioSubjects: [],
      isEligibleForMelhoria: false,
      melhoriaSubjects: [],
      reason: 'Art. 19.º: Educação Pré-Escolar tem avaliação exclusivamente formativa, sem retenção.',
    };
  }

  const evaluated = subjectScores.filter((s) => s && Number.isFinite(s.finalScore) && s.finalScore > 0);
  if (evaluated.length === 0) {
    return {
      status: 'Em Avaliação',
      isNegativeHighlight: false,
      isPassing: true,
      negativeSubjects: [],
      isEligibleForRecurso: false,
      recursoSubjects: [],
      isEligibleForExtraordinario: false,
      extraordinarioSubjects: [],
      isEligibleForMelhoria: false,
      melhoriaSubjects: [],
      reason: 'Sem classificações lançadas.',
    };
  }

  const isPrimary = level === 'primario_ciclo_1_2' || level === 'primario_ciclo_3';
  const minPass = isPrimary ? 5 : 10;

  // 1. Verificar exclusão por faltas
  if (isPrimary) {
    // Art. 21.º, n.º 2 b) — Primário: frequência inferior a 2/3 das aulas (66,7%)
    if (typeof attendancePercent === 'number' && attendancePercent > 0 && attendancePercent < 66.67) {
      return {
        status: 'Excluído por Faltas',
        isNegativeHighlight: true,
        isPassing: false,
        negativeSubjects: evaluated
          .filter((s) => roundOfficialUnit(s.finalScore) < minPass)
          .map((s) => ({ subject: s.subject, score: roundOfficialUnit(s.finalScore) })),
        isEligibleForRecurso: false,
        recursoSubjects: [],
        isEligibleForExtraordinario: false,
        extraordinarioSubjects: [],
        isEligibleForMelhoria: false,
        melhoriaSubjects: [],
        reason: 'Art. 21.º, n.º 2 b): Frequência inferior a 2/3 das aulas previstas.',
      };
    }
  } else {
    // Art. 25.º, n.º 8 e 16 — Secundário: 3/4/5 faltas injustificadas por trimestre
    const excludedByAbsence = evaluated.find((s) => {
      if (typeof s.unjustifiedAbsencesInTrimester !== 'number') return false;
      const limit = getMaxUnjustifiedAbsencesPerTrimester(s.weeklyPeriods ?? 3);
      return s.unjustifiedAbsencesInTrimester >= limit;
    });
    if (excludedByAbsence) {
      return {
        status: 'Excluído por Faltas',
        isNegativeHighlight: true,
        isPassing: false,
        negativeSubjects: evaluated
          .filter((s) => roundOfficialUnit(s.finalScore) < minPass)
          .map((s) => ({ subject: s.subject, score: roundOfficialUnit(s.finalScore) })),
        isEligibleForRecurso: false,
        recursoSubjects: [],
        isEligibleForExtraordinario: false,
        extraordinarioSubjects: [],
        isEligibleForMelhoria: false,
        melhoriaSubjects: [],
        reason: `Art. 25.º: Ultrapassado o limite de faltas injustificadas em ${excludedByAbsence.subject}.`,
      };
    }
  }

  const roundedList = evaluated.map((s) => ({
    subject: s.subject,
    score: roundOfficialUnit(s.finalScore),
  }));
  const negatives = roundedList.filter((s) => s.score < minPass);

  // Melhoria de Nota (Art. 34.º): Primário até 3 disciplinas (5–8/9), Secundário até 5 disciplinas (10–16)
  const melhoriaCandidates = isPrimary
    ? roundedList.filter((s) => s.score >= 5 && s.score <= 8).slice(0, 3).map((s) => s.subject)
    : roundedList.filter((s) => s.score >= 10 && s.score <= 16).slice(0, 5).map((s) => s.subject);

  // Aprovação plena em todas as disciplinas
  if (negatives.length === 0) {
    return {
      status: 'Transita',
      isNegativeHighlight: false,
      isPassing: true,
      negativeSubjects: [],
      isEligibleForRecurso: false,
      recursoSubjects: [],
      isEligibleForExtraordinario: false,
      extraordinarioSubjects: [],
      isEligibleForMelhoria: melhoriaCandidates.length > 0,
      melhoriaSubjects: melhoriaCandidates,
      reason: `Aprovado em todas as disciplinas (≥ ${minPass} valores).`,
    };
  }

  // ENSINO PRIMÁRIO (1.ª–6.ª) — Art. 21.º e Art. 31.º n.º 1 a)
  if (isPrimary) {
    const isSixth = /(^|\s)6(ª|a|\b)/.test(normC);
    if (isSixth) {
      const hasLP = negatives.some((n) => isLinguaPortuguesa(n.subject));
      const hasMat = negatives.some((n) => isMatematica(n.subject));
      const allInRange34 = negatives.every((n) => n.score >= 3 && n.score <= 4);
      if (negatives.length <= 2 && allInRange34 && !(hasLP && hasMat)) {
        return {
          status: 'Admitido a Recurso',
          isNegativeHighlight: false,
          isPassing: false,
          negativeSubjects: negatives,
          isEligibleForRecurso: true,
          recursoSubjects: negatives.map((n) => n.subject),
          isEligibleForExtraordinario: false,
          extraordinarioSubjects: [],
          isEligibleForMelhoria: false,
          melhoriaSubjects: [],
          reason: 'Art. 31.º, n.º 1 a): Admitido a Exame de Recurso (até 2 negativas entre 3 e 4, não sendo LP e Matemática em simultâneo).',
        };
      }
    }

    return {
      status: 'Retido',
      isNegativeHighlight: true,
      isPassing: false,
      negativeSubjects: negatives,
      isEligibleForRecurso: false,
      recursoSubjects: [],
      isEligibleForExtraordinario: false,
      extraordinarioSubjects: [],
      isEligibleForMelhoria: false,
      melhoriaSubjects: [],
      reason: 'Art. 21.º: Retido no Ensino Primário por classificação inferior a 5 valores (Insuficiente).',
    };
  }

  // ENSINO SECUNDÁRIO (7.ª–12.ª) — Art. 25.º e Arts. 31.º–32.º
  const isNinth = /(^|\s)9(ª|a|\b)/.test(normC);
  const isTwelfth = /(^|\s)(12|13)(ª|a|\b)/.test(normC);
  const isSeventhOrEighth = /(^|\s)(7|8)(ª|a|\b)/.test(normC);
  const isTenthOrEleventh = /(^|\s)(10|11)(ª|a|\b)/.test(normC);

  const hasLP = negatives.some((n) => isLinguaPortuguesa(n.subject));
  const hasMat = negatives.some((n) => isMatematica(n.subject));
  const hasCoreSpecific = negatives.some((n) => isCoreSpecificSubjectIICiclo(n.subject));

  // Classes de Exame Terminal: 9.ª e 12.ª (Art. 25.º + Art. 31.º n.º 1 b–c)
  if (isNinth || isTwelfth) {
    const allInRange69 = negatives.every((n) => n.score >= 6 && n.score <= 9);
    const blockedCombo = isNinth
      ? hasLP && hasMat
      : (hasLP || hasMat) && negatives.some((n) => !isLinguaPortuguesa(n.subject) && isCoreSpecificSubjectIICiclo(n.subject));

    if (negatives.length <= 3 && allInRange69 && !blockedCombo) {
      return {
        status: 'Admitido a Recurso',
        isNegativeHighlight: false,
        isPassing: false,
        negativeSubjects: negatives,
        isEligibleForRecurso: true,
        recursoSubjects: negatives.map((n) => n.subject),
        isEligibleForExtraordinario: false,
        extraordinarioSubjects: [],
        isEligibleForMelhoria: false,
        melhoriaSubjects: [],
        reason: `Art. 31.º: Admitido a Exame de Recurso (${negatives.length} disciplina(s) entre 6 e 9 valores).`,
      };
    }

    return {
      status: 'Não Transita',
      isNegativeHighlight: true,
      isPassing: false,
      negativeSubjects: negatives,
      isEligibleForRecurso: false,
      recursoSubjects: [],
      isEligibleForExtraordinario: false,
      extraordinarioSubjects: [],
      isEligibleForMelhoria: false,
      melhoriaSubjects: [],
      reason: 'Art. 25.º: Não transita na classe terminal por incumprimento dos critérios de aprovação/recurso.',
    };
  }

  // Classes de Transição Secundário: 7.ª, 8.ª, 10.ª e 11.ª (Art. 25.º n.º 1–4 e 9–12)
  if (isSeventhOrEighth || isTenthOrEleventh) {
    const allInRange79 = negatives.every((n) => n.score >= 7 && n.score <= 9);
    const blockedCombo = isSeventhOrEighth
      ? hasLP && hasMat
      : hasLP && hasCoreSpecific;

    if (negatives.length <= 2 && allInRange79 && !blockedCombo) {
      return {
        status: 'Transita Condicionalmente',
        isNegativeHighlight: false,
        isPassing: true,
        negativeSubjects: negatives,
        isEligibleForRecurso: false,
        recursoSubjects: [],
        isEligibleForExtraordinario: true,
        extraordinarioSubjects: negatives.map((n) => n.subject),
        isEligibleForMelhoria: melhoriaCandidates.length > 0,
        melhoriaSubjects: melhoriaCandidates,
        reason: `Art. 25.º: Transita com ${negatives.length} disciplina(s) pendente(s) (7–9 valores) sujeita(s) a Exame Extraordinário.`,
      };
    }
  }

  return {
    status: 'Não Transita',
    isNegativeHighlight: true,
    isPassing: false,
    negativeSubjects: negatives,
    isEligibleForRecurso: false,
    recursoSubjects: [],
    isEligibleForExtraordinario: false,
    extraordinarioSubjects: [],
    isEligibleForMelhoria: false,
    melhoriaSubjects: [],
    reason: 'Art. 25.º: Não transita por exceder o limite regulamentar de classificações negativas.',
  };
}

/**
 * Art. 35.º, n.º 2 — Determina se uma menção/observação textual na pauta electrónica
 * deve ser obrigatoriamente destacada a vermelho e negrito.
 */
export function isArt35NegativeMention(label: string = ''): boolean {
  const norm = String(label || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  return (
    norm.includes('nao transita') ||
    norm.includes('retido') ||
    norm.includes('reprovado') ||
    norm.includes('excluido') ||
    norm.includes('negativa') ||
    norm.includes('insuficiente') ||
    norm === 'mau' ||
    norm.includes('nao satisfatorio') ||
    norm.includes('faltas injustificadas')
  );
}

/**
 * Arts. 20.º, 23.º e 26.º — Identifica o documento oficial de comunicação de resultados ao encarregado.
 */
export function getOfficialReportMetadata(classe: string = ''): OfficialReportMetadata {
  const level = getDecretoCycleLevel(classe);
  if (level === 'pre_escolar') {
    return {
      code: 'RDEC',
      title: 'RELATÓRIO DE DESEMPENHO ESCOLAR DA CRIANÇA (RDEC)',
      shortTitle: 'Emitir RDEC (PDF)',
      legalBasis: 'Art. 20.º · Decreto Executivo n.º 424/25',
    };
  }
  if (level === 'primario_ciclo_1_2' || level === 'primario_ciclo_3') {
    return {
      code: 'RDEA',
      title: 'RELATÓRIO DE DESEMPENHO ESCOLAR DO ALUNO (RDEA)',
      shortTitle: 'Emitir RDEA (PDF)',
      legalBasis: 'Art. 23.º · Decreto Executivo n.º 424/25',
    };
  }
  return {
    code: 'RELATORIO',
    title: 'RELATÓRIO DE AVALIAÇÃO DO ALUNO',
    shortTitle: 'Relatório de Avaliação (PDF)',
    legalBasis: 'Art. 26.º · Decreto Executivo n.º 424/25',
  };
}

/**
 * Art. 29.º — Modalidade de Educação Especial e Albinismo:
 * Gera automaticamente as adaptações de avaliação previstas no regulamento.
 */
export function getSpecialEvaluationAccommodations(student?: {
  albinismo?: boolean;
  temNecessidadesEspeciais?: boolean;
  isEnsinoEspecial?: boolean;
  tiposDeficiencia?: string[];
} | null): string[] {
  const list: string[] = [];
  if (!student || typeof student !== 'object') return list;
  if (student.albinismo) {
    list.push(
      'Enunciados de provas impressos em caracteres ampliados e negrito (mín. 16pt) sobre papel de baixo brilho/contraste adequado.'
    );
    list.push(
      'Posicionamento prioritário na primeira fila afastado de incidência solar directa e concessão de tempo suplementar de realização.'
    );
  }
  if (student.temNecessidadesEspeciais || student.isEnsinoEspecial) {
    const safeTipos = Array.isArray(student.tiposDeficiencia) ? student.tiposDeficiencia : [];
    const tipos = safeTipos.map((t) => String(t ?? '')).join(', ').toLowerCase();
    if (tipos.includes('visual') || tipos.includes('ceg')) {
      list.push('Disponibilização de prova em Braille, caracteres ampliados ou leitura guiada por docente de apoio.');
    }
    if (tipos.includes('auditiv') || tipos.includes('surd')) {
      list.push('Acompanhamento de intérprete de Língua Gestual Angolana e instruções escritas claras.');
    }
    if (tipos.includes('motor') || tipos.includes('fisic')) {
      list.push('Sala acessível no piso térreo, mobiliário adaptado e possibilidade de resposta oral ou assistida.');
    }
    if (list.length === 0 || tipos.includes('intelect') || tipos.includes('autis') || tipos.includes('aprendiz')) {
      list.push(
        'Avaliação diferenciada com tempo suplementar, enunciação simplificada e acompanhamento pedagógico individualizado (Art. 29.º).'
      );
    }
  }
  return list;
}
