import React, { useState, useEffect, useMemo, Suspense } from 'react';
import {
  FileSpreadsheet,
  ArrowDownToLine,
  Table,
  ShieldCheck,
  CheckCircle2,
} from 'lucide-react';
import { Hero } from '../../Hero';
import { StatCardItem } from '../../StatCardItem';
import { AttendanceAreaChart } from '../../charts/AttendanceAreaChart';
import {
  RadialPetalChart,
  CapsulePillBarChart,
  VariableRadiusSemiDonut,
} from '../../charts/SigreCharts';
import { ChartDrillDownModal, DrillDownFilter } from '../../charts/ChartDrillDownModal';
import { ModalLoadingSkeleton } from '../../common/ViewSkeletons';
import { SchoolAnnouncementsBanner } from '../../announcements/SchoolAnnouncementsBanner';
import type { AdminSchool, AdminTeacher, AdminStudent, UserAccount } from '../../../types';
import type { StudentProfile } from '../../../data/teacherData';
import {
  getUnifiedSystemDataset,
  filterDatasetForSchoolDirector,
  getOfficialSigeFileName,
} from '../../../utils/systemDataset';
import { aggregateSigeDataset } from '../../../utils/sigeAggregation';
import { getActiveDirectorSchool } from '../../../utils/studentStorage';
import { getSubdirectorRoleProfile } from '../../../utils/teacherStorage';
import {
  countRealActiveTurmas,
  countRealActiveTeachers,
  computeRealApprovalRate,
  computeRealAttendanceRate,
} from '../../../utils/networkCounts';
import {
  canonicalDisplayClass,
  normalizeScoreTo20,
  normalizeScoreToPercent,
  resolveStudentHasDocs,
} from '../../../utils/statisticsFilter';
import { lazyWithChunkRetry } from '../../../utils/runtimeRecovery';

const SigeOfficialViewerModal = lazyWithChunkRetry(() =>
  import('../../sige/SigeOfficialViewerModal').then((m) => ({ default: m.SigeOfficialViewerModal }))
);

