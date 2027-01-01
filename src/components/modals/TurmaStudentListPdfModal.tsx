import React, { useState, useMemo, useEffect } from 'react';
import emblemAngolaImg from '../../assets/images/Emblem_of_Angola.svg.webp';
import {
  ALL_FILTER_SENTINEL,
  getStudentsForTurma,
  getAvailableClassesAndTurmasFromStudents,
  isAllFilterValue,
  normalizeClasseName,
  normalizeTurmaName,
  TurmaDocFilter,
  TurmaStudentListResult,
} from '../../utils/turmaStudentsService';
import { exportTurmaStudentListToPDF } from '../../utils/turmaPdfExporter';
import { printSinglePageA4Clean } from '../../utils/declaracaoPdfGenerator';
import type { AdminSchool, TeacherTurmaAssignment } from '../../types';
import { ActionProgressButton, ModalShell, SoftTableShell } from '../ui/SigrePrimitives';
import { SigreIcon } from '../ui/SigreIcon';
import { useSaveFeedback } from '../ui/SaveFeedbackProvider';
import { triggerHaptic } from '../../utils/haptics';
import { A4ScaledPreviewShell } from '../documents/A4ScaledPreviewShell';
import { getUserFriendlyExportError } from '../../utils/safeDynamicImport';

const formatDobPt = (raw?: string): string => {
  const clean = (raw || '').trim();
  if (!clean) return '—';
  const isoMatch = clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  return clean;
};

export interface TurmaStudentListPdfModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialClass?: string;
  initialTurma?: string;
  schoolName?: string;
  schoolId?: string;
  schools?: AdminSchool[];
  students?: any[];
  initialDocFilter?: TurmaDocFilter;
  initialSearchTerm?: string;
  allowAllScope?: boolean;
  teacherAssignedTurmas?: TeacherTurmaAssignment[];
  professorTitular?: string;
}

