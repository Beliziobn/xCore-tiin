import React, { useState, useEffect, useMemo, useRef } from 'react';
import { SigreDatePicker } from '../ui/SigreDatePicker';
import { ModalShell, SigreIcon, SoftTableShell, ActionProgressButton } from '../ui/SigrePrimitives';
import { useSaveFeedback } from '../ui/SaveFeedbackProvider';
import { triggerHaptic } from '../../utils/haptics';
import { A4ScaledPreviewShell } from '../documents/A4ScaledPreviewShell';
import { useVisualViewportKeyboard } from '../../hooks/useVisualViewportKeyboard';
import { getUserFriendlyExportError } from '../../utils/safeDynamicImport';
import emblemAngolaImg from '../../assets/images/Emblem_of_Angola.svg.webp';
import {
  GuiaColocacaoRecord,
  GuiaColocacaoTratamento,
  GUIA_COLOCACAO_TRATAMENTO_OPTIONS,
  resolveGuiaColocacaoTratamento,
  GRAUS_COLOCACAO_SUGGESTIONS,
  ESCOLAS_COLOCACAO_SUGGESTIONS,
  getTodayIsoColocacao,
  formatColocacaoDateExtenso,
  formatColocacaoDateShort,
  formatCategoriaGrauColocacao,
  getStoredGuiaColocacaoRecords,
  mergeGuiaColocacaoCloudSnapshot,
  syncGuiaColocacaoFromServer,
  saveGuiaColocacaoRecord,
  deleteGuiaColocacaoRecord,
  findDuplicateGuiaColocacao,
} from '../../utils/guiaColocacaoStorage';
import {
  downloadGuiaColocacaoPdf,
  printSinglePageA4Clean,
} from '../../utils/declaracaoPdfGenerator';
import type { UserAccount } from '../../types';
import { submitQuickServiceRequest } from '../../utils/quickServicesStorage';
import { subscribeToGuiasColocacao } from '../../utils/firestoreSync';
import { areSameCanonicalSchool } from '../../utils/schoolMatcher';
import { MobileFilterChips, NativeActionButton, NativeActionButtons } from '../mobile-native';
import { safeArray } from '../../utils/gradeDataSanitizer';

export interface GuiaColocacaoSectionProps {
  isLoggedIn?: boolean;
  currentUser?: UserAccount | null;
}

interface GuiaColocacaoFormState {
  id?: string;
  criado?: string;

  // I. Guia
  num: string;
  ano: string;

  // II. Agente / Professor
  trat: GuiaColocacaoTratamento;
  nome: string;
  cat: string;
  grau: string;
  agente: string;

  // III. Colocação e Emissão
  escola: string;
  local: string;
  data: string;
  dir: string;
  prov: string;
  mun: string;
}

const VALIDATION_MESSAGES: Record<string, string> = {
  ano: 'Use 4 dígitos, como 2026.',
  nome: 'Escreva o nome completo do professor.',
  cat: 'Indique a categoria profissional.',
  grau: 'Indique o grau (ex.: 13º Grau).',
  agente: 'Indique o número de agente (apenas algarismos).',
  escola: 'Indique a escola de destino.',
  local: 'Indique o local de emissão.',
  data: 'Escolha a data de emissão.',
  dir: 'Indique o nome do Director Municipal.',
};

const REQUIRED_FIELDS = [
  'ano',
  'nome',
  'cat',
  'grau',
  'agente',
  'escola',
  'local',
  'data',
  'dir',
] as const;

function getInitialColocacaoFormState(): GuiaColocacaoFormState {
  const today = getTodayIsoColocacao();
  const currentYear = String(new Date().getFullYear());

  return {
    num: '',
    ano: currentYear,
    trat: 'M',
    nome: '',
    cat: 'P.E.P.E.S.',
    grau: '13º Grau',
    agente: '',
    escola: '',
    local: 'Quêssua',
    data: today,
    dir: 'Belízio Miguel dos Santos António',
    prov: 'Malanje',
    mun: 'Quêssua',
  };
}

