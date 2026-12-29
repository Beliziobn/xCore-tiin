import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  Download,
  FileText,
  FolderOpen,
  Globe,
  Link2,
  Loader2,
  Maximize2,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  InideEducationCycle,
  InideExternalSearchResult,
  InideMaterialItem,
  InideMaterialKind,
} from '../../types';
import {
  INIDE_EDUCATION_CYCLES,
  INIDE_KIND_META,
  cleanMaterialTitle,
  getInideCycleOrder,
  getInideGradeOrder,
  inferCycleFromGrade,
  inferKindFromTitle,
  inferSubjectFromTitle,
  mergeCatalogAndMaterials,
  normalizeGradeLevel,
  normalizeInideText,
} from '../../data/inideOfficialCatalog';
import { PdfCanvasReader, downloadPdfFileSafely } from './PdfCanvasReader';

export interface InideMaterialsPanelProps {
  materials: InideMaterialItem[];
  canSupply: boolean;
  viewerRole: 'admin' | 'diretor' | 'professor';
  schoolName?: string;
  authFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onRefreshMaterials: () => Promise<void> | void;
  onDeleteMaterial: (id: string) => Promise<{ ok: boolean; error?: string }>;
  isLoading?: boolean;
}

const MaterialFolderCard: React.FC<{
  title: string;
  subtitle: string;
  meta: string;
  frontColor: string;
  backColor: string;
  sheetTint: string;
  badgeCount?: number;
  onClick: () => void;
}> = ({ title, subtitle, meta, frontColor, backColor, sheetTint, badgeCount, onClick }) => (
  <button type="button" onClick={onClick} className="sigre-folder-card p-5 sm:p-6 text-left">
    <div className="flex items-start justify-between gap-3 mb-4">
      <div className="w-[82px] h-[66px] shrink-0">
        <svg viewBox="0 0 96 76" className="w-full h-full sigre-folder-svg" aria-hidden="true">
          {/* Pasta traseira */}
          <path
            d="M4 18C4 13.58 7.58 10 12 10H34L42 19H84C88.42 19 92 22.58 92 27V62C92 66.42 88.42 70 84 70H12C7.58 70 4 66.42 4 62V18Z"
            fill={backColor}
          />
          {/* Folhas internas que sobem no hover */}
          <rect
            className="sigre-folder-sheet-2"
            x="16"
            y="14"
            width="62"
            height="42"
            rx="5"
            fill="#FFFFFF"
            stroke="rgba(35,37,41,0.08)"
            strokeWidth="1.2"
          />
          <rect
            className="sigre-folder-sheet-1"
            x="12"
            y="19"
            width="68"
            height="42"
            rx="5"
            fill={sheetTint}
            stroke="rgba(35,37,41,0.08)"
            strokeWidth="1.2"
          />
          {/* Linhas sutis simulando texto */}
          <g className="sigre-folder-sheet-1" opacity="0.55">
            <line x1="20" y1="29" x2="54" y2="29" stroke={backColor} strokeWidth="2.5" strokeLinecap="round" />
            <line x1="20" y1="36" x2="68" y2="36" stroke="#6E6E73" strokeWidth="1.8" strokeLinecap="round" />
          </g>
          {/* Aba frontal */}
          <path
            className="sigre-folder-flap"
            d="M4 29C4 25.13 7.13 22 11 22H85C88.87 22 92 25.13 92 29V62C92 66.42 88.42 70 84 70H12C7.58 70 4 66.42 4 62V29Z"
            fill={frontColor}
          />
          <path
            className="sigre-folder-flap"
            d="M11 22H85C88.87 22 92 25.13 92 29V32H4V29C4 25.13 7.13 22 11 22Z"
            fill="rgba(255,255,255,0.16)"
          />
        </svg>
      </div>
      {typeof badgeCount === 'number' && (
        <span className="px-2.5 py-1 rounded-full bg-[#F2F2F7] text-[#232529] text-xs font-semibold tabular-nums shrink-0">
          {badgeCount}
        </span>
      )}
    </div>

    <h3 className="text-base sm:text-lg font-bold text-[#232529] leading-snug mb-1">{title}</h3>
    <p className="text-xs sm:text-sm text-[#6E6E73] leading-relaxed line-clamp-2 mb-3">{subtitle}</p>
    <div className="mt-auto pt-3 border-t border-black/[0.05] text-xs font-medium text-[#6E6E73]">
      {meta}
    </div>
  </button>
);

const CoverThumb: React.FC<{
  item: InideMaterialItem;
}> = ({ item }) => {
  const [failed, setFailed] = useState(false);
  const meta = INIDE_KIND_META[item.kind];

  if (item.coverUrl && !failed) {
    return (
      <img
        src={item.coverUrl}
        alt={cleanMaterialTitle(item.title)}
        onError={() => setFailed(true)}
        className="w-14 h-20 rounded-xl object-cover shrink-0 bg-[#F2F2F7] border border-black/[0.06]"
        loading="lazy"
      />
    );
  }

  return (
    <div
      className="w-14 h-20 rounded-xl shrink-0 flex flex-col items-center justify-center border border-black/[0.05]"
      style={{ backgroundColor: meta.sheetTint, color: meta.accentColor }}
    >
      <BookOpen className="w-6 h-6 mb-1" />
      <span className="text-[9px] font-bold uppercase tracking-wide">PDF</span>
    </div>
  );
};