export const TurmaStudentListPdfModal: React.FC<TurmaStudentListPdfModalProps> = ({
  isOpen,
  onClose,
  initialClass = '4ª Classe',
  initialTurma = 'Turma A',
  schoolName = '',
  schoolId = '',
  schools = [],
  students = [],
  initialDocFilter = 'all',
  initialSearchTerm = '',
  allowAllScope = false,
  teacherAssignedTurmas,
  professorTitular,
}) => {
  const hasTeacherScope = Boolean(teacherAssignedTurmas && teacherAssignedTurmas.length > 0);
  const canSelectAllScope = allowAllScope && !hasTeacherScope;
  const canSelectSchool = canSelectAllScope && schools.length > 0;

  const resolveInitialClassState = (raw?: string) => {
    if (canSelectAllScope && isAllFilterValue(raw)) return ALL_FILTER_SENTINEL;
    return normalizeClasseName(raw || '4ª Classe') || '4ª Classe';
  };
  const resolveInitialTurmaState = (raw?: string) => {
    if (canSelectAllScope && isAllFilterValue(raw)) return ALL_FILTER_SENTINEL;
    return normalizeTurmaName(raw || 'Turma A');
  };
  const resolveInitialSchoolState = (raw?: string) => {
    if (canSelectSchool && (!raw || isAllFilterValue(raw))) return ALL_FILTER_SENTINEL;
    return raw || '';
  };

  // 1. Hooks incondicionais
  const [selectedSchool, setSelectedSchool] = useState<string>(() => resolveInitialSchoolState(schoolName));
  const [selectedClass, setSelectedClass] = useState<string>(() => resolveInitialClassState(initialClass));
  const [selectedTurma, setSelectedTurma] = useState<string>(() => resolveInitialTurmaState(initialTurma));
  const [docFilter, setDocFilter] = useState<TurmaDocFilter>(initialDocFilter || 'all');
  const [searchTerm, setSearchTerm] = useState(initialSearchTerm || '');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const { notifySuccess, notifyError } = useSaveFeedback();
  const [subView, setSubView] = useState<'preview' | 'database'>('preview');
  const [isExporting, setIsExporting] = useState(false);
  const [exportSuccess, setExportSuccess] = useState(false);
  const [syncVersion, setSyncVersion] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedClass(resolveInitialClassState(initialClass));
    setSelectedTurma(resolveInitialTurmaState(initialTurma));
    setSelectedSchool(resolveInitialSchoolState(schoolName));
    setDocFilter(initialDocFilter || 'all');
    setSearchTerm(initialSearchTerm || '');
  }, [isOpen, initialClass, initialTurma, schoolName, initialDocFilter, initialSearchTerm, canSelectAllScope, canSelectSchool]);

  useEffect(() => {
    const handleSync = () => setSyncVersion((v) => v + 1);
    window.addEventListener('sigre-data-synced', handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      window.removeEventListener('sigre-data-synced', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, []);

  // Opções dinâmicas de classe/turma (restritas às turmas do professor quando aplicável)
  const { classes: availableClasses, turmas: availableTurmas } = useMemo(() => {
    if (hasTeacherScope && teacherAssignedTurmas) {
      const scopedClasses = Array.from(
        new Set(teacherAssignedTurmas.map((a) => normalizeClasseName(a.gradeClass)))
      );
      const normSelectedC = normalizeClasseName(selectedClass);
      const scopedTurmas = Array.from(
        new Set(
          teacherAssignedTurmas
            .filter((a) => normalizeClasseName(a.gradeClass) === normSelectedC)
            .map((a) => normalizeTurmaName(a.turma))
        )
      );
      return {
        classes: scopedClasses,
        turmas: scopedTurmas.length > 0 ? scopedTurmas : [normalizeTurmaName(teacherAssignedTurmas[0].turma)],
      };
    }
    return getAvailableClassesAndTurmasFromStudents(students);
  }, [isOpen, syncVersion, hasTeacherScope, teacherAssignedTurmas, selectedClass, students]);

  useEffect(() => {
    if (!isOpen || !hasTeacherScope || !teacherAssignedTurmas || teacherAssignedTurmas.length === 0) return;
    if (availableClasses.length > 0 && !availableClasses.includes(normalizeClasseName(selectedClass))) {
      setSelectedClass(availableClasses[0]);
      return;
    }
    if (availableTurmas.length > 0 && !availableTurmas.includes(normalizeTurmaName(selectedTurma))) {
      setSelectedTurma(availableTurmas[0]);
    }
  }, [isOpen, hasTeacherScope, teacherAssignedTurmas, availableClasses, availableTurmas, selectedClass, selectedTurma]);

  // 2. Obter lista oficial da turma/filtro (sempre atualizada quando modal abre ou alunos são cadastrados)
  const turmaData: TurmaStudentListResult = useMemo(() => {
    const effectiveSchool = canSelectSchool ? selectedSchool : schoolName;
    const effectiveSchoolId =
      canSelectSchool && isAllFilterValue(selectedSchool)
        ? ''
        : canSelectSchool && selectedSchool
        ? schools.find((s) => s.name === selectedSchool)?.id || schoolId
        : schoolId;
    return getStudentsForTurma({
      gradeClass: selectedClass,
      turma: selectedTurma,
      schoolName: effectiveSchool,
      schoolId: effectiveSchoolId,
      docFilter,
      searchTerm,
      extraStudents: students,
      professorTitular,
    });
  }, [selectedClass, selectedTurma, selectedSchool, schoolName, schoolId, schools, canSelectSchool, docFilter, searchTerm, students, professorTitular, isOpen, syncVersion]);

  // 3. Ordenação (A-Z / Z-A) com numeração sequencial consistente
  const displayedStudents = useMemo(() => {
    const list = [...turmaData.students];
    list.sort((a, b) => {
      const cmp = a.nomeCompleto.localeCompare(b.nomeCompleto, 'pt-PT', { sensitivity: 'base' });
      return sortDirection === 'asc' ? cmp : -cmp;
    });
    return list.map((st, idx) => ({
      ...st,
      numeroOrdem: idx + 1,
    }));
  }, [turmaData.students, sortDirection]);

  const isMultiScope =
    isAllFilterValue(selectedClass) || isAllFilterValue(selectedTurma);

  const exportableData: TurmaStudentListResult = useMemo(
    () => ({
      ...turmaData,
      students: displayedStudents,
      stats: {
        ...turmaData.stats,
        total: displayedStudents.length,
      },
    }),
    [turmaData, displayedStudents]
  );

  // 4. Descarregar PDF A4 (com o mesmo padrão estrutural da Ficha Individual)
  const handleDownloadPdf = async () => {
    setIsExporting(true);
    setExportSuccess(false);

    try {
      await exportTurmaStudentListToPDF(exportableData);
      setExportSuccess(true);
      triggerHaptic('success');
      notifySuccess('Lista nominal em PDF gerada com sucesso.');
      setTimeout(() => {
        setExportSuccess(false);
      }, 3500);
    } catch (err) {
      triggerHaptic('warning');
      notifyError(getUserFriendlyExportError(err, 'Não foi possível gerar o PDF. Tente novamente ou utilize Imprimir A4.'));
    } finally {
      setIsExporting(false);
    }
  };

  // 5. Impressão A4 isolada usando exatamente a mesma função da Ficha Individual
  const handlePrintA4 = () => {
    triggerHaptic('selection');
    if (subView !== 'preview') {
      setSubView('preview');
      setTimeout(() => printSinglePageA4Clean('turma-lista-a4-sheet'), 80);
    } else {
      printSinglePageA4Clean('turma-lista-a4-sheet');
    }
  };

  // 6. Exportar CSV na vista Base de Dados
  const handleExportCsv = () => {
    if (displayedStudents.length === 0) return;
    triggerHaptic('selection');
    const headers = ['Nº', 'Nome Completo', 'Sexo', 'Data de Nascimento'];
    const rows = displayedStudents.map((s) => [
      String(s.numeroOrdem).padStart(2, '0'),
      `"${s.nomeCompleto.replace(/"/g, '""')}"`,
      s.genero,
      formatDobPt(s.dataNascimento),
    ]);
    const csv = [headers.join(';'), ...rows.map((r) => r.join(';'))].join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const safeClass = turmaData.metadata.classe.replace(/[^a-zA-Z0-9]/g, '_');
    const safeTurma = turmaData.metadata.turma.replace(/[^a-zA-Z0-9]/g, '_');
    link.download = `Lista_${safeClass}_${safeTurma}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    triggerHaptic('success');
    notifySuccess('Ficheiro CSV exportado com sucesso.');
  };

  if (!isOpen) return null;

  const { metadata } = turmaData;
  const cleanTurma = metadata.turma.replace(/^Turma\s+/i, '');
  const cleanSala = metadata.sala.replace(/^Sala\s+/i, '');

  const cellNormalStyle: React.CSSProperties = {
    border: '1px solid #000000',
    padding: '5px 8px',
    fontSize: '8pt',
    fontWeight: 400,
    lineHeight: 1.35,
    verticalAlign: 'middle',
  };

  const cellHeaderStyle: React.CSSProperties = {
    border: '1px solid #000000',
    padding: '5px 8px',
    fontSize: '10pt',
    fontWeight: 700,
    lineHeight: 1.35,
    verticalAlign: 'middle',
  };

  const chapterTitleStyle: React.CSSProperties = {
    fontSize: '10pt',
    fontWeight: 700,
    lineHeight: 1.35,
    margin: '0 0 5px 0',
    textAlign: 'left',
  };

  const pillControlClass =
    'h-10 px-4 rounded-full ring-1 ring-[#E8E8ED] bg-[#F3F5F8] text-xs sm:text-sm text-[#1E2024] outline-none transition-all focus:bg-white focus:ring-2 focus:ring-[#E05A4F]';

  return (
    <ModalShell
      id="turma-student-list-pdf-modal"
      isOpen={isOpen}
      onClose={onClose}
      title="Lista Nominal da Turma"
      subtitle={`${metadata.escola}, ${metadata.classe} (${metadata.turma}), Ano Lectivo ${metadata.anoLectivo}`}
      icon={<SigreIcon name="assignment" size={20} />}
      maxWidthClass="max-w-6xl"
      bodyClassName="flex-1 overflow-y-auto p-3.5 sm:p-6 space-y-4 sm:space-y-5 bg-[#F3F5F8] print:bg-white print:overflow-visible print:p-0"
      printClean
      headerRight={
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
            }}
            className="h-9 px-3.5 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-xs font-semibold text-[#1E2024] flex items-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer"
            title="Alternar ordenação alfabética"
          >
            <SigreIcon name="swap_vert" size={14} />
            <span className="hidden sm:inline">Ordem: {sortDirection === 'asc' ? 'A–Z' : 'Z–A'}</span>
          </button>

          <ActionProgressButton
            id="btn-modal-baixar-pdf-az"
            type="button"
            variant="primary"
            size="sm"
            actionKey={`turma-pdf-${metadata.classe}-${metadata.turma}`}
            onClick={handleDownloadPdf}
            busy={isExporting}
            label={exportSuccess ? 'PDF Gerado' : 'Descarregar PDF'}
            busyLabel="A gerar PDF..."
            icon={<SigreIcon name={exportSuccess ? 'check' : 'download'} size={14} />}
          />

          <button
            type="button"
            onClick={handlePrintA4}
            className="h-9 px-3.5 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1E2024] text-xs font-semibold flex items-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer"
            title="Imprimir Folha A4"
          >
            <SigreIcon name="print" size={14} />
            <span className="hidden sm:inline">Imprimir A4</span>
          </button>
        </div>
      }
    >
      <div className="no-print flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 bg-white p-1.5 rounded-full ring-1 ring-[#E8E8ED] w-full sm:w-fit">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setSubView('database');
                }}
                className={`flex-1 sm:flex-initial justify-center h-9 px-4 rounded-full text-xs sm:text-sm font-semibold flex items-center gap-2 transition-all active:scale-[0.97] cursor-pointer whitespace-nowrap ${
                  subView === 'database'
                    ? 'bg-[#E05A4F] text-white'
                    : 'text-[#6E6E73] hover:text-[#1E2024] hover:bg-[#F3F5F8]'
                }`}
              >
                <SigreIcon name="database" size={16} className="shrink-0" />
                <span>Base de Dados ({displayedStudents.length})</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setSubView('preview');
                }}
                className={`flex-1 sm:flex-initial justify-center h-9 px-4 rounded-full text-xs sm:text-sm font-semibold flex items-center gap-2 transition-all active:scale-[0.97] cursor-pointer whitespace-nowrap ${
                  subView === 'preview'
                    ? 'bg-[#E05A4F] text-white'
                    : 'text-[#6E6E73] hover:text-[#1E2024] hover:bg-[#F3F5F8]'
                }`}
              >
                <SigreIcon name="description" size={16} className="shrink-0" />
                <span>Pré-visualização A4</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {canSelectSchool && (
                <div className="flex items-center gap-2 bg-white ring-1 ring-[#E8E8ED] rounded-full h-10 px-4 max-w-full">
                  <label
                    htmlFor="select-escola-modal"
                    className="text-xs font-semibold text-[#6E6E73] whitespace-nowrap"
                  >
                    Escola:
                  </label>
                  <select
                    id="select-escola-modal"
                    value={selectedSchool}
                    onChange={(e) => {
                      triggerHaptic('selection');
                      setSelectedSchool(e.target.value);
                    }}
                    className="text-xs sm:text-sm font-semibold text-[#1E2024] bg-transparent outline-none cursor-pointer max-w-[200px] truncate"
                  >
                    <option value={ALL_FILTER_SENTINEL}>Todas as Escolas</option>
                    {schools.map((sc) => (
                      <option key={sc.id || sc.name} value={sc.name}>
                        {sc.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex items-center gap-2 bg-white ring-1 ring-[#E8E8ED] rounded-full h-10 px-4">
                <label
                  htmlFor="select-classe-modal"
                  className="text-xs font-semibold text-[#6E6E73] whitespace-nowrap"
                >
                  Classe:
                </label>
                <select
                  id="select-classe-modal"
                  value={selectedClass}
                  onChange={(e) => {
                    triggerHaptic('selection');
                    setSelectedClass(e.target.value);
                  }}
                  className="text-xs sm:text-sm font-semibold text-[#1E2024] bg-transparent outline-none cursor-pointer"
                >
                  {canSelectAllScope && (
                    <option value={ALL_FILTER_SENTINEL}>Todas as Classes</option>
                  )}
                  {availableClasses.map((cls) => (
                    <option key={cls} value={cls}>
                      {cls}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2 bg-white ring-1 ring-[#E8E8ED] rounded-full h-10 px-4">
                <label
                  htmlFor="select-turma-modal"
                  className="text-xs font-semibold text-[#6E6E73] whitespace-nowrap"
                >
                  Turma:
                </label>
                <select
                  id="select-turma-modal"
                  value={selectedTurma}
                  onChange={(e) => {
                    triggerHaptic('selection');
                    setSelectedTurma(e.target.value);
                  }}
                  className="text-xs sm:text-sm font-semibold text-[#1E2024] bg-transparent outline-none cursor-pointer"
                >
                  {canSelectAllScope && (
                    <option value={ALL_FILTER_SENTINEL}>Todas as Turmas</option>
                  )}
                  {availableTurmas.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              {canSelectAllScope && (
                <div className="flex items-center gap-2 bg-white ring-1 ring-[#E8E8ED] rounded-full h-10 px-4">
                  <label
                    htmlFor="select-docfilter-modal"
                    className="text-xs font-semibold text-[#6E6E73] whitespace-nowrap"
                  >
                    Filtro:
                  </label>
                  <select
                    id="select-docfilter-modal"
                    value={docFilter}
                    onChange={(e) => {
                      triggerHaptic('selection');
                      setDocFilter(e.target.value as TurmaDocFilter);
                    }}
                    className="text-xs sm:text-sm font-semibold text-[#1E2024] bg-transparent outline-none cursor-pointer"
                  >
                    <option value="all">Todos os Alunos</option>
                    <option value="with-docs">Com Documentos</option>
                    <option value="without-docs">Sem Documentos</option>
                    <option value="albino">Com Albinismo</option>
                  </select>
                </div>
              )}

              <div className="relative w-full sm:w-60 sm:flex-1">
                <SigreIcon name="search" size={16} className="text-[#6E6E73] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  placeholder="Procurar aluno..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  aria-label="Procurar aluno na lista da turma"
                  className={`${pillControlClass} w-full pl-10 pr-4 bg-white`}
                />
              </div>
            </div>
          </div>

          {subView === 'database' && (
            <SoftTableShell
              className="no-print"
              header={
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-[12px] bg-[#F3F5F8] flex items-center justify-center text-[#1E2024]">
                      <SigreIcon name="database" size={16} />
                    </div>
                    <h3 className="text-sm sm:text-base font-bold text-[#1E2024]">
                      {metadata.classe} ({metadata.turma}), {displayedStudents.length} alunos
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {displayedStudents.length > 0 && (
                      <button
                        type="button"
                        onClick={handleExportCsv}
                        className="h-9 px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-xs font-semibold text-[#1E2024] inline-flex items-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer"
                      >
                        <SigreIcon name="download" size={14} />
                        <span>Exportar CSV</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        setSubView('preview');
                      }}
                      className="h-9 px-4 rounded-full bg-[#E05A4F] hover:bg-[#C94237] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer"
                    >
                      <SigreIcon name="visibility" size={14} />
                      <span>Ver Folha A4</span>
                    </button>
                  </div>
                </div>
              }
            >
              <table className="w-full border-collapse text-xs min-w-[600px]">
                <thead className="sticky top-0 z-10 bg-[#F3F5F8]">
                  <tr>
                    <th className="text-center px-3.5 py-3 border-b border-[#E8E8ED] font-semibold text-[#6E6E73] w-16">
                      N.º
                    </th>
                    <th className="text-left px-3.5 py-3 border-b border-[#E8E8ED] font-semibold text-[#6E6E73]">
                      Nome Completo
                    </th>
                    {isMultiScope && (
                      <th className="text-center px-3.5 py-3 border-b border-[#E8E8ED] font-semibold text-[#6E6E73] w-40">
                        Classe / Turma
                      </th>
                    )}
                    <th className="text-center px-3.5 py-3 border-b border-[#E8E8ED] font-semibold text-[#6E6E73] w-24">
                      Sexo
                    </th>
                    <th className="text-center px-3.5 py-3 border-b border-[#E8E8ED] font-semibold text-[#6E6E73] w-40">
                      Data de Nascimento
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E8ED]">
                  {displayedStudents.length === 0 ? (
                    <tr>
                      <td colSpan={isMultiScope ? 5 : 4} className="px-4 py-8 text-center text-[#6E6E73]">
                        Nenhum aluno encontrado para os critérios seleccionados.
                      </td>
                    </tr>
                  ) : (
                    displayedStudents.map((student) => (
                      <tr key={student.id} className="hover:bg-[#F3F5F8] transition-colors">
                        <td className="px-3.5 py-2.5 text-center font-mono font-semibold text-[#383B42]">
                          {String(student.numeroOrdem).padStart(2, '0')}
                        </td>
                        <td className="px-3.5 py-2.5 font-semibold text-[#1E2024]">
                          {student.nomeCompleto}
                        </td>
                        {isMultiScope && (
                          <td className="px-3.5 py-2.5 text-center text-[#383B42]">
                            {[student.classe, student.turma].filter(Boolean).join(', ') || '—'}
                          </td>
                        )}
                        <td className="px-3.5 py-2.5 text-center font-semibold text-[#383B42]">
                          {student.genero}
                        </td>
                        <td className="px-3.5 py-2.5 text-center font-mono text-[#383B42]">
                          {formatDobPt(student.dataNascimento)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </SoftTableShell>
          )}

          <section
            id="turma-lista-live-preview-panel"
            className={`${
              subView === 'preview' ? 'block' : 'hidden print:block'
            } bg-white rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#1E2024]/[0.04] p-5 sm:p-6 space-y-4 print:ring-0 print:p-0 print:shadow-none`}
          >
            <div className="no-print flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E8E8ED]">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-[12px] bg-[#F3F5F8] flex items-center justify-center text-[#1E2024]">
                  <SigreIcon name="description" size={16} />
                </div>
                <h3 className="text-sm sm:text-base font-bold text-[#1E2024]">
                  {metadata.classe} ({metadata.turma}), {displayedStudents.length} alunos
                </h3>
              </div>
            </div>

            <A4ScaledPreviewShell
              orientation="portrait"
              title="Folha A4 — Lista Nominal"
              onPrint={handlePrintA4}
            >
              <div
                id="turma-lista-a4-sheet"
                className="bg-white w-[794px] max-w-none p-10 md:px-[16mm] md:py-[14mm] ring-1 ring-[#E8E8ED] print:ring-0 print:w-full print:max-w-none shadow-[var(--shadow-soft-card)] print:shadow-none text-black mx-auto font-normal"
                style={{
                  fontFamily: "'Times New Roman', Times, serif",
                  fontSize: '9.5pt',
                  fontWeight: 400,
                  lineHeight: 1.4,
                  color: '#000000',
                }}
              >
                {/* 1. Cabeçalho Institucional + Insígnia da República de Angola */}
                <div
                  className="a4-eval-section"
                  style={{
                    textAlign: 'center',
                    marginBottom: '12px',
                    pageBreakInside: 'avoid',
                    breakInside: 'avoid',
                  }}
                >
                  <div style={{ textAlign: 'center', marginBottom: '8px' }}>
                    <img
                      src={emblemAngolaImg}
                      alt="Insígnia da República de Angola"
                      className="ficha-emblem-img"
                      style={{
                        width: '80px',
                        height: '80px',
                        maxHeight: '80px',
                        objectFit: 'contain',
                        display: 'block',
                        margin: '0 auto',
                      }}
                    />
                  </div>
                  <p
                    className="font-bold ficha-title-10"
                    style={{
                      fontSize: '10pt',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      lineHeight: 1.35,
                      margin: '0 0 2px 0',
                      textAlign: 'center',
                    }}
                  >
                    REPÚBLICA DE ANGOLA
                  </p>
                  <p
                    className="font-bold ficha-title-10"
                    style={{
                      fontSize: '10pt',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      lineHeight: 1.35,
                      margin: '0 0 2px 0',
                      textAlign: 'center',
                    }}
                  >
                    GOVERNO PROVINCIAL DE MALANJE
                  </p>
                  <p
                    className="font-bold ficha-title-10"
                    style={{
                      fontSize: '10pt',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      lineHeight: 1.35,
                      margin: '0 0 2px 0',
                      textAlign: 'center',
                    }}
                  >
                    ADMINISTRAÇÃO MUNICIPAL DO QUÊSSUA
                  </p>
                  <p
                    className="font-bold ficha-title-10"
                    style={{
                      fontSize: '10pt',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      lineHeight: 1.35,
                      margin: '0 0 8px 0',
                      textAlign: 'center',
                    }}
                  >
                    DIRECÇÃO MUNICIPAL DE EDUCAÇÃO
                  </p>
                  <h1
                    className="font-bold ficha-title-10"
                    style={{
                      fontSize: '10pt',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      lineHeight: 1.38,
                      margin: '0 auto',
                      maxWidth: '96%',
                      textAlign: 'center',
                    }}
                  >
                    LISTA NOMINAL DOS ALUNOS POR TURMA — ANO LECTIVO {metadata.anoLectivo}
                  </h1>
                </div>

                {/* 2. Cabeçalho resumido sem tabela nem rótulos redundantes */}
                {(() => {
                  const scopeParts = [
                    !/todas/i.test(metadata.classe) ? metadata.classe : '',
                    !/todas/i.test(metadata.turma) ? `Turma ${cleanTurma}` : '',
                    !/todos/i.test(metadata.turno) ? metadata.turno : '',
                    !/todas/i.test(metadata.sala) ? `Sala ${cleanSala}` : '',
                  ].filter(Boolean);
                  const escolaLabel = /todas/i.test(metadata.escola)
                    ? 'Quêssua, Malanje — Todas as Escolas'
                    : `${metadata.escola}, Quêssua`;
                  const showProfessor =
                    metadata.professorTitular &&
                    !/equipa docente|sem docente/i.test(metadata.professorTitular);
                  const summaryLine =
                    scopeParts.length > 0 ? scopeParts.join(', ') : 'Todas as classes e turmas';
                  return (
                    <div
                      className="a4-eval-section"
                      style={{
                        marginBottom: '12px',
                        paddingBottom: '6px',
                        borderBottom: '1px solid #000000',
                        fontSize: '9pt',
                        lineHeight: 1.35,
                        pageBreakInside: 'avoid',
                        breakInside: 'avoid',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'baseline',
                          gap: '12px',
                        }}
                      >
                        <span style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{escolaLabel}</span>
                        <span style={{ whiteSpace: 'nowrap' }}>{metadata.dataEmissao}</span>
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'baseline',
                          gap: '12px',
                          marginTop: '2px',
                        }}
                      >
                        <span>
                          {summaryLine}
                          {showProfessor ? ` — Prof.: ${metadata.professorTitular}` : ''}
                        </span>
                        <span style={{ whiteSpace: 'nowrap' }}>
                          {displayedStudents.length} aluno{displayedStudents.length === 1 ? '' : 's'}
                        </span>
                      </div>
                    </div>
                  );
                })()}

                {/* 3. Relação Nominal dos Alunos */}
                <div style={{ marginBottom: '14px' }}>
                  <p className="font-bold ficha-title-10" style={chapterTitleStyle}>
                    Relação Nominal dos Alunos ({sortDirection === 'asc' ? 'Ordem Alfabética A–Z' : 'Ordem Z–A'})
                  </p>
                  <table
                    style={{
                      width: '100%',
                      borderCollapse: 'collapse',
                      border: '1px solid #000000',
                      tableLayout: 'fixed',
                    }}
                  >
                    <thead>
                      <tr>
                        <th
                          className="font-bold ficha-title-10"
                          style={{ ...cellHeaderStyle, width: isMultiScope ? '8%' : '10%', textAlign: 'center' }}
                        >
                          N.º
                        </th>
                        <th
                          className="font-bold ficha-title-10"
                          style={{ ...cellHeaderStyle, width: isMultiScope ? '42%' : '52%', textAlign: 'left' }}
                        >
                          Nome Completo
                        </th>
                        {isMultiScope && (
                          <th
                            className="font-bold ficha-title-10"
                            style={{ ...cellHeaderStyle, width: '20%', textAlign: 'center' }}
                          >
                            Classe / Turma
                          </th>
                        )}
                        <th
                          className="font-bold ficha-title-10"
                          style={{ ...cellHeaderStyle, width: isMultiScope ? '10%' : '14%', textAlign: 'center' }}
                        >
                          Sexo
                        </th>
                        <th
                          className="font-bold ficha-title-10"
                          style={{ ...cellHeaderStyle, width: isMultiScope ? '20%' : '24%', textAlign: 'center' }}
                        >
                          Data de Nascimento
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {displayedStudents.length === 0 ? (
                        <tr>
                          <td colSpan={isMultiScope ? 5 : 4} style={{ ...cellNormalStyle, textAlign: 'center', padding: '16px 8px' }}>
                            Nenhum aluno encontrado para os critérios selecionados.
                          </td>
                        </tr>
                      ) : (
                        displayedStudents.map((student) => (
                          <tr key={student.id}>
                            <td style={{ ...cellNormalStyle, textAlign: 'center' }}>
                              {String(student.numeroOrdem).padStart(2, '0')}
                            </td>
                            <td style={{ ...cellNormalStyle, textAlign: 'left' }}>
                              {student.nomeCompleto}
                            </td>
                            {isMultiScope && (
                              <td style={{ ...cellNormalStyle, textAlign: 'center' }}>
                                {[student.classe, student.turma].filter(Boolean).join(', ') || '—'}
                              </td>
                            )}
                            <td style={{ ...cellNormalStyle, textAlign: 'center' }}>
                              {student.genero}
                            </td>
                            <td style={{ ...cellNormalStyle, textAlign: 'center' }}>
                              {formatDobPt(student.dataNascimento)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {/* 4. Homologação e Assinaturas (mesmo espaçamento e estrutura da Ficha Individual) */}
                <div
                  className="a4-eval-section"
                  style={{
                    paddingTop: '8px',
                    pageBreakInside: 'avoid',
                    breakInside: 'avoid',
                  }}
                >
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: '32px',
                      textAlign: 'center',
                    }}
                  >
                    <div style={{ textAlign: 'center' }}>
                      <p
                        className="font-bold ficha-title-10"
                        style={{
                          fontSize: '10pt',
                          fontWeight: 700,
                          margin: '0 0 36px 0',
                          textAlign: 'center',
                        }}
                      >
                        O(A) Professor(a) da Turma
                      </p>
                      <div
                        className="ficha-sig-line"
                        style={{
                          width: '250px',
                          maxWidth: '100%',
                          borderBottom: '1.5px solid #000000',
                          margin: '0 auto',
                          height: '2px',
                        }}
                      />
                      <p
                        style={{
                          marginTop: '6px',
                          fontSize: '8.5pt',
                          fontWeight: 600,
                          textAlign: 'center',
                        }}
                      >
                        {metadata.professorTitular}
                      </p>
                    </div>

                    <div style={{ textAlign: 'center' }}>
                      <p
                        className="font-bold ficha-title-10"
                        style={{
                          fontSize: '10pt',
                          fontWeight: 700,
                          margin: '0 0 36px 0',
                          textAlign: 'center',
                        }}
                      >
                        O(A) Subdirector(a) Pedagógico(a)
                      </p>
                      <div
                        className="ficha-sig-line"
                        style={{
                          width: '250px',
                          maxWidth: '100%',
                          borderBottom: '1.5px solid #000000',
                          margin: '0 auto',
                          height: '2px',
                        }}
                      />
                      <p
                        style={{
                          marginTop: '6px',
                          fontSize: '8.5pt',
                          fontWeight: 600,
                          textAlign: 'center',
                        }}
                      >
                        {metadata.subdiretorPedagogico}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </A4ScaledPreviewShell>
          </section>
    </ModalShell>
  );
};