export const GuiaColocacaoSection: React.FC<GuiaColocacaoSectionProps> = ({
  isLoggedIn = false,
  currentUser,
}) => {
  const isAdminOrDirector = Boolean(
    isLoggedIn &&
      currentUser &&
      (currentUser.role === 'admin' || currentUser.role === 'diretor')
  );

  const [records, setRecords] = useState<GuiaColocacaoRecord[]>(() =>
    getStoredGuiaColocacaoRecords()
  );
  const [formData, setFormData] = useState<GuiaColocacaoFormState>(() =>
    getInitialColocacaoFormState()
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [formErrorBanner, setFormErrorBanner] = useState<string | null>(null);
  const [submittedRecord, setSubmittedRecord] = useState<GuiaColocacaoRecord | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [anoFilter, setAnoFilter] = useState('ALL');
  const [recordToDelete, setRecordToDelete] = useState<GuiaColocacaoRecord | null>(null);
  const { notifySuccess, notifyInfo, notifyError } = useSaveFeedback();
  const { isKeyboardOpen } = useVisualViewportKeyboard();
  const [downloadingRecordId, setDownloadingRecordId] = useState<string | null>(null);
  const handleDownloadRowPdf = async (rec: GuiaColocacaoRecord) => {
    if (downloadingRecordId) return;
    triggerHaptic('selection');
    setSubmittedRecord(rec);
    setDownloadingRecordId(rec.id);
    try {
      await downloadGuiaColocacaoPdf(rec);
      triggerHaptic('success');
      notifySuccess(`Guia de Colocação de ${rec.nome} transferida em PDF.`);
    } catch (err) {
      triggerHaptic('warning');
      notifyError(getUserFriendlyExportError(err, 'Não foi possível gerar o PDF. Tente novamente ou utilize Imprimir A4.'));
    } finally {
      setDownloadingRecordId(null);
    }
  };
  const [colocacaoSubView, setColocacaoSubView] = useState<'database' | 'preview' | 'form'>('form');

  // Combobox state for Escola de destino
  const [showSchoolSuggestions, setShowSchoolSuggestions] = useState(false);
  const schoolDropdownRef = useRef<HTMLDivElement>(null);

  const todayISO = useMemo(() => getTodayIsoColocacao(), []);

  const showToast = (msg: string) => {
    notifySuccess(msg);
  };

  const reloadRecords = () => {
    setRecords(getStoredGuiaColocacaoRecords());
  };

  useEffect(() => {
    reloadRecords();
    syncGuiaColocacaoFromServer()
      .then(() => reloadRecords())
      .catch((err) => console.error('[GuiaColocacao] Erro ao sincronizar guias de colocação:', err));
    const unsub = subscribeToGuiasColocacao(
      (cloudRecords) => {
        const merged = mergeGuiaColocacaoCloudSnapshot(cloudRecords);
        setRecords(merged);
      },
      (err) => {
        console.error('[GuiaColocacao] Erro no listener onSnapshot:', err);
      }
    );
    const handleUpdated = () => reloadRecords();
    window.addEventListener('sigre-guia-colocacao-updated', handleUpdated);
    window.addEventListener('sigre-data-synced', handleUpdated);
    window.addEventListener('storage', handleUpdated);
    return () => {
      unsub();
      window.removeEventListener('sigre-guia-colocacao-updated', handleUpdated);
      window.removeEventListener('sigre-data-synced', handleUpdated);
      window.removeEventListener('storage', handleUpdated);
    };
  }, []);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        schoolDropdownRef.current &&
        !schoolDropdownRef.current.contains(event.target as Node)
      ) {
        setShowSchoolSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  // Consolidate all schools (official suggestions + stored records + admin schools)
  const allAvailableSchools = useMemo(() => {
    const set = new Set<string>(ESCOLAS_COLOCACAO_SUGGESTIONS);
    records.forEach((r) => {
      if (r.escola && r.escola.trim()) set.add(r.escola.trim());
    });
    try {
      const saved = localStorage.getItem('ucore_admin_schools');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          parsed.forEach((s: any) => {
            if (s?.name && s.name.trim()) set.add(s.name.trim());
          });
        }
      }
    } catch {}
    return Array.from(set);
  }, [records]);

  const schoolSuggestions = useMemo(() => {
    const q = (formData.escola || '').trim().toLowerCase();
    if (!q) return allAvailableSchools;
    return allAvailableSchools.filter((school) => school.toLowerCase().includes(q));
  }, [formData.escola, allAvailableSchools]);

  const isExactRegisteredSchool = useMemo(() => {
    const q = (formData.escola || '').trim().toLowerCase();
    if (!q) return false;
    return allAvailableSchools.some((s) => s.toLowerCase() === q);
  }, [formData.escola, allAvailableSchools]);

  // Live preview record derived from current formData (or submittedRecord if explicitly viewing one)
  const livePreviewRecord: GuiaColocacaoRecord = useMemo(() => {
    if (submittedRecord) return submittedRecord;

    return {
      id: formData.id || 'preview-live',
      criado: formData.criado || todayISO,
      num: formData.num.trim(),
      ano: formData.ano.trim() || '2026',
      trat: formData.trat || 'M',
      nome: formData.nome.trim() || '[nome completo]',
      cat: formData.cat.trim() || 'P.E.P.E.S.',
      grau: formData.grau.trim() || '13º Grau',
      agente: formData.agente.trim() || '[nº de agente]',
      escola: formData.escola.trim() || '[escola de destino]',
      local: formData.local.trim() || 'Quêssua',
      data: formData.data.trim() || todayISO,
      dir: formData.dir.trim() || 'Belízio Miguel dos Santos António',
      prov: formData.prov.trim() || 'Malanje',
      mun: formData.mun.trim() || 'Quêssua',
    };
  }, [formData, submittedRecord, todayISO]);

  // Real-time duplicate check in Guia de Colocação database (only for new registrations)
  const duplicateWarning = useMemo(() => {
    if (formData.id) return null;
    if (!formData.agente.trim() && !formData.num.trim()) return null;
    const dup = findDuplicateGuiaColocacao(
      formData.agente,
      formData.escola,
      formData.data,
      formData.num,
      formData.ano,
      formData.id
    );
    return dup.isDuplicate ? dup : null;
  }, [formData.agente, formData.escola, formData.data, formData.num, formData.ano, formData.id, records]);

  const validateSingleField = (
    field: keyof GuiaColocacaoFormState,
    data: GuiaColocacaoFormState
  ): string => {
    const val = String(data[field] ?? '').trim();
    if ((REQUIRED_FIELDS as readonly string[]).includes(field) && !val) {
      return VALIDATION_MESSAGES[field] || 'Campo obrigatório.';
    }
    if (field === 'ano' && val && !/^\d{4}$/.test(val)) {
      return VALIDATION_MESSAGES.ano;
    }
    if (field === 'agente' && val && !/^\d{3,14}$/.test(val.replace(/\s+/g, ''))) {
      return 'O número de agente deve conter apenas algarismos.';
    }
    return '';
  };

  const handleFieldChange = (field: keyof GuiaColocacaoFormState, value: string) => {
    if (submittedRecord) {
      setSubmittedRecord(null);
    }

    setFormData((prev) => {
      const next = { ...prev, [field]: value };
      if (touched[field] || errors[field]) {
        const err = validateSingleField(field, next);
        setErrors((prevErr) => ({ ...prevErr, [field]: err }));
      }
      return next;
    });
  };

  const handleFieldBlur = (field: keyof GuiaColocacaoFormState) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
    const err = validateSingleField(field, formData);
    setErrors((prev) => ({ ...prev, [field]: err }));
  };

  const handleResetForm = () => {
    setFormData(getInitialColocacaoFormState());
    setErrors({});
    setTouched({});
    setFormErrorBanner(null);
    setSubmittedRecord(null);
    setColocacaoSubView('form');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const newErrors: Record<string, string> = {};
    let firstInvalidId: string | null = null;

    for (const f of REQUIRED_FIELDS) {
      const err = validateSingleField(f, formData);
      if (err) {
        newErrors[f] = err;
        if (!firstInvalidId) firstInvalidId = `f-colocacao-${f}`;
      }
    }

    setErrors(newErrors);
    if (firstInvalidId) {
      setFormErrorBanner('Verifique os campos assinalados a vermelho antes de concluir.');
      const el = document.getElementById(firstInvalidId);
      if (el) el.focus();
      return;
    }

    setFormErrorBanner(null);

    const catGrau = formatCategoriaGrauColocacao(formData.cat, formData.grau);

    // Non-admin/non-director users submit a request to the Municipal Administration
    if (!isAdminOrDirector) {
      const fullColocacaoRecord = {
        id: formData.id,
        num: formData.num.trim(),
        ano: formData.ano.trim(),
        trat: formData.trat,
        nome: formData.nome.trim(),
        cat: formData.cat.trim(),
        grau: formData.grau.trim(),
        agente: formData.agente.trim(),
        escola: formData.escola.trim(),
        local: formData.local.trim() || 'Quêssua',
        data: formData.data.trim(),
        dir: formData.dir.trim(),
        prov: formData.prov.trim() || 'Malanje',
        mun: formData.mun.trim() || 'Quêssua',
      };
      const tratInfo = resolveGuiaColocacaoTratamento(formData.trat);
      await submitQuickServiceRequest({
        serviceType: 'GUIA_COLOCACAO',
        title: `Guia de Colocação - ${formData.nome.trim()}`,
        requesterName: formData.nome.trim(),
        requesterPhone: '',
        requesterRoleTitle: tratInfo.roleTitle,
        targetSchoolName: formData.escola.trim(),
        details: {
          employeeName: formData.nome.trim(),
          employeeAgente: formData.agente.trim(),
          employeeSchoolOrDepartment: formData.escola.trim(),
          employeeCategory: catGrau,
          referenceMonthYear: formData.data.trim(),
          purpose: `Reiniciar as suas funções de ${tratInfo.funcao}`,
          tratamento: formData.trat,
          grau: formData.grau.trim(),
          dataEmissao: formData.data.trim(),
          director: formData.dir.trim(),
          notes: `Pedido de Guia de Colocação N.º ${formData.num.trim() || 'S/N'}/${formData.ano.trim()} para colocação na escola ${formData.escola.trim()}.`,
          sigreGuiaColocacao: fullColocacaoRecord,
        },
      });
      triggerHaptic('success');
      handleResetForm();
      showToast(
        'O seu pedido de Guia de Colocação foi enviado com sucesso para a Administração Municipal (DME)!'
      );
      return;
    }

    const saveRes = saveGuiaColocacaoRecord({
      id: formData.id,
      num: formData.num.trim(),
      ano: formData.ano.trim(),
      trat: formData.trat,
      nome: formData.nome.trim(),
      cat: formData.cat.trim(),
      grau: formData.grau.trim(),
      agente: formData.agente.trim(),
      escola: formData.escola.trim(),
      local: formData.local.trim() || 'Quêssua',
      data: formData.data.trim(),
      dir: formData.dir.trim(),
      prov: formData.prov.trim() || 'Malanje',
      mun: formData.mun.trim() || 'Quêssua',
    });

    reloadRecords();
    setSubmittedRecord(saveRes.record);
    setColocacaoSubView('preview');
    triggerHaptic('success');
    showToast(
      formData.id
        ? `Guia de Colocação de ${saveRes.record.nome} actualizada!`
        : `Guia de Colocação de ${saveRes.record.nome} registada com sucesso!`
    );
  };

  const handleExportCsv = () => {
    if (!records.length) {
      notifyInfo('Não há guias para descarregar.');
      return;
    }
    const cols: (keyof GuiaColocacaoRecord)[] = [
      'num',
      'ano',
      'trat',
      'nome',
      'cat',
      'grau',
      'agente',
      'escola',
      'local',
      'data',
      'dir',
      'prov',
      'mun',
      'criado',
    ];
    const esc = (v: unknown) => {
      const s = v == null ? '' : String(v);
      return `"${s.replace(/"/g, '""')}"`;
    };
    const csv =
      '\uFEFF' +
      cols.join(';') +
      '\n' +
      records.map((r) => cols.map((c) => esc(r[c])).join(';')).join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'guias-colocacao.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Lista de Guias de Colocação (CSV) exportada com sucesso.');
  };

  const handleEditRecord = (r: GuiaColocacaoRecord) => {
    setFormData({
      id: r.id,
      criado: r.criado,
      num: r.num || '',
      ano: r.ano || '2026',
      trat: r.trat || 'M',
      nome: r.nome,
      cat: r.cat || 'P.E.P.E.S.',
      grau: r.grau || '13º Grau',
      agente: r.agente,
      escola: r.escola,
      local: r.local || 'Quêssua',
      data: r.data || todayISO,
      dir: r.dir || 'Belízio Miguel dos Santos António',
      prov: r.prov || 'Malanje',
      mun: r.mun || 'Quêssua',
    });
    setSubmittedRecord(null);
    setErrors({});
    setFormErrorBanner(null);
    setColocacaoSubView('form');
    showToast(`Guia de Colocação de ${r.nome} carregada para edição.`);
  };

  const scopedRecords = useMemo(() => {
    const isAdmin = Boolean(isLoggedIn && currentUser?.role === 'admin');
    const userSchool = (currentUser?.schoolName || '').trim();
    return isAdmin
      ? records
      : userSchool
      ? records.filter((r) => {
          const recSchool = (r.escola || '').trim();
          return recSchool ? areSameCanonicalSchool({ name: recSchool }, { name: userSchool }) : false;
        })
      : [];
  }, [records, isLoggedIn, currentUser?.role, currentUser?.schoolName]);

  const yearChips = useMemo(() => {
    const counts = new Map<string, number>();
    scopedRecords.forEach((r) => {
      const y = (r.ano || '').trim();
      if (y) counts.set(y, (counts.get(y) || 0) + 1);
    });
    const list: { id: string; label: string; count?: number }[] = [
      { id: 'ALL', label: 'Todos', count: scopedRecords.length },
    ];
    Array.from(counts.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .forEach(([yr, cnt]) => {
        list.push({ id: yr, label: yr, count: cnt });
      });
    return list;
  }, [scopedRecords]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedRecords.filter((r) => {
      if (anoFilter !== 'ALL' && (r.ano || '').trim() !== anoFilter) return false;
      if (!q) return true;
      return [r.num, r.ano, r.nome, r.agente, r.cat, r.grau, r.escola, r.local, r.dir]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [scopedRecords, searchQuery, anoFilter]);

  const pillInputClass = (hasError?: boolean) =>
    `w-full min-h-[50px] md:min-h-0 h-auto md:h-11 px-4 rounded-[12px] md:rounded-[14px] border bg-[#FFFFFF] text-[16px] text-[#1E2024] placeholder:text-[#6E6E73] outline-none transition-all ${
      hasError
        ? 'border-[#E05A4F] bg-[#E05A4F]/5 focus:border-2 focus:border-[#E05A4F] focus:ring-2 focus:ring-[#E05A4F]/15'
        : 'border-[#E8E8ED] focus:bg-[#FFFFFF] focus:border-2 focus:border-[#E05A4F] focus:ring-2 focus:ring-[#1E2024]/10'
    }`;

  return (
    <div id="guia-colocacao-module" className="w-full space-y-6 animate-in fade-in duration-150">
      {/* ================================================================= */}
      {/* EXEMPLAR HEADER: Circular Icon + Title + Actions + Hairline       */}
      {/* ================================================================= */}
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#E8E8ED]">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-full bg-[#F3F5F8] flex items-center justify-center text-[#1E2024] shrink-0">
            <SigreIcon name="location_on" size={20} />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-[#1E2024] tracking-tight">
              Guia de Colocação
            </h1>
          </div>
        </div>

        {isAdminOrDirector ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                handleResetForm();
              }}
              className="h-10 px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-xs font-semibold text-[#1E2024] flex items-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer"
            >
              <SigreIcon name="add" size={14} />
              <span>Novo Registo</span>
            </button>
            <ActionProgressButton
              type="button"
              variant="primary"
              size="md"
              icon="download"
              actionKey="guia-colocacao-pdf-top"
              busyLabel="A gerar..."
              onClick={() => downloadGuiaColocacaoPdf(livePreviewRecord)}
            >
              Transferir PDF
            </ActionProgressButton>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                printSinglePageA4Clean('guia-colocacao-a4-sheet');
              }}
              className="h-10 px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1E2024] text-xs font-semibold flex items-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer"
            >
              <SigreIcon name="print" size={14} />
              <span>Imprimir A4</span>
            </button>
          </div>
        ) : (
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#F3F5F8] text-[#1E2024] border border-[#E8E8ED] text-xs font-bold">
            <SigreIcon name="verified_user" size={14} className="text-[#E05A4F]" />
            <span>Envio Directo para a Administração Municipal</span>
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* BARRA DE OPÇÕES NO TOPO: Base de Dados | Pré-visualização | Formulário */}
      {/* ================================================================= */}
      {isAdminOrDirector && (
        <div className="no-print flex flex-wrap items-center gap-1.5 sm:gap-2 bg-[#FFFFFF] p-1.5 sm:p-2 rounded-[20px] sm:rounded-full border border-[#E8E8ED] shadow-[var(--shadow-soft-pill)] w-full sm:w-fit">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              setColocacaoSubView('database');
            }}
            className={`flex-1 sm:flex-initial justify-center h-10 px-3.5 sm:px-5 rounded-full text-xs sm:text-sm font-semibold flex items-center gap-2 transition-all active:scale-[0.97] cursor-pointer whitespace-nowrap ${
              colocacaoSubView === 'database'
                ? 'bg-[#F3F5F8] text-[#1E2024] font-bold'
                : 'text-[#6E6E73] hover:text-[#1E2024] hover:bg-[#F3F5F8]'
            }`}
          >
            <SigreIcon name="database" size={16} className="shrink-0" />
            <span>Base de Dados ({records.length})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              setColocacaoSubView('preview');
            }}
            className={`flex-1 sm:flex-initial justify-center h-10 px-3.5 sm:px-5 rounded-full text-xs sm:text-sm font-semibold flex items-center gap-2 transition-all active:scale-[0.97] cursor-pointer whitespace-nowrap ${
              colocacaoSubView === 'preview'
                ? 'bg-[#F3F5F8] text-[#1E2024] font-bold'
                : 'text-[#6E6E73] hover:text-[#1E2024] hover:bg-[#F3F5F8]'
            }`}
          >
            <SigreIcon name="description" size={16} className="shrink-0" />
            <span>Pré-visualização</span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              setColocacaoSubView('form');
            }}
            className={`flex-1 sm:flex-initial justify-center h-10 px-3.5 sm:px-5 rounded-full text-xs sm:text-sm font-semibold flex items-center gap-2 transition-all active:scale-[0.97] cursor-pointer whitespace-nowrap ${
              colocacaoSubView === 'form'
                ? 'bg-[#F3F5F8] text-[#1E2024] font-bold'
                : 'text-[#6E6E73] hover:text-[#1E2024] hover:bg-[#F3F5F8]'
            }`}
          >
            <SigreIcon name="edit" size={16} className="shrink-0" />
            <span>Formulário</span>
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* OPÇÃO 1: BASE DE DADOS DA GUIA DE COLOCAÇÃO                       */}
      {/* ================================================================= */}
      {colocacaoSubView === 'database' && (
        <section
          id="guia-colocacao-admin-list"
          className="no-print bg-[#FFFFFF] rounded-[28px] border border-[#E8E8ED] shadow-[var(--shadow-soft-card)] p-4 sm:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-[#F3F5F8] flex items-center justify-center text-[#1E2024]">
                <SigreIcon name="database" size={16} />
              </div>
              <h2 className="text-sm sm:text-base font-bold text-[#1E2024]">
                Registos ({records.length})
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="relative w-full sm:w-64">
                <SigreIcon name="search" size={16} className="text-[#6E6E73] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Pesquisar professor, guia, agente ou escola..."
                  aria-label="Pesquisar registos de guia de colocação"
                  className="w-full min-h-[48px] h-12 pl-10 pr-3.5 rounded-full border border-[#E8E8ED] bg-[#FFFFFF] text-[16px] text-[#1E2024] placeholder:text-[#6E6E73] outline-none focus:bg-[#FFFFFF] focus:border-2 focus:border-[#E05A4F]"
                />
              </div>

              {records.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('success');
                    handleExportCsv();
                  }}
                  className="min-h-[48px] h-12 px-3.5 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-xs font-semibold text-[#1E2024] inline-flex items-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer"
                >
                  <SigreIcon name="download" size={14} />
                  <span>Exportar CSV</span>
                </button>
              )}
            </div>
          </div>

          {yearChips.length > 1 && (
            <div className="md:hidden">
              <MobileFilterChips
                chips={yearChips}
                activeId={anoFilter}
                onChange={setAnoFilter}
              />
            </div>
          )}

          {/* Mobile Compact Cards (< 768px) */}
          <div className="md:hidden space-y-3">
            {safeArray(filteredRecords).length === 0 ? (
              <div className="p-6 text-center text-sm text-[#6E6E73] bg-[#F3F5F8] rounded-[16px] border border-[#E8E8ED]">
                Ainda não há guias registadas. Preencha o formulário e escolha Guardar.
              </div>
            ) : (
              safeArray(filteredRecords).map((r) => (
                <div
                  key={r.id}
                  className={`rounded-[16px] bg-[#FFFFFF] border shadow-[var(--shadow-soft-card)] p-4 space-y-3 ${
                    formData.id === r.id || submittedRecord?.id === r.id
                      ? 'border-[#E05A4F] ring-1 ring-[#E05A4F]/20'
                      : 'border-[#E8E8ED]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-[16px] font-semibold text-[#1E2024] leading-snug break-words">
                        {r.nome}
                      </h3>
                      <p className="text-xs text-[#6E6E73] mt-0.5 truncate">
                        {formatCategoriaGrauColocacao(r.cat, r.grau)}
                      </p>
                    </div>
                    <span className="shrink-0 px-2.5 py-1 rounded-full text-[11px] font-mono font-semibold bg-[#F3F5F8] text-[#1E2024]">
                      {r.num || '—'}/{r.ano}
                    </span>
                  </div>

                  <div className="space-y-1 text-xs text-[#1E2024]">
                    <p className="font-mono">
                      Agente <strong className="text-[#1E2024]">{r.agente}</strong> ·{' '}
                      {formatColocacaoDateShort(r.data)}
                    </p>
                    <p className="text-[#6E6E73] line-clamp-1">{r.escola}</p>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#E8E8ED]">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        handleEditRecord(r);
                        setColocacaoSubView('preview');
                      }}
                      className="min-h-[44px] px-3 rounded-[12px] bg-[#F3F5F8] text-[#1E2024] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer"
                    >
                      <SigreIcon name="visibility" size={16} />
                      <span>Ver Documento</span>
                    </button>
                    <button
                      type="button"
                      disabled={downloadingRecordId === r.id}
                      onClick={() => handleDownloadRowPdf(r)}
                      className="min-h-[44px] px-3 rounded-[12px] bg-[#E05A4F] disabled:opacity-55 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer"
                    >
                      <SigreIcon name={downloadingRecordId === r.id ? 'progress_activity' : 'download'} spinning={downloadingRecordId === r.id} size={16} />
                      <span>{downloadingRecordId === r.id ? 'A gerar...' : 'PDF'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        handleEditRecord(r);
                      }}
                      className="min-h-[44px] px-3 rounded-[12px] border border-[#E8E8ED] bg-white text-[#1E2024] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer"
                    >
                      <SigreIcon name="edit" size={16} />
                      <span>Editar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('warning');
                        setRecordToDelete(r);
                      }}
                      className="min-h-[44px] px-3 rounded-[12px] border border-[#E05A4F]/30 bg-[#E05A4F]/5 text-[#E05A4F] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer"
                    >
                      <SigreIcon name="delete" size={16} />
                      <span>Eliminar</span>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <SoftTableShell className="hidden md:block">
            <div className="max-h-[460px] overflow-y-auto">
              <table className="w-full border-collapse text-xs min-w-[780px]">
                <thead className="sticky top-0 z-10 bg-[#F3F5F8]">
                  <tr>
                    <th className="text-left px-3.5 py-2.5 border-b border-[#E8E8ED] font-semibold text-[#6E6E73]">
                      Guia
                    </th>
                    <th className="text-left px-3.5 py-2.5 border-b border-[#E8E8ED] font-semibold text-[#6E6E73]">
                      Professor
                    </th>
                    <th className="text-left px-3.5 py-2.5 border-b border-[#E8E8ED] font-semibold text-[#6E6E73]">
                      Categoria
                    </th>
                    <th className="text-left px-3.5 py-2.5 border-b border-[#E8E8ED] font-semibold text-[#6E6E73]">
                      Agente
                    </th>
                    <th className="text-left px-3.5 py-2.5 border-b border-[#E8E8ED] font-semibold text-[#6E6E73]">
                      Escola de Destino
                    </th>
                    <th className="text-left px-3.5 py-2.5 border-b border-[#E8E8ED] font-semibold text-[#6E6E73]">
                      Data
                    </th>
                    <th className="text-right px-3.5 py-2.5 border-b border-[#E8E8ED] font-semibold text-[#6E6E73]">
                      Acções
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E8ED]">
                  {filteredRecords.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-[#6E6E73]">
                        Ainda não há guias registadas. Preencha o formulário e escolha Guardar.
                      </td>
                    </tr>
                  ) : (
                    filteredRecords.map((r) => (
                      <tr
                        key={r.id}
                        className={`hover:bg-[#F3F5F8] transition-colors ${
                          formData.id === r.id || submittedRecord?.id === r.id
                            ? 'bg-[#F3F5F8]/70'
                            : ''
                        }`}
                      >
                        <td className="px-3.5 py-2.5 font-mono text-xs whitespace-nowrap font-semibold text-[#1E2024]">
                          {r.num || '—'}/{r.ano}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap font-bold text-[#1E2024]">
                          {r.nome}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap text-[#1E2024]">
                          {formatCategoriaGrauColocacao(r.cat, r.grau)}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono text-xs whitespace-nowrap text-[#1E2024]">
                          {r.agente}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap text-[#1E2024] max-w-[260px] truncate">
                          {r.escola}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap text-[#1E2024]">
                          {formatColocacaoDateShort(r.data)}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic('selection');
                                handleEditRecord(r);
                                setColocacaoSubView('preview');
                              }}
                              className="px-2.5 py-1 rounded-full bg-[#F3F5F8] text-[#1E2024] text-[11px] font-semibold hover:bg-[#E8E8ED] transition-all active:scale-[0.97] cursor-pointer inline-flex items-center gap-1"
                              title="Ver pré-visualização da guia de colocação"
                            >
                              <SigreIcon name="visibility" size={12} />
                              <span>Ver Documento</span>
                            </button>
                            <button
                              type="button"
                              disabled={downloadingRecordId === r.id}
                              onClick={() => handleDownloadRowPdf(r)}
                              className="px-2.5 py-1 rounded-full bg-[#E05A4F] disabled:opacity-55 text-white text-[11px] font-semibold hover:brightness-95 transition-all active:scale-[0.97] cursor-pointer inline-flex items-center gap-1"
                              title="Transferir PDF (1 Página A4)"
                            >
                              <SigreIcon name={downloadingRecordId === r.id ? 'progress_activity' : 'download'} spinning={downloadingRecordId === r.id} size={12} />
                              <span>{downloadingRecordId === r.id ? '...' : 'PDF'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic('selection');
                                handleEditRecord(r);
                              }}
                              className="p-1.5 rounded-full border border-[#E8E8ED] text-[#1E2024] hover:bg-[#F3F5F8] transition-all active:scale-[0.97] cursor-pointer"
                              title="Editar no formulário"
                            >
                              <SigreIcon name="edit" size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic('warning');
                                setRecordToDelete(r);
                              }}
                              className="p-1.5 rounded-full border border-[#E05A4F]/30 text-[#E05A4F] hover:bg-[#E05A4F]/10 transition-all active:scale-[0.97] cursor-pointer"
                              title="Eliminar registo"
                            >
                              <SigreIcon name="delete" size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </SoftTableShell>
        </section>
      )}

      {/* ================================================================= */}
      {/* OPÇÃO 2: PRÉ-VISUALIZAÇÃO DO DOCUMENTO SENDO PREENCHIDO (A4)      */}
      {/* ================================================================= */}
      <section
        id="guia-colocacao-live-preview-panel"
        aria-live="polite"
        className={`${
          colocacaoSubView === 'preview' ? 'block' : 'hidden print:block'
        } bg-[#FFFFFF] rounded-[28px] border border-[#E8E8ED] shadow-[var(--shadow-soft-card)] p-5 sm:p-6 space-y-4 print:border-0 print:p-0 print:shadow-none`}
      >
        <div className="no-print flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E8E8ED]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-[#F3F5F8] flex items-center justify-center text-[#1E2024]">
              <SigreIcon name="description" size={16} />
            </div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm sm:text-base font-bold text-[#1E2024]">
                Pré-visualização A4
              </h2>
              <span className="text-xs font-semibold text-[#6E6E73]">— {livePreviewRecord.nome}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Seleccionar tratamento na pré-visualização"
              value={livePreviewRecord.trat}
              onChange={(e) => {
                triggerHaptic('selection');
                handleFieldChange('trat', e.target.value as GuiaColocacaoTratamento);
              }}
              className="min-h-[48px] h-12 px-3 rounded-full bg-[#FFFFFF] border border-[#E8E8ED] text-[16px] font-semibold text-[#1E2024] cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#1E2024]/10"
            >
              {GUIA_COLOCACAO_TRATAMENTO_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <ActionProgressButton
              type="button"
              variant="primary"
              size="sm"
              icon="download"
              actionKey="guia-colocacao-pdf-preview"
              busyLabel="A gerar..."
              onClick={() => downloadGuiaColocacaoPdf(livePreviewRecord)}
              className="hidden md:inline-flex"
            >
              Transferir PDF
            </ActionProgressButton>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                printSinglePageA4Clean('guia-colocacao-a4-sheet');
              }}
              className="hidden md:inline-flex h-9 px-3.5 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1E2024] text-xs font-semibold items-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer"
            >
              <SigreIcon name="print" size={14} />
              <span>Imprimir A4</span>
            </button>
          </div>
        </div>

        <A4ScaledPreviewShell
          orientation="portrait"
          title="Guia de Colocação (A4)"
          onPrint={() => printSinglePageA4Clean('guia-colocacao-a4-sheet')}
        >
          <div
            id="guia-colocacao-a4-sheet"
            className="bg-white w-[794px] max-w-none p-10 md:px-[20mm] md:py-[14mm] border border-[#E8E8ED] print:border-0 print:w-full print:max-w-none shadow-[var(--shadow-soft-card)] print:shadow-none text-black mx-auto"
            style={{ fontFamily: "'Times New Roman', Times, Georgia, serif" }}
          >
            <div style={{ lineHeight: 1.5 }}>
              <div className="a4-header-block">
                <div className="flex justify-center">
                  <img
                    src={emblemAngolaImg}
                    alt="Insígnia da República de Angola"
                    className="a4-emblem-img"
                  />
                </div>
                <p className="a4-republic-title">REPÚBLICA DE ANGOLA</p>
                <p className="a4-inst-line">
                  GOVERNO PROVINCIAL DE {(livePreviewRecord.prov || 'Malanje').toUpperCase()}
                </p>
                {(() => {
                  const mun = livePreviewRecord.mun || 'Quêssua';
                  const prepMun =
                    mun.toLowerCase().includes('quêssua') || mun.toLowerCase().includes('quessua')
                      ? 'DO'
                      : 'DE';
                  return (
                    <>
                      <p className="a4-inst-line">
                        ADMINISTRAÇÃO MUNICIPAL {prepMun} {mun.toUpperCase()}
                      </p>
                      <p className="a4-inst-line">
                        DIRECÇÃO MUNICIPAL DE EDUCAÇÃO {prepMun} {mun.toUpperCase()}
                      </p>
                    </>
                  );
                })()}
              </div>

              <div className="a4-title-wrap">
                <h1>
                  GUIA DE COLOCAÇÃO N.º{' '}
                  {livePreviewRecord.num || (
                    <span className="inline-block w-14 border-b border-black align-baseline" />
                  )}
                  /{livePreviewRecord.ano || String(new Date().getFullYear())}
                </h1>
              </div>

              {(() => {
                const tratInfo = resolveGuiaColocacaoTratamento(livePreviewRecord.trat);
                const tratTexto = tratInfo.bodyText;
                const catGrau =
                  formatCategoriaGrauColocacao(livePreviewRecord.cat, livePreviewRecord.grau) ||
                  '[categoria e grau]';
                const dataExtenso =
                  formatColocacaoDateExtenso(livePreviewRecord.data) || '[data]';
                const mun = livePreviewRecord.mun || 'Quêssua';
                const prepDateMun =
                  mun.toLowerCase().includes('quêssua') || mun.toLowerCase().includes('quessua')
                    ? 'do'
                    : 'de';

                return (
                  <>
                    <div className="a4-body-copy mt-6 space-y-5" style={{ lineHeight: 1.5 }}>
                      <p style={{ lineHeight: 1.5 }}>
                        Por esta Direcção, se faz constar às autoridades a quem o conhecimento
                        desta competir que, segue viagem desta Direcção para{' '}
                        <strong>{livePreviewRecord.escola}</strong>, {tratTexto}{' '}
                        <strong className="a4-cadastrado-nome" style={{ color: '#C94237' }}>{livePreviewRecord.nome}</strong>, com a categoria de{' '}
                        <strong>{catGrau}</strong>, titular de agente nº{' '}
                        <strong>{livePreviewRecord.agente}</strong>, para reiniciar as suas
                        funções de {tratInfo.funcao}.
                      </p>

                      <p
                        className="a4-equals-divider"
                        style={{
                          lineHeight: 1.5,
                          textIndent: 0,
                          textAlign: 'left',
                          margin: '10pt 0',
                          overflow: 'hidden',
                        }}
                      >
                        {[0, 1, 2, 3, 4].map((idx) => (
                          <span
                            key={idx}
                            className="a4-divider-line"
                            style={{
                              display: 'block',
                              width: '100%',
                              overflow: 'hidden',
                              whiteSpace: 'nowrap',
                              textIndent: 0,
                              lineHeight: 1.5,
                            }}
                          >
                            {'='.repeat(120)}
                          </span>
                        ))}
                      </p>

                      <p style={{ lineHeight: 1.5 }}>
                        Para que não lhe ponham impedimento, mandei passar a presente guia que
                        vai por mim assinada e autenticada com o carimbo a óleo, em uso nesta
                        Direcção.
                      </p>
                    </div>

                    <div className="a4-footer-block">
                      <div className="a4-date-line" style={{ textAlign: 'center' }}>
                        <span>
                          <strong>
                            Direcção Municipal de Educação {prepDateMun} {mun},{' '}
                            {livePreviewRecord.local || mun} aos {dataExtenso}.
                          </strong>
                        </span>
                      </div>

                      <div className="flex flex-col items-center justify-center">
                        <div className="a4-sig-container">
                          <p className="a4-sig-role">O Director Municipal</p>
                          <div className="a4-sig-line"></div>
                          {livePreviewRecord.dir && (
                            <p className="a4-sig-name">{livePreviewRecord.dir}</p>
                          )}
                        </div>
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        </A4ScaledPreviewShell>

        <div className={`md:hidden no-print sticky bottom-3 z-20 pt-1 ${isKeyboardOpen ? 'hidden' : ''}`}>
          <div className="bg-white/95 backdrop-blur-xs rounded-[18px] p-2 border border-[#E8E8ED] shadow-[var(--shadow-soft-pill)]">
            <NativeActionButtons direction="row">
              <NativeActionButton
                variant="primary"
                fullWidth
                icon={<SigreIcon name="download" size={16} />}
                onClick={() => handleDownloadRowPdf(livePreviewRecord)}
              >
                Transferir PDF
              </NativeActionButton>
              <NativeActionButton
                variant="outlined"
                fullWidth
                icon={<SigreIcon name="print" size={16} />}
                onClick={() => {
                  triggerHaptic('selection');
                  printSinglePageA4Clean('guia-colocacao-a4-sheet');
                }}
              >
                Imprimir A4
              </NativeActionButton>
            </NativeActionButtons>
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* OPÇÃO 3: FORMULÁRIO NO ESTILO DO EXEMPLAR                         */}
      {/* ================================================================= */}
      {colocacaoSubView === 'form' && (
        <div className="no-print bg-[#FFFFFF] rounded-[28px] border border-[#E8E8ED] shadow-[var(--shadow-soft-card)] p-4 sm:p-6 md:p-8 space-y-6 sm:space-y-7">
          {/* Duplicate Alert */}
          {duplicateWarning && duplicateWarning.duplicateRecord && (
            <div
              role="alert"
              className="bg-[#F3F5F8] border border-[#E8E8ED] rounded-[20px] p-4 flex items-start gap-3 text-[#1E2024]"
            >
              <SigreIcon name="warning" size={20} className="text-[#E05A4F] shrink-0 mt-0.5" />
              <div className="text-xs sm:text-sm space-y-1 flex-1">
                <p className="font-bold">
                  Esta guia já foi registada (N.º{' '}
                  {duplicateWarning.duplicateRecord.num || '—'}/
                  {duplicateWarning.duplicateRecord.ano})
                </p>
                <p className="text-[#1E2024]">
                  Já consta <strong className="text-[#1E2024]">{duplicateWarning.duplicateRecord.nome}</strong>{' '}
                  {duplicateWarning.reason === 'guia'
                    ? 'com o mesmo número e ano de guia.'
                    : `registado para o mesmo agente, escola (${duplicateWarning.duplicateRecord.escola}) e data.`}
                </p>
                <div className="pt-1 flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      handleEditRecord(duplicateWarning.duplicateRecord!);
                    }}
                    className="px-3.5 py-1.5 bg-[#FFFFFF] hover:bg-[#E8E8ED] text-[#1E2024] rounded-full text-xs font-semibold transition-all active:scale-[0.97] cursor-pointer border border-[#E8E8ED]"
                  >
                    Carregar Registo Existente
                  </button>
                </div>
              </div>
            </div>
          )}

          {formData.id && (
            <div className="flex items-center justify-end gap-4">
              <span className="text-xs font-semibold text-[#1E2024]">
                A editar Guia N.º {formData.num || '—'}/{formData.ano}
              </span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-7">
            {/* SECÇÃO 1: Guia */}
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <h3 className="text-[13px] font-bold text-[#1E2024] whitespace-nowrap">
                  Guia
                </h3>
                <div className="h-px bg-[#E8E8ED] flex-1" />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5">
                <div>
                  <label
                    htmlFor="f-colocacao-num"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Número da guia
                  </label>
                  <input
                    id="f-colocacao-num"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={formData.num}
                    onChange={(e) => handleFieldChange('num', e.target.value)}
                    placeholder="Ex.: 112"
                    className={`${pillInputClass(false)} font-mono`}
                  />
                  <p className="text-[11px] text-[#6E6E73] mt-1">
                    Pode ficar em branco e ser preenchido na assinatura.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="f-colocacao-ano"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Ano
                  </label>
                  <input
                    id="f-colocacao-ano"
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    value={formData.ano}
                    onChange={(e) => handleFieldChange('ano', e.target.value)}
                    onBlur={() => handleFieldBlur('ano')}
                    placeholder="Ex.: 2026"
                    className={`${pillInputClass(Boolean(errors.ano))} font-mono`}
                  />
                  {errors.ano && (
                    <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.ano}</p>
                  )}
                </div>
              </div>
            </div>

            {/* SECÇÃO 2: Professor */}
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <h3 className="text-[13px] font-bold text-[#1E2024] whitespace-nowrap">
                  Professor
                </h3>
                <div className="h-px bg-[#E8E8ED] flex-1" />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5">
                <div>
                  <label
                    htmlFor="f-colocacao-trat"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Tratamento
                  </label>
                  <select
                    id="f-colocacao-trat"
                    value={formData.trat}
                    onChange={(e) =>
                      handleFieldChange('trat', e.target.value as GuiaColocacaoTratamento)
                    }
                    className={pillInputClass(false)}
                  >
                    {GUIA_COLOCACAO_TRATAMENTO_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="f-colocacao-agente"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Número de agente
                  </label>
                  <input
                    id="f-colocacao-agente"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={formData.agente}
                    onChange={(e) => handleFieldChange('agente', e.target.value)}
                    onBlur={() => handleFieldBlur('agente')}
                    placeholder="Ex.: 88212320"
                    className={`${pillInputClass(Boolean(errors.agente))} font-mono`}
                  />
                  <p className="text-[11px] text-[#6E6E73] mt-1">Apenas algarismos.</p>
                  {errors.agente && (
                    <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.agente}</p>
                  )}
                </div>

                <div className="md:col-span-2">
                  <label
                    htmlFor="f-colocacao-nome"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Nome completo
                  </label>
                  <input
                    id="f-colocacao-nome"
                    type="text"
                    autoComplete="name"
                    value={formData.nome}
                    onChange={(e) => handleFieldChange('nome', e.target.value)}
                    onBlur={() => handleFieldBlur('nome')}
                    placeholder="Ex.: Gilson José Cassengue"
                    className={pillInputClass(Boolean(errors.nome))}
                  />
                  {errors.nome && (
                    <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.nome}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="f-colocacao-cat"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Categoria
                  </label>
                  <input
                    id="f-colocacao-cat"
                    type="text"
                    value={formData.cat}
                    onChange={(e) => handleFieldChange('cat', e.target.value)}
                    onBlur={() => handleFieldBlur('cat')}
                    placeholder="Ex.: P.E.P.E.S."
                    className={pillInputClass(Boolean(errors.cat))}
                  />
                  <p className="text-[11px] text-[#6E6E73] mt-1">Categoria profissional.</p>
                  {errors.cat && (
                    <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.cat}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="f-colocacao-grau"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Grau
                  </label>
                  <input
                    id="f-colocacao-grau"
                    type="text"
                    list="graus-colocacao-datalist"
                    value={formData.grau}
                    onChange={(e) => handleFieldChange('grau', e.target.value)}
                    onBlur={() => handleFieldBlur('grau')}
                    placeholder="Ex.: 13º Grau"
                    className={pillInputClass(Boolean(errors.grau))}
                  />
                  <datalist id="graus-colocacao-datalist">
                    {GRAUS_COLOCACAO_SUGGESTIONS.map((g) => (
                      <option key={g} value={g} />
                    ))}
                  </datalist>
                  <div className="flex flex-wrap gap-1.5 pt-2">
                    {GRAUS_COLOCACAO_SUGGESTIONS.map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          handleFieldChange('grau', g);
                        }}
                        className="text-[11px] bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1E2024] font-medium rounded-full px-3 py-1 transition-all active:scale-[0.97] cursor-pointer"
                      >
                        {g}
                      </button>
                    ))}
                  </div>
                  {errors.grau && (
                    <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.grau}</p>
                  )}
                </div>
              </div>
            </div>

            {/* SECÇÃO 3: Colocação */}
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <h3 className="text-[13px] font-bold text-[#1E2024] whitespace-nowrap">
                  Colocação
                </h3>
                <div className="h-px bg-[#E8E8ED] flex-1" />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5">
                <div className="md:col-span-2">
                  <label
                    htmlFor="f-colocacao-escola"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Escola de destino
                  </label>

                  <div className="relative" ref={schoolDropdownRef}>
                    <div className="relative flex items-center">
                      <input
                        id="f-colocacao-escola"
                        type="text"
                        autoComplete="off"
                        value={formData.escola}
                        onChange={(e) => {
                          handleFieldChange('escola', e.target.value);
                          setShowSchoolSuggestions(true);
                        }}
                        onFocus={() => setShowSchoolSuggestions(true)}
                        onBlur={() => handleFieldBlur('escola')}
                        placeholder="Ex.: Escola Primária N.º 9 – 1 de Junho ou Liceu N.º 314 MJE..."
                        className={`${pillInputClass(Boolean(errors.escola))} pr-20`}
                      />
                      <div className="absolute right-2.5 flex items-center gap-1">
                        {formData.escola && (
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic('selection');
                              handleFieldChange('escola', '');
                              setShowSchoolSuggestions(true);
                            }}
                            className="p-1 rounded-full text-[#6E6E73] hover:text-[#1E2024] hover:bg-[#F3F5F8] transition-colors cursor-pointer"
                            title="Limpar campo"
                            aria-label="Limpar campo da escola"
                          >
                            <SigreIcon name="close" size={14} />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('selection');
                            setShowSchoolSuggestions((prev) => !prev);
                          }}
                          className="p-1.5 rounded-full text-[#6E6E73] hover:text-[#1E2024] hover:bg-[#F3F5F8] transition-colors cursor-pointer"
                          title="Ver escolas registadas"
                          aria-label="Ver lista de escolas registadas"
                        >
                          <SigreIcon
                            name="keyboard_arrow_down"
                            size={16}
                            className={`transition-transform duration-200 ${
                              showSchoolSuggestions ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    {showSchoolSuggestions && (
                      <div className="absolute left-0 right-0 top-full mt-1.5 bg-[#FFFFFF] rounded-[20px] border border-[#E8E8ED] shadow-[var(--shadow-soft-modal)] z-50 max-h-64 overflow-y-auto p-1.5 animate-in fade-in zoom-in-95 duration-150">
                        <div className="px-3 py-1.5 text-[11px] font-semibold text-[#6E6E73] flex items-center justify-between border-b border-[#E8E8ED] mb-1">
                          <span>Sugestões de escolas ({schoolSuggestions.length})</span>
                          {formData.escola.trim() && !isExactRegisteredSchool && (
                            <span className="text-[#E05A4F] font-semibold">
                              Escola nova/personalizada
                            </span>
                          )}
                        </div>

                        {formData.escola.trim() && !isExactRegisteredSchool && (
                          <div className="p-2.5 mb-1.5 bg-[#F3F5F8] rounded-[16px] border border-[#E8E8ED] text-xs flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-bold text-[#1E2024] flex items-center gap-1.5 truncate">
                                <SigreIcon name="school" size={14} className="text-[#E05A4F] shrink-0" />
                                <span className="truncate">Usar «{formData.escola}»</span>
                              </div>
                              <p className="text-[11px] text-[#6E6E73] truncate">
                                Esta escola será registada directamente na Guia de Colocação.
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic('selection');
                                setShowSchoolSuggestions(false);
                              }}
                              className="px-3 py-1 bg-[#E05A4F] hover:brightness-95 text-white rounded-full text-[11px] font-semibold shrink-0 transition-all active:scale-[0.97] cursor-pointer"
                            >
                              Confirmar
                            </button>
                          </div>
                        )}

                        {schoolSuggestions.length === 0 ? (
                          <div className="p-4 text-center text-xs text-[#6E6E73]">
                            Nenhuma escola registada coincide com «
                            <strong className="text-[#1E2024]">{formData.escola}</strong>».
                            <div className="text-[11px] text-[#1E2024] font-medium mt-1">
                              O nome escrito será utilizado directamente na emissão da guia.
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-0.5">
                            {schoolSuggestions.map((schoolName) => {
                              const isSelected =
                                formData.escola.trim().toLowerCase() === schoolName.toLowerCase();
                              return (
                                <button
                                  key={schoolName}
                                  type="button"
                                  onClick={() => {
                                    triggerHaptic('selection');
                                    handleFieldChange('escola', schoolName);
                                    setShowSchoolSuggestions(false);
                                  }}
                                  className={`w-full text-left px-3 py-2 rounded-[14px] text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                    isSelected
                                      ? 'bg-[#E05A4F] text-white font-bold'
                                      : 'hover:bg-[#F3F5F8] text-[#1E2024]'
                                  }`}
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <SigreIcon
                                      name="school"
                                      size={14}
                                      className={`shrink-0 ${
                                        isSelected ? 'text-white' : 'text-[#6E6E73]'
                                      }`}
                                    />
                                    <span className="truncate">{schoolName}</span>
                                  </div>
                                  {isSelected && (
                                    <SigreIcon name="check" size={14} className="text-white shrink-0" />
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  {errors.escola && (
                    <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.escola}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="f-colocacao-local"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Local de emissão
                  </label>
                  <input
                    id="f-colocacao-local"
                    type="text"
                    value={formData.local}
                    onChange={(e) => handleFieldChange('local', e.target.value)}
                    onBlur={() => handleFieldBlur('local')}
                    placeholder="Ex.: Quêssua ou Mucari"
                    className={pillInputClass(Boolean(errors.local))}
                  />
                  <div className="flex flex-wrap gap-1.5 pt-2">
                    {['Quêssua', 'Mucari', 'Caculama'].map((loc) => (
                      <button
                        key={loc}
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          handleFieldChange('local', loc);
                        }}
                        className="text-[11px] bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1E2024] font-medium rounded-full px-3 py-1 transition-all active:scale-[0.97] cursor-pointer"
                      >
                        {loc}
                      </button>
                    ))}
                  </div>
                  {errors.local && (
                    <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.local}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="f-colocacao-data"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Data de emissão
                  </label>
                  <SigreDatePicker
                    id="f-colocacao-data"
                    value={formData.data}
                    onChange={(val) => handleFieldChange('data', val)}
                    aria-label="Data de emissão"
                  />
                  {errors.data && (
                    <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.data}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="f-colocacao-dir"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Director Municipal
                  </label>
                  <input
                    id="f-colocacao-dir"
                    type="text"
                    value={formData.dir}
                    onChange={(e) => handleFieldChange('dir', e.target.value)}
                    onBlur={() => handleFieldBlur('dir')}
                    placeholder="Ex.: Belízio Miguel dos Santos António"
                    className={pillInputClass(Boolean(errors.dir))}
                  />
                  <div className="flex flex-wrap gap-1.5 pt-2">
                    {['Belízio Miguel dos Santos António', 'João António José'].map((dName) => (
                      <button
                        key={dName}
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          handleFieldChange('dir', dName);
                        }}
                        className="text-[11px] bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1E2024] font-medium rounded-full px-3 py-1 transition-all active:scale-[0.97] cursor-pointer"
                      >
                        {dName}
                      </button>
                    ))}
                  </div>
                  {errors.dir && (
                    <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.dir}</p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="f-colocacao-prov"
                      className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                    >
                      Governo Provincial de
                    </label>
                    <input
                      id="f-colocacao-prov"
                      type="text"
                      value={formData.prov}
                      onChange={(e) => handleFieldChange('prov', e.target.value)}
                      placeholder="Malanje"
                      className={pillInputClass(false)}
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="f-colocacao-mun"
                      className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                    >
                      Município (Direcção)
                    </label>
                    <input
                      id="f-colocacao-mun"
                      type="text"
                      value={formData.mun}
                      onChange={(e) => handleFieldChange('mun', e.target.value)}
                      placeholder="Quêssua"
                      className={pillInputClass(false)}
                    />
                    <div className="flex flex-wrap gap-1.5 pt-2">
                      {['Quêssua', 'Mucari', 'Caculama'].map((mName) => (
                        <button
                          key={mName}
                          type="button"
                          onClick={() => {
                            triggerHaptic('selection');
                            handleFieldChange('mun', mName);
                          }}
                          className="text-[11px] bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1E2024] font-medium rounded-full px-3 py-1 transition-all active:scale-[0.97] cursor-pointer"
                        >
                          {mName}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {formErrorBanner && (
              <p role="alert" className="text-[#E05A4F] font-semibold text-xs sm:text-sm m-0">
                {formErrorBanner}
              </p>
            )}

            {/* Submit Footer */}
            <div className="pt-4 border-t border-[#E8E8ED] flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="submit"
                  className="h-11 px-7 rounded-full bg-[#E05A4F] hover:brightness-95 text-white font-semibold text-sm transition-all active:scale-[0.97] cursor-pointer flex items-center gap-2 shadow-[var(--shadow-soft-cta)]"
                >
                  <SigreIcon name="check" size={16} />
                  <span>
                    {!isAdminOrDirector
                      ? 'Enviar Requerimento à Administração Municipal'
                      : formData.id
                      ? 'Guardar alterações na guia'
                      : 'Registar Guia de Colocação'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    handleResetForm();
                  }}
                  className="h-11 px-5 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1E2024] font-semibold text-sm transition-all active:scale-[0.97] cursor-pointer flex items-center gap-2"
                >
                  <SigreIcon name="restart_alt" size={16} className="text-[#6E6E73]" />
                  <span>Limpar campos</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <ModalShell
        isOpen={Boolean(recordToDelete)}
        onClose={() => setRecordToDelete(null)}
        title="Eliminar Guia de Colocação?"
        maxWidthClass="max-w-md"
      >
        {recordToDelete && (
          <div className="space-y-4">
            <p className="text-sm text-[#1E2024]">
              Tem a certeza que deseja eliminar o registo de{' '}
              <strong className="text-[#1E2024]">{recordToDelete.nome}</strong> (Guia N.º{' '}
              <span className="font-mono">
                {recordToDelete.num || '—'}/{recordToDelete.ano}
              </span>
              )?
            </p>
            <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2.5 sm:gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setRecordToDelete(null);
                }}
                className="w-full sm:flex-1 h-11 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1E2024] text-sm font-semibold cursor-pointer transition-all active:scale-[0.97]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('warning');
                  deleteGuiaColocacaoRecord(recordToDelete.id);
                  if (submittedRecord?.id === recordToDelete.id) {
                    setSubmittedRecord(null);
                  }
                  setRecordToDelete(null);
                  reloadRecords();
                  showToast('Registo eliminado da Guia de Colocação.');
                }}
                className="w-full sm:flex-1 h-11 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-sm font-semibold cursor-pointer transition-all active:scale-[0.97]"
              >
                Eliminar
              </button>
            </div>
          </div>
        )}
      </ModalShell>
    </div>
  );
};
