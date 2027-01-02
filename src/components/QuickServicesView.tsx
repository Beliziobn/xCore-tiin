import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import jsPDF from 'jspdf';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CalendarRange,
  Check,
  CheckCircle2,
  FileCheck,
  FileDown,
  FileText,
  GraduationCap,
  Grid,
  Loader2,
  Search,
  Star,
  X,
} from 'lucide-react';
import type {
  PublicDeclarationItem,
  PublicPortalConfig,
  QuickDeclarationServiceType,
} from '../types/admin';
import type { QuickServiceType } from '../types';
import {
  validateDeclarationField,
  validateDeclarationForm,
  type FieldErrorMap,
} from '../utils/formValidation';
import {
  buildOfficialActIdempotencyKey,
  deleteScopedDraftIdb,
  loadScopedDraftIdb,
  saveScopedDraftIdb,
} from '../services/localWriteBehindStore';
import { ANGOLA_BANCOS_SERVICO } from '../utils/declaracaoServicoStorage';
import { getAngolaEmblemPngDataUrl } from '../utils/angolaEmblem';
import {
  autoStandardizeAngolaPhoneOnChange,
  getServicePurposeOptions,
  normalizeAngolaPhoneInput,
  normalizeEmailInput,
  normalizeSalaryKzInput,
} from '../utils/smartFieldHelpers';
import {
  AngolaPhoneLiveGuide,
  EmailLiveGuide,
  SalaryKzLiveGuide,
  ServicePurposeSelector,
} from './ui/SmartFieldGuides';

export type CatalogServiceId =
  | QuickDeclarationServiceType
  | 'guia-ferias'
  | 'guia-colocacao'
  | 'pedido-vaga'
  | 'boletim'
  | 'matricula'
  | 'transferencia';

type ServiceFilter = 'todos' | 'declaracoes' | 'guias' | 'escolares' | 'favoritos';

interface ServiceCatalogEntry {
  id: CatalogServiceId;
  code: string;
  title: string;
  category: 'declaracoes' | 'guias' | 'escolares';
  deliveryInfo: string;
  legacyType?: QuickServiceType;
}

const VALID_FAVORITE_IDS = new Set<CatalogServiceId>([
  'efectividade',
  'servico',
  'guia-ferias',
  'guia-colocacao',
  'pedido-vaga',
  'boletim',
  'matricula',
  'transferencia',
]);

const SERVICES_CATALOG: ServiceCatalogEntry[] = [
  {
    id: 'efectividade',
    code: 'DECL-EF-01',
    title: 'Declaração de Efectividade',
    category: 'declaracoes',
    deliveryInfo: '4 etapas, Envio à DME',
  },
  {
    id: 'servico',
    code: 'DECL-SV-02',
    title: 'Declaração de Serviço',
    category: 'declaracoes',
    deliveryInfo: '4 etapas, Envio à DME',
  },
  {
    id: 'guia-ferias',
    code: 'GUIA-FR-03',
    title: 'Guia de Férias',
    category: 'guias',
    deliveryInfo: 'Envio directo à DME',
    legacyType: 'GUIA_FERIAS',
  },
  {
    id: 'guia-colocacao',
    code: 'GUIA-CL-04',
    title: 'Guia de Colocação',
    category: 'guias',
    deliveryInfo: 'Envio directo à DME',
    legacyType: 'GUIA_COLOCACAO',
  },
  {
    id: 'pedido-vaga',
    code: 'VAGA-DC-05',
    title: 'Pedido de Vaga',
    category: 'guias',
    deliveryInfo: 'Envio directo à DME',
    legacyType: 'PEDIDO_VAGA',
  },
  {
    id: 'boletim',
    code: 'ESC-BN-06',
    title: 'Boletim de Notas Trimestral',
    category: 'escolares',
    deliveryInfo: 'Secretaria escolar',
    legacyType: 'BOLETIM_NOTAS',
  },
  {
    id: 'matricula',
    code: 'ESC-MT-07',
    title: 'Declaração ou Atestado de Matrícula',
    category: 'escolares',
    deliveryInfo: 'Secretaria escolar',
    legacyType: 'DECLARACAO_MATRICULA',
  },
  {
    id: 'transferencia',
    code: 'ESC-TR-08',
    title: 'Guia de Transferência Escolar',
    category: 'escolares',
    deliveryInfo: 'Rede municipal',
    legacyType: 'GUIA_TRANSFERENCIA',
  },
];

const FAVORITES_KEY = 'sigre_quick_services_favorites_v1';
const DRAFT_KEY = 'sigre_quick_services_draft_v1';

const PURPOSE_SUGGESTIONS = [
  'Abertura de conta bancária',
  'Pedido de crédito bancário',
  'Instrução de processo administrativo',
  'Actualização de cadastro funcional',
  'Apresentação junto de entidade empregadora',
  'Fins académicos e de formação',
];

const WIZARD_STEPS = [
  { id: 1, title: 'Filiação e naturalidade' },
  { id: 2, title: 'Identificação e colocação' },
  { id: 3, title: 'Dados bancários' },
  { id: 4, title: 'Emissão e finalidade' },
] as const;

