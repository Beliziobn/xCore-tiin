import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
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
import {
  isFifthOrSixthClass,
  MONODOCENCIA_ASSISTIDA_DISCIPLINAS,
  PRIMARIO_5_6_REGULAR_DISCIPLINAS,
} from '../../data/educationStructure';
import { downloadPdfFileSafely } from './inidePdfDownload';

const PdfCanvasReader = lazy(() =>
  import('./PdfCanvasReader').then((m) => ({ default: m.PdfCanvasReader }))
);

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
  compact?: boolean;
  onClick: () => void;
}> = React.memo(({ title, subtitle, compact = false, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={`sigre-folder-card ${compact ? 'sigre-folder-card--sm' : ''}`}
    aria-label={`${title} — ${subtitle}`}
  >
    <span className="sigre-folder-shadow" aria-hidden="true" />
    <span className="sigre-folder-back" aria-hidden="true">
      <span className="sigre-folder-back-tab" />
      <span className="sigre-folder-back-body" />
    </span>
    <span className="sigre-folder-sheet sigre-folder-sheet-2" aria-hidden="true" />
    <span className="sigre-folder-sheet sigre-folder-sheet-1" aria-hidden="true" />
    <span className="sigre-folder-flap">
      <span className={`block w-full font-semibold text-[#232529] leading-snug truncate ${compact ? 'text-[13px]' : 'text-[14px]'}`}>
        {title}
      </span>
      <span className="block w-full text-[11px] font-medium text-[#6E6E73] leading-snug truncate mt-0.5 tabular-nums">
        {subtitle}
      </span>
    </span>
  </button>
));

const CoverThumb: React.FC<{
  item: InideMaterialItem;
}> = ({ item }) => {
  const [failed, setFailed] = useState(false);

  if (item.coverUrl && !failed) {
    return (
      <img
        src={item.coverUrl}
        alt={cleanMaterialTitle(item.title)}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-14 h-20 rounded-xl object-cover shrink-0 bg-[#F2F2F7] border border-black/[0.06]"
        loading="lazy"
      />
    );
  }

  return (
    <div className="w-14 h-20 rounded-xl shrink-0 flex flex-col items-center justify-center bg-[#FDECEB] text-[#E05A4F] border border-[#E05A4F]/15">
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
      className="relative overflow-hidden inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#FDECEB] text-[#C94237] hover:bg-[#E05A4F]/15 border border-[#E05A4F]/25 text-xs font-semibold transition-colors cursor-pointer select-none disabled:opacity-50"
      title="Mantenha pressionado para remover este documento"
    >
      <span
        className="absolute inset-y-0 left-0 bg-[#E05A4F]/20 transition-[width] duration-75 pointer-events-none"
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
  const [regimeFilter56, setRegimeFilter56] = useState<'all' | 'REGIME_REGULAR' | 'MONODOCENCIA_ASSISTIDA'>('all');

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [readerFullscreen, setReaderFullscreen] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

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
      const cycles = Array.from(new Set(items.map((m) => m.educationCycle)));
      const classes = new Set(items.map((m) => `${m.educationCycle}:${m.gradeLevel}`));
      const cycleLabel =
        cycles.length === 1
          ? cycles[0]
          : `${cycles.length} ${cycles.length === 1 ? 'nível' : 'níveis'}`;
      const classLabel = `${classes.size} ${classes.size === 1 ? 'classe' : 'classes'}`;
      return {
        kind,
        meta: INIDE_KIND_META[kind],
        total: items.length,
        summaryLine: `${cycleLabel}, ${classLabel}`,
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

  const isSelectedGrade56 = Boolean(selectedGrade && isFifthOrSixthClass(selectedGrade));

  // Nível 3: disciplinas da classe seleccionada (com filtro opcional por regime em 5.ª/6.ª Classe)
  const classItems = useMemo(() => {
    if (!selectedKind || !selectedGrade) return [];
    const baseItems = mergedMaterials
      .filter(
        (m) =>
          m.kind === selectedKind &&
          normalizeGradeLevel(m.gradeLevel) === normalizeGradeLevel(selectedGrade) &&
          (!selectedCycle || m.educationCycle === selectedCycle)
      )
      .sort((a, b) => cleanMaterialTitle(a.title).localeCompare(cleanMaterialTitle(b.title), 'pt'));

    if (!isFifthOrSixthClass(selectedGrade) || regimeFilter56 === 'all') {
      return baseItems;
    }
    const targetTokens = (
      regimeFilter56 === 'REGIME_REGULAR'
        ? PRIMARIO_5_6_REGULAR_DISCIPLINAS
        : MONODOCENCIA_ASSISTIDA_DISCIPLINAS
    ).map((d) => normalizeInideText(d));

    const matchAliases = (hay: string) => {
      if (targetTokens.some((t) => hay.includes(t) || t.includes(hay))) return true;
      if (regimeFilter56 === 'REGIME_REGULAR') {
        return hay.includes('ciencias da natureza') || hay.includes('historia') || hay.includes('geografia') || hay.includes('moral') || hay.includes('manual') || hay.includes('musical');
      }
      return hay.includes('ciencias integradas') || hay.includes('cidadania') || hay.includes('frances') || hay.includes('lingua de angola') || hay.includes('linguas nacionais') || hay.includes('artistica');
    };

    return baseItems.filter((item) => {
      const hay = normalizeInideText(`${item.subjectArea || ''} ${cleanMaterialTitle(item.title || '')}`);
      if (hay.includes('portugues') || hay.includes('matematica')) return true;
      if (hay.includes('educacao fisica e artistica') || hay.includes('ed fisica e artistica')) {
        return regimeFilter56 === 'MONODOCENCIA_ASSISTIDA';
      }
      if (hay.includes('educacao fisica')) {
        return regimeFilter56 === 'REGIME_REGULAR';
      }
      return matchAliases(hay);
    });
  }, [mergedMaterials, selectedKind, selectedGrade, selectedCycle, regimeFilter56]);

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
    <div className="w-full max-w-[1160px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-7 min-w-0">
      {/* Notificação discreta */}
      {notice && (
        <div
          role="status"
          className={`fixed top-20 left-4 right-4 sm:left-auto sm:right-6 z-50 px-4 py-3 rounded-2xl shadow-lg border text-xs sm:text-sm font-medium flex items-center gap-2.5 ${
            notice.type === 'success'
              ? 'bg-[#232529] border-[#232529] text-white'
              : 'bg-white border-[#E05A4F]/30 text-[#C94237]'
          }`}
        >
          {notice.type === 'success' ? <Check className="w-4 h-4 shrink-0 text-[#E05A4F]" /> : <X className="w-4 h-4 shrink-0" />}
          <span className="min-w-0 break-words">{notice.text}</span>
        </div>
      )}

      {/* Cabeçalho limpo e minimalista (sem subtítulos/rotas redundantes) */}
      <header className="sticky top-16 z-20 -mx-4 sm:-mx-6 lg:-mx-8 px-4 sm:px-6 lg:px-8 py-3.5 bg-white border-b border-black/[0.06] mb-6 sm:mb-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#F5F5F7] text-[#232529] text-xs sm:text-sm font-semibold hover:bg-[#EAEAEF] transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Voltar</span>
              </button>
            )}
            <h1 className="text-xl sm:text-[26px] font-bold text-[#232529] tracking-[-0.02em] truncate leading-tight">
              {selectedMaterial
                ? cleanMaterialTitle(selectedMaterial.title)
                : selectedGrade
                ? selectedGrade
                : selectedKind
                ? INIDE_KIND_META[selectedKind].label
                : 'Acervo Curricular INIDE'}
            </h1>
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
                  className="w-full h-10 pl-9 pr-8 rounded-full bg-white border border-black/[0.08] text-sm text-[#232529] focus:outline-none focus:border-[#E05A4F]"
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
                className="w-10 h-10 rounded-full bg-[#F5F5F7] border border-black/[0.04] text-[#232529] hover:bg-[#EAEAEF] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                title="Pesquisar em todo o acervo"
                aria-label="Pesquisar em todo o acervo"
              >
                <Search className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      {isLoading && (
        <div className="mb-4 flex items-center gap-2 text-xs text-[#6E6E73]">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E05A4F]" />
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
                  {items.map((item) => (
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
                      className="w-full flex items-start gap-3.5 p-4 rounded-[20px] bg-white border border-black/[0.06] hover:border-[#E05A4F]/40 hover:shadow-md transition-all text-left cursor-pointer"
                    >
                      <CoverThumb item={item} />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-[#E05A4F] mb-0.5">
                          {INIDE_KIND_META[item.kind].shortLabel}
                        </p>
                        <h3 className="text-sm font-bold text-[#232529] leading-snug line-clamp-2">
                          {cleanMaterialTitle(item.title)}
                        </h3>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            ))
          )}
        </div>
      ) : selectedMaterial ? (
        /* NÍVEL 4 — LEITOR PDF EM FOCO */
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5 py-2 border-b border-black/[0.06]">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              {selectedMaterial.targetSchoolName && (
                <span className="text-xs font-semibold text-[#C94237] truncate max-w-[240px]">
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
                      className="px-3 py-1.5 rounded-full bg-[#F5F5F7] hover:bg-[#E05A4F]/10 hover:text-[#E05A4F] text-xs font-semibold text-[#232529] transition-colors cursor-pointer"
                    >
                      Ver {INIDE_KIND_META[cp.kind].shortLabel}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={downloadingPdf || !selectedMaterial.attachmentDataUrl}
                onClick={async () => {
                  if (!selectedMaterial.attachmentDataUrl || downloadingPdf) return;
                  setDownloadingPdf(true);
                  const ok = await downloadPdfFileSafely(
                    selectedMaterial.attachmentDataUrl,
                    selectedMaterial.attachmentName || `${selectedMaterial.title}.pdf`
                  );
                  setDownloadingPdf(false);
                  if (!ok) {
                    setNotice({
                      type: 'error',
                      text: 'Não foi possível descarregar este PDF neste momento. Tente novamente ou abra a fonte oficial.',
                    });
                  } else {
                    setNotice({
                      type: 'success',
                      text: 'Download do PDF iniciado com sucesso.',
                    });
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#F5F5F7] hover:bg-[#EAEAEF] disabled:opacity-50 text-[#232529] text-xs font-semibold transition-colors cursor-pointer"
              >
                {downloadingPdf ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E05A4F]" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>{downloadingPdf ? 'A descarregar...' : 'Descarregar PDF'}</span>
              </button>
              <button
                type="button"
                onClick={() => setReaderFullscreen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#232529] text-white hover:opacity-90 text-xs font-semibold transition-opacity cursor-pointer"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Ecrã inteiro</span>
              </button>
              {canDeleteSelected && <HoldToDeleteButton onConfirm={handleConfirmDelete} />}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-5 items-start">
            {/* Índice lateral fixo de disciplinas irmãs */}
            <aside className="rounded-[22px] bg-[#FAFAFC] border border-black/[0.05] p-3 lg:sticky lg:top-36 max-h-[65dvh] overflow-y-auto">
              <div className="space-y-1">
                {siblingItems.map((sib) => {
                  const active = sib.id === selectedMaterial.id;
                  return (
                    <button
                      key={sib.id}
                      type="button"
                      onClick={() => setSelectedMaterialId(sib.id)}
                      className={`w-full text-left px-3 py-2 rounded-xl text-xs sm:text-sm flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#E05A4F]/10 text-[#E05A4F] font-bold'
                          : 'text-[#232529] hover:bg-white font-medium'
                      }`}
                    >
                      <span className="truncate">{cleanMaterialTitle(sib.title)}</span>
                      <FileText className="w-3.5 h-3.5 shrink-0 opacity-60" />
                    </button>
                  );
                })}
              </div>
            </aside>

            <div className="min-w-0">
              <Suspense
                fallback={
                  <div className="rounded-[24px] bg-[#FAFAFC] border border-black/[0.06] min-h-[420px] flex flex-col items-center justify-center gap-2.5 p-8">
                    <Loader2 className="w-6 h-6 animate-spin text-[#E05A4F]" />
                    <span className="text-xs font-medium text-[#6E6E73]">
                      A preparar leitor PDF oficial...
                    </span>
                  </div>
                }
              >
                <PdfCanvasReader
                  src={selectedMaterial.attachmentDataUrl}
                  fileName={selectedMaterial.attachmentName || `${selectedMaterial.title}.pdf`}
                  title={cleanMaterialTitle(selectedMaterial.title)}
                  emptyNote={selectedMaterial.sourceUnavailableNote}
                  officialSourceUrl={selectedMaterial.externalSourceUrl}
                  canSupply={false}
                  onRequestUpload={undefined}
                  externalFullscreenOpen={readerFullscreen}
                  onExternalFullscreenChange={setReaderFullscreen}
                />
              </Suspense>
            </div>
          </div>
        </div>
      ) : selectedGrade && selectedKind ? (
        /* NÍVEL 3 — LISTA DE DISCIPLINAS DA CLASSE */
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-full bg-[#F5F5F7]">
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

            {isSelectedGrade56 && (
              <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-full bg-[#F5F5F7]">
                {(
                  [
                    { id: 'all', label: 'Todos' },
                    { id: 'REGIME_REGULAR', label: 'Regular (9)' },
                    { id: 'MONODOCENCIA_ASSISTIDA', label: 'Monodocência Assistida (7)' },
                  ] as const
                ).map((opt) => {
                  const active = regimeFilter56 === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setRegimeFilter56(opt.id)}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                        active
                          ? opt.id === 'MONODOCENCIA_ASSISTIDA'
                            ? 'bg-[#FDECEB] text-[#C94237]'
                            : 'bg-white text-[#232529] shadow-xs'
                          : 'text-[#6E6E73] hover:text-[#232529]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {classItems.length === 0 ? (
            <div className="rounded-[24px] bg-[#FAFAFC] p-10 text-center border border-black/[0.05]">
              <FolderOpen className="w-8 h-8 text-[#6E6E73] mx-auto mb-2.5" />
              <p className="text-sm font-semibold text-[#232529]">
                Ainda não há {INIDE_KIND_META[selectedKind].label.toLowerCase()} disponíveis para esta classe.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {classItems.map((item) => {
                const cleanTitle = cleanMaterialTitle(item.title);
                const showSub =
                  item.targetSchoolName ||
                  (normalizeInideText(item.subjectArea) !== normalizeInideText(cleanTitle)
                    ? item.subjectArea
                    : '');
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedMaterialId(item.id)}
                    className="w-full flex items-start gap-3.5 p-4 rounded-[22px] bg-white border border-black/[0.06] hover:border-[#E05A4F]/40 hover:shadow-md transition-all text-left cursor-pointer"
                  >
                    <CoverThumb item={item} />
                    <div className="min-w-0 flex-1 flex flex-col justify-center min-h-[80px]">
                      <h3 className="text-sm font-bold text-[#232529] leading-snug line-clamp-2">
                        {cleanTitle}
                      </h3>
                      {showSub && (
                        <p className="text-xs text-[#6E6E73] mt-1 truncate">
                          {showSub}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : selectedKind ? (
        /* NÍVEL 2 — PASTAS 3D POR CLASSE AGRUPADAS POR CICLO */
        <div className="space-y-9">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-full bg-[#F5F5F7]">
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

          {cycleGroupsForKind.map(({ cycle, grades }) => (
            <section key={cycle} className="space-y-6">
              <h2 className="text-base font-bold text-[#232529] px-1">{cycle}</h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-6 sm:gap-7 pb-2">
                {grades.map((g) => (
                  <MaterialFolderCard
                    key={`${cycle}-${g.grade}`}
                    title={g.grade}
                    subtitle={`${g.count} ${g.count === 1 ? 'documento' : 'documentos'}`}
                    compact
                    onClick={() => {
                      setSelectedCycle(cycle);
                      setSelectedGrade(g.grade);
                      setRegimeFilter56('all');
                    }}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        /* NÍVEL 1 — 3 PASTAS COMPACTAS CENTRADAS */
        <div className="pt-8 sm:pt-12 pb-12">
          <div className="max-w-[700px] mx-auto grid grid-cols-1 sm:grid-cols-3 gap-7 sm:gap-8 items-center">
            {kindSummaries.map(({ kind, meta, summaryLine }) => (
              <MaterialFolderCard
                key={kind}
                title={meta.label}
                subtitle={summaryLine}
                onClick={() => setSelectedKind(kind)}
              />
            ))}
          </div>
        </div>
      )}

      {/* MODAL DE FORNECIMENTO (3 separadores) */}
      {false && supplyOpen && (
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
                      className="flex-1 min-w-0 h-11 px-4 rounded-xl bg-[#F2F2F7] text-sm text-[#232529] border border-transparent focus:border-[#E05A4F] focus:bg-white focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={extLoading}
                      className="px-4 h-11 rounded-xl bg-[#E05A4F] text-white text-sm font-semibold hover:bg-[#C94237] disabled:opacity-60 cursor-pointer shrink-0 inline-flex items-center gap-1.5"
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
                            {res.alreadyInLibrary ? ', Já existe no acervo' : ''}
                          </p>
                          <p className="text-sm font-bold text-[#232529] line-clamp-2">{res.title}</p>
                          {res.snippet && (
                            <p className="text-xs text-[#6E6E73] line-clamp-2 mt-1">{res.snippet}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handlePickExternalResult(res)}
                          className="px-3 py-1.5 rounded-full bg-white border border-black/[0.08] text-xs font-semibold text-[#232529] hover:border-[#E05A4F] hover:text-[#E05A4F] shrink-0 cursor-pointer"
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
                        className="w-full h-11 px-3.5 rounded-xl bg-[#F2F2F7] text-sm text-[#232529] focus:bg-white focus:outline-none border border-transparent focus:border-[#E05A4F]"
                      />
                    </label>

                    <label className="block">
                      <span className="text-xs font-semibold text-[#6E6E73] block mb-1">Tipo</span>
                      <select
                        value={formKind}
                        onChange={(e) => setFormKind(e.target.value as InideMaterialKind)}
                        className="w-full h-11 px-3 rounded-xl bg-[#F2F2F7] text-sm text-[#232529] focus:bg-white focus:outline-none border border-transparent focus:border-[#E05A4F]"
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
                        className="w-full h-11 px-3.5 rounded-xl bg-[#F2F2F7] text-sm text-[#232529] focus:bg-white focus:outline-none border border-transparent focus:border-[#E05A4F]"
                      />
                    </label>

                    <label className="block">
                      <span className="text-xs font-semibold text-[#6E6E73] block mb-1">Classe</span>
                      <input
                        type="text"
                        value={formGrade}
                        onChange={(e) => setFormGrade(e.target.value)}
                        placeholder="Ex: 1.ª Classe, Pré-Escolar"
                        className="w-full h-11 px-3.5 rounded-xl bg-[#F2F2F7] text-sm text-[#232529] focus:bg-white focus:outline-none border border-transparent focus:border-[#E05A4F]"
                      />
                    </label>

                    <label className="block">
                      <span className="text-xs font-semibold text-[#6E6E73] block mb-1">Nível / Ciclo</span>
                      <select
                        value={formCycle}
                        onChange={(e) => setFormCycle(e.target.value as InideEducationCycle)}
                        className="w-full h-11 px-3 rounded-xl bg-[#F2F2F7] text-sm text-[#232529] focus:bg-white focus:outline-none border border-transparent focus:border-[#E05A4F]"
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
                        className="w-full h-11 px-3.5 rounded-xl bg-[#F2F2F7] text-sm text-[#232529] focus:bg-white focus:outline-none border border-transparent focus:border-[#E05A4F]"
                      />
                    </label>

                    <label className="block">
                      <span className="text-xs font-semibold text-[#6E6E73] block mb-1">Código INIDE</span>
                      <input
                        type="text"
                        value={formCode}
                        onChange={(e) => setFormCode(e.target.value)}
                        className="w-full h-11 px-3.5 rounded-xl bg-[#F2F2F7] text-sm text-[#232529] focus:bg-white focus:outline-none border border-transparent focus:border-[#E05A4F]"
                      />
                    </label>

                    {viewerRole === 'admin' && schoolName && (
                      <label className="block sm:col-span-2">
                        <span className="text-xs font-semibold text-[#6E6E73] block mb-1">Visibilidade</span>
                        <select
                          value={formScope}
                          onChange={(e) => setFormScope(e.target.value as 'rede' | 'escola')}
                          className="w-full h-11 px-3 rounded-xl bg-[#F2F2F7] text-sm text-[#232529] focus:bg-white focus:outline-none border border-transparent focus:border-[#E05A4F]"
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
                          className="w-full h-11 px-3.5 rounded-xl bg-[#F2F2F7] text-sm text-[#232529] focus:bg-white focus:outline-none border border-transparent focus:border-[#E05A4F]"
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
                            <p className="text-xs text-[#232529] font-semibold mt-2">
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
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-[#E05A4F] text-white text-xs sm:text-sm font-semibold hover:bg-[#C94237] disabled:opacity-60 cursor-pointer"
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
