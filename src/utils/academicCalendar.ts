import type { AdminSchool, AdminStudent, AdminTeacher } from '../types';
import { getStoredMiniPautas, type TeacherMiniPautaRecord } from './miniPautaStorage';
import { getStoredStudentAttendance } from './attendanceStorage';
import {
  areSameCanonicalSchool,
  doesStudentBelongToSchool,
  doesTeacherBelongToSchool,
} from './schoolMatcher';
import { canonicalDisplayClass, normalizeClassLabel } from './statisticsFilter';

export interface AcademicTrimesterInfo {
  id: 'I' | 'II' | 'III';
  label: string;
  shortLabel: string;
  monthsRange: string;
  startMonthIndex: number; // 1..12
  endMonthIndex: number;   // 1..12
}

export interface AcademicCalendarSchedule {
  academicYear: string;
  startMonth: string;
  endMonth: string;
  periodSummary: string;
  isExamTerminalClass: boolean;
  trimestres: AcademicTrimesterInfo[];
  months: { key: string; shortLabel: string; monthIndex: number }[];
}

const TRANSITION_MONTHS = [
  { key: '09', shortLabel: 'Set', monthIndex: 9 },
  { key: '10', shortLabel: 'Out', monthIndex: 10 },
  { key: '11', shortLabel: 'Nov', monthIndex: 11 },
  { key: '12', shortLabel: 'Dez', monthIndex: 12 },
  { key: '01', shortLabel: 'Jan', monthIndex: 1 },
  { key: '02', shortLabel: 'Fev', monthIndex: 2 },
  { key: '03', shortLabel: 'Mar', monthIndex: 3 },
  { key: '04', shortLabel: 'Abr', monthIndex: 4 },
  { key: '05', shortLabel: 'Mai', monthIndex: 5 },
  { key: '06', shortLabel: 'Jun', monthIndex: 6 },
];

const EXAM_TERMINAL_MONTHS = [
  ...TRANSITION_MONTHS,
  { key: '07', shortLabel: 'Jul', monthIndex: 7 },
];

/**
 * Ano Lectivo corrente em conformidade com o calendário oficial do MED Angola (Setembro → Junho/Julho).
 * De Setembro a Dezembro de YYYY → "YYYY/(YYYY+1)".
 * De Janeiro a Agosto de YYYY → "(YYYY-1)/YYYY".
 */
export function getActiveAcademicYear(refDate: Date = new Date()): string {
  const year = refDate.getFullYear();
  const month = refDate.getMonth() + 1; // 1..12
  if (month >= 9) {
    return `${year}/${year + 1}`;
  }
  return `${year - 1}/${year}`;
}

/**
 * Anos lectivos reais disponíveis no sistema (sem dados históricos simulados de 2022–2025).
 */
export function getAvailableAcademicYears(): string[] {
  return [getActiveAcademicYear()];
}

/**
 * Em Angola (MED), as classes de exame nacional e transição terminal (6.ª, 9.ª, 12.ª e 13.ª)
 * encerram o 3.º trimestre / exames até 31 de Julho; as demais classes de transição encerram em Junho.
 */