interface WizardFormState {
  fullName: string;
  genderTitle: 'Senhor' | 'Senhora';
  phone: string;
  email: string;
  fatherName: string;
  motherName: string;
  birthDate: string;
  maritalStatus: string;
  naturalidade: string;
  birthProvince: string;
  biNumber: string;
  biIssueDate: string;
  agentNumber: string;
  profession: string;
  professionalCategory: string;
  placementProvince: string;
  degree: string;
  sector: string;
  placementMunicipality: string;
  placementSchool: string;
  bank: string;
  bankAccount: string;
  netSalary: string;
  purpose: string;
  issuePlace: string;
  issueDate: string;
  observations: string;
}

function createInitialForm(defaultPlace = 'Quêssua, Malanje'): WizardFormState {
  return {
    fullName: '',
    genderTitle: 'Senhor',
    phone: '',
    email: '',
    fatherName: '',
    motherName: '',
    birthDate: '',
    maritalStatus: 'Solteiro(a)',
    naturalidade: '',
    birthProvince: 'Malanje',
    biNumber: '',
    biIssueDate: '',
    agentNumber: '',
    profession: 'Professor(a)',
    professionalCategory: '',
    placementProvince: 'Malanje',
    degree: '',
    sector: 'Educação',
    placementMunicipality: 'Quêssua',
    placementSchool: '',
    bank: '',
    bankAccount: '',
    netSalary: '',
    purpose: '',
    issuePlace: defaultPlace,
    issueDate: new Date().toISOString().slice(0, 10),
    observations: '',
  };
}

function loadSavedFavorites(): CatalogServiceId[] {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY);
    if (!raw) return ['servico'];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is CatalogServiceId => VALID_FAVORITE_IDS.has(id as CatalogServiceId));
  } catch {
    return [];
  }
}

export interface QuickServicesViewProps {
  onClose: () => void;
  isDmeAdmin?: boolean;
  onOpenLegacyService?: (serviceType: QuickServiceType) => void;
  onOpenMyRequests?: () => void;
  fallbackSchools?: Array<{ id: string; name: string }>;
  initialService?: QuickDeclarationServiceType | null;
}