const HoldToDeleteButton: React.FC<{
  onConfirm: () => Promise<void>;
  disabled?: boolean;
}> = ({ onConfirm, disabled }) => {
  const [holding, setHolding] = useState(false);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const timerRef = useRef<number | null>(null);
  const startRef = useRef<number>(0);

  const stopHold = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setHolding(false);
    setProgress(0);
  };

  const startHold = () => {
    if (disabled || busy) return;
    setHolding(true);
    startRef.current = Date.now();
    timerRef.current = window.setInterval(() => {
      const elapsed = Date.now() - startRef.current;
      const pct = Math.min(100, (elapsed / 950) * 100);
      setProgress(pct);
      if (pct >= 100) {
        stopHold();
        setBusy(true);
        void onConfirm().finally(() => setBusy(false));
      }
    }, 30);
  };

  useEffect(() => stopHold, []);

  return (
    <button
      type="button"
      disabled={disabled || busy}
      onMouseDown={startHold}
      onMouseUp={stopHold}
      onMouseLeave={stopHold}
      onTouchStart={startHold}
      onTouchEnd={stopHold}
      onTouchCancel={stopHold}
      className="relative overflow-hidden inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-red-50 text-red-700 hover:bg-red-100 text-xs font-semibold transition-colors cursor-pointer select-none disabled:opacity-50"
      title="Mantenha pressionado para remover este documento"
    >
      <span
        className="absolute inset-y-0 left-0 bg-red-600/20 transition-[width] duration-75 pointer-events-none"
        style={{ width: `${progress}%` }}
      />
      {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin relative z-10" /> : <Trash2 className="w-3.5 h-3.5 relative z-10" />}
      <span className="relative z-10">{holding ? 'A confirmar...' : 'Segurar p/ remover'}</span>
    </button>
  );
};