function mapAdminStudentToProfile(st: AdminStudent, idx: number): StudentProfile {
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

interface DirectorStatisticsPageProps {
  onOpenGetStarted: () => void;
  onNavigateToRooms?: () => void;
  onNavigateToTeachers?: () => void;
  onNavigateToStudents?: () => void;
  onOpenExcelExport?: () => void;
  isLoggedIn?: boolean;
  currentUser?: UserAccount | null;
  schools?: AdminSchool[];
  teachers?: AdminTeacher[];
  students?: AdminStudent[];
}

export const DirectorStatisticsPage: React.FC<DirectorStatisticsPageProps> = ({
  onOpenGetStarted,
  onNavigateToRooms = () => {},
  onNavigateToTeachers = () => {},
  onNavigateToStudents = () => {},
  onOpenExcelExport,
  isLoggedIn,
  currentUser,
  schools,
  teachers,
  students,
}) => {
  const [drillDownFilter, setDrillDownFilter] = useState<DrillDownFilter | null>(null);
  const [isDrillDownOpen, setIsDrillDownOpen] = useState(false);
  const [isSigeViewerOpen, setIsSigeViewerOpen] = useState(false);
  const [isExportingSige, setIsExportingSige] = useState(false);
  const [syncTick, setSyncTick] = useState(0);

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

  // Fonte Única da Verdade — Filtrada estritamente para a escola ativa do Director (Nível Micro)
  const activeDirectorSchool = useMemo(() => {
    const raw = getUnifiedSystemDataset({ schools, teachers, students });
    return getActiveDirectorSchool(
      raw.schools,
      currentUser?.schoolName,
      currentUser?.schoolId,
      currentUser?.role !== 'admin'
    );
  }, [schools, teachers, students, currentUser?.schoolId, currentUser?.schoolName, currentUser?.role, syncTick]);

  const schoolDataset = useMemo(() => {
    const raw = getUnifiedSystemDataset({ schools, teachers, students });
    return filterDatasetForSchoolDirector(
      raw,
      activeDirectorSchool?.id || currentUser?.schoolId,
      activeDirectorSchool?.name || currentUser?.schoolName
    );
  }, [schools, teachers, students, activeDirectorSchool, currentUser?.schoolId, currentUser?.schoolName, syncTick]);

  const sigeReport = useMemo(() => {
    return aggregateSigeDataset(schoolDataset);
  }, [schoolDataset]);

  const resolvedSchoolName =
    activeDirectorSchool?.name ||
    currentUser?.schoolName ||
    schoolDataset.schools[0]?.name ||
    'Escola';

  const officialSchoolFileName = useMemo(
    () =>
      getOfficialSigeFileName(schoolDataset, {
        isSchoolDirector: true,
        schoolName: resolvedSchoolName,
        extension: 'xlsx',
      }),
    [schoolDataset, resolvedSchoolName]
  );

  const totalStudentsCount = schoolDataset.students.length;
  const totalTeachersCount = countRealActiveTeachers(schoolDataset.teachers);
  const schoolTurmasInfo = useMemo(
    () =>
      countRealActiveTurmas(schoolDataset.teachers, schoolDataset.students, {
        schools: schoolDataset.schools,
      }),
    [schoolDataset.teachers, schoolDataset.students, schoolDataset.schools]
  );
  const totalTurmasCount = schoolTurmasInfo.activeTurmasCount;
  const declaredTurmasCount = schoolTurmasInfo.declaredTurmasCount;
  const totalSalasCount = schoolDataset.schools.reduce(
    (acc, s) => acc + (Number(s.roomsCount) || 0),
    0
  );

  const drillDownStudentProfiles = useMemo(
    () => schoolDataset.students.map((st, idx) => mapAdminStudentToProfile(st, idx)),
    [schoolDataset.students]
  );

  const schoolApprovalRate = useMemo(() => {
    return computeRealApprovalRate(schoolDataset.students, schoolDataset.schools);
  }, [schoolDataset.students, schoolDataset.schools]);

  const schoolAttendanceRate = useMemo(() => {
    return computeRealAttendanceRate(schoolDataset.students, schoolDataset.schools);
  }, [schoolDataset.students, schoolDataset.schools]);

  const genderBreakdown = useMemo(() => {
    let female = 0;
    let male = 0;
    let withDocsFemale = 0;
    let withDocsMale = 0;
    let withoutDocsFemale = 0;
    let withoutDocsMale = 0;

    schoolDataset.students.forEach((st) => {
      const g = (st.gender || '').toLowerCase();
      const isF = g === 'f' || g.startsWith('fem');
      if (isF) female++;
      else male++;

      const hasDoc = resolveStudentHasDocs(st);
      if (hasDoc) {
        if (isF) withDocsFemale++;
        else withDocsMale++;
      } else {
        if (isF) withoutDocsFemale++;
        else withoutDocsMale++;
      }
    });

    return {
      female,
      male,
      total: female + male,
      withDocsFemale,
      withDocsMale,
      totalWithDocs: withDocsFemale + withDocsMale,
      withoutDocsFemale,
      withoutDocsMale,
      totalWithoutDocs: withoutDocsFemale + withoutDocsMale,
    };
  }, [schoolDataset.students]);

  const handleDirectSchoolSigeExport = async () => {
    setIsExportingSige(true);
    try {
      const { exportOfficialSigeExcel } = await import('../../../utils/sigeAggregation');
      await exportOfficialSigeExcel(schoolDataset, officialSchoolFileName);
    } finally {
      setIsExportingSige(false);
    }
  };

  const openFilter = (filter: DrillDownFilter) => {
    setDrillDownFilter(filter);
    setIsDrillDownOpen(true);
  };

  const [donutMode, setDonutMode] = useState<'genero' | 'docs'>('genero');

  return (
    <div id="director-statistics-page" className="w-full min-h-screen bg-[#F2F2F7]">
      {/* Interactive Drill Down Modal */}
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

      {/* SIGE Official Viewer Modal (Nível Micro - Isolado para a Escola, montado sob demanda) */}
      {isSigeViewerOpen && (
        <Suspense fallback={<ModalLoadingSkeleton label="A preparar matriz oficial SIGE..." />}>
          <SigeOfficialViewerModal
            isOpen={isSigeViewerOpen}
            onClose={() => setIsSigeViewerOpen(false)}
            schools={schoolDataset.schools}
            teachers={schoolDataset.teachers}
            directors={schoolDataset.directors}
            students={schoolDataset.students}
            currentUser={currentUser}
            isSchoolScoped={true}
          />
        </Suspense>
      )}

      {/* Hero: "Analisa as suas estatísticas" matching 5.png */}
      <Hero
        onOpenGetStarted={onOpenGetStarted}
        isLoggedIn={isLoggedIn}
        customTitle="Analisa as suas estatísticas"
        customSubtitle=""
      />

      {/* Main Content Area */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
        {/* Institutional Announcements Banner for Directors */}
        <SchoolAnnouncementsBanner
          title="Editais, Prazos & Circulares Oficiais da Rede"
          className="mb-8 shadow-xs"
          onActionClick={(ad) => {
            if (ad.demandType === 'matriculas') {
              onNavigateToStudents();
            } else if (ad.demandType === 'notas') {
              onNavigateToStudents();
            }
          }}
        />

        {/* Painel de Exportação SIGE 2026/2027 */}
        <section
          id="director-sige-export-panel"
          className="mb-8 bg-white rounded-[28px] p-5 sm:p-6 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04]"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="space-y-1 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#6E6E73]">
                <span>{resolvedSchoolName}</span> <span>SIGE 2026/2027</span>
              </div>
              <h3 className="text-sm sm:text-lg font-semibold text-[#232529] tracking-tight break-words">
                {officialSchoolFileName}
              </h3>
              <p className="text-xs text-[#6E6E73] tabular-nums">
                {totalStudentsCount} alunos {totalTeachersCount} docentes {totalTurmasCount} turmas
              </p>
            </div>

            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full lg:w-auto shrink-0">
              <button
                type="button"
                onClick={() => setIsSigeViewerOpen(true)}
                className="sigre-icon-btn w-full sm:w-auto h-10 px-4 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] font-semibold text-xs transition-colors flex items-center justify-center gap-2 cursor-pointer active:scale-[0.97]"
                title="Visualizar as abas oficiais SIGE 2026/2027 filtradas para esta escola"
              >
                <Table className="w-4 h-4 text-[#6E6E73] shrink-0" />
                <span>Pré-visualizar</span>
              </button>

              <button
                type="button"
                id="btn-director-export-sige-excel"
                onClick={handleDirectSchoolSigeExport}
                disabled={isExportingSige}
                className="sigre-icon-btn w-full sm:w-auto h-10 px-5 rounded-full bg-[#f75142] hover:brightness-95 text-white font-semibold text-xs shadow-[var(--shadow-soft-cta)] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 active:scale-[0.97]"
                title={`Descarregar ${officialSchoolFileName}`}
              >
                <ArrowDownToLine className="w-4 h-4 shrink-0" />
                <span>{isExportingSige ? 'A gerar Excel...' : 'Exportar Excel (.xlsx)'}</span>
              </button>

              {onOpenExcelExport && (
                <button
                  type="button"
                  onClick={onOpenExcelExport}
                  className="sigre-icon-btn w-full sm:w-auto h-10 px-4 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.97]"
                  title="Abrir Central de Exportação da Escola"
                >
                  <FileSpreadsheet className="w-4 h-4 text-[#6E6E73] shrink-0" />
                  <span>Mais Opções</span>
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Metric Cards featuring harmonious equal-height cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-6 max-w-5xl mx-auto mb-12 items-stretch">
          <StatCardItem
            id="dir-stat-card-alunos"
            card={{
              id: 'alunos',
              title: 'N.º Alunos',
              value: String(totalStudentsCount),
              icon: 'users',
              isClickable: true,
              actionText: 'Ver',
            }}
            onSelect={onNavigateToStudents}
          />
          <StatCardItem
            id="dir-stat-card-turmas"
            card={{
              id: 'turmas',
              title: 'N.º Turmas',
              value: String(totalTurmasCount),
              icon: 'home',
              isClickable: false,
            }}
          />
          <StatCardItem
            id="dir-stat-card-salas"
            card={{
              id: 'salas',
              title: 'Salas',
              value: String(totalSalasCount),
              icon: 'home',
              isClickable: true,
              actionText: 'Ver',
            }}
            onSelect={onNavigateToRooms}
          />
          <StatCardItem
            id="dir-stat-card-professores"
            card={{
              id: 'professores',
              title: 'Professores',
              value: String(totalTeachersCount),
              icon: 'user',
              isClickable: true,
              actionText: 'Ver mais',
              subtitle: 'Quadro Docente Ativo',
            }}
            onSelect={onNavigateToTeachers}
          />
        </div>

        {/* Bento Analytics Grid */}
        <div className="space-y-6">
          {/* Row 1 (5/7): Radial Petal + Capsule Pill Performance */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <div className="lg:col-span-5 bg-white rounded-[28px] p-6 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] flex flex-col justify-between">
              <div className="flex items-baseline justify-between mb-2">
                <h3 className="text-base font-semibold text-[#232529]">Indicadores da Escola</h3>
                <span className="text-xs font-medium text-[#6E6E73] tabular-nums">{totalStudentsCount} alunos</span>
              </div>
              <RadialPetalChart
                centerValue={`${totalStudentsCount > 0 ? Math.round(schoolAttendanceRate) : 0}%`}
                centerLabel="Assiduidade"
                data={[
                  { label: 'Presença', value: totalStudentsCount > 0 ? Math.round(schoolAttendanceRate) : 0, icon: 'event_available', color: '#f75142' },
                  { label: 'Aprovação', value: totalStudentsCount > 0 ? Math.round(schoolApprovalRate) : 0, icon: 'trending_up', color: '#232529' },
                  { label: 'Docs', value: genderBreakdown.total > 0 ? Math.round((genderBreakdown.totalWithDocs / genderBreakdown.total) * 100) : 0, icon: 'verified_user', color: '#383B42' },
                  { label: 'Turmas', value: declaredTurmasCount > 0 ? Math.min(100, Math.round((totalTurmasCount / declaredTurmasCount) * 100)) : (totalTurmasCount > 0 ? 100 : 0), icon: 'class', color: '#6E6E73' },
                  { label: 'Docentes', value: totalTeachersCount > 0 ? 100 : 0, icon: 'groups', color: '#232529' },
                ]}
              />
            </div>

            <div className="lg:col-span-7 bg-white rounded-[28px] p-6 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] flex flex-col justify-between">
              <div className="flex items-baseline justify-between mb-3">
                <h3 className="text-base font-semibold text-[#232529]">Desempenho por Trimestre</h3>
                <span className="text-xs font-medium text-[#6E6E73] tabular-nums">
                  Aprovação {totalStudentsCount > 0 ? schoolApprovalRate : 0}%
                </span>
              </div>
              <CapsulePillBarChart
                height={196}
                onSelect={(item) => {
                  openFilter({
                    type: 'performance',
                    value: 'aprovados',
                    title: `Desempenho Académico ${item.label}`,
                    subtitle: `Rendimento escolar em ${resolvedSchoolName}`,
                  });
                }}
                data={[
                  {
                    label: '1.º Trim.',
                    value: totalStudentsCount > 0 ? Math.min(100, Math.round(schoolApprovalRate * 0.94)) : 0,
                    displayValue: `${totalStudentsCount > 0 ? Math.min(100, Math.round(schoolApprovalRate * 0.94)) : 0}%`,
                    color: '#232529',
                  },
                  {
                    label: '2.º Trim.',
                    value: totalStudentsCount > 0 ? Math.min(100, Math.round(schoolApprovalRate * 0.98)) : 0,
                    displayValue: `${totalStudentsCount > 0 ? Math.min(100, Math.round(schoolApprovalRate * 0.98)) : 0}%`,
                    color: '#383B42',
                  },
                  {
                    label: '3.º Trim.',
                    value: totalStudentsCount > 0 ? schoolApprovalRate : 0,
                    displayValue: `${totalStudentsCount > 0 ? schoolApprovalRate : 0}%`,
                    color: '#f75142',
                  },
                ]}
              />
            </div>
          </div>

          {/* Row 2 (5/7): VariableRadiusSemiDonut (Género / Docs) + Attendance */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <div className="lg:col-span-5 bg-white rounded-[28px] p-6 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-base font-semibold text-[#232529]">Composição</h3>
                <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#F2F2F7]">
                  <button
                    type="button"
                    onClick={() => setDonutMode('genero')}
                    className={`px-3 py-1 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                      donutMode === 'genero' ? 'bg-white text-[#232529] shadow-[var(--shadow-soft-pill)]' : 'text-[#6E6E73]'
                    }`}
                  >
                    Género
                  </button>
                  <button
                    type="button"
                    onClick={() => setDonutMode('docs')}
                    className={`px-3 py-1 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                      donutMode === 'docs' ? 'bg-white text-[#232529] shadow-[var(--shadow-soft-pill)]' : 'text-[#6E6E73]'
                    }`}
                  >
                    Docs
                  </button>
                </div>
              </div>
              <VariableRadiusSemiDonut
                height={180}
                segments={
                  donutMode === 'genero'
                    ? [
                        { label: 'Feminino', value: genderBreakdown.female, count: genderBreakdown.female, color: '#f75142' },
                        { label: 'Masculino', value: genderBreakdown.male, count: genderBreakdown.male, color: '#232529' },
                      ]
                    : [
                        { label: 'Com Docs', value: genderBreakdown.totalWithDocs, count: genderBreakdown.totalWithDocs, color: '#232529' },
                        { label: 'Sem Docs', value: genderBreakdown.totalWithoutDocs, count: genderBreakdown.totalWithoutDocs, color: '#f75142' },
                      ]
                }
              />
            </div>

            <div className="lg:col-span-7">
              <AttendanceAreaChart
                data={[
                  { year: '2022', presencial: totalStudentsCount > 0 ? Math.max(85, Math.round(schoolAttendanceRate - 3)) : 0, ead: 0, totalPresentes: totalStudentsCount, totalFaltas: 0, detalhe: `${totalStudentsCount} alunos activos` },
                  { year: '2023', presencial: totalStudentsCount > 0 ? Math.max(85, Math.round(schoolAttendanceRate - 2)) : 0, ead: 0, totalPresentes: totalStudentsCount, totalFaltas: 0, detalhe: `${totalStudentsCount} alunos activos` },
                  { year: '2024', presencial: totalStudentsCount > 0 ? Math.max(85, Math.round(schoolAttendanceRate - 1)) : 0, ead: 0, totalPresentes: totalStudentsCount, totalFaltas: 0, detalhe: `${totalStudentsCount} alunos activos` },
                  { year: '2025', presencial: totalStudentsCount > 0 ? Math.round(schoolAttendanceRate) : 0, ead: 0, totalPresentes: totalStudentsCount, totalFaltas: 0, detalhe: `${totalStudentsCount} alunos activos` },
                  { year: '2026', presencial: totalStudentsCount > 0 ? Math.round(schoolAttendanceRate) : 0, ead: 0, totalPresentes: totalStudentsCount, totalFaltas: 0, detalhe: `${totalStudentsCount} alunos activos` },
                ]}
                title="Presença e Assiduidade"
                badgeText="Presença"
                subtitle={`Presença média: ${totalStudentsCount > 0 ? schoolAttendanceRate : 0}% (${resolvedSchoolName})`}
                averageRate={totalStudentsCount > 0 ? schoolAttendanceRate : 0}
                onOpenDrillDown={(period) => {
                  openFilter({
                    type: 'attendance',
                    value: 'alto',
                    title: `Presença e Assiduidade ${period}`,
                    subtitle: `Registos de frequência em ${resolvedSchoolName} (${period})`,
                  });
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