export const QuickServicesView: React.FC<QuickServicesViewProps> = ({
  onClose,
  isDmeAdmin = false,
  onOpenLegacyService,
  onOpenMyRequests,
  fallbackSchools = [],
  initialService = null,
}) => {
  const [portalConfig, setPortalConfig] = useState<PublicPortalConfig>({
    allowPublicQuickServices: true,
    enableEfectividade: true,
    enableServico: true,
    defaultIssuePlace: 'Quêssua, Malanje',
    declarationPrefix: 'DECL-2026',
    units: fallbackSchools.map((s) => ({
      id: s.id,
      name: s.name,
      municipality: 'Quêssua',
      province: 'Malanje',
    })),
  });

  const [filter, setFilter] = useState<ServiceFilter>('todos');
  const [searchQuery, setSearchQuery] = useState('');
  const [favorites, setFavorites] = useState<CatalogServiceId[]>(loadSavedFavorites);

  const [activeService, setActiveService] = useState<QuickDeclarationServiceType | null>(initialService);
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [form, setForm] = useState<WizardFormState>(() => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return { ...createInitialForm('Quêssua, Malanje'), ...parsed };
        }
      }
    } catch {
      // ignore corrupted draft
    }
    return createInitialForm('Quêssua, Malanje');
  });

  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [fieldErrors, setFieldErrors] = useState<FieldErrorMap>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedItem, setSubmittedItem] = useState<PublicDeclarationItem | null>(null);

  // Carrega configuração pública real do servidor
  useEffect(() => {
    let active = true;
    fetch('/api/public/portal-config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: PublicPortalConfig | null) => {
        if (!active || !data) return;
        setPortalConfig(data);
        setForm((prev) => ({
          ...prev,
          issuePlace: prev.issuePlace || data.defaultIssuePlace || 'Quêssua, Malanje',
        }));
      })
      .catch(() => {
        // mantém configuração local de contingência
      });
    return () => {
      active = false;
    };
  }, []);

  // Persiste favoritos
  useEffect(() => {
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
    } catch {
      // ignore storage errors
    }
  }, [favorites]);

  // Persiste rascunho automaticamente enquanto preenche
  useEffect(() => {
    let active = true;
    void loadScopedDraftIdb<Partial<WizardFormState>>(DRAFT_KEY).then((idbDraft) => {
      if (!active || !idbDraft || typeof idbDraft !== 'object') return;
      setForm((prev) => ({ ...prev, ...idbDraft }));
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (submittedItem) return;
    void saveScopedDraftIdb(DRAFT_KEY, form);
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      // ignore storage errors
    }
  }, [form, submittedItem]);

  const availableCatalog = useMemo(() => {
    return SERVICES_CATALOG.filter((item) => {
      if (item.id === 'efectividade' && !portalConfig.enableEfectividade) return false;
      if (item.id === 'servico' && !portalConfig.enableServico) return false;
      return true;
    });
  }, [portalConfig.enableEfectividade, portalConfig.enableServico]);

  const filteredServices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return availableCatalog.filter((item) => {
      if (filter === 'favoritos' && !favorites.includes(item.id)) return false;
      if (filter !== 'todos' && filter !== 'favoritos' && item.category !== filter) return false;
      if (!q) return true;
      return item.title.toLowerCase().includes(q) || item.code.toLowerCase().includes(q);
    });
  }, [availableCatalog, filter, favorites, searchQuery]);

  const toggleFavorite = (id: CatalogServiceId) => {
    setFavorites((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const openService = (entry: ServiceCatalogEntry) => {
    if (entry.id === 'efectividade' || entry.id === 'servico') {
      setActiveService(entry.id);
      setStep(1);
      setSubmittedItem(null);
      setSubmitError(null);
      setFieldErrors({});
      return;
    }
    if (entry.legacyType && onOpenLegacyService) {
      onOpenLegacyService(entry.legacyType);
    }
  };

  const updateField = <K extends keyof WizardFormState>(field: K, value: WizardFormState[K]) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (activeService && touched[field]) {
      const err = validateDeclarationField(field, String(value ?? ''), activeService);
      setFieldErrors((prev) => {
        const next = { ...prev };
        if (err) next[field] = err;
        else delete next[field];
        return next;
      });
    }
  };

  const markFieldTouched = (field: keyof WizardFormState) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
    if (!activeService) return;
    const err = validateDeclarationField(field, String(form[field] ?? ''), activeService);
    setFieldErrors((prev) => {
      const next = { ...prev };
      if (err) next[field] = err;
      else delete next[field];
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeService) return;
    setSubmitError(null);

    const validationErrors = validateDeclarationForm(form, activeService);
    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors);
      setTouched((prev) => {
        const next = { ...prev };
        Object.keys(validationErrors).forEach((k) => (next[k] = true));
        return next;
      });
      setSubmitError('Corrija os campos assinalados antes de concluir o pedido.');
      if (validationErrors.biNumber || validationErrors.placementSchool) setStep(2);
      else if (validationErrors.bank || validationErrors.bankAccount || validationErrors.netSalary) setStep(3);
      else if (validationErrors.purpose || validationErrors.issuePlace || validationErrors.issueDate) setStep(4);
      return;
    }

    setSubmitting(true);
    try {
      const submissionPayload = {
        serviceType: activeService,
        ...form,
      };
      const idempotencyKey = buildOfficialActIdempotencyKey('public-declaration', submissionPayload);
      const resp = await fetch('/api/public/declarations', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          ...submissionPayload,
          idempotencyKey,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.item) {
        if (data?.fieldErrors && typeof data.fieldErrors === 'object') {
          setFieldErrors(data.fieldErrors);
        }
        setSubmitError(data?.error || 'Não foi possível registar o seu pedido.');
        return;
      }

      setSubmittedItem(data.item as PublicDeclarationItem);
      setFieldErrors({});
      void deleteScopedDraftIdb(DRAFT_KEY);
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {
        // ignore storage errors
      }
    } catch {
      setSubmitError('Falha de comunicação com o servidor. Tente novamente.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!submittedItem || !isDmeAdmin) return;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = 210;
    const marginX = 22;
    let y = 18;

    try {
      const emblem = await getAngolaEmblemPngDataUrl();
      if (emblem?.dataUrl) {
        const h = 16;
        const w = h * (emblem.ratio || 1);
        doc.addImage(emblem.dataUrl, 'PNG', (pageWidth - w) / 2, y, w, h);
        y += h + 5;
      }
    } catch {
      y += 4;
    }

    doc.setFont('times', 'bold');
    doc.setFontSize(11);
    doc.text('REPÚBLICA DE ANGOLA', pageWidth / 2, y, { align: 'center' });
    y += 5;
    doc.setFont('times', 'normal');
    doc.setFontSize(9.5);
    doc.text('ADMINISTRAÇÃO MUNICIPAL DO QUÊSSUA', pageWidth / 2, y, { align: 'center' });
    y += 4.5;
    doc.setFont('times', 'bold');
    doc.text('DIRECÇÃO MUNICIPAL DE EDUCAÇÃO DO QUÊSSUA (DME)', pageWidth / 2, y, { align: 'center' });
    y += 12;

    doc.setDrawColor(230, 230, 234);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += 9;

    doc.setFontSize(13);
    doc.text('COMPROVATIVO DE PEDIDO', marginX, y);
    y += 7;
    doc.setFont('times', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(90, 90, 95);
    const serviceLabel =
      submittedItem.serviceType === 'efectividade'
        ? 'Declaração de Efectividade'
        : 'Declaração de Serviço';
    doc.text(serviceLabel, marginX, y);
    y += 9;

    doc.setTextColor(30, 30, 34);
    const rows: Array<[string, string]> = [
      ['Protocolo', submittedItem.protocolCode],
      ['Requerente', `${submittedItem.genderTitle} ${submittedItem.fullName}`],
      ['BI', submittedItem.biNumber],
      ['Telefone', submittedItem.phone],
      ['E-mail', submittedItem.email || 'Não indicado'],
      ['Escola de colocação', submittedItem.placementSchool],
      ['Município / Província', `${submittedItem.placementMunicipality || 'Quêssua'}, ${submittedItem.placementProvince || 'Malanje'}`],
      ['Finalidade', submittedItem.purpose],
      ['Local e data de emissão', `${submittedItem.issuePlace}, ${submittedItem.issueDate}`],
    ];
    if (submittedItem.serviceType === 'servico') {
      rows.push(['Banco / Conta', `${submittedItem.bank || '—'}, ${submittedItem.bankAccount || '—'}`]);
      rows.push(['Salário líquido', submittedItem.netSalary || '—']);
    }

    for (const [label, value] of rows) {
      doc.setFont('times', 'bold');
      doc.setFontSize(9.5);
      doc.text(`${label}:`, marginX, y);
      doc.setFont('times', 'normal');
      const lines = doc.splitTextToSize(String(value || '—'), pageWidth - marginX - 72);
      doc.text(lines, 72, y);
      y += Math.max(6.5, lines.length * 5 + 1.5);
    }

    y += 10;
    doc.setDrawColor(230, 230, 234);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += 7;
    doc.setFontSize(8.5);
    doc.setTextColor(110, 110, 115);
    doc.text('Guarde este comprovativo para acompanhamento do seu processo junto da DME.', marginX, y);

    doc.save(`${submittedItem.protocolCode}.pdf`);
  };

  const schoolsList = portalConfig.units.length > 0
    ? portalConfig.units
    : fallbackSchools.map((s) => ({ id: s.id, name: s.name, municipality: 'Quêssua', province: 'Malanje' }));

  const navItems: Array<{ id: ServiceFilter; label: string; count: number; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'todos', label: 'Todos os serviços', count: availableCatalog.length, icon: Grid },
    {
      id: 'declaracoes',
      label: 'Declarações',
      count: availableCatalog.filter((s) => s.category === 'declaracoes').length,
      icon: FileText,
    },
    {
      id: 'guias',
      label: 'Guias e RH',
      count: availableCatalog.filter((s) => s.category === 'guias').length,
      icon: CalendarRange,
    },
    {
      id: 'escolares',
      label: 'Escolares',
      count: availableCatalog.filter((s) => s.category === 'escolares').length,
      icon: GraduationCap,
    },
    {
      id: 'favoritos',
      label: 'Favoritos',
      count: favorites.filter((id) => availableCatalog.some((s) => s.id === id)).length,
      icon: Star,
    },
  ];

  // ECRÃ DE CONFIRMAÇÃO (sem Selo Digital / sem QR)
  if (submittedItem) {
    return (
      <div className="min-h-screen bg-white">
        <header className="h-14 px-5 sm:px-8 border-b border-black/[0.06] flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full hover:bg-[#F5F5F7] flex items-center justify-center text-[#6E6E73] hover:text-[#232529] cursor-pointer"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <main className="max-w-xl mx-auto px-5 py-16 text-center space-y-6">
          <div className="w-14 h-14 rounded-full bg-[#FDECEB] text-[#E05A4F] flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-7 h-7" />
          </div>

          <div className="space-y-2">
            <h1 className="text-2xl font-bold text-[#232529] tracking-[-0.02em]">
              Pedido enviado à DME com sucesso
            </h1>
            <p className="text-sm text-[#6E6E73]">
              {isDmeAdmin
                ? 'Guarde o número de protocolo abaixo ou descarregue o comprovativo em PDF.'
                : 'O seu pedido foi encaminhado à Direcção Municipal da Educação. Guarde o código de protocolo abaixo — a pré-visualização e emissão em PDF são realizadas exclusivamente pelo pessoal da DME.'}
            </p>
          </div>

          <div className="rounded-2xl border border-black/[0.08] bg-[#FAFAFC] p-5 text-left space-y-2.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-[#6E6E73]">Protocolo</span>
              <strong className="text-[#232529] tabular-nums">{submittedItem.protocolCode}</strong>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#6E6E73]">Requerente</span>
              <span className="font-medium text-[#232529] text-right">{submittedItem.fullName}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#6E6E73]">Serviço</span>
              <span className="font-medium text-[#232529]">
                {submittedItem.serviceType === 'efectividade'
                  ? 'Declaração de Efectividade'
                  : 'Declaração de Serviço'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#6E6E73]">Estado</span>
              <span className="font-semibold text-[#E05A4F]">Recebido pela DME</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            {isDmeAdmin && (
              <button
                type="button"
                onClick={() => void handleDownloadPdf()}
                className="inline-flex items-center gap-2 h-11 px-6 rounded-full bg-[#E05A4F] hover:bg-[#C94237] text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                <FileDown className="w-4 h-4" />
                <span>Descarregar comprovativo PDF</span>
              </button>
            )}

            {onOpenMyRequests && (
              <button
                type="button"
                onClick={onOpenMyRequests}
                className="inline-flex items-center gap-2 h-11 px-6 rounded-full bg-[#E05A4F] hover:bg-[#C94237] text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                <span>Meus pedidos</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setSubmittedItem(null);
                setActiveService(null);
                setForm(createInitialForm(portalConfig.defaultIssuePlace));
              }}
              className="inline-flex items-center gap-2 h-11 px-5 rounded-full bg-[#F5F5F7] hover:bg-[#EAEAEF] text-[#232529] text-sm font-semibold transition-colors cursor-pointer"
            >
              Voltar ao catálogo
            </button>
          </div>
        </main>
      </div>
    );
  }

  // ASSISTENTE DE 4 ETAPAS (3 COLUNAS)
  if (activeService) {
    const activeTitle =
      activeService === 'efectividade' ? 'Declaração de Efectividade' : 'Declaração de Serviço';
    const inputClass = (field: string) =>
      `w-full h-10 px-3.5 rounded-xl bg-[#F5F5F7] text-sm text-[#232529] placeholder:text-[#8E8E93] border transition-colors focus:outline-none focus:bg-white ${
        fieldErrors[field] ? 'border-[#E05A4F]' : 'border-transparent focus:border-[#E05A4F]/45'
      }`;

    return (
      <div className="min-h-screen bg-white">
        <header className="h-14 px-5 sm:px-8 border-b border-black/[0.06] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setActiveService(null)}
            className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#6E6E73] hover:text-[#232529] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Serviços</span>
          </button>
          <span className="text-xs font-medium text-[#6E6E73] hidden sm:inline">
            4 etapas · Envio à DME
          </span>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full hover:bg-[#F5F5F7] flex items-center justify-center text-[#6E6E73] hover:text-[#232529] cursor-pointer"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="max-w-[1140px] mx-auto px-5 sm:px-8 py-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Coluna fixa à esquerda: Identificação & progresso */}
            <aside className="lg:col-span-4 space-y-6 lg:sticky lg:top-8">
              <div>
                <h1 className="text-xl font-bold text-[#232529] tracking-[-0.02em]">{activeTitle}</h1>
                <p className="text-xs text-[#6E6E73] mt-1">Preencha os dados de contacto e avance pelas etapas.</p>
              </div>

              <div className="space-y-3 rounded-2xl border border-black/[0.08] p-4 bg-[#FAFAFC]">
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-[#232529]">Nome completo *</label>
                  <input
                    type="text"
                    value={form.fullName}
                    onChange={(e) => updateField('fullName', e.target.value)}
                    onBlur={() => markFieldTouched('fullName')}
                    placeholder="Ex.: António José Manuel"
                    className={inputClass('fullName')}
                  />
                  {fieldErrors.fullName && <p className="text-[11px] text-[#C94237]">{fieldErrors.fullName}</p>}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {(['Senhor', 'Senhora'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => updateField('genderTitle', t)}
                      className={`h-9 rounded-xl text-xs font-semibold border cursor-pointer ${
                        form.genderTitle === t
                          ? 'bg-white border-black/[0.18] text-[#232529]'
                          : 'bg-transparent border-black/[0.06] text-[#6E6E73]'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-[#232529]">Telefone *</label>
                  <input
                    type="tel"
                    value={form.phone}
                    onChange={(e) =>
                      updateField('phone', autoStandardizeAngolaPhoneOnChange(e.target.value, form.phone))
                    }
                    onBlur={() => {
                      const normalized = normalizeAngolaPhoneInput(form.phone);
                      if (normalized !== form.phone) updateField('phone', normalized);
                      markFieldTouched('phone');
                    }}
                    placeholder="+244 9XX XXX XXX"
                    className={inputClass('phone')}
                  />
                  {fieldErrors.phone ? (
                    <p className="text-[11px] text-[#C94237]">{fieldErrors.phone}</p>
                  ) : (
                    <AngolaPhoneLiveGuide
                      value={form.phone}
                      required
                      onApplyFormatted={(formatted) => updateField('phone', formatted)}
                    />
                  )}
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-[#232529]">E-mail (opcional)</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => updateField('email', e.target.value)}
                    onBlur={() => {
                      const normalized = normalizeEmailInput(form.email);
                      if (normalized !== form.email) updateField('email', normalized);
                      markFieldTouched('email');
                    }}
                    placeholder="exemplo@dominio.ao"
                    className={inputClass('email')}
                  />
                  {fieldErrors.email && <p className="text-[11px] text-[#C94237]">{fieldErrors.email}</p>}
                  <EmailLiveGuide
                    value={form.email}
                    onApplySuggestion={(nextEmail) => updateField('email', nextEmail)}
                  />
                </div>
              </div>

              {/* Barra vertical de progresso */}
              <ol className="space-y-2.5 pl-1">
                {WIZARD_STEPS.map((st) => {
                  const isActive = step === st.id;
                  const isDone = step > st.id;
                  return (
                    <li key={st.id}>
                      <button
                        type="button"
                        onClick={() => setStep(st.id as 1 | 2 | 3 | 4)}
                        className="flex items-center gap-3 text-left w-full cursor-pointer group"
                      >
                        <span
                          className={`w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 transition-colors ${
                            isDone
                              ? 'bg-[#232529] text-white'
                              : isActive
                              ? 'bg-[#E05A4F] text-white'
                              : 'bg-[#F2F2F7] text-[#6E6E73]'
                          }`}
                        >
                          {isDone ? <Check className="w-3.5 h-3.5" /> : st.id}
                        </span>
                        <span
                          className={`text-xs font-semibold transition-colors ${
                            isActive ? 'text-[#232529]' : 'text-[#6E6E73] group-hover:text-[#232529]'
                          }`}
                        >
                          {st.title}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </aside>

            {/* Área da etapa (8 colunas) */}
            <section className="lg:col-span-8 rounded-[24px] border border-black/[0.08] bg-white p-6 sm:p-8 space-y-6">
              <div
                key={step}
                className="space-y-5"
              >
                  <div>
                    <p className="text-[11px] font-bold text-[#E05A4F] uppercase tracking-wider">
                      Etapa {step} de 4
                    </p>
                    <h2 className="text-lg font-bold text-[#232529] mt-0.5">
                      {WIZARD_STEPS[step - 1].title}
                    </h2>
                  </div>

                  {step === 1 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#232529]">Nome do pai</label>
                        <input
                          type="text"
                          value={form.fatherName}
                          onChange={(e) => updateField('fatherName', e.target.value)}
                          className={inputClass('fatherName')}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#232529]">Nome da mãe</label>
                        <input
                          type="text"
                          value={form.motherName}
                          onChange={(e) => updateField('motherName', e.target.value)}
                          className={inputClass('motherName')}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#232529]">Data de nascimento</label>
                        <input
                          type="date"
                          value={form.birthDate}
                          onChange={(e) => updateField('birthDate', e.target.value)}
                          onBlur={() => markFieldTouched('birthDate')}
                          className={inputClass('birthDate')}
                        />
                        {fieldErrors.birthDate && <p className="text-[11px] text-[#C94237]">{fieldErrors.birthDate}</p>}
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#232529]">Estado civil</label>
                        <select
                          value={form.maritalStatus}
                          onChange={(e) => updateField('maritalStatus', e.target.value)}
                          className={inputClass('maritalStatus')}
                        >
                          <option value="Solteiro(a)">Solteiro(a)</option>
                          <option value="Casado(a)">Casado(a)</option>
                          <option value="Divorciado(a)">Divorciado(a)</option>
                          <option value="Viúvo(a)">Viúvo(a)</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#232529]">Naturalidade (município)</label>
                        <input
                          type="text"
                          value={form.naturalidade}
                          onChange={(e) => updateField('naturalidade', e.target.value)}
                          placeholder="Ex.: Malanje"
                          className={inputClass('naturalidade')}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#232529]">Província de nascimento</label>
                        <input
                          type="text"
                          value={form.birthProvince}
                          onChange={(e) => updateField('birthProvince', e.target.value)}
                          className={inputClass('birthProvince')}
                        />
                      </div>
                    </div>
                  )}

                  {step === 2 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#232529]">Número do BI *</label>
                        <input
                          type="text"
                          value={form.biNumber}
                          onChange={(e) => updateField('biNumber', e.target.value.toUpperCase())}
                          onBlur={() => markFieldTouched('biNumber')}
                          placeholder="000000000LA000"
                          className={inputClass('biNumber')}
                        />
                        {fieldErrors.biNumber && <p className="text-[11px] text-[#C94237]">{fieldErrors.biNumber}</p>}
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#232529]">Data de emissão do BI</label>
                        <input
                          type="date"
                          value={form.biIssueDate}
                          onChange={(e) => updateField('biIssueDate', e.target.value)}
                          onBlur={() => markFieldTouched('biIssueDate')}
                          className={inputClass('biIssueDate')}
                        />
                        {fieldErrors.biIssueDate && <p className="text-[11px] text-[#C94237]">{fieldErrors.biIssueDate}</p>}
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#232529]">Número de agente</label>
                        <input
                          type="text"
                          value={form.agentNumber}
                          onChange={(e) => updateField('agentNumber', e.target.value)}
                          className={inputClass('agentNumber')}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#232529]">Profissão / Função</label>
                        <input
                          type="text"
                          value={form.profession}
                          onChange={(e) => updateField('profession', e.target.value)}
                          className={inputClass('profession')}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#232529]">Categoria profissional</label>
                        <input
                          type="text"
                          value={form.professionalCategory}
                          onChange={(e) => updateField('professionalCategory', e.target.value)}
                          placeholder="Ex.: Professor do Ensino Primário"
                          className={inputClass('professionalCategory')}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#232529]">Grau / Habilitação</label>
                        <input
                          type="text"
                          value={form.degree}
                          onChange={(e) => updateField('degree', e.target.value)}
                          placeholder="Ex.: Licenciado(a)"
                          className={inputClass('degree')}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#232529]">Sector</label>
                        <input
                          type="text"
                          value={form.sector}
                          onChange={(e) => updateField('sector', e.target.value)}
                          className={inputClass('sector')}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#232529]">Província de colocação</label>
                        <input
                          type="text"
                          value={form.placementProvince}
                          onChange={(e) => updateField('placementProvince', e.target.value)}
                          className={inputClass('placementProvince')}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#232529]">Município de colocação</label>
                        <input
                          type="text"
                          value={form.placementMunicipality}
                          onChange={(e) => updateField('placementMunicipality', e.target.value)}
                          className={inputClass('placementMunicipality')}
                        />
                      </div>
                      <div className="space-y-1 sm:col-span-2">
                        <label className="text-xs font-semibold text-[#232529]">Escola de colocação *</label>
                        <input
                          type="text"
                          list="sigre-quick-schools-list"
                          value={form.placementSchool}
                          onChange={(e) => updateField('placementSchool', e.target.value)}
                          onBlur={() => markFieldTouched('placementSchool')}
                          placeholder="Selecione ou escreva o nome da escola"
                          className={inputClass('placementSchool')}
                        />
                        <datalist id="sigre-quick-schools-list">
                          {schoolsList.map((sc) => (
                            <option key={sc.id || sc.name} value={sc.name} />
                          ))}
                        </datalist>
                        {fieldErrors.placementSchool && (
                          <p className="text-[11px] text-[#C94237]">{fieldErrors.placementSchool}</p>
                        )}
                      </div>
                    </div>
                  )}

                  {step === 3 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1 sm:col-span-2">
                        <label className="text-xs font-semibold text-[#232529]">
                          Banco {activeService === 'servico' ? '*' : '(opcional)'}
                        </label>
                        <input
                          type="text"
                          list="sigre-quick-banks-list"
                          value={form.bank}
                          onChange={(e) => updateField('bank', e.target.value)}
                          onBlur={() => markFieldTouched('bank')}
                          placeholder="Ex.: Banco BAI"
                          className={inputClass('bank')}
                        />
                        <datalist id="sigre-quick-banks-list">
                          {ANGOLA_BANCOS_SERVICO.map((b) => (
                            <option key={b} value={b} />
                          ))}
                        </datalist>
                        {fieldErrors.bank && <p className="text-[11px] text-[#C94237]">{fieldErrors.bank}</p>}
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#232529]">
                          Número de conta / IBAN {activeService === 'servico' ? '*' : '(opcional)'}
                        </label>
                        <input
                          type="text"
                          value={form.bankAccount}
                          onChange={(e) => updateField('bankAccount', e.target.value)}
                          onBlur={() => markFieldTouched('bankAccount')}
                          placeholder="AO06 ..."
                          className={inputClass('bankAccount')}
                        />
                        {fieldErrors.bankAccount && (
                          <p className="text-[11px] text-[#C94237]">{fieldErrors.bankAccount}</p>
                        )}
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#232529]">
                          Salário líquido (Kz) {activeService === 'servico' ? '*' : '(opcional)'}
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={form.netSalary}
                          onChange={(e) => updateField('netSalary', e.target.value)}
                          onBlur={() => {
                            const normalized = normalizeSalaryKzInput(form.netSalary);
                            if (normalized !== form.netSalary) updateField('netSalary', normalized);
                            markFieldTouched('netSalary');
                          }}
                          placeholder="Ex.: 219.000,00"
                          className={`${inputClass('netSalary')} tabular-nums`}
                        />
                        {fieldErrors.netSalary ? (
                          <p className="text-[11px] text-[#C94237]">{fieldErrors.netSalary}</p>
                        ) : (
                          <SalaryKzLiveGuide
                            value={form.netSalary}
                            required={activeService === 'servico'}
                            onApplyNormalized={(formatted) => updateField('netSalary', formatted)}
                          />
                        )}
                      </div>
                    </div>
                  )}

                  {step === 4 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1 sm:col-span-2">
                        <label className="text-xs font-semibold text-[#232529]">Finalidade *</label>
                        <input
                          type="text"
                          list="sigre-quick-purpose-list"
                          value={form.purpose}
                          onChange={(e) => updateField('purpose', e.target.value)}
                          onBlur={() => markFieldTouched('purpose')}
                          placeholder="Selecione uma opção abaixo ou escreva a finalidade"
                          className={inputClass('purpose')}
                        />
                        <datalist id="sigre-quick-purpose-list">
                          {getServicePurposeOptions(activeService).map((p) => (
                            <option key={p.label} value={p.value} />
                          ))}
                        </datalist>
                        <ServicePurposeSelector
                          serviceType={activeService}
                          value={form.purpose}
                          onSelect={(text) => updateField('purpose', text)}
                        />
                        {fieldErrors.purpose && <p className="text-[11px] text-[#C94237]">{fieldErrors.purpose}</p>}
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#232529]">Local de emissão *</label>
                        <input
                          type="text"
                          value={form.issuePlace}
                          onChange={(e) => updateField('issuePlace', e.target.value)}
                          onBlur={() => markFieldTouched('issuePlace')}
                          className={inputClass('issuePlace')}
                        />
                        {fieldErrors.issuePlace && (
                          <p className="text-[11px] text-[#C94237]">{fieldErrors.issuePlace}</p>
                        )}
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#232529]">Data de emissão *</label>
                        <input
                          type="date"
                          value={form.issueDate}
                          onChange={(e) => updateField('issueDate', e.target.value)}
                          onBlur={() => markFieldTouched('issueDate')}
                          className={inputClass('issueDate')}
                        />
                        {fieldErrors.issueDate && (
                          <p className="text-[11px] text-[#C94237]">{fieldErrors.issueDate}</p>
                        )}
                      </div>
                      <div className="space-y-1 sm:col-span-2">
                        <label className="text-xs font-semibold text-[#232529]">Observações (opcional)</label>
                        <textarea
                          rows={3}
                          value={form.observations}
                          onChange={(e) => updateField('observations', e.target.value)}
                          placeholder="Informação complementar para a DME"
                          className="w-full p-3.5 rounded-xl bg-[#F5F5F7] text-sm text-[#232529] placeholder:text-[#8E8E93] focus:outline-none focus:bg-white focus:ring-1 focus:ring-[#E05A4F]/45"
                        />
                      </div>
                    </div>
                  )}
              </div>

              {submitError && (
                <div className="px-3.5 py-2.5 rounded-xl bg-[#FDECEB] border border-[#E05A4F]/25 text-xs text-[#C94237]">
                  {submitError}
                </div>
              )}

              <div className="pt-4 border-t border-black/[0.06] flex items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={step === 1}
                  onClick={() => setStep((s) => Math.max(1, s - 1) as 1 | 2 | 3 | 4)}
                  className="inline-flex items-center gap-1.5 h-10 px-4 rounded-full bg-[#F5F5F7] hover:bg-[#EAEAEF] text-xs sm:text-sm font-semibold text-[#232529] disabled:opacity-40 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Anterior</span>
                </button>

                {step < 4 ? (
                  <button
                    type="button"
                    onClick={() => setStep((s) => Math.min(4, s + 1) as 1 | 2 | 3 | 4)}
                    className="inline-flex items-center gap-1.5 h-10 px-5 rounded-full bg-[#232529] hover:opacity-90 text-white text-xs sm:text-sm font-semibold cursor-pointer"
                  >
                    <span>Continuar</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-2 h-10 px-6 rounded-full bg-[#E05A4F] hover:bg-[#C94237] text-white text-xs sm:text-sm font-semibold disabled:opacity-60 cursor-pointer"
                  >
                    {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{submitting ? 'A enviar...' : 'Submeter pedido'}</span>
                  </button>
                )}
              </div>
            </section>
          </div>
        </form>
      </div>
    );
  }

  // HUB INICIAL (2 COLUNAS, IGUAL AO MODELO OFICIAL, SEM SELO DIGITAL)
  return (
    <div className="min-h-screen bg-white">
      <header className="h-14 px-5 sm:px-8 border-b border-black/[0.06] flex items-center justify-between">
        <button
          type="button"
          onClick={onClose}
          className="w-8 h-8 rounded-full hover:bg-[#F5F5F7] flex items-center justify-center text-[#6E6E73] hover:text-[#232529] cursor-pointer"
          aria-label="Fechar serviços"
        >
          <X className="w-4 h-4" />
        </button>

        {onOpenMyRequests && (
          <button
            type="button"
            onClick={onOpenMyRequests}
            className="text-xs font-semibold text-[#6E6E73] hover:text-[#232529] px-3 py-1.5 rounded-full hover:bg-[#F5F5F7] transition-colors cursor-pointer"
          >
            Meus pedidos
          </button>
        )}
      </header>

      <main className="max-w-[980px] mx-auto px-5 sm:px-8 py-10 sm:py-12">
        <div className="grid grid-cols-1 md:grid-cols-[210px_minmax(0,1fr)] gap-8 items-start">
          {/* Barra lateral de filtros */}
          <nav className="space-y-1" aria-label="Categorias de serviços">
            {navItems.map((nav) => {
              const Icon = nav.icon;
              const active = filter === nav.id;
              return (
                <button
                  key={nav.id}
                  type="button"
                  onClick={() => setFilter(nav.id)}
                  className={`w-full h-10 px-3.5 rounded-xl flex items-center justify-between gap-2 text-xs sm:text-[13px] transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#F5F5F7] text-[#232529] font-semibold'
                      : 'text-[#6E6E73] hover:bg-[#FAFAFC] hover:text-[#232529] font-medium'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{nav.label}</span>
                  </span>
                  <span className="text-[11px] tabular-nums text-[#8E8E93]">{nav.count}</span>
                </button>
              );
            })}
          </nav>

          {/* Coluna direita: Título + Pesquisa + Lista */}
          <section className="space-y-4 min-w-0">
            <h1 className="text-2xl font-bold text-[#232529] tracking-[-0.02em]">Serviços</h1>

            <div className="relative">
              <Search className="w-4 h-4 text-[#8E8E93] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Pesquisar serviços ou códigos"
                className="w-full h-11 pl-11 pr-9 rounded-2xl border border-black/[0.08] bg-white text-sm text-[#232529] placeholder:text-[#8E8E93] focus:outline-none focus:border-[#E05A4F]/45 transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Limpar pesquisa"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6E6E73] hover:text-[#232529] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="rounded-[20px] border border-black/[0.08] bg-white overflow-hidden">
              <div className="px-5 py-4 border-b border-black/[0.06] flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#232529]">Catálogo de serviços</h2>
                <span className="text-xs text-[#6E6E73] tabular-nums">
                  {filteredServices.length} {filteredServices.length === 1 ? 'serviço' : 'serviços'}
                </span>
              </div>

              {filteredServices.length === 0 ? (
                <div className="px-6 py-12 text-center space-y-1.5">
                  <Building2 className="w-6 h-6 text-[#8E8E93] mx-auto" />
                  <p className="text-sm font-semibold text-[#232529]">Nenhum serviço encontrado</p>
                  <p className="text-xs text-[#6E6E73]">Tente outro filtro ou termo de pesquisa.</p>
                </div>
              ) : (
                <div className="divide-y divide-black/[0.06]">
                  {filteredServices.map((entry) => {
                    const isFav = favorites.includes(entry.id);
                    return (
                      <div
                        key={entry.id}
                        className="px-5 py-4 flex items-center justify-between gap-4 hover:bg-[#FAFAFC] transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => openService(entry)}
                          className="flex-1 text-left min-w-0 cursor-pointer flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#232529] truncate">{entry.title}</p>
                            <p className="text-[11px] text-[#8E8E93] mt-0.5 tabular-nums">
                              {entry.code}, {entry.deliveryInfo}
                            </p>
                          </div>
                          <ArrowRight className="w-4 h-4 text-[#6E6E73] shrink-0" />
                        </button>

                        <button
                          type="button"
                          onClick={() => toggleFavorite(entry.id)}
                          aria-label={isFav ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}
                          className="w-8 h-8 rounded-full hover:bg-[#F2F2F7] flex items-center justify-center shrink-0 cursor-pointer"
                        >
                          <Star
                            className={`w-4 h-4 transition-colors ${
                              isFav ? 'text-[#E05A4F] fill-[#E05A4F]' : 'text-[#8E8E93]'
                            }`}
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};