export function isExamOrTerminalCalendarClass(classe?: string): boolean {
  const norm = String(classe || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (!norm || norm === 'all') return true; // Visão agregada da rede inclui Junho/Julho
  return /(^|\s)(6|9|12|13)(ª|a|\b)/.test(norm) || norm.includes('modulo 3');
}

export function getAcademicCalendarSchedule(
  classe?: string,
  academicYear: string = getActiveAcademicYear()
): AcademicCalendarSchedule {
  const isExamTerminal = isExamOrTerminalCalendarClass(classe);
  const specificClass = Boolean(classe && classe !== 'all');
  const endMonth = specificClass
    ? isExamTerminal
      ? '31 de Julho'
      : 'Junho'
    : 'Junho / Julho';

  const t3EndLabel = specificClass && !isExamTerminal ? 'Jun' : 'Jul';

  return {
    academicYear,
    startMonth: 'Setembro',
    endMonth,
    periodSummary: `Setembro a ${endMonth}`,
    isExamTerminalClass: isExamTerminal,
    trimestres: [
      {
        id: 'I',
        label: '1.º Trimestre',
        shortLabel: '1.º Trim.',
        monthsRange: 'Set–Dez',
        startMonthIndex: 9,
        endMonthIndex: 12,
      },
      {
        id: 'II',
        label: '2.º Trimestre',
        shortLabel: '2.º Trim.',
        monthsRange: 'Jan–Mar',
        startMonthIndex: 1,
        endMonthIndex: 3,
      },
      {
        id: 'III',
        label: '3.º Trimestre',
        shortLabel: '3.º Trim.',
        monthsRange: `Abr–${t3EndLabel}`,
        startMonthIndex: 4,
        endMonthIndex: isExamTerminal ? 7 : 6,
      },
    ],
    months: isExamTerminal ? EXAM_TERMINAL_MONTHS : TRANSITION_MONTHS,
  };
}

export interface RealTrimesterPerformanceSummary {
  trim1: { aprovacao: number; reprovacao: number; evaluated: number; distincao: number; regular: number; recuperacao: number };
  trim2: { aprovacao: number; reprovacao: number; evaluated: number; distincao: number; regular: number; recuperacao: number };
  trim3: { aprovacao: number; reprovacao: number; evaluated: number; distincao: number; regular: number; recuperacao: number };
  hasAnyMiniPautas: boolean;
}

function getPassingThresholdForRecord(classe: string): { passing: number; honor: number } {
  const norm = normalizeClassLabel(classe);
  const isSecondary =
    /(^|\s)(7|8|9|10|11|12|13)(a|\b)/.test(norm) ||
    norm.includes('ciclo') ||
    norm.includes('modulo');
  return isSecondary ? { passing: 10, honor: 14 } : { passing: 5, honor: 8 };
}

/**
 * Calcula taxas reais de aproveitamento por trimestre directamente das mini-pautas lançadas.
 * Nunca fabrica percentagens sintéticas com multiplicadores (ex.: * 0.94 / * 0.98).
 */
export function computeRealTrimesterPerformanceFromMiniPautas(options: {
  schools?: AdminSchool[];
  allSchools?: AdminSchool[];
  gradeClass?: string;
  turma?: string;
  allowedStudentIds?: Set<string>;
}): RealTrimesterPerformanceSummary {
  const records: TeacherMiniPautaRecord[] = getStoredMiniPautas();
  const filterSchools = options.schools || [];
  const allSchools = options.allSchools || filterSchools;
  const fClassNorm =
    options.gradeClass && options.gradeClass !== 'all'
      ? normalizeClassLabel(options.gradeClass)
      : '';
  const fTurmaNorm =
    options.turma && options.turma !== 'all' ? options.turma.trim().toLowerCase() : '';

  const buckets = {
    t1: { total: 0, pass: 0, distincao: 0, regular: 0, recuperacao: 0 },
    t2: { total: 0, pass: 0, distincao: 0, regular: 0, recuperacao: 0 },
    t3: { total: 0, pass: 0, distincao: 0, regular: 0, recuperacao: 0 },
  };

  let matchingRecords = 0;

  records.forEach((rec) => {
    if (!rec || !Array.isArray(rec.rows) || rec.rows.length === 0) return;

    if (filterSchools.length > 0 && allSchools.length > 0) {
      const belongs = filterSchools.some((sc) =>
        areSameCanonicalSchool(sc, { name: rec.schoolName })
      );
      if (!belongs) return;
    }

    if (fClassNorm) {
      const recClass = normalizeClassLabel(canonicalDisplayClass(rec.classe));
      if (!recClass || (recClass !== fClassNorm && !recClass.includes(fClassNorm))) return;
    }

    if (fTurmaNorm) {
      const recTurma = String(rec.turma || '').trim().toLowerCase();
      if (recTurma !== fTurmaNorm) return;
    }

    matchingRecords++;
    const { passing, honor } = getPassingThresholdForRecord(rec.classe);

    rec.rows.forEach((row) => {
      if (options.allowedStudentIds && options.allowedStudentIds.size > 0) {
        if (!options.allowedStudentIds.has(row.studentId)) return;
      }

      (['t1', 't2', 't3'] as const).forEach((tKey) => {
        const trim = row[tKey];
        const mt = Number(trim?.mt ?? 0);
        const mac = Number(trim?.mac ?? 0);
        const npt = Number(trim?.npt ?? trim?.nt ?? 0);
        const hasScore = mt > 0 || mac > 0 || npt > 0;
        if (!hasScore) return;

        const score = mt > 0 ? mt : (mac + npt) / 2;
        buckets[tKey].total++;
        if (score >= passing) {
          buckets[tKey].pass++;
          if (score >= honor) buckets[tKey].distincao++;
          else buckets[tKey].regular++;
        } else {
          buckets[tKey].recuperacao++;
        }
      });
    });
  });

  const finalize = (b: typeof buckets.t1) => {
    if (b.total === 0) {
      return { aprovacao: 0, reprovacao: 0, evaluated: 0, distincao: 0, regular: 0, recuperacao: 0 };
    }
    const aprovacao = Math.round((b.pass / b.total) * 100);
    return {
      aprovacao,
      reprovacao: Math.max(0, 100 - aprovacao),
      evaluated: b.total,
      distincao: b.distincao,
      regular: b.regular,
      recuperacao: b.recuperacao,
    };
  };

  return {
    trim1: finalize(buckets.t1),
    trim2: finalize(buckets.t2),
    trim3: finalize(buckets.t3),
    hasAnyMiniPautas: matchingRecords > 0 && (buckets.t1.total > 0 || buckets.t2.total > 0 || buckets.t3.total > 0),
  };
}

export interface RealAttendancePoint {
  year: string;
  presencial: number;
  ead: number;
  totalPresentes: number;
  totalFaltas: number;
  detalhe: string;
}

/**
 * Constrói série real de assiduidade exclusivamente sobre o calendário lectivo corrente (Setembro → Junho/Julho),
 * lendo os registos efectivos de chamadas sem fabricar histórico de 2021–2025.
 */
export function computeRealMonthlyAttendanceSeries(options: {
  students: AdminStudent[];
  classe?: string;
}): RealAttendancePoint[] {
  const schedule = getAcademicCalendarSchedule(options.classe);
  const allAttendance = getStoredStudentAttendance();
  const studentIdSet = new Set(options.students.map((s) => s.id));

  const scopedRecords =
    studentIdSet.size > 0
      ? allAttendance.filter((r) => studentIdSet.has(r.studentId))
      : allAttendance;

  return schedule.months.map((m) => {
    const monthRecords = scopedRecords.filter((r) => {
      if (!r.date) return false;
      const parts = r.date.split('-');
      if (parts.length < 2) return false;
      return Number(parts[1]) === m.monthIndex;
    });

    if (monthRecords.length === 0) {
      return {
        year: m.shortLabel,
        presencial: 0,
        ead: 0,
        totalPresentes: 0,
        totalFaltas: 0,
        detalhe: 'Sem chamadas registadas neste mês',
      };
    }

    const presentes = monthRecords.filter((r) => r.status === 'presente').length;
    const faltas = monthRecords.length - presentes;
    const pct = Math.round((presentes / monthRecords.length) * 100);

    return {
      year: m.shortLabel,
      presencial: pct,
      ead: 0,
      totalPresentes: presentes,
      totalFaltas: faltas,
      detalhe: `${presentes} presenças em ${monthRecords.length} registos`,
    };
  });
}

export function computeRealCurrentYearAttendancePoint(options: {
  averageRate: number;
  totalStudents: number;
  academicYear?: string;
}): RealAttendancePoint[] {
  const yearLabel = options.academicYear || getActiveAcademicYear();
  const rate = options.totalStudents > 0 ? Math.round(options.averageRate) : 0;
  const presentes = Math.round((rate / 100) * options.totalStudents);
  const faltas = Math.max(0, options.totalStudents - presentes);

  return [
    {
      year: yearLabel,
      presencial: rate,
      ead: 0,
      totalPresentes: presentes,
      totalFaltas: faltas,
      detalhe:
        options.totalStudents > 0
          ? `${rate}% presença média (${options.totalStudents} alunos)`
          : 'Sem registos de frequência',
    },
  ];
}

export function filterRecordsBySchoolAndScope(
  students: AdminStudent[],
  teachers: AdminTeacher[],
  schools: AdminSchool[],
  allSchools: AdminSchool[]
) {
  return {
    students: students.filter((st) =>
      schools.some((sc) => doesStudentBelongToSchool(st as any, sc, allSchools))
    ),
    teachers: teachers.filter((tc) =>
      schools.some((sc) => doesTeacherBelongToSchool(tc as any, sc, allSchools))
    ),
  };
}
