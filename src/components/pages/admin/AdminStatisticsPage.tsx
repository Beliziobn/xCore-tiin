import React, { useState, useMemo, useEffect } from 'react';
import { Hero } from '../../Hero';
import type { AdminSchool, AdminTeacher, AdminStudent, AdminDirector } from '../../../types';
import type { DashboardStats } from '../../../utils/firestoreSync';
import type { StudentProfile } from '../../../data/teacherData';
import {
  historicalSchoolPerformance,
  historicalAttendanceTrends,
} from '../../../data/adminData';
import { StatCardItem } from '../../StatCardItem';
import { GenderDonutChart } from '../../charts/GenderDonutChart';
import { PerformanceBarChart } from '../../charts/PerformanceBarChart';
import { AttendanceAreaChart } from '../../charts/AttendanceAreaChart';
import { DocumentStatusChart } from '../../charts/DocumentStatusChart';
import { ChartDrillDownModal, DrillDownFilter } from '../../charts/ChartDrillDownModal';
import {
  exportConsolidatedExcel,
  exportTeachersExcel,
  exportDirectorsExcel,
  exportStudentsExcel,
  getUnifiedSystemDataset,
  exportOfficialSigeExcel,
  exportStandaloneSigeHtml,
  getOfficialSigeFileName,
} from '../../../utils/excelExport';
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
import { SigeOfficialViewerModal } from '../../sige/SigeOfficialViewerModal';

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
    encarregado: `${st.guardianName || regAny.encarregado || regAny.encarregadoNome || 'Encarregado'} (${scName} • ${cl} - ${tu})`,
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
    observacoes: `${scName} • ${cl} (${tu})`,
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

  // Attendance rate for filtered cohort
  const averageAttendanceRate = useMemo(() => {
    if (filterStats.filteredStudents.length > 0) {
      const sum = filterStats.filteredStudents.reduce(
        (acc, s) => acc + Number(s.presenceRate ?? (s as any).attendanceRate ?? 95),
        0
      );
      return Number((sum / filterStats.filteredStudents.length).toFixed(1));
    }
    if (filterStats.filteredSchools.length > 0) {
      const sum = filterStats.filteredSchools.reduce(
        (acc, s) => acc + (Number(s.attendanceRate) || 95),
        0
      );
      return Number((sum / filterStats.filteredSchools.length).toFixed(1));
    }
    return 0;
  }, [filterStats.filteredStudents, filterStats.filteredSchools]);

  // Overall approval rate for filtered cohort (correctly normalized across 0-10, 0-20, 0-100 scales)
  const overallApprovalRate = useMemo(() => {
    if (filterStats.filteredStudents.length > 0) {
      const passing = filterStats.filteredStudents.filter((s) => {
        const pct = normalizeScoreToPercent(s.performanceScore ?? (s as any).averageGrade ?? 15);
        return pct >= 50;
      }).length;
      return Math.round((passing / filterStats.filteredStudents.length) * 100);
    }
    if (filterStats.filteredSchools.length > 0) {
      const sum = filterStats.filteredSchools.reduce(
        (acc, s) => acc + (Number(s.performanceRate) || 85),
        0
      );
      return Math.round(sum / filterStats.filteredSchools.length);
    }
    return 0;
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

        // Compute unique turmas for this school
        const tSet = new Set<string>();
        scStudents.forEach((st) => {
          const tu = (st.turma || st.registrationData?.turma || '').trim();
          const cl = canonicalDisplayClass(st.gradeClass || st.registrationData?.classe || '');
          if (tu && !isNonTeachingTurmaOrClassLabel(tu)) {
            tSet.add(`${cl.toLowerCase()}::${tu.toLowerCase()}`);
          }
        });
        scTeachers.forEach((tc) => {
          if (getSubdirectorRoleProfile(tc).isNonTeaching) return;
          const tu = (tc.turma || '').trim();
          const cl = canonicalDisplayClass(tc.gradeClass || '');
          if (tu && !isNonTeachingTurmaOrClassLabel(tu) && !isNonTeachingTurmaOrClassLabel(cl)) {
            tSet.add(`${cl.toLowerCase()}::${tu.toLowerCase()}`);
          }
          const assigned = Array.isArray((tc as any).assignedTurmas)
            ? (tc as any).assignedTurmas
            : [];
          assigned.forEach((a: any) => {
            const atu = String(a?.turma || '').trim();
            const acl = canonicalDisplayClass(a?.gradeClass || a?.classe || '');
            if (atu && !isNonTeachingTurmaOrClassLabel(atu)) {
              tSet.add(`${acl.toLowerCase()}::${atu.toLowerCase()}`);
            }
          });
        });

        const hasSubSchoolFilter =
          filters.gradeClass !== 'all' ||
          filters.turma !== 'all' ||
          filters.shift !== 'all' ||
          filters.gender !== 'all' ||
          filters.ageRange !== 'all' ||
          filters.documentStatus !== 'all' ||
          filters.performanceStatus !== 'all';

        const turmasCount = hasSubSchoolFilter
          ? tSet.size
          : Math.max(tSet.size, Number(sc.turmasCount) || 0);

        const approvalPct =
          scStudents.length > 0
            ? Math.round(
                (scStudents.filter(
                  (s) =>
                    normalizeScoreToPercent(s.performanceScore ?? (s as any).averageGrade ?? 15) >=
                    50
                ).length /
                  scStudents.length) *
                  100
              )
            : Number(sc.performanceRate) || 85;

        const attendancePct =
          scStudents.length > 0
            ? Number(
                (
                  scStudents.reduce(
                    (acc, s) => acc + Number(s.presenceRate ?? (s as any).attendanceRate ?? 95),
                    0
                  ) / scStudents.length
                ).toFixed(1)
              )
            : Number(sc.attendanceRate) || 95;

        return {
          school: sc,
          studentsCount: scStudents.length,
          femaleCount,
          maleCount: Math.max(0, scStudents.length - femaleCount),
          withDocs,
          withoutDocs,
          teachersCount: scTeachers.length,
          turmasCount,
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

  // Export filtered datasets (Consolidated Excel)
  const handleExportFilteredAll = () => {
    setIsExporting(true);
    setTimeout(() => {
      const dateTag = new Date().toISOString().substring(0, 10);
      const safeContext = filterStats.contextLabel.replace(/[^a-zA-Z0-9]/g, '_');

      if (filters.userType === 'professores') {
        exportTeachersExcel(
          filterStats.filteredTeachers,
          `Sigre_Professores_Filtrados_${safeContext}_${dateTag}.xlsx`
        );
      } else if (filters.userType === 'alunos') {
        exportStudentsExcel(
          filterStats.filteredStudents,
          `Sigre_Alunos_Filtrados_${safeContext}_${dateTag}.xlsx`
        );
      } else if (filters.userType === 'diretores') {
        exportDirectorsExcel(
          filterStats.filteredDirectors,
          `Sigre_Diretores_Filtrados_${safeContext}_${dateTag}.xlsx`
        );
      } else {
        exportConsolidatedExcel(
          {
            schools: filterStats.filteredSchools,
            teachers: filterStats.filteredTeachers,
            directors: filterStats.filteredDirectors,
            students: filterStats.filteredStudents,
          },
          `Sigre_Estatisticas_Filtradas_${safeContext}_${dateTag}.xlsx`
        );
      }
      setIsExporting(false);
    }, 300);
  };

  // Export Official SIGE 2026/2027 Workbook for current filtered scope
  const handleExportOfficialSige = async () => {
    setIsExportingSige(true);
    try {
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
  const handleExportOfficialHtml = () => {
    const htmlFilename = officialMacroFileName.replace(/\.xlsx$/i, '.html');
    exportStandaloneSigeHtml(
      {
        schools: filterStats.filteredSchools,
        teachers: filterStats.filteredTeachers,
        directors: filterStats.filteredDirectors,
        students: filterStats.filteredStudents,
      },
      htmlFilename
    );
  };

  return (
    <div id="admin-statistics-page" className="w-full min-h-screen bg-[#f7f3f3]">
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
        customTitle="Analisa as suas estatísticas"
        customSubtitle=""
      />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        {/* Painel Institucional Consolidado SIGE 2026/2027 (Nível Macro Municipal) */}
        <section
          id="admin-sige-macro-export-panel"
          className="mb-8 bg-white rounded-2xl border border-slate-200/90 border-l-4 border-l-[#002133] shadow-xs overflow-hidden"
        >
          {/* Tier 1: Main Header & Primary SIGE Actions */}
          <div className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-[#002133] text-white flex items-center justify-center shrink-0 shadow-2xs mt-0.5">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#002133]/10 text-[#002133] text-[11px] font-bold">
                    <span>Nível Macro • Rede Municipal de Quêssua</span>
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                    <CheckCircle2 className="w-3 h-3 shrink-0" />
                    <span>Escopo: {filterStats.contextLabel}</span>
                  </span>
                </div>

                <h3 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                  Matriz Oficial de Consolidação Estatística SIGE 2026/2027
                </h3>

                <p className="text-xs text-slate-500 leading-relaxed max-w-2xl">
                  Consolidação automática em tempo real das 10 abas regulamentares do SIGE para o escopo ativo, pronta para inspeção direta ou exportação oficial.
                </p>
              </div>
            </div>

            {/* Primary Action Buttons */}
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                id="btn-admin-open-sige-viewer"
                onClick={() => setIsSigeViewerOpen(true)}
                className="w-full sm:w-auto h-10 px-4 rounded-xl bg-[#0891b2] hover:bg-[#0e7490] text-white font-bold text-xs shadow-xs transition-all flex items-center justify-center gap-2 cursor-pointer"
                title="Visualizar as 10 abas oficiais do Relatório SIGE 2026/2027"
              >
                <Table className="w-4 h-4 shrink-0" />
                <span>Visualizar Matriz SIGE (10 Abas)</span>
              </button>

              <button
                type="button"
                id="btn-admin-export-sige-excel"
                onClick={handleExportOfficialSige}
                disabled={isExportingSige}
                className="w-full sm:w-auto h-10 px-4 rounded-xl bg-[#002133] hover:bg-[#0b3d5c] text-white font-bold text-xs shadow-xs transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                title={`Baixar planilha oficial ${officialMacroFileName}`}
              >
                <ArrowDownToLine className="w-4 h-4 shrink-0" />
                <span>{isExportingSige ? 'Gerando SIGE...' : 'Baixar Relatório (.xlsx)'}</span>
              </button>
            </div>
          </div>

          {/* Tier 2: Scope Summary Metrics, Official File Badge & Secondary Tools */}
          <div className="px-5 sm:px-6 py-3.5 bg-slate-50/80 border-t border-slate-100 flex flex-col xl:flex-row xl:items-center justify-between gap-3.5">
            {/* Left: Live Scope Counters & Filename Pill */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white border border-slate-200/90 text-slate-700 font-medium shadow-2xs">
                <span className="font-bold text-slate-900">{totalSchools}</span>
                <span className="text-slate-500">Escola{totalSchools === 1 ? '' : 's'}</span>
                <span className="text-slate-300">•</span>
                <span className="font-bold text-slate-900">{totalStudents}</span>
                <span className="text-slate-500">Aluno{totalStudents === 1 ? '' : 's'}</span>
                <span className="text-slate-300">•</span>
                <span className="font-bold text-slate-900">{totalTeachers}</span>
                <span className="text-slate-500">Docente{totalTeachers === 1 ? '' : 's'}</span>
                <span className="text-slate-300">•</span>
                <span className="font-bold text-slate-900">{uniqueTurmas}</span>
                <span className="text-slate-500">Turma{uniqueTurmas === 1 ? '' : 's'}</span>
              </div>

              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 font-mono text-[11px] truncate max-w-xs sm:max-w-md"
                title={officialMacroFileName}
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span className="truncate">{officialMacroFileName}</span>
              </span>
            </div>

            {/* Right: Secondary Export & Audit Actions */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                id="btn-admin-export-sige-html"
                onClick={handleExportOfficialHtml}
                className="h-8 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-semibold text-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                title="Exportar relatório interativo em HTML standalone"
              >
                <Globe className="w-3.5 h-3.5 text-[#002133] shrink-0" />
                <span>Relatório Web (.html)</span>
              </button>

              {onOpenGoogleSheets && (
                <button
                  type="button"
                  onClick={onOpenGoogleSheets}
                  className="h-8 px-3 rounded-lg bg-emerald-50/80 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 font-semibold text-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                  title="Sincronizar com Google Sheets"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span>Google Sheets</span>
                </button>
              )}

              {onOpenExcelExport && (
                <button
                  type="button"
                  onClick={onOpenExcelExport}
                  className="h-8 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-semibold text-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                  title="Abrir Central de Exportação"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-[#002133] shrink-0" />
                  <span>Central de Exportação</span>
                </button>
              )}

              {onOpenAuditLogs && (
                <button
                  type="button"
                  onClick={onOpenAuditLogs}
                  className="h-8 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-semibold text-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                  title="Histórico e Logs de Auditoria"
                >
                  <History className="w-3.5 h-3.5 text-slate-500 shrink-0" />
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

        {/* Metric Cards featuring harmonious equal-height cards with Filter Context */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8 max-w-5xl mx-auto mb-14 items-stretch">
          <StatCardItem
            id="admin-stat-card-alunos"
            card={{
              id: 'alunos',
              title: 'Nº Alunos',
              value: String(totalStudents),
              subtitle: `${totalStudents} alunos · ${filterStats.contextLabel}`,
              icon: 'users',
              isClickable: true,
              actionText: 'Ver alunos',
            }}
            onSelect={onNavigateToStudents}
          />
          <StatCardItem
            id="admin-stat-card-turmas"
            card={{
              id: 'turmas',
              title: 'Nº Turmas',
              value: String(uniqueTurmas),
              subtitle: `${uniqueTurmas} turmas · ${filterStats.contextLabel}`,
              icon: 'home',
              isClickable: false,
            }}
          />
          <StatCardItem
            id="admin-stat-card-escolas"
            card={{
              id: 'escolas',
              title: 'Escolas',
              value: String(totalSchools),
              subtitle: `${totalSchools} escola${totalSchools === 1 ? '' : 's'} · ${filterStats.contextLabel}`,
              icon: 'home',
              isClickable: true,
              actionText: 'Ver escolas',
            }}
            onSelect={onNavigateToSchools}
          />
          <StatCardItem
            id="admin-stat-card-professores"
            card={{
              id: 'professores',
              title: 'Professores',
              value: String(totalTeachers),
              subtitle: `${totalTeachers} professores · ${filterStats.contextLabel}`,
              icon: 'user',
              isClickable: true,
              actionText: 'Ver professores',
            }}
            onSelect={onNavigateToTeachers}
          />
        </div>

        {/* Dynamic Analytics Grid with Animated Interactive Charts & Drill-Down */}
        <div className="space-y-8 mb-14">
          {/* Row 1: [Alunos - Donut], [Desempenho - Colunas], [Presença - Área] */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 sm:gap-8">
            {/* Chart 1: [Alunos] (Gênero) */}
            <GenderDonutChart
              femaleCount={femaleStudentsCount}
              maleCount={maleStudentsCount}
              totalCount={totalStudents}
              title="Corpo Discente por Gênero"
              badgeText="Alunos"
              subtitle={`Total: ${totalStudents.toLocaleString('pt-PT')} estudantes (${filterStats.contextLabel})`}
              onSelectGender={(gender) => {
                openFilter({
                  type: 'gender',
                  value: gender,
                  title: `Estudantes do Gênero ${gender}`,
                  subtitle: `Escopo ativo: ${filterStats.contextLabel}`,
                });
              }}
            />

            {/* Chart 2: [Desempenho das escolas] */}
            <PerformanceBarChart
              data={performanceChartData}
              title="Desempenho Acadêmico"
              badgeText="Desempenho"
              subtitle={`Taxa média de aprovação: ${overallApprovalRate}% (${filterStats.contextLabel})`}
              targetRate={80}
              onOpenDrillDown={(period) => {
                openFilter({
                  type: 'performance',
                  value: 'aprovados',
                  title: `Desempenho Acadêmico • ${period}`,
                  subtitle: `Alunos avaliados no escopo: ${filterStats.contextLabel}`,
                });
              }}
            />

            {/* Chart 3: [Presença] */}
            <AttendanceAreaChart
              data={attendanceChartData}
              title="Presença & Assiduidade"
              badgeText="Presença"
              subtitle={`Presença média: ${averageAttendanceRate}% (${filterStats.contextLabel})`}
              averageRate={averageAttendanceRate}
              onOpenDrillDown={(period) => {
                openFilter({
                  type: 'attendance',
                  value: 'alto',
                  title: `Presença & Assiduidade • ${period}`,
                  subtitle: `Registos de frequência em ${filterStats.contextLabel}`,
                });
              }}
            />
          </div>

          {/* Row 2: Regularização Documental Global & Diagnóstico Prioritário */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-8">
            {/* Chart 4: [Alunos com documentos - Donut de Regularidade Civil] */}
            <DocumentStatusChart
              totalWithDocs={totalStudentsWithDocs}
              totalWithoutDocs={totalStudentsWithoutDocs}
              femaleWithDocs={femaleWithDocs}
              maleWithDocs={maleWithDocs}
              femaleWithoutDocs={femaleWithoutDocs}
              maleWithoutDocs={maleWithoutDocs}
              title="Cidadania & Registo Civil"
              badgeText="Alunos com documentos"
              subtitle={`Proporção regularizada (${filterStats.contextLabel})`}
              isFocusWithoutDocs={false}
              onSelectDocStatus={(status) => {
                openFilter({
                  type: 'docs',
                  value: status,
                  title:
                    status === 'com_docs'
                      ? 'Alunos com Documentação Regularizada'
                      : 'Alunos Pendentes de Documentação Civil',
                  subtitle: `Escopo ativo: ${filterStats.contextLabel}`,
                });
              }}
            />

            {/* Chart 5: [Alunos sem documentos - Colunas de Intervenção Prioritária] */}
            <DocumentStatusChart
              totalWithDocs={totalStudentsWithDocs}
              totalWithoutDocs={totalStudentsWithoutDocs}
              femaleWithDocs={femaleWithDocs}
              maleWithDocs={maleWithDocs}
              femaleWithoutDocs={femaleWithoutDocs}
              maleWithoutDocs={maleWithoutDocs}
              title="Apoio Social & Regularização"
              badgeText="Alunos sem documentos"
              subtitle={`Decomposição por gênero de alunos pendentes (${filterStats.contextLabel})`}
              isFocusWithoutDocs={true}
              onSelectDocStatus={(status) => {
                openFilter({
                  type: 'docs',
                  value: status,
                  title:
                    status === 'sem_docs'
                      ? 'Alunos Pendentes de Documentação Civil'
                      : 'Alunos com Documentação Regularizada',
                  subtitle: `Escopo ativo: ${filterStats.contextLabel}`,
                });
              }}
            />
          </div>
        </div>

        {/* Quadro Comparativo por Unidade Escolar da Rede */}
        <section
          id="admin-network-schools-breakdown"
          className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden"
        >
          <div className="p-5 sm:p-6 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#002133] text-white flex items-center justify-center shrink-0">
                <Building2 className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                    Quadro Estatístico Comparativo por Unidade Escolar
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                    {schoolComparativeRows.length} escola{schoolComparativeRows.length === 1 ? '' : 's'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Indicadores reais calculados por escola com isolamento canónico de alunos, turmas, salas e corpo docente. Clique numa escola para filtrar toda a página para ela.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={schoolTableSearch}
                  onChange={(e) => setSchoolTableSearch(e.target.value)}
                  placeholder="Filtrar escola na tabela..."
                  className="w-full h-9 pl-8 pr-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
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
                  className="h-9 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold shrink-0 cursor-pointer transition-colors"
                >
                  Ver Todas ({unifiedDataset.schools.length})
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/90 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3.5 px-4">Unidade Escolar</th>
                  <th className="py-3.5 px-3 text-center">Alunos (MF / F)</th>
                  <th className="py-3.5 px-3 text-center">Doc. Civil (C / S)</th>
                  <th className="py-3.5 px-3 text-center">Turmas</th>
                  <th className="py-3.5 px-3 text-center">Salas</th>
                  <th className="py-3.5 px-3 text-center">Docentes</th>
                  <th className="py-3.5 px-3 text-center">Aproveitamento</th>
                  <th className="py-3.5 px-3 text-center">Assiduidade</th>
                  <th className="py-3.5 px-4 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {schoolComparativeRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-400">
                      Nenhuma unidade escolar encontrada para os critérios pesquisados.
                    </td>
                  </tr>
                ) : (
                  schoolComparativeRows.map((row) => {
                    const isFocused =
                      !filters.schools.includes('all') &&
                      filters.schools.length === 1 &&
                      (filters.schools[0] === row.school.id ||
                        filters.schools[0] === row.school.name);

                    return (
                      <tr
                        key={row.school.id}
                        className={`transition-colors ${
                          isFocused ? 'bg-blue-50/60' : 'hover:bg-slate-50/80'
                        }`}
                      >
                        <td className="py-3.5 px-4 max-w-xs">
                          <div className="flex items-start gap-2.5">
                            <SchoolIcon className="w-4 h-4 text-[#002133] shrink-0 mt-0.5" />
                            <div className="min-w-0">
                              <p className="font-bold text-slate-900 truncate" title={row.school.name}>
                                {row.school.name}
                              </p>
                              <p className="text-[11px] text-slate-500 truncate">
                                Dir.: {row.school.directorName || 'A Designar'} ·{' '}
                                <span className="font-mono text-[10px]">
                                  {row.school.codigoSIGE || 'SIGE'}
                                </span>
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-center">
                          <span className="font-bold text-slate-900">{row.studentsCount}</span>
                          <span className="text-slate-400 mx-1">/</span>
                          <span className="text-violet-700 font-semibold" title="Alunas (Feminino)">
                            {row.femaleCount} F
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-center">
                          <span
                            className="inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold text-[11px]"
                            title="Com documento civil"
                          >
                            {row.withDocs}
                          </span>
                          <span className="text-slate-300 mx-1">/</span>
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 rounded font-bold text-[11px] ${
                              row.withoutDocs > 0
                                ? 'bg-amber-50 text-amber-700'
                                : 'bg-slate-50 text-slate-400'
                            }`}
                            title="Sem documento civil"
                          >
                            {row.withoutDocs}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-center font-bold text-slate-800">
                          {row.turmasCount}
                        </td>
                        <td className="py-3.5 px-3 text-center font-medium text-slate-600">
                          {row.roomsCount}
                        </td>
                        <td className="py-3.5 px-3 text-center font-bold text-slate-800">
                          {row.teachersCount}
                        </td>
                        <td className="py-3.5 px-3 text-center">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold ${
                              row.approvalPct >= 75
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : row.approvalPct >= 50
                                ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                : 'bg-rose-50 text-rose-700 border border-rose-200'
                            }`}
                          >
                            {row.approvalPct}%
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-center font-semibold text-slate-700">
                          {row.attendancePct}%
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
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                              isFocused
                                ? 'bg-[#f75142] text-white shadow-2xs'
                                : 'bg-slate-100 hover:bg-[#002133] text-slate-700 hover:text-white'
                            }`}
                          >
                            {isFocused ? (
                              <>
                                <Filter className="w-3 h-3" />
                                <span>Filtrada (Ver Rede)</span>
                              </>
                            ) : (
                              <>
                                <Eye className="w-3 h-3" />
                                <span>Focar Escola</span>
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
                  <tr className="bg-slate-100/90 border-t-2 border-slate-200 text-xs font-bold text-slate-900">
                    <td className="py-3.5 px-4">
                      TOTAL CONSOLIDADO ({schoolComparativeRows.length} Escolas)
                    </td>
                    <td className="py-3.5 px-3 text-center">
                      {totalStudents} / <span className="text-violet-700">{femaleStudentsCount} F</span>
                    </td>
                    <td className="py-3.5 px-3 text-center">
                      <span className="text-emerald-700">{totalStudentsWithDocs}</span> /{' '}
                      <span className="text-amber-700">{totalStudentsWithoutDocs}</span>
                    </td>
                    <td className="py-3.5 px-3 text-center">{uniqueTurmas}</td>
                    <td className="py-3.5 px-3 text-center">
                      {schoolComparativeRows.reduce((acc, r) => acc + r.roomsCount, 0)}
                    </td>
                    <td className="py-3.5 px-3 text-center">{totalTeachers}</td>
                    <td className="py-3.5 px-3 text-center">{overallApprovalRate}%</td>
                    <td className="py-3.5 px-3 text-center">{averageAttendanceRate}%</td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setIsSigeViewerOpen(true)}
                        className="text-[11px] font-bold text-[#0891b2] hover:underline cursor-pointer"
                      >
                        Abrir Matriz SIGE →
                      </button>
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>
      </div>

      <SigeOfficialViewerModal
        isOpen={isSigeViewerOpen}
        onClose={() => setIsSigeViewerOpen(false)}
        schools={filterStats.filteredSchools}
        teachers={filterStats.filteredTeachers}
        directors={filterStats.filteredDirectors}
        students={filterStats.filteredStudents}
        onOpenGoogleSheets={onOpenGoogleSheets}
      />
    </div>
  );
};
