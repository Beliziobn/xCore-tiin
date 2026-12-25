import React, { useState, useMemo } from 'react';
import {
  X,
  FileSpreadsheet,
  ArrowDownToLine,
  RotateCcw,
  Search,
} from 'lucide-react';
import type { AdminSchool, AdminTeacher, AdminDirector, AdminStudent, UserAccount } from '../../types';
import {
  getUnifiedSystemDataset,
  filterDatasetForSchoolDirector,
  getOfficialSigeFileName,
} from '../../utils/excelExport';
import {
  aggregateSigeDataset,
  exportOfficialSigeExcel,
  exportStandaloneSigeHtml,
  buildSigeConsolidadoRows,
  buildSigeVagasAprovadasRows,
} from '../../utils/sigeAggregation';
import type { SigeAggregatedReport } from '../../utils/sigeAggregation';
import { getActiveDirectorSchool } from '../../utils/studentStorage';
import emblemAngolaImg from '../../assets/images/Emblem_of_Angola.svg.webp';

interface SigeOfficialViewerModalProps {
  isOpen: boolean;
  onClose: () => void;
  schools?: AdminSchool[];
  teachers?: AdminTeacher[];
  directors?: AdminDirector[];
  students?: AdminStudent[];
  currentUser?: UserAccount | null;
  onOpenGoogleSheets?: () => void;
  isSchoolScoped?: boolean;
  activeRole?: 'admin' | 'diretor' | 'professor';
}

type TabType =
  | 'capa'
  | 'alunos'
  | 'docentes'
  | 'infra'
  | 'aprov'
  | 'rep'
  | 'nee'
  | 'naodoc'
  | 'vagas'
  | 'consol';

const ALUNOS_IDADE_COLUNAS = [
  { key: '< 5 anos', short: '<5a', title: 'Menos de 5 anos' },
  { key: '5 anos', short: '5a', title: '5 anos' },
  { key: '6 anos', short: '6a', title: '6 anos' },
  { key: '7 anos', short: '7a', title: '7 anos' },
  { key: '8 anos', short: '8a', title: '8 anos' },
  { key: '9 anos', short: '9a', title: '9 anos' },
  { key: '10 anos', short: '10a', title: '10 anos' },
  { key: '11 anos', short: '11a', title: '11 anos' },
  { key: '12 anos', short: '12a', title: '12 anos' },
  { key: '13 anos', short: '13a', title: '13 anos' },
  { key: '14 anos', short: '14a', title: '14 anos' },
  { key: '15 anos', short: '15a', title: '15 anos' },
  { key: '16 anos', short: '16a', title: '16 anos' },
  { key: '17 anos', short: '17a', title: '17 anos' },
  { key: '18 anos', short: '18a', title: '18 anos' },
  { key: '> 18 anos', short: '>18a', title: 'Mais de 18 anos' },
];

const REPETENTES_IDADE_COLUNAS = [
  { key: '< 6 anos', short: '<6a', title: 'Menos de 6 anos' },
  { key: '6 anos', short: '6a', title: '6 anos' },
  { key: '7 anos', short: '7a', title: '7 anos' },
  { key: '8 anos', short: '8a', title: '8 anos' },
  { key: '9 anos', short: '9a', title: '9 anos' },
  { key: '10 anos', short: '10a', title: '10 anos' },
  { key: '11 anos', short: '11a', title: '11 anos' },
  { key: '12 anos', short: '12a', title: '12 anos' },
  { key: '13 anos', short: '13a', title: '13 anos' },
  { key: '14 anos', short: '14a', title: '14 anos' },
  { key: '15 anos', short: '15a', title: '15 anos' },
  { key: '16 anos', short: '16a', title: '16 anos' },
  { key: '> 16 anos', short: '>16a', title: 'Mais de 16 anos' },
];

function getAlunoIdadeCount(row: any, colKey: string) {
  let mf = row.idades?.[colKey]?.mf || 0;
  let f = row.idades?.[colKey]?.f || 0;
  if (colKey === '> 18 anos' && mf === 0 && (row.idades?.['> 13 anos']?.mf || 0) > 0) {
    mf = (row.idades?.['> 18 anos']?.mf || 0) + (row.idades?.['> 13 anos']?.mf || 0);
    f = (row.idades?.['> 18 anos']?.f || 0) + (row.idades?.['> 13 anos']?.f || 0);
  }
  return { mf, f };
}

function getRepetenteIdadeCount(row: any, colKey: string) {
  let mf = 0;
  let f = 0;
  if (colKey === '< 6 anos') {
    mf = (row.idades?.['< 5 anos']?.mf || 0) + (row.idades?.['5 anos']?.mf || 0);
    f = (row.idades?.['< 5 anos']?.f || 0) + (row.idades?.['5 anos']?.f || 0);
  } else if (colKey === '> 16 anos') {
    mf =
      (row.idades?.['17 anos']?.mf || 0) +
      (row.idades?.['18 anos']?.mf || 0) +
      (row.idades?.['> 18 anos']?.mf || 0) +
      (row.idades?.['> 13 anos']?.mf || 0);
    f =
      (row.idades?.['17 anos']?.f || 0) +
      (row.idades?.['18 anos']?.f || 0) +
      (row.idades?.['> 18 anos']?.f || 0) +
      (row.idades?.['> 13 anos']?.f || 0);
  } else {
    mf = row.idades?.[colKey]?.mf || 0;
    f = row.idades?.[colKey]?.f || 0;
  }
  return { mf, f };
}

