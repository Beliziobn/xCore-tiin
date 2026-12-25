import React, { useState, useMemo, useEffect, Suspense } from 'react';
import { Hero } from '../../Hero';
import { PaginationControls } from '../../PaginationControls';
import type { AdminSchool, AdminTeacher, AdminStudent, AdminDirector } from '../../../types';
import type { DashboardStats } from '../../../utils/firestoreSync';
import type { StudentProfile } from '../../../data/teacherData';
import {
  historicalSchoolPerformance,
  historicalAttendanceTrends,
} from '../../../data/adminData';
import { StatCardItem } from '../../StatCardItem';
import { AttendanceAreaChart } from '../../charts/AttendanceAreaChart';
import {
  RadialPetalChart,
  CapsulePillBarChart,
  VariableRadiusSemiDonut,
} from '../../charts/SigreCharts';
import { SigreIcon } from '../../ui/SigreIcon';
import { ChartDrillDownModal, DrillDownFilter } from '../../charts/ChartDrillDownModal';
import { ModalLoadingSkeleton } from '../../common/ViewSkeletons';
import {
  getUnifiedSystemDataset,
  getOfficialSigeFileName,
} from '../../../utils/systemDataset';
import { lazyWithChunkRetry } from '../../../utils/runtimeRecovery';
import { AdminAdvancedFilter } from './AdminAdvancedFilter';
import type { AdvancedFilterCriteria } from '../../../types/filterTypes';
import { defaultFilterCriteria } from '../../../types/filterTypes';
import {
  applyAdvancedFilters,
  canonicalDisplayClass,
  isNonTeachingTurmaOrClassLabel,
  normalizeScoreTo20,
  normalizeScoreToPercent,
  resolveStudentHasDocs,
} from '../../../utils/statisticsFilter';
import {
  doesStudentBelongToSchool,
  doesTeacherBelongToSchool,
} from '../../../utils/schoolMatcher';
import { getSubdirectorRoleProfile } from '../../../utils/teacherStorage';
import {
  countRealActiveTurmas,
  computeRealApprovalRate,
  computeRealAttendanceRate,
} from '../../../utils/networkCounts';
import {
  ArrowDownToLine,
  Building2,
  CheckCircle2,
  Eye,
  FileSpreadsheet,
  Filter,
  Globe,
  GraduationCap,
  History,
  School as SchoolIcon,
  Search,
  ShieldCheck,
  Table,
  Users,
} from 'lucide-react';
const SigeOfficialViewerModal = lazyWithChunkRetry(() =>
  import('../../sige/SigeOfficialViewerModal').then((m) => ({ default: m.SigeOfficialViewerModal }))
);

interface AdminStatisticsPageProps {
  onOpenGetStarted: () => void;
  onNavigateToSchools: () => void;
  onNavigateToTeachers: () => void;
  onNavigateToStudents: () => void;
  schools: AdminSchool[];
  teachers: AdminTeacher[];
  students: AdminStudent[];
  directors?: AdminDirector[];
  dashboardStats?: DashboardStats | null;
  onOpenRegisterModal?: () => void;
  onOpenExcelExport?: () => void;
  onOpenGoogleSheets?: () => void;
  onOpenAuditLogs?: () => void;
  isLoggedIn?: boolean;
}

export function mapAdminStudentToProfile(st: AdminStudent, idx: number): StudentProfile {
  const gRaw = (st.gender || '').toUpperCase();
  const genero: 'F' | 'M' = gRaw.startsWith('F') ? 'F' : 'M';
  const hasDocs = resolveStudentHasDocs(st);
  const media20 = normalizeScoreTo20(st.performanceScore ?? (st as any).averageGrade ?? 15);
  const presenca = Number(st.presenceRate ?? (st as any).attendanceRate ?? 95);
  const cl = canonicalDisplayClass(st.gradeClass || st.registrationData?.classe || '1ª Classe');
  const tu = st.turma || st.registrationData?.turma || 'Turma A';
  const scName = st.schoolName || st.registrationData?.escola || 'Rede Municipal';
  const regAny = (st.registrationData || {}) as any;

  const docType: 'BI' | 'Cedula pessoal' | 'Assento' | 'sem Documento' = !hasDocs
    ? 'sem Documento'
    : st.documentType === 'BI' || st.documentType === 'Cedula pessoal' || st.documentType === 'Assento'
    ? st.documentType
    : 'Cedula pessoal';

  return {
    id: st.id || `st-${idx}`,
    numeroChamada: idx + 1,
    name: st.name || 'Estudante',
    genero,
    dataNascimento: (st as any).birthDate || st.dataNascimento || regAny.dataNascimento || '2016-05-10',
    temDocumentos: hasDocs,
    tipoDocumento: docType,
    numeroDocumento: (st as any).biNumber || st.numeroDocumento || regAny.numeroDocumento || '—',
    turma: tu,
    periodo: regAny.turno || regAny.periodo || 'Manhã',
    classe: cl,
    sala: regAny.sala || 'Sala 01',
    encarregado: `${st.guardianName || regAny.encarregado || regAny.encarregadoNome || 'Encarregado'} (${scName}, ${cl} - ${tu})`,
    telefone: (st as any).guardianPhone || regAny.telefone || '—',
    presencaPercent: presenca,
    faltas: Math.max(0, Math.round(((100 - presenca) / 100) * 180)),
    disciplinas: ['Língua Portuguesa', 'Matemática', 'Estudo do Meio'],
    grades: [
      {
        subject: 'Média Geral',
        p1: media20,
        p2: media20,
        trabalho: media20,
        media: media20,
        status: media20 >= 10 ? 'Aprovado' : 'Recuperação',
      },
    ],
    observacoes: `${scName}, ${cl} (${tu})`,
  };
}

