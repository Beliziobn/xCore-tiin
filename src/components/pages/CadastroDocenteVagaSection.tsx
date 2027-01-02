import React, { useState, useEffect, useMemo, useRef } from 'react';
import { SigreDatePicker } from '../ui/SigreDatePicker';
import { SigreLocationSelect } from '../ui/SigreLocationSelect';
import { SigreCheckbox } from '../ui/SigreCheckbox';
import { ModalShell, SigreIcon, SoftTableShell, ActionProgressButton } from '../ui/SigrePrimitives';
import { useSaveFeedback } from '../ui/SaveFeedbackProvider';
import { triggerHaptic } from '../../utils/haptics';
import { A4ScaledPreviewShell } from '../documents/A4ScaledPreviewShell';
import { useVisualViewportKeyboard } from '../../hooks/useVisualViewportKeyboard';
import { getUserFriendlyExportError } from '../../utils/safeDynamicImport';
import { normalizeEmailInput } from '../../utils/smartFieldHelpers';
import { EmailLiveGuide } from '../ui/SmartFieldGuides';
import { normalizeMunicipioName } from '../../data/angolaLocations';
import { buildScopedStorageKey } from '../../utils/cacheScope';
import {
  deleteScopedDraftIdb,
  loadScopedDraftIdb,
  saveScopedDraftIdb,
} from '../../services/localWriteBehindStore';
import emblemAngolaImg from '../../assets/images/Emblem_of_Angola.svg.webp';
import {
  downloadCadastroDocenteVagaPdf,
  printSinglePageA4Clean,
} from '../../utils/declaracaoPdfGenerator';
import {
  formatColocacaoDateExtenso,
  formatColocacaoDateShort,
} from '../../utils/guiaColocacaoStorage';
import type { UserAccount } from '../../types';
import { submitQuickServiceRequest } from '../../utils/quickServicesStorage';
import { saveCadastroDocenteToFirestore, deleteCadastroDocenteFromFirestore, subscribeToCadastroDocente } from '../../utils/firestoreSync';
import { isExpressApiAvailable } from '../../utils/apiAvailability';
import {
  type VagaDocenteStatusFluxo,
  type CadastroDocenteVagaRecord,
  CADASTRO_DOCENTE_STORAGE_KEY,
  formatDateTimePt,
  loadVagaDocenteRecords,
  recordBelongsToProfessor,
  recordBelongsToDirectorSchool,
  mergeCadastroDocenteCloudSnapshot,
  syncVagasDocentesFromFirestore,
} from '../../utils/vagaDocenteStorage';
import { MobileFilterChips, NativeActionButton, NativeActionButtons } from '../mobile-native';
import { safeArray } from '../../utils/gradeDataSanitizer';

export {
  type VagaDocenteStatusFluxo,
  type CadastroDocenteVagaRecord,
  formatDateTimePt,
  loadVagaDocenteRecords,
  recordBelongsToProfessor,
  recordBelongsToDirectorSchool,
  mergeCadastroDocenteCloudSnapshot,
  syncVagasDocentesFromFirestore,
};

interface CadastroDocenteFormState {
  id?: string;
  criado?: string;
  trat: 'Senhor' | 'Senhora';
  nome: string;
  agente: string;
  grau: string;
  catSel: string;
  catOutra: string;
  instAct: string;
  munAct: string;
  munDest: string;
  escola: string;
  interesse: boolean;
  motivo: string;
  proxRes: boolean;
  motivoDet: string;
  parecer: 'Favorável' | 'Não favorável';
  dataParecer: string;
  localParecer: string;
  director: string;
  destinatarioPrep: 'À' | 'Ao';
  destinatario: string;
  destinatarioLocal: string;
  notaNumero: string;
  notaSufixo: string;
  assunto: string;
  saudacao: string;
  cargoDirector: string;
  rodapeEndereco: string;
  rodapeEmail: string;
}

export interface CadastroDocenteVagaSectionProps {
  isLoggedIn?: boolean;
  currentUser?: UserAccount | null;
}

const STORAGE_KEY = CADASTRO_DOCENTE_STORAGE_KEY;
const DRAFT_KEY = 'cadastro-docente-rascunho';

const DESTINATARIOS_SUGGESTIONS = [
  'Secretária Geral da Administração Municipal',
  'Gabinete Provincial da Educação',
  'Gabinete Provincial da Educação de Malanje',
  'Gabinete de Recursos Humanos da Administração Municipal',
  'Gabinete do Administrador Municipal',
  'Direcção Provincial da Educação',
];

export function inferDestinatarioPrep(destinatarioText?: string): 'À' | 'Ao' {
  const clean = (destinatarioText || '').trim().toLowerCase();
  if (!clean) return 'À';
  if (
    clean.startsWith('secretária') ||
    clean.startsWith('secretaria') ||
    clean.startsWith('direcção') ||
    clean.startsWith('direccao') ||
    clean.startsWith('direção') ||
    clean.startsWith('administração') ||
    clean.startsWith('administracao') ||
    clean.startsWith('repartição') ||
    clean.startsWith('secção') ||
    clean.startsWith('comissão')
  ) {
    return 'À';
  }
  if (
    clean.startsWith('gabinete') ||
    clean.includes('gabinete') ||
    clean.startsWith('director') ||
    clean.startsWith('diretor') ||
    clean.startsWith('administrador') ||
    clean.startsWith('departamento') ||
    clean.startsWith('instituto') ||
    clean.startsWith('ministério') ||
    clean.startsWith('ministerio') ||
    clean.startsWith('serviço') ||
    clean.startsWith('servico') ||
    clean.startsWith('chefe')
  ) {
    return 'Ao';
  }
  return 'À';
}

const ESCOLAS_QUESSUA_SUGGESTIONS = [
  'Escola Primária n.º 125 – Caxeta – Quêssua',
  'Complexo Escolar N.º 16 – Missão do Quêssua',
  'Complexo Escolar Católico n.º 166 MJE São Pedro – Quêssua',
  'Escola Primária do Quêssua',
  'Complexo Escolar do Quêssua',
  'Escola do I Ciclo do Ensino Secundário do Quêssua',
  'Escola Primária N.º 42 - Quêssua',
  'Complexo Escolar N.º 85 - Quêssua',
];

const GRAUS_OPTIONS = [
  '1.º Grau',
  '2.º Grau',
  '3.º Grau',
  '4.º Grau',
  '5.º Grau',
  '6.º Grau',
  '7.º Grau',
  '8.º Grau',
  '9.º Grau',
  '10.º Grau',
  '11.º Grau',
  '12.º Grau',
  '13.º Grau',
];

const CLASSES_OPTIONS = [
  '1.ª Classe',
  '2.ª Classe',
  '3.ª Classe',
  '4.ª Classe',
  '5.ª Classe',
  '6.ª Classe',
];

const CATEGORIAS_PRESET = [
  {
    value: 'Professor do Ensino Primário e Secundário',
    label: 'Professor do Ensino Primário e Secundário (P.E.P.E.S)',
  },
  {
    value: 'Professor do Ensino Primário Diplomado',
    label: 'Professor do Ensino Primário Diplomado (P.E.P.D)',
  },
  {
    value: 'Professor do I Ciclo do Ensino Secundário Diplomado',
    label: 'Professor do I Ciclo do Ensino Secundário Diplomado (P.I.C.E.S.D)',
  },
  {
    value: 'Professor do II Ciclo do Ensino Secundário Diplomado',
    label: 'Professor do II Ciclo do Ensino Secundário Diplomado (P.II.C.E.S.D)',
  },
  {
    value: 'Professor do Ensino Primário Auxiliar',
    label: 'Professor do Ensino Primário Auxiliar (P.E.P.A)',
  },
  {
    value: 'Outra',
    label: 'Outra categoria',
  },
];

const MOTIVOS_OPTIONS = [
  'Motivos de ordem pessoal',
  'Motivos de ordem familiar',
  'Motivos de saúde',
  'Outros motivos',
];

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function formatNotaHeader(notaNumero?: string, notaSufixo?: string): string {
  const num = (notaNumero || '').trim();
  const rawSuf = (notaSufixo || '/DMEQuéssua - 2026').trim() || '/DMEQuéssua - 2026';
  const suf = rawSuf.startsWith('/') ? rawSuf : `/${rawSuf}`;
  if (!num) {
    return `Nota Nº____${suf}`;
  }
  if (num.toLowerCase().startsWith('nota')) {
    return num;
  }
  return `Nota N.º ${num}${suf}`;
}

export function getNotaHeaderParts(
  notaNumero?: string,
  notaSufixo?: string
): { prefix: string; numeroPreenchido: string; suffix: string } {
  const num = (notaNumero || '').trim();
  const rawSuf = (notaSufixo || '/DMEQuéssua - 2026').trim() || '/DMEQuéssua - 2026';
  const suf = rawSuf.startsWith('/') ? rawSuf : `/${rawSuf}`;
  if (!num) {
    return { prefix: 'Nota Nº____', numeroPreenchido: '', suffix: suf };
  }
  const cleanNum = num.replace(/^nota\s*n[º°.]?\s*/i, '').trim() || num;
  return { prefix: 'Nota N.º ', numeroPreenchido: cleanNum, suffix: suf };
}

function getFreshFormState(): CadastroDocenteFormState {
  return {
    trat: 'Senhor',
    nome: '',
    agente: '',
    grau: '13.º Grau',
    catSel: 'Professor do Ensino Primário e Secundário',
    catOutra: '',
    instAct: '',
    munAct: 'Malanje',
    munDest: 'Quêssua',
    escola: '',
    interesse: true,
    motivo: 'Motivos de ordem pessoal',
    proxRes: false,
    motivoDet: '',
    parecer: 'Favorável',
    dataParecer: getTodayIso(),
    localParecer: 'Quêssua',
    director: 'Belízio Miguel dos Santos António',
    destinatarioPrep: 'À',
    destinatario: 'Secretária Geral da Administração Municipal',
    destinatarioLocal: 'QUÊSSUA',
    notaNumero: '',
    notaSufixo: '/DMEQuéssua - 2026',
    assunto: 'Pedido de Parecer sobre Solicitação de Vaga',
    saudacao: 'Cordiais saudações.',
    cargoDirector: 'O Director Municipal',
    rodapeEndereco: 'Estrada Principal do Bairro da Carreira Tiro',
    rodapeEmail: 'dmedoquessua@gmail.com',
  };
}

function getInitialFormState(): CadastroDocenteFormState {
  try {
    const raw = localStorage.getItem(buildScopedStorageKey(DRAFT_KEY));
    if (raw) {
      const parsed = JSON.parse(raw);
      const destText =
        parsed.destinatario || 'Secretária Geral da Administração Municipal';
      const inferredPrep =
        parsed.destinatarioPrep === 'Ao' || parsed.destinatarioPrep === 'À'
          ? parsed.destinatarioPrep
          : inferDestinatarioPrep(destText);
      return {
        id: parsed.id,
        criado: parsed.criado,
        trat: parsed.trat === 'Senhora' ? 'Senhora' : 'Senhor',
        nome: parsed.nome || '',
        agente: parsed.agente || '',
        grau: parsed.grau || '13.º Grau',
        catSel: parsed.catSel || 'Professor do Ensino Primário e Secundário',
        catOutra: parsed.catOutra || '',
        instAct: parsed.instAct || '',
        munAct: parsed.munAct || 'Malanje',
        munDest: parsed.munDest || 'Quêssua',
        escola: parsed.escola || '',
        interesse: typeof parsed.interesse === 'boolean' ? parsed.interesse : true,
        motivo: parsed.motivo || 'Motivos de ordem pessoal',
        proxRes: typeof parsed.proxRes === 'boolean' ? parsed.proxRes : false,
        motivoDet: parsed.motivoDet || '',
        parecer:
          parsed.parecer === 'Não favorável' ||
          parsed.parecer === 'Desfavorável' ||
          parsed.parecer === 'Não Favorável'
            ? 'Não favorável'
            : 'Favorável',
        dataParecer: parsed.dataParecer || getTodayIso(),
        localParecer: parsed.localParecer || 'Quêssua',
        director: parsed.director || 'Belízio Miguel dos Santos António',
        destinatarioPrep: inferredPrep,
        destinatario: destText,
        destinatarioLocal: parsed.destinatarioLocal || (parsed.munDest || 'QUÊSSUA').toUpperCase(),
        notaNumero: parsed.notaNumero || '',
        notaSufixo: parsed.notaSufixo || '/DMEQuéssua - 2026',
        assunto: parsed.assunto || 'Pedido de Parecer sobre Solicitação de Vaga',
        saudacao: parsed.saudacao || 'Cordiais saudações.',
        cargoDirector: parsed.cargoDirector || 'O Director Municipal',
        rodapeEndereco:
          parsed.rodapeEndereco || 'Estrada Principal do Bairro da Carreira Tiro',
        rodapeEmail: parsed.rodapeEmail || 'dmedoquessua@gmail.com',
      };
    }
  } catch {
    // ignore
  }
  return getFreshFormState();
}

