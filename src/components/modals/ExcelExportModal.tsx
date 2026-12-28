import React, { useState, useEffect, useMemo } from 'react';
import {
  FileSpreadsheet,
  Download,
  GraduationCap,
  Users,
  UserCheck,
  School,
  CheckCircle2,
  Table,
  Layers,
  ArrowDownToLine,
  Globe,
  ShieldCheck,
} from 'lucide-react';
import { ModalShell, StatusPill } from '../ui/SigrePrimitives';
import type { AdminSchool, AdminTeacher, AdminDirector, AdminStudent, UserAccount } from '../../types';
import {
  exportConsolidatedExcel,
  exportTeachersExcel,
  exportDirectorsExcel,
  exportStudentsExcel,
  exportSchoolsExcel,
  getUnifiedSystemDataset,
  filterDatasetForSchoolDirector,
  getOfficialSigeFileName,
  exportOfficialSigeExcel,
  exportStandaloneSigeHtml,
} from '../../utils/excelExport';
import { SigeDataEntryModal } from './SigeDataEntryModal';
import { SigeOfficialViewerModal } from '../sige/SigeOfficialViewerModal';
import { isSubdirectorOrNonTeachingRole } from '../../utils/teacherStorage';
import { getActiveDirectorSchool } from '../../utils/studentStorage';
import { InlineProgressBar } from '../ui/InlineProgressBar';
import { subscribeActionProgress, type ActionProgressTask } from '../../utils/actionProgress';

interface ExcelExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  schools?: AdminSchool[];
  teachers?: AdminTeacher[];
  directors?: AdminDirector[];
  students?: AdminStudent[];
  currentUser?: UserAccount | null;
  onOpenGoogleSheets?: () => void;
  activeRole?: 'admin' | 'diretor' | 'professor';
  isSchoolScoped?: boolean;
}

