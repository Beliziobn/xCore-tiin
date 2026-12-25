import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-200">
      <div
        className="bg-white w-full max-w-4xl rounded-2xl shadow-2xl border border-slate-200/80 overflow-hidden flex flex-col max-h-[92vh] animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ================= 1. HEADER LEVE E CONTEXTUAL ================= */}
        <div className="px-6 py-4.5 bg-white border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-100 text-[#232529] flex items-center justify-center shrink-0 border border-slate-200">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                  {isSchoolDirector
                    ? `Exportação Institucional da Escola — ${resolvedSchoolName}`
                    : 'Central de Exportação de Dados (Consolidado Municipal)'}
                </h2>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-[#232529] border border-slate-200">
                  {isSchoolDirector ? 'Nível Micro, Isolamento da Escola' : 'Nível Macro, 100% da Rede Municipal'}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
            title="Fechar janela"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* ================= CORPO MODAL EM 3 ZONAS CLARAS ================= */}
        <div className="p-6 sm:p-7 overflow-y-auto space-y-6 flex-1 bg-[#fbfcfd]">
          <InlineProgressBar
            active={Boolean(downloadingType || activeExportTask)}
            progress={activeExportTask?.progress ?? 24}
            label={activeExportTask?.detail || activeExportTask?.label || 'A gerar e descarregar ficheiro...'}
          />

          {/* ================= ZONA 1: RELATÓRIO OFICIAL SIGE (DESTAQUE PRINCIPAL) ================= */}
          <section className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200 border-l-4 border-l-[#f75142] shadow-xs relative">
            <div className="flex flex-col gap-4">
              {/* Título + Contexto */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div>
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-slate-100 text-[#232529] text-[11px] font-bold tracking-wide mb-1.5 border border-slate-200">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#232529]" />
                    <span>
                      {isSchoolDirector
                        ? `Visão Institucional Dedicada, ${resolvedSchoolName}`
                        : 'Visão Consolidada, Direção Municipal de Educação (GEPE)'}
                    </span>
                  </div>
                  <h3 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight break-all">
                    {officialExcelFileName}
                  </h3>
                  <p className="text-xs text-slate-600 mt-1 max-w-2xl leading-relaxed">
                    {isSchoolDirector
                      ? `Recorte exato da Fonte Única da Verdade para a unidade "${resolvedSchoolName}". Espelha o mesmo layout oficial de colunas e abas do SIGE 2026/2027, exibindo exclusivamente alunos, professores, turmas e estatísticas desta escola.`
                      : 'Consolida 100% dos dados de todas as escolas sob jurisdição municipal em tempo real (efetivo total de alunos, corpo docente completo, infraestruturas e pedidos de vagas aprovados).'}
                  </p>
                </div>
              </div>

              {/* Ações Principais da Zona 1 */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                {/* 1. Visualizar Painel */}
                <button
                  type="button"
                  onClick={() => setIsSigeViewerOpen(true)}
                  className="h-11 px-5 rounded-full bg-[#f75142] hover:brightness-95 text-white shadow-[var(--shadow-soft-cta)] font-bold text-xs shadow-xs transition-all flex items-center justify-center gap-2 cursor-pointer"
                  title="Abrir o painel institucional interativo com as 9 folhas oficiais e filtros"
                >
                  <Table className="w-4 h-4 text-white shrink-0" />
                  <span>Visualizar Painel Oficial</span>
                </button>

                {/* 2. Baixar Excel Estilizado */}
                <button
                  type="button"
                  onClick={handleExportOfficialSige}
                  disabled={downloadingType === 'sige_official'}
                  className="h-11 px-4 rounded-xl bg-[#f75142] hover:brightness-95 text-white font-bold text-xs shadow-xs transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  title="Baixar planilha Excel oficial com abas e validações"
                >
                  {downloadingType === 'sige_official' ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin shrink-0" />
                      <span>Gerando Ficheiro...</span>
                    </>
                  ) : (
                    <>
                      <ArrowDownToLine className="w-4 h-4 text-white shrink-0" />
                      <span>Baixar Excel Estilizado (.xlsx)</span>
                    </>
                  )}
                </button>

                {/* 3. Baixar Relatório Web */}
                <button
                  type="button"
                  onClick={handleExportHtmlSige}
                  disabled={downloadingType === 'sige_html'}
                  className="h-11 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold text-xs transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  title="Baixar ficheiro HTML autónomo com visualização completa das abas e filtros"
                >
                  {downloadingType === 'sige_html' ? (
                    <>
                      <div className="w-4 h-4 border-2 border-slate-700 border-t-transparent rounded-full animate-spin shrink-0" />
                      <span>Exportando...</span>
                    </>
                  ) : (
                    <>
                      <Globe className="w-4 h-4 text-[#232529] shrink-0" />
                      <span>Baixar Relatório Web (.html)</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </section>

          {/* ================= ZONA 2: LISTAGEM INTERNA UCORE ================= */}
          <section className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-2xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1.5 max-w-xl">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-bold">
                  <Layers className="w-3 h-3 text-slate-500" />
                  <span>Gestão Operacional Interna da Rede</span>
                </div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                  Registo Administrativo Completo da Rede (.xlsx)
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Ficheiro nominal consolidado para a Secretaria Escolar e Direção Municipal, contendo todas as fichas com dados nominais, turmas, disciplinas e contactos.
                </p>

                {/* Chips de Categorias em linha */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
                  <span className="px-2 py-0.5 bg-slate-100 text-slate-600 rounded-md font-medium">Resumo Executivo</span>
                  <span className="px-2 py-0.5 bg-slate-100 text-slate-600 rounded-md font-medium">Alunos ({totalStudents})</span>
                  <span className="px-2 py-0.5 bg-slate-100 text-slate-600 rounded-md font-medium">Professores ({totalTeachers})</span>
                  <span className="px-2 py-0.5 bg-slate-100 text-slate-600 rounded-md font-medium">Directores ({totalDirectors})</span>
                  <span className="px-2 py-0.5 bg-slate-100 text-slate-600 rounded-md font-medium">Escolas ({totalSchools})</span>
                </div>

                <p className="text-[11px] text-slate-500 pt-0.5">
                  * Destinado ao uso administrativo interno. Para prestação de contas estatísticas, use o Relatório Oficial SIGE acima.
                </p>
              </div>

              {/* Botão Único Destacado */}
              <button
                type="button"
                onClick={handleExportAll}
                disabled={downloadingType === 'all'}
                className="h-11 px-5 rounded-xl bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] font-bold text-xs sm:text-sm shadow-xs transition-all flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:opacity-60"
              >
                {downloadingType === 'all' ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin shrink-0" />
                    <span>Compilando Registos...</span>
                  </>
                ) : (
                  <>
                    <ArrowDownToLine className="w-4 h-4 text-white shrink-0" />
                    <span>Baixar Listagem Interna (.xlsx)</span>
                  </>
                )}
              </button>
            </div>
          </section>

          {/* ================= ZONA 3: PLANILHAS INDIVIDUAIS POR CATEGORIA ================= */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-slate-800 tracking-tight">
                  Planilhas Individuais por Categoria
                </h4>
                <p className="text-xs text-slate-500">
                  Exportações segmentadas para envio e conferência por departamento.
                </p>
              </div>
              <span className="text-[11px] font-medium text-slate-400 hidden sm:inline">
                Sincronizadas em tempo real
              </span>
            </div>

            {/* Grade equilibrada 2x2 com cards compactos */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* 1. Professores */}
              <div className="bg-white rounded-xl p-3.5 sm:p-4 border border-slate-200/80 hover:border-slate-300 transition-all flex items-center justify-between gap-3 shadow-2xs">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-slate-100 text-[#232529] flex items-center justify-center shrink-0 border border-slate-200">
                    <GraduationCap className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2">
                      <h5 className="font-bold text-slate-900 text-sm truncate">Professores</h5>
                      <span className="text-xs font-bold text-[#232529]">{totalTeachers}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 truncate">
                      Disciplinas, escolas, regime, horário e assiduidade
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleExportTeachers}
                  disabled={downloadingType === 'teachers'}
                  className="h-9 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                  title="Baixar planilha de Professores"
                >
                  <Download className="w-3.5 h-3.5 text-slate-600" />
                  <span className="hidden sm:inline">Baixar</span>
                </button>
              </div>

              {/* 2. Directores */}
              <div className="bg-white rounded-xl p-3.5 sm:p-4 border border-slate-200/80 hover:border-slate-300 transition-all flex items-center justify-between gap-3 shadow-2xs">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-slate-100 text-[#232529] flex items-center justify-center shrink-0 border border-slate-200">
                    <UserCheck className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2">
                      <h5 className="font-bold text-slate-900 text-sm truncate">Directores Escolares</h5>
                      <span className="text-xs font-bold text-[#232529]">{totalDirectors}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 truncate">
                      Escola gerida, nomeação, contactos e avaliação
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleExportDirectors}
                  disabled={downloadingType === 'directors'}
                  className="h-9 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                  title="Baixar planilha de Directores"
                >
                  <Download className="w-3.5 h-3.5 text-slate-600" />
                  <span className="hidden sm:inline">Baixar</span>
                </button>
              </div>

              {/* 3. Alunos */}
              <div className="bg-white rounded-xl p-3.5 sm:p-4 border border-slate-200/80 hover:border-slate-300 transition-all flex items-center justify-between gap-3 shadow-2xs">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-slate-100 text-[#232529] flex items-center justify-center shrink-0 border border-slate-200">
                    <Users className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2">
                      <h5 className="font-bold text-slate-900 text-sm truncate">Alunos Matriculados</h5>
                      <span className="text-xs font-bold text-[#232529]">{totalStudents}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 truncate">
                      Processo, BI/Cédula, classe, turma e encarregado
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleExportStudents}
                  disabled={downloadingType === 'students'}
                  className="h-9 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                  title="Baixar planilha de Alunos"
                >
                  <Download className="w-3.5 h-3.5 text-slate-600" />
                  <span className="hidden sm:inline">Baixar</span>
                </button>
              </div>

              {/* 4. Escolas */}
              <div className="bg-white rounded-xl p-3.5 sm:p-4 border border-slate-200/80 hover:border-slate-300 transition-all flex items-center justify-between gap-3 shadow-2xs">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-slate-100 text-[#232529] flex items-center justify-center shrink-0 border border-slate-200">
                    <School className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2">
                      <h5 className="font-bold text-slate-900 text-sm truncate">Escolas da Rede</h5>
                      <span className="text-xs font-bold text-[#232529]">{totalSchools}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 truncate">
                      Unidades, direção, salas, turmas e localização
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleExportSchools}
                  disabled={downloadingType === 'schools'}
                  className="h-9 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                  title="Baixar planilha de Escolas"
                >
                  <Download className="w-3.5 h-3.5 text-slate-600" />
                  <span className="hidden sm:inline">Baixar</span>
                </button>
              </div>
            </div>
          </section>

        </div>

        {/* ================= 6. FOOTER FIXO E LIMPO ================= */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600 shrink-0">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#232529] shrink-0" />
            <span>
              Total de Registos Compilados: <strong className="text-slate-900">{totalRecords}</strong>
            </span>
          </div>

          <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
            {/* Ação secundária para Google Sheets */}
            {onOpenGoogleSheets && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenGoogleSheets();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[#232529] bg-slate-100 hover:bg-slate-200 border border-slate-200 font-bold text-xs transition-colors cursor-pointer"
                title="Sincronizar com a sua conta Google Planilhas"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#232529]" />
                <span>Abrir no Google Sheets</span>
              </button>
            )}

            {/* Botão Fechar Janela */}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
            >
              Fechar Janela
            </button>
          </div>
        </div>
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
    </div>
  );
};
