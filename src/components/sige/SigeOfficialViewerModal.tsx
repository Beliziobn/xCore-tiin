import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { SigreIcon } from '../ui/SigreIcon';
import { ActionProgressButton, acquireModalBodyScrollLock } from '../ui/SigrePrimitives';
import { useModalStackEntry } from '../../utils/modalStack';
import { NativeBottomSheet, useIsMobileViewport } from '../mobile-native';
import { useSaveFeedback } from '../ui/SaveFeedbackProvider';
import { triggerHaptic } from '../../utils/haptics';
import { getUserFriendlyExportError } from '../../utils/safeDynamicImport';
import {
  ACADEMIC_YEAR_CURRENT,
  ACADEMIC_CALENDAR_SUMMARY_SHORT,
} from '../../data/academicCalendarAngola';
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
  ...Array.from({ length: 32 }, (_, idx) => {
    const age = idx + 5;
    return { key: `${age} anos`, short: `${age}a`, title: `${age} anos` };
  }),
  { key: '> 36 anos', short: '>36a', title: 'Mais de 36 anos' },
];

const REPETENTES_IDADE_COLUNAS = [
  { key: '< 6 anos', short: '<6a', title: 'Menos de 6 anos' },
  ...Array.from({ length: 31 }, (_, idx) => {
    const age = idx + 6;
    return { key: `${age} anos`, short: `${age}a`, title: `${age} anos` };
  }),
  { key: '> 36 anos', short: '>36a', title: 'Mais de 36 anos' },
];

function getAlunoIdadeCount(row: any, colKey: string) {
  let mf = row.idades?.[colKey]?.mf || 0;
  let f = row.idades?.[colKey]?.f || 0;
  if (colKey === '> 36 anos') {
    mf += (row.idades?.['> 18 anos']?.mf || 0) + (row.idades?.['> 13 anos']?.mf || 0);
    f += (row.idades?.['> 18 anos']?.f || 0) + (row.idades?.['> 13 anos']?.f || 0);
  }
  return { mf, f };
}

function getRepetenteIdadeCount(row: any, colKey: string) {
  let mf = 0;
  let f = 0;
  if (colKey === '< 6 anos') {
    mf = (row.idades?.['< 5 anos']?.mf || 0) + (row.idades?.['5 anos']?.mf || 0);
    f = (row.idades?.['< 5 anos']?.f || 0) + (row.idades?.['5 anos']?.f || 0);
  } else if (colKey === '> 36 anos') {
    mf =
      (row.idades?.['> 36 anos']?.mf || 0) +
      (row.idades?.['> 18 anos']?.mf || 0) +
      (row.idades?.['> 13 anos']?.mf || 0);
    f =
      (row.idades?.['> 36 anos']?.f || 0) +
      (row.idades?.['> 18 anos']?.f || 0) +
      (row.idades?.['> 13 anos']?.f || 0);
  } else {
    mf = row.idades?.[colKey]?.mf || 0;
    f = row.idades?.[colKey]?.f || 0;
  }
  return { mf, f };
}

function normalizeFilterText(value?: string): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function matchesNaturezaFilter(selected: string, rawVal?: string): boolean {
  if (!selected || !rawVal) return true;
  const sel = normalizeFilterText(selected);
  const val = normalizeFilterText(rawVal);

  const isPublicoPrivadaSelected = sel === 'publico-privada' || sel === 'comparticipada';
  const hasPublicoPrivada = val.includes('publico-privada') || val.includes('comparticipada');

  if (isPublicoPrivadaSelected) {
    return hasPublicoPrivada;
  }

  // Remove "publico-privada" token before checking standalone "publica" or "privada"
  // so multi-natureza labels like "Pública, Público-Privada & Privada" still match cleanly
  // while standalone "Público-Privada" rows never falsely match "Privada" or "Pública".
  const withoutPP = val.replace(/publico-privada/g, '').replace(/comparticipada/g, '').trim();
  if (sel === 'privada') {
    return withoutPP.includes('privada');
  }
  if (sel === 'publica') {
    return withoutPP.includes('publica');
  }
  return val.includes(sel);
}

function excelColLetter(index: number): string {
  let col = index;
  let label = '';
  while (col >= 0) {
    label = String.fromCharCode((col % 26) + 65) + label;
    col = Math.floor(col / 26) - 1;
  }
  return label;
}

const SHEET_TABS: Array<{ id: TabType; label: string; shortFormula: string }> = [
  { id: 'capa', label: 'CAPA', shortFormula: `=INSTITUCIONAL("${ACADEMIC_YEAR_CURRENT}")` },
  { id: 'alunos', label: '1. Alunos', shortFormula: '=SOMA(Alunos!F3:F)' },
  { id: 'docentes', label: '2. Docentes', shortFormula: '=SOMA(Docentes!F3:F)' },
  { id: 'infra', label: '3. Infraestruturas', shortFormula: '=SOMA(Infra!F3:F)' },
  { id: 'aprov', label: '4. Aproveitamento', shortFormula: '=VERIFICAR(Mat=Aprov+Reprov+Desist)' },
  { id: 'rep', label: '5. Repetentes', shortFormula: '=SOMA(Repetentes!E3:E)' },
  { id: 'nee', label: '6. NEE', shortFormula: '=SOMA(NEE!F3:F)' },
  { id: 'naodoc', label: '7. Não Docente', shortFormula: '=SOMA(NaoDoc!D3:D)' },
  { id: 'vagas', label: '8. Vagas', shortFormula: '=CONTAR.VAL(Vagas!A3:A)' },
  { id: 'consol', label: '9. Consolidado', shortFormula: '=SOMA(Folha1:Folha8)' },
];