export const ExcelExportModal: React.FC<ExcelExportModalProps> = ({
  isOpen,
  onClose,
  schools,
  teachers,
  directors,
  students,
  currentUser,
  onOpenGoogleSheets,
  activeRole,
  isSchoolScoped,
}) => {
  const [downloadingType, setDownloadingType] = useState<string | null>(null);
  const [isSigeDataEntryOpen, setIsSigeDataEntryOpen] = useState(false);
  const [isSigeViewerOpen, setIsSigeViewerOpen] = useState(false);
  const [syncTick, setSyncTick] = useState(0);
  const [activeExportTask, setActiveExportTask] = useState<ActionProgressTask | null>(null);

  useEffect(() => {
    return subscribeActionProgress((tasks) => {
      const excelTask = tasks.find((t) => t.category === 'excel' || t.category === 'csv');
      setActiveExportTask(excelTask || null);
    });
  }, []);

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

  const isSchoolDirector = Boolean(
    isSchoolScoped ||
      currentUser?.role === 'diretor' ||
      currentUser?.role === 'professor' ||
      activeRole === 'diretor'
  );

  const dataset = useMemo(() => {
    const raw = getUnifiedSystemDataset({ schools, teachers, directors, students });
    if (isSchoolDirector) {
      const targetSchool =
        schools && schools.length === 1
          ? schools[0]
          : getActiveDirectorSchool(
              raw.schools,
              currentUser?.schoolName,
              currentUser?.schoolId,
              Boolean(currentUser && currentUser.role !== 'admin')
            );
      return filterDatasetForSchoolDirector(
        raw,
        targetSchool?.id || currentUser?.schoolId,
        targetSchool?.name || currentUser?.schoolName
      );
    }
    return raw;
  }, [
    schools,
    teachers,
    directors,
    students,
    isSchoolDirector,
    currentUser?.schoolId,
    currentUser?.schoolName,
    currentUser?.role,
    isOpen,
    syncTick,
  ]);

  if (!isOpen) return null;

  const resolvedSchoolName =
    dataset.schools[0]?.name ||
    currentUser?.schoolName ||
    'Escola';

  const officialExcelFileName = getOfficialSigeFileName(dataset, {
    isSchoolDirector,
    schoolName: resolvedSchoolName,
    extension: 'xlsx',
  });

  const officialHtmlFileName = getOfficialSigeFileName(dataset, {
    isSchoolDirector,
    schoolName: resolvedSchoolName,
    extension: 'html',
  });

  const totalTeachers = dataset.teachers.filter((t) => !isSubdirectorOrNonTeachingRole(t)).length;
  const totalDirectors = dataset.directors.length;
  const totalStudents = dataset.students.length;
  const totalSchools = dataset.schools.length;
  const totalRecords = totalTeachers + totalDirectors + totalStudents + totalSchools;

  const handleExportOfficialSige = async () => {
    setDownloadingType('sige_official');
    try {
      await exportOfficialSigeExcel(dataset, officialExcelFileName);
    } finally {
      setDownloadingType(null);
    }
  };

  const handleExportHtmlSige = async () => {
    setDownloadingType('sige_html');
    try {
      await exportStandaloneSigeHtml(dataset, officialHtmlFileName);
    } finally {
      setDownloadingType(null);
    }
  };

  const handleExportAll = async () => {
    setDownloadingType('all');
    try {
      await exportConsolidatedExcel(dataset);
    } finally {
      setDownloadingType(null);
    }
  };

  const handleExportTeachers = async () => {
    setDownloadingType('teachers');
    try {
      await exportTeachersExcel(dataset.teachers);
    } finally {
      setDownloadingType(null);
    }
  };

  const handleExportDirectors = async () => {
    setDownloadingType('directors');
    try {
      await exportDirectorsExcel(dataset.directors);
    } finally {
      setDownloadingType(null);
    }
  };

  const handleExportStudents = async () => {
    setDownloadingType('students');
    try {
      await exportStudentsExcel(dataset.students);
    } finally {
      setDownloadingType(null);
    }
  };

  const handleExportSchools = async () => {
    setDownloadingType('schools');
    try {
      await exportSchoolsExcel(dataset.schools);
    } finally {
      setDownloadingType(null);
    }
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title={
        isSchoolDirector
          ? `Exportação Institucional da Escola — ${resolvedSchoolName}`
          : 'Central de Exportação de Dados (Consolidado Municipal)'
      }
      icon={<FileSpreadsheet className="w-5 h-5" />}
      size="lg"
      headerRight={
        <StatusPill tone="neutral">
          {isSchoolDirector ? 'Isolamento da Escola' : '100% da Rede Municipal'}
        </StatusPill>
      }
      footer={
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#6E6E73] w-full">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#232529] shrink-0" />
            <span>
              Total de Registos Compilados: <strong className="text-[#232529] font-mono">{totalRecords}</strong>
            </span>
          </div>

          <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
            {onOpenGoogleSheets && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenGoogleSheets();
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[#232529] bg-[#F3F5F8] hover:bg-[#E8E8ED] font-semibold text-xs transition-colors cursor-pointer"
                title="Sincronizar com a sua conta Google Sheets"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#232529]" />
                <span>Abrir no Google Sheets</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] font-semibold text-xs transition-colors cursor-pointer"
            >
              Fechar Janela
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        <InlineProgressBar
          active={Boolean(downloadingType || activeExportTask)}
          progress={activeExportTask?.progress ?? 24}
          label={activeExportTask?.detail || activeExportTask?.label || 'A gerar e descarregar ficheiro...'}
        />

        {/* ZONA 1: RELATÓRIO OFICIAL SIGE */}
        <section className="bg-[#F8F9FA] rounded-[20px] p-5 sm:p-6 ring-1 ring-[#E8E8ED] relative">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#E05A4F]/10 text-[#E05A4F] text-[11px] font-semibold mb-2">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#E05A4F]" />
                  <span>
                    {isSchoolDirector
                      ? `Visão Institucional Dedicada — ${resolvedSchoolName}`
                      : 'Visão Consolidada — Direcção Municipal de Educação (GEPE)'}
                  </span>
                </div>
                <h3 className="text-base sm:text-lg font-bold text-[#232529] tracking-tight break-all font-mono">
                  {officialExcelFileName}
                </h3>
                <p className="text-xs text-[#6E6E73] mt-1 max-w-2xl leading-relaxed">
                  {isSchoolDirector
                    ? `Recorte exato da Fonte Única da Verdade para a unidade "${resolvedSchoolName}". Espelha o layout oficial de colunas e separadores do SIGE 2026/2027 com alunos, professores, turmas e estatísticas desta escola.`
                    : 'Consolida 100% dos dados de todas as escolas sob jurisdição municipal em tempo real (efectivo total de alunos, corpo docente completo, infra-estruturas e pedidos de vagas aprovados).'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setIsSigeViewerOpen(true)}
                className="h-11 px-5 rounded-full bg-[#E05A4F] hover:brightness-95 text-white shadow-[var(--shadow-soft-cta)] font-semibold text-xs transition-all flex items-center justify-center gap-2 cursor-pointer"
                title="Abrir o painel institucional interativo com as 9 folhas oficiais e filtros"
              >
                <Table className="w-4 h-4 text-white shrink-0" />
                <span>Visualizar Painel Oficial</span>
              </button>

              <button
                type="button"
                onClick={handleExportOfficialSige}
                disabled={downloadingType === 'sige_official'}
                className="h-11 px-5 rounded-full bg-[#E05A4F] hover:brightness-95 text-white font-semibold text-xs transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                title="Descarregar livro Excel oficial com separadores e validações"
              >
                {downloadingType === 'sige_official' ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin shrink-0" />
                    <span>A gerar ficheiro...</span>
                  </>
                ) : (
                  <>
                    <ArrowDownToLine className="w-4 h-4 text-white shrink-0" />
                    <span>Descarregar Excel (.xlsx)</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleExportHtmlSige}
                disabled={downloadingType === 'sige_html'}
                className="h-11 px-5 rounded-full bg-white hover:bg-[#F3F5F8] ring-1 ring-[#E8E8ED] text-[#232529] font-semibold text-xs transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                title="Descarregar ficheiro HTML autónomo com visualização completa dos separadores e filtros"
              >
                {downloadingType === 'sige_html' ? (
                  <>
                    <div className="w-4 h-4 border-2 border-[#232529] border-t-transparent rounded-full animate-spin shrink-0" />
                    <span>A exportar...</span>
                  </>
                ) : (
                  <>
                    <Globe className="w-4 h-4 text-[#232529] shrink-0" />
                    <span>Relatório Web (.html)</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </section>

        {/* ZONA 2: LISTAGEM INTERNA */}
        <section className="bg-white rounded-[20px] p-5 sm:p-6 ring-1 ring-[#E8E8ED]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1.5 max-w-xl">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#F3F5F8] text-[#383B42] text-[11px] font-semibold">
                <Layers className="w-3 h-3 text-[#6E6E73]" />
                <span>Gestão Operacional Interna da Rede</span>
              </div>
              <h3 className="text-base sm:text-lg font-bold text-[#232529] tracking-tight">
                Registo Administrativo Completo da Rede (.xlsx)
              </h3>
              <p className="text-xs text-[#6E6E73] leading-relaxed">
                Ficheiro nominal consolidado para a Secretaria Escolar e Direcção Municipal, contendo todas as fichas com dados nominais, turmas, disciplinas e contactos.
              </p>

              <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
                <span className="px-2.5 py-0.5 bg-[#F3F5F8] text-[#383B42] rounded-full font-medium">Resumo Executivo</span>
                <span className="px-2.5 py-0.5 bg-[#F3F5F8] text-[#383B42] rounded-full font-medium">Alunos ({totalStudents})</span>
                <span className="px-2.5 py-0.5 bg-[#F3F5F8] text-[#383B42] rounded-full font-medium">Professores ({totalTeachers})</span>
                <span className="px-2.5 py-0.5 bg-[#F3F5F8] text-[#383B42] rounded-full font-medium">Directores ({totalDirectors})</span>
                <span className="px-2.5 py-0.5 bg-[#F3F5F8] text-[#383B42] rounded-full font-medium">Escolas ({totalSchools})</span>
              </div>

              <p className="text-[11px] text-[#6E6E73] pt-0.5">
                * Destinado ao uso administrativo interno. Para prestação de contas estatísticas, use o Relatório Oficial SIGE acima.
              </p>
            </div>

            <button
              type="button"
              onClick={handleExportAll}
              disabled={downloadingType === 'all'}
              className="h-11 px-5 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] font-semibold text-xs sm:text-sm transition-all flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:opacity-60"
            >
              {downloadingType === 'all' ? (
                <>
                  <div className="w-4 h-4 border-2 border-[#232529] border-t-transparent rounded-full animate-spin shrink-0" />
                  <span>A compilar registos...</span>
                </>
              ) : (
                <>
                  <ArrowDownToLine className="w-4 h-4 text-[#232529] shrink-0" />
                  <span>Descarregar Listagem (.xlsx)</span>
                </>
              )}
            </button>
          </div>
        </section>

        {/* ZONA 3: FOLHAS INDIVIDUAIS POR CATEGORIA */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-sm font-bold text-[#232529] tracking-tight">
                Folhas de Cálculo por Categoria
              </h4>
              <p className="text-xs text-[#6E6E73]">
                Exportações segmentadas para envio e conferência por departamento.
              </p>
            </div>
            <span className="text-[11px] font-medium text-[#6E6E73] hidden sm:inline">
              Sincronizadas em tempo real
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* 1. Professores */}
            <div className="bg-[#F8F9FA] rounded-[20px] p-4 ring-1 ring-[#E8E8ED] transition-all flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-[14px] bg-white ring-1 ring-[#E8E8ED] text-[#232529] flex items-center justify-center shrink-0">
                  <GraduationCap className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2">
                    <h5 className="font-bold text-[#232529] text-sm truncate">Professores</h5>
                    <span className="text-xs font-bold font-mono text-[#232529]">{totalTeachers}</span>
                  </div>
                  <p className="text-[11px] text-[#6E6E73] truncate">
                    Disciplinas, escolas, regime, horário e assiduidade
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleExportTeachers}
                disabled={downloadingType === 'teachers'}
                className="h-9 px-3.5 rounded-full bg-white hover:bg-[#F3F5F8] ring-1 ring-[#E8E8ED] text-[#232529] text-xs font-semibold transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                title="Descarregar folha de Professores"
              >
                <Download className="w-3.5 h-3.5 text-[#383B42]" />
                <span className="hidden sm:inline">Descarregar</span>
              </button>
            </div>

            {/* 2. Directores */}
            <div className="bg-[#F8F9FA] rounded-[20px] p-4 ring-1 ring-[#E8E8ED] transition-all flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-[14px] bg-white ring-1 ring-[#E8E8ED] text-[#232529] flex items-center justify-center shrink-0">
                  <UserCheck className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2">
                    <h5 className="font-bold text-[#232529] text-sm truncate">Directores Escolares</h5>
                    <span className="text-xs font-bold font-mono text-[#232529]">{totalDirectors}</span>
                  </div>
                  <p className="text-[11px] text-[#6E6E73] truncate">
                    Escola gerida, nomeação, contactos e avaliação
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleExportDirectors}
                disabled={downloadingType === 'directors'}
                className="h-9 px-3.5 rounded-full bg-white hover:bg-[#F3F5F8] ring-1 ring-[#E8E8ED] text-[#232529] text-xs font-semibold transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                title="Descarregar folha de Directores"
              >
                <Download className="w-3.5 h-3.5 text-[#383B42]" />
                <span className="hidden sm:inline">Descarregar</span>
              </button>
            </div>

            {/* 3. Alunos */}
            <div className="bg-[#F8F9FA] rounded-[20px] p-4 ring-1 ring-[#E8E8ED] transition-all flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-[14px] bg-white ring-1 ring-[#E8E8ED] text-[#232529] flex items-center justify-center shrink-0">
                  <Users className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2">
                    <h5 className="font-bold text-[#232529] text-sm truncate">Alunos Matriculados</h5>
                    <span className="text-xs font-bold font-mono text-[#232529]">{totalStudents}</span>
                  </div>
                  <p className="text-[11px] text-[#6E6E73] truncate">
                    Processo, B.I./Cédula, classe, turma e encarregado
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleExportStudents}
                disabled={downloadingType === 'students'}
                className="h-9 px-3.5 rounded-full bg-white hover:bg-[#F3F5F8] ring-1 ring-[#E8E8ED] text-[#232529] text-xs font-semibold transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                title="Descarregar folha de Alunos"
              >
                <Download className="w-3.5 h-3.5 text-[#383B42]" />
                <span className="hidden sm:inline">Descarregar</span>
              </button>
            </div>

            {/* 4. Escolas */}
            <div className="bg-[#F8F9FA] rounded-[20px] p-4 ring-1 ring-[#E8E8ED] transition-all flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-[14px] bg-white ring-1 ring-[#E8E8ED] text-[#232529] flex items-center justify-center shrink-0">
                  <School className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2">
                    <h5 className="font-bold text-[#232529] text-sm truncate">Escolas da Rede</h5>
                    <span className="text-xs font-bold font-mono text-[#232529]">{totalSchools}</span>
                  </div>
                  <p className="text-[11px] text-[#6E6E73] truncate">
                    Unidades, direcção, salas, turmas e localização
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleExportSchools}
                disabled={downloadingType === 'schools'}
                className="h-9 px-3.5 rounded-full bg-white hover:bg-[#F3F5F8] ring-1 ring-[#E8E8ED] text-[#232529] text-xs font-semibold transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                title="Descarregar folha de Escolas"
              >
                <Download className="w-3.5 h-3.5 text-[#383B42]" />
                <span className="hidden sm:inline">Descarregar</span>
              </button>
            </div>
          </div>
        </section>
      </div>

      <SigeDataEntryModal
        isOpen={isSigeDataEntryOpen}
        onClose={() => setIsSigeDataEntryOpen(false)}
      />

      <SigeOfficialViewerModal
        isOpen={isSigeViewerOpen}
        onClose={() => setIsSigeViewerOpen(false)}
        schools={dataset.schools}
        teachers={dataset.teachers}
        directors={dataset.directors}
        students={dataset.students}
        currentUser={currentUser}
        onOpenGoogleSheets={onOpenGoogleSheets}
        isSchoolScoped={isSchoolDirector}
        activeRole={activeRole}
      />
    </ModalShell>
  );
};

