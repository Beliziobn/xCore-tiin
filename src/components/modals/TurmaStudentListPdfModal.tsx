import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  FileDown,
  Printer,
  Search,
  Database,
  FileText,
  ArrowUpDown,
  Check,
  Loader2,
  ClipboardList,
  Download,
  Eye,
} from 'lucide-react';
import emblemAngolaImg from '../../assets/images/Emblem_of_Angola.svg.webp';
import {
  getStudentsForTurma,
  getAvailableClassesAndTurmasFromStudents,
  normalizeClasseName,
  normalizeTurmaName,
  TurmaStudentListResult,
} from '../../utils/turmaStudentsService';
import { exportTurmaStudentListToPDF } from '../../utils/turmaPdfExporter';
import { printSinglePageA4Clean } from '../../utils/declaracaoPdfGenerator';
import type { TeacherTurmaAssignment } from '../../types';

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
  teacherAssignedTurmas?: TeacherTurmaAssignment[];
  professorTitular?: string;
}

export const TurmaStudentListPdfModal: React.FC<TurmaStudentListPdfModalProps> = ({
  isOpen,
  onClose,
  initialClass = '4ª Classe',
  initialTurma = 'Turma A',
  schoolName = '',
  teacherAssignedTurmas,
  professorTitular,
}) => {
  const hasTeacherScope = Boolean(teacherAssignedTurmas && teacherAssignedTurmas.length > 0);

  // 1. Hooks incondicionais
  const [selectedClass, setSelectedClass] = useState<string>(
    normalizeClasseName(initialClass) || '4ª Classe'
  );
  const [selectedTurma, setSelectedTurma] = useState<string>(
    normalizeTurmaName(initialTurma) || 'Turma A'
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [subView, setSubView] = useState<'preview' | 'database'>('preview');
  const [isExporting, setIsExporting] = useState(false);
  const [exportSuccess, setExportSuccess] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [syncVersion, setSyncVersion] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    if (initialClass) setSelectedClass(normalizeClasseName(initialClass) || initialClass);
    if (initialTurma) setSelectedTurma(normalizeTurmaName(initialTurma));
  }, [isOpen, initialClass, initialTurma]);

  useEffect(() => {
    const handleSync = () => setSyncVersion((v) => v + 1);
    window.addEventListener('sigre-data-synced', handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      window.removeEventListener('sigre-data-synced', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, []);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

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
    return getAvailableClassesAndTurmasFromStudents();
  }, [isOpen, syncVersion, hasTeacherScope, teacherAssignedTurmas, selectedClass]);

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

  // 2. Obter lista oficial da turma (sempre atualizada quando modal abre ou alunos são cadastrados)
  const turmaData: TurmaStudentListResult = useMemo(() => {
    return getStudentsForTurma({
      gradeClass: selectedClass,
      turma: selectedTurma,
      schoolName,
      professorTitular,
    });
  }, [selectedClass, selectedTurma, schoolName, professorTitular, isOpen, syncVersion]);

  // 3. Filtragem e ordenação (A-Z / Z-A) com numeração sequencial consistente
  const displayedStudents = useMemo(() => {
    let list = [...turmaData.students];

    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      list = list.filter(
        (s) =>
          s.nomeCompleto.toLowerCase().includes(q) ||
          s.condicaoMatricula.toLowerCase().includes(q) ||
          s.codigoMatricula.toLowerCase().includes(q)
      );
    }

    list.sort((a, b) => {
      const cmp = a.nomeCompleto.localeCompare(b.nomeCompleto, 'pt-PT', { sensitivity: 'base' });
      return sortDirection === 'asc' ? cmp : -cmp;
    });

    return list;
  }, [turmaData.students, searchTerm, sortDirection]);

  const exportableData: TurmaStudentListResult = useMemo(
    () => ({
      ...turmaData,
      students: displayedStudents,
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
      showToast('Lista nominal em PDF gerada com sucesso.');
      setTimeout(() => {
        setExportSuccess(false);
      }, 3500);
    } catch (err) {
      console.error('Erro ao gerar PDF da turma:', err);
      showToast('Não foi possível gerar o PDF. Tente novamente.');
    } finally {
      setIsExporting(false);
    }
  };

  // 5. Impressão A4 isolada usando exatamente a mesma função da Ficha Individual
  const handlePrintA4 = () => {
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
    showToast('Ficheiro CSV exportado com sucesso.');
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
    'h-10 px-3.5 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm text-slate-900 outline-none transition-all focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10';

  return (
    <div
      id="turma-student-list-pdf-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-5 bg-slate-950/65 backdrop-blur-xs animate-in fade-in duration-150"
    >
      <div className="bg-[#f8f9fa] rounded-2xl shadow-2xl border border-slate-200 w-full max-w-6xl max-h-[94dvh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
        {toastMsg && (
          <div className="no-print fixed top-4 left-4 right-4 sm:left-auto sm:top-6 sm:right-6 z-60 bg-white text-[#232529] px-4 py-3 rounded-full shadow-[var(--shadow-soft-modal)] border border-[#E8E8ED] flex items-center gap-2.5 text-xs sm:text-sm font-semibold">
            <Check className="w-4 h-4 text-[#f75142] shrink-0" />
            <span className="min-w-0 break-words">{toastMsg}</span>
          </div>
        )}

        <div className="no-print bg-white px-4 sm:px-7 py-3.5 sm:py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 sm:gap-4 border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-800 shrink-0">
              <ClipboardList className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight truncate">
                Lista Nominal da Turma
              </h2>
              <p className="text-xs text-slate-500 truncate">
                {metadata.escola}, {metadata.classe} ({metadata.turma}), Ano Lectivo {metadata.anoLectivo}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
              className="h-10 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Alternar ordenação alfabética"
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              <span>Ordem: {sortDirection === 'asc' ? 'A–Z' : 'Z–A'}</span>
            </button>

            <button
              id="btn-modal-baixar-pdf-az"
              type="button"
              onClick={handleDownloadPdf}
              disabled={isExporting}
              className="h-10 px-4 rounded-xl bg-[#f75142] hover:bg-[#f75142] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer disabled:opacity-50"
            >
              {isExporting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>A gerar PDF...</span>
                </>
              ) : exportSuccess ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>PDF Gerado</span>
                </>
              ) : (
                <>
                  <FileDown className="w-3.5 h-3.5" />
                  <span>Baixar PDF</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handlePrintA4}
              className="h-10 px-4 rounded-xl bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer"
              title="Imprimir Folha A4"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimir A4</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar janela"
              className="w-10 h-10 rounded-xl border border-slate-200 bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center transition-colors cursor-pointer ml-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3.5 sm:p-6 space-y-4 sm:space-y-5">
          <div className="no-print flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 bg-white p-1 rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] w-full sm:w-fit shadow-xs">
              <button
                type="button"
                onClick={() => setSubView('database')}
                className={`flex-1 sm:flex-initial justify-center h-9 px-3.5 sm:px-4 rounded-lg text-xs sm:text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                  subView === 'database'
                    ? 'bg-[#f75142] text-white font-bold'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <Database className="w-4 h-4 shrink-0" />
                <span>Base de Dados ({displayedStudents.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setSubView('preview')}
                className={`flex-1 sm:flex-initial justify-center h-9 px-3.5 sm:px-4 rounded-lg text-xs sm:text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                  subView === 'preview'
                    ? 'bg-[#f75142] text-white font-bold'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <FileText className="w-4 h-4 shrink-0" />
                <span>Pré-visualização A4</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-2 bg-white border border-slate-300 rounded-xl h-10 px-3.5">
                <label
                  htmlFor="select-classe-modal"
                  className="text-xs font-semibold text-slate-500 whitespace-nowrap"
                >
                  Classe:
                </label>
                <select
                  id="select-classe-modal"
                  value={selectedClass}
                  onChange={(e) => setSelectedClass(e.target.value)}
                  className="text-xs sm:text-sm font-semibold text-slate-900 bg-transparent outline-none cursor-pointer"
                >
                  {availableClasses.map((cls) => (
                    <option key={cls} value={cls}>
                      {cls}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2 bg-white border border-slate-300 rounded-xl h-10 px-3.5">
                <label
                  htmlFor="select-turma-modal"
                  className="text-xs font-semibold text-slate-500 whitespace-nowrap"
                >
                  Turma:
                </label>
                <select
                  id="select-turma-modal"
                  value={selectedTurma}
                  onChange={(e) => setSelectedTurma(e.target.value)}
                  className="text-xs sm:text-sm font-semibold text-slate-900 bg-transparent outline-none cursor-pointer"
                >
                  {availableTurmas.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div className="relative w-full sm:w-60 sm:flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  placeholder="Procurar aluno..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  aria-label="Procurar aluno na lista da turma"
                  className={`${pillControlClass} w-full pl-9 pr-4`}
                />
              </div>
            </div>
          </div>

          {subView === 'database' && (
            <section className="no-print bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 sm:p-6 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center text-slate-700">
                    <Database className="w-4 h-4" />
                  </div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900">
                    {metadata.classe} ({metadata.turma}), {displayedStudents.length} alunos
                  </h3>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {displayedStudents.length > 0 && (
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      className="h-9 px-3.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Exportar CSV</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSubView('preview')}
                    className="h-9 px-3.5 rounded-xl bg-[#f75142] hover:bg-[#f75142] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Ver Folha A4</span>
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto max-h-[460px] overflow-y-auto border border-slate-200 rounded-xl">
                <table className="w-full border-collapse text-xs min-w-[600px]">
                  <thead className="sticky top-0 z-10 bg-slate-50">
                    <tr>
                      <th className="text-center px-3.5 py-2.5 border-b border-slate-200 font-semibold text-slate-700 w-16">
                        N.º                       </th>
                      <th className="text-left px-3.5 py-2.5 border-b border-slate-200 font-semibold text-slate-700">
                        Nome Completo
                      </th>
                      <th className="text-center px-3.5 py-2.5 border-b border-slate-200 font-semibold text-slate-700 w-24">
                        Sexo
                      </th>
                      <th className="text-center px-3.5 py-2.5 border-b border-slate-200 font-semibold text-slate-700 w-40">
                        Data de Nascimento
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {displayedStudents.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                          Nenhum aluno encontrado para os critérios selecionados.
                        </td>
                      </tr>
                    ) : (
                      displayedStudents.map((student) => (
                        <tr key={student.id} className="hover:bg-slate-50 transition-colors">
                          <td className="px-3.5 py-2.5 text-center font-mono font-semibold text-slate-700">
                            {String(student.numeroOrdem).padStart(2, '0')}
                          </td>
                          <td className="px-3.5 py-2.5 font-semibold text-slate-900">
                            {student.nomeCompleto}
                          </td>
                          <td className="px-3.5 py-2.5 text-center font-semibold text-slate-700">
                            {student.genero}
                          </td>
                          <td className="px-3.5 py-2.5 text-center font-mono text-slate-700">
                            {formatDobPt(student.dataNascimento)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section
            id="turma-lista-live-preview-panel"
            className={`${
              subView === 'preview' ? 'block' : 'hidden print:block'
            } bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-4 print:border-0 print:p-0 print:shadow-none`}
          >
            <div className="no-print flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center text-slate-700">
                  <FileText className="w-4 h-4" />
                </div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  {metadata.classe} ({metadata.turma}), {displayedStudents.length} alunos
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={isExporting}
                  className="h-9 px-3.5 rounded-xl bg-[#f75142] hover:bg-[#f75142] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  <span>Baixar PDF</span>
                </button>

                <button
                  type="button"
                  onClick={handlePrintA4}
                  className="h-9 px-3.5 rounded-xl bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Imprimir A4</span>
                </button>
              </div>
            </div>

            <div className="flex justify-start sm:justify-center overflow-x-auto w-full bg-[#f8f9fa] p-2.5 sm:p-8 rounded-2xl border border-slate-200/70 print:overflow-visible print:bg-white print:block print:m-0 print:p-0 print:border-0">
              <div
                id="turma-lista-a4-sheet"
                className="bg-white w-full max-w-[210mm] p-6 sm:p-10 md:px-[16mm] md:py-[14mm] border border-slate-200/90 print:border-0 shadow-xs print:shadow-none text-black mx-auto font-normal"
                style={{
                  fontFamily:
                    "'Century Gothic', CenturyGothic, AppleGothic, 'URW Gothic L', 'Avant Garde', sans-serif",
                  fontSize: '8pt',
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

                {/* 2. Identificação: a), b), c) e Dados da Turma (Tabela 1px #000000) */}
                <div
                  className="a4-eval-section"
                  style={{
                    marginBottom: '12px',
                    pageBreakInside: 'avoid',
                    breakInside: 'avoid',
                  }}
                >
                  <table
                    style={{
                      width: '100%',
                      borderCollapse: 'collapse',
                      border: '1px solid #000000',
                      tableLayout: 'fixed',
                    }}
                  >
                    <tbody>
                      <tr>
                        <td colSpan={2} style={{ ...cellNormalStyle, textAlign: 'left' }}>
                          <span style={{ marginRight: '6px' }}>a) Província:</span>
                          <span>Malanje</span>
                        </td>
                        <td colSpan={2} style={{ ...cellNormalStyle, textAlign: 'left' }}>
                          <span style={{ marginRight: '6px' }}>b) Município:</span>
                          <span>Quêssua</span>
                        </td>
                      </tr>
                      <tr>
                        <td colSpan={4} style={{ ...cellNormalStyle, textAlign: 'left' }}>
                          <span style={{ marginRight: '6px' }}>c) Escola / Instituição:</span>
                          <span>{metadata.escola}</span>
                        </td>
                      </tr>
                      <tr>
                        <td style={{ ...cellNormalStyle, textAlign: 'left', width: '24%' }}>
                          <span style={{ marginRight: '4px' }}>Classe:</span>
                          <span>{metadata.classe}</span>
                        </td>
                        <td style={{ ...cellNormalStyle, textAlign: 'left', width: '18%' }}>
                          <span style={{ marginRight: '4px' }}>Turma:</span>
                          <span>{cleanTurma}</span>
                        </td>
                        <td style={{ ...cellNormalStyle, textAlign: 'left', width: '38%' }}>
                          <span style={{ marginRight: '4px' }}>Período:</span>
                          <span>{metadata.turno}</span>
                        </td>
                        <td style={{ ...cellNormalStyle, textAlign: 'left', width: '20%' }}>
                          <span style={{ marginRight: '4px' }}>Sala:</span>
                          <span>{cleanSala}</span>
                        </td>
                      </tr>
                      <tr>
                        <td colSpan={2} style={{ ...cellNormalStyle, textAlign: 'left' }}>
                          <span style={{ marginRight: '4px' }}>Professor(a) da Turma:</span>
                          <span>{metadata.professorTitular}</span>
                        </td>
                        <td colSpan={2} style={{ ...cellNormalStyle, textAlign: 'left' }}>
                          <span style={{ marginRight: '4px' }}>Data de Emissão:</span>
                          <span>{metadata.dataEmissao}</span>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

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
                          style={{ ...cellHeaderStyle, width: '10%', textAlign: 'center' }}
                        >
                          N.º                         </th>
                        <th
                          className="font-bold ficha-title-10"
                          style={{ ...cellHeaderStyle, width: '52%', textAlign: 'left' }}
                        >
                          Nome Completo
                        </th>
                        <th
                          className="font-bold ficha-title-10"
                          style={{ ...cellHeaderStyle, width: '14%', textAlign: 'center' }}
                        >
                          Sexo
                        </th>
                        <th
                          className="font-bold ficha-title-10"
                          style={{ ...cellHeaderStyle, width: '24%', textAlign: 'center' }}
                        >
                          Data de Nascimento
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {displayedStudents.length === 0 ? (
                        <tr>
                          <td colSpan={4} style={{ ...cellNormalStyle, textAlign: 'center', padding: '16px 8px' }}>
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
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
