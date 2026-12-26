import type {
  AdminSchool,
  AdminTeacher,
  AdminStudent,
  AdminDirector,
} from '../types';

// Arranque instantâneo com zero importação estática de canonicalNetworkSeed (~1 MB).
// Estes arrays servem apenas como fallback em memória caso um consumidor síncrono
// consulte antes da hidratação do Supabase ou após hydrateAdminDataSeed().
export const initialAdminSchools: AdminSchool[] = [];
export const initialAdminTeachers: AdminTeacher[] = [];
export const initialAdminStudents: AdminStudent[] = [];
export const initialAdminDirectors: AdminDirector[] = [];

let adminDataSeedHydrated = false;

export function hydrateAdminDataSeed(seed: {
  CANONICAL_SCHOOLS?: unknown[];
  CANONICAL_TEACHERS?: unknown[];
  CANONICAL_STUDENTS?: unknown[];
  CANONICAL_DIRECTORS?: unknown[];
}): void {
  if (adminDataSeedHydrated) return;
  adminDataSeedHydrated = true;
  if (Array.isArray(seed.CANONICAL_SCHOOLS) && initialAdminSchools.length === 0) {
    initialAdminSchools.push(...(seed.CANONICAL_SCHOOLS as AdminSchool[]));
  }
  if (Array.isArray(seed.CANONICAL_TEACHERS) && initialAdminTeachers.length === 0) {
    initialAdminTeachers.push(...(seed.CANONICAL_TEACHERS as AdminTeacher[]));
  }
  if (Array.isArray(seed.CANONICAL_STUDENTS) && initialAdminStudents.length === 0) {
    initialAdminStudents.push(...(seed.CANONICAL_STUDENTS as AdminStudent[]));
  }
  if (Array.isArray(seed.CANONICAL_DIRECTORS) && initialAdminDirectors.length === 0) {
    initialAdminDirectors.push(...(seed.CANONICAL_DIRECTORS as AdminDirector[]));
  }
}

export async function ensureAdminDataSeedLoaded(): Promise<void> {
  if (adminDataSeedHydrated) return;
  const { loadCanonicalNetworkSeed } = await import('../utils/canonicalSeedLoader');
  const seed = await loadCanonicalNetworkSeed();
  hydrateAdminDataSeed(seed);
}

// Real Active Period Performance (no simulated historical years 2022–2025)
export const historicalSchoolPerformance = [
  { period: '2026/2027', aprovacao: 0, reprovacao: 0 },
];

// Real Active Period Attendance (no simulated historical years 2022–2025)
export const historicalAttendanceTrends = [
  { year: '2026/2027', presencial: 0, ead: 0 },
];

// Calculation helper for real dynamic admin statistics
export interface ComputedAdminStats {
  totalSchools: number;
  totalTeachers: number;
  totalStudents: number;
  overallPerformanceRate: number;
  lowPerformanceSchoolsCount: number;
  lowPerformanceSchoolsPercentage: number;
  totalStudentsWithDocs: number;
  totalStudentsWithoutDocs: number;
  studentsDocRate: number;
  averageAttendanceRate: number;
  femaleStudentsCount: number;
  maleStudentsCount: number;
  femaleWithoutDocs: number;
  maleWithoutDocs: number;
  femaleWithDocs: number;
  maleWithDocs: number;
}

export function computeAdminStats(
  schools: AdminSchool[] = initialAdminSchools,
  students: AdminStudent[] = initialAdminStudents
): ComputedAdminStats {
  const totalSchools = schools.length;
  const totalTeachers = schools.reduce((acc, s) => acc + (s.teachersCount || 0), 0);
  const totalStudentsWithDocs = schools.reduce((acc, s) => acc + (s.studentsWithDocs || 0), 0);
  const totalStudentsWithoutDocs = schools.reduce((acc, s) => acc + (s.studentsWithoutDocs || 0), 0);
  const totalStudents = totalStudentsWithDocs + totalStudentsWithoutDocs;

  // Performance
  const sumPerformance = schools.reduce((acc, s) => acc + (s.performanceRate || 0), 0);
  const overallPerformanceRate = totalSchools > 0 ? Math.round(sumPerformance / totalSchools) : 0;

  // Escolas com menor desempenho (performance < 70%)
  const lowPerfSchools = schools.filter((s) => (s.performanceRate || 0) < 70);
  const lowPerformanceSchoolsCount = lowPerfSchools.length;
  const lowPerformanceSchoolsPercentage = totalSchools > 0
    ? Math.round((lowPerformanceSchoolsCount / totalSchools) * 100)
    : 0;

  // Average attendance
  const sumAttendance = schools.reduce((acc, s) => acc + (s.attendanceRate || 0), 0);
  const averageAttendanceRate = totalSchools > 0
    ? Number((sumAttendance / totalSchools).toFixed(1))
    : 0;

  const studentsDocRate = totalStudents > 0
    ? Number(((totalStudentsWithDocs / totalStudents) * 100).toFixed(1))
    : 0;

  const femaleSampleCount = students.filter((s) => s.gender === 'F').length;
  const maleSampleCount = students.filter((s) => s.gender === 'M').length;
  const totalSample = femaleSampleCount + maleSampleCount;
  const femaleRatio = totalSample > 0 ? femaleSampleCount / totalSample : 0;

  const femaleStudentsCount = Math.round(totalStudents * femaleRatio);
  const maleStudentsCount = totalStudents - femaleStudentsCount;

  // Documents by gender
  const femaleWithDocs = Math.round(totalStudentsWithDocs * femaleRatio);
  const maleWithDocs = totalStudentsWithDocs - femaleWithDocs;

  const femaleWithoutDocs = Math.round(totalStudentsWithoutDocs * femaleRatio);
  const maleWithoutDocs = totalStudentsWithoutDocs - femaleWithoutDocs;

  return {
    totalSchools,
    totalTeachers,
    totalStudents,
    overallPerformanceRate,
    lowPerformanceSchoolsCount,
    lowPerformanceSchoolsPercentage,
    totalStudentsWithDocs,
    totalStudentsWithoutDocs,
    studentsDocRate,
    averageAttendanceRate,
    femaleStudentsCount,
    maleStudentsCount,
    femaleWithoutDocs,
    maleWithoutDocs,
    femaleWithDocs,
    maleWithDocs,
  };
}
