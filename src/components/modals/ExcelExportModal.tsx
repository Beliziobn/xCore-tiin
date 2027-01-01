import React, { useState, useEffect, useMemo } from 'react';
import { ActionProgressButton, ModalShell, StatusPill } from '../ui/SigrePrimitives';
import { SigreIcon } from '../ui/SigreIcon';
import { useSaveFeedback } from '../ui/SaveFeedbackProvider';
import { triggerHaptic } from '../../utils/haptics';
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
import { getUserFriendlyExportError } from '../../utils/safeDynamicImport';

interface ExcelExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  schools?: AdminSchool[];
  teachers?: AdminTeacher[];
  directors?: AdminDirector[];
  students?: AdminStudent[];
  currentUser?: UserAccount | null;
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
  activeRole,
  isSchoolScoped,
}) => {
  const { notifyError, notifySuccess } = useSaveFeedback();
  const [downloadingType, setDownloadingType] = useState<string | null>(null);
  const [isSigeDataEntryOpen, setIsSigeDataEntryOpen] = useState(false);
  const [isSigeViewerOpen, setIsSigeViewerOpen] = useState(false);
  const [syncTick, setSyncTick] = useState(0);
  const [activeExportTask, setActiveExportTask] = useState<ActionProgressTask | null>(null);
  const [lastExportSummary, setLastExportSummary] = useState<{
    fileName: string;
    label: string;
    count: number;
  } | null>(null);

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
      triggerHaptic('success');
      setLastExportSummary({
        fileName: officialExcelFileName,
        label: 'Livro Oficial SIGE (.xlsx)',
        count: totalRecords,
      });
      notifySuccess('Livro Excel SIGE exportado com sucesso.');
    } catch (err) {
      triggerHaptic('warning');
      notifyError(getUserFriendlyExportError(err, 'Não foi possível exportar o livro Excel SIGE.'));
    } finally {
      setDownloadingType(null);
    }
  };

  const handleExportHtmlSige = async () => {
    setDownloadingType('sige_html');
    try {
      await exportStandaloneSigeHtml(dataset, officialHtmlFileName);
      triggerHaptic('success');
      setLastExportSummary({
        fileName: officialHtmlFileName,
        label: 'Relatório Web SIGE (.html)',
        count: totalRecords,
      });
      notifySuccess('Relatório Web SIGE exportado.');
    } catch (err) {
      triggerHaptic('warning');
      notifyError(getUserFriendlyExportError(err, 'Não foi possível gerar o relatório HTML.'));
    } finally {
      setDownloadingType(null);
    }
  };

  const handleExportAll = async () => {
    setDownloadingType('all');
    try {
      await exportConsolidatedExcel(dataset);
      triggerHaptic('success');
      setLastExportSummary({
        fileName: 'Registo_Administrativo_SIGRE.xlsx',
        label: 'Listagem Consolidada (.xlsx)',
        count: totalRecords,
      });
      notifySuccess('Listagem consolidada exportada.');
    } catch (err) {
      triggerHaptic('warning');
      notifyError(getUserFriendlyExportError(err, 'Não foi possível exportar a listagem consolidada.'));
    } finally {
      setDownloadingType(null);
    }
  };

  const handleExportTeachers = async () => {
    triggerHaptic('selection');
    setDownloadingType('teachers');
    try {
      await exportTeachersExcel(dataset.teachers);
      triggerHaptic('success');
      setLastExportSummary({
        fileName: 'Professores_SIGRE.xlsx',
        label: 'Folha de Professores (.xlsx)',
        count: totalTeachers,
      });
      notifySuccess('Planilha de professores descarregada.');
    } catch (err) {
      triggerHaptic('warning');
      notifyError(getUserFriendlyExportError(err, 'Não foi possível exportar a planilha de professores.'));
    } finally {
      setDownloadingType(null);
    }
  };

  const handleExportDirectors = async () => {
    triggerHaptic('selection');
    setDownloadingType('directors');
    try {
      await exportDirectorsExcel(dataset.directors);
      triggerHaptic('success');
      setLastExportSummary({
        fileName: 'Directores_SIGRE.xlsx',
        label: 'Folha de Directores (.xlsx)',
        count: totalDirectors,
      });
      notifySuccess('Planilha de directores descarregada.');
    } catch (err) {
      triggerHaptic('warning');
      notifyError(getUserFriendlyExportError(err, 'Não foi possível exportar a planilha de directores.'));
    } finally {
      setDownloadingType(null);
    }
  };

  const handleExportStudents = async () => {
    triggerHaptic('selection');
    setDownloadingType('students');
    try {
      await exportStudentsExcel(dataset.students);
      triggerHaptic('success');
      setLastExportSummary({
        fileName: 'Alunos_SIGRE.xlsx',
        label: 'Folha de Alunos (.xlsx)',
        count: totalStudents,
      });
      notifySuccess('Planilha de alunos descarregada.');
    } catch (err) {
      triggerHaptic('warning');
      notifyError(getUserFriendlyExportError(err, 'Não foi possível exportar a planilha de alunos.'));
    } finally {
      setDownloadingType(null);
    }
  };

  const handleExportSchools = async () => {
    triggerHaptic('selection');
    setDownloadingType('schools');
    try {
      await exportSchoolsExcel(dataset.schools);
      triggerHaptic('success');
      setLastExportSummary({
        fileName: 'Escolas_SIGRE.xlsx',
        label: 'Folha de Escolas (.xlsx)',
        count: totalSchools,
      });
      notifySuccess('Planilha de escolas descarregada.');
    } catch (err) {
      triggerHaptic('warning');
      notifyError(getUserFriendlyExportError(err, 'Não foi possível exportar a planilha de escolas.'));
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
          ? `Exportação SIGE — ${resolvedSchoolName}`
          : 'Central de Exportação SIGE'
      }
      icon={<SigreIcon name="table_view" size={20} />}
      size="lg"
      headerRight={
        <StatusPill tone="neutral">
          {isSchoolDirector ? 'Escola' : 'Rede Municipal'}
        </StatusPill>
      }
      footer={
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#6E6E73] w-full">
          <div className="flex items-center gap-2">
            <SigreIcon name="check_circle" size={16} className="text-[#1E2024] shrink-0" />
            <span>
              Total de Registos: <strong className="text-[#1E2024] font-mono">{totalRecords}</strong>
            </span>
          </div>

          <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                onClose();
              }}
              className="px-4 py-2 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1E2024] font-semibold text-xs transition-all active:scale-[0.97] cursor-pointer"
            >
              Fechar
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

        {lastExportSummary && (
          <div className="bg-white rounded-[20px] p-4 border border-[#E8E8ED] shadow-[var(--shadow-soft-card)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-[14px] bg-[#FDECEB] text-[#E05A4F] flex items-center justify-center shrink-0">
                <SigreIcon name="task_alt" size={20} hoverEffect="none" />
              </div>
              <div className="min-w-0">
                <p className="text-[13px] font-bold text-[#1E2024] truncate">
                  {lastExportSummary.label} concluída
                </p>
                <p className="text-[11.5px] text-[#6E6E73] break-all font-mono">
                  {lastExportSummary.fileName} · {lastExportSummary.count} registos
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setIsSigeViewerOpen(true);
                }}
                className="h-9 px-3.5 rounded-full bg-[#E05A4F] hover:bg-[#C94237] text-white text-[12px] font-semibold inline-flex items-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer"
              >
                <SigreIcon name="table_chart" size={15} hoverEffect="none" />
                <span>Abrir Painel Oficial</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setLastExportSummary(null);
                }}
                className="h-9 px-3 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1E2024] text-[12px] font-semibold transition-all active:scale-[0.97] cursor-pointer"
              >
                Novo mapa
              </button>
            </div>
          </div>
        )}

        {/* ZONA 1: RELATÓRIO OFICIAL SIGE */}
        <section className="bg-[#F3F5F8] rounded-[20px] p-5 sm:p-6 ring-1 ring-[#E8E8ED] relative">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FDECEB] text-[#E05A4F] text-[11px] font-semibold mb-2">
                  <SigreIcon name="verified_user" size={14} className="text-[#E05A4F]" />
                  <span>
                    {isSchoolDirector ? resolvedSchoolName : 'Estatística Municipal SIGE (GEPE)'}
                  </span>
                </div>
                <h3 className="text-base sm:text-lg font-bold text-[#1E2024] tracking-tight break-all font-mono">
                  {officialExcelFileName}
                </h3>
                <p className="text-xs text-[#6E6E73] mt-1 max-w-2xl leading-relaxed">
                  {isSchoolDirector
                    ? 'Mapa oficial SIGE 2026/2027 isolado para esta unidade escolar.'
                    : 'Consolidado estatístico SIGE em tempo real de toda a rede municipal.'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setIsSigeViewerOpen(true);
                }}
                className="h-11 px-5 rounded-full bg-[#E05A4F] hover:bg-[#C94237] text-white shadow-[var(--shadow-soft-cta)] font-semibold text-xs transition-all active:scale-[0.97] flex items-center justify-center gap-2 cursor-pointer"
                title="Abrir o painel institucional interativo"
              >
                <SigreIcon name="table_chart" size={16} className="text-white shrink-0" />
                <span>Visualizar Painel Oficial</span>
              </button>

              <ActionProgressButton
                type="button"
                variant="primary"
                size="md"
                actionKey={`sige-official-xlsx-${resolvedSchoolName}`}
                onClick={handleExportOfficialSige}
                busy={downloadingType === 'sige_official'}
                progress={activeExportTask?.progress}
                label="Descarregar Excel (.xlsx)"
                busyLabel="A gerar ficheiro..."
                icon={<SigreIcon name="download" size={16} />}
                className="w-full"
              />

              <ActionProgressButton
                type="button"
                variant="secondary"
                size="md"
                actionKey={`sige-official-html-${resolvedSchoolName}`}
                onClick={handleExportHtmlSige}
                busy={downloadingType === 'sige_html'}
                progress={activeExportTask?.progress}
                label="Relatório Web (.html)"
                busyLabel="A exportar..."
                icon={<SigreIcon name="language" size={16} />}
                className="w-full"
              />
            </div>
          </div>
        </section>

        {/* ZONA 2: LISTAGEM INTERNA */}
        <section className="bg-white rounded-[20px] p-5 sm:p-6 ring-1 ring-[#E8E8ED]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1.5 max-w-xl">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#F3F5F8] text-[#383B42] text-[11px] font-semibold">
                <SigreIcon name="layers" size={12} className="text-[#6E6E73]" />
                <span>Gestão Interna</span>
              </div>
              <h3 className="text-base sm:text-lg font-bold text-[#1E2024] tracking-tight">
                Registo Administrativo da Rede (.xlsx)
              </h3>
              <p className="text-xs text-[#6E6E73] leading-relaxed">
                Listagem nominal completa com turmas, disciplinas e contactos.
              </p>

              <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
                <span className="px-2.5 py-0.5 bg-[#F3F5F8] text-[#383B42] rounded-full font-medium">Resumo</span>
                <span className="px-2.5 py-0.5 bg-[#F3F5F8] text-[#383B42] rounded-full font-medium">Alunos ({totalStudents})</span>
                <span className="px-2.5 py-0.5 bg-[#F3F5F8] text-[#383B42] rounded-full font-medium">Professores ({totalTeachers})</span>
                <span className="px-2.5 py-0.5 bg-[#F3F5F8] text-[#383B42] rounded-full font-medium">Directores ({totalDirectors})</span>
                <span className="px-2.5 py-0.5 bg-[#F3F5F8] text-[#383B42] rounded-full font-medium">Escolas ({totalSchools})</span>
              </div>
            </div>

            <ActionProgressButton
              type="button"
              variant="secondary"
              size="md"
              actionKey={`sige-consolidated-xlsx-${totalRecords}`}
              onClick={handleExportAll}
              busy={downloadingType === 'all'}
              progress={activeExportTask?.progress}
              label="Descarregar Listagem (.xlsx)"
              busyLabel="A compilar registos..."
              icon={<SigreIcon name="download" size={16} />}
              className="shrink-0"
            />
          </div>
        </section>

        {/* ZONA 3: FOLHAS INDIVIDUAIS POR CATEGORIA */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-[#1E2024] tracking-tight">
              Folhas por Categoria
            </h4>
            <span className="text-[11px] font-medium text-[#6E6E73] hidden sm:inline">
              Dados sincronizados
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* 1. Professores */}
            <div className="bg-[#F3F5F8] rounded-[20px] p-4 ring-1 ring-[#E8E8ED] transition-all flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-[14px] bg-white ring-1 ring-[#E8E8ED] text-[#1E2024] flex items-center justify-center shrink-0">
                  <SigreIcon name="school" size={20} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2">
                    <h5 className="font-bold text-[#1E2024] text-sm truncate">Professores</h5>
                    <span className="text-xs font-bold font-mono text-[#1E2024]">{totalTeachers}</span>
                  </div>
                  <p className="text-[11px] text-[#6E6E73] truncate">
                    Disciplinas, escolas e regime
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleExportTeachers}
                disabled={downloadingType === 'teachers'}
                className="h-9 px-3.5 rounded-full bg-white hover:bg-[#F3F5F8] ring-1 ring-[#E8E8ED] text-[#1E2024] text-xs font-semibold transition-all active:scale-[0.97] flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                title="Descarregar folha de Professores"
              >
                <SigreIcon name={downloadingType === 'teachers' ? 'progress_activity' : 'download'} size={14} spinning={downloadingType === 'teachers'} className="text-[#383B42]" />
                <span className="hidden sm:inline">Descarregar</span>
              </button>
            </div>

            {/* 2. Directores */}
            <div className="bg-[#F3F5F8] rounded-[20px] p-4 ring-1 ring-[#E8E8ED] transition-all flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-[14px] bg-white ring-1 ring-[#E8E8ED] text-[#1E2024] flex items-center justify-center shrink-0">
                  <SigreIcon name="how_to_reg" size={20} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2">
                    <h5 className="font-bold text-[#1E2024] text-sm truncate">Directores Escolares</h5>
                    <span className="text-xs font-bold font-mono text-[#1E2024]">{totalDirectors}</span>
                  </div>
                  <p className="text-[11px] text-[#6E6E73] truncate">
                    Escola gerida e contactos
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleExportDirectors}
                disabled={downloadingType === 'directors'}
                className="h-9 px-3.5 rounded-full bg-white hover:bg-[#F3F5F8] ring-1 ring-[#E8E8ED] text-[#1E2024] text-xs font-semibold transition-all active:scale-[0.97] flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                title="Descarregar folha de Directores"
              >
                <SigreIcon name={downloadingType === 'directors' ? 'progress_activity' : 'download'} size={14} spinning={downloadingType === 'directors'} className="text-[#383B42]" />
                <span className="hidden sm:inline">Descarregar</span>
              </button>
            </div>

            {/* 3. Alunos */}
            <div className="bg-[#F3F5F8] rounded-[20px] p-4 ring-1 ring-[#E8E8ED] transition-all flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-[14px] bg-white ring-1 ring-[#E8E8ED] text-[#1E2024] flex items-center justify-center shrink-0">
                  <SigreIcon name="groups" size={20} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2">
                    <h5 className="font-bold text-[#1E2024] text-sm truncate">Alunos Matriculados</h5>
                    <span className="text-xs font-bold font-mono text-[#1E2024]">{totalStudents}</span>
                  </div>
                  <p className="text-[11px] text-[#6E6E73] truncate">
                    Processo, B.I., classe e turma
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleExportStudents}
                disabled={downloadingType === 'students'}
                className="h-9 px-3.5 rounded-full bg-white hover:bg-[#F3F5F8] ring-1 ring-[#E8E8ED] text-[#1E2024] text-xs font-semibold transition-all active:scale-[0.97] flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                title="Descarregar folha de Alunos"
              >
                <SigreIcon name={downloadingType === 'students' ? 'progress_activity' : 'download'} size={14} spinning={downloadingType === 'students'} className="text-[#383B42]" />
                <span className="hidden sm:inline">Descarregar</span>
              </button>
            </div>

            {/* 4. Escolas */}
            <div className="bg-[#F3F5F8] rounded-[20px] p-4 ring-1 ring-[#E8E8ED] transition-all flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-[14px] bg-white ring-1 ring-[#E8E8ED] text-[#1E2024] flex items-center justify-center shrink-0">
                  <SigreIcon name="apartment" size={20} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2">
                    <h5 className="font-bold text-[#1E2024] text-sm truncate">Escolas da Rede</h5>
                    <span className="text-xs font-bold font-mono text-[#1E2024]">{totalSchools}</span>
                  </div>
                  <p className="text-[11px] text-[#6E6E73] truncate">
                    Unidades, salas e localização
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleExportSchools}
                disabled={downloadingType === 'schools'}
                className="h-9 px-3.5 rounded-full bg-white hover:bg-[#F3F5F8] ring-1 ring-[#E8E8ED] text-[#1E2024] text-xs font-semibold transition-all active:scale-[0.97] flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                title="Descarregar folha de Escolas"
              >
                <SigreIcon name={downloadingType === 'schools' ? 'progress_activity' : 'download'} size={14} spinning={downloadingType === 'schools'} className="text-[#383B42]" />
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
        isSchoolScoped={isSchoolDirector}
        activeRole={activeRole}
      />
    </ModalShell>
  );
};

