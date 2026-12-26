/**
 * Calendário Escolar Oficial da República de Angola — Ministério da Educação (MED)
 * Ano Lectivo 2026/2027
 *
 * Estrutura oficial:
 * - Abertura do Ano Escolar: 31 de Agosto de 2026
 * - Início das Aulas: 1 de Setembro de 2026
 * - I Trimestre: 1 de Setembro a 31 de Dezembro de 2026 (16 semanas lectivas)
 * - II Trimestre: 4 de Janeiro a 23 de Abril de 2027 (13 semanas lectivas)
 * - III Trimestre: 26 de Abril a Junho / Julho de 2027 (10 semanas lectivas)
 *   • Classes de transição (Iniciação, 1.ª–5.ª, 7.ª, 8.ª, 10.ª e 11.ª): encerram em Junho
 *   • Classes de exame (6.ª, 9.ª e 12.ª): exames até Julho (encerramento geral a 30/07/2027)
 */

export const ACADEMIC_YEAR_CURRENT = '2026/2027';

export interface AcademicTrimester {
  id: '1' | '2' | '3';
  label: string;
  shortLabel: string;
  startDate: string;
  endDate: string;
  weeks: number;
  note?: string;
}

export const ACADEMIC_TRIMESTERS_2026_2027: AcademicTrimester[] = [
  {
    id: '1',
    label: '1º Trimestre',
    shortLabel: 'I Trim 26/27',
    startDate: '2026-09-01',
    endDate: '2026-12-31',
    weeks: 16,
  },
  {
    id: '2',
    label: '2º Trimestre',
    shortLabel: 'II Trim 26/27',
    startDate: '2027-01-04',
    endDate: '2027-04-23',
    weeks: 13,
  },
  {
    id: '3',
    label: '3º Trimestre',
    shortLabel: 'III Trim 26/27',
    startDate: '2027-04-26',
    endDate: '2027-07-30',
    weeks: 10,
    note: 'Junho (transição) · Julho (exames: 6.ª, 9.ª e 12.ª)',
  },
];

export const ACADEMIC_MONTHS_SHORT = [
  'Set',
  'Out',
  'Nov',
  'Dez',
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
] as const;

export const EXAM_CLASSES_ANGOLA = new Set(['6', '9', '12']);

export function isExamClassAngola(classe?: string | null): boolean {
  if (!classe) return false;
  const match = String(classe).match(/\b(6|9|12)\b/);
  return Boolean(match && EXAM_CLASSES_ANGOLA.has(match[1]));
}

export function getClassEndMonthLabel(classe?: string | null): 'Junho' | 'Julho' {
  return isExamClassAngola(classe) ? 'Julho' : 'Junho';
}

export const ACADEMIC_CALENDAR_SUMMARY_SHORT =
  'Set–Jun (transição) · Set–Jul (exames: 6.ª, 9.ª e 12.ª)';