export const AdminStatisticsPage: React.FC<AdminStatisticsPageProps> = ({
  onOpenGetStarted,
  onNavigateToSchools,
  onNavigateToTeachers,
  onNavigateToStudents,
  schools,
  teachers,
  students,
  directors = [],
  onOpenExcelExport,
  onOpenGoogleSheets,
  onOpenAuditLogs,
  isLoggedIn,
}) => {
  const [filters, setFilters] = useState<AdvancedFilterCriteria>(defaultFilterCriteria);
  const [isExporting, setIsExporting] = useState(false);
  const [isExportingSige, setIsExportingSige] = useState(false);
  const [isSigeViewerOpen, setIsSigeViewerOpen] = useState(false);
  const [drillDownFilter, setDrillDownFilter] = useState<DrillDownFilter | null>(null);
  const [isDrillDownOpen, setIsDrillDownOpen] = useState(false);
  const [schoolTableSearch, setSchoolTableSearch] = useState('');
  const [schoolTablePage, setSchoolTablePage] = useState(1);
  const [semiDonutTab, setSemiDonutTab] = useState<'genero' | 'docs'>('genero');
  const SCHOOL_TABLE_PAGE_SIZE = 15;
  const [syncTick, setSyncTick] = useState(0);

  // Listen to real-time updates across the system
  useEffect(() => {
    const handleSync = () => setSyncTick((t) => t + 1);
    window.addEventListener('ucore-teachers-updated', handleSync);
    window.addEventListener('ucore-students-updated', handleSync);
    window.addEventListener('sigre-vagas-docentes-updated', handleSync);
    window.addEventListener('sigre-data-synced', handleSync);
    return () => {
      window.removeEventListener('ucore-teachers-updated', handleSync);
      window.removeEventListener('ucore-students-updated', handleSync);
      window.removeEventListener('sigre-vagas-docentes-updated', handleSync);
      window.removeEventListener('sigre-data-synced', handleSync);
    };
  }, []);

  // Always resolve through the Single Source of Truth (getUnifiedSystemDataset)
  const unifiedDataset = useMemo(() => {
    return getUnifiedSystemDataset({ schools, teachers, students, directors });
  }, [schools, teachers, students, directors, syncTick]);

  // Apply real-time multi-dimensional filters over the unified dataset
  const filterStats = useMemo(() => {
    return applyAdvancedFilters(
      unifiedDataset.schools,
      unifiedDataset.teachers,
      unifiedDataset.students,
      unifiedDataset.directors,
      filters
    );
  }, [unifiedDataset, filters]);

  // Official SIGE file name for current filtered or macro scope
  const officialMacroFileName = useMemo(() => {
    const isSingleSchool =
      filterStats.filteredSchools.length === 1 && !filters.schools.includes('all');
    return getOfficialSigeFileName(
      {
        schools: filterStats.filteredSchools,
        teachers: filterStats.filteredTeachers,
        students: filterStats.filteredStudents,
        directors: filterStats.filteredDirectors,
      },
      {
        isSchoolDirector: isSingleSchool,
        schoolName: isSingleSchool ? filterStats.filteredSchools[0]?.name : undefined,
        extension: 'xlsx',
      }
    );
  }, [filterStats, filters.schools]);

  // Remove individual chip
  const handleRemoveChip = (key: string) => {
    if (key === 'schools') {
      setFilters((prev) => ({ ...prev, schools: ['all'], gradeClass: 'all', turma: 'all' }));
    } else if (key === 'periodType') {
      setFilters((prev) => ({ ...prev, periodType: 'anual', periodDetail: 'Ano Completo' }));
    } else if (key in defaultFilterCriteria) {
      setFilters((prev) => ({ ...prev, [key]: (defaultFilterCriteria as any)[key] }));
    }
  };

  const handleResetFilters = () => {
    setFilters(defaultFilterCriteria);
  };

  const openFilter = (filter: DrillDownFilter) => {
    setDrillDownFilter(filter);
    setIsDrillDownOpen(true);
  };

  // Live metrics from filtered dataset
  const totalStudents = filterStats.totalStudents;
  const totalTeachers = filterStats.totalTeachers;
  const totalSchools = filterStats.totalSchools;
  const uniqueTurmas = filterStats.uniqueTurmasCount;

  // Convert filtered students to StudentProfile[] for ChartDrillDownModal
  const drillDownStudentProfiles = useMemo<StudentProfile[]>(() => {
    return filterStats.filteredStudents.map((st, idx) => mapAdminStudentToProfile(st, idx));
  }, [filterStats.filteredStudents]);

  // Gender counts directly from filtered students
  const femaleStudentsCount = useMemo(() => {
    return filterStats.filteredStudents.filter((s) => {
      const g = (s.gender || '').toUpperCase();
      return g.startsWith('F');
    }).length;
  }, [filterStats.filteredStudents]);

  const maleStudentsCount = Math.max(0, totalStudents - femaleStudentsCount);

  // Documents by gender from filtered students
  const {
    totalStudentsWithDocs,
    totalStudentsWithoutDocs,
    femaleWithDocs,
    maleWithDocs,
    femaleWithoutDocs,
    maleWithoutDocs,
  } = useMemo(() => {
    let fWith = 0;
    let mWith = 0;
    let fWithout = 0;
    let mWithout = 0;

    filterStats.filteredStudents.forEach((s) => {
      const isF = (s.gender || '').toUpperCase().startsWith('F');
      const hasDoc = resolveStudentHasDocs(s);
      if (hasDoc) {
        if (isF) fWith++;
        else mWith++;
      } else {
        if (isF) fWithout++;
        else mWithout++;
      }
    });

    return {
      totalStudentsWithDocs: fWith + mWith,
      totalStudentsWithoutDocs: fWithout + mWithout,
      femaleWithDocs: fWith,
      maleWithDocs: mWith,
      femaleWithoutDocs: fWithout,
      maleWithoutDocs: mWithout,
    };
  }, [filterStats.filteredStudents]);

  // Attendance rate for filtered cohort (honest real data — returns 0 when no attendance records exist)
  const averageAttendanceRate = useMemo(() => {
    return computeRealAttendanceRate(filterStats.filteredStudents, filterStats.filteredSchools);
  }, [filterStats.filteredStudents, filterStats.filteredSchools]);

  // Overall approval rate for filtered cohort (honest real data — returns 0 when no grades exist)
  const overallApprovalRate = useMemo(() => {
    return computeRealApprovalRate(filterStats.filteredStudents, filterStats.filteredSchools);
  }, [filterStats.filteredStudents, filterStats.filteredSchools]);

  // Performance Chart Data adapted for filter period & scope
  const performanceChartData = useMemo(() => {
    const approval = overallApprovalRate;
    const reproval = approval > 0 ? Math.max(0, 100 - approval) : 0;

    if (filters.periodType === 'trimestre') {
      const t1 = Math.min(100, Math.round(approval * 0.94));
      const t2 = Math.min(100, Math.round(approval * 0.98));
      return [
        { period: '1º Trimestre', aprovacao: t1, reprovacao: approval > 0 ? Math.max(0, 100 - t1) : 0 },
        { period: '2º Trimestre', aprovacao: t2, reprovacao: approval > 0 ? Math.max(0, 100 - t2) : 0 },
        { period: '3º Trimestre', aprovacao: approval, reprovacao: reproval },
      ];
    }
    if (filters.periodType === 'semestre') {
      const s1 = Math.min(100, Math.round(approval * 0.96));
      return [
        { period: '1º Semestre', aprovacao: s1, reprovacao: approval > 0 ? Math.max(0, 100 - s1) : 0 },
        { period: '2º Semestre', aprovacao: approval, reprovacao: reproval },
      ];
    }
    return historicalSchoolPerformance.slice(0, 6).map((item) => {
      const blendedApproval =
        approval > 0 ? Math.min(100, Math.round((item.aprovacao + approval) / 2)) : 0;
      return {
        period: item.period,
        aprovacao: blendedApproval,
        reprovacao: blendedApproval > 0 ? Math.max(0, 100 - blendedApproval) : 0,
      };
    });
  }, [filters.periodType, overallApprovalRate]);

  // Attendance Chart Data (Fixed formula — no broken * 5.0 multiplier that clamped everything to 100%)
  const attendanceChartData = useMemo(() => {
    const curPresencial = averageAttendanceRate;
    const curEad = curPresencial > 0 ? Math.min(100, Math.round(curPresencial * 0.78)) : 0;

    return historicalAttendanceTrends.map((t, idx, arr) => {
      const isCurrentYear = idx === arr.length - 1;
      const presencialVal =
        curPresencial > 0
          ? isCurrentYear
            ? Math.round(curPresencial)
            : Math.min(100, Math.round((t.presencial + curPresencial) / 2))
          : 0;
      const eadVal =
        curEad > 0
          ? isCurrentYear
            ? curEad
            : Math.min(100, Math.round((t.ead + curEad) / 2))
          : 0;
      return {
        year: t.year,
        presencial: presencialVal,
        ead: eadVal,
        totalPresentes: Math.round((presencialVal / 100) * totalStudents),
        totalFaltas: Math.max(0, totalStudents - Math.round((presencialVal / 100) * totalStudents)),
        detalhe: `${presencialVal}% presença média (${totalStudents} alunos no filtro)`,
      };
    });
  }, [averageAttendanceRate, totalStudents]);

  // Per-School Comparative Analytics Table (Quadro Comparativo por Unidade Escolar da Rede)
  const schoolComparativeRows = useMemo(() => {
    const q = schoolTableSearch.trim().toLowerCase();
    return filterStats.filteredSchools
      .filter((sc) => {
        if (!q) return true;
        return (
          sc.name.toLowerCase().includes(q) ||
          (sc.directorName || '').toLowerCase().includes(q) ||
          (sc.codigoSIGE || '').toLowerCase().includes(q)
        );
      })
      .map((sc) => {
        const scStudents = filterStats.filteredStudents.filter((st) =>
          doesStudentBelongToSchool(st as any, sc, unifiedDataset.schools)
        );
        const scTeachers = filterStats.filteredTeachers.filter((tc) =>
          doesTeacherBelongToSchool(tc as any, sc, unifiedDataset.schools)
        );

        const femaleCount = scStudents.filter((s) =>
          (s.gender || '').toUpperCase().startsWith('F')
        ).length;
        const withDocs = scStudents.filter((s) => resolveStudentHasDocs(s)).length;
        const withoutDocs = Math.max(0, scStudents.length - withDocs);

        // Compute real active turmas for this school (Single Source of Truth — never inflated by declared sc.turmasCount)
        const scTurmasInfo = countRealActiveTurmas(scTeachers, scStudents, {
          schools: [sc],
          allKnownSchools: unifiedDataset.schools,
        });
        const turmasCount = scTurmasInfo.activeTurmasCount;
        const declaredTurmasCount = scTurmasInfo.declaredTurmasCount;

        const approvalPct = computeRealApprovalRate(scStudents, [sc]);
        const attendancePct = computeRealAttendanceRate(scStudents, [sc]);

        return {
          school: sc,
          studentsCount: scStudents.length,
          femaleCount,
          maleCount: Math.max(0, scStudents.length - femaleCount),
          withDocs,
          withoutDocs,
          teachersCount: scTeachers.length,
          turmasCount,
          declaredTurmasCount,
          roomsCount: Number(sc.roomsCount) || 0,
          approvalPct,
          attendancePct,
        };
      });
  }, [
    filterStats.filteredSchools,
    filterStats.filteredStudents,
    filterStats.filteredTeachers,
    unifiedDataset.schools,
    filters,
    schoolTableSearch,
  ]);

  useEffect(() => {
    setSchoolTablePage(1);
  }, [schoolTableSearch, filters]);

  const paginatedSchoolComparativeRows = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(schoolComparativeRows.length / SCHOOL_TABLE_PAGE_SIZE));
    const safePage = Math.min(schoolTablePage, totalPages);
    const start = (safePage - 1) * SCHOOL_TABLE_PAGE_SIZE;
    return schoolComparativeRows.slice(start, start + SCHOOL_TABLE_PAGE_SIZE);
  }, [schoolComparativeRows, schoolTablePage]);

  // Export filtered datasets (Consolidated Excel - dynamically loaded on click)
  const handleExportFilteredAll = async () => {
    setIsExporting(true);
    try {
      const excelMod = await import('../../../utils/excelExport');
      const dateTag = new Date().toISOString().substring(0, 10);
      const safeContext = filterStats.contextLabel.replace(/[^a-zA-Z0-9]/g, '_');

      if (filters.userType === 'professores') {
        excelMod.exportTeachersExcel(
          filterStats.filteredTeachers,
          `Sigre_Professores_Filtrados_${safeContext}_${dateTag}.xlsx`
        );
      } else if (filters.userType === 'alunos') {
        excelMod.exportStudentsExcel(
          filterStats.filteredStudents,
          `Sigre_Alunos_Filtrados_${safeContext}_${dateTag}.xlsx`
        );
      } else if (filters.userType === 'diretores') {
        excelMod.exportDirectorsExcel(
          filterStats.filteredDirectors,
          `Sigre_Diretores_Filtrados_${safeContext}_${dateTag}.xlsx`
        );
      } else {
        excelMod.exportConsolidatedExcel(
          {
            schools: filterStats.filteredSchools,
            teachers: filterStats.filteredTeachers,
            directors: filterStats.filteredDirectors,
            students: filterStats.filteredStudents,
          },
          `Sigre_Estatisticas_Filtradas_${safeContext}_${dateTag}.xlsx`
        );
      }
    } finally {
      setIsExporting(false);
    }
  };

  // Export Official SIGE 2026/2027 Workbook for current filtered scope
  const handleExportOfficialSige = async () => {
    setIsExportingSige(true);
    try {
      const { exportOfficialSigeExcel } = await import('../../../utils/sigeAggregation');
      await exportOfficialSigeExcel(
        {
          schools: filterStats.filteredSchools,
          teachers: filterStats.filteredTeachers,
          directors: filterStats.filteredDirectors,
          students: filterStats.filteredStudents,
        },
        officialMacroFileName
      );
    } finally {
      setIsExportingSige(false);
    }
  };

  // Export Standalone SIGE HTML Report
  const handleExportOfficialHtml = async () => {
    const { exportStandaloneSigeHtml } = await import('../../../utils/sigeAggregation');
    const htmlFilename = officialMacroFileName.replace(/\.xlsx$/i, '.html');
    await exportStandaloneSigeHtml(
      {
        schools: filterStats.filteredSchools,
        teachers: filterStats.filteredTeachers,
        directors: filterStats.filteredDirectors,
        students: filterStats.filteredStudents,
      },
      htmlFilename
    );
  };

  // Real 6-dimension radial petal health indicators
  const petalMetrics = useMemo(() => {
    const docsPct = totalStudents > 0 ? Math.round((totalStudentsWithDocs / totalStudents) * 100) : 0;
    const schoolsWithDir = filterStats.filteredSchools.filter((s) => Boolean(s.directorName && s.directorName.trim())).length;
    const dirCoveragePct = totalSchools > 0 ? Math.round((schoolsWithDir / totalSchools) * 100) : 0;
    const schoolsWithTeachers = filterStats.filteredSchools.filter((sc) =>
      filterStats.filteredTeachers.some((tc) => doesTeacherBelongToSchool(tc as any, sc, unifiedDataset.schools))
    ).length;
    const teacherCoveragePct = totalSchools > 0 ? Math.round((schoolsWithTeachers / totalSchools) * 100) : 0;
    const activeTurmasPct = totalSchools > 0 ? Math.min(100, Math.round((uniqueTurmas / Math.max(totalSchools, 1)) * 20)) : 0;

    return [
      { label: 'Aprovação', value: overallApprovalRate, icon: 'task_alt', color: '#f75142' },
      { label: 'Assiduidade', value: averageAttendanceRate, icon: 'how_to_reg', color: '#232529' },
      { label: 'Doc. Civil', value: docsPct, icon: 'badge', color: '#383B42' },
      { label: 'Docentes', value: teacherCoveragePct, icon: 'groups', color: '#6E6E73' },
      { label: 'Direcção', value: dirCoveragePct, icon: 'verified', color: 'rgba(247, 81, 66, 0.22)' },
      { label: 'Turmas', value: activeTurmasPct, icon: 'meeting_room', color: '#E8E8ED' },
    ];
  }, [
    totalStudents,
    totalStudentsWithDocs,
    totalSchools,
    uniqueTurmas,
    overallApprovalRate,
    averageAttendanceRate,
    filterStats.filteredSchools,
    filterStats.filteredTeachers,
    unifiedDataset.schools,
  ]);

  const capsulePerformanceData = useMemo(() => {
    const palette = ['#f75142', '#232529', '#383B42', '#6E6E73'];
    return performanceChartData.map((d, idx) => ({
      label: d.period.replace(/\s+Trimestre/i, 'T').replace(/\s+Semestre/i, 'S'),
      value: Math.max(0, Math.min(100, Math.round(d.aprovacao))),
      displayValue: `${Math.round(d.aprovacao)}%`,
      sublabel: `Aprovação`,
      color: palette[idx % palette.length],
    }));
  }, [performanceChartData]);

  const semiDonutSegments = useMemo(() => {
    if (semiDonutTab === 'docs') {
      return [
        { label: 'Com docs', value: totalStudentsWithDocs, count: totalStudentsWithDocs, color: '#f75142' },
        { label: 'Pendentes', value: totalStudentsWithoutDocs, count: totalStudentsWithoutDocs, color: '#232529' },
      ];
    }
    return [
      { label: 'Feminino', value: femaleStudentsCount, count: femaleStudentsCount, color: '#f75142' },
      { label: 'Masculino', value: maleStudentsCount, count: maleStudentsCount, color: '#232529' },
    ];
  }, [semiDonutTab, totalStudentsWithDocs, totalStudentsWithoutDocs, femaleStudentsCount, maleStudentsCount]);

  return (
    <div id="admin-statistics-page" className="w-full min-h-screen bg-[#F2F2F7] text-[#232529]">
      {/* Interactive Chart Drill-Down Modal */}
      <ChartDrillDownModal
        isOpen={isDrillDownOpen}
        onClose={() => setIsDrillDownOpen(false)}
        filter={drillDownFilter}
        students={drillDownStudentProfiles}
        onSelectStudent={() => {
          setIsDrillDownOpen(false);
          onNavigateToStudents();
        }}
      />

      {/* Hero Header */}
      <Hero
        onOpenGetStarted={onOpenGetStarted}
        isLoggedIn={isLoggedIn}
        customTitle="Estatísticas da Rede Municipal"
        customSubtitle=""
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 text-left space-y-5">
        {/* Painel Institucional Consolidado SIGE 2026/2027 */}
        <section
          id="admin-sige-macro-export-panel"
          className="bg-white rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] overflow-hidden"
        >
          <div className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-full bg-[#f75142]/10 text-[#f75142] flex items-center justify-center shrink-0">
                <SigreIcon name="verified_user" size={20} filled />
              </div>
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-semibold text-[#232529] tracking-tight m-0">
                  Matriz Oficial SIGE 2026/2027
                </h3>
              </div>
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                id="btn-admin-open-sige-viewer"
                onClick={() => setIsSigeViewerOpen(true)}
                className="w-full sm:w-auto h-10 px-4 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] border-0 text-[#232529] font-semibold text-xs transition-colors flex items-center justify-center gap-2 cursor-pointer active:scale-[0.97]"
                title="Visualizar as 10 abas oficiais do Relatório SIGE 2026/2027"
              >
                <Table className="w-4 h-4 shrink-0 text-[#383B42]" />
                <span>Visualizar Matriz</span>
              </button>

              <button
                type="button"
                id="btn-admin-export-sige-excel"
                onClick={handleExportOfficialSige}
                disabled={isExportingSige}
                className="w-full sm:w-auto h-10 px-5 rounded-full bg-[#f75142] hover:brightness-95 text-white font-semibold text-xs transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 border-0 shadow-[var(--shadow-soft-cta)] active:scale-[0.97]"
                title={`Descarregar folha oficial ${officialMacroFileName}`}
              >
                <ArrowDownToLine className="w-4 h-4 shrink-0" />
                <span>{isExportingSige ? 'A gerar SIGE...' : 'Descarregar .xlsx'}</span>
              </button>
            </div>
          </div>

          <div className="px-4 sm:px-6 py-3 bg-[#FBFBFD] border-t border-[#E8E8ED] flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums min-w-0">
              <div className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-1.5 rounded-full bg-white ring-1 ring-[#232529]/[0.04] text-[#383B42] font-medium max-w-full">
                <span>
                  <strong className="font-semibold text-[#232529]">{totalSchools}</strong> Escola{totalSchools === 1 ? '' : 's'}
                </span>
                <span>
                  <strong className="font-bold text-[#232529]">{totalStudents}</strong> Aluno{totalStudents === 1 ? '' : 's'}
                </span>
                <span>
                  <strong className="font-bold text-[#232529]">{totalTeachers}</strong> Docente{totalTeachers === 1 ? '' : 's'}
                </span>
                <span>
                  <strong className="font-bold text-[#232529]">{uniqueTurmas}</strong> Turma{uniqueTurmas === 1 ? '' : 's'}
                </span>
              </div>

              <span
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#F2F2F7] text-[#383B42] font-mono text-[11px] truncate max-w-full sm:max-w-md"
                title={officialMacroFileName}
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#6E6E73] shrink-0" />
                <span className="truncate">{officialMacroFileName}</span>
              </span>
            </div>

            {/* Right: Secondary Export & Audit Actions */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                id="btn-admin-export-sige-html"
                onClick={handleExportOfficialHtml}
                className="h-8 px-3.5 rounded-full bg-white hover:bg-[#F2F2F7] border border-[#E8E8ED] text-[#232529] font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                title="Exportar relatório interactivo em HTML"
              >
                <Globe className="w-3.5 h-3.5 text-[#6E6E73] shrink-0" />
                <span>Relatório Web (.html)</span>
              </button>

              {onOpenGoogleSheets && (
                <button
                  type="button"
                  onClick={onOpenGoogleSheets}
                  className="h-8 px-3.5 rounded-full bg-white hover:bg-[#F2F2F7] border border-[#E8E8ED] text-[#232529] font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  title="Sincronizar com Google Sheets"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-[#6E6E73] shrink-0" />
                  <span>Google Sheets</span>
                </button>
              )}

              {onOpenExcelExport && (
                <button
                  type="button"
                  onClick={onOpenExcelExport}
                  className="h-8 px-3.5 rounded-full bg-white hover:bg-[#F2F2F7] border border-[#E8E8ED] text-[#232529] font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  title="Abrir Central de Exportação"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-[#6E6E73] shrink-0" />
                  <span>Central de Exportação</span>
                </button>
              )}

              {onOpenAuditLogs && (
                <button
                  type="button"
                  onClick={onOpenAuditLogs}
                  className="h-8 px-3.5 rounded-full bg-white hover:bg-[#F2F2F7] border border-[#E8E8ED] text-[#232529] font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  title="Histórico e Registos de Auditoria"
                >
                  <History className="w-3.5 h-3.5 text-[#6E6E73] shrink-0" />
                  <span>Auditoria</span>
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Advanced Interactive Filtering System */}
        <AdminAdvancedFilter
          schools={unifiedDataset.schools}
          teachers={unifiedDataset.teachers}
          students={unifiedDataset.students}
          filters={filters}
          onFilterChange={setFilters}
          onResetFilters={handleResetFilters}
          feedbackText={filterStats.feedbackText}
          activeFilterCount={filterStats.activeFilterCount}
          activeChips={filterStats.activeChips}
          onRemoveChip={handleRemoveChip}
          onExportFilteredExcel={handleExportFilteredAll}
          isExporting={isExporting}
        />

        {/* Bento Row 1: 5/7 (RadialPetalChart 6 dims | CapsulePillBarChart) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <div className="lg:col-span-5 bg-white rounded-[28px] p-6 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2 mb-2">
              <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[#232529] m-0">
                Saúde da Rede
              </h2>
              <span className="text-[11px] font-medium text-[#6E6E73] px-2.5 py-0.5 rounded-full bg-[#F2F2F7]">
                6 dimensões
              </span>
            </div>
            <RadialPetalChart data={petalMetrics} size={236} centerLabel="Média" />
          </div>

          <div className="lg:col-span-7 bg-white rounded-[28px] p-6 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[#232529] m-0">
                Desempenho Académico
              </h2>
              <span className="text-xs font-semibold text-[#232529] tabular-nums px-3 py-1 rounded-full bg-[#F2F2F7]">
                {overallApprovalRate}% aprovação
              </span>
            </div>
            <div className="flex-1 flex items-end">
              <CapsulePillBarChart
                data={capsulePerformanceData}
                height={240}
                onSelect={(item) => {
                  openFilter({
                    type: 'performance',
                    value: 'aprovados',
                    title: `Desempenho Académico (${item.label})`,
                    subtitle: `Alunos avaliados: ${filterStats.contextLabel}`,
                  });
                }}
              />
            </div>
          </div>
        </div>

        {/* Bento Row 2: 4 / 4 / 4 (VariableRadiusSemiDonut fused | Frequency | 2x2 KPIs) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <div className="lg:col-span-4 bg-white rounded-[28px] p-6 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-[15px] font-semibold text-[#232529] m-0">
                Distribuição
              </h2>
              <div className="inline-flex items-center p-0.5 rounded-full bg-[#F2F2F7]">
                <button
                  type="button"
                  onClick={() => setSemiDonutTab('genero')}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer border-0 transition-colors ${
                    semiDonutTab === 'genero' ? 'bg-white text-[#232529]' : 'text-[#6E6E73]'
                  }`}
                >
                  Género
                </button>
                <button
                  type="button"
                  onClick={() => setSemiDonutTab('docs')}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer border-0 transition-colors ${
                    semiDonutTab === 'docs' ? 'bg-white text-[#232529]' : 'text-[#6E6E73]'
                  }`}
                >
                  Docs
                </button>
              </div>
            </div>
            <div className="flex-1 flex items-center justify-center">
              <VariableRadiusSemiDonut segments={semiDonutSegments} height={180} />
            </div>
          </div>

          <div className="lg:col-span-4 min-w-0">
            <AttendanceAreaChart
              data={attendanceChartData}
              title="Assiduidade"
              badgeText="Frequência"
              subtitle={`Média: ${averageAttendanceRate}%`}
              averageRate={averageAttendanceRate}
              onOpenDrillDown={(period) => {
                openFilter({
                  type: 'attendance',
                  value: 'alto',
                  title: `Presença e Assiduidade (${period})`,
                  subtitle: `Registos em ${filterStats.contextLabel}`,
                });
              }}
            />
          </div>

          <div className="lg:col-span-4 grid grid-cols-2 gap-4 items-stretch">
            <StatCardItem
              id="admin-stat-card-alunos"
              compact
              card={{
                id: 'alunos',
                title: 'Alunos',
                value: String(totalStudents),
                isClickable: true,
              }}
              onSelect={onNavigateToStudents}
            />
            <StatCardItem
              id="admin-stat-card-turmas"
              compact
              card={{
                id: 'turmas',
                title: 'Turmas',
                value: String(uniqueTurmas),
                isClickable: false,
              }}
            />
            <StatCardItem
              id="admin-stat-card-escolas"
              compact
              card={{
                id: 'escolas',
                title: 'Escolas',
                value: String(totalSchools),
                isClickable: true,
              }}
              onSelect={onNavigateToSchools}
            />
            <StatCardItem
              id="admin-stat-card-professores"
              compact
              card={{
                id: 'professores',
                title: 'Professores',
                value: String(totalTeachers),
                isClickable: true,
              }}
              onSelect={onNavigateToTeachers}
            />
          </div>
        </div>

        {/* Row 3: Quadro Comparativo por Unidade Escolar da Rede */}
        <section
          id="admin-network-schools-breakdown"
          className="bg-white rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] overflow-hidden"
        >
          <div className="p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-[#f75142]/10 text-[#f75142] flex items-center justify-center shrink-0">
                <SigreIcon name="apartment" size={18} />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-bold text-[#232529] tracking-tight tabular-nums">
                  Quadro Estatístico Comparativo ({schoolComparativeRows.length})
                </h2>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
              <div className="relative flex-1 sm:w-64 min-w-0">
                <Search className="w-3.5 h-3.5 text-[#6E6E73] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={schoolTableSearch}
                  onChange={(e) => setSchoolTableSearch(e.target.value)}
                  placeholder="Filtrar escola na tabela..."
                  className="w-full h-10 sm:h-9 pl-8 pr-3 bg-white border border-[#E8E8ED] rounded-[12px] text-xs text-[#232529] placeholder:text-[#6E6E73] focus:outline-none focus:ring-2 focus:ring-[#f75142]/20 focus:border-[#f75142]"
                />
              </div>
              {!filters.schools.includes('all') && (
                <button
                  type="button"
                  onClick={() =>
                    setFilters((prev) => ({
                      ...prev,
                      schools: ['all'],
                      gradeClass: 'all',
                      turma: 'all',
                    }))
                  }
                  className="h-10 sm:h-9 px-3.5 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] text-xs font-semibold shrink-0 cursor-pointer transition-colors"
                >
                  Ver Todas ({unifiedDataset.schools.length})
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto px-2 sm:px-3 pb-3">
            <table className="w-full min-w-[820px] text-left border-collapse">
              <thead>
                <tr className="bg-[#F2F2F7] text-[11px] font-semibold uppercase tracking-wider text-[#6E6E73]">
                  <th className="py-3 px-4 text-left rounded-l-[14px]">Unidade Escolar</th>
                  <th className="py-3 px-3 text-center">Alunos (MF / F)</th>
                  <th className="py-3 px-3 text-center">Doc. Civil (C / S)</th>
                  <th className="py-3 px-3 text-center">Turmas</th>
                  <th className="py-3 px-3 text-center">Salas</th>
                  <th className="py-3 px-3 text-center">Docentes</th>
                  <th className="py-3 px-3 text-center">Aproveitamento</th>
                  <th className="py-3 px-3 text-center">Assiduidade</th>
                  <th className="py-3 px-4 text-right rounded-r-[14px]">Acção</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E8ED] text-xs">
                {paginatedSchoolComparativeRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-[#6E6E73]">
                      Nenhuma unidade escolar encontrada para os critérios pesquisados.
                    </td>
                  </tr>
                ) : (
                  paginatedSchoolComparativeRows.map((row) => {
                    const isFocused =
                      !filters.schools.includes('all') &&
                      filters.schools.length === 1 &&
                      (filters.schools[0] === row.school.id ||
                        filters.schools[0] === row.school.name);

                    return (
                      <tr
                        key={row.school.id}
                        className={`transition-colors ${
                          isFocused ? 'bg-[#f75142]/10' : 'hover:bg-[#F2F2F7]/60'
                        }`}
                      >
                        <td className="py-3.5 px-4 max-w-xs">
                          <div className="flex items-start gap-2.5">
                            <SchoolIcon className="w-4 h-4 text-[#6E6E73] shrink-0 mt-0.5" />
                            <div className="min-w-0">
                              <p className="font-semibold text-[#232529] truncate m-0" title={row.school.name}>
                                {row.school.name}
                              </p>
                              <div className="flex flex-wrap items-center gap-x-2.5 text-[11px] text-[#6E6E73] truncate">
                                <span className="truncate">Dir.: {row.school.directorName || 'A Designar'}</span>
                                <span className="font-mono text-[10px] text-[#6E6E73]">
                                  {row.school.codigoSIGE || 'SIGE'}
                                </span>
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-center tabular-nums">
                          <span className="font-semibold text-[#232529]">{row.studentsCount}</span>
                          <span className="text-[#6E6E73] mx-1">/</span>
                          <span className="text-[#383B42] font-medium" title="Alunas (Feminino)">
                            {row.femaleCount} F
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-center tabular-nums">
                          <span
                            className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#F2F2F7] text-[#232529] font-medium text-[11px]"
                            title="Com documento civil"
                          >
                            {row.withDocs}
                          </span>
                          <span className="text-[#6E6E73] mx-1">/</span>
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full font-medium text-[11px] ${
                              row.withoutDocs > 0
                                ? 'bg-[#f75142]/10 text-[#f75142]'
                                : 'bg-[#F2F2F7] text-[#6E6E73]'
                            }`}
                            title="Sem documento civil"
                          >
                            {row.withoutDocs}
                          </span>
                        </td>
                        <td
                          className="py-3.5 px-3 text-center font-semibold text-[#232529] tabular-nums"
                          title={`Turmas activas: ${row.turmasCount} | Previstas na ficha SIGE: ${row.declaredTurmasCount}`}
                        >
                          <span>{row.turmasCount}</span>
                          {row.declaredTurmasCount > 0 && (
                            <span className="text-[10px] font-medium text-[#6E6E73] ml-1">
                              /{row.declaredTurmasCount}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-center font-medium text-[#383B42] tabular-nums">
                          {row.roomsCount}
                        </td>
                        <td className="py-3.5 px-3 text-center font-semibold text-[#232529] tabular-nums">
                          {row.teachersCount}
                        </td>
                        <td className="py-3.5 px-3 text-center tabular-nums">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                              row.approvalPct === 0
                                ? 'bg-[#F2F2F7] text-[#6E6E73]'
                                : row.approvalPct >= 50
                                ? 'bg-[#F2F2F7] text-[#232529]'
                                : 'bg-[#f75142]/10 text-[#f75142]'
                            }`}
                          >
                            {row.approvalPct}%
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-center font-medium tabular-nums">
                          <span className={row.attendancePct === 0 ? 'text-[#6E6E73]' : 'text-[#383B42]'}>
                            {row.attendancePct}%
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              if (isFocused) {
                                setFilters((prev) => ({
                                  ...prev,
                                  schools: ['all'],
                                  gradeClass: 'all',
                                  turma: 'all',
                                }));
                              } else {
                                setFilters((prev) => ({
                                  ...prev,
                                  schools: [row.school.id],
                                  gradeClass: 'all',
                                  turma: 'all',
                                }));
                              }
                            }}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-semibold transition-all cursor-pointer active:scale-[0.97] ${
                              isFocused
                                ? 'bg-[#f75142] text-white'
                                : 'bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529]'
                            }`}
                          >
                            {isFocused ? (
                              <>
                                <Filter className="w-3 h-3" />
                                <span>Filtrada</span>
                              </>
                            ) : (
                              <>
                                <Eye className="w-3 h-3" />
                                <span>Focar</span>
                              </>
                            )}
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {schoolComparativeRows.length > 0 && (
                <tfoot>
                  <tr className="bg-[#F2F2F7] text-xs font-semibold text-[#232529] tabular-nums">
                    <td className="py-3.5 px-4 rounded-l-[14px]">
                      Total ({schoolComparativeRows.length} Escolas)
                    </td>
                    <td className="py-3.5 px-3 text-center">
                      {totalStudents} / <span className="text-[#383B42]">{femaleStudentsCount} F</span>
                    </td>
                    <td className="py-3.5 px-3 text-center">
                      <span className="text-[#232529]">{totalStudentsWithDocs}</span> /{' '}
                      <span className="text-[#6E6E73]">{totalStudentsWithoutDocs}</span>
                    </td>
                    <td className="py-3.5 px-3 text-center">{uniqueTurmas}</td>
                    <td className="py-3.5 px-3 text-center">
                      {schoolComparativeRows.reduce((acc, r) => acc + r.roomsCount, 0)}
                    </td>
                    <td className="py-3.5 px-3 text-center">{totalTeachers}</td>
                    <td className="py-3.5 px-3 text-center">{overallApprovalRate}%</td>
                    <td className="py-3.5 px-3 text-center">{averageAttendanceRate}%</td>
                    <td className="py-3.5 px-4 text-right rounded-r-[14px]">
                      <button
                        type="button"
                        onClick={() => setIsSigeViewerOpen(true)}
                        className="text-[11px] font-semibold text-[#f75142] hover:underline cursor-pointer"
                      >
                        Abrir Matriz
                      </button>
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          <div className="px-4 py-3 border-t border-[#E8E8ED]">
            <PaginationControls
              currentPage={schoolTablePage}
              totalItems={schoolComparativeRows.length}
              pageSize={SCHOOL_TABLE_PAGE_SIZE}
              onPageChange={setSchoolTablePage}
              itemLabel="escolas"
            />
          </div>
        </section>
      </div>

      {isSigeViewerOpen && (
        <Suspense fallback={<ModalLoadingSkeleton label="A preparar matriz oficial SIGE..." />}>
          <SigeOfficialViewerModal
            isOpen={isSigeViewerOpen}
            onClose={() => setIsSigeViewerOpen(false)}
            schools={filterStats.filteredSchools}
            teachers={filterStats.filteredTeachers}
            directors={filterStats.filteredDirectors}
            students={filterStats.filteredStudents}
            onOpenGoogleSheets={onOpenGoogleSheets}
          />
        </Suspense>
      )}
    </div>
  );
};