export const SigeOfficialViewerModal: React.FC<SigeOfficialViewerModalProps> = ({
  isOpen,
  onClose,
  schools,
  teachers,
  directors,
  students,
  currentUser,
  isSchoolScoped,
  activeRole,
}) => {
  const isMobile = useIsMobileViewport();
  const { notifySuccess, notifyError } = useSaveFeedback();
  const [activeTab, setActiveTab] = useState<TabType>('capa');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedEscola, setSelectedEscola] = useState('');
  const [selectedNatureza, setSelectedNatureza] = useState('');
  const [selectedNivel, setSelectedNivel] = useState('');
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const [isExportingHtml, setIsExportingHtml] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [selectedCell, setSelectedCell] = useState<{ coord: string; value: string } | null>(null);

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
    if (isExportingExcel) return;
    setIsExportingExcel(true);
    try {
      await exportOfficialSigeExcel(dataset, officialExcelFileName);
      triggerHaptic('success');
      notifySuccess('Livro Excel SIGE exportado com sucesso.');
    } catch (err) {
      triggerHaptic('warning');
      notifyError(getUserFriendlyExportError(err, 'Não foi possível exportar o livro Excel SIGE.'));
    } finally {
      setIsExportingExcel(false);
    }
  };

  const handleExportHtml = async () => {
    if (isExportingHtml) return;
    setIsExportingHtml(true);
    try {
      const htmlName = getOfficialSigeFileName(dataset, {
        isSchoolDirector,
        schoolName: resolvedSchoolName,
        extension: 'html',
      });
      await exportStandaloneSigeHtml(dataset, htmlName);
      triggerHaptic('success');
      notifySuccess('Relatório Web SIGE exportado.');
    } catch (err) {
      triggerHaptic('warning');
      notifyError(getUserFriendlyExportError(err, 'Não foi possível exportar o relatório HTML.'));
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
    if (selectedNatureza && !matchesNaturezaFilter(selectedNatureza, naturezaVal)) {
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

  // Reusable Excel cell styles (strict 8-token palette)
  const TH_LETTER =
    'bg-[#F3F5F8] text-[#6E6E73] text-[11px] font-semibold text-center h-6 px-1.5 border border-[#E8E8ED] select-none font-mono';
  const TH_HDR =
    'bg-[#F3F5F8] text-[#232529] text-[11px] font-semibold px-2.5 py-1.5 border border-[#E8E8ED] whitespace-nowrap select-none';
  const TH_SUB =
    'bg-[#F8F9FA] text-[#383B42] text-[11px] font-semibold px-1.5 py-1 border border-[#E8E8ED] text-right whitespace-nowrap select-none';
  const TD_ROW_NUM =
    'bg-[#F3F5F8] text-[#6E6E73] text-[11px] font-medium text-center px-1.5 py-1 border border-[#E8E8ED] w-10 min-w-[40px] sticky left-0 z-10 select-none tabular-nums font-mono';
  const TD_TEXT =
    'px-2.5 py-1.5 border border-[#E8E8ED] text-[#232529] text-[12px] whitespace-nowrap cursor-cell';
  const TD_NUM =
    'px-2 py-1.5 border border-[#E8E8ED] text-right tabular-nums text-[12px] whitespace-nowrap cursor-cell';
  const TD_ZERO = 'text-[#6E6E73]/45';
  const TFOOT_CELL =
    'bg-[#F3F5F8] text-[#232529] font-semibold border border-[#E8E8ED] border-t-2 border-t-[#232529]/25 px-2 py-1.5 text-[12px] tabular-nums whitespace-nowrap';

  const selectCell = (colIdx: number, rowNum: number, val: string | number) => {
    setSelectedCell({ coord: `${excelColLetter(colIdx)}${rowNum}`, value: String(val ?? '') });
  };

  const renderLetterRow = (count: number, stickyCorner = true) => (
    <tr className="print:hidden">
      <th
        className={`bg-[#F3F5F8] border border-[#E8E8ED] w-10 min-w-[40px] h-6 ${
          stickyCorner ? 'sticky left-0 z-30' : ''
        }`}
        aria-hidden="true"
      />
      {Array.from({ length: count }).map((_, i) => (
        <th key={`xl-col-${i}`} className={TH_LETTER}>
          {excelColLetter(i)}
        </th>
      ))}
    </tr>
  );

  // Active sheet stats for bottom Excel status bar
  const activeTabMeta = SHEET_TABS.find(t => t.id === activeTab) || SHEET_TABS[0];
  const activeRowCount = useMemo(() => {
    switch (activeTab) {
      case 'capa':
        return 14;
      case 'alunos':
        return filteredAlunos.length;
      case 'docentes':
        return filteredDocentes.length;
      case 'infra':
        return filteredInfra.length;
      case 'aprov':
        return filteredAproveitamento.length;
      case 'rep':
        return filteredRepetentes.length;
      case 'nee':
        return filteredNee.length;
      case 'naodoc':
        return filteredNaoDocentes.length;
      case 'vagas':
        return vagasAprovadasRows.filter(r =>
          filterRecord(Object.values(r).join(' '), undefined, r['NÍVEL DE ENSINO'], r['ESCOLA / UNIDADE'])
        ).length;
      case 'consol':
        return filteredEscolasConsolidadas.length + filteredConsolidado.length;
      default:
        return 0;
    }
  }, [
    activeTab,
    filteredAlunos.length,
    filteredDocentes.length,
    filteredInfra.length,
    filteredAproveitamento.length,
    filteredRepetentes.length,
    filteredNee.length,
    filteredNaoDocentes.length,
    vagasAprovadasRows,
    filteredEscolasConsolidadas.length,
    filteredConsolidado.length,
    searchQuery,
    selectedEscola,
    selectedNatureza,
    selectedNivel,
  ]);

  const docentesTotals = useMemo(() => {
    return filteredDocentes.reduce(
      (acc, r) => ({
        mf: acc.mf + r.total.mf,
        f: acc.f + r.total.f,
      }),
      { mf: 0, f: 0 }
    );
  }, [filteredDocentes]);

  const infraTotals = useMemo(() => {
    return filteredInfra.reduce(
      (acc, r) => ({
        unidades: acc.unidades + r.escolasCount,
        def: acc.def + r.salasDefinitivas,
        prov: acc.prov + r.salasProvisorias,
        manha: acc.manha + r.turmasManha,
        tarde: acc.tarde + r.turmasTarde,
        noite: acc.noite + r.turmasNoite,
        turmas: acc.turmas + r.totalTurmas,
      }),
      { unidades: 0, def: 0, prov: 0, manha: 0, tarde: 0, noite: 0, turmas: 0 }
    );
  }, [filteredInfra]);

  const aprovTotals = useMemo(() => {
    return filteredAproveitamento.reduce(
      (acc, r) => ({
        matMf: acc.matMf + r.matriculados.mf,
        matF: acc.matF + r.matriculados.f,
        apMf: acc.apMf + r.aprovados.mf,
        apF: acc.apF + r.aprovados.f,
        repMf: acc.repMf + r.reprovados.mf,
        repF: acc.repF + r.reprovados.f,
        desMf: acc.desMf + r.desistidos.mf,
        desF: acc.desF + r.desistidos.f,
      }),
      { matMf: 0, matF: 0, apMf: 0, apF: 0, repMf: 0, repF: 0, desMf: 0, desF: 0 }
    );
  }, [filteredAproveitamento]);

  const neeTotals = useMemo(() => {
    return filteredNee.reduce(
      (acc, r) => ({ mf: acc.mf + r.total.mf, f: acc.f + r.total.f }),
      { mf: 0, f: 0 }
    );
  }, [filteredNee]);

  const naoDocTotals = useMemo(() => {
    return filteredNaoDocentes.reduce(
      (acc, r) => ({ mf: acc.mf + r.total.mf, f: acc.f + r.total.f }),
      { mf: 0, f: 0 }
    );
  }, [filteredNaoDocentes]);

  const filteredVagas = useMemo(() => {
    return vagasAprovadasRows.filter(r => {
      const txt = Object.values(r).join(' ');
      return filterRecord(txt, undefined, r['NÍVEL DE ENSINO'], r['ESCOLA / UNIDADE']);
    });
  }, [vagasAprovadasRows, searchQuery, selectedEscola, selectedNatureza, selectedNivel]);

  const hasActiveFilters = Boolean(searchQuery || selectedEscola || selectedNatureza || selectedNivel);

  const { zIndex: desktopStackZ } = useModalStackEntry({
    isOpen: isOpen && !isMobile,
    onClose,
    baseZIndex: 100,
  });

  useEffect(() => {
    if (!isOpen || isMobile) return;
    return acquireModalBodyScrollLock();
  }, [isOpen, isMobile]);

  if (!isOpen) return null;

  const workbookBody = (
    <>
      {/* ── FORMULA BAR (fx) + COMPACT INLINE FILTERS ── */}
      <div className="no-print print:hidden bg-[#F8F9FA] border-b border-[#E8E8ED] px-3 py-1.5 flex flex-wrap lg:flex-nowrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <div
            className="h-7 min-w-[54px] px-2 bg-white border border-[#E8E8ED] rounded-[6px] flex items-center justify-center text-[11px] font-semibold text-[#232529] font-mono shrink-0"
            title="Célula activa"
          >
            {selectedCell?.coord || 'A1'}
          </div>
          <span className="text-[11px] font-semibold italic text-[#6E6E73] px-1 shrink-0 select-none">
            fx
          </span>
          <div className="h-7 flex-1 min-w-[140px] max-w-[460px] px-2.5 bg-white border border-[#E8E8ED] rounded-[6px] flex items-center text-[11px] text-[#383B42] font-mono truncate">
            {selectedCell ? selectedCell.value : activeTabMeta.shortFormula}
          </div>
        </div>

        {activeTab !== 'capa' && (
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <div className="relative">
              <SigreIcon
                name="search"
                size={14}
                className="text-[#6E6E73] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none"
              />
              <input
                type="search"
                placeholder="Filtrar..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="!h-7 max-md:!h-11 !pl-7 !pr-2.5 !py-0 !text-[11px] max-md:!text-[16px] !rounded-[6px] max-md:!rounded-[10px] w-36 sm:w-44"
              />
            </div>

            {isSchoolDirector ? (
              <span className="h-7 px-2.5 inline-flex items-center text-[11px] font-medium bg-[#F3F5F8] border border-[#E8E8ED] rounded-[6px] text-[#232529] truncate max-w-[180px]">
                {resolvedSchoolName}
              </span>
            ) : (
              <select
                value={selectedEscola}
                onChange={e => setSelectedEscola(e.target.value)}
                className="!h-7 max-md:!h-11 !pl-2 !pr-7 !py-0 !text-[11px] max-md:!text-[16px] !rounded-[6px] max-md:!rounded-[10px] max-w-[190px]"
              >
                <option value="">Todas as escolas ({availableSchoolNames.length})</option>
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
              className="!h-7 max-md:!h-11 !pl-2 !pr-7 !py-0 !text-[11px] max-md:!text-[16px] !rounded-[6px] max-md:!rounded-[10px]"
            >
              <option value="">Natureza</option>
              <option value="Pública">Pública</option>
              <option value="Público-Privada">Público-Privada</option>
              <option value="Privada">Privada</option>
            </select>

            {(activeTab === 'alunos' || activeTab === 'rep' || activeTab === 'aprov' || activeTab === 'consol') && (
              <select
                value={selectedNivel}
                onChange={e => setSelectedNivel(e.target.value)}
                className="!h-7 max-md:!h-11 !pl-2 !pr-7 !py-0 !text-[11px] max-md:!text-[16px] !rounded-[6px] max-md:!rounded-[10px] max-w-[165px]"
              >
                <option value="">Todos os níveis</option>
                <option value="Pré-Escolar">Pré-Escolar / Iniciação</option>
                <option value="Primário Regular">Primário Regular</option>
                <option value="Primário Especial">Primário Especial</option>
                <option value="PRAEER">PRAEER</option>
                <option value="EJA">EJA / Adultos</option>
                <option value="Secundário I">Secundário Iº Ciclo</option>
                <option value="Secundário II">Secundário IIº Ciclo</option>
                <option value="Professores">Magistério</option>
              </select>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="h-7 px-2 bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#383B42] border border-[#E8E8ED] rounded-[6px] text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                title="Limpar filtros"
              >
                <SigreIcon name="refresh" size={14} />
                <span className="hidden sm:inline">Limpar</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* ── SPREADSHEET GRID CANVAS ── */}
      <main className="flex-1 overflow-auto bg-white print:overflow-visible">
        {/* Print Header */}
        <div className="hidden print:flex flex-col items-center text-center mb-5 pb-4 border-b border-[#E8E8ED]">
          <img
            src={emblemAngolaImg}
            alt="Insígnia da República de Angola"
            className="w-20 h-20 object-contain mb-2"
          />
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-black m-0">
            REPÚBLICA DE ANGOLA
          </p>
          <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-black mt-0.5 m-0">
            {report.meta.ministerio}
          </p>
          <p className="text-[11px] font-medium text-[#383B42] mt-0.5 m-0">
            {report.meta.direccao}
          </p>
          <p className="text-[11px] font-semibold uppercase text-[#383B42] mt-1 m-0">
            {report.meta.provincia}, {report.meta.municipio}, Ano Lectivo {ACADEMIC_YEAR_CURRENT}
          </p>
        </div>

        {/* ════ FOLHA: CAPA ════ */}
        {activeTab === 'capa' && (() => {
          const totalSalasDef = report.infraestruturas.reduce((a, i) => a + i.salasDefinitivas, 0);
          const totalSalasProv = report.infraestruturas.reduce((a, i) => a + i.salasProvisorias, 0);
          const totalTurmasManha = report.infraestruturas.reduce((a, i) => a + i.turmasManha, 0);
          const totalTurmasTarde = report.infraestruturas.reduce((a, i) => a + i.turmasTarde, 0);
          const totalTurmasNoite = report.infraestruturas.reduce((a, i) => a + i.turmasNoite, 0);
          const alunosFemPct =
            report.totaisGerais.totalAlunosMatriculados.mf > 0
              ? ((report.totaisGerais.totalAlunosMatriculados.f / report.totaisGerais.totalAlunosMatriculados.mf) * 100).toFixed(1)
              : '0.0';
          const docentesFemPct =
            report.totaisGerais.totalDocentes.mf > 0
              ? ((report.totaisGerais.totalDocentes.f / report.totaisGerais.totalDocentes.mf) * 100).toFixed(1)
              : '0.0';

          const capaSummaryRows: Array<[string, string, string | number, string | number]> = [
            ['Unidades Escolares', isSchoolDirector ? resolvedSchoolName : 'Rede Escolar Municipal', report.totaisGerais.totalEscolas, 'Activas na rede'],
            [
              'Salas de Aula',
              'Definitivas / Provisórias',
              report.totaisGerais.totalSalas,
              `${totalSalasDef} Def. / ${totalSalasProv} Prov.`,
            ],
            [
              'Turmas Activas',
              'Turnos Manhã / Tarde / Noite',
              report.totaisGerais.totalTurmas,
              `${totalTurmasManha} M / ${totalTurmasTarde} T / ${totalTurmasNoite} N`,
            ],
            [
              'Alunos Matriculados (MF)',
              `Decl.: ${report.totaisGerais.totalAlunosDeclarados ?? report.totaisGerais.totalAlunosMatriculados.mf}, Pend.: ${report.totaisGerais.totalAlunosPendentes ?? 0}`,
              report.totaisGerais.totalAlunosMatriculados.mf,
              `${report.totaisGerais.totalAlunosMatriculados.f} F (${alunosFemPct}%)`,
            ],
            [
              'Alunos Repetentes (MF)',
              'Discriminado por faixa etária (até > 36 anos)',
              report.totaisGerais.totalAlunosRepetentes.mf,
              `${report.totaisGerais.totalAlunosRepetentes.f} F`,
            ],
            [
              'Alunos com NEE (MF)',
              'Educação Inclusiva e Necessidades Especiais',
              report.totaisGerais.totalAlunosNEE.mf,
              `${report.totaisGerais.totalAlunosNEE.f} F`,
            ],
            [
              'Pessoal Docente (MF)',
              `Decl.: ${report.totaisGerais.totalDocentesDeclarados ?? report.totaisGerais.totalDocentes.mf}, Pend.: ${report.totaisGerais.totalDocentesPendentes ?? 0}`,
              report.totaisGerais.totalDocentes.mf,
              `${report.totaisGerais.totalDocentes.f} F (${docentesFemPct}%)`,
            ],
            [
              'Pessoal Não Docente (MF)',
              'Apoio administrativo, vigilância e auxiliares',
              report.totaisGerais.totalNaoDocentes.mf,
              `${report.totaisGerais.totalNaoDocentes.f} F`,
            ],
          ];

          return (
            <div className="min-h-full bg-[#F4F5F7] py-6 px-4 sm:px-8 print:bg-white print:p-0">
              <article className="max-w-[1040px] mx-auto bg-white border border-[#E2E4E9] rounded-[12px] overflow-hidden shadow-[0_1px_4px_rgba(15,23,42,0.05)] print:border-0 print:rounded-none print:shadow-none">
                {/* ── CABEÇALHO OFICIAL CENTRALIZADO COM INSÍGNIA AMPLIADA ── */}
                <div className="relative px-6 sm:px-10 pt-8 pb-7 bg-gradient-to-b from-[#FAFBFD] to-white border-b border-[#E8E8ED] text-center">
                  <div className="absolute inset-x-0 top-0 h-1 bg-[#232529]" aria-hidden="true" />
                  <div className="flex flex-col items-center justify-center">
                    <img
                      src={emblemAngolaImg}
                      alt="Insígnia da República de Angola"
                      className="w-20 h-20 sm:w-24 sm:h-24 object-contain mb-4 drop-shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                    />
                    <p className="text-[12px] sm:text-[13px] font-bold uppercase tracking-[0.18em] text-[#232529] m-0">
                      {report.meta.pais}
                    </p>
                    <p className="text-[12px] sm:text-[13px] font-semibold uppercase tracking-[0.12em] text-[#383B42] mt-1 m-0">
                      {report.meta.ministerio}
                    </p>
                    <p className="text-[11px] sm:text-[12px] font-medium text-[#6E6E73] mt-1 m-0 max-w-2xl">
                      {report.meta.direccao}
                    </p>

                    <div className="w-16 h-[2px] bg-[#E05A4F]/75 rounded-full my-4" aria-hidden="true" />

                    <h2 className="text-lg sm:text-[22px] font-bold tracking-[-0.02em] text-[#232529] m-0 max-w-2xl [text-wrap:balance]">
                      Instrumento Estatístico Oficial — OALE / SIGE
                    </h2>

                    <p className="text-[12px] sm:text-[13px] font-medium text-[#383B42] mt-2 m-0">
                      <span>Município de {report.meta.municipio}</span>
                      <span className="mx-2 text-[#6E6E73]/50" aria-hidden="true">—</span>
                      <span>Província de {report.meta.provincia}</span>
                      <span className="mx-2 text-[#6E6E73]/50" aria-hidden="true">—</span>
                      <span>Ano Lectivo {ACADEMIC_YEAR_CURRENT}</span>
                    </p>

                    <p className="text-[11px] sm:text-[12px] text-[#6E6E73] mt-1 m-0">
                      <span>{isSchoolDirector ? resolvedSchoolName : 'Rede Escolar Municipal Consolidada'}</span>
                      <span className="mx-2 text-[#6E6E73]/45" aria-hidden="true">—</span>
                      <span>{ACADEMIC_CALENDAR_SUMMARY_SHORT}</span>
                      <span className="mx-2 text-[#6E6E73]/45" aria-hidden="true">—</span>
                      <span>Emitido em {report.meta.dataEmissao}</span>
                    </p>
                  </div>
                </div>

                {/* ── FAIXA DE INDICADORES PRINCIPAIS (KPI STRIP) ── */}
                <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#E8E8ED] border-b border-[#E8E8ED] bg-[#FAFBFD]/70">
                  <button
                    type="button"
                    onClick={() => selectCell(2, 3, report.totaisGerais.totalEscolas)}
                    className="px-5 py-4 text-left hover:bg-[#F3F5F8]/70 transition-colors cursor-pointer bg-transparent border-0"
                  >
                    <p className="text-[11px] font-medium text-[#6E6E73] m-0">Unidades Escolares</p>
                    <p className="text-2xl font-bold text-[#232529] tabular-nums tracking-[-0.02em] mt-1 m-0">
                      {report.totaisGerais.totalEscolas.toLocaleString('pt-AO')}
                    </p>
                    <p className="text-[11px] text-[#6E6E73] mt-1 m-0 truncate">
                      {isSchoolDirector ? resolvedSchoolName : 'Escolas activas na rede'}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => selectCell(2, 6, report.totaisGerais.totalAlunosMatriculados.mf)}
                    className="px-5 py-4 text-left hover:bg-[#F3F5F8]/70 transition-colors cursor-pointer bg-transparent border-0"
                  >
                    <p className="text-[11px] font-medium text-[#6E6E73] m-0">Alunos Matriculados (MF)</p>
                    <p className="text-2xl font-bold text-[#232529] tabular-nums tracking-[-0.02em] mt-1 m-0">
                      {report.totaisGerais.totalAlunosMatriculados.mf.toLocaleString('pt-AO')}
                    </p>
                    <p className="text-[11px] text-[#6E6E73] mt-1 m-0 tabular-nums">
                      {report.totaisGerais.totalAlunosMatriculados.f.toLocaleString('pt-AO')} F ({alunosFemPct}%)
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => selectCell(2, 9, report.totaisGerais.totalDocentes.mf)}
                    className="px-5 py-4 text-left hover:bg-[#F3F5F8]/70 transition-colors cursor-pointer bg-transparent border-0"
                  >
                    <p className="text-[11px] font-medium text-[#6E6E73] m-0">Pessoal Docente (MF)</p>
                    <p className="text-2xl font-bold text-[#232529] tabular-nums tracking-[-0.02em] mt-1 m-0">
                      {report.totaisGerais.totalDocentes.mf.toLocaleString('pt-AO')}
                    </p>
                    <p className="text-[11px] text-[#6E6E73] mt-1 m-0 tabular-nums">
                      {report.totaisGerais.totalDocentes.f.toLocaleString('pt-AO')} F ({docentesFemPct}%)
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => selectCell(2, 4, report.totaisGerais.totalSalas)}
                    className="px-5 py-4 text-left hover:bg-[#F3F5F8]/70 transition-colors cursor-pointer bg-transparent border-0"
                  >
                    <p className="text-[11px] font-medium text-[#6E6E73] m-0">Salas &amp; Turmas</p>
                    <p className="text-2xl font-bold text-[#232529] tabular-nums tracking-[-0.02em] mt-1 m-0">
                      {report.totaisGerais.totalSalas.toLocaleString('pt-AO')}
                      <span className="text-sm font-medium text-[#6E6E73] mx-1.5">/</span>
                      {report.totaisGerais.totalTurmas.toLocaleString('pt-AO')}
                    </p>
                    <p className="text-[11px] text-[#6E6E73] mt-1 m-0">
                      Salas de aula, Turmas activas
                    </p>
                  </button>
                </div>

                {/* ── IDENTIFICAÇÃO INSTITUCIONAL ── */}
                <section className="px-6 sm:px-8 py-5 border-b border-[#E8E8ED]">
                  <h3 className="text-[12px] font-semibold text-[#232529] tracking-[-0.01em] mb-3.5 m-0">
                    1. Identificação Institucional
                  </h3>
                  <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-3.5 m-0">
                    <div className="border-b border-[#F1F2F6] pb-2">
                      <dt className="text-[11px] text-[#6E6E73]">Província / Município</dt>
                      <dd className="text-[13px] font-semibold text-[#232529] mt-0.5 m-0">
                        {report.meta.provincia}, {report.meta.municipio}
                      </dd>
                    </div>
                    <div className="border-b border-[#F1F2F6] pb-2">
                      <dt className="text-[11px] text-[#6E6E73]">Ano Lectivo</dt>
                      <dd className="text-[13px] font-semibold text-[#232529] mt-0.5 m-0 tabular-nums">
                        {ACADEMIC_YEAR_CURRENT}
                      </dd>
                    </div>
                    <div className="border-b border-[#F1F2F6] pb-2">
                      <dt className="text-[11px] text-[#6E6E73]">Âmbito do Relatório</dt>
                      <dd className="text-[13px] font-semibold text-[#232529] mt-0.5 m-0 truncate">
                        {isSchoolDirector ? resolvedSchoolName : 'Rede Municipal Completa'}
                      </dd>
                    </div>
                    <div className="border-b border-[#F1F2F6] pb-2">
                      <dt className="text-[11px] text-[#6E6E73]">Responsável Técnico</dt>
                      <dd className="text-[13px] font-medium text-[#232529] mt-0.5 m-0">
                        {report.meta.responsavel}
                      </dd>
                    </div>
                    <div className="border-b border-[#F1F2F6] pb-2">
                      <dt className="text-[11px] text-[#6E6E73]">Cargo / Tutela</dt>
                      <dd className="text-[13px] font-medium text-[#232529] mt-0.5 m-0">
                        {report.meta.cargo}
                      </dd>
                    </div>
                    <div className="border-b border-[#F1F2F6] pb-2">
                      <dt className="text-[11px] text-[#6E6E73]">Contacto Institucional</dt>
                      <dd className="text-[13px] font-medium text-[#232529] mt-0.5 m-0 font-mono text-[12px]">
                        {report.meta.contactoInstitucional || '—'}
                      </dd>
                    </div>
                  </dl>
                </section>

                {/* ── QUADRO RESUMO ESTATÍSTICO (FOLHA DE CÁLCULO) ── */}
                <section className="px-6 sm:px-8 py-5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
                    <h3 className="text-[12px] font-semibold text-[#232529] tracking-[-0.01em] m-0">
                      2. Quadro Resumo Estatístico da Rede
                    </h3>
                    <span className="text-[11px] text-[#6E6E73]">
                      Dados agregados em tempo real, Clique numa célula para inspeccionar
                    </span>
                  </div>

                  <div className="overflow-x-auto border border-[#E8E8ED] rounded-[8px]">
                    <table className="w-full border-collapse text-left">
                      <thead>
                        {renderLetterRow(4, false)}
                        <tr>
                          <th className={TD_ROW_NUM}>1</th>
                          <th className={`${TH_HDR} w-56`}>Indicador Estatístico</th>
                          <th className={TH_HDR}>Composição / Detalhe</th>
                          <th className={`${TH_HDR} w-36 text-right`}>Total (MF)</th>
                          <th className={`${TH_HDR} w-44 text-right`}>Feminino / Discriminação</th>
                        </tr>
                      </thead>
                      <tbody>
                        {capaSummaryRows.map((r, idx) => {
                          const rowNum = idx + 2;
                          return (
                            <tr key={r[0]} className="hover:bg-[#F3F5F8]/55">
                              <td className={TD_ROW_NUM}>{rowNum}</td>
                              <td className={`${TD_TEXT} font-medium bg-[#FAFBFD]`} onClick={() => selectCell(0, rowNum, r[0])}>
                                {r[0]}
                              </td>
                              <td className={`${TD_TEXT} text-[#383B42]`} onClick={() => selectCell(1, rowNum, r[1])}>
                                {r[1]}
                              </td>
                              <td className={`${TD_NUM} font-semibold text-[#232529]`} onClick={() => selectCell(2, rowNum, r[2])}>
                                {typeof r[2] === 'number' ? r[2].toLocaleString('pt-AO') : r[2]}
                              </td>
                              <td className={`${TD_NUM} text-[#383B42]`} onClick={() => selectCell(3, rowNum, r[3])}>
                                {typeof r[3] === 'number' ? r[3].toLocaleString('pt-AO') : r[3]}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>

                {/* ── RODAPÉ INSTITUCIONAL DE CONFORMIDADE ── */}
                <div className="px-6 sm:px-8 py-3.5 bg-[#FAFBFD] border-t border-[#E8E8ED] text-center text-[11px] text-[#6E6E73]">
                  <span>Conformidade SIGE / GEPE</span>
                  <span className="mx-2 text-[#6E6E73]/45" aria-hidden="true">—</span>
                  <span>Instrumento estritamente agregado (zero dados nominais, B.I. ou contactos pessoais)</span>
                  <span className="mx-2 text-[#6E6E73]/45" aria-hidden="true">—</span>
                  <span>MED Angola</span>
                </div>
              </article>
            </div>
          );
        })()}

        {/* ════ FOLHA 1: ALUNOS MATRICULADOS ════ */}
        {activeTab === 'alunos' && (
          <table className="w-full border-collapse text-left min-w-[3300px]">
            <thead className="sticky top-0 z-20">
              {renderLetterRow(9 + ALUNOS_IDADE_COLUNAS.length * 2)}
              <tr>
                <th rowSpan={2} className={TD_ROW_NUM}>1</th>
                <th rowSpan={2} className={`${TH_HDR} sticky left-[40px] z-20 min-w-[210px]`}>Escola</th>
                <th rowSpan={2} className={`${TH_HDR} min-w-[165px]`}>Subsistema / Categoria</th>
                <th rowSpan={2} className={`${TH_HDR} min-w-[78px]`}>Natureza</th>
                <th rowSpan={2} className={`${TH_HDR} min-w-[78px]`}>Classe</th>
                <th colSpan={3} className={`${TH_HDR} text-center`}>Escola</th>
                <th colSpan={2} className={`${TH_HDR} text-center`}>Na Classe</th>
                {ALUNOS_IDADE_COLUNAS.map(col => (
                  <th key={col.key} colSpan={2} title={col.title} className={`${TH_HDR} text-center`}>
                    {col.short}
                  </th>
                ))}
              </tr>
              <tr>
                <th className={TH_SUB}>Decl.</th>
                <th className={TH_SUB}>Cad.</th>
                <th className={TH_SUB}>Pend.</th>
                <th className={TH_SUB}>MF</th>
                <th className={TH_SUB}>F</th>
                {ALUNOS_IDADE_COLUNAS.map(col => (
                  <React.Fragment key={`${col.key}-sub`}>
                    <th className={TH_SUB}>MF</th>
                    <th className={TH_SUB}>F</th>
                  </React.Fragment>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredAlunos.length === 0 ? (
                <tr>
                  <td className={TD_ROW_NUM}>3</td>
                  <td colSpan={9 + ALUNOS_IDADE_COLUNAS.length * 2} className="p-8 text-center text-[#6E6E73] text-xs border border-[#E8E8ED]">
                    Sem registos para os filtros seleccionados.
                  </td>
                </tr>
              ) : (
                filteredAlunos.map((row, idx) => {
                  const rowNum = idx + 3;
                  const decl = row.quotaDeclarada ?? row.total.mf;
                  const cad = row.cadastradosEscola ?? row.total.mf;
                  const pend = row.pendentesEscola ?? Math.max(0, decl - cad);
                  return (
                    <tr key={idx} className="bg-white hover:bg-[#F3F5F8]/55">
                      <td className={TD_ROW_NUM}>{rowNum}</td>
                      <td className={`${TD_TEXT} font-medium sticky left-[40px] z-10 bg-white`} onClick={() => selectCell(0, rowNum, row.escola || 'Rede Municipal')}>
                        {row.escola || 'Rede Municipal'}
                      </td>
                      <td className={TD_TEXT} onClick={() => selectCell(1, rowNum, row.nivel)}>{row.nivel}</td>
                      <td className={TD_TEXT} onClick={() => selectCell(2, rowNum, row.natureza)}>{row.natureza}</td>
                      <td className={TD_TEXT} onClick={() => selectCell(3, rowNum, row.classe)}>{row.classe}</td>
                      <td className={`${TD_NUM} text-[#383B42]`} onClick={() => selectCell(4, rowNum, decl)}>{decl}</td>
                      <td className={`${TD_NUM} text-[#232529] font-medium`} onClick={() => selectCell(5, rowNum, cad)}>{cad}</td>
                      <td className={`${TD_NUM} ${pend > 0 ? 'text-[#E05A4F] font-semibold' : TD_ZERO}`} onClick={() => selectCell(6, rowNum, pend)}>{pend}</td>
                      <td className={`${TD_NUM} font-semibold text-[#232529] bg-[#F8F9FA]`} onClick={() => selectCell(7, rowNum, row.total.mf)}>{row.total.mf}</td>
                      <td className={`${TD_NUM} text-[#383B42] bg-[#F8F9FA]`} onClick={() => selectCell(8, rowNum, row.total.f)}>{row.total.f}</td>
                      {ALUNOS_IDADE_COLUNAS.map((col, cIdx) => {
                        const counts = getAlunoIdadeCount(row, col.key);
                        return (
                          <React.Fragment key={col.key}>
                            <td className={`${TD_NUM} ${counts.mf > 0 ? 'text-[#232529] font-medium' : TD_ZERO}`} onClick={() => selectCell(9 + cIdx * 2, rowNum, counts.mf)}>
                              {counts.mf}
                            </td>
                            <td className={`${TD_NUM} ${counts.f > 0 ? 'text-[#383B42]' : TD_ZERO}`} onClick={() => selectCell(10 + cIdx * 2, rowNum, counts.f)}>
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
              <tfoot className="sticky bottom-0 z-10">
                <tr>
                  <td className={TD_ROW_NUM}>Σ</td>
                  <td colSpan={7} className={`${TFOOT_CELL} sticky left-[40px] z-20 uppercase text-[11px]`}>
                    Total Geral ({filteredAlunos.length} linhas)
                  </td>
                  <td className={`${TFOOT_CELL} text-right`}>{alunosTotals.totalMf}</td>
                  <td className={`${TFOOT_CELL} text-right`}>{alunosTotals.totalF}</td>
                  {ALUNOS_IDADE_COLUNAS.map(col => (
                    <React.Fragment key={`tot-${col.key}`}>
                      <td className={`${TFOOT_CELL} text-right`}>{alunosTotals.idades[col.key]?.mf || 0}</td>
                      <td className={`${TFOOT_CELL} text-right text-[#383B42]`}>{alunosTotals.idades[col.key]?.f || 0}</td>
                    </React.Fragment>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        )}

        {/* ════ FOLHA 2: PESSOAL DOCENTE ════ */}
        {activeTab === 'docentes' && (
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-20">
              {renderLetterRow(11)}
              <tr>
                <th className={TD_ROW_NUM}>1</th>
                <th className={`${TH_HDR} sticky left-[40px] z-20 min-w-[180px]`}>Escola</th>
                <th className={TH_HDR}>Nível</th>
                <th className={TH_HDR}>Natureza</th>
                <th className={TH_HDR}>Qualificação</th>
                <th className={TH_HDR}>Formação Pedagógica</th>
                <th className={`${TH_HDR} text-right`}>MF</th>
                <th className={`${TH_HDR} text-right`}>F</th>
                <th className={`${TH_HDR} text-right`}>% F</th>
                <th className={`${TH_HDR} text-right`}>Decl.</th>
                <th className={`${TH_HDR} text-right`}>Cad.</th>
                <th className={`${TH_HDR} text-right`}>Pend.</th>
              </tr>
            </thead>
            <tbody>
              {filteredDocentes.length === 0 ? (
                <tr>
                  <td className={TD_ROW_NUM}>2</td>
                  <td colSpan={11} className="p-8 text-center text-[#6E6E73] text-xs border border-[#E8E8ED]">
                    Sem registos para os filtros seleccionados.
                  </td>
                </tr>
              ) : (
                filteredDocentes.map((row, idx) => {
                  const rowNum = idx + 2;
                  const decl = row.quotaDeclarada ?? row.total.mf;
                  const cad = row.cadastradosEscola ?? row.total.mf;
                  const pend = row.pendentesEscola ?? Math.max(0, decl - cad);
                  const pctF = row.total.mf > 0 ? `${((row.total.f / row.total.mf) * 100).toFixed(1)}%` : '0.0%';
                  return (
                    <tr key={idx} className="bg-white hover:bg-[#F3F5F8]/55">
                      <td className={TD_ROW_NUM}>{rowNum}</td>
                      <td className={`${TD_TEXT} font-medium sticky left-[40px] bg-white z-10 min-w-[180px]`} onClick={() => selectCell(0, rowNum, row.escola || 'Rede Municipal')}>{row.escola || 'Rede Municipal'}</td>
                      <td className={TD_TEXT} onClick={() => selectCell(1, rowNum, row.nivelEnsino)}>{row.nivelEnsino}</td>
                      <td className={TD_TEXT} onClick={() => selectCell(2, rowNum, row.natureza)}>{row.natureza}</td>
                      <td className={TD_TEXT} onClick={() => selectCell(3, rowNum, row.grauAcademico)}>{row.grauAcademico}</td>
                      <td className={TD_TEXT} onClick={() => selectCell(4, rowNum, row.formacaoPedagogica)}>{row.formacaoPedagogica}</td>
                      <td className={`${TD_NUM} font-semibold text-[#232529]`} onClick={() => selectCell(5, rowNum, row.total.mf)}>{row.total.mf}</td>
                      <td className={`${TD_NUM} text-[#383B42]`} onClick={() => selectCell(6, rowNum, row.total.f)}>{row.total.f}</td>
                      <td className={`${TD_NUM} text-[#6E6E73]`} onClick={() => selectCell(7, rowNum, pctF)}>{pctF}</td>
                      <td className={`${TD_NUM} text-[#383B42]`} onClick={() => selectCell(8, rowNum, decl)}>{decl}</td>
                      <td className={`${TD_NUM} text-[#232529] font-medium`} onClick={() => selectCell(9, rowNum, cad)}>{cad}</td>
                      <td className={`${TD_NUM} ${pend > 0 ? 'text-[#E05A4F] font-semibold' : TD_ZERO}`} onClick={() => selectCell(10, rowNum, pend)}>{pend}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {filteredDocentes.length > 0 && (
              <tfoot className="sticky bottom-0 z-10">
                <tr>
                  <td className={TD_ROW_NUM}>Σ</td>
                  <td colSpan={5} className={`${TFOOT_CELL} uppercase text-[11px]`}>Total</td>
                  <td className={`${TFOOT_CELL} text-right`}>{docentesTotals.mf}</td>
                  <td className={`${TFOOT_CELL} text-right`}>{docentesTotals.f}</td>
                  <td className={`${TFOOT_CELL} text-right`}>
                    {docentesTotals.mf > 0 ? `${((docentesTotals.f / docentesTotals.mf) * 100).toFixed(1)}%` : '0.0%'}
                  </td>
                  <td className={`${TFOOT_CELL} text-right`}>{report.totaisGerais.totalDocentesDeclarados ?? docentesTotals.mf}</td>
                  <td className={`${TFOOT_CELL} text-right`}>{report.totaisGerais.totalDocentes.mf}</td>
                  <td className={`${TFOOT_CELL} text-right`}>{report.totaisGerais.totalDocentesPendentes ?? 0}</td>
                </tr>
              </tfoot>
            )}
          </table>
        )}

        {/* ════ FOLHA 3: INFRAESTRUTURAS ════ */}
        {activeTab === 'infra' && (
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-20">
              {renderLetterRow(10)}
              <tr>
                <th className={TD_ROW_NUM}>1</th>
                <th className={`${TH_HDR} sticky left-[40px] z-20 min-w-[180px]`}>Escola</th>
                <th className={TH_HDR}>Natureza</th>
                <th className={`${TH_HDR} text-right`}>Unidades</th>
                <th className={`${TH_HDR} text-right`}>Salas Def.</th>
                <th className={`${TH_HDR} text-right`}>Salas Prov.</th>
                <th className={`${TH_HDR} text-right`}>Total Salas</th>
                <th className={`${TH_HDR} text-right`}>Manhã</th>
                <th className={`${TH_HDR} text-right`}>Tarde</th>
                <th className={`${TH_HDR} text-right`}>Noite</th>
                <th className={`${TH_HDR} text-right`}>Total Turmas</th>
              </tr>
            </thead>
            <tbody>
              {filteredInfra.map((row, idx) => {
                const rowNum = idx + 2;
                const totalSalas = row.salasDefinitivas + row.salasProvisorias;
                return (
                  <tr key={idx} className="bg-white hover:bg-[#F3F5F8]/55">
                    <td className={TD_ROW_NUM}>{rowNum}</td>
                    <td className={`${TD_TEXT} font-medium sticky left-[40px] bg-white z-10 min-w-[180px]`} onClick={() => selectCell(0, rowNum, row.escola || 'Rede Municipal')}>{row.escola || 'Rede Municipal'}</td>
                    <td className={TD_TEXT} onClick={() => selectCell(1, rowNum, row.natureza)}>{row.natureza}</td>
                    <td className={TD_NUM} onClick={() => selectCell(2, rowNum, row.escolasCount)}>{row.escolasCount}</td>
                    <td className={TD_NUM} onClick={() => selectCell(3, rowNum, row.salasDefinitivas)}>{row.salasDefinitivas}</td>
                    <td className={`${TD_NUM} ${row.salasProvisorias === 0 ? TD_ZERO : ''}`} onClick={() => selectCell(4, rowNum, row.salasProvisorias)}>{row.salasProvisorias}</td>
                    <td className={`${TD_NUM} font-semibold`} onClick={() => selectCell(5, rowNum, totalSalas)}>{totalSalas}</td>
                    <td className={TD_NUM} onClick={() => selectCell(6, rowNum, row.turmasManha)}>{row.turmasManha}</td>
                    <td className={TD_NUM} onClick={() => selectCell(7, rowNum, row.turmasTarde)}>{row.turmasTarde}</td>
                    <td className={`${TD_NUM} ${row.turmasNoite === 0 ? TD_ZERO : ''}`} onClick={() => selectCell(8, rowNum, row.turmasNoite)}>{row.turmasNoite}</td>
                    <td className={`${TD_NUM} font-semibold`} onClick={() => selectCell(9, rowNum, row.totalTurmas)}>{row.totalTurmas}</td>
                  </tr>
                );
              })}
            </tbody>
            {filteredInfra.length > 0 && (
              <tfoot className="sticky bottom-0 z-10">
                <tr>
                  <td className={TD_ROW_NUM}>Σ</td>
                  <td colSpan={2} className={`${TFOOT_CELL} uppercase text-[11px]`}>Total</td>
                  <td className={`${TFOOT_CELL} text-right`}>{infraTotals.unidades}</td>
                  <td className={`${TFOOT_CELL} text-right`}>{infraTotals.def}</td>
                  <td className={`${TFOOT_CELL} text-right`}>{infraTotals.prov}</td>
                  <td className={`${TFOOT_CELL} text-right`}>{infraTotals.def + infraTotals.prov}</td>
                  <td className={`${TFOOT_CELL} text-right`}>{infraTotals.manha}</td>
                  <td className={`${TFOOT_CELL} text-right`}>{infraTotals.tarde}</td>
                  <td className={`${TFOOT_CELL} text-right`}>{infraTotals.noite}</td>
                  <td className={`${TFOOT_CELL} text-right`}>{infraTotals.turmas}</td>
                </tr>
              </tfoot>
            )}
          </table>
        )}

        {/* ════ FOLHA 4: APROVEITAMENTO ════ */}
        {activeTab === 'aprov' && (
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-20">
              {renderLetterRow(13)}
              <tr>
                <th className={TD_ROW_NUM}>1</th>
                <th className={`${TH_HDR} sticky left-[40px] z-20 min-w-[180px]`}>Escola</th>
                <th className={TH_HDR}>Subsistema</th>
                <th className={TH_HDR}>Classe</th>
                <th className={TH_HDR}>Natureza</th>
                <th className={`${TH_HDR} text-right`}>Mat. MF</th>
                <th className={`${TH_HDR} text-right`}>Mat. F</th>
                <th className={`${TH_HDR} text-right`}>Aprov. MF</th>
                <th className={`${TH_HDR} text-right`}>Aprov. F</th>
                <th className={`${TH_HDR} text-right`}>Reprov. MF</th>
                <th className={`${TH_HDR} text-right`}>Reprov. F</th>
                <th className={`${TH_HDR} text-right`}>Desist. MF</th>
                <th className={`${TH_HDR} text-right`}>Desist. F</th>
                <th className={`${TH_HDR} text-center`}>Validação</th>
              </tr>
            </thead>
            <tbody>
              {filteredAproveitamento.map((row, idx) => {
                const rowNum = idx + 2;
                const isOk = row.validacao === 'Correcto';
                return (
                  <tr key={idx} className="bg-white hover:bg-[#F3F5F8]/55">
                    <td className={TD_ROW_NUM}>{rowNum}</td>
                    <td className={`${TD_TEXT} font-medium sticky left-[40px] bg-white z-10 min-w-[180px]`} onClick={() => selectCell(0, rowNum, row.escola || 'Rede Municipal')}>{row.escola || 'Rede Municipal'}</td>
                    <td className={TD_TEXT} onClick={() => selectCell(1, rowNum, row.ciclo)}>{row.ciclo}</td>
                    <td className={TD_TEXT} onClick={() => selectCell(2, rowNum, row.classe)}>{row.classe}</td>
                    <td className={TD_TEXT} onClick={() => selectCell(3, rowNum, row.natureza)}>{row.natureza}</td>
                    <td className={`${TD_NUM} font-semibold`} onClick={() => selectCell(4, rowNum, row.matriculados.mf)}>{row.matriculados.mf}</td>
                    <td className={TD_NUM} onClick={() => selectCell(5, rowNum, row.matriculados.f)}>{row.matriculados.f}</td>
                    <td className={TD_NUM} onClick={() => selectCell(6, rowNum, row.aprovados.mf)}>{row.aprovados.mf}</td>
                    <td className={TD_NUM} onClick={() => selectCell(7, rowNum, row.aprovados.f)}>{row.aprovados.f}</td>
                    <td className={TD_NUM} onClick={() => selectCell(8, rowNum, row.reprovados.mf)}>{row.reprovados.mf}</td>
                    <td className={TD_NUM} onClick={() => selectCell(9, rowNum, row.reprovados.f)}>{row.reprovados.f}</td>
                    <td className={`${TD_NUM} ${row.desistidos.mf > 0 ? 'text-[#E05A4F] font-medium' : TD_ZERO}`} onClick={() => selectCell(10, rowNum, row.desistidos.mf)}>{row.desistidos.mf}</td>
                    <td className={`${TD_NUM} ${row.desistidos.f > 0 ? 'text-[#E05A4F]' : TD_ZERO}`} onClick={() => selectCell(11, rowNum, row.desistidos.f)}>{row.desistidos.f}</td>
                    <td className={`${TD_TEXT} text-center font-semibold ${isOk ? 'text-[#232529]' : 'text-[#E05A4F]'}`} onClick={() => selectCell(12, rowNum, row.validacao)}>
                      {isOk ? 'OK' : 'Erro'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            {filteredAproveitamento.length > 0 && (
              <tfoot className="sticky bottom-0 z-10">
                <tr>
                  <td className={TD_ROW_NUM}>Σ</td>
                  <td colSpan={4} className={`${TFOOT_CELL} uppercase text-[11px]`}>Total</td>
                  <td className={`${TFOOT_CELL} text-right`}>{aprovTotals.matMf}</td>
                  <td className={`${TFOOT_CELL} text-right`}>{aprovTotals.matF}</td>
                  <td className={`${TFOOT_CELL} text-right`}>{aprovTotals.apMf}</td>
                  <td className={`${TFOOT_CELL} text-right`}>{aprovTotals.apF}</td>
                  <td className={`${TFOOT_CELL} text-right`}>{aprovTotals.repMf}</td>
                  <td className={`${TFOOT_CELL} text-right`}>{aprovTotals.repF}</td>
                  <td className={`${TFOOT_CELL} text-right`}>{aprovTotals.desMf}</td>
                  <td className={`${TFOOT_CELL} text-right`}>{aprovTotals.desF}</td>
                  <td className={`${TFOOT_CELL} text-center`}>—</td>
                </tr>
              </tfoot>
            )}
          </table>
        )}

        {/* ════ FOLHA 5: REPETENTES ════ */}
        {activeTab === 'rep' && (
          <table className="w-full border-collapse text-left min-w-[3000px]">
            <thead className="sticky top-0 z-20">
              {renderLetterRow(6 + REPETENTES_IDADE_COLUNAS.length * 2)}
              <tr>
                <th rowSpan={2} className={TD_ROW_NUM}>1</th>
                <th rowSpan={2} className={`${TH_HDR} sticky left-[40px] z-20 min-w-[200px]`}>Escola</th>
                <th rowSpan={2} className={`${TH_HDR} min-w-[165px]`}>Subsistema</th>
                <th rowSpan={2} className={`${TH_HDR} min-w-[78px]`}>Natureza</th>
                <th rowSpan={2} className={`${TH_HDR} min-w-[78px]`}>Classe</th>
                <th colSpan={2} className={`${TH_HDR} text-center`}>Total</th>
                {REPETENTES_IDADE_COLUNAS.map(col => (
                  <th key={col.key} colSpan={2} title={col.title} className={`${TH_HDR} text-center`}>
                    {col.short}
                  </th>
                ))}
              </tr>
              <tr>
                <th className={TH_SUB}>MF</th>
                <th className={TH_SUB}>F</th>
                {REPETENTES_IDADE_COLUNAS.map(col => (
                  <React.Fragment key={`${col.key}-rep-sub`}>
                    <th className={TH_SUB}>MF</th>
                    <th className={TH_SUB}>F</th>
                  </React.Fragment>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredRepetentes.length === 0 ? (
                <tr>
                  <td className={TD_ROW_NUM}>3</td>
                  <td colSpan={6 + REPETENTES_IDADE_COLUNAS.length * 2} className="p-8 text-center text-[#6E6E73] text-xs border border-[#E8E8ED]">
                    Sem registos para os filtros seleccionados.
                  </td>
                </tr>
              ) : (
                filteredRepetentes.map((row, idx) => {
                  const rowNum = idx + 3;
                  return (
                    <tr key={idx} className="bg-white hover:bg-[#F3F5F8]/55">
                      <td className={TD_ROW_NUM}>{rowNum}</td>
                      <td className={`${TD_TEXT} font-medium sticky left-[40px] z-10 bg-white`} onClick={() => selectCell(0, rowNum, row.escola || 'Rede Municipal')}>{row.escola || 'Rede Municipal'}</td>
                      <td className={TD_TEXT} onClick={() => selectCell(1, rowNum, row.nivel)}>{row.nivel}</td>
                      <td className={TD_TEXT} onClick={() => selectCell(2, rowNum, row.natureza)}>{row.natureza}</td>
                      <td className={TD_TEXT} onClick={() => selectCell(3, rowNum, row.classe)}>{row.classe}</td>
                      <td className={`${TD_NUM} font-semibold bg-[#F8F9FA]`} onClick={() => selectCell(4, rowNum, row.total.mf)}>{row.total.mf}</td>
                      <td className={`${TD_NUM} bg-[#F8F9FA]`} onClick={() => selectCell(5, rowNum, row.total.f)}>{row.total.f}</td>
                      {REPETENTES_IDADE_COLUNAS.map((col, cIdx) => {
                        const counts = getRepetenteIdadeCount(row, col.key);
                        return (
                          <React.Fragment key={col.key}>
                            <td className={`${TD_NUM} ${counts.mf > 0 ? 'font-medium text-[#232529]' : TD_ZERO}`} onClick={() => selectCell(6 + cIdx * 2, rowNum, counts.mf)}>
                              {counts.mf}
                            </td>
                            <td className={`${TD_NUM} ${counts.f > 0 ? 'text-[#383B42]' : TD_ZERO}`} onClick={() => selectCell(7 + cIdx * 2, rowNum, counts.f)}>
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
            {filteredRepetentes.length > 0 && (
              <tfoot className="sticky bottom-0 z-10">
                <tr>
                  <td className={TD_ROW_NUM}>Σ</td>
                  <td colSpan={4} className={`${TFOOT_CELL} sticky left-[40px] z-20 uppercase text-[11px]`}>Total Repetentes</td>
                  <td className={`${TFOOT_CELL} text-right`}>{repetentesTotals.totalMf}</td>
                  <td className={`${TFOOT_CELL} text-right`}>{repetentesTotals.totalF}</td>
                  {REPETENTES_IDADE_COLUNAS.map(col => (
                    <React.Fragment key={`tot-rep-${col.key}`}>
                      <td className={`${TFOOT_CELL} text-right`}>{repetentesTotals.idades[col.key]?.mf || 0}</td>
                      <td className={`${TFOOT_CELL} text-right text-[#383B42]`}>{repetentesTotals.idades[col.key]?.f || 0}</td>
                    </React.Fragment>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        )}

        {/* ════ FOLHA 6: NEE ════ */}
        {activeTab === 'nee' && (
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-20">
              {renderLetterRow(8)}
              <tr>
                <th className={TD_ROW_NUM}>1</th>
                <th className={`${TH_HDR} sticky left-[40px] z-20 min-w-[180px]`}>Escola</th>
                <th className={TH_HDR}>Categoria</th>
                <th className={TH_HDR}>Tipo / Subtipo</th>
                <th className={TH_HDR}>Nível</th>
                <th className={TH_HDR}>Natureza</th>
                <th className={`${TH_HDR} text-right`}>MF</th>
                <th className={`${TH_HDR} text-right`}>F</th>
                <th className={`${TH_HDR} text-right`}>% F</th>
              </tr>
            </thead>
            <tbody>
              {filteredNee.map((row, idx) => {
                const rowNum = idx + 2;
                const catTutela = row.tipoDeficiencia.includes('Visual')
                  ? '1. Visual'
                  : row.tipoDeficiencia.includes('Audit')
                  ? '2. Auditiva'
                  : row.tipoDeficiencia.includes('Físic') || row.tipoDeficiencia.includes('Motor')
                  ? '3. Motora'
                  : '4. Outras';
                const pctF = row.total.mf > 0 ? `${((row.total.f / row.total.mf) * 100).toFixed(1)}%` : '0.0%';
                return (
                  <tr key={idx} className="bg-white hover:bg-[#F3F5F8]/55">
                    <td className={TD_ROW_NUM}>{rowNum}</td>
                    <td className={`${TD_TEXT} font-medium sticky left-[40px] bg-white z-10 min-w-[180px]`} onClick={() => selectCell(0, rowNum, row.escola || 'Rede Municipal')}>{row.escola || 'Rede Municipal'}</td>
                    <td className={TD_TEXT} onClick={() => selectCell(1, rowNum, catTutela)}>{catTutela}</td>
                    <td className={TD_TEXT} onClick={() => selectCell(2, rowNum, row.tipoDeficiencia)}>{row.tipoDeficiencia}</td>
                    <td className={TD_TEXT} onClick={() => selectCell(3, rowNum, row.nivel)}>{row.nivel}</td>
                    <td className={TD_TEXT} onClick={() => selectCell(4, rowNum, row.natureza)}>{row.natureza}</td>
                    <td className={`${TD_NUM} font-semibold`} onClick={() => selectCell(5, rowNum, row.total.mf)}>{row.total.mf}</td>
                    <td className={TD_NUM} onClick={() => selectCell(6, rowNum, row.total.f)}>{row.total.f}</td>
                    <td className={`${TD_NUM} text-[#6E6E73]`} onClick={() => selectCell(7, rowNum, pctF)}>{pctF}</td>
                  </tr>
                );
              })}
            </tbody>
            {filteredNee.length > 0 && (
              <tfoot className="sticky bottom-0 z-10">
                <tr>
                  <td className={TD_ROW_NUM}>Σ</td>
                  <td colSpan={5} className={`${TFOOT_CELL} uppercase text-[11px]`}>Total</td>
                  <td className={`${TFOOT_CELL} text-right`}>{neeTotals.mf}</td>
                  <td className={`${TFOOT_CELL} text-right`}>{neeTotals.f}</td>
                  <td className={`${TFOOT_CELL} text-right`}>
                    {neeTotals.mf > 0 ? `${((neeTotals.f / neeTotals.mf) * 100).toFixed(1)}%` : '0.0%'}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        )}

        {/* ════ FOLHA 7: PESSOAL NÃO DOCENTE ════ */}
        {activeTab === 'naodoc' && (
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-20">
              {renderLetterRow(5)}
              <tr>
                <th className={TD_ROW_NUM}>1</th>
                <th className={`${TH_HDR} sticky left-[40px] z-20 min-w-[180px]`}>Escola</th>
                <th className={TH_HDR}>Categoria Funcional</th>
                <th className={TH_HDR}>Natureza</th>
                <th className={`${TH_HDR} text-right`}>MF</th>
                <th className={`${TH_HDR} text-right`}>F</th>
              </tr>
            </thead>
            <tbody>
              {filteredNaoDocentes.map((row, idx) => {
                const rowNum = idx + 2;
                return (
                  <tr key={idx} className="bg-white hover:bg-[#F3F5F8]/55">
                    <td className={TD_ROW_NUM}>{rowNum}</td>
                    <td className={`${TD_TEXT} font-medium sticky left-[40px] bg-white z-10 min-w-[180px]`} onClick={() => selectCell(0, rowNum, row.escola || 'Rede Municipal')}>{row.escola || 'Rede Municipal'}</td>
                    <td className={TD_TEXT} onClick={() => selectCell(1, rowNum, row.categoria)}>{row.categoria}</td>
                    <td className={TD_TEXT} onClick={() => selectCell(2, rowNum, row.natureza)}>{row.natureza}</td>
                    <td className={`${TD_NUM} font-semibold`} onClick={() => selectCell(3, rowNum, row.total.mf)}>{row.total.mf}</td>
                    <td className={TD_NUM} onClick={() => selectCell(4, rowNum, row.total.f)}>{row.total.f}</td>
                  </tr>
                );
              })}
            </tbody>
            {filteredNaoDocentes.length > 0 && (
              <tfoot className="sticky bottom-0 z-10">
                <tr>
                  <td className={TD_ROW_NUM}>Σ</td>
                  <td colSpan={3} className={`${TFOOT_CELL} uppercase text-[11px]`}>Total</td>
                  <td className={`${TFOOT_CELL} text-right`}>{naoDocTotals.mf}</td>
                  <td className={`${TFOOT_CELL} text-right`}>{naoDocTotals.f}</td>
                </tr>
              </tfoot>
            )}
          </table>
        )}

        {/* ════ FOLHA 8: VAGAS APROVADAS ════ */}
        {activeTab === 'vagas' && (
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-20">
              {renderLetterRow(Math.max(1, Object.keys(vagasAprovadasRows[0] || {}).length))}
              <tr>
                <th className={TD_ROW_NUM}>1</th>
                {Object.keys(vagasAprovadasRows[0] || {}).map((col, idx) => (
                  <th
                    key={col}
                    className={`${TH_HDR} ${idx === 0 ? 'sticky left-[40px] z-20 min-w-[180px]' : ''}`}
                  >
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredVagas.length === 0 ? (
                <tr>
                  <td className={TD_ROW_NUM}>2</td>
                  <td colSpan={Math.max(1, Object.keys(vagasAprovadasRows[0] || {}).length)} className="p-8 text-center text-[#6E6E73] text-xs border border-[#E8E8ED]">
                    Sem vagas aprovadas para os filtros seleccionados.
                  </td>
                </tr>
              ) : (
                filteredVagas.map((row, idx) => {
                  const rowNum = idx + 2;
                  return (
                    <tr key={idx} className="bg-white hover:bg-[#F3F5F8]/55">
                      <td className={TD_ROW_NUM}>{rowNum}</td>
                      {Object.entries(row).map(([k, val], cIdx) => (
                        <td
                          key={k}
                          className={`${TD_TEXT} ${cIdx === 0 ? 'sticky left-[40px] bg-white z-10 min-w-[180px] font-medium' : k === 'ESCOLA / UNIDADE' ? 'font-medium' : ''}`}
                          onClick={() => selectCell(cIdx, rowNum, String(val ?? ''))}
                        >
                          {String(val ?? '')}
                        </td>
                      ))}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        )}

        {/* ════ FOLHA 9: CONSOLIDADO ════ */}
        {activeTab === 'consol' && (
          <div className="space-y-4">
            {filteredEscolasConsolidadas.length > 0 && (
              <table className="w-full border-collapse text-left">
                <thead className="sticky top-0 z-20">
                  {renderLetterRow(14)}
                  <tr>
                    <th className={TD_ROW_NUM}>1</th>
                    <th className={`${TH_HDR} sticky left-[40px] z-20 min-w-[180px]`}>Escola</th>
                    <th className={TH_HDR}>Categoria</th>
                    <th className={TH_HDR}>Natureza</th>
                    <th className={`${TH_HDR} text-right`}>Al. Decl.</th>
                    <th className={`${TH_HDR} text-right`}>Al. Cad.</th>
                    <th className={`${TH_HDR} text-right`}>Al. Pend.</th>
                    <th className={`${TH_HDR} text-right`}>Doc. Decl.</th>
                    <th className={`${TH_HDR} text-right`}>Doc. Cad.</th>
                    <th className={`${TH_HDR} text-right`}>Doc. Pend.</th>
                    <th className={`${TH_HDR} text-right`}>Mat. MF</th>
                    <th className={`${TH_HDR} text-right`}>Mat. F</th>
                    <th className={`${TH_HDR} text-right`}>Aprov.</th>
                    <th className={`${TH_HDR} text-right`}>Reprov.</th>
                    <th className={`${TH_HDR} text-right`}>Desist.</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredEscolasConsolidadas.map((ec, idx) => {
                    const rowNum = idx + 2;
                    const alDecl = ec.alunosDeclarados ?? ec.matriculados.mf;
                    const alCad = ec.alunosCadastrados ?? ec.matriculados.mf;
                    const alPend = ec.alunosPendentes ?? Math.max(0, alDecl - alCad);
                    const docDecl = ec.docentesDeclarados ?? 0;
                    const docCad = ec.docentesCadastrados ?? 0;
                    const docPend = ec.docentesPendentes ?? Math.max(0, docDecl - docCad);
                    return (
                      <tr key={idx} className="bg-white hover:bg-[#F3F5F8]/55">
                        <td className={TD_ROW_NUM}>{rowNum}</td>
                        <td className={`${TD_TEXT} font-medium sticky left-[40px] bg-white z-10 min-w-[180px]`} onClick={() => selectCell(0, rowNum, ec.escola)}>{ec.escola}</td>
                        <td className={TD_TEXT} onClick={() => selectCell(1, rowNum, ec.categoria)}>{ec.categoria}</td>
                        <td className={TD_TEXT} onClick={() => selectCell(2, rowNum, ec.natureza)}>{ec.natureza}</td>
                        <td className={TD_NUM} onClick={() => selectCell(3, rowNum, alDecl)}>{alDecl}</td>
                        <td className={`${TD_NUM} font-medium`} onClick={() => selectCell(4, rowNum, alCad)}>{alCad}</td>
                        <td className={`${TD_NUM} ${alPend > 0 ? 'text-[#E05A4F] font-semibold' : TD_ZERO}`} onClick={() => selectCell(5, rowNum, alPend)}>{alPend}</td>
                        <td className={TD_NUM} onClick={() => selectCell(6, rowNum, docDecl)}>{docDecl}</td>
                        <td className={`${TD_NUM} font-medium`} onClick={() => selectCell(7, rowNum, docCad)}>{docCad}</td>
                        <td className={`${TD_NUM} ${docPend > 0 ? 'text-[#E05A4F] font-semibold' : TD_ZERO}`} onClick={() => selectCell(8, rowNum, docPend)}>{docPend}</td>
                        <td className={`${TD_NUM} font-semibold`} onClick={() => selectCell(9, rowNum, ec.matriculados.mf)}>{ec.matriculados.mf}</td>
                        <td className={TD_NUM} onClick={() => selectCell(10, rowNum, ec.matriculados.f)}>{ec.matriculados.f}</td>
                        <td className={TD_NUM} onClick={() => selectCell(11, rowNum, ec.aprovados.mf)}>{ec.aprovados.mf}</td>
                        <td className={TD_NUM} onClick={() => selectCell(12, rowNum, ec.reprovados.mf)}>{ec.reprovados.mf}</td>
                        <td className={`${TD_NUM} ${ec.desistidos.mf > 0 ? 'text-[#E05A4F]' : TD_ZERO}`} onClick={() => selectCell(13, rowNum, ec.desistidos.mf)}>{ec.desistidos.mf}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            <table className="w-full border-collapse text-left">
              <thead>
                {renderLetterRow(10, false)}
                <tr>
                  <th className={TD_ROW_NUM}>#</th>
                  <th className={TH_HDR}>Subsistema / Nível</th>
                  <th className={TH_HDR}>Abrangência</th>
                  <th className={TH_HDR}>Natureza</th>
                  <th className={`${TH_HDR} text-right`}>Alunos MF</th>
                  <th className={`${TH_HDR} text-right`}>Alunos F</th>
                  <th className={`${TH_HDR} text-right`}>% F</th>
                  <th className={`${TH_HDR} text-right`}>Aprov.</th>
                  <th className={`${TH_HDR} text-right`}>Reprov.</th>
                  <th className={`${TH_HDR} text-right`}>Desist.</th>
                  <th className={TH_HDR}>Estado</th>
                </tr>
              </thead>
              <tbody>
                {filteredConsolidado.map((row, idx) => {
                  const isTotal = row['SUBSISTEMA / NÍVEL DE ENSINO']?.includes('TOTAL GERAL');
                  const rowNum = idx + 2;
                  return (
                    <tr key={idx} className={isTotal ? 'bg-[#F3F5F8] font-semibold' : 'bg-white hover:bg-[#F3F5F8]/55'}>
                      <td className={TD_ROW_NUM}>{isTotal ? 'Σ' : rowNum}</td>
                      <td className={`${TD_TEXT} ${isTotal ? 'font-bold border-t-2 border-t-[#232529]/25' : 'font-medium'}`}>{row['SUBSISTEMA / NÍVEL DE ENSINO']}</td>
                      <td className={`${TD_TEXT} ${isTotal ? 'border-t-2 border-t-[#232529]/25' : ''}`}>{row['DETALHE / ABRANGÊNCIA']}</td>
                      <td className={`${TD_TEXT} ${isTotal ? 'border-t-2 border-t-[#232529]/25' : ''}`}>{row['NATUREZA']}</td>
                      <td className={`${TD_NUM} font-semibold ${isTotal ? 'border-t-2 border-t-[#232529]/25' : ''}`}>{row['ALUNOS MATRICULADOS (MF)']}</td>
                      <td className={`${TD_NUM} ${isTotal ? 'border-t-2 border-t-[#232529]/25' : ''}`}>{row['ALUNOS MATRICULADOS (F)']}</td>
                      <td className={`${TD_NUM} text-[#6E6E73] ${isTotal ? 'border-t-2 border-t-[#232529]/25' : ''}`}>{row['% FEMININA']}</td>
                      <td className={`${TD_NUM} ${isTotal ? 'border-t-2 border-t-[#232529]/25' : ''}`}>{row['APROVADOS (MF)']}</td>
                      <td className={`${TD_NUM} ${isTotal ? 'border-t-2 border-t-[#232529]/25' : ''}`}>{row['REPROVADOS (MF)']}</td>
                      <td className={`${TD_NUM} ${isTotal ? 'border-t-2 border-t-[#232529]/25' : ''}`}>{row['DESISTIDOS (MF)']}</td>
                      <td className={`${TD_TEXT} text-[11px] text-[#6E6E73] ${isTotal ? 'border-t-2 border-t-[#232529]/25' : ''}`}>{row['STATUS / OBSERVAÇÃO']}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </main>

      {/* ── BOTTOM EXCEL SHEET TAB BAR ── */}
      <footer className="no-print print:hidden bg-[#F8F9FA] border-t border-[#E8E8ED] px-2 h-10 max-md:h-auto max-md:min-h-[44px] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-stretch h-full overflow-x-auto scrollbar-thin min-w-0">
          {SHEET_TABS.map(tab => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setActiveTab(tab.id);
                  setSelectedCell(null);
                }}
                className={`px-3 max-md:min-h-[44px] text-[11px] max-md:text-[12px] whitespace-nowrap cursor-pointer border-0 border-r border-[#E8E8ED] transition-colors flex items-center ${
                  isActive
                    ? 'bg-white text-[#232529] font-semibold border-b-2 border-b-[#E05A4F]'
                    : 'bg-transparent text-[#6E6E73] hover:bg-[#F3F5F8] hover:text-[#232529] font-medium'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="hidden md:flex items-center gap-3 pr-2 text-[11px] text-[#6E6E73] tabular-nums shrink-0 font-mono">
          <span>{activeRowCount} {activeRowCount === 1 ? 'linha' : 'linhas'}</span>
          <span className="text-[#E8E8ED]">|</span>
          <span>{ACADEMIC_YEAR_CURRENT}</span>
        </div>
      </footer>
    </>
  );

  if (isMobile) {
    return (
      <NativeBottomSheet
        id="sige-official-print-root"
        isOpen={isOpen}
        onClose={onClose}
        printClean
        zIndexClass="z-[100]"
        title={`OALE / SIGE ${ACADEMIC_YEAR_CURRENT}`}
        subtitle={officialExcelFileName}
        headerRight={
          <ActionProgressButton
            type="button"
            variant="primary"
            size="sm"
            actionKey="sige-viewer-export-mobile"
            onClick={handleExportExcel}
            busy={isExportingExcel}
            label=".xlsx"
            busyLabel="..."
            icon={<SigreIcon name="download" size={15} />}
            className="min-h-[44px]"
          />
        }
        bodyClassName="flex-1 flex flex-col min-h-0 overflow-hidden p-0"
      >
        {workbookBody}
      </NativeBottomSheet>
    );
  }

  const modalNode = (
    <div
      data-modal-shell="true"
      data-no-sheet="true"
      role="dialog"
      aria-modal="true"
      aria-label="Visualizador Oficial SIGE"
      style={{ zIndex: desktopStackZ }}
      className="fixed inset-0 z-[100] flex flex-col bg-[#F2F2F7] text-[#232529] print:static print:bg-white"
      id="sige-official-print-root"
    >
      {/* ── TOP RIBBON BAR (MINIMAL EXCEL WORKBOOK HEADER) ── */}
      <header className="no-print print:hidden bg-white border-b border-[#E8E8ED] px-3 sm:px-5 h-13 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-[10px] bg-[#F2F2F7] text-[#232529] flex items-center justify-center shrink-0">
            <SigreIcon name="table_chart" size={18} />
          </span>
          <div className="min-w-0">
            <h1 className="text-sm font-semibold tracking-[-0.015em] text-[#232529] leading-tight truncate m-0">
              OALE / SIGE {ACADEMIC_YEAR_CURRENT}
            </h1>
            <p className="text-[11px] text-[#6E6E73] leading-tight truncate m-0 font-mono">
              {officialExcelFileName}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <ActionProgressButton
            type="button"
            variant="secondary"
            size="sm"
            actionKey="sige-viewer-export-html"
            onClick={handleExportHtml}
            busy={isExportingHtml}
            label=".html"
            busyLabel="..."
            icon={<SigreIcon name="language" size={15} />}
            className="max-md:min-h-[44px]"
          />

          <ActionProgressButton
            type="button"
            variant="primary"
            size="sm"
            actionKey="sige-viewer-export-desktop"
            onClick={handleExportExcel}
            busy={isExportingExcel}
            label="Exportar .xlsx"
            busyLabel="A exportar..."
            icon={<SigreIcon name="download" size={15} />}
            className="max-md:min-h-[44px]"
          />

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 max-md:w-11 max-md:h-11 bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED] rounded-full flex items-center justify-center transition-colors cursor-pointer border-0"
            title="Fechar"
            aria-label="Fechar"
          >
            <SigreIcon name="close" size={17} />
          </button>
        </div>
      </header>

      {workbookBody}
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
};