export const InideMaterialsPanel: React.FC<InideMaterialsPanelProps> = ({
  materials,
  canSupply,
  viewerRole,
  schoolName,
  authFetch,
  onRefreshMaterials,
  onDeleteMaterial,
  isLoading = false,
}) => {
  const mergedMaterials = useMemo(() => mergeCatalogAndMaterials(materials), [materials]);

  // Navegação em 4 níveis:
  // 1: selectedKind === null
  // 2: selectedKind !== null && selectedGrade === null
  // 3: selectedKind !== null && selectedGrade !== null && selectedMaterial === null
  // 4: selectedMaterial !== null
  const [selectedKind, setSelectedKind] = useState<InideMaterialKind | null>(null);
  const [selectedCycle, setSelectedCycle] = useState<InideEducationCycle | null>(null);
  const [selectedGrade, setSelectedGrade] = useState<string | null>(null);
  const [selectedMaterialId, setSelectedMaterialId] = useState<string | null>(null);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [readerFullscreen, setReaderFullscreen] = useState(false);

  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Modal de Fornecimento (3 separadores)
  const [supplyOpen, setSupplyOpen] = useState(false);
  const [supplyTab, setSupplyTab] = useState<'search' | 'url' | 'upload'>('upload');
  const [submitting, setSubmitting] = useState(false);

  const [formTitle, setFormTitle] = useState('');
  const [formKind, setFormKind] = useState<InideMaterialKind>('programa');
  const [formSubject, setFormSubject] = useState('Matemática');
  const [formGrade, setFormGrade] = useState('1.ª Classe');
  const [formCycle, setFormCycle] = useState<InideEducationCycle>('Ensino Primário');
  const [formYear, setFormYear] = useState(String(new Date().getFullYear()));
  const [formCode, setFormCode] = useState('INIDE / MED');
  const [formUrl, setFormUrl] = useState('');
  const [formCoverUrl, setFormCoverUrl] = useState('');
  const [formScope, setFormScope] = useState<'rede' | 'escola'>(viewerRole === 'diretor' ? 'escola' : 'rede');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const [extQuery, setExtQuery] = useState('');
  const [extLoading, setExtLoading] = useState(false);
  const [extResults, setExtResults] = useState<InideExternalSearchResult[]>([]);
  const [extSearched, setExtSearched] = useState(false);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 4500);
    return () => window.clearTimeout(t);
  }, [notice]);

  const selectedMaterial = useMemo(
    () => (selectedMaterialId ? mergedMaterials.find((m) => m.id === selectedMaterialId) || null : null),
    [mergedMaterials, selectedMaterialId]
  );

  // Pesquisa global instantânea (ignora pastas, normaliza acentos e maiúsculas)
  const searchGroups = useMemo(() => {
    const q = normalizeInideText(searchQuery);
    if (!q) return [];
    const matched = mergedMaterials.filter((item) => {
      const hay = normalizeInideText(
        `${item.title} ${item.subjectArea} ${item.gradeLevel} ${item.educationCycle} ${INIDE_KIND_META[item.kind].label} ${item.inideCode}`
      );
      return hay.includes(q);
    });
    const byGrade = new Map<string, InideMaterialItem[]>();
    for (const m of matched) {
      const key = `${m.educationCycle} — ${m.gradeLevel}`;
      const list = byGrade.get(key) || [];
      list.push(m);
      byGrade.set(key, list);
    }
    return Array.from(byGrade.entries()).sort((a, b) => {
      const ma = a[1][0];
      const mb = b[1][0];
      const c = getInideCycleOrder(ma.educationCycle) - getInideCycleOrder(mb.educationCycle);
      if (c !== 0) return c;
      return getInideGradeOrder(ma.gradeLevel) - getInideGradeOrder(mb.gradeLevel);
    });
  }, [mergedMaterials, searchQuery]);

  // Nível 1: estatísticas por tipo
  const kindSummaries = useMemo(() => {
    return (['programa', 'manual', 'guia_metodologico'] as InideMaterialKind[]).map((kind) => {
      const items = mergedMaterials.filter((m) => m.kind === kind);
      const cycles = new Set(items.map((m) => m.educationCycle));
      const classes = new Set(items.map((m) => `${m.educationCycle}:${m.gradeLevel}`));
      const withPdf = items.filter((m) => Boolean(m.attachmentDataUrl || m.externalSourceUrl)).length;
      return {
        kind,
        meta: INIDE_KIND_META[kind],
        total: items.length,
        withPdf,
        cyclesCount: cycles.size,
        classesCount: classes.size,
      };
    });
  }, [mergedMaterials]);

  // Nível 2: pastas por classe agrupadas por ciclo educativo
  const cycleGroupsForKind = useMemo(() => {
    if (!selectedKind) return [];
    const items = mergedMaterials.filter((m) => m.kind === selectedKind);
    const byCycle = new Map<InideEducationCycle, Map<string, InideMaterialItem[]>>();

    for (const item of items) {
      let gradeMap = byCycle.get(item.educationCycle);
      if (!gradeMap) {
        gradeMap = new Map();
        byCycle.set(item.educationCycle, gradeMap);
      }
      const list = gradeMap.get(item.gradeLevel) || [];
      list.push(item);
      gradeMap.set(item.gradeLevel, list);
    }

    return INIDE_EDUCATION_CYCLES.filter((c) => byCycle.has(c)).map((cycle) => {
      const gMap = byCycle.get(cycle)!;
      const grades = Array.from(gMap.entries())
        .sort((a, b) => getInideGradeOrder(a[0]) - getInideGradeOrder(b[0]))
        .map(([grade, docs]) => ({
          grade,
          count: docs.length,
          readyCount: docs.filter((d) => Boolean(d.attachmentDataUrl || d.externalSourceUrl)).length,
        }));
      return { cycle, grades };
    });
  }, [mergedMaterials, selectedKind]);

  // Nível 3: disciplinas da classe seleccionada
  const classItems = useMemo(() => {
    if (!selectedKind || !selectedGrade) return [];
    return mergedMaterials
      .filter(
        (m) =>
          m.kind === selectedKind &&
          normalizeGradeLevel(m.gradeLevel) === normalizeGradeLevel(selectedGrade) &&
          (!selectedCycle || m.educationCycle === selectedCycle)
      )
      .sort((a, b) => cleanMaterialTitle(a.title).localeCompare(cleanMaterialTitle(b.title), 'pt'));
  }, [mergedMaterials, selectedKind, selectedGrade, selectedCycle]);

  // Nível 4: irmãos da mesma classe e contrapartidas da mesma disciplina
  const siblingItems = useMemo(() => {
    if (!selectedMaterial) return [];
    return mergedMaterials
      .filter(
        (m) =>
          m.kind === selectedMaterial.kind &&
          m.educationCycle === selectedMaterial.educationCycle &&
          normalizeGradeLevel(m.gradeLevel) === normalizeGradeLevel(selectedMaterial.gradeLevel)
      )
      .sort((a, b) => cleanMaterialTitle(a.title).localeCompare(cleanMaterialTitle(b.title), 'pt'));
  }, [mergedMaterials, selectedMaterial]);

  const counterparts = useMemo(() => {
    if (!selectedMaterial) return [];
    const targetSubj = normalizeInideText(selectedMaterial.subjectArea);
    const targetGrade = normalizeGradeLevel(selectedMaterial.gradeLevel);
    return mergedMaterials.filter(
      (m) =>
        m.id !== selectedMaterial.id &&
        m.educationCycle === selectedMaterial.educationCycle &&
        normalizeGradeLevel(m.gradeLevel) === targetGrade &&
        normalizeInideText(m.subjectArea) === targetSubj
    );
  }, [mergedMaterials, selectedMaterial]);

  const canDeleteSelected = useMemo(() => {
    if (!canSupply || !selectedMaterial || selectedMaterial.isOfficialCatalog) return false;
    if (viewerRole === 'admin') return true;
    if (viewerRole === 'diretor') {
      return (
        Boolean(selectedMaterial.targetSchoolName) &&
        Boolean(schoolName) &&
        normalizeInideText(selectedMaterial.targetSchoolName || '') === normalizeInideText(schoolName || '')
      );
    }
    return false;
  }, [canSupply, selectedMaterial, viewerRole, schoolName]);

  const openSupplyPrefilled = (prefill?: Partial<InideMaterialItem>) => {
    setFormTitle(prefill?.title || '');
    setFormKind(prefill?.kind || selectedKind || 'programa');
    setFormSubject(prefill?.subjectArea || 'Matemática');
    const grade = normalizeGradeLevel(prefill?.gradeLevel || selectedGrade || '1.ª Classe');
    setFormGrade(grade);
    setFormCycle(prefill?.educationCycle || selectedCycle || inferCycleFromGrade(grade, prefill?.title || ''));
    setFormYear(prefill?.editionYear || String(new Date().getFullYear()));
    setFormCode(prefill?.inideCode || 'INIDE / MED');
    setFormScope(viewerRole === 'diretor' ? 'escola' : 'rede');
    setFormUrl('');
    setFormCoverUrl('');
    setSelectedFile(null);
    setSupplyTab('upload');
    setSupplyOpen(true);
  };

  const handleBack = () => {
    if (selectedMaterialId) {
      setSelectedMaterialId(null);
      return;
    }
    if (selectedGrade) {
      setSelectedGrade(null);
      setSelectedCycle(null);
      return;
    }
    if (selectedKind) {
      setSelectedKind(null);
    }
  };

  const handleExternalSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const q = extQuery.trim();
    if (!q) return;
    setExtLoading(true);
    setExtSearched(true);
    try {
      const resp = await authFetch(`/api/admin/inide-materials/search-sources?q=${encodeURIComponent(q)}`);
      const data = await resp.json();
      if (!resp.ok || !data?.success) {
        setNotice({ type: 'error', text: data?.error || 'Não foi possível pesquisar fontes externas.' });
        setExtResults([]);
      } else {
        setExtResults(Array.isArray(data.results) ? data.results : []);
      }
    } catch {
      setNotice({ type: 'error', text: 'Erro de rede ao pesquisar fontes externas.' });
      setExtResults([]);
    } finally {
      setExtLoading(false);
    }
  };

  const handlePickExternalResult = (res: InideExternalSearchResult) => {
    const inferredGrade = res.suggestedGrade || '1.ª Classe';
    setFormTitle(res.title);
    setFormUrl(res.url);
    setFormCoverUrl(res.coverUrl || '');
    setFormKind(res.suggestedKind || inferKindFromTitle(res.title));
    setFormSubject(res.suggestedSubject || inferSubjectFromTitle(res.title));
    setFormGrade(inferredGrade);
    setFormCycle(res.suggestedCycle || inferCycleFromGrade(inferredGrade, res.title));
    setSupplyTab('url');
  };

  const handleSubmitSupply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim()) {
      setNotice({ type: 'error', text: 'Informe o título oficial do documento.' });
      return;
    }

    const baseMeta = {
      title: formTitle.trim(),
      kind: formKind,
      subjectArea: formSubject.trim() || 'Multidisciplinar',
      gradeLevel: normalizeGradeLevel(formGrade),
      educationCycle: formCycle,
      editionYear: formYear.trim() || String(new Date().getFullYear()),
      inideCode: formCode.trim() || 'INIDE / MED',
      targetSchoolName: viewerRole === 'diretor' || formScope === 'escola' ? schoolName || '' : '',
      coverUrl: formCoverUrl.trim() || undefined,
    };

    setSubmitting(true);
    try {
      if (supplyTab === 'url') {
        if (!formUrl.trim()) {
          setNotice({ type: 'error', text: 'Cole o endereço URL público do ficheiro PDF.' });
          return;
        }
        const resp = await authFetch('/api/admin/inide-materials/import-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...baseMeta, sourceUrl: formUrl.trim() }),
        });
        const data = await resp.json();
        if (!resp.ok || !data?.success) {
          setNotice({ type: 'error', text: data?.error || 'Falha ao importar PDF a partir da URL.' });
          return;
        }
        setNotice({ type: 'success', text: 'Material importado e adicionado ao acervo com sucesso.' });
        setSupplyOpen(false);
        await onRefreshMaterials();
        if (data.material?.id) {
          setSelectedKind(data.material.kind);
          setSelectedCycle(data.material.educationCycle);
          setSelectedGrade(data.material.gradeLevel);
          setSelectedMaterialId(data.material.id);
        }
        return;
      }

      if (!selectedFile) {
        setNotice({ type: 'error', text: 'Seleccione um ficheiro PDF para carregar.' });
        return;
      }
      if (!selectedFile.name.toLowerCase().endsWith('.pdf') && selectedFile.type !== 'application/pdf') {
        setNotice({ type: 'error', text: 'Apenas ficheiros no formato PDF são aceites.' });
        return;
      }

      // Envio binário directo com metadados JSON em Base64 no cabeçalho x-inide-meta
      const metaJson = JSON.stringify({ ...baseMeta, fileName: selectedFile.name });
      const metaBase64 = btoa(unescape(encodeURIComponent(metaJson)));
      const buf = await selectedFile.arrayBuffer();
      const uploadResp = await authFetch('/api/admin/inide-materials/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/pdf',
          'x-inide-meta': metaBase64,
        },
        body: buf,
      });

      let data: any = null;
      try {
        data = await uploadResp.json();
      } catch {}

      if (!uploadResp.ok || !data?.success) {
        setNotice({ type: 'error', text: data?.error || 'Não foi possível concluir o carregamento do PDF.' });
        return;
      }

      setNotice({ type: 'success', text: 'PDF carregado e disponibilizado no Acervo Curricular INIDE.' });
      setSupplyOpen(false);
      await onRefreshMaterials();
      if (data.material?.id) {
        setSelectedKind(data.material.kind);
        setSelectedCycle(data.material.educationCycle);
        setSelectedGrade(data.material.gradeLevel);
        setSelectedMaterialId(data.material.id);
      }
    } catch {
      setNotice({ type: 'error', text: 'Erro de comunicação ao guardar o documento.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!selectedMaterial) return;
    const res = await onDeleteMaterial(selectedMaterial.id);
    if (res.ok) {
      setNotice({ type: 'success', text: 'Material removido do acervo.' });
      setSelectedMaterialId(null);
      await onRefreshMaterials();
    } else {
      setNotice({ type: 'error', text: res.error || 'Não foi possível remover o material.' });
    }
  };

  const isTopLevel = !selectedKind && !selectedMaterial && !searchQuery.trim();

  return (
    <div className="w-full max-w-[1380px] mx-auto px-3.5 sm:px-6 lg:px-8 py-5 sm:py-7 min-w-0">
      {/* Notificação discreta */}
      {notice && (
        <div
          role="status"
          className={`fixed top-20 left-4 right-4 sm:left-auto sm:right-6 z-50 px-4 py-3 rounded-2xl shadow-lg border text-xs sm:text-sm font-medium flex items-center gap-2.5 ${
            notice.type === 'success'
              ? 'bg-white border-emerald-200 text-emerald-800'
              : 'bg-white border-red-200 text-red-700'
          }`}
        >
          {notice.type === 'success' ? <Check className="w-4 h-4 shrink-0" /> : <X className="w-4 h-4 shrink-0" />}
          <span className="min-w-0 break-words">{notice.text}</span>
        </div>
      )}

      {/* Cabeçalho fixo */}
      <header className="sticky top-16 z-20 -mx-3.5 sm:-mx-6 lg:-mx-8 px-3.5 sm:px-6 lg:px-8 py-3 bg-[#F2F2F7]/92 backdrop-blur-md border-b border-black/[0.05] mb-5 sm:mb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {!isTopLevel && (
              <button
                type="button"
                onClick={() => {
                  if (searchQuery.trim()) {
                    setSearchQuery('');
                  } else {
                    handleBack();
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-white text-[#232529] text-xs sm:text-sm font-semibold border border-black/[0.06] hover:bg-[#F3F5F8] transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Voltar</span>
              </button>
            )}
            <div className="min-w-0">
              <h1 className="text-lg sm:text-2xl font-bold text-[#232529] truncate leading-tight">
                {selectedMaterial
                  ? cleanMaterialTitle(selectedMaterial.title)
                  : selectedGrade
                  ? `${selectedGrade}`
                  : selectedKind
                  ? INIDE_KIND_META[selectedKind].label
                  : 'Acervo Curricular INIDE'}
              </h1>
              <p className="text-xs text-[#6E6E73] truncate">
                {selectedMaterial
                  ? `${INIDE_KIND_META[selectedMaterial.kind].shortLabel} · ${selectedMaterial.educationCycle} · ${selectedMaterial.gradeLevel}`
                  : selectedGrade
                  ? `${INIDE_KIND_META[selectedKind!].label} · ${selectedCycle || ''}`
                  : 'Programas de Ensino, Manuais Escolares e Guias Metodológicos oficiais'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            {searchOpen || searchQuery ? (
              <div className="relative flex-1 sm:w-72 sm:flex-none min-w-0">
                <Search className="w-4 h-4 text-[#6E6E73] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Pesquisar disciplina, classe..."
                  autoFocus
                  className="w-full h-10 pl-9 pr-8 rounded-full bg-white border border-black/[0.08] text-sm text-[#232529] focus:outline-none focus:border-[#f75142]"
                />
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSearchOpen(false);
                  }}
                  aria-label="Limpar pesquisa"
                  className="w-6 h-6 rounded-full hover:bg-[#F2F2F7] text-[#6E6E73] flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="w-10 h-10 rounded-full bg-white border border-black/[0.06] text-[#232529] hover:bg-[#F3F5F8] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                title="Pesquisar em todo o acervo"
                aria-label="Pesquisar em todo o acervo"
              >
                <Search className="w-4 h-4" />
              </button>
            )}

            {canSupply && (
              <button
                type="button"
                onClick={() => openSupplyPrefilled()}
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-full bg-[#f75142] text-white text-xs sm:text-sm font-semibold hover:bg-[#e04133] transition-colors shadow-sm cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span className="hidden xs:inline">Adicionar PDF</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {isLoading && (
        <div className="mb-4 flex items-center gap-2 text-xs text-[#6E6E73]">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#f75142]" />
          <span>A sincronizar materiais do servidor...</span>
        </div>
      )}

      {/* PESQUISA GLOBAL INSTANTÂNEA (ignora pastas, agrupada por Classe) */}
      {searchQuery.trim() ? (
        <div className="space-y-6">
          {searchGroups.length === 0 ? (
            <div className="rounded-[24px] bg-white p-10 text-center border border-black/[0.06]">
              <FolderOpen className="w-8 h-8 text-[#6E6E73] mx-auto mb-2.5" />
              <p className="text-sm font-semibold text-[#232529]">
                Nenhum material encontrado para &ldquo;{searchQuery}&rdquo;
              </p>
              <p className="text-xs text-[#6E6E73] mt-1">
                Experimente pesquisar por Matemática, Língua Portuguesa, 6.ª Classe ou Pré-Escolar.
              </p>
            </div>
          ) : (
            searchGroups.map(([groupLabel, items]) => (
              <section key={groupLabel} className="space-y-3">
                <div className="flex items-center justify-between gap-2 px-1">
                  <h2 className="text-sm sm:text-base font-bold text-[#232529]">{groupLabel}</h2>
                  <span className="text-xs font-medium text-[#6E6E73] tabular-nums">
                    {items.length} {items.length === 1 ? 'documento' : 'documentos'}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                  {items.map((item) => {
                    const ready = Boolean(item.attachmentDataUrl || item.externalSourceUrl);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setSelectedKind(item.kind);
                          setSelectedCycle(item.educationCycle);
                          setSelectedGrade(item.gradeLevel);
                          setSelectedMaterialId(item.id);
                          setSearchQuery('');
                          setSearchOpen(false);
                        }}
                        className="w-full flex items-start gap-3.5 p-4 rounded-[20px] bg-white border border-black/[0.06] hover:border-[#f75142]/40 hover:shadow-md transition-all text-left cursor-pointer"
                      >
                        <CoverThumb item={item} />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-[#f75142] mb-0.5">
                            {INIDE_KIND_META[item.kind].shortLabel}
                          </p>
                          <h3 className="text-sm font-bold text-[#232529] leading-snug line-clamp-2">
                            {cleanMaterialTitle(item.title)}
                          </h3>
                          <p className="text-xs text-[#6E6E73] mt-1 truncate">
                            {item.subjectArea} · {ready ? 'PDF disponível' : 'Pronto p/ associar PDF'}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      ) : selectedMaterial ? (
        /* NÍVEL 4 — LEITOR PDF EM FOCO */
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5 p-3.5 sm:p-4 rounded-[22px] bg-white border border-black/[0.06]">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="px-2.5 py-1 rounded-full bg-[#F2F2F7] text-[#232529] text-xs font-semibold">
                {selectedMaterial.inideCode}
              </span>
              {selectedMaterial.targetSchoolName && (
                <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 text-xs font-semibold truncate max-w-[220px]">
                  Exclusivo: {selectedMaterial.targetSchoolName}
                </span>
              )}
              {counterparts.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {counterparts.map((cp) => (
                    <button
                      key={cp.id}
                      type="button"
                      onClick={() => {
                        setSelectedKind(cp.kind);
                        setSelectedMaterialId(cp.id);
                      }}
                      className="px-3 py-1 rounded-full bg-[#F2F2F7] hover:bg-[#f75142]/10 hover:text-[#f75142] text-xs font-semibold text-[#232529] transition-colors cursor-pointer"
                    >
                      Ver {INIDE_KIND_META[cp.kind].shortLabel}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedMaterial.attachmentDataUrl && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      downloadPdfFileSafely(
                        selectedMaterial.attachmentDataUrl!,
                        selectedMaterial.attachmentName || `${selectedMaterial.title}.pdf`
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[#232529] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Descarregar PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setReaderFullscreen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#232529] text-white hover:opacity-90 text-xs font-semibold transition-opacity cursor-pointer"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span>Ecrã inteiro</span>
                  </button>
                </>
              )}
              {canDeleteSelected && <HoldToDeleteButton onConfirm={handleConfirmDelete} />}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[270px_minmax(0,1fr)] gap-5 items-start">
            {/* Índice lateral fixo de disciplinas irmãs */}
            <aside className="rounded-[22px] bg-white border border-black/[0.06] p-3.5 lg:sticky lg:top-36 max-h-[65dvh] overflow-y-auto">
              <p className="text-xs font-bold text-[#6E6E73] px-2.5 mb-2">
                {selectedMaterial.gradeLevel} · {INIDE_KIND_META[selectedMaterial.kind].shortLabel}
              </p>
              <div className="space-y-1">
                {siblingItems.map((sib) => {
                  const active = sib.id === selectedMaterial.id;
                  const ready = Boolean(sib.attachmentDataUrl || sib.externalSourceUrl);
                  return (
                    <button
                      key={sib.id}
                      type="button"
                      onClick={() => setSelectedMaterialId(sib.id)}
                      className={`w-full text-left px-3 py-2 rounded-xl text-xs sm:text-sm flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#f75142]/10 text-[#f75142] font-bold'
                          : 'text-[#232529] hover:bg-[#F2F2F7] font-medium'
                      }`}
                    >
                      <span className="truncate">{cleanMaterialTitle(sib.title)}</span>
                      {ready && <FileText className="w-3.5 h-3.5 shrink-0 opacity-70" />}
                    </button>
                  );
                })}
              </div>
            </aside>

            <div className="min-w-0">
              <PdfCanvasReader
                src={selectedMaterial.attachmentDataUrl}
                fileName={selectedMaterial.attachmentName || `${selectedMaterial.title}.pdf`}
                title={cleanMaterialTitle(selectedMaterial.title)}
                emptyNote={selectedMaterial.sourceUnavailableNote}
                canSupply={canSupply}
                onRequestUpload={() => openSupplyPrefilled(selectedMaterial)}
                externalFullscreenOpen={readerFullscreen}
                onExternalFullscreenChange={setReaderFullscreen}
              />
            </div>
          </div>
        </div>
      ) : selectedGrade && selectedKind ? (
        /* NÍVEL 3 — LISTA DE DISCIPLINAS DA CLASSE */
        <div className="space-y-5">
          {/* Alternador rápido de Tipo na mesma classe */}
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-full bg-white border border-black/[0.06]">
            {(['programa', 'manual', 'guia_metodologico'] as InideMaterialKind[]).map((k) => {
              const active = k === selectedKind;
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => setSelectedKind(k)}
                  className={`px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                    active ? 'bg-[#232529] text-white' : 'text-[#6E6E73] hover:text-[#232529]'
                  }`}
                >
                  {INIDE_KIND_META[k].shortLabel}
                </button>
              );
            })}
          </div>

          {classItems.length === 0 ? (
            <div className="rounded-[24px] bg-white p-10 text-center border border-black/[0.06]">
              <FolderOpen className="w-8 h-8 text-[#6E6E73] mx-auto mb-2.5" />
              <p className="text-sm font-semibold text-[#232529]">
                Ainda não há {INIDE_KIND_META[selectedKind].label.toLowerCase()} para a {selectedGrade}.
              </p>
              {canSupply && (
                <button
                  type="button"
                  onClick={() => openSupplyPrefilled({ kind: selectedKind, gradeLevel: selectedGrade, educationCycle: selectedCycle || undefined })}
                  className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#f75142] text-white text-xs font-semibold hover:bg-[#e04133] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Adicionar documento
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {classItems.map((item) => {
                const ready = Boolean(item.attachmentDataUrl || item.externalSourceUrl);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedMaterialId(item.id)}
                    className="w-full flex items-start gap-3.5 p-4 rounded-[22px] bg-white border border-black/[0.06] hover:border-[#f75142]/40 hover:shadow-md transition-all text-left cursor-pointer"
                  >
                    <CoverThumb item={item} />
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-bold text-[#232529] leading-snug line-clamp-2">
                        {cleanMaterialTitle(item.title)}
                      </h3>
                      <p className="text-xs text-[#6E6E73] mt-1 truncate">
                        {item.subjectArea} · {item.editionYear}
                      </p>
                      <div className="mt-2.5 flex items-center gap-2 text-[11px] font-semibold">
                        {ready ? (
                          <span className="text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                            PDF pronto
                          </span>
                        ) : (
                          <span className="text-[#6E6E73] bg-[#F2F2F7] px-2 py-0.5 rounded-full">
                            Catalogado
                          </span>
                        )}
                        {item.targetSchoolName && (
                          <span className="text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full truncate max-w-[130px]">
                            Escola
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : selectedKind ? (
        /* NÍVEL 2 — PASTAS POR CLASSE AGRUPADAS POR CICLO */
        <div className="space-y-6">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-full bg-white border border-black/[0.06]">
            {(['programa', 'manual', 'guia_metodologico'] as InideMaterialKind[]).map((k) => {
              const active = k === selectedKind;
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => setSelectedKind(k)}
                  className={`px-4 py-1.5 rounded-full text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                    active ? 'bg-[#232529] text-white' : 'text-[#6E6E73] hover:text-[#232529]'
                  }`}
                >
                  {INIDE_KIND_META[k].label}
                </button>
              );
            })}
          </div>

          {cycleGroupsForKind.map(({ cycle, grades }) => {
            const meta = INIDE_KIND_META[selectedKind];
            return (
              <section key={cycle} className="space-y-3">
                <h2 className="text-sm sm:text-base font-bold text-[#232529] px-1">{cycle}</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {grades.map((g) => (
                    <MaterialFolderCard
                      key={`${cycle}-${g.grade}`}
                      title={g.grade}
                      subtitle={cycle}
                      meta={
                        g.readyCount > 0
                          ? `${g.count} disciplina(s) · ${g.readyCount} PDF(s) pronto(s)`
                          : `${g.count} disciplina(s) catalogada(s)`
                      }
                      frontColor={meta.folderFront}
                      backColor={meta.folderBack}
                      sheetTint={meta.sheetTint}
                      badgeCount={g.count}
                      onClick={() => {
                        setSelectedCycle(cycle);
                        setSelectedGrade(g.grade);
                      }}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        /* NÍVEL 1 — PASTAS POR TIPO */
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {kindSummaries.map(({ kind, meta, total, withPdf, cyclesCount, classesCount }) => (
              <MaterialFolderCard
                key={kind}
                title={meta.label}
                subtitle={meta.description}
                meta={`${cyclesCount} níveis · ${classesCount} classes · ${withPdf} PDF(s) disponível(is)`}
                frontColor={meta.folderFront}
                backColor={meta.folderBack}
                sheetTint={meta.sheetTint}
                badgeCount={total}
                onClick={() => setSelectedKind(kind)}
              />
            ))}
          </div>

          <div className="rounded-[24px] bg-white border border-black/[0.06] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-[#232529]">
                Leitura integrada em qualquer dispositivo
              </h2>
              <p className="text-xs sm:text-sm text-[#6E6E73] mt-1">
                Navegue por tipo, nível e classe ou use a pesquisa global para abrir rapidamente os documentos oficiais em PDF.
              </p>
            </div>
            {canSupply && (
              <button
                type="button"
                onClick={() => openSupplyPrefilled()}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[#232529] text-xs sm:text-sm font-semibold transition-colors cursor-pointer shrink-0"
              >
                <Upload className="w-4 h-4 text-[#f75142]" />
                <span>Fornecer material</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* MODAL DE FORNECIMENTO (3 separadores) */}
      {supplyOpen && (
        <div
          className="fixed inset-0 z-[120] bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Adicionar material curricular INIDE"
        >
          <div className="w-full max-w-2xl bg-white rounded-[28px] shadow-2xl border border-black/[0.08] overflow-hidden max-h-[92dvh] flex flex-col">
            <div className="px-5 sm:px-6 py-4 border-b border-black/[0.06] flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-[#232529]">Fornecer Material INIDE</h2>
                <p className="text-xs text-[#6E6E73]">
                  {viewerRole === 'diretor' && schoolName
                    ? `Visível apenas na escola: ${schoolName}`
                    : 'Disponível para a rede escolar ou escola específica'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSupplyOpen(false)}
                aria-label="Fechar"
                className="w-9 h-9 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] flex items-center justify-center text-[#232529] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 sm:px-6 pt-3.5 pb-2 border-b border-black/[0.05] flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'search', label: 'Procurar Fontes', Icon: Globe },
                  { id: 'url', label: 'Importar por URL', Icon: Link2 },
                  { id: 'upload', label: 'Carregar PDF', Icon: Upload },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSupplyTab(id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                    supplyTab === id
                      ? 'bg-[#232529] text-white'
                      : 'bg-[#F2F2F7] text-[#6E6E73] hover:text-[#232529]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-4">
              {supplyTab === 'search' ? (
                <div className="space-y-4">
                  <form onSubmit={handleExternalSearch} className="flex gap-2">
                    <input
                      type="text"
                      value={extQuery}
                      onChange={(e) => setExtQuery(e.target.value)}
                      placeholder="Ex: Matemática 6ª Classe Angola"
                      className="flex-1 min-w-0 h-11 px-4 rounded-xl bg-[#F2F2F7] text-sm text-[#232529] border border-transparent focus:border-[#f75142] focus:bg-white focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={extLoading}
                      className="px-4 h-11 rounded-xl bg-[#f75142] text-white text-sm font-semibold hover:bg-[#e04133] disabled:opacity-60 cursor-pointer shrink-0 inline-flex items-center gap-1.5"
                    >
                      {extLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                      <span>Pesquisar</span>
                    </button>
                  </form>

                  {extSearched && !extLoading && extResults.length === 0 && (
                    <p className="text-xs sm:text-sm text-[#6E6E73] text-center py-6">
                      Nenhum resultado externo encontrado. Utilize o separador Importar por URL ou Carregar PDF.
                    </p>
                  )}

                  <div className="space-y-2.5">
                    {extResults.map((res) => (
                      <div
                        key={res.id}
                        className="p-3.5 rounded-2xl border border-black/[0.06] bg-[#FAFAFC] flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold text-[#6E6E73] mb-0.5">
                            {res.source}
                            {res.alreadyInLibrary ? ' · Já existe no acervo' : ''}
                          </p>
                          <p className="text-sm font-bold text-[#232529] line-clamp-2">{res.title}</p>
                          {res.snippet && (
                            <p className="text-xs text-[#6E6E73] line-clamp-2 mt-1">{res.snippet}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handlePickExternalResult(res)}
                          className="px-3 py-1.5 rounded-full bg-white border border-black/[0.08] text-xs font-semibold text-[#232529] hover:border-[#f75142] hover:text-[#f75142] shrink-0 cursor-pointer"
                        >
                          Importar
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <form id="inide-supply-form" onSubmit={handleSubmitSupply} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <label className="block sm:col-span-2">
                      <span className="text-xs font-semibold text-[#6E6E73] block mb-1">Título oficial</span>
                      <input
                        type="text"
                        required
                        value={formTitle}
                        onChange={(e) => setFormTitle(e.target.value)}
                        placeholder="Ex: Programa de Matemática — 6.ª Classe"
                        className="w-full h-11 px-3.5 rounded-xl bg-[#F2F2F7] text-sm text-[#232529] focus:bg-white focus:outline-none border border-transparent focus:border-[#f75142]"
                      />
                    </label>

                    <label className="block">
                      <span className="text-xs font-semibold text-[#6E6E73] block mb-1">Tipo</span>
                      <select
                        value={formKind}
                        onChange={(e) => setFormKind(e.target.value as InideMaterialKind)}
                        className="w-full h-11 px-3 rounded-xl bg-[#F2F2F7] text-sm text-[#232529] focus:bg-white focus:outline-none border border-transparent focus:border-[#f75142]"
                      >
                        <option value="programa">Programa de Ensino</option>
                        <option value="manual">Manual Escolar</option>
                        <option value="guia_metodologico">Guia Metodológico</option>
                      </select>
                    </label>

                    <label className="block">
                      <span className="text-xs font-semibold text-[#6E6E73] block mb-1">Disciplina</span>
                      <input
                        type="text"
                        value={formSubject}
                        onChange={(e) => setFormSubject(e.target.value)}
                        className="w-full h-11 px-3.5 rounded-xl bg-[#F2F2F7] text-sm text-[#232529] focus:bg-white focus:outline-none border border-transparent focus:border-[#f75142]"
                      />
                    </label>

                    <label className="block">
                      <span className="text-xs font-semibold text-[#6E6E73] block mb-1">Classe</span>
                      <input
                        type="text"
                        value={formGrade}
                        onChange={(e) => setFormGrade(e.target.value)}
                        placeholder="Ex: 1.ª Classe, Pré-Escolar"
                        className="w-full h-11 px-3.5 rounded-xl bg-[#F2F2F7] text-sm text-[#232529] focus:bg-white focus:outline-none border border-transparent focus:border-[#f75142]"
                      />
                    </label>

                    <label className="block">
                      <span className="text-xs font-semibold text-[#6E6E73] block mb-1">Nível / Ciclo</span>
                      <select
                        value={formCycle}
                        onChange={(e) => setFormCycle(e.target.value as InideEducationCycle)}
                        className="w-full h-11 px-3 rounded-xl bg-[#F2F2F7] text-sm text-[#232529] focus:bg-white focus:outline-none border border-transparent focus:border-[#f75142]"
                      >
                        {INIDE_EDUCATION_CYCLES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block">
                      <span className="text-xs font-semibold text-[#6E6E73] block mb-1">Ano de edição</span>
                      <input
                        type="text"
                        value={formYear}
                        onChange={(e) => setFormYear(e.target.value)}
                        className="w-full h-11 px-3.5 rounded-xl bg-[#F2F2F7] text-sm text-[#232529] focus:bg-white focus:outline-none border border-transparent focus:border-[#f75142]"
                      />
                    </label>

                    <label className="block">
                      <span className="text-xs font-semibold text-[#6E6E73] block mb-1">Código INIDE</span>
                      <input
                        type="text"
                        value={formCode}
                        onChange={(e) => setFormCode(e.target.value)}
                        className="w-full h-11 px-3.5 rounded-xl bg-[#F2F2F7] text-sm text-[#232529] focus:bg-white focus:outline-none border border-transparent focus:border-[#f75142]"
                      />
                    </label>

                    {viewerRole === 'admin' && schoolName && (
                      <label className="block sm:col-span-2">
                        <span className="text-xs font-semibold text-[#6E6E73] block mb-1">Visibilidade</span>
                        <select
                          value={formScope}
                          onChange={(e) => setFormScope(e.target.value as 'rede' | 'escola')}
                          className="w-full h-11 px-3 rounded-xl bg-[#F2F2F7] text-sm text-[#232529] focus:bg-white focus:outline-none border border-transparent focus:border-[#f75142]"
                        >
                          <option value="rede">Toda a rede municipal</option>
                          <option value="escola">Apenas escola seleccionada ({schoolName})</option>
                        </select>
                      </label>
                    )}

                    {supplyTab === 'url' ? (
                      <label className="block sm:col-span-2">
                        <span className="text-xs font-semibold text-[#6E6E73] block mb-1">
                          URL pública do PDF (suporta link directo, Google Drive, Dropbox ou MediaFire)
                        </span>
                        <input
                          type="url"
                          required
                          value={formUrl}
                          onChange={(e) => setFormUrl(e.target.value)}
                          placeholder="https://.../documento.pdf"
                          className="w-full h-11 px-3.5 rounded-xl bg-[#F2F2F7] text-sm text-[#232529] focus:bg-white focus:outline-none border border-transparent focus:border-[#f75142]"
                        />
                      </label>
                    ) : (
                      <label className="block sm:col-span-2">
                        <span className="text-xs font-semibold text-[#6E6E73] block mb-1">
                          Ficheiro PDF (máx. 60 MB)
                        </span>
                        <div className="rounded-2xl border-2 border-dashed border-black/15 bg-[#FAFAFC] p-4 text-center">
                          <input
                            type="file"
                            accept="application/pdf,.pdf"
                            onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                            className="w-full text-xs sm:text-sm text-[#232529]"
                          />
                          {selectedFile && (
                            <p className="text-xs text-emerald-700 font-semibold mt-2">
                              Seleccionado: {selectedFile.name} ({(selectedFile.size / (1024 * 1024)).toFixed(2)} MB)
                            </p>
                          )}
                        </div>
                      </label>
                    )}
                  </div>
                </form>
              )}
            </div>

            {supplyTab !== 'search' && (
              <div className="px-5 sm:px-6 py-4 border-t border-black/[0.06] flex items-center justify-end gap-2.5 bg-[#FAFAFC]">
                <button
                  type="button"
                  onClick={() => setSupplyOpen(false)}
                  className="px-4 py-2 rounded-full bg-white border border-black/[0.08] text-xs sm:text-sm font-semibold text-[#232529] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  form="inide-supply-form"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-[#f75142] text-white text-xs sm:text-sm font-semibold hover:bg-[#e04133] disabled:opacity-60 cursor-pointer"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{supplyTab === 'url' ? 'Importar PDF' : 'Guardar no Acervo'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