const loadRecords = loadVagaDocenteRecords;

function saveRecordsToStorage(list: CadastroDocenteVagaRecord[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    if (isExpressApiAvailable()) {
      fetch('/api/network/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cadastroDocente: list }),
      }).catch((err) => console.error('[CadastroDocente] Erro ao sincronizar vagas com servidor:', err));
    }
    window.dispatchEvent(new CustomEvent('sigre-cadastro-docente-updated'));
    window.dispatchEvent(new CustomEvent('sigre-vagas-docentes-updated'));
  } catch {
    // ignore
  }
}

export const CadastroDocenteVagaSection: React.FC<CadastroDocenteVagaSectionProps> = ({
  isLoggedIn = false,
  currentUser,
}) => {
  const { showToast, notifyError } = useSaveFeedback();
  const { isKeyboardOpen } = useVisualViewportKeyboard();
  const [downloadingRecordId, setDownloadingRecordId] = useState<string | null>(null);
  const handleDownloadRowPdf = async (rec: CadastroDocenteVagaRecord) => {
    if (downloadingRecordId) return;
    triggerHaptic('selection');
    setSubmittedRecord(rec);
    setDownloadingRecordId(rec.id);
    try {
      await downloadCadastroDocenteVagaPdf(rec);
      triggerHaptic('success');
      showToast(`Pedido de Vaga de ${rec.nome} transferido em PDF.`);
    } catch (err) {
      triggerHaptic('warning');
      notifyError(getUserFriendlyExportError(err, 'Não foi possível gerar o PDF. Tente novamente ou utilize Imprimir A4.'));
    } finally {
      setDownloadingRecordId(null);
      setSubmittedRecord(null);
    }
  };
  const isDmeAdmin = Boolean(
    isLoggedIn && currentUser && currentUser.role === 'admin'
  );

  const [records, setRecords] = useState<CadastroDocenteVagaRecord[]>(() =>
    isDmeAdmin ? loadRecords() : []
  );
  const [formData, setFormData] = useState<CadastroDocenteFormState>(() => getInitialFormState());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [formErrorBanner, setFormErrorBanner] = useState<string | null>(null);
  const [submittedRecord, setSubmittedRecord] = useState<CadastroDocenteVagaRecord | null>(null);
  const [nonDmeSentConfirmation, setNonDmeSentConfirmation] = useState<{
    id: string;
    nome: string;
    escola: string;
    protocol?: string;
  } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [parecerFilter, setParecerFilter] = useState<'ALL' | 'Favorável' | 'Não favorável'>('ALL');
  const [recordToDelete, setRecordToDelete] = useState<CadastroDocenteVagaRecord | null>(null);
  const [subView, setSubView] = useState<'database' | 'preview' | 'form'>('form');

  const [showSchoolSuggestions, setShowSchoolSuggestions] = useState(false);
  const schoolDropdownRef = useRef<HTMLDivElement>(null);

  const todayISO = useMemo(() => getTodayIso(), []);

  const reloadRecords = () => {
    setRecords(loadRecords());
  };

  useEffect(() => {
    let active = true;
    void loadScopedDraftIdb<Partial<CadastroDocenteFormState>>(DRAFT_KEY).then((idbDraft) => {
      if (!active || !idbDraft || typeof idbDraft !== 'object') return;
      setFormData((prev) => ({ ...prev, ...idbDraft }));
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    void saveScopedDraftIdb(DRAFT_KEY, formData);
    try {
      localStorage.removeItem(buildScopedStorageKey(DRAFT_KEY));
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      // ignore
    }
  }, [formData]);

  useEffect(() => {
    if (!isDmeAdmin) {
      setRecords([]);
      setSubView('form');
      return;
    }
    reloadRecords();
    syncVagasDocentesFromFirestore()
      .then(() => reloadRecords())
      .catch((err) => console.error('[CadastroDocente] Erro ao sincronizar vagas docentes:', err));
    const unsub = subscribeToCadastroDocente(
      (cloudRecords) => {
        const merged = mergeCadastroDocenteCloudSnapshot(cloudRecords);
        setRecords(merged);
      },
      (err) => {
        console.error('[CadastroDocente] Erro no listener onSnapshot:', err);
      }
    );
    const handleUpdated = () => reloadRecords();
    window.addEventListener('sigre-cadastro-docente-updated', handleUpdated);
    window.addEventListener('sigre-data-synced', handleUpdated);
    window.addEventListener('storage', handleUpdated);
    return () => {
      unsub();
      window.removeEventListener('sigre-cadastro-docente-updated', handleUpdated);
      window.removeEventListener('sigre-data-synced', handleUpdated);
      window.removeEventListener('storage', handleUpdated);
    };
  }, [isDmeAdmin]);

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

  // Consolidate all schools (suggestions + stored records + admin schools)
  const allAvailableSchools = useMemo(() => {
    const set = new Set<string>(ESCOLAS_QUESSUA_SUGGESTIONS);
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

  const resolvedCategory = useMemo(() => {
    return formData.catSel === 'Outra'
      ? formData.catOutra.trim() || 'Professor'
      : formData.catSel.trim() || 'Professor do Ensino Primário e Secundário';
  }, [formData.catSel, formData.catOutra]);

  // Live preview record derived from current formData (or submittedRecord if explicitly viewing one)
  const livePreviewRecord: CadastroDocenteVagaRecord = useMemo(() => {
    if (submittedRecord) return submittedRecord;

    const destText =
      formData.destinatario.trim() || 'Secretária Geral da Administração Municipal';
    const destPrep: 'À' | 'Ao' =
      formData.destinatarioPrep === 'Ao' || formData.destinatarioPrep === 'À'
        ? formData.destinatarioPrep
        : inferDestinatarioPrep(destText);

    return {
      id: formData.id || 'QD-2026',
      criado: formData.criado || todayISO,
      trat: formData.trat || 'Senhor',
      nome: formData.nome.trim() || 'Diogo da Costa Albino da Silva',
      agente: formData.agente.trim() || '99072119',
      grau: formData.grau.trim() || '13.º Grau',
      cat: resolvedCategory,
      instAct: formData.instAct.trim() || 'Colégio Amilcar Cabral',
      munAct: formData.munAct.trim() || 'Malanje',
      munDest: formData.munDest.trim() || 'Quêssua',
      escola: formData.escola.trim() || 'Escola Primária n.º 125 – Caxeta – Quêssua',
      interesse: formData.interesse,
      motivo: formData.motivo.trim() || 'Motivos de ordem pessoal',
      proxRes: formData.proxRes,
      motivoDet: formData.motivoDet.trim(),
      parecer: formData.parecer || 'Favorável',
      dataParecer: formData.dataParecer.trim() || todayISO,
      localParecer: formData.localParecer.trim() || 'Quêssua',
      director: formData.director.trim() || 'Belízio Miguel dos Santos António',
      destinatarioPrep: destPrep,
      destinatario: destText,
      destinatarioLocal:
        formData.destinatarioLocal.trim() ||
        (formData.munDest.trim() || 'QUÊSSUA').toUpperCase(),
      notaNumero: formData.notaNumero.trim(),
      notaSufixo: formData.notaSufixo.trim() || '/DMEQuéssua - 2026',
      assunto:
        formData.assunto.trim() || 'Pedido de Parecer sobre Solicitação de Vaga',
      saudacao: formData.saudacao.trim() || 'Cordiais saudações.',
      cargoDirector: formData.cargoDirector.trim() || 'O Director Municipal',
      rodapeEndereco:
        formData.rodapeEndereco.trim() ||
        'Estrada Principal do Bairro da Carreira Tiro',
      rodapeEmail: formData.rodapeEmail.trim() || 'dmedoquessua@gmail.com',
    };
  }, [formData, submittedRecord, todayISO, resolvedCategory]);

  // Real-time duplicate check by N.º de Agente (apenas DME tem acesso à base de dados)
  const duplicateWarning = useMemo(() => {
    if (!isDmeAdmin) return null;
    const ag = formData.agente.trim();
    if (!ag) return null;
    const found = records.find(
      (r) => r.agente.trim() === ag && (!formData.id || r.id !== formData.id)
    );
    return found || null;
  }, [isDmeAdmin, formData.agente, formData.id, records]);

  const validateSingleField = (
    field: keyof CadastroDocenteFormState,
    data: CadastroDocenteFormState
  ): string => {
    switch (field) {
      case 'nome': {
        const v = data.nome.trim();
        if (!v || v.split(/\s+/).filter(Boolean).length < 2) {
          return 'Escreva o nome completo (nome e apelido).';
        }
        return '';
      }
      case 'agente': {
        const v = data.agente.trim();
        if (!/^\d{6,10}$/.test(v)) {
          return 'O número de agente deve ter entre 6 e 10 algarismos.';
        }
        return '';
      }
      case 'grau':
        return data.grau.trim() ? '' : 'Escolha o grau ou a classe.';
      case 'catSel':
        return data.catSel.trim() ? '' : 'Escolha a categoria.';
      case 'catOutra':
        return data.catSel === 'Outra' && data.catOutra.trim().length < 3
          ? 'Escreva o nome da categoria.'
          : '';
      case 'instAct':
        return data.instAct.trim().length >= 3
          ? ''
          : 'Indique a instituição onde está colocado.';
      case 'munAct':
        return data.munAct.trim().length >= 2 ? '' : 'Indique o município actual.';
      case 'munDest':
        return data.munDest.trim().length >= 2 ? '' : 'Indique o município pretendido.';
      case 'escola':
        return data.escola.trim().length >= 3 ? '' : 'Indique a escola onde pretende vaga.';
      case 'interesse':
        return data.interesse ? '' : 'Confirme o interesse em trabalhar neste município.';
      default:
        return '';
    }
  };

  const handleFieldChange = <K extends keyof CadastroDocenteFormState>(
    field: K,
    value: CadastroDocenteFormState[K]
  ) => {
    if (submittedRecord) {
      setSubmittedRecord(null);
    }

    setFormData((prev) => {
      const next = { ...prev, [field]: value };
      // Automaticamente define "À" quando for pela Secretária/Direcção e "Ao" quando for pelo Gabinete
      if (field === 'destinatario') {
        next.destinatarioPrep = inferDestinatarioPrep(String(value));
      }
      if (
        field === 'munDest' &&
        (!prev.destinatarioLocal ||
          prev.destinatarioLocal.trim().toLowerCase() === prev.munDest.trim().toLowerCase())
      ) {
        next.destinatarioLocal = String(value || 'QUÊSSUA').toUpperCase();
      }
      if (touched[field as string] || errors[field as string]) {
        const err = validateSingleField(field, next);
        setErrors((prevErr) => ({ ...prevErr, [field as string]: err }));
      }
      return next;
    });
  };

  const handleFieldBlur = (field: keyof CadastroDocenteFormState) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
    const err = validateSingleField(field, formData);
    setErrors((prev) => ({ ...prev, [field]: err }));
  };

  const handleResetForm = () => {
    triggerHaptic('selection');
    const fresh = getFreshFormState();
    setFormData(fresh);
    void deleteScopedDraftIdb(DRAFT_KEY);
    try {
      localStorage.removeItem(buildScopedStorageKey(DRAFT_KEY));
      localStorage.removeItem(DRAFT_KEY);
    } catch {}
    setErrors({});
    setTouched({});
    setFormErrorBanner(null);
    setSubmittedRecord(null);
    setSubView('form');
    showToast('Formulário de Cadastro Docente limpo.');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const fieldsToCheck: (keyof CadastroDocenteFormState)[] = [
      'nome',
      'agente',
      'grau',
      'catSel',
      'catOutra',
      'instAct',
      'munAct',
      'munDest',
      'escola',
      'interesse',
    ];

    const newErrors: Record<string, string> = {};
    let firstInvalidId: string | null = null;

    for (const f of fieldsToCheck) {
      const err = validateSingleField(f, formData);
      if (err) {
        newErrors[f] = err;
        if (!firstInvalidId) firstInvalidId = `f-cdq-${f}`;
      }
    }

    setErrors(newErrors);
    if (firstInvalidId) {
      triggerHaptic('warning');
      setFormErrorBanner('Verifique os campos assinalados a vermelho antes de guardar.');
      const el = document.getElementById(firstInvalidId);
      if (el) el.focus();
      return;
    }

    setFormErrorBanner(null);

    const finalCat =
      formData.catSel === 'Outra' ? formData.catOutra.trim() : formData.catSel.trim();

    const recordId =
      formData.id || `QD-${String(Date.now()).slice(-4)}-${String(records.length + 1).padStart(2, '0')}`;

    const destText =
      formData.destinatario.trim() || 'Secretária Geral da Administração Municipal';
    const destPrep: 'À' | 'Ao' =
      formData.destinatarioPrep === 'Ao' || formData.destinatarioPrep === 'À'
        ? formData.destinatarioPrep
        : inferDestinatarioPrep(destText);

    const newRecord: CadastroDocenteVagaRecord = {
      id: recordId,
      criado: formData.criado || getTodayIso(),
      trat: formData.trat,
      nome: formData.nome.trim(),
      agente: formData.agente.trim(),
      grau: formData.grau.trim(),
      cat: finalCat,
      instAct: formData.instAct.trim(),
      munAct: formData.munAct.trim(),
      munDest: formData.munDest.trim(),
      escola: formData.escola.trim(),
      interesse: Boolean(formData.interesse),
      motivo: formData.motivo,
      proxRes: Boolean(formData.proxRes),
      motivoDet: formData.motivoDet.trim(),
      parecer: formData.parecer || 'Favorável',
      dataParecer: formData.dataParecer || getTodayIso(),
      localParecer: formData.localParecer.trim() || 'Quêssua',
      director: formData.director.trim() || 'Belízio Miguel dos Santos António',
      destinatarioPrep: destPrep,
      destinatario: destText,
      destinatarioLocal:
        formData.destinatarioLocal.trim() ||
        (formData.munDest.trim() || 'QUÊSSUA').toUpperCase(),
      notaNumero: formData.notaNumero.trim(),
      notaSufixo: formData.notaSufixo.trim() || '/DMEQuéssua - 2026',
      assunto:
        formData.assunto.trim() || 'Pedido de Parecer sobre Solicitação de Vaga',
      saudacao: formData.saudacao.trim() || 'Cordiais saudações.',
      cargoDirector: formData.cargoDirector.trim() || 'O Director Municipal',
      rodapeEndereco:
        formData.rodapeEndereco.trim() ||
        'Estrada Principal do Bairro da Carreira Tiro',
      rodapeEmail: formData.rodapeEmail.trim() || 'dmedoquessua@gmail.com',
      ...( { _updatedAt: Date.now(), updatedAt: new Date().toISOString() } as any ),
    };

    if (isDmeAdmin) {
      const existingIdx = records.findIndex((r) => r.id === recordId);
      const updatedList =
        existingIdx >= 0
          ? records.map((r, i) => (i === existingIdx ? newRecord : r))
          : [newRecord, ...records];

      setRecords(updatedList);
      saveRecordsToStorage(updatedList);
    }

    const cloudRes = await saveCadastroDocenteToFirestore(newRecord);
    if (!cloudRes.ok && isDmeAdmin) {
      const msg = cloudRes.error || 'Erro ao gravar registo na base de dados.';
      triggerHaptic('warning');
      setFormErrorBanner(msg);
      notifyError(msg);
      return;
    }

    // Utilizadores não-DME apenas enviam o pedido para a DME (sem acesso a preview, base de dados nem PDF)
    if (!isDmeAdmin) {
      let sentProtocol: string | undefined;
      try {
        const quickRes = await submitQuickServiceRequest({
          serviceType: 'PEDIDO_VAGA',
          title: `Pedido de Vaga — ${newRecord.trat} ${newRecord.nome}`,
          requesterName: newRecord.nome,
          requesterPhone: newRecord.agente,
          requesterEmail: currentUser?.email || '',
          requesterRoleTitle: `${newRecord.cat} (${newRecord.grau})`,
          targetRole: 'ADMIN',
          targetSchoolName: newRecord.escola,
          details: {
            employeeName: newRecord.nome,
            employeeAgente: newRecord.agente,
            employeeSchoolOrDepartment: `${newRecord.instAct} (${newRecord.munAct})`,
            employeeCategory: `${newRecord.cat}, ${newRecord.grau}`,
            tratamento: newRecord.trat,
            grau: newRecord.grau,
            municipio: newRecord.munDest,
            destinationSchool: `${newRecord.escola} (${newRecord.munDest})`,
            purpose: newRecord.motivo,
            sigrePedidoVaga: {
              id: newRecord.id,
              trat: newRecord.trat,
              nome: newRecord.nome,
              agente: newRecord.agente,
              grau: newRecord.grau,
              cat: newRecord.cat,
              instAct: newRecord.instAct,
              munAct: newRecord.munAct,
              munDest: newRecord.munDest,
              escola: newRecord.escola,
              interesse: newRecord.interesse,
              motivo: newRecord.motivo,
              proxRes: newRecord.proxRes,
              motivoDet: newRecord.motivoDet,
            },
            notes: `Código: ${newRecord.id} | Colocação actual: ${newRecord.instAct} (${newRecord.munAct}) | Pretende vaga em: ${newRecord.escola} (${newRecord.munDest}) | Motivo: ${newRecord.motivo}${newRecord.proxRes ? ' (Próximo da residência)' : ''}${newRecord.motivoDet ? ` - ${newRecord.motivoDet}` : ''}`,
          },
        });
        sentProtocol = quickRes?.request?.protocol;
      } catch {
        // fallback already synced
      }

      triggerHaptic('success');
      handleResetForm();
      setNonDmeSentConfirmation({
        id: newRecord.id,
        nome: newRecord.nome,
        escola: newRecord.escola,
        protocol: sentProtocol,
      });
      showToast('Pedido de Vaga enviado com sucesso à Direcção Municipal da Educação (DME).');
      return;
    }

    triggerHaptic('success');
    setSubmittedRecord(newRecord);
    setSubView('preview');
    showToast(
      formData.id
        ? `Cadastro Docente de ${newRecord.nome} actualizado com sucesso!`
        : `Cadastro Docente de ${newRecord.nome} registado com sucesso (${newRecord.id})!`
    );
  };

  const handleEditRecord = (r: CadastroDocenteVagaRecord) => {
    triggerHaptic('selection');
    const isPresetCat = CATEGORIAS_PRESET.some(
      (c) => c.value !== 'Outra' && c.value === r.cat
    );
    const destText =
      r.destinatario || 'Secretária Geral da Administração Municipal';
    const destPrep: 'À' | 'Ao' =
      r.destinatarioPrep === 'Ao' || r.destinatarioPrep === 'À'
        ? r.destinatarioPrep
        : inferDestinatarioPrep(destText);

    setFormData({
      id: r.id,
      criado: r.criado,
      trat: r.trat || 'Senhor',
      nome: r.nome,
      agente: r.agente,
      grau: r.grau || '13.º Grau',
      catSel: isPresetCat ? r.cat : 'Outra',
      catOutra: isPresetCat ? '' : r.cat,
      instAct: r.instAct,
      munAct: r.munAct || 'Malanje',
      munDest: r.munDest || 'Quêssua',
      escola: r.escola,
      interesse: Boolean(r.interesse),
      motivo: r.motivo || 'Motivos de ordem pessoal',
      proxRes: Boolean(r.proxRes),
      motivoDet: r.motivoDet || '',
      parecer:
        r.parecer === 'Não favorável' || r.parecer === 'Desfavorável'
          ? 'Não favorável'
          : 'Favorável',
      dataParecer: r.dataParecer || todayISO,
      localParecer: r.localParecer || 'Quêssua',
      director: r.director || 'Belízio Miguel dos Santos António',
      destinatarioPrep: destPrep,
      destinatario: destText,
      destinatarioLocal:
        r.destinatarioLocal || (r.munDest || 'QUÊSSUA').toUpperCase(),
      notaNumero: r.notaNumero || '',
      notaSufixo: r.notaSufixo || '/DMEQuéssua - 2026',
      assunto: r.assunto || 'Pedido de Parecer sobre Solicitação de Vaga',
      saudacao: r.saudacao || 'Cordiais saudações.',
      cargoDirector: r.cargoDirector || 'O Director Municipal',
      rodapeEndereco:
        r.rodapeEndereco || 'Estrada Principal do Bairro da Carreira Tiro',
      rodapeEmail: r.rodapeEmail || 'dmedoquessua@gmail.com',
    });
    setSubmittedRecord(null);
    setErrors({});
    setFormErrorBanner(null);
    setSubView('form');
    showToast(`Registo de ${r.nome} (${r.id}) carregado para edição.`);
  };

  const handleUpdateParecerInline = (
    id: string,
    newParecer: 'Favorável' | 'Não favorável'
  ) => {
    triggerHaptic('selection');
    const nowTs = Date.now();
    const nowIso = new Date(nowTs).toISOString();
    const next = records.map((r) =>
      r.id === id
        ? {
            ...r,
            parecer: newParecer,
            dataParecer: r.dataParecer || getTodayIso(),
            _updatedAt: nowTs,
            updatedAt: nowIso,
          }
        : r
    );
    setRecords(next);
    saveRecordsToStorage(next);
    const updatedTarget = next.find((r) => r.id === id);
    if (updatedTarget) {
      void saveCadastroDocenteToFirestore(updatedTarget).then((res) => {
        if (!res.ok) {
          triggerHaptic('warning');
          notifyError(res.error || 'Erro ao actualizar parecer na base de dados.');
        }
      }).catch(() => {});
    }
    if (submittedRecord?.id === id) {
      setSubmittedRecord((prev) => (prev ? { ...prev, parecer: newParecer } : null));
    }
    if (formData.id === id) {
      setFormData((prev) => ({ ...prev, parecer: newParecer }));
    }
    showToast(`Parecer actualizado para "${newParecer}".`);
  };

  const handleExportCsv = () => {
    if (!records.length) {
      triggerHaptic('warning');
      notifyError('Não há fichas registadas para exportar.');
      return;
    }
    const headers = [
      'Código',
      'Data do registo',
      'Tratamento',
      'Nome completo',
      'N.º de Agente',
      'Grau ou classe',
      'Categoria',
      'Instituição actual',
      'Município actual',
      'Município pretendido',
      'Escola com vaga',
      'Confirma interesse',
      'Motivo',
      'Próximo da residência',
      'Descrição do motivo',
      'Parecer',
      'Data do parecer',
      'Local do parecer',
      'Director Municipal',
    ];
    const keys: (keyof CadastroDocenteVagaRecord)[] = [
      'id',
      'criado',
      'trat',
      'nome',
      'agente',
      'grau',
      'cat',
      'instAct',
      'munAct',
      'munDest',
      'escola',
      'interesse',
      'motivo',
      'proxRes',
      'motivoDet',
      'parecer',
      'dataParecer',
      'localParecer',
      'director',
    ];
    const esc = (v: unknown) => {
      const s = v === true ? 'Sim' : v === false ? 'Não' : String(v ?? '');
      return `"${s.replace(/"/g, '""')}"`;
    };
    const lines = [headers.map(esc).join(';')];
    records.forEach((r) => {
      lines.push(keys.map((k) => esc(r[k])).join(';'));
    });
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cadastro-docentes-quessua-${getTodayIso()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    triggerHaptic('success');
    showToast('Lista de Cadastro Docente (CSV) exportada com sucesso.');
  };

  const scopedRecords = useMemo(() => {
    const isAdmin = Boolean(isLoggedIn && currentUser?.role === 'admin');
    return isAdmin
      ? records
      : currentUser?.role === 'professor'
      ? records.filter((r) => recordBelongsToProfessor(r, currentUser))
      : currentUser?.schoolName
      ? records.filter((r) => recordBelongsToDirectorSchool(r, currentUser))
      : [];
  }, [records, isLoggedIn, currentUser]);

  const parecerChips = useMemo(() => {
    const favCount = scopedRecords.filter(
      (r) => r.parecer !== 'Não favorável' && r.parecer !== 'Desfavorável'
    ).length;
    const naoFavCount = scopedRecords.length - favCount;
    return [
      { id: 'ALL', label: 'Todos', count: scopedRecords.length },
      { id: 'Favorável', label: 'Favorável', count: favCount },
      { id: 'Não favorável', label: 'Não favorável', count: naoFavCount },
    ];
  }, [scopedRecords]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedRecords.filter((r) => {
      const normalizedParecer =
        r.parecer === 'Não favorável' || r.parecer === 'Desfavorável'
          ? 'Não favorável'
          : 'Favorável';
      if (parecerFilter !== 'ALL' && normalizedParecer !== parecerFilter) return false;
      if (!q) return true;
      return [
        r.id,
        r.nome,
        r.agente,
        r.cat,
        r.grau,
        r.instAct,
        r.munAct,
        r.escola,
        r.munDest,
        r.parecer,
        r.motivo,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [scopedRecords, searchQuery, parecerFilter]);

  const pillInputClass = (hasError?: boolean) =>
    `w-full min-h-[50px] md:min-h-0 h-auto md:h-11 px-4 rounded-[12px] md:rounded-[14px] border bg-[#FFFFFF] focus:bg-white text-[16px] text-[#1E2024] placeholder:text-[#6E6E73] outline-none transition-all ${
      hasError
        ? 'border-[#E05A4F] bg-[#FDECEB]/40 focus:border-2 focus:border-[#E05A4F] focus:ring-2 focus:ring-[#E05A4F]/15'
        : 'border-[#E8E8ED] focus:border-2 focus:border-[#E05A4F] focus:ring-2 focus:ring-[#E05A4F]/15'
    }`;

  return (
    <div id="cadastro-docente-module" className="w-full space-y-6 animate-in fade-in duration-150">
      {/* ================================================================= */}
      {/* EXEMPLAR HEADER: Circular Icon + Title + Actions + Hairline       */}
      {/* ================================================================= */}
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#E8E8ED]">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-full bg-[#F3F5F8] border border-[#E8E8ED] flex items-center justify-center text-[#1E2024] shrink-0">
            <SigreIcon name="person_add" size={20} />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-[#1E2024] tracking-tight">
              Pedido de Vaga
            </h1>
          </div>
        </div>

        {isDmeAdmin ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleResetForm}
              className="h-10 px-4 rounded-full border border-[#E8E8ED] bg-white hover:bg-[#F3F5F8] text-xs font-semibold text-[#1E2024] flex items-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer"
            >
              <SigreIcon name="add" size={14} />
              <span>Novo Registo</span>
            </button>
            <ActionProgressButton
              variant="primary"
              size="sm"
              icon="file_download"
              actionKey="cadastro-docente-header-pdf"
              onClick={() => downloadCadastroDocenteVagaPdf(livePreviewRecord)}
              className="h-10 px-4 text-xs"
            >
              Transferir PDF
            </ActionProgressButton>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                printSinglePageA4Clean('cadastro-docente-a4-sheet');
              }}
              className="h-10 px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1E2024] text-xs font-semibold flex items-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer"
            >
              <SigreIcon name="print" size={14} />
              <span>Imprimir A4</span>
            </button>
          </div>
        ) : (
          <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#F3F5F8] text-[#1E2024] border border-[#E8E8ED] text-xs font-bold">
            <SigreIcon name="send" size={14} className="text-[#E05A4F]" />
            <span>Envio Directo à DME — Emissão Exclusiva DME</span>
          </div>
        )}
      </div>

      {/* Confirmação simples para utilizadores não-DME (sem pré-visualização nem PDF) */}
      {!isDmeAdmin && nonDmeSentConfirmation && (
        <div
          role="status"
          className="no-print bg-[#F3F5F8] border border-[#E8E8ED] rounded-[24px] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-full bg-[#E05A4F]/15 text-[#E05A4F] flex items-center justify-center shrink-0">
              <SigreIcon name="check_circle" size={20} />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-bold text-[#1E2024] m-0">
                Pedido de Vaga enviado à Direcção Municipal da Educação (DME)
              </p>
              <p className="text-xs text-[#6E6E73] m-0">
                Requerente: <strong className="text-[#1E2024]">{nonDmeSentConfirmation.nome}</strong> · Escola pretendida: <strong className="text-[#1E2024]">{nonDmeSentConfirmation.escola}</strong>
                {nonDmeSentConfirmation.protocol ? ` · Protocolo: ${nonDmeSentConfirmation.protocol}` : ''}. A análise e emissão do documento oficial são feitas exclusivamente pelo pessoal da DME.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setNonDmeSentConfirmation(null)}
            className="h-9 px-4 rounded-full bg-white border border-[#E8E8ED] hover:bg-[#E8E8ED] text-xs font-semibold text-[#1E2024] cursor-pointer shrink-0"
          >
            Fechar aviso
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* BARRA DE OPÇÕES NO TOPO: Base de Dados | Pré-visualização | Formulário (Exclusivo DME) */}
      {/* ================================================================= */}
      {isDmeAdmin && (
        <div className="no-print flex flex-wrap items-center gap-1.5 sm:gap-2 bg-white p-1.5 sm:p-2 rounded-[20px] sm:rounded-full border border-[#E8E8ED] shadow-[var(--shadow-soft-pill)] w-full sm:w-fit">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              setSubView('database');
            }}
            className={`flex-1 sm:flex-initial justify-center h-10 px-3.5 sm:px-5 rounded-full text-xs sm:text-sm font-semibold flex items-center gap-2 transition-all active:scale-[0.97] cursor-pointer whitespace-nowrap ${
              subView === 'database'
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
              setSubView('preview');
            }}
            className={`flex-1 sm:flex-initial justify-center h-10 px-3.5 sm:px-5 rounded-full text-xs sm:text-sm font-semibold flex items-center gap-2 transition-all active:scale-[0.97] cursor-pointer whitespace-nowrap ${
              subView === 'preview'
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
              setSubmittedRecord(null);
              setSubView('form');
            }}
            className={`flex-1 sm:flex-initial justify-center h-10 px-3.5 sm:px-5 rounded-full text-xs sm:text-sm font-semibold flex items-center gap-2 transition-all active:scale-[0.97] cursor-pointer whitespace-nowrap ${
              subView === 'form'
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
      {/* OPÇÃO 1: BASE DE DADOS DO CADASTRO DOCENTE (EXCLUSIVO DME)        */}
      {/* ================================================================= */}
      {isDmeAdmin && subView === 'database' && (
        <section
          id="cadastro-docente-admin-list"
          className="no-print bg-white rounded-[28px] border border-[#E8E8ED] shadow-[var(--shadow-soft-card)] p-4 sm:p-6 space-y-4"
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
                  placeholder="Pesquisar docente, código, agente ou escola..."
                  aria-label="Pesquisar registos de pedido de vaga docente"
                  className="w-full min-h-[48px] h-12 pl-10 pr-3.5 rounded-full border border-[#E8E8ED] bg-[#FFFFFF] focus:bg-white text-[16px] text-[#1E2024] placeholder:text-[#6E6E73] outline-none focus:border-2 focus:border-[#E05A4F] transition-all"
                />
              </div>

              {records.length > 0 && (
                <ActionProgressButton
                  variant="secondary"
                  size="md"
                  icon="download"
                  actionKey="cadastro-docente-csv"
                  onClick={handleExportCsv}
                  className="min-h-[48px] h-12 px-3.5 text-xs"
                >
                  Exportar CSV
                </ActionProgressButton>
              )}
            </div>
          </div>

          {scopedRecords.length > 0 && (
            <div className="md:hidden">
              <MobileFilterChips
                chips={parecerChips}
                activeId={parecerFilter}
                onChange={(id) => {
                  triggerHaptic('selection');
                  setParecerFilter(id as 'ALL' | 'Favorável' | 'Não favorável');
                }}
              />
            </div>
          )}

          {/* Mobile Compact Cards (< 768px) */}
          <div className="md:hidden space-y-3">
            {safeArray(filteredRecords).length === 0 ? (
              <div className="p-6 text-center text-sm text-[#6E6E73] bg-[#F3F5F8] rounded-[16px] border border-[#E8E8ED]">
                Ainda não há pedidos de vaga docente registados. Preencha o formulário e escolha Guardar.
              </div>
            ) : (
              safeArray(filteredRecords).map((r) => {
                const isNaoFav =
                  r.parecer === 'Não favorável' || r.parecer === 'Desfavorável';
                return (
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
                          {r.trat} {r.nome}
                        </h3>
                        <p className="text-xs text-[#6E6E73] mt-0.5 truncate">
                          {r.cat}, {r.grau}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                          isNaoFav
                            ? 'bg-[#FDECEB] text-[#C94237]'
                            : 'bg-[#F3F5F8] text-[#1E2024]'
                        }`}
                      >
                        {isNaoFav ? 'Não favorável' : 'Favorável'}
                      </span>
                    </div>

                    <div className="space-y-1 text-xs text-[#1E2024]">
                      <p className="font-mono">
                        <strong className="text-[#1E2024]">{r.id}</strong>, Agente{' '}
                        <strong className="text-[#1E2024]">{r.agente}</strong> ·{' '}
                        {formatColocacaoDateShort(r.dataParecer || r.criado)}
                      </p>
                      <p className="text-[#1E2024] font-medium line-clamp-1">
                        Destino: {r.escola} ({r.munDest})
                      </p>
                      <p className="text-[#6E6E73] line-clamp-1">
                        Origem: {r.instAct} ({r.munAct})
                      </p>
                    </div>

                    <select
                      aria-label={`Parecer de ${r.nome}`}
                      value={isNaoFav ? 'Não favorável' : 'Favorável'}
                      onChange={(e) =>
                        handleUpdateParecerInline(
                          r.id,
                          e.target.value as 'Favorável' | 'Não favorável'
                        )
                      }
                      className={`w-full min-h-[44px] px-3 rounded-[12px] text-[16px] font-semibold border outline-none cursor-pointer transition-all ${
                        isNaoFav
                          ? 'bg-[#FDECEB] text-[#C94237] border-[#E05A4F]/30'
                          : 'bg-[#FFFFFF] text-[#1E2024] border-[#E8E8ED]'
                      }`}
                    >
                      <option value="Favorável">Parecer: Favorável</option>
                      <option value="Não favorável">Parecer: Não favorável</option>
                    </select>

                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#E8E8ED]">
                      <button
                        type="button"
                        onClick={() => {
                          handleEditRecord(r);
                          setSubView('preview');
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
                        className="min-h-[44px] px-3 rounded-[12px] bg-[#E05A4F] disabled:opacity-55 text-white text-xs font-semibold shadow-[var(--shadow-soft-cta)] inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer"
                      >
                        <SigreIcon name={downloadingRecordId === r.id ? 'progress_activity' : 'file_download'} spinning={downloadingRecordId === r.id} size={16} />
                        <span>{downloadingRecordId === r.id ? 'A gerar...' : 'PDF'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEditRecord(r)}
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
                        className="min-h-[44px] px-3 rounded-[12px] border border-[#E05A4F]/30 bg-[#FDECEB] text-[#C94237] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer"
                      >
                        <SigreIcon name="delete" size={16} />
                        <span>Eliminar</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <SoftTableShell className="hidden md:block">
            <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
              <table className="w-full border-collapse text-xs min-w-[860px]">
                <thead className="sticky top-0 z-10 bg-[#F3F5F8]">
                  <tr>
                    <th className="text-left px-3.5 py-2.5 border-b border-[#E8E8ED] font-semibold text-[#6E6E73]">
                      Código
                    </th>
                    <th className="text-left px-3.5 py-2.5 border-b border-[#E8E8ED] font-semibold text-[#6E6E73]">
                      Docente
                    </th>
                    <th className="text-left px-3.5 py-2.5 border-b border-[#E8E8ED] font-semibold text-[#6E6E73]">
                      Categoria & Grau
                    </th>
                    <th className="text-left px-3.5 py-2.5 border-b border-[#E8E8ED] font-semibold text-[#6E6E73]">
                      N.º Agente
                    </th>
                    <th className="text-left px-3.5 py-2.5 border-b border-[#E8E8ED] font-semibold text-[#6E6E73]">
                      Colocação Actual → Escola Pretendida
                    </th>
                    <th className="text-left px-3.5 py-2.5 border-b border-[#E8E8ED] font-semibold text-[#6E6E73]">
                      Parecer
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
                      <td colSpan={8} className="px-4 py-8 text-center text-[#6E6E73]">
                        Ainda não há pedidos de vaga docente registados. Preencha o formulário e escolha Guardar.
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
                          {r.id}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap font-bold text-[#1E2024]">
                          {r.trat} {r.nome}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap text-[#1E2024] max-w-[200px] truncate">
                          {r.cat}, {r.grau}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono text-xs whitespace-nowrap text-[#1E2024]">
                          {r.agente}
                        </td>
                        <td className="px-3.5 py-2.5 text-[#1E2024] max-w-[260px]">
                          <div className="truncate font-medium text-[#1E2024]">
                            {r.escola} ({r.munDest})
                          </div>
                          <div className="truncate text-[11px] text-[#6E6E73]">
                            Origem: {r.instAct} ({r.munAct})
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <select
                            aria-label={`Parecer de ${r.nome}`}
                            value={
                              r.parecer === 'Não favorável' || r.parecer === 'Desfavorável'
                                ? 'Não favorável'
                                : 'Favorável'
                            }
                            onChange={(e) =>
                              handleUpdateParecerInline(
                                r.id,
                                e.target.value as 'Favorável' | 'Não favorável'
                              )
                            }
                            className={`h-7 px-2.5 rounded-full text-[11px] font-bold border outline-none cursor-pointer transition-colors ${
                              r.parecer === 'Não favorável' || r.parecer === 'Desfavorável'
                                ? 'bg-[#FDECEB] text-[#C94237] border-[#E05A4F]/25'
                                : 'bg-[#F3F5F8] text-[#1E2024] border-[#E8E8ED]'
                            }`}
                          >
                            <option value="Favorável">Favorável</option>
                            <option value="Não favorável">Não favorável</option>
                          </select>
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap text-[#1E2024]">
                          {formatColocacaoDateShort(r.dataParecer || r.criado)}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                handleEditRecord(r);
                                setSubView('preview');
                              }}
                              className="px-2.5 py-1 rounded-full bg-[#F3F5F8] text-[#1E2024] text-[11px] font-semibold hover:bg-[#E8E8ED] transition-all active:scale-[0.97] cursor-pointer inline-flex items-center gap-1"
                              title="Ver pré-visualização oficial A4"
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
                              <SigreIcon name={downloadingRecordId === r.id ? 'progress_activity' : 'file_download'} spinning={downloadingRecordId === r.id} size={12} />
                              <span>{downloadingRecordId === r.id ? '...' : 'PDF'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleEditRecord(r)}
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
                              className="p-1.5 rounded-full border border-[#E05A4F]/30 text-[#C94237] hover:bg-[#FDECEB] transition-all active:scale-[0.97] cursor-pointer"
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
      {/* OPÇÃO 2: PRÉ-VISUALIZAÇÃO DO DOCUMENTO SENDO PREENCHIDO (A4 — EXCLUSIVO DME) */}
      {/* ================================================================= */}
      {isDmeAdmin && (
      <section
        id="cadastro-docente-live-preview-panel"
        aria-live="polite"
        className={`${
          subView === 'preview' ? 'block' : 'hidden print:block'
        } bg-white rounded-[28px] border border-[#E8E8ED] shadow-[var(--shadow-soft-card)] p-5 sm:p-6 space-y-4 print:border-0 print:p-0 print:shadow-none`}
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
              <span className="text-xs font-bold text-[#E05A4F]">— {livePreviewRecord.nome}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Quick toggle: À Secretária vs Ao Gabinete */}
            <div
              className="inline-flex items-center bg-[#F3F5F8] p-1 rounded-full border border-[#E8E8ED]"
              title="Alternar destinatário entre Secretária (À) e Gabinete (Ao)"
            >
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  handleFieldChange(
                    'destinatario',
                    'Secretária Geral da Administração Municipal'
                  );
                  handleFieldChange('destinatarioPrep', 'À');
                }}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition-all active:scale-[0.97] cursor-pointer ${
                  livePreviewRecord.destinatarioPrep !== 'Ao'
                    ? 'bg-white text-[#1E2024] shadow-[var(--shadow-soft-pill)]'
                    : 'text-[#6E6E73] hover:text-[#1E2024]'
                }`}
              >
                À Secretária
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  const currentDest = (formData.destinatario || '').trim();
                  const nextDest = currentDest.toLowerCase().includes('gabinete')
                    ? currentDest
                    : 'Gabinete Provincial da Educação';
                  handleFieldChange('destinatario', nextDest);
                  handleFieldChange('destinatarioPrep', 'Ao');
                }}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition-all active:scale-[0.97] cursor-pointer ${
                  livePreviewRecord.destinatarioPrep === 'Ao'
                    ? 'bg-white text-[#1E2024] shadow-[var(--shadow-soft-pill)]'
                    : 'text-[#6E6E73] hover:text-[#1E2024]'
                }`}
              >
                Ao Gabinete
              </button>
            </div>

            <div className="inline-flex items-center bg-[#F3F5F8] p-1 rounded-full border border-[#E8E8ED]">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  handleFieldChange('trat', 'Senhor');
                }}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition-all active:scale-[0.97] cursor-pointer ${
                  livePreviewRecord.trat !== 'Senhora'
                    ? 'bg-white text-[#1E2024] shadow-[var(--shadow-soft-pill)]'
                    : 'text-[#6E6E73] hover:text-[#1E2024]'
                }`}
              >
                Senhor
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  handleFieldChange('trat', 'Senhora');
                }}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition-all active:scale-[0.97] cursor-pointer ${
                  livePreviewRecord.trat === 'Senhora'
                    ? 'bg-white text-[#1E2024] shadow-[var(--shadow-soft-pill)]'
                    : 'text-[#6E6E73] hover:text-[#1E2024]'
                }`}
              >
                Senhora
              </button>
            </div>

            <ActionProgressButton
              variant="primary"
              size="sm"
              icon="file_download"
              actionKey="cadastro-docente-preview-pdf"
              onClick={() => downloadCadastroDocenteVagaPdf(livePreviewRecord)}
              className="hidden md:inline-flex h-9 px-3.5 text-xs"
            >
              Transferir PDF
            </ActionProgressButton>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                printSinglePageA4Clean('cadastro-docente-a4-sheet');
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
          title="Cadastro Docente / Vaga (A4)"
          onPrint={() => printSinglePageA4Clean('cadastro-docente-a4-sheet')}
        >
          <div
            id="cadastro-docente-a4-sheet"
            className="bg-white w-[794px] max-w-none min-h-[297mm] p-10 md:px-[22mm] md:pt-[14mm] md:pb-[14mm] border border-[#E8E8ED] print:border-0 print:w-full print:max-w-none shadow-[var(--shadow-soft-card)] print:shadow-none text-black mx-auto flex flex-col justify-between"
            style={{
              fontFamily: "'Times New Roman', Times, serif",
            }}
          >
            {(() => {
              const isFem = livePreviewRecord.trat === 'Senhora';
              const profTitle = isFem ? 'Professora' : 'Professor';
              const peloPela = isFem ? 'pela' : 'pelo';
              const portadorLabel = isFem ? 'portadora' : 'portador';
              const colocadoLabel = isFem ? 'colocada' : 'colocado';
              const peloRequerente = isFem ? 'pela requerente' : 'pelo requerente';
              const doReferidoDocente = isFem ? 'da referida docente' : 'do referido docente';

              const munDest = livePreviewRecord.munDest || 'Quêssua';
              const isQuessuaDest =
                munDest.toLowerCase().includes('quêssua') ||
                munDest.toLowerCase().includes('quessua');
              const prepDateMun = isQuessuaDest ? 'do' : 'de';

              const localVal = livePreviewRecord.localParecer || munDest;
              const isQuessuaLocal =
                localVal.toLowerCase().includes('quêssua') ||
                localVal.toLowerCase().includes('quessua');
              const noNaLocal = isQuessuaLocal ? 'no' : 'em';

              const resolvedDestinatario =
                livePreviewRecord.destinatario ||
                'Secretária Geral da Administração Municipal';
              const resolvedDestPrep: 'À' | 'Ao' =
                livePreviewRecord.destinatarioPrep === 'Ao' ||
                livePreviewRecord.destinatarioPrep === 'À'
                  ? livePreviewRecord.destinatarioPrep
                  : inferDestinatarioPrep(resolvedDestinatario);
              const resolvedDestLocal = (
                livePreviewRecord.destinatarioLocal || munDest
              ).toUpperCase();
              const resolvedAssunto =
                livePreviewRecord.assunto ||
                'Pedido de Parecer sobre Solicitação de Vaga';
              const resolvedSaudacao =
                livePreviewRecord.saudacao || 'Cordiais saudações.';
              const resolvedCargoDirector =
                livePreviewRecord.cargoDirector || 'O Director Municipal';
              const resolvedRodapeEndereco =
                livePreviewRecord.rodapeEndereco ||
                'Estrada Principal do Bairro da Carreira Tiro';
              const resolvedRodapeEmail =
                livePreviewRecord.rodapeEmail || 'dmedoquessua@gmail.com';

              const getInstPrep = (name: string): string => {
                const n = (name || '').trim().toLowerCase();
                if (
                  n.startsWith('colégio') ||
                  n.startsWith('colegio') ||
                  n.startsWith('complexo') ||
                  n.startsWith('liceu') ||
                  n.startsWith('instituto') ||
                  n.startsWith('centro') ||
                  n.startsWith('magistério') ||
                  n.startsWith('magisterio') ||
                  n.startsWith('gabinete')
                ) {
                  return 'no';
                }
                if (
                  n.startsWith('escola') ||
                  n.startsWith('direcção') ||
                  n.startsWith('direcao') ||
                  n.startsWith('administração') ||
                  n.startsWith('administracao') ||
                  n.startsWith('repartição') ||
                  n.startsWith('missão') ||
                  n.startsWith('missao')
                ) {
                  return 'na';
                }
                return 'em';
              };

              const prepInstAct = getInstPrep(livePreviewRecord.instAct);
              const prepEscola = getInstPrep(livePreviewRecord.escola);
              const isDesfavoravel =
                livePreviewRecord.parecer === 'Não favorável' ||
                livePreviewRecord.parecer === 'Desfavorável';
              const dataExtenso =
                formatColocacaoDateExtenso(livePreviewRecord.dataParecer) || '14 de Julho de 2026';

              return (
                <>
                  {/* TOP & MAIN CONTENT */}
                  <div>
                    {/* 1. CABEÇALHO INSTITUCIONAL CENTRADO */}
                    <div className="text-center" style={{ lineHeight: 1.32 }}>
                      <div className="flex justify-center mb-1.5">
                        <img
                          src={emblemAngolaImg}
                          alt="Insígnia da República de Angola"
                          style={{ height: '56px', width: 'auto', objectFit: 'contain' }}
                        />
                      </div>
                      <p
                        className="m-0 uppercase"
                        style={{ fontSize: '10.5pt', fontWeight: 400, letterSpacing: '0.01em' }}
                      >
                        REPÚBLICA DE ANGOLA
                      </p>
                      <p
                        className="m-0 uppercase"
                        style={{ fontSize: '10.5pt', fontWeight: 400, letterSpacing: '0.01em' }}
                      >
                        GOVERNO PROVINCIAL DE MALANJE
                      </p>
                      <p
                        className="m-0"
                        style={{ fontSize: '10.8pt', fontWeight: 700 }}
                      >
                        Administração Municipal {prepDateMun} {munDest}
                      </p>
                      <p
                        className="m-0 uppercase"
                        style={{ fontSize: '10.8pt', fontWeight: 700, letterSpacing: '0.01em' }}
                      >
                        DIRECÇÃO MUNICIPAL DA EDUCAÇÃO
                      </p>
                    </div>

                    {/* 2. QUADRO DO DESTINATÁRIO COM 4 CANTONEIRAS EM "L" (À DIREITA) */}
                    <div className="flex justify-end mt-5 mb-6">
                      <div
                        className="relative"
                        style={{
                          width: '325px',
                          maxWidth: '100%',
                          padding: '13px 22px 15px 22px',
                          fontSize: '10.5pt',
                          lineHeight: 1.35,
                        }}
                      >
                        {/* Cantoneira Superior Esquerda */}
                        <svg
                          viewBox="0 0 24 24"
                          className="w-5 h-5 absolute top-0 left-0 pointer-events-none"
                          aria-hidden="true"
                        >
                          <polygon
                            points="1,1 22,1 17,6 6,6 6,17 1,22"
                            fill="#383B42"
                            stroke="#1E2024"
                            strokeWidth="1.3"
                            strokeLinejoin="round"
                          />
                        </svg>

                        {/* Cantoneira Superior Direita */}
                        <svg
                          viewBox="0 0 24 24"
                          className="w-5 h-5 absolute top-0 right-0 pointer-events-none"
                          aria-hidden="true"
                        >
                          <polygon
                            points="23,1 2,1 7,6 18,6 18,17 23,22"
                            fill="#383B42"
                            stroke="#1E2024"
                            strokeWidth="1.3"
                            strokeLinejoin="round"
                          />
                        </svg>

                        {/* Cantoneira Inferior Esquerda */}
                        <svg
                          viewBox="0 0 24 24"
                          className="w-5 h-5 absolute bottom-0 left-0 pointer-events-none"
                          aria-hidden="true"
                        >
                          <polygon
                            points="1,23 22,23 17,18 6,18 6,7 1,2"
                            fill="#383B42"
                            stroke="#1E2024"
                            strokeWidth="1.3"
                            strokeLinejoin="round"
                          />
                        </svg>

                        {/* Cantoneira Inferior Direita */}
                        <svg
                          viewBox="0 0 24 24"
                          className="w-5 h-5 absolute bottom-0 right-0 pointer-events-none"
                          aria-hidden="true"
                        >
                          <polygon
                            points="23,23 2,23 7,18 18,18 18,7 23,2"
                            fill="#383B42"
                            stroke="#1E2024"
                            strokeWidth="1.3"
                            strokeLinejoin="round"
                          />
                        </svg>

                        <p
                          className="m-0 font-bold"
                          style={{ textIndent: 0, fontSize: '10.5pt' }}
                        >
                          {resolvedDestPrep}
                        </p>
                        <p
                          className="m-0 mt-3.5"
                          style={{ textIndent: 0, fontSize: '10.2pt', fontWeight: 400 }}
                        >
                          {resolvedDestinatario}
                        </p>
                        <p
                          className="m-0 mt-4 text-center font-bold underline uppercase"
                          style={{ textIndent: 0, fontSize: '10.5pt', textUnderlineOffset: '2px' }}
                        >
                          {resolvedDestLocal}
                        </p>
                      </div>
                    </div>

                    {/* 3. NOTA Nº, ASSUNTO E SAUDAÇÃO */}
                    <div className="mb-5" style={{ fontSize: '10.8pt', lineHeight: 1.5 }}>
                      <p
                        className="m-0 mb-3 font-bold"
                        style={{ textIndent: 0, marginLeft: '370px' }}
                      >
                        {(() => {
                          const notaParts = getNotaHeaderParts(
                            livePreviewRecord.notaNumero,
                            livePreviewRecord.notaSufixo
                          );
                          return (
                            <>
                              {notaParts.prefix}
                              {notaParts.numeroPreenchido && (
                                <span
                                  className="a4-nota-numero-azul"
                                  style={{ color: '#1E2024' }}
                                >
                                  {notaParts.numeroPreenchido}
                                </span>
                              )}
                              {notaParts.suffix}
                            </>
                          );
                        })()}
                      </p>
                      <p
                        className="m-0 font-bold"
                        style={{ textIndent: 0 }}
                      >
                        {resolvedAssunto.toUpperCase().startsWith('ASSUNTO:')
                          ? resolvedAssunto
                          : `ASSUNTO: ${resolvedAssunto}`}
                      </p>
                      <p
                        className="m-0 mt-4"
                        style={{ textIndent: 0 }}
                      >
                        {resolvedSaudacao}
                      </p>
                    </div>

                    {/* 4. CORPO DO PARECER (4 PARÁGRAFOS JUSTIFICADOS SEM INDENTAÇÃO) */}
                    <div
                      className="space-y-4 text-justify"
                      style={{ fontSize: '10.8pt', lineHeight: 1.65 }}
                    >
                      <p className="m-0" style={{ textIndent: 0 }}>
                        A Direcção Municipal da Educação, em atenção à solicitação e ao pedido de
                        parecer relativos à concessão de vaga apresentados {peloPela}{' '}
                        <strong
                          className="a4-cadastrado-nome"
                          style={{ color: '#C94237' }}
                        >
                          {livePreviewRecord.nome}
                        </strong>
                        {(livePreviewRecord.cat || livePreviewRecord.grau) && (
                          <>
                            , com a categoria de{' '}
                            <strong>
                              {[livePreviewRecord.cat, livePreviewRecord.grau]
                                .map((v) => (v || '').trim())
                                .filter(Boolean)
                                .join(', ')}
                            </strong>
                          </>
                        )}
                        , {portadorLabel} do n.º de Agente{' '}
                        <strong>{livePreviewRecord.agente}</strong>, actualmente {colocadoLabel}{' '}
                        {prepInstAct} {livePreviewRecord.instAct}, Município de{' '}
                        {livePreviewRecord.munAct}, <strong>após análise do processo</strong>, é de
                        parecer que:
                      </p>

                      {!isDesfavoravel ? (
                        <p className="m-0" style={{ textIndent: 0 }}>
                          Considerando os motivos invocados {peloRequerente} e verificando-se a
                          existência de vaga disponível {prepEscola}{' '}
                          <strong>{livePreviewRecord.escola}</strong>, esta Direcção Municipal da
                          Educação é de <strong>parecer favorável</strong> ao acolhimento{' '}
                          {doReferidoDocente} neste Município.
                        </p>
                      ) : (
                        <p className="m-0" style={{ textIndent: 0 }}>
                          Considerando os motivos invocados {peloRequerente} e após verificação do
                          quadro de pessoal {prepEscola}{' '}
                          <strong>{livePreviewRecord.escola}</strong>, esta Direcção Municipal da
                          Educação é de <strong>parecer não favorável</strong> ao acolhimento{' '}
                          {doReferidoDocente} neste Município.
                        </p>
                      )}

                      {!isDesfavoravel ? (
                        <p className="m-0" style={{ textIndent: 0 }}>
                          Assim, entendemos não existir qualquer impedimento de ordem administrativa
                          ou funcional para a efectivação da sua transferência, pelo que remetemos o
                          presente parecer para os devidos efeitos.
                        </p>
                      ) : (
                        <p className="m-0" style={{ textIndent: 0 }}>
                          Assim, verificando-se impedimento de ordem administrativa ou
                          indisponibilidade de vaga para a efectivação da sua transferência,
                          remetemos o presente parecer para os devidos efeitos.
                        </p>
                      )}

                      <p className="m-0" style={{ textIndent: 0 }}>
                        Sem outro assunto de momento, apresentamos os nossos melhores cumprimentos.
                      </p>
                    </div>

                    {/* 5. DATA E ASSINATURA DO DIRECTOR MUNICIPAL */}
                    <div
                      className="mt-10 text-center"
                      style={{ fontSize: '10.8pt', lineHeight: 1.55 }}
                    >
                      <p className="m-0 font-bold" style={{ textIndent: 0 }}>
                        {localVal}, aos {dataExtenso}.
                      </p>

                      <p className="m-0 mt-1 font-bold" style={{ textIndent: 0 }}>
                        {resolvedCargoDirector}
                      </p>

                      <div
                        className="mx-auto"
                        style={{
                          width: '250px',
                          borderBottom: '1.5px solid #000',
                          marginTop: '34px',
                          marginBottom: '10px',
                        }}
                      />

                      {livePreviewRecord.director && (
                        <p className="m-0 font-bold" style={{ textIndent: 0 }}>
                          {livePreviewRecord.director}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* 6. RODAPÉ INSTITUCIONAL (ENDEREÇO À ESQUERDA + EMBLEMA GOVERNO DE ANGOLA | malanje.gov.ao À DIREITA) */}
                  <div className="pt-8 mt-8 flex items-end justify-between gap-4">
                    <div
                      className="text-left"
                      style={{ fontSize: '7.5pt', lineHeight: 1.35, color: '#1E2024' }}
                    >
                      <p className="m-0 font-bold" style={{ textIndent: 0 }}>
                        Direcção Municipal da Educação {prepDateMun} {munDest}
                      </p>
                      <p className="m-0" style={{ textIndent: 0 }}>
                        {resolvedRodapeEndereco}
                      </p>
                      <p className="m-0" style={{ textIndent: 0 }}>
                        E-mail:{' '}
                        <strong style={{ fontSize: '9.2pt', fontWeight: 700 }}>
                          {resolvedRodapeEmail}
                        </strong>
                      </p>
                    </div>

                    {/* Logótipo Institucional: GOVERNO DE ANGOLA | malanje.gov.ao */}
                    <div className="flex items-center gap-2 shrink-0 select-none">
                      <svg
                        viewBox="0 0 44 40"
                        className="h-9 w-auto shrink-0"
                        aria-hidden="true"
                      >
                        {/* Perna esquerda vermelha do "A" */}
                        <polygon points="4,38 14,3 22,3 14,38" fill="#C94237" />
                        {/* Perna direita preta do "A" */}
                        <polygon points="18,3 25,3 34,38 24,38" fill="#1E2024" />
                        {/* Faixa inferior e estrela */}
                        <polygon points="10,27 27,22 25,30 8,34" fill="#383B42" />
                        <polygon
                          points="20,16 21.4,19.6 25.2,19.8 22.2,22.1 23.2,25.8 20,23.7 16.8,25.8 17.8,22.1 14.8,19.8 18.6,19.6"
                          fill="#383B42"
                        />
                      </svg>

                      <div className="leading-none text-left">
                        <div
                          style={{
                            fontSize: '5.5pt',
                            letterSpacing: '0.18em',
                            color: '#383B42',
                            fontWeight: 600,
                          }}
                        >
                          GOVERNO DE
                        </div>
                        <div
                          style={{
                            fontSize: '12.5pt',
                            fontWeight: 800,
                            letterSpacing: '0.03em',
                            color: '#1E2024',
                            lineHeight: 1.05,
                          }}
                        >
                          ANGOLA
                        </div>
                      </div>

                      <div
                        style={{
                          width: '1px',
                          height: '26px',
                          backgroundColor: '#E8E8ED',
                          margin: '0 4px',
                        }}
                      />

                      <div className="leading-tight text-left">
                        <div style={{ fontSize: '8.5pt', fontWeight: 800 }}>
                          <span style={{ color: '#1E2024' }}>malanje</span>
                          <span style={{ color: '#C94237' }}>.gov.ao</span>
                        </div>
                        <div
                          style={{
                            fontSize: '4.5pt',
                            color: '#6E6E73',
                            lineHeight: 1.15,
                          }}
                        >
                          Portal Oficial do Governo Provincial
                        </div>
                      </div>
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        </A4ScaledPreviewShell>

        <div className={`md:hidden no-print sticky bottom-3 z-20 pt-1 ${isKeyboardOpen ? 'hidden' : ''}`}>
          <div className="bg-white/95 backdrop-blur-xs rounded-[18px] p-2 border border-[#E8E8ED] shadow-[var(--shadow-soft-pill)]">
            <NativeActionButtons direction="row">
              <NativeActionButton
                variant="primary"
                fullWidth
                icon={<SigreIcon name="file_download" size={16} />}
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
                  printSinglePageA4Clean('cadastro-docente-a4-sheet');
                }}
              >
                Imprimir A4
              </NativeActionButton>
            </NativeActionButtons>
          </div>
        </div>
      </section>
      )}

      {/* ================================================================= */}
      {/* OPÇÃO 3: FORMULÁRIO NO ESTILO DO EXEMPLAR                         */}
      {/* ================================================================= */}
      {(!isDmeAdmin || subView === 'form') && (
        <div className="no-print bg-white rounded-[28px] border border-[#E8E8ED] shadow-[var(--shadow-soft-card)] p-4 sm:p-6 md:p-8 space-y-6 sm:space-y-7">
          {/* Duplicate Alert */}
          {duplicateWarning && (
            <div
              role="alert"
              className="bg-[#F3F5F8] border border-[#E8E8ED] rounded-[20px] p-4 flex items-start gap-3 text-[#1E2024]"
            >
              <SigreIcon name="warning" size={20} className="text-[#E05A4F] shrink-0 mt-0.5" />
              <div className="text-xs sm:text-sm space-y-1 flex-1">
                <p className="font-bold">
                  Este docente já possui pedido registado ({duplicateWarning.id})
                </p>
                <p>
                  Já consta <strong>{duplicateWarning.nome}</strong> (Agente n.º{' '}
                  <strong>{duplicateWarning.agente}</strong>) com pedido para a escola{' '}
                  <strong>{duplicateWarning.escola}</strong>.
                </p>
                <div className="pt-1 flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleEditRecord(duplicateWarning)}
                    className="px-3.5 py-1.5 bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1E2024] rounded-full text-xs font-semibold cursor-pointer transition-all active:scale-[0.97]"
                  >
                    Carregar Registo Existente
                  </button>
                </div>
              </div>
            </div>
          )}

          {formData.id && (
            <div className="flex items-center justify-end gap-4">
              <span className="px-3 py-1 rounded-full bg-[#F3F5F8] text-xs font-semibold text-[#1E2024]">
                A editar Ficha N.º {formData.id}
              </span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-7">
            {/* SECÇÃO 1: Identificação do Docente */}
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <h3 className="text-[13px] font-bold text-[#1E2024] whitespace-nowrap">
                  1. Identificação do Docente
                </h3>
                <div className="h-px bg-[#E8E8ED] flex-1" />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5">
                <div>
                  <label
                    htmlFor="f-cdq-trat"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Tratamento
                  </label>
                  <select
                    id="f-cdq-trat"
                    value={formData.trat}
                    onChange={(e) =>
                      handleFieldChange('trat', e.target.value as 'Senhor' | 'Senhora')
                    }
                    className={pillInputClass(false)}
                  >
                    <option value="Senhor">Senhor</option>
                    <option value="Senhora">Senhora</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="f-cdq-agente"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Número de agente
                  </label>
                  <input
                    id="f-cdq-agente"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={12}
                    value={formData.agente}
                    onChange={(e) =>
                      handleFieldChange('agente', e.target.value.replace(/\D/g, ''))
                    }
                    onBlur={() => handleFieldBlur('agente')}
                    placeholder="Ex.: 88206815"
                    className={`${pillInputClass(Boolean(errors.agente))} font-mono`}
                  />
                  <p className="text-[11px] text-[#6E6E73] mt-1">
                    Entre 6 e 10 algarismos, sem espaços.
                  </p>
                  {errors.agente && (
                    <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.agente}</p>
                  )}
                </div>

                <div className="md:col-span-2">
                  <label
                    htmlFor="f-cdq-nome"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Nome completo
                  </label>
                  <input
                    id="f-cdq-nome"
                    type="text"
                    autoComplete="name"
                    value={formData.nome}
                    onChange={(e) => handleFieldChange('nome', e.target.value)}
                    onBlur={() => handleFieldBlur('nome')}
                    placeholder="Ex.: Mateus Joaquim Manuel"
                    className={pillInputClass(Boolean(errors.nome))}
                  />
                  {errors.nome && (
                    <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.nome}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="f-cdq-catSel"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Categoria profissional
                  </label>
                  <select
                    id="f-cdq-catSel"
                    value={formData.catSel}
                    onChange={(e) => handleFieldChange('catSel', e.target.value)}
                    onBlur={() => handleFieldBlur('catSel')}
                    className={pillInputClass(Boolean(errors.catSel))}
                  >
                    <option value="">Seleccione a categoria</option>
                    {CATEGORIAS_PRESET.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  {errors.catSel && (
                    <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.catSel}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="f-cdq-grau"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Grau ou classe
                  </label>
                  <select
                    id="f-cdq-grau"
                    value={formData.grau}
                    onChange={(e) => handleFieldChange('grau', e.target.value)}
                    onBlur={() => handleFieldBlur('grau')}
                    className={pillInputClass(Boolean(errors.grau))}
                  >
                    <option value="">Seleccione</option>
                    <optgroup label="Grau">
                      {GRAUS_OPTIONS.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Classe">
                      {CLASSES_OPTIONS.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                  {errors.grau && (
                    <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.grau}</p>
                  )}
                </div>

                {formData.catSel === 'Outra' && (
                  <div className="md:col-span-2">
                    <label
                      htmlFor="f-cdq-catOutra"
                      className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                    >
                      Qual categoria?
                    </label>
                    <input
                      id="f-cdq-catOutra"
                      type="text"
                      value={formData.catOutra}
                      onChange={(e) => handleFieldChange('catOutra', e.target.value)}
                      onBlur={() => handleFieldBlur('catOutra')}
                      placeholder="Escreva a categoria profissional por extenso"
                      className={pillInputClass(Boolean(errors.catOutra))}
                    />
                    {errors.catOutra && (
                      <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.catOutra}</p>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* SECÇÃO 2: Colocação Actual */}
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <h3 className="text-[13px] font-bold text-[#1E2024] whitespace-nowrap">
                  2. Colocação Actual
                </h3>
                <div className="h-px bg-[#E8E8ED] flex-1" />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5">
                <div className="md:col-span-2">
                  <label
                    htmlFor="f-cdq-instAct"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Instituição onde trabalha actualmente
                  </label>
                  <input
                    id="f-cdq-instAct"
                    type="text"
                    value={formData.instAct}
                    onChange={(e) => handleFieldChange('instAct', e.target.value)}
                    onBlur={() => handleFieldBlur('instAct')}
                    placeholder="Ex.: Direcção Municipal da Educação de Malanje ou nome da escola"
                    className={pillInputClass(Boolean(errors.instAct))}
                  />
                  {errors.instAct && (
                    <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.instAct}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="f-cdq-munAct"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Município actual
                  </label>
                  <SigreLocationSelect
                    id="f-cdq-munAct"
                    kind="municipio"
                    province="Malanje"
                    value={formData.munAct}
                    invalid={Boolean(errors.munAct)}
                    onChange={(val) => handleFieldChange('munAct', normalizeMunicipioName(val, 'Malanje'))}
                    onBlur={() => handleFieldBlur('munAct')}
                    aria-label="Município actual"
                  />
                  {errors.munAct && (
                    <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.munAct}</p>
                  )}
                </div>
              </div>
            </div>

            {/* SECÇÃO 3: Vaga Pretendida */}
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <h3 className="text-[13px] font-bold text-[#1E2024] whitespace-nowrap">
                  3. Vaga Pretendida
                </h3>
                <div className="h-px bg-[#E8E8ED] flex-1" />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5">
                <div>
                  <label
                    htmlFor="f-cdq-munDest"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Município onde pretende trabalhar
                  </label>
                  <SigreLocationSelect
                    id="f-cdq-munDest"
                    kind="municipio"
                    province="Malanje"
                    value={formData.munDest}
                    invalid={Boolean(errors.munDest)}
                    onChange={(val) => handleFieldChange('munDest', normalizeMunicipioName(val, 'Malanje'))}
                    onBlur={() => handleFieldBlur('munDest')}
                    aria-label="Município onde pretende trabalhar"
                  />
                  {errors.munDest && (
                    <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.munDest}</p>
                  )}
                </div>

                <div className="md:col-span-2">
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="f-cdq-escola"
                      className="block text-[13px] font-semibold text-[#1E2024]"
                    >
                      Escola com vaga pretendida
                    </label>
                    {isExactRegisteredSchool && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1E2024] bg-[#F3F5F8] border border-[#E8E8ED] px-2.5 py-0.5 rounded-full">
                        <SigreIcon name="check" size={12} className="text-[#E05A4F]" />
                        Escola registada na rede
                      </span>
                    )}
                  </div>

                  <div ref={schoolDropdownRef} className="relative">
                    <div className="relative flex items-center">
                      <SigreIcon name="school" size={16} className="text-[#6E6E73] absolute left-4 pointer-events-none" />
                      <input
                        id="f-cdq-escola"
                        type="text"
                        autoComplete="off"
                        value={formData.escola}
                        onFocus={() => setShowSchoolSuggestions(true)}
                        onChange={(e) => {
                          handleFieldChange('escola', e.target.value);
                          setShowSchoolSuggestions(true);
                        }}
                        onBlur={() => handleFieldBlur('escola')}
                        placeholder="Ex.: Complexo Escolar N.º 16 – Missão do Quêssua"
                        className={`${pillInputClass(Boolean(errors.escola))} pl-10 pr-20`}
                      />
                      <div className="absolute right-2 flex items-center gap-1">
                        {formData.escola && (
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic('selection');
                              handleFieldChange('escola', '');
                              setShowSchoolSuggestions(true);
                            }}
                            className="p-1.5 text-[#6E6E73] hover:text-[#1E2024] rounded-full hover:bg-[#F3F5F8] transition-all active:scale-[0.97] cursor-pointer"
                            title="Limpar escola"
                          >
                            <SigreIcon name="close" size={14} />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('selection');
                            setShowSchoolSuggestions((v) => !v);
                          }}
                          className="p-1.5 text-[#6E6E73] hover:text-[#1E2024] rounded-full hover:bg-[#F3F5F8] transition-all active:scale-[0.97] cursor-pointer"
                          title="Mostrar lista de escolas"
                        >
                          <SigreIcon
                            name="expand_more"
                            size={16}
                            className={`transition-transform ${
                              showSchoolSuggestions ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    {showSchoolSuggestions && schoolSuggestions.length > 0 && (
                      <div className="absolute z-30 mt-1.5 w-full bg-[#FFFFFF] rounded-[20px] border border-[#E8E8ED] shadow-[var(--shadow-soft-modal)] max-h-60 overflow-y-auto py-1.5">
                        {schoolSuggestions.map((sc) => (
                          <button
                            key={sc}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              triggerHaptic('selection');
                              handleFieldChange('escola', sc);
                              setShowSchoolSuggestions(false);
                            }}
                            className="w-full px-4 py-2 text-left text-xs sm:text-sm text-[#1E2024] hover:bg-[#F3F5F8] flex items-center gap-2.5 cursor-pointer"
                          >
                            <SigreIcon name="school" size={14} className="text-[#6E6E73] shrink-0" />
                            <span className="truncate">{sc}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {errors.escola && (
                    <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.escola}</p>
                  )}
                </div>

                <div className="md:col-span-2">
                  <SigreCheckbox
                    id="f-cdq-interesse"
                    checked={formData.interesse}
                    onChange={(checked) => handleFieldChange('interesse', checked)}
                    label={
                      <span className="text-xs sm:text-sm text-[#1E2024] font-normal">
                        Confirmo que o docente manifesta o interesse em exercer as suas funções no
                        município e na escola indicados acima.
                      </span>
                    }
                    containerClassName="p-3.5 rounded-[20px] border border-[#E8E8ED] bg-[#F3F5F8]"
                  />
                  {errors.interesse && (
                    <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.interesse}</p>
                  )}
                </div>
              </div>
            </div>

            {/* SECÇÃO 4: Motivo do Pedido */}
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <h3 className="text-[13px] font-bold text-[#1E2024] whitespace-nowrap">
                  4. Motivo do Pedido
                </h3>
                <div className="h-px bg-[#E8E8ED] flex-1" />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5">
                <div>
                  <label
                    htmlFor="f-cdq-motivo"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Natureza do motivo
                  </label>
                  <select
                    id="f-cdq-motivo"
                    value={formData.motivo}
                    onChange={(e) => handleFieldChange('motivo', e.target.value)}
                    className={pillInputClass(false)}
                  >
                    {MOTIVOS_OPTIONS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center">
                  <SigreCheckbox
                    checked={formData.proxRes}
                    onChange={(checked) => handleFieldChange('proxRes', checked)}
                    label={
                      <span className="text-xs sm:text-sm text-[#1E2024] font-normal">
                        A escola pretendida fica próxima da residência do docente
                      </span>
                    }
                    containerClassName="w-full p-3.5 rounded-[20px] border border-[#E8E8ED] bg-[#F3F5F8]"
                  />
                </div>

                <div className="md:col-span-2">
                  <label
                    htmlFor="f-cdq-motivoDet"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Descrição adicional do motivo (opcional)
                  </label>
                  <input
                    id="f-cdq-motivoDet"
                    type="text"
                    value={formData.motivoDet}
                    onChange={(e) => handleFieldChange('motivoDet', e.target.value)}
                    placeholder="Se desejar, acrescente uma breve explicação que ajude na apreciação do pedido."
                    className={pillInputClass(false)}
                  />
                </div>
              </div>
            </div>

            {/* SECÇÃO 5: Destinatário, Parecer e Emissão da Direcção Municipal (Exclusivo DME) */}
            {isDmeAdmin && (
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <h3 className="text-[13px] font-bold text-[#1E2024] whitespace-nowrap">
                  5. Destinatário, Parecer e Emissão do Documento
                </h3>
                <div className="h-px bg-[#E8E8ED] flex-1" />
              </div>

              {/* Atalhos Rápidos de Destinatário: Pela Secretária (À) vs Pelo Gabinete (Ao) */}
              <div className="p-4 rounded-[20px] bg-[#F3F5F8] border border-[#E8E8ED] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-[#1E2024] m-0">
                      Quadro do Destinatário (Regra Automática: Secretária = &ldquo;À&rdquo;, Gabinete = &ldquo;Ao&rdquo;)
                    </p>
                    <p className="text-[11px] text-[#6E6E73] m-0">
                      Seleccione abaixo ou edite livremente o órgão destinatário; o vocativo ajusta automaticamente entre &ldquo;À&rdquo; e &ldquo;Ao&rdquo;.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        handleFieldChange(
                          'destinatario',
                          'Secretária Geral da Administração Municipal'
                        );
                        handleFieldChange('destinatarioPrep', 'À');
                      }}
                      className={`min-h-[44px] md:min-h-0 h-auto md:h-8 px-3.5 rounded-full text-xs font-semibold border transition-all active:scale-[0.97] cursor-pointer ${
                        formData.destinatarioPrep === 'À' &&
                        formData.destinatario
                          .toLowerCase()
                          .includes('secret')
                          ? 'bg-[#E05A4F] text-white border-[#E05A4F]'
                          : 'bg-white text-[#1E2024] border-[#E8E8ED] hover:bg-[#F3F5F8]'
                      }`}
                    >
                      Pela Secretária (À)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        handleFieldChange(
                          'destinatario',
                          'Gabinete Provincial da Educação'
                        );
                        handleFieldChange('destinatarioPrep', 'Ao');
                      }}
                      className={`min-h-[44px] md:min-h-0 h-auto md:h-8 px-3.5 rounded-full text-xs font-semibold border transition-all active:scale-[0.97] cursor-pointer ${
                        formData.destinatarioPrep === 'Ao' &&
                        formData.destinatario
                          .toLowerCase()
                          .includes('gabinete provincial')
                          ? 'bg-[#E05A4F] text-white border-[#E05A4F]'
                          : 'bg-white text-[#1E2024] border-[#E8E8ED] hover:bg-[#F3F5F8]'
                      }`}
                    >
                      Pelo Gabinete Provincial (Ao)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        handleFieldChange(
                          'destinatario',
                          'Gabinete do Administrador Municipal'
                        );
                        handleFieldChange('destinatarioPrep', 'Ao');
                      }}
                      className={`min-h-[44px] md:min-h-0 h-auto md:h-8 px-3.5 rounded-full text-xs font-semibold border transition-all active:scale-[0.97] cursor-pointer ${
                        formData.destinatarioPrep === 'Ao' &&
                        formData.destinatario
                          .toLowerCase()
                          .includes('administrador')
                          ? 'bg-[#E05A4F] text-white border-[#E05A4F]'
                          : 'bg-white text-[#1E2024] border-[#E8E8ED] hover:bg-[#F3F5F8]'
                      }`}
                    >
                      Pelo Gabinete Municipal (Ao)
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 pt-1">
                  <div>
                    <label
                      htmlFor="f-cdq-destinatarioPrep"
                      className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                    >
                      Vocativo (À / Ao)
                    </label>
                    <select
                      id="f-cdq-destinatarioPrep"
                      value={formData.destinatarioPrep}
                      onChange={(e) =>
                        handleFieldChange(
                          'destinatarioPrep',
                          e.target.value as 'À' | 'Ao'
                        )
                      }
                      className={pillInputClass(false)}
                    >
                      <option value="À">À (Secretária / Direcção)</option>
                      <option value="Ao">Ao (Gabinete / Administrador)</option>
                    </select>
                  </div>

                  <div className="md:col-span-2">
                    <label
                      htmlFor="f-cdq-destinatario"
                      className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                    >
                      Órgão / Entidade Destinatária
                    </label>
                    <input
                      id="f-cdq-destinatario"
                      type="text"
                      list="cdq-destinatarios-datalist"
                      value={formData.destinatario}
                      onChange={(e) =>
                        handleFieldChange('destinatario', e.target.value)
                      }
                      placeholder="Ex.: Secretária Geral da Administração Municipal ou Gabinete Provincial da Educação"
                      className={pillInputClass(false)}
                    />
                    <datalist id="cdq-destinatarios-datalist">
                      {DESTINATARIOS_SUGGESTIONS.map((d) => (
                        <option key={d} value={d} />
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <label
                      htmlFor="f-cdq-destinatarioLocal"
                      className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                    >
                      Localidade no Quadro
                    </label>
                    <input
                      id="f-cdq-destinatarioLocal"
                      type="text"
                      value={formData.destinatarioLocal}
                      onChange={(e) =>
                        handleFieldChange('destinatarioLocal', e.target.value)
                      }
                      placeholder="Ex.: QUÊSSUA"
                      className={`${pillInputClass(false)} uppercase font-semibold`}
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="f-cdq-notaNumero"
                      className="block text-[13px] font-semibold text-[#1E2024]"
                    >
                      Número da Nota (Nota N.º)
                    </label>
                    <span className="text-[11px] font-mono font-semibold text-[#1E2024] bg-[#F3F5F8] px-2.5 py-0.5 rounded-full">
                      {(() => {
                        const notaParts = getNotaHeaderParts(
                          formData.notaNumero,
                          formData.notaSufixo
                        );
                        return (
                          <>
                            {notaParts.prefix}
                            {notaParts.numeroPreenchido && (
                              <span className="font-bold text-[#E05A4F]">
                                {notaParts.numeroPreenchido}
                              </span>
                            )}
                            {notaParts.suffix}
                          </>
                        );
                      })()}
                    </span>
                  </div>
                  <input
                    id="f-cdq-notaNumero"
                    type="text"
                    value={formData.notaNumero}
                    onChange={(e) => handleFieldChange('notaNumero', e.target.value)}
                    placeholder="Deixe em branco para ____ ou digite o nº (ex.: 014)"
                    className={pillInputClass(false)}
                  />
                </div>

                <div>
                  <label
                    htmlFor="f-cdq-notaSufixo"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Referência / Ano da Nota
                  </label>
                  <input
                    id="f-cdq-notaSufixo"
                    type="text"
                    value={formData.notaSufixo}
                    onChange={(e) => handleFieldChange('notaSufixo', e.target.value)}
                    placeholder="Ex.: /DMEQuéssua - 2026"
                    className={pillInputClass(false)}
                  />
                </div>

                <div>
                  <label
                    htmlFor="f-cdq-assunto"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Assunto do documento
                  </label>
                  <input
                    id="f-cdq-assunto"
                    type="text"
                    value={formData.assunto}
                    onChange={(e) => handleFieldChange('assunto', e.target.value)}
                    placeholder="Ex.: Pedido de Parecer sobre Solicitação de Vaga"
                    className={pillInputClass(false)}
                  />
                </div>

                <div>
                  <label
                    htmlFor="f-cdq-saudacao"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Saudação inicial
                  </label>
                  <input
                    id="f-cdq-saudacao"
                    type="text"
                    value={formData.saudacao}
                    onChange={(e) => handleFieldChange('saudacao', e.target.value)}
                    placeholder="Ex.: Cordiais saudações."
                    className={pillInputClass(false)}
                  />
                </div>

                <div>
                  <label
                    htmlFor="f-cdq-parecer"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Parecer oficial
                  </label>
                  <select
                    id="f-cdq-parecer"
                    value={formData.parecer}
                    onChange={(e) =>
                      handleFieldChange(
                        'parecer',
                        e.target.value as 'Favorável' | 'Não favorável'
                      )
                    }
                    className={pillInputClass(false)}
                  >
                    <option value="Favorável">Favorável</option>
                    <option value="Não favorável">Não favorável</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="f-cdq-dataParecer"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Data do parecer / emissão
                  </label>
                  <SigreDatePicker
                    id="f-cdq-dataParecer"
                    value={formData.dataParecer}
                    onChange={(val) => handleFieldChange('dataParecer', val)}
                    aria-label="Data do parecer / emissão"
                  />
                </div>

                <div>
                  <label
                    htmlFor="f-cdq-localParecer"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Local de emissão
                  </label>
                  <input
                    id="f-cdq-localParecer"
                    type="text"
                    value={formData.localParecer}
                    onChange={(e) => handleFieldChange('localParecer', e.target.value)}
                    placeholder="Ex.: Quêssua"
                    className={pillInputClass(false)}
                  />
                </div>

                <div>
                  <label
                    htmlFor="f-cdq-cargoDirector"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Cargo na assinatura
                  </label>
                  <input
                    id="f-cdq-cargoDirector"
                    type="text"
                    value={formData.cargoDirector}
                    onChange={(e) => handleFieldChange('cargoDirector', e.target.value)}
                    placeholder="Ex.: O Director Municipal"
                    className={pillInputClass(false)}
                  />
                </div>

                <div className="md:col-span-2">
                  <label
                    htmlFor="f-cdq-director"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Nome do Director Municipal da Educação
                  </label>
                  <input
                    id="f-cdq-director"
                    type="text"
                    value={formData.director}
                    onChange={(e) => handleFieldChange('director', e.target.value)}
                    placeholder="Ex.: Belízio Miguel dos Santos António"
                    className={pillInputClass(false)}
                  />
                </div>

                <div>
                  <label
                    htmlFor="f-cdq-rodapeEndereco"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    Endereço institucional (rodapé)
                  </label>
                  <input
                    id="f-cdq-rodapeEndereco"
                    type="text"
                    value={formData.rodapeEndereco}
                    onChange={(e) => handleFieldChange('rodapeEndereco', e.target.value)}
                    placeholder="Ex.: Estrada Principal do Bairro da Carreira Tiro"
                    className={pillInputClass(false)}
                  />
                </div>

                <div>
                  <label
                    htmlFor="f-cdq-rodapeEmail"
                    className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                  >
                    E-mail institucional (rodapé)
                  </label>
                  <input
                    id="f-cdq-rodapeEmail"
                    type="email"
                    value={formData.rodapeEmail}
                    onChange={(e) => handleFieldChange('rodapeEmail', e.target.value)}
                    onBlur={() => handleFieldChange('rodapeEmail', normalizeEmailInput(formData.rodapeEmail))}
                    placeholder="Ex.: dmedoquessua@gmail.com"
                    className={pillInputClass(false)}
                  />
                  <EmailLiveGuide
                    value={formData.rodapeEmail}
                    onApplySuggestion={(nextEmail) => handleFieldChange('rodapeEmail', nextEmail)}
                  />
                </div>
              </div>
            </div>
            )}

            {formErrorBanner && (
              <div
                role="alert"
                className="bg-[#FDECEB] border border-[#E05A4F]/25 rounded-[16px] p-3.5 text-xs sm:text-sm text-[#C94237] font-semibold flex items-center gap-2.5"
              >
                <SigreIcon name="warning" size={16} className="shrink-0" />
                <span>{formErrorBanner}</span>
              </div>
            )}

            {/* Form Footer Buttons */}
            <div className="pt-4 border-t border-[#E8E8ED] flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleResetForm}
                className="h-11 px-5 rounded-full border border-[#E8E8ED] bg-white hover:bg-[#F3F5F8] text-xs sm:text-sm font-semibold text-[#1E2024] inline-flex items-center gap-2 transition-all active:scale-[0.97] cursor-pointer"
              >
                <SigreIcon name="restart_alt" size={16} />
                <span>Limpar Formulário</span>
              </button>

              <div className="flex flex-wrap items-center gap-2.5">
                {isDmeAdmin && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        setSubView('preview');
                      }}
                      className="h-11 px-5 rounded-full border border-[#E8E8ED] bg-white hover:bg-[#F3F5F8] text-xs sm:text-sm font-semibold text-[#1E2024] inline-flex items-center gap-2 transition-all active:scale-[0.97] cursor-pointer"
                    >
                      <SigreIcon name="visibility" size={16} />
                      <span>Pré-visualizar A4</span>
                    </button>

                    <ActionProgressButton
                      variant="secondary"
                      size="md"
                      icon="file_download"
                      actionKey="cadastro-docente-form-pdf"
                      onClick={() => downloadCadastroDocenteVagaPdf(livePreviewRecord)}
                      className="h-11 px-5 text-xs sm:text-sm"
                    >
                      Transferir PDF
                    </ActionProgressButton>
                  </>
                )}

                <button
                  type="submit"
                  className="h-11 px-6 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 shadow-[var(--shadow-soft-cta)] transition-all active:scale-[0.97] cursor-pointer"
                >
                  <SigreIcon name={isDmeAdmin ? 'check' : 'send'} size={16} />
                  <span>
                    {!isDmeAdmin
                      ? 'Enviar Pedido de Vaga à DME'
                      : formData.id
                      ? 'Actualizar Registo Docente'
                      : 'Guardar Registo Docente'}
                  </span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {recordToDelete && (
        <ModalShell
          isOpen={true}
          onClose={() => setRecordToDelete(null)}
          title="Eliminar Ficha de Registo Docente"
          subtitle={`Código ${recordToDelete.id}`}
          size="sm"
          footer={
            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setRecordToDelete(null)}
                className="w-full sm:w-auto h-11 px-4 rounded-full border border-[#E8E8ED] bg-white hover:bg-[#F3F5F8] text-xs sm:text-sm font-semibold text-[#1E2024] cursor-pointer transition-all active:scale-[0.97]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('warning');
                  const target = recordToDelete;
                  setRecordToDelete(null);
                  deleteCadastroDocenteFromFirestore(target.id).catch(() => {});
                  const next = records.filter((r) => r.id !== target.id);
                  setRecords(next);
                  saveRecordsToStorage(next);
                  if (formData.id === target.id) {
                    handleResetForm();
                  }
                  showToast(`Registo de ${target.nome} eliminado.`);
                }}
                className="w-full sm:w-auto h-11 px-5 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-xs sm:text-sm font-semibold shadow-[var(--shadow-soft-cta)] cursor-pointer transition-all active:scale-[0.97]"
              >
                Sim, Eliminar
              </button>
            </div>
          }
        >
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-full bg-[#FDECEB] flex items-center justify-center text-[#C94237] shrink-0">
              <SigreIcon name="delete" size={20} />
            </div>
            <p className="text-xs sm:text-sm text-[#1E2024] leading-relaxed">
              Tem a certeza de que pretende eliminar o pedido de vaga de{' '}
              <strong className="text-[#1E2024]">{recordToDelete.nome}</strong> (Agente n.º{' '}
              <strong className="text-[#1E2024]">{recordToDelete.agente}</strong>)?
            </p>
          </div>
        </ModalShell>
      )}
    </div>
  );
};

export default CadastroDocenteVagaSection;