export const SigeOfficialViewerModal: React.FC<SigeOfficialViewerModalProps> = ({
  isOpen,
  onClose,
  schools,
  teachers,
  directors,
  students,
  currentUser,
  onOpenGoogleSheets,
  isSchoolScoped,
  activeRole,
}) => {
  const [activeTab, setActiveTab] = useState<TabType>('capa');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedEscola, setSelectedEscola] = useState('');
  const [selectedNatureza, setSelectedNatureza] = useState('');
  const [selectedNivel, setSelectedNivel] = useState('');
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const [isExportingHtml, setIsExportingHtml] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  React.useEffect(() => {
    const handleUpdate = () => setRefreshTick((t) => t + 1);
    window.addEventListener('ucore-teachers-updated', handleUpdate);
    window.addEventListener('ucore-students-updated', handleUpdate);
    window.addEventListener('sigre-vagas-docentes-updated', handleUpdate);
    window.addEventListener('sigre-data-synced', handleUpdate);
    return () => {
      window.removeEventListener('ucore-teachers-updated', handleUpdate);
      window.removeEventListener('ucore-students-updated', handleUpdate);
      window.removeEventListener('sigre-vagas-docentes-updated', handleUpdate);
      window.removeEventListener('sigre-data-synced', handleUpdate);
    };
  }, []);

  const isSchoolDirector = Boolean(
    isSchoolScoped ||
      currentUser?.role === 'diretor' ||
      currentUser?.role === 'professor' ||
      activeRole === 'diretor'
  );

  // Compute dataset and official report (Macro for Municipal vs Micro for School Director)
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
    refreshTick,
  ]);

  const resolvedSchoolName =
    dataset.schools[0]?.name ||
    currentUser?.schoolName ||
    'Escola';

  const officialExcelFileName = useMemo(
    () =>
      getOfficialSigeFileName(dataset, {
        isSchoolDirector,
        schoolName: resolvedSchoolName,
        extension: 'xlsx',
      }),
    [dataset, isSchoolDirector, resolvedSchoolName]
  );

  const report: SigeAggregatedReport = useMemo(() => {
    return aggregateSigeDataset(dataset);
  }, [dataset, isOpen, refreshTick]);

  const availableSchoolNames = useMemo(() => {
    const names = new Set<string>();
    (dataset.schools || []).forEach(s => {
      if (s.name) names.add(s.name);
    });
    (report.escolasConsolidadas || []).forEach(ec => {
      if (ec.escola) names.add(ec.escola);
    });
    report.alunosMatriculados.forEach(a => {
      if (a.escola) names.add(a.escola);
    });
    return Array.from(names);
  }, [dataset.schools, report]);

  const consolidadoRows = useMemo(() => {
    return buildSigeConsolidadoRows(report);
  }, [report]);

  const vagasAprovadasRows = useMemo(() => {
    return buildSigeVagasAprovadasRows(dataset);
  }, [dataset, refreshTick]);

  const handleExportExcel = async () => {
    setIsExportingExcel(true);
    try {
      await exportOfficialSigeExcel(dataset, officialExcelFileName);
    } finally {
      setIsExportingExcel(false);
    }
  };

  const handleExportHtml = async () => {
    setIsExportingHtml(true);
    try {
      const htmlName = getOfficialSigeFileName(dataset, {
        isSchoolDirector,
        schoolName: resolvedSchoolName,
        extension: 'html',
      });
      await exportStandaloneSigeHtml(dataset, htmlName);
    } finally {
      setIsExportingHtml(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const handleClearFilters = () => {
    setSearchQuery('');
    setSelectedEscola('');
    setSelectedNatureza('');
    setSelectedNivel('');
  };

  // Helper filter
  const filterRecord = (text: string, naturezaVal?: string, nivelVal?: string, escolaVal?: string) => {
    const q = searchQuery.toLowerCase().trim();
    if (q && !text.toLowerCase().includes(q)) return false;
    if (selectedEscola && escolaVal && escolaVal.toLowerCase() !== selectedEscola.toLowerCase()) {
      return false;
    }
    if (selectedNatureza && naturezaVal && !naturezaVal.toLowerCase().includes(selectedNatureza.toLowerCase())) {
      return false;
    }
    if (selectedNivel && nivelVal && !nivelVal.toLowerCase().includes(selectedNivel.toLowerCase())) {
      return false;
    }
    return true;
  };

  // Filtered data lists
  const filteredAlunos = report.alunosMatriculados.filter(item => {
    const fullText = `${item.escola || ''} ${item.nivel} ${item.classe} ${item.natureza} ${item.total.mf} ${item.total.f}`;
    return filterRecord(fullText, item.natureza, item.nivel, item.escola);
  });

  const alunosTotals = useMemo(() => {
    const totals: {
      totalMf: number;
      totalF: number;
      idades: Record<string, { mf: number; f: number }>;
    } = {
      totalMf: 0,
      totalF: 0,
      idades: {},
    };

    ALUNOS_IDADE_COLUNAS.forEach(col => {
      totals.idades[col.key] = { mf: 0, f: 0 };
    });

    filteredAlunos.forEach(row => {
      totals.totalMf += row.total.mf;
      totals.totalF += row.total.f;
      ALUNOS_IDADE_COLUNAS.forEach(col => {
        const counts = getAlunoIdadeCount(row, col.key);
        totals.idades[col.key].mf += counts.mf;
        totals.idades[col.key].f += counts.f;
      });
    });

    return totals;
  }, [filteredAlunos]);

  const filteredDocentes = report.pessoalDocente.filter(item => {
    const fullText = `${item.escola || ''} ${item.nivelEnsino} ${item.natureza} ${item.grauAcademico} ${item.formacaoPedagogica} ${item.total.mf} ${item.total.f}`;
    return filterRecord(fullText, item.natureza, item.nivelEnsino, item.escola);
  });

  const filteredInfra = report.infraestruturas.filter(item => {
    const fullText = `${item.escola || ''} ${item.natureza} ${item.escolasCount} ${item.salasDefinitivas} ${item.salasProvisorias} ${item.totalTurmas}`;
    return filterRecord(fullText, item.natureza, undefined, item.escola);
  });

  const filteredAproveitamento = report.aproveitamento.filter(item => {
    const fullText = `${item.escola || ''} ${item.ciclo} ${item.classe} ${item.natureza} ${item.matriculados.mf} ${item.aprovados.mf} ${item.reprovados.mf} ${item.desistidos.mf}`;
    return filterRecord(fullText, item.natureza, item.ciclo, item.escola);
  });

  const filteredRepetentes = report.alunosRepetentes.filter(item => {
    const fullText = `${item.escola || ''} ${item.nivel} ${item.classe} ${item.natureza} ${item.total.mf} ${item.total.f}`;
    return filterRecord(fullText, item.natureza, item.nivel, item.escola);
  });

  const repetentesTotals = useMemo(() => {
    const totals: {
      totalMf: number;
      totalF: number;
      idades: Record<string, { mf: number; f: number }>;
    } = {
      totalMf: 0,
      totalF: 0,
      idades: {},
    };

    REPETENTES_IDADE_COLUNAS.forEach(col => {
      totals.idades[col.key] = { mf: 0, f: 0 };
    });

    filteredRepetentes.forEach(row => {
      totals.totalMf += row.total.mf;
      totals.totalF += row.total.f;
      REPETENTES_IDADE_COLUNAS.forEach(col => {
        const counts = getRepetenteIdadeCount(row, col.key);
        totals.idades[col.key].mf += counts.mf;
        totals.idades[col.key].f += counts.f;
      });
    });

    return totals;
  }, [filteredRepetentes]);

  const filteredNee = report.necessidadesEspeciais.filter(item => {
    const fullText = `${item.escola || ''} ${item.tipoDeficiencia} ${item.nivel} ${item.natureza} ${item.total.mf} ${item.total.f}`;
    return filterRecord(fullText, item.natureza, item.nivel, item.escola);
  });

  const filteredNaoDocentes = report.pessoalNaoDocente.filter(item => {
    const fullText = `${item.escola || ''} ${item.categoria} ${item.natureza} ${item.total.mf} ${item.total.f}`;
    return filterRecord(fullText, item.natureza, undefined, item.escola);
  });

  const filteredConsolidado = consolidadoRows.filter(row => {
    const fullText = Object.values(row).join(' ');
    return filterRecord(fullText, row['NATUREZA'], row['SUBSISTEMA / NÍVEL DE ENSINO']);
  });

  const filteredEscolasConsolidadas = (report.escolasConsolidadas || []).filter(ec => {
    const fullText = `${ec.escola} ${ec.categoria} ${ec.abrangencia} ${ec.natureza}`;
    return filterRecord(fullText, ec.natureza, ec.categoria, ec.escola);
  });

  // Nature badge component
  const NatureBadge: React.FC<{ natureza: string }> = ({ natureza }) => {
    const n = natureza.toLowerCase();
    if (n.includes('pública') || n.includes('publica')) {
      return (
        <span className="inline-block px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-[#232529] border border-slate-200">
          Pública
        </span>
      );
    }
    if (n.includes('privada')) {
      return (
        <span className="inline-block px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-800 text-white">
          Privada
        </span>
      );
    }
    return (
      <span className="inline-block px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
        {natureza}
      </span>
    );
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-[#232529]/55 backdrop-blur-xs animate-in fade-in duration-200 print:p-0 print:bg-white print:static">
      <div
        id="sige-official-print-root"
        className="bg-[#FBFBFD] w-full max-w-[1400px] h-[94vh] rounded-[28px] shadow-[var(--shadow-soft-modal)] ring-1 ring-[#232529]/[0.06] flex flex-col overflow-hidden text-[#232529] animate-in zoom-in-95 duration-200 print:h-auto print:max-w-none print:rounded-none print:ring-0 print:shadow-none print:bg-white print:overflow-visible"
        onClick={e => e.stopPropagation()}
      >
        {/* ── TOP BAR INSTITUCIONAL SIGE ── */}
        <header className="no-print print:hidden bg-white text-[#232529] px-4 sm:px-6 py-4 flex items-center justify-between gap-4 flex-wrap shrink-0 border-b border-[#E8E8ED]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-[14px] bg-[#F2F2F7] p-1.5 flex items-center justify-center shrink-0">
              <img
                src={emblemAngolaImg}
                alt="Insígnia da República de Angola"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="w-10 h-10 rounded-[14px] bg-[#f75142]/10 text-[#f75142] flex items-center justify-center font-bold text-xs tracking-wider">
              SIGE
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-bold tracking-tight leading-tight flex items-center gap-2 flex-wrap text-[#232529]">
                <span>Instrumento Complementar 2026/2027</span>
                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#F2F2F7] text-[#383B42]">
                  {isSchoolDirector ? `Nível Micro — ${resolvedSchoolName}` : 'Nível Macro — Consolidado Municipal'}
                </span>
              </h1>
              <p className="text-xs text-[#6E6E73] font-normal">
                Ficheiro Oficial: <strong className="text-[#232529]">{officialExcelFileName}</strong>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap">
            <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#F2F2F7] text-[#383B42]">
              Ano lectivo {report.meta.anoLectivo}
            </span>
            <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#F2F2F7] text-[#383B42]">
              Emissão {report.meta.dataEmissao}
            </span>

            {/* Action buttons */}
            <button
              onClick={handleExportExcel}
              disabled={isExportingExcel}
              className="px-4 py-2 bg-[#f75142] text-white hover:brightness-95 font-semibold text-xs rounded-full transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              title={`Transferir ${officialExcelFileName}`}
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
              <span>{isExportingExcel ? 'A gerar Excel...' : 'Exportar Excel (.xlsx)'}</span>
            </button>

            {onOpenGoogleSheets && (
              <button
                onClick={() => {
                  onClose();
                  onOpenGoogleSheets();
                }}
                className="px-3.5 py-2 bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] font-semibold text-xs rounded-full transition-all flex items-center gap-1.5 cursor-pointer"
                title="Abrir no Google Folhas de Cálculo"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#383B42]" />
                <span className="hidden sm:inline">Google Sheets</span>
              </button>
            )}

            <button
              onClick={onClose}
              className="w-9 h-9 bg-[#F2F2F7] text-[#383B42] hover:bg-[#E8E8ED] rounded-full flex items-center justify-center transition-colors cursor-pointer"
              title="Fechar painel"
            >
              <X className="w-4.5 h-4.5" />
            </button>
          </div>
        </header>

        {/* ── TABS NAVEGAÇÃO ── */}
        <nav className="no-print print:hidden bg-white border-b border-slate-200 shrink-0 sticky top-0 z-20 px-3 overflow-x-auto scrollbar-thin shadow-2xs">
          <div className="flex gap-1 min-w-max">
            {[
              { id: 'capa', label: 'CAPA' },
              { id: 'alunos', label: '1, Alunos Matriculados' },
              { id: 'docentes', label: '2, Pessoal Docente' },
              { id: 'infra', label: '3, Infraestruturas' },
              { id: 'aprov', label: '4, Aproveitamento' },
              { id: 'rep', label: '5, Repetentes' },
              { id: 'nee', label: '6, NEE' },
              { id: 'naodoc', label: '7, Pessoal Não Docente' },
              { id: 'vagas', label: '8, Vagas Aprovadas' },
              { id: 'consol', label: '9, Consolidado' },
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as TabType)}
                className={`py-3 px-4 text-xs font-semibold border-b-[3px] transition-all cursor-pointer whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'border-[#232529] text-[#232529] bg-slate-100'
                    : 'border-transparent text-slate-500 hover:text-[#232529] hover:bg-slate-50'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </nav>

        {/* ── CONTEÚDO PRINCIPAL (SCROLLÁVEL) ── */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 print:overflow-visible print:p-0">
          {/* Cabeçalho Oficial de Impressão com Insígnia da República de Angola */}
          <div className="hidden print:flex flex-col items-center text-center mb-4 pb-3 border-b border-slate-300">
            <img
              src={emblemAngolaImg}
              alt="Insígnia da República de Angola"
              className="w-14 h-14 object-contain mb-1.5"
            />
            <p className="text-xs font-bold uppercase text-black">REPÚBLICA DE ANGOLA</p>
            <p className="text-[11px] font-bold uppercase text-black">
              {report.meta.ministerio}, {report.meta.direccao}
            </p>
            <p className="text-[10px] font-semibold uppercase text-slate-700">
              Província de {report.meta.provincia}, Município de {report.meta.municipio}, Instrumento Complementar {report.meta.anoLectivo}
            </p>
          </div>

          {/* ════ ABA 1: CAPA ════ */}
          {activeTab === 'capa' && (
            <div className="space-y-6 animate-in fade-in duration-200">
              {/* Cabeçalho Institucional da República de Angola */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center gap-4 shadow-2xs print:hidden">
                <img
                  src={emblemAngolaImg}
                  alt="Insígnia da República de Angola"
                  className="w-12 h-12 object-contain shrink-0"
                />
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#232529]">
                    República de Angola, {report.meta.ministerio}
                  </p>
                  <p className="text-sm font-bold text-slate-900">
                    {report.meta.direccao} — Município de {report.meta.municipio} ({report.meta.provincia})
                  </p>
                </div>
              </div>

              {/* Informações Institucionais */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div className="bg-white border border-slate-200 rounded-lg p-3 shadow-2xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">País</span>
                  <p className="text-sm font-semibold text-slate-800">{report.meta.pais}</p>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-3 shadow-2xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Ministério</span>
                  <p className="text-sm font-semibold text-slate-800">{report.meta.ministerio}</p>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-3 shadow-2xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Direcção</span>
                  <p className="text-sm font-semibold text-slate-800">{report.meta.direccao}</p>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-3 shadow-2xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Província</span>
                  <p className="text-sm font-semibold text-slate-800">{report.meta.provincia}</p>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-3 shadow-2xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Município</span>
                  <p className="text-sm font-semibold text-slate-800">{report.meta.municipio}</p>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-3 shadow-2xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Contacto</span>
                  <p className="text-sm font-semibold text-slate-800">{report.meta.contactoInstitucional}</p>
                </div>
              </div>

              {/* Cards de Resumo Estatístico */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
                <div className="bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] p-4 shadow-2xs">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Unidades escolares</span>
                  <div className="text-2xl font-bold text-[#232529] mt-1">{report.totaisGerais.totalEscolas}</div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {isSchoolDirector ? `Unidade: ${resolvedSchoolName}` : 'Escolas activas na rede'}
                  </p>
                </div>

                <div className="bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] p-4 shadow-2xs">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Salas de aula</span>
                  <div className="text-2xl font-bold text-[#232529] mt-1">{report.totaisGerais.totalSalas}</div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {report.infraestruturas.reduce((acc, i) => acc + i.salasDefinitivas, 0)} definitivas, 
                    {report.infraestruturas.reduce((acc, i) => acc + i.salasProvisorias, 0)} provisórias
                  </p>
                </div>

                <div className="bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] p-4 shadow-2xs">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Turmas activas</span>
                  <div className="text-2xl font-bold text-[#232529] mt-1">{report.totaisGerais.totalTurmas}</div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Manhã {report.infraestruturas.reduce((acc, i) => acc + i.turmasManha, 0)}, Tarde{' '}
                    {report.infraestruturas.reduce((acc, i) => acc + i.turmasTarde, 0)}, Noite{' '}
                    {report.infraestruturas.reduce((acc, i) => acc + i.turmasNoite, 0)}
                  </p>
                </div>

                <div className="bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] p-4 shadow-2xs">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Alunos Registados (MF)</span>
                  <div className="text-2xl font-bold text-[#232529] mt-1">{report.totaisGerais.totalAlunosMatriculados.mf}</div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Fem: {report.totaisGerais.totalAlunosMatriculados.f}, Declarados: {report.totaisGerais.totalAlunosDeclarados ?? report.totaisGerais.totalAlunosMatriculados.mf}, <strong className="text-slate-800">Pendentes: {report.totaisGerais.totalAlunosPendentes ?? 0}</strong>
                  </p>
                </div>

                <div className="bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] p-4 shadow-2xs">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Repetentes (MF)</span>
                  <div className="text-2xl font-bold text-[#232529] mt-1">{report.totaisGerais.totalAlunosRepetentes.mf}</div>
                  <p className="text-[11px] text-slate-500 mt-0.5">Feminino: {report.totaisGerais.totalAlunosRepetentes.f}</p>
                </div>

                <div className="bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] p-4 shadow-2xs">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Alunos com NEE (MF)</span>
                  <div className="text-2xl font-bold text-[#232529] mt-1">{report.totaisGerais.totalAlunosNEE.mf}</div>
                  <p className="text-[11px] text-slate-500 mt-0.5">Feminino: {report.totaisGerais.totalAlunosNEE.f}</p>
                </div>

                <div className="bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] p-4 shadow-2xs">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Docentes Registados (MF)</span>
                  <div className="text-2xl font-bold text-[#232529] mt-1">{report.totaisGerais.totalDocentes.mf}</div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Fem: {report.totaisGerais.totalDocentes.f}, Declarados: {report.totaisGerais.totalDocentesDeclarados ?? report.totaisGerais.totalDocentes.mf}, <strong className="text-slate-800">Pendentes: {report.totaisGerais.totalDocentesPendentes ?? 0}</strong>
                  </p>
                </div>

                <div className="bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] p-4 shadow-2xs">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Pessoal Não Docente (MF)</span>
                  <div className="text-2xl font-bold text-[#232529] mt-1">{report.totaisGerais.totalNaoDocentes.mf}</div>
                  <p className="text-[11px] text-slate-500 mt-0.5">Feminino: {report.totaisGerais.totalNaoDocentes.f}</p>
                </div>
              </div>
            </div>
          )}

          {/* ════ TOOLBAR DE FILTROS (EXIBIDA NAS ABAS DE TABELA) ════ */}
          {activeTab !== 'capa' && (
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3.5 rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] shadow-2xs">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    placeholder="Pesquisar escola, categoria, classe..."
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg w-52 sm:w-64 focus:outline-hidden focus:border-[#f75142] focus:bg-white transition-all text-slate-800"
                  />
                </div>

                {/* Filtro por Escola Cadastrada no Sistema (Isolado para Director de Escola) */}
                {isSchoolDirector ? (
                  <div className="px-3 py-1.5 text-xs bg-slate-100 border border-slate-300 font-bold rounded-lg text-[#232529] flex items-center gap-1.5">
                    <span>Unidade Isolada: {resolvedSchoolName}</span>
                  </div>
                ) : (
                  <select
                    value={selectedEscola}
                    onChange={e => setSelectedEscola(e.target.value)}
                    className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-300 font-semibold rounded-lg text-[#232529] cursor-pointer focus:outline-hidden focus:border-[#f75142]"
                  >
                    <option value="">Todas as Escolas Registadas ({availableSchoolNames.length})</option>
                    {availableSchoolNames.map(scName => (
                      <option key={scName} value={scName}>
                        {scName}
                      </option>
                    ))}
                  </select>
                )}

                <select
                  value={selectedNatureza}
                  onChange={e => setSelectedNatureza(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-700 cursor-pointer focus:outline-hidden focus:border-[#f75142]"
                >
                  <option value="">Todas as naturezas</option>
                  <option value="Pública">Pública</option>
                  <option value="Privada">Privada</option>
                </select>

                {(activeTab === 'alunos' || activeTab === 'rep' || activeTab === 'aprov' || activeTab === 'consol') && (
                  <select
                    value={selectedNivel}
                    onChange={e => setSelectedNivel(e.target.value)}
                    className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-700 cursor-pointer focus:outline-hidden focus:border-[#f75142]"
                  >
                    <option value="">Todas as categorias / subsistemas</option>
                    <option value="Pré-Escolar">Educação Pré-Escolar / Iniciação</option>
                    <option value="Primário Regular">Ensino Primário Regular</option>
                    <option value="Primário Especial">Ensino Primário Especial</option>
                    <option value="PRAEER">Ensino Primário - PRAEER</option>
                    <option value="EJA">Ensino Primário - EJA / Adultos</option>
                    <option value="Secundário I">Ensino Secundário Iº Ciclo</option>
                    <option value="Secundário II">Ensino Secundário IIº Ciclo</option>
                    <option value="Professores">Formação de Professores (Magistério)</option>
                  </select>
                )}
              </div>

              <div className="flex items-center gap-2">
                {(searchQuery || selectedEscola || selectedNatureza || selectedNivel) && (
                  <button
                    onClick={handleClearFilters}
                    className="px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Limpar filtros</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* ════ ABA 2: 1 - ALUNOS MATRICULADOS ════ */}
          {activeTab === 'alunos' && (
            <div className="space-y-4">
              {/* Resumo de Reconciliação de Quotas de Alunos por Escola */}
              <div className="bg-slate-50 rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-2xs">
                <div className="space-y-1">
                  <div className="text-xs font-bold text-[#232529] uppercase tracking-wider flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#f75142]"></span>
                    Reconciliação de Alunos por Escola: Declarados vs. Registados na Planilha vs. Pendentes
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    Os alunos informados no registo da escola (ex: 567 alunos) não entram directo na planilha: permanecem como <strong>Pendentes</strong> e vão sendo subtraídos à medida que cada aluno é cadastrado (ex: cadastrou 546, ficam pendentes 21).
                  </p>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2 text-center">
                    <span className="block text-[10px] font-bold uppercase text-slate-500">Quota Declarada</span>
                    <span className="text-base font-bold text-slate-900">
                      {report.totaisGerais.totalAlunosDeclarados ?? report.totaisGerais.totalAlunosMatriculados.mf}
                    </span>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2 text-center">
                    <span className="block text-[10px] font-bold uppercase text-slate-500">Na Planilha (MF)</span>
                    <span className="text-base font-bold text-[#232529]">
                      {report.totaisGerais.totalAlunosMatriculados.mf}
                    </span>
                  </div>
                  <div className="bg-[#F2F2F7] text-[#232529] rounded-lg px-3.5 py-2 text-center">
                    <span className="block text-[10px] font-bold uppercase text-slate-300">Pendentes</span>
                    <span className="text-base font-bold text-white">
                      {report.totaisGerais.totalAlunosPendentes ?? 0}
                    </span>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] shadow-2xs overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap justify-between items-center gap-2 bg-slate-50">
                  <div>
                    <h2 className="text-xs font-bold text-[#232529] uppercase tracking-wider">
                      1 — Alunos Matriculados Registados por Escola, Categoria, Idades e Quota Pendente
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      Apenas alunos efectivamente registados entram nas colunas etárias (&lt;5 a &gt;18 anos, MF/F), subtraindo do saldo pendente da escola
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-slate-100 text-[#232529] border border-slate-200">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#f75142]"></span>
                      Por Escola &amp; Categoria
                    </span>
                    <span className="text-[11px] text-slate-500 font-medium">
                      {filteredAlunos.length} linhas
                    </span>
                  </div>
                </div>
                <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
                  <table className="w-full text-xs text-left border-collapse min-w-[2050px]">
                    <thead className="sticky top-0 bg-[#0b3d5c] text-white uppercase text-[10px] font-semibold tracking-wider z-10 select-none">
                      <tr>
                        <th rowSpan={2} className="p-2.5 border-r border-[#082a40] min-w-[210px] sticky left-0 bg-[#0b3d5c] z-20 shadow-[1px_0_0_0_rgba(0,0,0,0.1)]">
                          Escola Registada
                        </th>
                        <th rowSpan={2} className="p-2.5 border-r border-[#082a40] min-w-[175px]">
                          Categoria / Subsistema
                        </th>
                        <th rowSpan={2} className="p-2.5 border-r border-[#082a40] min-w-[85px]">
                          Natureza
                        </th>
                        <th rowSpan={2} className="p-2.5 border-r border-[#082a40] min-w-[85px]">
                          Classe
                        </th>
                        <th rowSpan={2} className="p-2.5 border-r border-[#082a40] min-w-[215px] text-center bg-[#082f49]">
                          Quota Escola (Decl. / Cad. / Pend.)
                        </th>
                        <th colSpan={2} className="p-1.5 text-center border-r border-[#082a40] bg-[#082f49]">
                          Na Classe
                        </th>
                        {ALUNOS_IDADE_COLUNAS.map(col => (
                          <th
                            key={col.key}
                            colSpan={2}
                            title={col.title}
                            className="p-1.5 text-center border-r border-[#082a40] last:border-r-0 whitespace-nowrap"
                          >
                            {col.short}
                          </th>
                        ))}
                      </tr>
                      <tr className="bg-[#f75142] text-[10px] text-slate-200">
                        <th className="p-1.5 text-right font-medium min-w-[48px]">MF</th>
                        <th className="p-1.5 text-right font-medium min-w-[48px] border-r border-[#082a40]">F</th>
                        {ALUNOS_IDADE_COLUNAS.map(col => (
                          <React.Fragment key={`${col.key}-sub`}>
                            <th className="p-1.5 text-right font-medium min-w-[44px]">MF</th>
                            <th className="p-1.5 text-right font-medium min-w-[44px] border-r border-[#082a40] last:border-r-0">F</th>
                          </React.Fragment>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredAlunos.length === 0 ? (
                        <tr>
                          <td
                            colSpan={7 + ALUNOS_IDADE_COLUNAS.length * 2}
                            className="p-8 text-center text-slate-400 italic"
                          >
                            Nenhum registo encontrado para os filtros seleccionados.
                          </td>
                        </tr>
                      ) : (
                        filteredAlunos.map((row, idx) => {
                          const decl = row.quotaDeclarada ?? row.total.mf;
                          const cad = row.cadastradosEscola ?? row.total.mf;
                          const pend = row.pendentesEscola ?? Math.max(0, decl - cad);
                          return (
                            <tr
                              key={idx}
                              className={idx % 2 === 0 ? 'bg-white hover:bg-slate-100/70' : 'bg-slate-50/60 hover:bg-slate-100/70'}
                            >
                              <td className="p-2.5 font-bold text-[#232529] border-r border-slate-100 sticky left-0 bg-inherit z-10">
                                {row.escola || 'Rede Municipal'}
                              </td>
                              <td className="p-2.5 font-medium text-slate-800 border-r border-slate-100">
                                {row.nivel}
                              </td>
                              <td className="p-2.5 border-r border-slate-100">
                                <NatureBadge natureza={row.natureza} />
                              </td>
                              <td className="p-2.5 font-semibold text-slate-700 border-r border-slate-100">
                                {row.classe}
                              </td>
                              <td className="p-2 text-center border-r border-slate-100">
                                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-bold bg-slate-50 border-slate-200 whitespace-nowrap">
                                  <span className="text-slate-600" title="Alunos Declarados na Escola">
                                    Decl: <strong>{decl}</strong>
                                  </span>
                                  <span className="text-slate-300">|</span>
                                  <span className="text-slate-800" title="Total Registados na Escola">
                                    Cad: <strong>{cad}</strong>
                                  </span>
                                  <span className="text-slate-300">|</span>
                                  <span
                                    className={
                                      pend > 0
                                        ? 'px-1.5 py-0.5 rounded bg-[#F2F2F7] text-[#232529]'
                                        : 'px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200'
                                    }
                                    title="Alunos Pendentes de Registo na Escola"
                                  >
                                    Pend: {pend}
                                  </span>
                                </div>
                              </td>
                              <td className="p-2 text-right tabular-nums font-bold text-[#232529] bg-slate-50">
                                {row.total.mf}
                              </td>
                              <td className="p-2 text-right tabular-nums font-semibold text-slate-700 border-r border-slate-200 bg-slate-50">
                                {row.total.f}
                              </td>
                              {ALUNOS_IDADE_COLUNAS.map(col => {
                                const counts = getAlunoIdadeCount(row, col.key);
                                const hasCount = counts.mf > 0;
                                return (
                                  <React.Fragment key={col.key}>
                                    <td
                                      className={`p-2 text-right tabular-nums ${
                                        hasCount ? 'font-semibold text-slate-800' : 'text-slate-300'
                                      }`}
                                    >
                                      {counts.mf}
                                    </td>
                                    <td
                                      className={`p-2 text-right tabular-nums border-r border-slate-100 last:border-r-0 ${
                                        counts.f > 0 ? 'font-medium text-slate-700' : 'text-slate-300'
                                      }`}
                                    >
                                      {counts.f}
                                    </td>
                                  </React.Fragment>
                                );
                              })}
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                    {filteredAlunos.length > 0 && (
                      <tfoot className="sticky bottom-0 bg-slate-100 font-bold border-t-2 border-slate-300 text-slate-800 z-10">
                        <tr>
                          <td colSpan={5} className="p-2.5 uppercase tracking-wider text-[11px] text-[#0b3d5c] sticky left-0 bg-slate-100 z-20">
                            Total Geral Registado na Planilha
                          </td>
                          <td className="p-2 text-right tabular-nums text-[#0b3d5c]">
                            {alunosTotals.totalMf}
                          </td>
                          <td className="p-2 text-right tabular-nums text-slate-700 border-r border-slate-300">
                            {alunosTotals.totalF}
                          </td>
                          {ALUNOS_IDADE_COLUNAS.map(col => (
                            <React.Fragment key={`tot-${col.key}`}>
                              <td className="p-2 text-right tabular-nums text-slate-800">
                                {alunosTotals.idades[col.key]?.mf || 0}
                              </td>
                              <td className="p-2 text-right tabular-nums text-slate-700 border-r border-slate-200 last:border-r-0">
                                {alunosTotals.idades[col.key]?.f || 0}
                              </td>
                            </React.Fragment>
                          ))}
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ════ ABA 3: 2 - PESSOAL DOCENTE ════ */}
          {activeTab === 'docentes' && (
            <div className="space-y-4">
              {/* Resumo de Reconciliação de Quotas Docentes por Escola */}
              <div className="bg-slate-50 rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-2xs">
                <div className="space-y-1">
                  <div className="text-xs font-bold text-[#232529] uppercase tracking-wider flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#f75142]"></span>
                    Reconciliação de Pessoal Docente: Declarados vs. Registados na Planilha vs. Pendentes
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    Os docentes informados pelo diretor no registo da escola permanecem como <strong>Pendentes</strong> até serem nominalmente registados. À medida que cada docente é cadastrado (ex: 32 → 31 → 30...), o número de pendentes diminui e o docente entra automaticamente nos dados desta planilha.
                  </p>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2 text-center">
                    <span className="block text-[10px] font-bold uppercase text-slate-500">Quota Declarada</span>
                    <span className="text-base font-bold text-slate-900">
                      {report.totaisGerais.totalDocentesDeclarados ?? report.totaisGerais.totalDocentes.mf}
                    </span>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2 text-center">
                    <span className="block text-[10px] font-bold uppercase text-slate-500">Na Planilha (MF)</span>
                    <span className="text-base font-bold text-[#232529]">
                      {report.totaisGerais.totalDocentes.mf}
                    </span>
                  </div>
                  <div className="bg-[#F2F2F7] text-[#232529] rounded-lg px-3.5 py-2 text-center">
                    <span className="block text-[10px] font-bold uppercase text-slate-300">Pendentes</span>
                    <span className="text-base font-bold text-white">
                      {report.totaisGerais.totalDocentesPendentes ?? 0}
                    </span>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] shadow-2xs overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 flex justify-between items-center bg-slate-50">
                  <h2 className="text-xs font-bold text-[#232529] uppercase tracking-wider">
                    2 — Pessoal Docente Registado por Escola e Estado de Quota Pendente
                  </h2>
                  <span className="text-[11px] text-slate-500 font-medium">
                    Apenas contagens estatísticas, Sem dados nominais
                  </span>
                </div>
                <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="sticky top-0 bg-[#f75142] text-white uppercase text-[11px] font-semibold tracking-wider z-10">
                      <tr>
                        <th className="p-2.5">Escola Registada</th>
                        <th className="p-2.5">Nível Leccionado</th>
                        <th className="p-2.5">Natureza</th>
                        <th className="p-2.5">Qualificação Académica</th>
                        <th className="p-2.5">Formação Pedagógica</th>
                        <th className="p-2.5 text-right">Registados MF</th>
                        <th className="p-2.5 text-right">Registados F</th>
                        <th className="p-2.5 text-right">% Feminina</th>
                        <th className="p-2.5 text-center bg-[#F2F2F7] text-[#232529]">Quota da Escola (Decl. / Cad. / Pend.)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredDocentes.map((row, idx) => {
                        const decl = row.quotaDeclarada ?? row.total.mf;
                        const cad = row.cadastradosEscola ?? row.total.mf;
                        const pend = row.pendentesEscola ?? Math.max(0, decl - cad);
                        return (
                          <tr key={idx} className={idx % 2 === 0 ? 'bg-white hover:bg-slate-100/70' : 'bg-slate-50/70 hover:bg-slate-100/70'}>
                            <td className="p-2.5 font-bold text-[#232529]">{row.escola || 'Rede Municipal'}</td>
                            <td className="p-2.5 font-medium text-slate-800">{row.nivelEnsino}</td>
                            <td className="p-2.5"><NatureBadge natureza={row.natureza} /></td>
                            <td className="p-2.5 text-slate-700">{row.grauAcademico}</td>
                            <td className="p-2.5 text-slate-600">{row.formacaoPedagogica}</td>
                            <td className="p-2.5 text-right tabular-nums font-bold text-[#232529]">{row.total.mf}</td>
                            <td className="p-2.5 text-right tabular-nums font-semibold text-slate-700">{row.total.f}</td>
                            <td className="p-2.5 text-right tabular-nums text-slate-600">
                              {row.total.mf > 0 ? ((row.total.f / row.total.mf) * 100).toFixed(1) + '%' : '0.0%'}
                            </td>
                            <td className="p-2.5 text-center">
                              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold bg-slate-50 border-slate-200">
                                <span className="text-slate-600" title="Declarados pela Escola">
                                  Decl: <strong>{decl}</strong>
                                </span>
                                <span className="text-slate-300">|</span>
                                <span className="text-slate-800" title="Efectivamente Registados na Planilha">
                                  Cad: <strong>{cad}</strong>
                                </span>
                                <span className="text-slate-300">|</span>
                                <span
                                  className={
                                    pend > 0
                                      ? 'px-1.5 py-0.5 rounded bg-[#F2F2F7] text-[#232529]'
                                      : 'px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200'
                                  }
                                  title="Docentes Pendentes de Registo"
                                >
                                  Pend: {pend}
                                </span>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ════ ABA 4: 3 - INFRAESTRUTURAS ════ */}
          {activeTab === 'infra' && (
            <div className="bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] shadow-2xs overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 flex justify-between items-center bg-slate-50">
                <h2 className="text-xs font-bold text-[#0b3d5c] uppercase tracking-wider">
                  3 — Infraestruturas por Escola
                </h2>
                <span className="text-[11px] text-slate-500 font-medium">
                  Escolas, Salas de Aula, Turmas por Turno
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-[#0b3d5c] text-white uppercase text-[11px] font-semibold tracking-wider">
                    <tr>
                      <th className="p-2.5">Escola Registada</th>
                      <th className="p-2.5">Natureza</th>
                      <th className="p-2.5 text-right">N.º Unidades</th>
                      <th className="p-2.5 text-right">Salas Definitivas</th>
                      <th className="p-2.5 text-right">Salas Provisórias</th>
                      <th className="p-2.5 text-right">Total Salas</th>
                      <th className="p-2.5 text-right">Turmas Manhã</th>
                      <th className="p-2.5 text-right">Turmas Tarde</th>
                      <th className="p-2.5 text-right">Turmas Noite</th>
                      <th className="p-2.5 text-right">Total Turmas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredInfra.map((row, idx) => (
                      <tr key={idx} className={idx % 2 === 0 ? 'bg-white hover:bg-slate-100/70' : 'bg-slate-50/70 hover:bg-slate-100/70'}>
                        <td className="p-2.5 font-bold text-[#0b3d5c]">{row.escola || 'Rede Municipal'}</td>
                        <td className="p-2.5"><NatureBadge natureza={row.natureza} /></td>
                        <td className="p-2.5 text-right tabular-nums font-bold text-[#0b3d5c]">{row.escolasCount}</td>
                        <td className="p-2.5 text-right tabular-nums font-semibold text-slate-700">{row.salasDefinitivas}</td>
                        <td className="p-2.5 text-right tabular-nums text-slate-600">{row.salasProvisorias}</td>
                        <td className="p-2.5 text-right tabular-nums font-bold text-[#0b3d5c]">{row.salasDefinitivas + row.salasProvisorias}</td>
                        <td className="p-2.5 text-right tabular-nums text-slate-600">{row.turmasManha}</td>
                        <td className="p-2.5 text-right tabular-nums text-slate-600">{row.turmasTarde}</td>
                        <td className="p-2.5 text-right tabular-nums text-slate-600">{row.turmasNoite}</td>
                        <td className="p-2.5 text-right tabular-nums font-bold text-[#0b3d5c]">{row.totalTurmas}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ════ ABA 5: 4 - APROVEITAMENTO (COM VALIDAÇÃO) ════ */}
          {activeTab === 'aprov' && (
            <div className="bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] shadow-2xs overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 flex justify-between items-center bg-slate-50">
                <div>
                  <h2 className="text-xs font-bold text-[#0b3d5c] uppercase tracking-wider">
                    4 — Aproveitamento Escolar por Escola e Categoria
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Regra Ministerial: Matriculados = Aprovados + Reprovados + Desistidos (Resíduo Zero)
                  </p>
                </div>
                <span className="px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-slate-100 text-[#232529] border border-slate-200">
                  Validação Ativa
                </span>
              </div>
              <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="sticky top-0 bg-[#f75142] text-white uppercase text-[11px] font-semibold tracking-wider z-10">
                    <tr>
                      <th className="p-2.5">Escola Registada</th>
                      <th className="p-2.5">Categoria / Subsistema</th>
                      <th className="p-2.5">Classe</th>
                      <th className="p-2.5">Natureza</th>
                      <th className="p-2.5 text-right">Mat. MF</th>
                      <th className="p-2.5 text-right">Mat. F</th>
                      <th className="p-2.5 text-right">Aprov. MF</th>
                      <th className="p-2.5 text-right">Aprov. F</th>
                      <th className="p-2.5 text-right">Reprov. MF</th>
                      <th className="p-2.5 text-right">Reprov. F</th>
                      <th className="p-2.5 text-right">Desist. MF</th>
                      <th className="p-2.5 text-right">Desist. F</th>
                      <th className="p-2.5 text-center">Validação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredAproveitamento.map((row, idx) => {
                      const isOk = row.validacao === 'Correcto';
                      return (
                        <tr key={idx} className={idx % 2 === 0 ? 'bg-white hover:bg-slate-100/70' : 'bg-slate-50/70 hover:bg-slate-100/70'}>
                          <td className="p-2.5 font-bold text-[#232529]">{row.escola || 'Rede Municipal'}</td>
                          <td className="p-2.5 font-medium text-slate-800">{row.ciclo}</td>
                          <td className="p-2.5 font-semibold text-slate-700">{row.classe}</td>
                          <td className="p-2.5"><NatureBadge natureza={row.natureza} /></td>
                          <td className="p-2.5 text-right tabular-nums font-bold text-[#232529]">{row.matriculados.mf}</td>
                          <td className="p-2.5 text-right tabular-nums font-semibold text-slate-700">{row.matriculados.f}</td>
                          <td className="p-2.5 text-right tabular-nums text-slate-800 font-semibold">{row.aprovados.mf}</td>
                          <td className="p-2.5 text-right tabular-nums text-slate-700">{row.aprovados.f}</td>
                          <td className="p-2.5 text-right tabular-nums text-slate-700 font-semibold">{row.reprovados.mf}</td>
                          <td className="p-2.5 text-right tabular-nums text-slate-600">{row.reprovados.f}</td>
                          <td className="p-2.5 text-right tabular-nums text-rose-700 font-semibold">{row.desistidos.mf}</td>
                          <td className="p-2.5 text-right tabular-nums text-rose-700">{row.desistidos.f}</td>
                          <td className="p-2.5 text-center">
                            {isOk ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#F2F2F7] text-[#232529]">
                                ● Correcto
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-100 text-rose-800">
                                ● Inconsistente
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ════ ABA 6: 5 - REPETENTES ════ */}
          {activeTab === 'rep' && (
            <div className="bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] shadow-2xs overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap justify-between items-center gap-2 bg-slate-50">
                <div>
                  <h2 className="text-xs font-bold text-[#232529] uppercase tracking-wider">
                    5 — Alunos Repetentes por Escola, Categoria e Idades
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Discriminação etária completa oficial (&lt;6 a &gt;16 anos) por escola e categoria
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-800 border border-slate-200">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#f75142]"></span>
                    Idades oficiais 6 a 16+ anos
                  </span>
                  <span className="text-[11px] text-slate-500 font-medium">
                    {filteredRepetentes.length} linhas
                  </span>
                </div>
              </div>
              <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
                <table className="w-full text-xs text-left border-collapse min-w-[1700px]">
                  <thead className="sticky top-0 bg-[#0b3d5c] text-white uppercase text-[10px] font-semibold tracking-wider z-10 select-none">
                    <tr>
                      <th rowSpan={2} className="p-2.5 border-r border-[#082a40] min-w-[200px] sticky left-0 bg-[#0b3d5c] z-20 shadow-[1px_0_0_0_rgba(0,0,0,0.1)]">
                        Escola Registada
                      </th>
                      <th rowSpan={2} className="p-2.5 border-r border-[#082a40] min-w-[170px]">
                        Categoria / Subsistema
                      </th>
                      <th rowSpan={2} className="p-2.5 border-r border-[#082a40] min-w-[85px]">
                        Natureza
                      </th>
                      <th rowSpan={2} className="p-2.5 border-r border-[#082a40] min-w-[85px]">
                        Classe
                      </th>
                      <th colSpan={2} className="p-1.5 text-center border-r border-[#082a40] bg-[#082f49]">
                        Total Repetentes
                      </th>
                      {REPETENTES_IDADE_COLUNAS.map(col => (
                        <th
                          key={col.key}
                          colSpan={2}
                          title={col.title}
                          className="p-1.5 text-center border-r border-[#082a40] last:border-r-0 whitespace-nowrap"
                        >
                          {col.short}
                        </th>
                      ))}
                    </tr>
                    <tr className="bg-[#f75142] text-[10px] text-slate-200">
                      <th className="p-1.5 text-right font-medium min-w-[48px]">MF</th>
                      <th className="p-1.5 text-right font-medium min-w-[48px] border-r border-[#082a40]">F</th>
                      {REPETENTES_IDADE_COLUNAS.map(col => (
                        <React.Fragment key={`${col.key}-rep-sub`}>
                          <th className="p-1.5 text-right font-medium min-w-[44px]">MF</th>
                          <th className="p-1.5 text-right font-medium min-w-[44px] border-r border-[#082a40] last:border-r-0">F</th>
                        </React.Fragment>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredRepetentes.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6 + REPETENTES_IDADE_COLUNAS.length * 2}
                          className="p-8 text-center text-slate-400 italic"
                        >
                          Nenhum registo de repetentes encontrado para os filtros seleccionados.
                        </td>
                      </tr>
                    ) : (
                      filteredRepetentes.map((row, idx) => (
                        <tr
                          key={idx}
                          className={idx % 2 === 0 ? 'bg-white hover:bg-slate-100/70' : 'bg-slate-50/60 hover:bg-slate-100/70'}
                        >
                          <td className="p-2.5 font-bold text-[#232529] border-r border-slate-100 sticky left-0 bg-inherit z-10">
                            {row.escola || 'Rede Municipal'}
                          </td>
                          <td className="p-2.5 font-medium text-slate-800 border-r border-slate-100">
                            {row.nivel}
                          </td>
                          <td className="p-2.5 border-r border-slate-100">
                            <NatureBadge natureza={row.natureza} />
                          </td>
                          <td className="p-2.5 font-semibold text-slate-700 border-r border-slate-100">
                            {row.classe}
                          </td>
                          <td className="p-2 text-right tabular-nums font-bold text-[#232529] bg-slate-50">
                            {row.total.mf}
                          </td>
                          <td className="p-2 text-right tabular-nums font-semibold text-slate-700 border-r border-slate-200 bg-slate-50">
                            {row.total.f}
                          </td>
                          {REPETENTES_IDADE_COLUNAS.map(col => {
                            const counts = getRepetenteIdadeCount(row, col.key);
                            const hasCount = counts.mf > 0;
                            return (
                              <React.Fragment key={col.key}>
                                <td
                                  className={`p-2 text-right tabular-nums ${
                                    hasCount ? 'font-semibold text-slate-800' : 'text-slate-300'
                                  }`}
                                >
                                  {counts.mf}
                                </td>
                                <td
                                  className={`p-2 text-right tabular-nums border-r border-slate-100 last:border-r-0 ${
                                    counts.f > 0 ? 'font-medium text-slate-700' : 'text-slate-300'
                                  }`}
                                >
                                  {counts.f}
                                </td>
                              </React.Fragment>
                            );
                          })}
                        </tr>
                      ))
                    )}
                  </tbody>
                  {filteredRepetentes.length > 0 && (
                    <tfoot className="sticky bottom-0 bg-slate-100 font-bold border-t-2 border-slate-300 text-slate-800 z-10">
                      <tr>
                        <td colSpan={4} className="p-2.5 uppercase tracking-wider text-[11px] text-[#0b3d5c] sticky left-0 bg-slate-100 z-20">
                          Total Repetentes Agregado
                        </td>
                        <td className="p-2 text-right tabular-nums text-[#0b3d5c]">
                          {repetentesTotals.totalMf}
                        </td>
                        <td className="p-2 text-right tabular-nums text-slate-700 border-r border-slate-300">
                          {repetentesTotals.totalF}
                        </td>
                        {REPETENTES_IDADE_COLUNAS.map(col => (
                          <React.Fragment key={`tot-rep-${col.key}`}>
                            <td className="p-2 text-right tabular-nums text-slate-800">
                              {repetentesTotals.idades[col.key]?.mf || 0}
                            </td>
                            <td className="p-2 text-right tabular-nums text-slate-700 border-r border-slate-200 last:border-r-0">
                              {repetentesTotals.idades[col.key]?.f || 0}
                            </td>
                          </React.Fragment>
                        ))}
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          )}

          {/* ════ ABA 7: 6 - NEE ════ */}
          {activeTab === 'nee' && (
            <div className="bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] shadow-2xs overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 flex justify-between items-center bg-slate-50">
                <h2 className="text-xs font-bold text-[#0b3d5c] uppercase tracking-wider">
                  6 — Necessidades Educativas Especiais (NEE)
                </h2>
                <span className="text-[11px] text-slate-500 font-medium">
                  Visual, Auditiva, Motora, Outras (Agregado)
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-[#0b3d5c] text-white uppercase text-[11px] font-semibold tracking-wider">
                    <tr>
                      <th className="p-2.5">Escola Registada</th>
                      <th className="p-2.5">Categoria Oficial da Tutela</th>
                      <th className="p-2.5">Tipo / Subtipo de Deficiência</th>
                      <th className="p-2.5">Nível de Ensino</th>
                      <th className="p-2.5">Natureza</th>
                      <th className="p-2.5 text-right">Total MF</th>
                      <th className="p-2.5 text-right">Total F</th>
                      <th className="p-2.5 text-right">% Feminina</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredNee.map((row, idx) => {
                      const catTutela = row.tipoDeficiencia.includes('Visual')
                        ? '1. Deficiência Visual'
                        : row.tipoDeficiencia.includes('Audit')
                        ? '2. Deficiência Auditiva'
                        : row.tipoDeficiencia.includes('Físic') || row.tipoDeficiencia.includes('Motor')
                        ? '3. Deficiência Motora'
                        : '4. Outras Deficiências';
                      return (
                        <tr key={idx} className={idx % 2 === 0 ? 'bg-white hover:bg-slate-100/70' : 'bg-slate-50/70 hover:bg-slate-100/70'}>
                          <td className="p-2.5 font-bold text-[#0b3d5c]">{row.escola || 'Rede Municipal'}</td>
                          <td className="p-2.5 font-bold text-[#0b3d5c]">{catTutela}</td>
                          <td className="p-2.5 font-medium text-slate-800">{row.tipoDeficiencia}</td>
                          <td className="p-2.5 text-slate-600">{row.nivel}</td>
                          <td className="p-2.5"><NatureBadge natureza={row.natureza} /></td>
                          <td className="p-2.5 text-right tabular-nums font-bold text-[#0b3d5c]">{row.total.mf}</td>
                          <td className="p-2.5 text-right tabular-nums font-semibold text-slate-700">{row.total.f}</td>
                          <td className="p-2.5 text-right tabular-nums text-slate-600">
                            {row.total.mf > 0 ? ((row.total.f / row.total.mf) * 100).toFixed(1) + '%' : '0.0%'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ════ ABA 8: 7 - PESSOAL NÃO DOCENTE ════ */}
          {activeTab === 'naodoc' && (
            <div className="bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] shadow-2xs overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 flex justify-between items-center bg-slate-50">
                <h2 className="text-xs font-bold text-[#0b3d5c] uppercase tracking-wider">
                  7 — Pessoal Não Docente por Escola
                </h2>
                <span className="text-[11px] text-slate-500 font-medium">
                  Apenas contagem funcional, Sem dados nominais
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-[#0b3d5c] text-white uppercase text-[11px] font-semibold tracking-wider">
                    <tr>
                      <th className="p-2.5">Escola Registada</th>
                      <th className="p-2.5">Categoria Funcional</th>
                      <th className="p-2.5">Natureza da Rede</th>
                      <th className="p-2.5 text-right">Total MF</th>
                      <th className="p-2.5 text-right">Total F</th>
                      <th className="p-2.5 text-center">Dados Nominais</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredNaoDocentes.map((row, idx) => (
                      <tr key={idx} className={idx % 2 === 0 ? 'bg-white hover:bg-slate-100/70' : 'bg-slate-50/70 hover:bg-slate-100/70'}>
                        <td className="p-2.5 font-bold text-[#0b3d5c]">{row.escola || 'Rede Municipal'}</td>
                        <td className="p-2.5 font-medium text-slate-800">{row.categoria}</td>
                        <td className="p-2.5"><NatureBadge natureza={row.natureza} /></td>
                        <td className="p-2.5 text-right tabular-nums font-bold text-[#0b3d5c]">{row.total.mf}</td>
                        <td className="p-2.5 text-right tabular-nums font-semibold text-slate-700">{row.total.f}</td>
                        <td className="p-2.5 text-center text-[11px] text-slate-400 font-semibold">NENHUM</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ════ ABA 9: 9 - CONSOLIDADO ════ */}
          {activeTab === 'consol' && (
            <div className="space-y-5 animate-in fade-in duration-200">
              {/* Cards do Consolidado */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <div className="bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] p-3.5 shadow-2xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Alunos (Na Planilha)</span>
                  <div className="text-xl font-bold text-[#232529] mt-1">{report.totaisGerais.totalAlunosMatriculados.mf}</div>
                  <p className="text-[10px] text-slate-500 mt-0.5">
                    Decl: {report.totaisGerais.totalAlunosDeclarados ?? report.totaisGerais.totalAlunosMatriculados.mf}, <strong className="text-slate-800">Pend: {report.totaisGerais.totalAlunosPendentes ?? 0}</strong>
                  </p>
                </div>

                <div className="bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] p-3.5 shadow-2xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total Repetentes</span>
                  <div className="text-xl font-bold text-[#232529] mt-1">{report.totaisGerais.totalAlunosRepetentes.mf}</div>
                  <p className="text-[10px] text-slate-500 mt-0.5">MF, F: {report.totaisGerais.totalAlunosRepetentes.f}</p>
                </div>

                <div className="bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] p-3.5 shadow-2xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total NEE</span>
                  <div className="text-xl font-bold text-[#232529] mt-1">{report.totaisGerais.totalAlunosNEE.mf}</div>
                  <p className="text-[10px] text-slate-500 mt-0.5">MF, F: {report.totaisGerais.totalAlunosNEE.f}</p>
                </div>

                <div className="bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] p-3.5 shadow-2xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Docentes (Na Planilha)</span>
                  <div className="text-xl font-bold text-[#232529] mt-1">{report.totaisGerais.totalDocentes.mf}</div>
                  <p className="text-[10px] text-slate-500 mt-0.5">
                    Decl: {report.totaisGerais.totalDocentesDeclarados ?? report.totaisGerais.totalDocentes.mf}, <strong className="text-slate-800">Pend: {report.totaisGerais.totalDocentesPendentes ?? 0}</strong>
                  </p>
                </div>

                <div className="bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] p-3.5 shadow-2xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Não Docentes</span>
                  <div className="text-xl font-bold text-[#232529] mt-1">{report.totaisGerais.totalNaoDocentes.mf}</div>
                  <p className="text-[10px] text-slate-500 mt-0.5">MF, F: {report.totaisGerais.totalNaoDocentes.f}</p>
                </div>

                <div className="bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] p-3.5 shadow-2xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Escolas / Salas</span>
                  <div className="text-xl font-bold text-[#232529] mt-1">
                    {report.totaisGerais.totalEscolas} / {report.totaisGerais.totalSalas}
                  </div>
                  <p className="text-[10px] text-slate-500 mt-0.5">Unidades, Salas</p>
                </div>
              </div>

              {/* Quadro Consolidado por Escola Cadastrada e Categoria */}
              {filteredEscolasConsolidadas.length > 0 && (
                <div className="bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] shadow-2xs overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 flex justify-between items-center bg-slate-50">
                    <div>
                      <h2 className="text-xs font-bold text-[#232529] uppercase tracking-wider">
                        Dados Consolidados por Escola Registada e Categoria (2026/2027)
                      </h2>
                      <p className="text-[11px] text-slate-500">
                        Totalização oficial dos alunos pertencentes a cada escola registada no sistema de acordo com a sua categoria
                      </p>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-[#f75142] text-white">
                      {filteredEscolasConsolidadas.length} {filteredEscolasConsolidadas.length === 1 ? 'Escola' : 'Escolas'}
                    </span>
                  </div>
                  <div className="overflow-x-auto max-h-[360px] overflow-y-auto">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead className="sticky top-0 bg-[#f75142] text-white uppercase text-[11px] font-semibold tracking-wider z-10">
                        <tr>
                          <th className="p-2.5">Escola Registada no Sistema</th>
                          <th className="p-2.5">Categoria Oficial</th>
                          <th className="p-2.5">Natureza</th>
                          <th className="p-2.5 text-center bg-[#F2F2F7] text-[#232529]">Alunos (Decl. / Cad. / Pend.)</th>
                          <th className="p-2.5 text-center bg-[#F2F2F7] text-[#232529]">Docentes (Decl. / Cad. / Pend.)</th>
                          <th className="p-2.5 text-right">Matriculados MF</th>
                          <th className="p-2.5 text-right">Matriculados F</th>
                          <th className="p-2.5 text-right">Aprovados MF</th>
                          <th className="p-2.5 text-right">Reprovados MF</th>
                          <th className="p-2.5 text-right">Desistidos MF</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredEscolasConsolidadas.map((ec, idx) => {
                          const alDecl = ec.alunosDeclarados ?? ec.matriculados.mf;
                          const alCad = ec.alunosCadastrados ?? ec.matriculados.mf;
                          const alPend = ec.alunosPendentes ?? Math.max(0, alDecl - alCad);
                          const docDecl = ec.docentesDeclarados ?? 0;
                          const docCad = ec.docentesCadastrados ?? 0;
                          const docPend = ec.docentesPendentes ?? Math.max(0, docDecl - docCad);
                          return (
                            <tr key={idx} className={idx % 2 === 0 ? 'bg-white hover:bg-slate-100/70' : 'bg-slate-50/70 hover:bg-slate-100/70'}>
                              <td className="p-2.5 font-bold text-[#232529]">{ec.escola}</td>
                              <td className="p-2.5 font-semibold text-slate-800">{ec.categoria}</td>
                              <td className="p-2.5"><NatureBadge natureza={ec.natureza} /></td>
                              <td className="p-2 text-center">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-bold bg-slate-50 border-slate-200 whitespace-nowrap">
                                  <span>Decl: {alDecl}</span>
                                  <span className="text-slate-300">|</span>
                                  <span className="text-slate-800">Cad: {alCad}</span>
                                  <span className="text-slate-300">|</span>
                                  <span className={alPend > 0 ? 'text-[#f75142] bg-[#F2F2F7] px-1.5 rounded-full font-semibold' : 'text-slate-700'}>
                                    Pend: {alPend}
                                  </span>
                                </span>
                              </td>
                              <td className="p-2 text-center">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-bold bg-slate-50 border-slate-200 whitespace-nowrap">
                                  <span>Decl: {docDecl}</span>
                                  <span className="text-slate-300">|</span>
                                  <span className="text-slate-800">Cad: {docCad}</span>
                                  <span className="text-slate-300">|</span>
                                  <span className={docPend > 0 ? 'text-[#f75142] bg-[#F2F2F7] px-1.5 rounded-full font-semibold' : 'text-slate-700'}>
                                    Pend: {docPend}
                                  </span>
                                </span>
                              </td>
                              <td className="p-2.5 text-right tabular-nums font-bold text-[#232529]">{ec.matriculados.mf}</td>
                              <td className="p-2.5 text-right tabular-nums font-semibold text-slate-700">{ec.matriculados.f}</td>
                              <td className="p-2.5 text-right tabular-nums text-slate-800 font-semibold">{ec.aprovados.mf}</td>
                              <td className="p-2.5 text-right tabular-nums text-slate-700 font-semibold">{ec.reprovados.mf}</td>
                              <td className="p-2.5 text-right tabular-nums text-rose-700 font-semibold">{ec.desistidos.mf}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Tabela de Consolidação por Nível */}
              <div className="bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] shadow-2xs overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 flex justify-between items-center bg-slate-50">
                  <h2 className="text-xs font-bold text-[#232529] uppercase tracking-wider">
                    Folha 9 — Quadro Resumo Consolidado Municipal
                  </h2>
                  <span className="text-[11px] text-slate-500 font-medium">
                    Totais consolidados por subsistema de ensino
                  </span>
                </div>
                <div className="overflow-x-auto max-h-[480px] overflow-y-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="sticky top-0 bg-[#f75142] text-white uppercase text-[11px] font-semibold tracking-wider z-10">
                      <tr>
                        <th className="p-2.5">Subsistema / Nível de Ensino</th>
                        <th className="p-2.5">Detalhe / Abrangência</th>
                        <th className="p-2.5">Natureza</th>
                        <th className="p-2.5 text-right">Alunos MF</th>
                        <th className="p-2.5 text-right">Alunos F</th>
                        <th className="p-2.5 text-right">% Fem.</th>
                        <th className="p-2.5 text-right">Aprov. MF</th>
                        <th className="p-2.5 text-right">Reprov. MF</th>
                        <th className="p-2.5 text-right">Desist. MF</th>
                        <th className="p-2.5">Status / Observação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredConsolidado.map((row, idx) => {
                        const isTotalGeral = row['SUBSISTEMA / NÍVEL DE ENSINO']?.includes('TOTAL GERAL');
                        return (
                          <tr
                            key={idx}
                            className={`${
                              isTotalGeral
                                ? 'bg-slate-100 font-bold border-t-2 border-[#232529]'
                                : idx % 2 === 0
                                ? 'bg-white hover:bg-slate-100/70'
                                : 'bg-slate-50/70 hover:bg-slate-100/70'
                            }`}
                          >
                            <td className="p-2.5 font-bold text-slate-900">{row['SUBSISTEMA / NÍVEL DE ENSINO']}</td>
                            <td className="p-2.5 text-slate-700">{row['DETALHE / ABRANGÊNCIA']}</td>
                            <td className="p-2.5"><NatureBadge natureza={row['NATUREZA']} /></td>
                            <td className="p-2.5 text-right tabular-nums font-bold text-[#232529]">
                              {row['ALUNOS MATRICULADOS (MF)']}
                            </td>
                            <td className="p-2.5 text-right tabular-nums font-semibold text-slate-700">
                              {row['ALUNOS MATRICULADOS (F)']}
                            </td>
                            <td className="p-2.5 text-right tabular-nums text-slate-600">{row['% FEMININA']}</td>
                            <td className="p-2.5 text-right tabular-nums text-slate-800 font-semibold">{row['APROVADOS (MF)']}</td>
                            <td className="p-2.5 text-right tabular-nums text-slate-700 font-semibold">{row['REPROVADOS (MF)']}</td>
                            <td className="p-2.5 text-right tabular-nums text-rose-700 font-semibold">{row['DESISTIDOS (MF)']}</td>
                            <td className="p-2.5 text-slate-600 text-[11px]">{row['STATUS / OBSERVAÇÃO']}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="p-3.5 bg-slate-100 border border-slate-200 rounded-xl text-xs text-slate-700">
                <strong>Consolidado municipal:</strong> Os totais reflectem a soma das folhas 1–8. No template oficial
                Excel estas somas são fórmulas que apontam para as células de cada secção.
              </div>
            </div>
          )}

          {/* ════ ABA 8: VAGAS APROVADAS ════ */}
          {activeTab === 'vagas' && (
            <div className="space-y-4">
              <div className="bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] shadow-2xs overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 flex justify-between items-center bg-slate-50">
                  <div>
                    <h2 className="text-xs font-bold text-[#232529] uppercase tracking-wider">
                      8 — Pedidos de Vagas Docentes Aprovados (Parecer Favorável da Direção Municipal)
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      Solicitações submetidas pelos professores, validadas pela Direção da Escola e aprovadas pela Direção Municipal
                    </p>
                  </div>
                  <span className="text-[11px] text-slate-500 font-medium">
                    {vagasAprovadasRows.length} linha(s)
                  </span>
                </div>
                <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="sticky top-0 bg-[#f75142] text-white uppercase text-[10px] font-semibold tracking-wider z-10">
                      <tr>
                        {Object.keys(vagasAprovadasRows[0] || {}).map((col) => (
                          <th key={col} className="p-2.5 border-r border-slate-800 last:border-r-0">
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {vagasAprovadasRows
                        .filter((r) => {
                          const txt = Object.values(r).join(' ');
                          return filterRecord(txt, undefined, r['NÍVEL DE ENSINO'], r['ESCOLA / UNIDADE']);
                        })
                        .map((row, idx) => (
                          <tr
                            key={idx}
                            className={idx % 2 === 0 ? 'bg-white hover:bg-slate-100/70' : 'bg-slate-50/60 hover:bg-slate-100/70'}
                          >
                            {Object.entries(row).map(([k, val]) => (
                              <td
                                key={k}
                                className={`p-2.5 border-r border-slate-100 last:border-r-0 ${
                                  k === 'ESCOLA / UNIDADE'
                                    ? 'font-bold text-[#232529]'
                                    : k === 'PARECER DIREÇÃO MUNICIPAL'
                                    ? 'font-bold text-[#232529]'
                                    : 'text-slate-700'
                                }`}
                              >
                                {String(val ?? '')}
                              </td>
                            ))}
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
