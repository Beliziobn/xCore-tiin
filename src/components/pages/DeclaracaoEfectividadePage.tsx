import React, { useState, useEffect, useMemo, useRef, Suspense } from 'react';
import { SigreDatePicker } from '../ui/SigreDatePicker';
import { SigreLocationSelect } from '../ui/SigreLocationSelect';
import { ModalShell, SigreIcon, SoftTableShell, ActionProgressButton } from '../ui/SigrePrimitives';
import { useSaveFeedback } from '../ui/SaveFeedbackProvider';
import { triggerHaptic } from '../../utils/haptics';
import { A4ScaledPreviewShell } from '../documents/A4ScaledPreviewShell';
import { useVisualViewportKeyboard } from '../../hooks/useVisualViewportKeyboard';
import { getUserFriendlyExportError } from '../../utils/safeDynamicImport';
import { ServicePurposeSelector } from '../ui/SmartFieldGuides';
import { normalizeProvinceName } from '../../data/angolaLocations';
import { Hero } from '../Hero';
import emblemAngolaImg from '../../assets/images/Emblem_of_Angola.svg.webp';
import directorSignatureImg from '../../assets/images/assinatura_director_black.webp';
import {
  resolveMunicipalDirectorSignature,
  SIGNATURE_UPDATED_EVENT,
} from '../../utils/signatureRegistry';
import type { UserAccount } from '../../types';
import { areSameCanonicalSchool } from '../../utils/schoolMatcher';
import { canUserAccessView } from '../../utils/authGuard';
import { MobileFilterChips, NativeActionButton, NativeActionButtons } from '../mobile-native';
import { safeArray } from '../../utils/gradeDataSanitizer';
import { computeTeacherAttendanceStats } from '../../utils/attendanceStorage';

import { lazyWithChunkRetry } from '../../utils/runtimeRecovery';
import {
  getPrefetchHandlers,
  loadBackupManagerModal,
  loadQuickRequestsManagementView,
  loadDeclaracaoServicoSection,
  loadGuiaFeriasSection,
  loadGuiaColocacaoSection,
  loadFichaAvaliacaoSection,
  loadCadastroDocenteVagaSection,
} from '../../utils/routePrefetch';
import { runWithActionProgress } from '../../utils/actionProgress';

const BackupManagerModal = lazyWithChunkRetry(loadBackupManagerModal);
const QuickRequestsManagementView = lazyWithChunkRetry(loadQuickRequestsManagementView);
const DeclaracaoServicoSection = lazyWithChunkRetry(loadDeclaracaoServicoSection);
const GuiaFeriasSection = lazyWithChunkRetry(loadGuiaFeriasSection);
const GuiaColocacaoSection = lazyWithChunkRetry(loadGuiaColocacaoSection);
const FichaAvaliacaoSection = lazyWithChunkRetry(loadFichaAvaliacaoSection);
const CadastroDocenteVagaSection = lazyWithChunkRetry(loadCadastroDocenteVagaSection);

import { ModalLoadingSkeleton, OfficialDocumentTabSkeleton } from '../common/ViewSkeletons';

const TabSectionFallback: React.FC = () => <OfficialDocumentTabSkeleton />;
import {
  CadastramentoEfectividadeRecord,
  getStoredEfectividadeRecords,
  saveEfectividadeRecord,
  saveEfectividadeRecordAsync,
  deleteEfectividadeRecord,
  clearAllEfectividadeRecords,
  findDuplicateEfectividade,
  formatAngolanDateExtenso,
  syncEfectividadeFromServer,
} from '../../utils/efectividadeStorage';
import {
  fetchCollectionCount,
  subscribeToEfectividade,
} from '../../utils/firestoreSync';
import { isExpressApiAvailable } from '../../utils/apiAvailability';
import { fetchQuickRequests, getCachedQuickRequests, submitQuickServiceRequest } from '../../utils/quickServicesStorage';
import {
  isFemaleFirstName,
  resolveIsFeminino,
  adaptOccupationalTextToGender,
  getPreposicaoEscola,
  getPreposicaoProvincia,
  formatFinalidadeWithPreposition,
} from '../../utils/genderGrammar';
import {
  downloadDeclaracaoEfectividadePdf,
  printSinglePageA4Clean,
} from '../../utils/declaracaoPdfGenerator';

interface DeclaracaoEfectividadePageProps {
  onOpenGetStarted: () => void;
  isLoggedIn?: boolean;
  currentUser?: UserAccount | null;
  onNavigateHome?: () => void;
  initialTab?: ActiveTab;
}

type ActiveTab =
  | 'form'
  | 'declaracao-servico'
  | 'guia-ferias'
  | 'guia-colocacao'
  | 'ficha-avaliacao'
  | 'cadastro-docente'
  | 'database'
  | 'pedidos'
  | 'view-ficha';

interface FormState {
  id?: string;
  // 1. Identificação pessoal
  nome: string;
  tratamento: 'Senhor' | 'Senhora';
  nascimento: string;
  pai: string;
  mae: string;
  naturalidade: string;
  provNat: string;

  // 2. Bilhete de Identidade
  bi: string;
  biEmissao: string;

  // 3. Enquadramento profissional
  sector: string;
  funcao: string;
  municipio: string;
  agente: string;
  escola: string;
  categoria: string;
  grau: string;

  // 4. Finalidade da declaração
  finalidade: string;

  // 5. Entidade emissora
  governoProv: string;
  administracao: string;
  direccao: string;
  director: string;
  local: string;
  dataEmissao: string;
}

const getTodayIso = () => new Date().toISOString().slice(0, 10);

const ESCOLAS_QUESSUA_LIST = [
  'Liceu N.º 314 MJE - 4 de Janeiro – Quêssua',
  'Instituto Técnico Agrário do Quêssua-27009 - MJE',
  'Complexo Escolar Católico n.º 166 MJE São Pedro – Quêssua',
  'Complexo Escolar Católico n.º 269 MJE – Lar Nazaré – Quêssua',
  'Complexo Escolar Católico n.º 274 MJE – Nossa Senhora de Guadalupe – Quêssua',
  'Complexo Escolar Católico n.º 282 MJE – Kudyelela – Quêssua',
  'Complexo Escolar Católico n.º 290 MJE – Paz e Amor – Quêssua',
  'Complexo Escolar Católico n.º 293 MJE – São Francisco de Assis – Quêssua',
  'Complexo Escolar Metodista n.º 294 MJE – Missão do Quêssua – Quêssua',
  'Complexo Escolar Metodista Sião n.º 288 MJE – Episcopal Africana – Quêssua',
  'Complexo Escolar Metodista Sião n.º 289 MJE – Monte Sinai – Quêssua',
  'Complexo Escolar Missionário n.º 263 MJE – Bom Deus – Quêssua',
  'Complexo Escolar n.º 285 MJE – Cambondo – Quêssua',
  'Complexo Escolar n.º 291 MJE – Quissol – Quêssua',
  'Complexo Escolar n.º 292 MJE – Samora Machel – Quêssua',
  'Escola Primária Metodista n.º 209 MJE – São Paulo – Quêssua',
  'Escola Primária Metodista Sião n.º 207 MJE – Rei Salomão – Quêssua',
  'Escola Primária Católica n.º 202 MJE – Edith Almeida De Sousa – Quêssua',
  'Escola Primária Católica n.º 208 MJE – Santa Teresinha – Quêssua',
  'Escola Primária Católica n.º 210 MJE – Vila Matilde – Quêssua',
  'Escola Primária IEPA n.º 163 MJE – Rev. Ferreira Francisco – Quêssua',
  'Escola Primária n.º 115 MJE – Cabuabuata – Quêssua',
  'Escola Primária n.º 199 MJE – Campo da Vitória – Quêssua',
  'Escola Primária n.º 200 MJE – Comandante Gika – Quêssua',
  'Escola Primária n.º 201 MJE – Dr. António Agostinho Neto – Quêssua',
  'Escola Primária n.º 203 MJE – Luzia Inglês Van – Quêssua',
  'Escola Primária n.º 204 MJE – Major Kanhangulo – Quêssua',
  'Escola Primária n.º 205 MJE – Quizanga – Quêssua',
  'Escola Primária n.º 206 MJE – Quizanga da Barraca – Quêssua',
  'Escola Primária n.º 125 – Cazeta – Quêssua',
];

const getInitialFormState = (currentUser?: UserAccount | null): FormState => ({
  nome: '',
  tratamento: 'Senhor',
  nascimento: '',
  pai: '',
  mae: '',
  naturalidade: 'Malanje',
  provNat: 'Malanje',
  bi: '',
  biEmissao: '',
  sector: 'Educação',
  funcao: 'Docente',
  municipio: 'Quêssua',
  agente: '',
  escola: currentUser?.schoolName || 'Complexo Escolar Católico n.º 166 MJE São Pedro – Quêssua',
  categoria: 'P.E.P.E.S.',
  grau: '11.º Grau',
  finalidade:
    'Instrução do processo de candidatura ao Concurso Público de Acesso e de Ingresso Interno no Sector da Educação',
  governoProv: 'Malanje',
  administracao: 'Quêssua',
  direccao: 'Educação',
  director: 'Belízio Miguel dos Santos António',
  local: 'Quêssua',
  dataEmissao: getTodayIso(),
});

export const DeclaracaoEfectividadePage: React.FC<DeclaracaoEfectividadePageProps> = ({
  onOpenGetStarted,
  isLoggedIn = false,
  currentUser,
  onNavigateHome,
  initialTab = 'form',
}) => {
  const canManageHrDocs = Boolean(
    isLoggedIn && currentUser && canUserAccessView(currentUser, 'declaracao-efectividade').allowed
  );
  const isAdmin = canManageHrDocs;
  const isDirector = Boolean(
    isLoggedIn && currentUser && currentUser.role === 'diretor'
  );
  const canManageQuickRequests = Boolean(
    isLoggedIn &&
      currentUser &&
      (canUserAccessView(currentUser, 'admin-servicos-rapidos').allowed ||
        canUserAccessView(currentUser, 'diretor-servicos-rapidos').allowed)
  );
  const canAccessCadastroDocente = Boolean(
    isLoggedIn && currentUser && canUserAccessView(currentUser, 'cadastro-docente').allowed
  );
  const canAccessFichaAvaliacao = Boolean(
    isLoggedIn && currentUser && canUserAccessView(currentUser, 'ficha-avaliacao').allowed
  );
  const resolveAllowedTab = (requestedTab?: ActiveTab | string): ActiveTab => {
    if (
      canManageHrDocs &&
      (requestedTab === 'form' ||
        requestedTab === 'declaracao-servico' ||
        requestedTab === 'guia-ferias' ||
        requestedTab === 'guia-colocacao' ||
        requestedTab === 'database' ||
        requestedTab === 'view-ficha')
    ) {
      return requestedTab as ActiveTab;
    }
    if (requestedTab === 'ficha-avaliacao' && canAccessFichaAvaliacao) {
      return 'ficha-avaliacao';
    }
    if (requestedTab === 'cadastro-docente' && canAccessCadastroDocente) {
      return 'cadastro-docente';
    }
    if (requestedTab === 'pedidos' && canManageQuickRequests) {
      return 'pedidos';
    }
    if (canManageHrDocs) return 'form';
    if (canAccessCadastroDocente) return 'cadastro-docente';
    if (canAccessFichaAvaliacao) return 'ficha-avaliacao';
    if (isDirector || canManageQuickRequests) {
      return 'pedidos';
    }
    return 'pedidos';
  };
  const [activeTab, setActiveTab] = useState<ActiveTab>(() =>
    resolveAllowedTab(initialTab)
  );

  useEffect(() => {
    setActiveTab(resolveAllowedTab(initialTab));
  }, [initialTab, canManageHrDocs, canManageQuickRequests, isDirector, canAccessCadastroDocente, canAccessFichaAvaliacao]);

  const [signatureRevision, setSignatureRevision] = useState(0);
  useEffect(() => {
    const onSigUpdate = () => setSignatureRevision((v) => v + 1);
    window.addEventListener(SIGNATURE_UPDATED_EVENT, onSigUpdate);
    return () => window.removeEventListener(SIGNATURE_UPDATED_EVENT, onSigUpdate);
  }, []);
  const resolvedMunicipalSignature = useMemo(
    () => resolveMunicipalDirectorSignature(),
    [signatureRevision, currentUser?.signatureDataUrl, currentUser?.autoApplySignatureOnPdf]
  );
  const effectiveMunicipalSigSrc = resolvedMunicipalSignature.shouldRender
    ? resolvedMunicipalSignature.dataUrl
    : resolvedMunicipalSignature.autoApply && resolvedMunicipalSignature.source === 'none'
      ? directorSignatureImg
      : undefined;

  const [quickRequestsCount, setQuickRequestsCount] = useState<number>(0);
  const [records, setRecords] = useState<CadastramentoEfectividadeRecord[]>(() =>
    getStoredEfectividadeRecords()
  );
  const [formData, setFormData] = useState<FormState>(() => getInitialFormState(currentUser));
  const [selectedRecordForView, setSelectedRecordForView] =
    useState<CadastramentoEfectividadeRecord | null>(null);

  const [formSubmitted, setFormSubmitted] = useState(false);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const { showToast, notifyError } = useSaveFeedback();
  const { isKeyboardOpen } = useVisualViewportKeyboard();
  const [cloudSaveError, setCloudSaveError] = useState<string | null>(null);
  const [isSavingRecord, setIsSavingRecord] = useState(false);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const [serverTotalCount, setServerTotalCount] = useState<number | null>(null);
  const [manualTratamento, setManualTratamento] = useState(false);
  const [viewGenderOverride, setViewGenderOverride] = useState<boolean>(false);

  // Top sub-view selector inside Declaração de Efectividade: Base de Dados, Pré-visualização, Formulário
  const [efectividadeSubView, setEfectividadeSubView] = useState<'database' | 'preview' | 'form'>('form');

  // Database search, filters & safety backup states
  const [searchQuery, setSearchQuery] = useState('');
  const [schoolFilter, setSchoolFilter] = useState('ALL');
  const [yearFilter, setYearFilter] = useState('ALL');
  const [recordToDelete, setRecordToDelete] = useState<{ id: string; nome: string } | null>(null);
  const [showClearAllModal, setShowClearAllModal] = useState(false);
  const [clearAllConfirmationCode, setClearAllConfirmationCode] = useState('');
  const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);

  const isSuperAdmin = currentUser?.email?.toLowerCase().trim() === 'dmedoquessua@gmail.com';
  const isAdminOrDirector = canManageHrDocs;

  const reloadRecords = () => {
    setRecords(getStoredEfectividadeRecords());
  };

  const computeQuickRequestsCount = (reqs: any[]) => {
    if (!Array.isArray(reqs)) return;
    const allowedForDirector = ['BOLETIM_NOTAS', 'DECLARACAO_MATRICULA', 'GUIA_TRANSFERENCIA'];
    const dirSchool = (currentUser?.schoolName || '').trim().toLowerCase();
    setQuickRequestsCount(
      reqs.filter((r) => {
        if (r.status !== 'PENDENTE' && r.status !== 'EM_ANALISE') return false;
        if (isDirector) {
          if (!allowedForDirector.includes(r.serviceType)) return false;
          if (dirSchool && r.targetSchoolName) {
            const target = r.targetSchoolName.trim().toLowerCase();
            return target.includes(dirSchool) || dirSchool.includes(target);
          }
        }
        return true;
      }).length
    );
  };

  const reloadQuickRequestsFromCache = () => {
    computeQuickRequestsCount(getCachedQuickRequests());
  };

  const refreshExactServerCount = (forceServer: boolean = false) => {
    const fallbackToExpressOrNull = () => {
      if (isExpressApiAvailable()) {
        fetch('/api/efectividade', { headers: { Accept: 'application/json' } })
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            if (d && typeof d.count === 'number' && d.count > 0) {
              setServerTotalCount(d.count);
            } else {
              setServerTotalCount(null);
            }
          })
          .catch(() => setServerTotalCount(null));
      } else {
        setServerTotalCount(null);
      }
    };

    fetchCollectionCount('efectividade', undefined, { forceServer })
      .then((cnt) => {
        if (typeof cnt === 'number' && cnt > 0) {
          setServerTotalCount(cnt);
        } else {
          fallbackToExpressOrNull();
        }
      })
      .catch(() => fallbackToExpressOrNull());
  };

  const handleForceSyncEfectividade = async () => {
    if (isSyncingCloud) return;
    setIsSyncingCloud(true);
    setCloudSaveError(null);
    try {
      await runWithActionProgress(
        {
          label: 'A sincronizar Declarações de Efectividade',
          detail: 'A consultar registos actualizados na nuvem...',
          doneDetail: 'Declarações actualizadas com sucesso.',
          category: 'sync',
        },
        async (report) => {
          report(35, 'A transferir registos e contagem exacta em paralelo...');
          const [synced, fsCnt] = await Promise.all([
            syncEfectividadeFromServer(undefined, true),
            fetchCollectionCount('efectividade', undefined, { forceServer: true }).catch(() => null),
          ]);
          report(85, 'A actualizar lista local...');
          let exactCount: number | null = null;
          if (typeof fsCnt === 'number' && fsCnt > 0) {
            exactCount = fsCnt;
          }
          if (exactCount === null && synced.length > 0) {
            exactCount = synced.length;
          }
          if (Array.isArray(synced)) {
            setRecords(synced);
          }
          setServerTotalCount(exactCount);
          triggerHaptic('success');
          showToast(
            `Sincronização concluída! ${exactCount ?? synced.length} declarações disponíveis.`
          );
        }
      );
    } catch (err) {
      console.error('[Efectividade] Erro ao forçar sincronização:', err);
      triggerHaptic('warning');
      setCloudSaveError('Não foi possível obter os dados frescos do servidor. Verifique a ligação à internet.');
      notifyError('Falha ao sincronizar com o servidor.');
    } finally {
      setIsSyncingCloud(false);
    }
  };

  useEffect(() => {
    reloadRecords();
    reloadQuickRequestsFromCache();
    fetchQuickRequests()
      .then((reqs) => computeQuickRequestsCount(reqs))
      .catch((err) => console.error('[Efectividade] Erro ao obter pedidos rápidos:', err));
    syncEfectividadeFromServer()
      .then((synced) => {
        if (Array.isArray(synced)) {
          setRecords(synced);
        }
      })
      .catch((err) => console.error('[Efectividade] Erro ao sincronizar declarações de efectividade:', err));
    refreshExactServerCount(true);

    // Real-time cloud subscription so new declarations from any other device appear immediately
    const unsubRealtime = subscribeToEfectividade((recentCloud) => {
      if (!Array.isArray(recentCloud) || recentCloud.length === 0) return;
      setRecords((prev) => {
        const map = new Map<string, CadastramentoEfectividadeRecord>();
        prev.forEach((r) => {
          if (r && r.id) map.set(r.id, r);
        });
        recentCloud.forEach((cr: any) => {
          if (cr && cr.id) map.set(cr.id, cr as CadastramentoEfectividadeRecord);
        });
        return Array.from(map.values());
      });
      refreshExactServerCount(true);
    });

    const handler = () => {
      reloadRecords();
      reloadQuickRequestsFromCache();
      refreshExactServerCount(false);
    };
    const quickHandler = () => reloadQuickRequestsFromCache();
    window.addEventListener('sigre-efectividade-updated', handler);
    window.addEventListener('sigre-data-synced', handler);
    window.addEventListener('sigre-database-restored', handler);
    window.addEventListener('sigre_quick_request_created', quickHandler);
    window.addEventListener('sigre_quick_request_updated', quickHandler);
    window.addEventListener('storage', handler);

    return () => {
      try {
        unsubRealtime();
      } catch {}
      window.removeEventListener('sigre-efectividade-updated', handler);
      window.removeEventListener('sigre-data-synced', handler);
      window.removeEventListener('sigre-database-restored', handler);
      window.removeEventListener('sigre_quick_request_created', quickHandler);
      window.removeEventListener('sigre_quick_request_updated', quickHandler);
      window.removeEventListener('storage', handler);
    };
  }, []);

  // Estado do combobox/autocomplete com sugestões dinâmicas de escolas
  const [showSchoolSuggestions, setShowSchoolSuggestions] = useState(false);
  const schoolDropdownRef = useRef<HTMLDivElement>(null);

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

  // Consolidação de todas as escolas disponíveis (lista oficial + registos existentes + escolas do sistema)
  const allAvailableSchools = useMemo(() => {
    const set = new Set<string>(ESCOLAS_QUESSUA_LIST);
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

  // Sugestões filtradas dinamicamente à medida que a pessoa digita
  const schoolSuggestions = useMemo(() => {
    const q = (formData.escola || '').trim().toLowerCase();
    if (!q) return allAvailableSchools;
    return allAvailableSchools.filter((school) => school.toLowerCase().includes(q));
  }, [formData.escola, allAvailableSchools]);

  // Verifica se a escola digitada corresponde exactamente a uma já cadastrada
  const isExactRegisteredSchool = useMemo(() => {
    const q = (formData.escola || '').trim().toLowerCase();
    if (!q) return false;
    return allAvailableSchools.some((s) => s.toLowerCase() === q);
  }, [formData.escola, allAvailableSchools]);

  // Real-time duplicate check based on current typed BI and Agente (only for new registrations)
  const currentDuplicate = useMemo(() => {
    if (formData.id) return null;
    if (!formData.bi && !formData.agente) return null;
    const res = findDuplicateEfectividade(formData.bi, formData.agente, formData.id);
    return res.isDuplicate ? res : null;
  }, [formData.bi, formData.agente, formData.id, records]);

  // Live preview record constructed from current formData (updates keystroke-by-keystroke)
  const liveEfectividadeRecord: CadastramentoEfectividadeRecord = useMemo(() => {
    const today = getTodayIso();
    return {
      id: formData.id || 'live-preview',
      nome: formData.nome.trim() || '[Nome Completo do Funcionário]',
      tratamento: formData.tratamento || 'Senhor',
      nascimento: formData.nascimento || '1988-05-12',
      pai: formData.pai.trim() || '[Nome Completo do Pai]',
      mae: formData.mae.trim() || '[Nome Completo da Mãe]',
      naturalidade: formData.naturalidade.trim() || 'Malanje',
      provNat: formData.provNat || 'Malanje',
      bi: formData.bi.trim().toUpperCase() || '[000000000AA000]',
      biEmissao: formData.biEmissao || today,
      sector: formData.sector.trim() || 'Educação',
      funcao: formData.funcao.trim() || 'Docente',
      municipio: formData.municipio.trim() || 'Quêssua',
      agente: formData.agente.trim() || '[N.º Agente]',
      escola:
        formData.escola.trim() ||
        'Complexo Escolar Católico n.º 166 MJE São Pedro – Quêssua',
      categoria: formData.categoria.trim() || 'P.E.P.E.S.',
      grau: formData.grau.trim() || '11.º Grau',
      finalidade:
        formData.finalidade.trim() ||
        'Instrução do processo de candidatura ao Concurso Público de Acesso e de Ingresso Interno no Sector da Educação',
      governoProv: formData.governoProv.trim() || 'Malanje',
      administracao: formData.administracao.trim() || 'Quêssua',
      direccao: formData.direccao.trim() || 'Educação',
      director: formData.director.trim() || 'Belízio Miguel dos Santos António',
      local: formData.local.trim() || 'Quêssua',
      dataEmissao: formData.dataEmissao || today,
      cadastradoEm: today,
      status: 'homologado',
    };
  }, [formData]);

  // Validate form fields
  const validateForm = (data: FormState) => {
    const errs: Record<string, string> = {};
    const today = getTodayIso();

    if (!data.nome.trim()) errs.nome = 'Indique o nome completo como no Bilhete de Identidade.';
    if (!data.tratamento) errs.tratamento = 'Seleccione o tratamento.';
    if (!data.nascimento) {
      errs.nascimento = 'Indique a data de nascimento.';
    } else if (data.nascimento >= today || data.nascimento < '1920-01-01') {
      errs.nascimento = 'A data de nascimento deve ser anterior a hoje.';
    }
    if (!data.pai.trim()) errs.pai = 'Indique o nome completo do pai.';
    if (!data.mae.trim()) errs.mae = 'Indique o nome completo da mãe.';
    if (!data.naturalidade.trim()) errs.naturalidade = 'Indique a naturalidade.';
    if (!data.provNat) errs.provNat = 'Seleccione a província de naturalidade.';

    const cleanBi = data.bi.trim().toUpperCase().replace(/\s+/g, '');
    if (!cleanBi) {
      errs.bi = 'Preencha o número do Bilhete de Identidade.';
    } else if (!/^\d{9}[A-Za-z]{2}\d{3}$/.test(cleanBi)) {
      errs.bi =
        'Formato inválido. O B.I. deve ter 9 dígitos, 2 letras e 3 dígitos (ex: 000000000AA000).';
    }

    if (!data.biEmissao) {
      errs.biEmissao = 'Indique a data de emissão do Bilhete de Identidade.';
    } else if (data.biEmissao > today) {
      errs.biEmissao = 'A data de emissão não pode ser posterior à data de hoje.';
    } else if (data.nascimento && data.biEmissao <= data.nascimento) {
      errs.biEmissao = 'A data de emissão tem de ser posterior ao nascimento.';
    }

    if (!data.sector.trim()) errs.sector = 'Indique o sector institucional.';
    if (!data.funcao.trim()) errs.funcao = 'Indique a função exercida.';
    if (!data.municipio.trim()) errs.municipio = 'Indique o município de colocação.';

    const cleanAgente = data.agente.trim().replace(/\s+/g, '');
    if (!cleanAgente) {
      errs.agente = 'Indique o número de agente do funcionário.';
    } else if (!/^\d{3,}$/.test(cleanAgente)) {
      errs.agente = 'O número de agente deve conter apenas dígitos (mínimo 3).';
    }

    if (!data.escola.trim()) errs.escola = 'Indique a escola ou complexo de colocação.';
    if (!data.categoria.trim()) errs.categoria = 'Indique a categoria profissional.';
    if (!data.grau.trim()) errs.grau = 'Indique o grau de enquadramento.';
    if (!data.finalidade.trim()) errs.finalidade = 'Indique a finalidade da declaração.';

    return errs;
  };

  const handleInputChange = (field: keyof FormState, value: string) => {
    if (field === 'tratamento') {
      setManualTratamento(true);
    }
    setFormData((prev) => {
      const next = { ...prev, [field]: value };
      if (field === 'nome' && !manualTratamento) {
        next.tratamento = isFemaleFirstName(value) ? 'Senhora' : 'Senhor';
      }
      return next;
    });
    if (formErrors[field]) {
      setFormErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const handleToggleFichaGender = (targetTratamento: 'Senhor' | 'Senhora') => {
    if (!selectedRecordForView) return;
    triggerHaptic('selection');
    setViewGenderOverride(true);
    const updated: CadastramentoEfectividadeRecord = {
      ...selectedRecordForView,
      tratamento: targetTratamento,
    };
    setSelectedRecordForView(updated);
    const saved = saveEfectividadeRecord({
      ...updated,
      id: updated.id,
    });
    if (saved.success) {
      reloadRecords();
    }
  };

  const handleSubmitForm = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSavingRecord) return;
    setFormSubmitted(true);
    setCloudSaveError(null);

    const errors = validateForm(formData);
    setFormErrors(errors);

    if (Object.keys(errors).length > 0) {
      triggerHaptic('warning');
      notifyError('Por favor, corrija os campos destacados a vermelho antes de concluir.');
      const firstErrKey = Object.keys(errors)[0];
      const el = document.getElementById(`field-${firstErrKey}`);
      if (el) el.focus();
      return;
    }

    // Regra de privacidade: Utilizadores sem privilégio de administração apenas fazem o seu pedido e enviam para a Admin
    if (!isAdminOrDirector) {
      const fullEfectividadeData = {
        ...formData,
        nome: formData.nome.trim(),
        bi: formData.bi.trim().toUpperCase(),
        agente: formData.agente.trim(),
      };
      setIsSavingRecord(true);
      try {
        const req = await runWithActionProgress(
          {
            label: `A submeter Pedido de Efectividade (${formData.nome.trim()})`,
            detail: 'A enviar pedido para a Administração Municipal...',
            doneDetail: 'Pedido enviado e registado na nuvem.',
            category: 'save',
          },
          () =>
            submitQuickServiceRequest({
              serviceType: 'DECLARACAO_EFECTIVIDADE',
              title: `Declaração de Efectividade - ${formData.nome.trim()}`,
              requesterName: formData.nome.trim(),
              requesterPhone: formData.bi.trim(),
              requesterRoleTitle: formData.funcao || 'Docente',
              targetRole: 'ADMIN',
              targetAdminEmail: 'dmedoquessua@gmail.com',
              targetSchoolName: formData.escola,
              details: {
                employeeName: formData.nome.trim(),
                employeeBi: formData.bi.trim().toUpperCase(),
                employeeAgente: formData.agente.trim(),
                employeeSchoolOrDepartment: formData.escola,
                employeeCategory: formData.categoria,
                referenceMonthYear: formData.dataEmissao,
                purpose: formData.finalidade,
                tratamento: formData.tratamento,
                pai: formData.pai.trim(),
                mae: formData.mae.trim(),
                naturalidade: formData.naturalidade.trim(),
                provNat: formData.provNat,
                nascimento: formData.nascimento,
                biEmissao: formData.biEmissao,
                sector: formData.sector,
                funcao: formData.funcao,
                grau: formData.grau,
                municipio: formData.municipio,
                dataEmissao: formData.dataEmissao,
                director: formData.director,
                governoProv: formData.governoProv,
                administracao: formData.administracao,
                direccao: formData.direccao,
                local: formData.local,
                sigreEfectividade: fullEfectividadeData,
              },
            })
        );
        triggerHaptic('success');
        showToast(`Pedido enviado com sucesso para a Admin Municipal! Protocolo: ${req.protocol || req.request?.protocol || ''}`);
        handleClearForm();
      } catch {
        triggerHaptic('warning');
        setCloudSaveError('Erro ao submeter o pedido para a nuvem. Verifique a ligação e tente novamente.');
        notifyError('Erro ao submeter o pedido. Tente novamente.');
      } finally {
        setIsSavingRecord(false);
      }
      return;
    }

    // Rule 1: Await REAL cloud database confirmation before reporting success
    setIsSavingRecord(true);
    try {
      const saveResult = await runWithActionProgress(
        {
          label: formData.id
            ? `A actualizar registo (${formData.nome.trim()})`
            : `A guardar funcionário (${formData.nome.trim()})`,
          detail: 'A gravar e confirmar persistência na nuvem...',
          doneDetail: 'Registo gravado e confirmado na nuvem.',
          category: 'save',
        },
        () =>
          saveEfectividadeRecordAsync({
            ...formData,
            bi: formData.bi.trim().toUpperCase(),
            agente: formData.agente.trim(),
            status: 'homologado',
          })
      );

      if (!saveResult.success) {
        const msg = saveResult.error || 'Erro ao confirmar a gravação na base de dados na nuvem.';
        triggerHaptic('warning');
        setCloudSaveError(msg);
        notifyError(msg);
        return;
      }

      const saved = saveResult.record!;
      reloadRecords();
      refreshExactServerCount(true);
      setSelectedRecordForView(saved);
      setEfectividadeSubView('preview');
      triggerHaptic('success');
      showToast(
        formData.id
          ? `Registo de ${saved.nome} actualizado e confirmado na nuvem!`
          : `Novo funcionário "${saved.nome}" gravado e confirmado na nuvem!`
      );
    } finally {
      setIsSavingRecord(false);
    }
  };

  const handleStartEditRecord = (record: CadastramentoEfectividadeRecord) => {
    setFormData({
      id: record.id,
      nome: record.nome,
      tratamento: record.tratamento,
      nascimento: record.nascimento,
      pai: record.pai,
      mae: record.mae,
      naturalidade: record.naturalidade,
      provNat: record.provNat,
      bi: record.bi,
      biEmissao: record.biEmissao,
      sector: record.sector,
      funcao: record.funcao,
      municipio: record.municipio,
      agente: record.agente,
      escola: record.escola,
      categoria: record.categoria,
      grau: record.grau,
      finalidade: record.finalidade,
      governoProv: record.governoProv,
      administracao: record.administracao,
      direccao: record.direccao,
      director: record.director,
      local: record.local,
      dataEmissao: record.dataEmissao,
    });
    setManualTratamento(true);
    setFormSubmitted(false);
    setFormErrors({});
    setActiveTab('form');
    setEfectividadeSubView('form');
    triggerHaptic('selection');
    showToast(`Dados de ${record.nome} carregados no formulário e na pré-visualização A4.`);
  };

  const handleClearForm = () => {
    triggerHaptic('selection');
    setFormData(getInitialFormState(currentUser));
    setManualTratamento(false);
    setFormSubmitted(false);
    setFormErrors({});
    setEfectividadeSubView('form');
    showToast('Formulário limpo com sucesso.');
  };

  const handleOpenViewFicha = (record: CadastramentoEfectividadeRecord) => {
    triggerHaptic('selection');
    setSelectedRecordForView(record);
    setActiveTab('view-ficha');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeleteRecord = (id: string, nome: string) => {
    triggerHaptic('warning');
    setRecordToDelete({ id, nome });
  };

  const executeDeleteRecord = (id: string, nome: string) => {
    triggerHaptic('warning');
    deleteEfectividadeRecord(id);
    reloadRecords();
    setRecordToDelete(null);
    showToast(`O cadastro de "${nome}" foi eliminado com sucesso.`);
    if (selectedRecordForView?.id === id) {
      setSelectedRecordForView(null);
      setActiveTab('form');
    }
  };

  const handleClearDatabase = () => {
    if (records.length === 0) {
      showToast('A base de dados já se encontra vazia.');
      return;
    }
    if (!isSuperAdmin) {
      triggerHaptic('warning');
      notifyError(
        'Apenas o Administrador Principal (dmedoquessua@gmail.com) tem autorização para esvaziar a base de dados.'
      );
      return;
    }
    triggerHaptic('warning');
    setClearAllConfirmationCode('');
    setShowClearAllModal(true);
  };

  const executeClearDatabase = async () => {
    if (!isSuperAdmin) {
      triggerHaptic('warning');
      notifyError(
        'Apenas o Administrador Principal (dmedoquessua@gmail.com) tem permissão para esta ação.'
      );
      setShowClearAllModal(false);
      return;
    }

    if (clearAllConfirmationCode.trim().length < 4) {
      triggerHaptic('warning');
      notifyError('Introduza o código de autorização configurado no servidor.');
      return;
    }

    const res = await clearAllEfectividadeRecords(
      'dmedoquessua@gmail.com',
      clearAllConfirmationCode.trim()
    );
    if (res.success) {
      setRecords([]);
      setSelectedRecordForView(null);
      setShowClearAllModal(false);
      setClearAllConfirmationCode('');
      triggerHaptic('warning');
      showToast(
        'Base de dados esvaziada pelo Administrador Máximo. Ponto de segurança salvo no cofre.'
      );
    } else {
      triggerHaptic('warning');
      notifyError(res.error || 'Erro ao esvaziar base de dados.');
    }
  };

  const handlePrintDocument = () => {
    triggerHaptic('selection');
    if (activeTab === 'declaracao-servico') {
      printSinglePageA4Clean('declaracao-servico-a4-sheet');
    } else {
      printSinglePageA4Clean('oficial-a4-sheet');
    }
  };

  const handleDownloadPdf = async (recordOverride?: CadastramentoEfectividadeRecord) => {
    const targetRecord =
      recordOverride ||
      (activeTab === 'view-ficha' && selectedRecordForView
        ? selectedRecordForView
        : liveEfectividadeRecord);
    if (!targetRecord) return;
    if (recordOverride) {
      setFormData({
        id: recordOverride.id,
        nome: recordOverride.nome,
        tratamento: recordOverride.tratamento,
        nascimento: recordOverride.nascimento,
        pai: recordOverride.pai,
        mae: recordOverride.mae,
        naturalidade: recordOverride.naturalidade,
        provNat: recordOverride.provNat,
        bi: recordOverride.bi,
        biEmissao: recordOverride.biEmissao,
        sector: recordOverride.sector,
        funcao: recordOverride.funcao,
        municipio: recordOverride.municipio,
        agente: recordOverride.agente,
        escola: recordOverride.escola,
        categoria: recordOverride.categoria,
        grau: recordOverride.grau,
        finalidade: recordOverride.finalidade,
        governoProv: recordOverride.governoProv,
        administracao: recordOverride.administracao,
        direccao: recordOverride.direccao,
        director: recordOverride.director,
        local: recordOverride.local,
        dataEmissao: recordOverride.dataEmissao,
      });
    }
    try {
      await downloadDeclaracaoEfectividadePdf(
        targetRecord,
        recordOverride ? null : viewGenderOverride || manualTratamento
      );
      triggerHaptic('success');
      showToast(`Declaração de Efectividade de ${targetRecord.nome} baixada em PDF (1 página A4).`);
    } catch (err) {
      triggerHaptic('warning');
      notifyError(getUserFriendlyExportError(err, 'Erro ao gerar o ficheiro PDF. Tente novamente ou utilize Imprimir A4.'));
    }
  };

  // Filtered records for database table (strictly scoped to currentUser.schoolName for non-Admins)
  const schoolScopedRecords = useMemo(() => {
    if (isAdmin) return records;
    const userSchool = (currentUser?.schoolName || '').trim();
    if (!userSchool) return [];
    return records.filter((r) => {
      const recSchool = (r.escola || '').trim();
      return recSchool ? areSameCanonicalSchool({ name: recSchool }, { name: userSchool }) : false;
    });
  }, [records, isAdmin, currentUser?.schoolName]);

  const uniqueYears = useMemo(() => {
    const set = new Set<string>();
    schoolScopedRecords.forEach((r) => {
      const y = (r.dataEmissao || r.cadastradoEm || '').trim().slice(0, 4);
      if (/^\d{4}$/.test(y)) set.add(y);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [schoolScopedRecords]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const sf = schoolFilter === 'ALL' ? '' : schoolFilter.toLowerCase();
    return schoolScopedRecords.filter((r) => {
      const matchQuery =
        !q ||
        r.nome.toLowerCase().includes(q) ||
        r.bi.toLowerCase().includes(q) ||
        r.agente.toLowerCase().includes(q) ||
        r.escola.toLowerCase().includes(q) ||
        r.categoria.toLowerCase().includes(q);

      const matchSchool = !sf || r.escola.toLowerCase().includes(sf);
      const recYear = (r.dataEmissao || r.cadastradoEm || '').trim().slice(0, 4);
      const matchYear = yearFilter === 'ALL' || recYear === yearFilter;

      return matchQuery && matchSchool && matchYear;
    });
  }, [schoolScopedRecords, searchQuery, schoolFilter, yearFilter]);

  const RECORDS_PAGE_SIZE = 20;
  const [recordsPage, setRecordsPage] = useState(1);

  useEffect(() => {
    setRecordsPage(1);
  }, [searchQuery, schoolFilter, yearFilter, activeTab]);

  const totalRecordPages = Math.max(1, Math.ceil(filteredRecords.length / RECORDS_PAGE_SIZE));
  const safeRecordsPage = Math.min(recordsPage, totalRecordPages);
  const recordsPageOffset = (safeRecordsPage - 1) * RECORDS_PAGE_SIZE;
  const paginatedRecords = useMemo(
    () => filteredRecords.slice(recordsPageOffset, recordsPageOffset + RECORDS_PAGE_SIZE),
    [filteredRecords, recordsPageOffset]
  );

  const uniqueSchools = useMemo(() => {
    const set = new Set<string>();
    schoolScopedRecords.forEach((r) => {
      if (r.escola) set.add(r.escola);
    });
    return Array.from(set);
  }, [schoolScopedRecords]);

  const mobileFilterChipsData = useMemo(() => {
    const items: { id: string; label: string; count?: number }[] = [
      { id: 'ALL', label: 'Todos', count: schoolScopedRecords.length },
    ];
    safeArray(uniqueYears).forEach((yr) => {
      items.push({
        id: yr,
        label: yr,
        count: schoolScopedRecords.filter(
          (r) => (r.dataEmissao || r.cadastradoEm || '').trim().slice(0, 4) === yr
        ).length,
      });
    });
    return items;
  }, [schoolScopedRecords, uniqueYears]);

  const pillInputClass = (hasError?: boolean) =>
    `w-full min-h-[50px] md:min-h-0 h-auto md:h-11 px-4 rounded-[12px] md:rounded-[14px] border text-[16px] text-[#1E2024] placeholder:text-[#6E6E73] outline-none transition-all ${
      hasError
        ? 'border-[#E05A4F] bg-[#FDECEB]/40 focus:border-2 focus:border-[#E05A4F] md:focus:border-[#E05A4F] focus:ring-2 focus:ring-[#E05A4F]/15'
        : 'border-[#E8E8ED] bg-[#FFFFFF] focus:bg-[#FFFFFF] focus:border-2 focus:border-[#E05A4F] focus:ring-2 focus:ring-[#E05A4F]/15'
    }`;

  // Reusable Official A4 Sheet Renderer for Declaração de Efectividade
  const renderOfficialEfectividadeSheet = (
    record: CadastramentoEfectividadeRecord,
    useOverride: boolean
  ) => {
    const isFeminino = resolveIsFeminino(record.nome, record.tratamento, useOverride);

    const artigoTratamento = isFeminino ? 'a Senhora' : 'o Senhor';
    const filhoFilha = isFeminino ? 'filha' : 'filho';
    const nascidoNascida = isFeminino ? 'nascida' : 'nascido';
    const portadorPortadora = isFeminino ? 'portadora' : 'portador';
    const funcionarioFuncionaria = isFeminino ? 'funcionária' : 'funcionário';
    const colocadoColocada = isFeminino ? 'colocada' : 'colocado';
    const enquadradoEnquadrada = isFeminino ? 'enquadrada' : 'enquadrado';
    const inscritoInscrita = isFeminino ? 'inscrita' : 'inscrito';
    const referidoFuncionario = isFeminino ? 'a referida funcionária' : 'o referido funcionário';
    const doDaFuncionario = isFeminino ? 'da funcionária' : 'do funcionário';
    const peloMesmoPelaMesma = isFeminino ? 'pela mesma' : 'pelo mesmo';
    const interessadoInteressada = isFeminino ? 'pela interessada' : 'pelo interessado';

    const prepProvincia = getPreposicaoProvincia(record.provNat);
    const prepEscola = getPreposicaoEscola(record.escola);

    const rawFuncao = (record.funcao || 'Docente').trim();
    const adaptedFuncao = adaptOccupationalTextToGender(rawFuncao, isFeminino);
    const funcaoTexto = rawFuncao.toLowerCase().includes('docente')
      ? 'função docente'
      : rawFuncao.toLowerCase().startsWith('funções')
      ? `função ${adaptedFuncao.replace(/^funções\s+/i, '').replace(/s\b/g, '')}`
      : rawFuncao.toLowerCase().startsWith('função')
      ? adaptedFuncao
      : `a função de ${adaptedFuncao}`;

    const adaptedCategoria = adaptOccupationalTextToGender(
      record.categoria || 'P.E.P.E.S.',
      isFeminino
    );

    const finalidadeFormatted = formatFinalidadeWithPreposition(record.finalidade, isFeminino);

    const dataEmissaoExtenso = formatAngolanDateExtenso(record.dataEmissao);
    const nascimentoExtenso = formatAngolanDateExtenso(record.nascimento);
    const biEmissaoExtenso = formatAngolanDateExtenso(record.biEmissao);

    const directorNome =
      (record.director?.trim() || 'Belízio Miguel dos Santos António').replace(/Belizio/g, 'Belízio');

    return (
      <A4ScaledPreviewShell
        orientation="portrait"
        title="Declaração de Efectividade (A4)"
        onPrint={() => printSinglePageA4Clean('oficial-a4-sheet')}
      >
        <div
          id="oficial-a4-sheet"
          className="bg-white w-[794px] max-w-none p-10 md:px-[20mm] md:py-[15mm] border border-[#E8E8ED] print:border-0 print:w-full print:max-w-none outline-none shadow-[var(--shadow-soft-card)] print:p-0 print:shadow-none text-black mx-auto"
          style={{ fontFamily: "'Times New Roman', Times, Georgia, serif" }}
        >
          <div>
            {/* 1. Official Angolan Government Header */}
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
                GOVERNO PROVINCIAL DE{' '}
                {record.governoProv ? record.governoProv.toUpperCase() : 'MALANJE'}
              </p>
              <p className="a4-inst-line">
                ADMINISTRAÇÃO MUNICIPAL DO{' '}
                {record.administracao ? record.administracao.toUpperCase() : 'QUÊSSUA'}
              </p>
              <p className="a4-inst-line">
                DIRECÇÃO MUNICIPAL DE{' '}
                {record.direccao ? record.direccao.toUpperCase() : 'EDUCAÇÃO'}
              </p>

              <div className="a4-title-wrap">
                <h1>DECLARAÇÃO DE EFECTIVIDADE</h1>
              </div>
            </div>

            {/* 2. Official Declaration Text Content (12pt) */}
            <div className="a4-body-copy">
              <p>
                Para os devidos efeitos legais e administrativos, a Direcção Municipal da Educação do
                Quêssua declara, para os fins a que se destina, que {artigoTratamento}{' '}
                <strong className="a4-cadastrado-nome" style={{ color: '#C94237' }}>{record.nome}</strong>, {filhoFilha} de <strong>{record.pai}</strong> e de{' '}
                <strong>{record.mae}</strong>, natural de <strong>{record.naturalidade}</strong>,
                Província {prepProvincia} <strong>{record.provNat}</strong>, {nascidoNascida} aos{' '}
                <strong>{nascimentoExtenso}</strong>, {portadorPortadora} do Bilhete de Identidade
                n.º <strong>{record.bi}</strong>, emitido aos <strong>{biEmissaoExtenso}</strong>, é{' '}
                {funcionarioFuncionaria} do Sector da Educação, exercendo {funcaoTexto} no Município
                do {record.municipio}, onde se encontra {colocadoColocada} {prepEscola}{' '}
                <strong>{record.escola}</strong>, {enquadradoEnquadrada} na categoria de{' '}
                <strong>{adaptedCategoria}</strong> do <strong>{record.grau}</strong>,{' '}
                {inscritoInscrita} sob o número de agente <strong>{record.agente}</strong>.
              </p>

              <p>
                Mais se declara que {referidoFuncionario} se encontra no efectivo exercício da sua
                função e que a presente declaração é emitida para efeitos de comprovação da sua
                efectividade no Sector da Educação, destinando-se, especificamente,{' '}
                {finalidadeFormatted.preposition} {finalidadeFormatted.text}, para os fins
                administrativos e profissionais legalmente previstos.
              </p>

              <p>
                A presente declaração comprova os elementos de identificação e de enquadramento
                profissional {doDaFuncionario} acima indicados, devendo ser utilizada exclusivamente{' '}
                {peloMesmoPelaMesma} para a finalidade que motivou a sua emissão, sem prejuízo da
                apresentação de outros documentos exigidos pelas entidades competentes no âmbito do
                referido processo concursal.
              </p>

              <p>
                Por corresponder à verdade e por ter sido solicitada {interessadoInteressada}, mandei
                passar a presente declaração, que vai por mim assinada e autenticada com o carimbo a
                óleo em uso nesta Direcção, para que produza os efeitos administrativos a que se
                destina.
              </p>
            </div>
          </div>

          {/* 3. Footer, Date and Official Signatures Block (12pt) */}
          <div className="a4-footer-block">
            <div className="a4-date-line">
              <span>
                Direcção Municipal de Educação do Quêssua, Quêssua aos {dataEmissaoExtenso}.
              </span>
            </div>

            <div className="flex flex-col items-center justify-center">
              <div className="a4-sig-container">
                <p className="a4-sig-role">O Director Municipal</p>
                <div className="a4-sig-img-wrap" style={{ minHeight: '64px' }}>
                  {effectiveMunicipalSigSrc ? (
                    <img
                      src={effectiveMunicipalSigSrc}
                      alt="Assinatura do Director Municipal"
                      className="a4-sig-img"
                      style={{
                        height: '80px',
                        maxHeight: '80px',
                        width: 'auto',
                        maxWidth: '260px',
                        objectFit: 'contain',
                        filter: 'brightness(0)',
                        WebkitFilter: 'brightness(0)',
                        display: 'block',
                        margin: '0 auto',
                      }}
                    />
                  ) : null}
                </div>
                <div className="a4-sig-line"></div>
                <p className="a4-sig-name">{directorNome}</p>
              </div>
            </div>
          </div>
        </div>
      </A4ScaledPreviewShell>
    );
  };

  return (
    <div
      id="declaracao-efectividade-page"
      className="w-full min-h-screen bg-[#FFFFFF] flex flex-col font-sans"
    >
      {/* Print CSS rules - ensures strict single-page A4 portrait format */}
      <style>{`
        #oficial-a4-sheet,
        #oficial-a4-sheet *,
        #declaracao-servico-a4-sheet,
        #declaracao-servico-a4-sheet *,
        #guia-ferias-a4-sheet,
        #guia-ferias-a4-sheet *,
        #guia-colocacao-a4-sheet,
        #guia-colocacao-a4-sheet * {
          font-family: 'Times New Roman', Times, serif !important;
          color: #000000;
        }
        #cadastro-docente-a4-sheet,
        #cadastro-docente-a4-sheet *,
        #ficha-avaliacao-a4-sheet,
        #ficha-avaliacao-a4-sheet * {
          font-family: 'Times New Roman', Times, serif !important;
        }
        #oficial-a4-sheet .a4-cadastrado-nome,
        #declaracao-servico-a4-sheet .a4-cadastrado-nome,
        #guia-ferias-a4-sheet .a4-cadastrado-nome,
        #guia-colocacao-a4-sheet .a4-cadastrado-nome,
        #ficha-avaliacao-a4-sheet .a4-cadastrado-nome,
        #cadastro-docente-a4-sheet .a4-cadastrado-nome,
        .a4-cadastrado-nome {
          color: #C94237 !important;
        }
        #cadastro-docente-a4-sheet .a4-nota-numero-azul,
        .a4-nota-numero-azul {
          color: #1E2024 !important;
        }
        #oficial-a4-sheet .a4-emblem-img,
        #declaracao-servico-a4-sheet .a4-emblem-img,
        #guia-ferias-a4-sheet .a4-emblem-img,
        #guia-colocacao-a4-sheet .a4-emblem-img,
        #cadastro-docente-a4-sheet .a4-emblem-img {
          width: 60px;
          height: auto;
          max-height: 60px;
          object-fit: contain;
          display: block;
          margin: 0 auto 6px auto;
        }
        #oficial-a4-sheet .a4-header-block,
        #declaracao-servico-a4-sheet .a4-header-block,
        #guia-ferias-a4-sheet .a4-header-block,
        #guia-colocacao-a4-sheet .a4-header-block,
        #cadastro-docente-a4-sheet .a4-header-block {
          text-align: center;
          font-family: 'Times New Roman', Times, serif !important;
          margin-bottom: 10pt;
          padding-bottom: 0;
          border: 0;
        }
        #oficial-a4-sheet .a4-header-block p.a4-republic-title,
        #declaracao-servico-a4-sheet .a4-header-block p.a4-republic-title,
        #guia-ferias-a4-sheet .a4-header-block p.a4-republic-title,
        #guia-colocacao-a4-sheet .a4-header-block p.a4-republic-title,
        #cadastro-docente-a4-sheet .a4-header-block p.a4-republic-title {
          font-family: 'Times New Roman', Times, serif !important;
          font-size: 14pt;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.03em;
          line-height: 1.25;
          margin: 0 0 2pt 0;
          color: #000000;
        }
        #oficial-a4-sheet .a4-header-block p.a4-inst-line,
        #declaracao-servico-a4-sheet .a4-header-block p.a4-inst-line,
        #guia-ferias-a4-sheet .a4-header-block p.a4-inst-line,
        #guia-colocacao-a4-sheet .a4-header-block p.a4-inst-line,
        #cadastro-docente-a4-sheet .a4-header-block p.a4-inst-line {
          font-family: 'Times New Roman', Times, serif !important;
          font-size: 12pt;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.01em;
          line-height: 1.25;
          margin: 1.5pt 0;
          color: #000000;
        }
        #oficial-a4-sheet .a4-title-wrap,
        #declaracao-servico-a4-sheet .a4-title-wrap,
        #guia-ferias-a4-sheet .a4-title-wrap,
        #guia-colocacao-a4-sheet .a4-title-wrap,
        #cadastro-docente-a4-sheet .a4-title-wrap {
          padding-top: 12pt;
          padding-bottom: 4pt;
          text-align: center;
        }
        #oficial-a4-sheet .a4-title-wrap h1,
        #declaracao-servico-a4-sheet .a4-title-wrap h1,
        #guia-ferias-a4-sheet .a4-title-wrap h1,
        #guia-colocacao-a4-sheet .a4-title-wrap h1,
        #cadastro-docente-a4-sheet .a4-title-wrap h1 {
          display: inline-block;
          font-family: 'Times New Roman', Times, serif !important;
          font-size: 14pt;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.03em;
          line-height: 1.25;
          color: #000000;
          border-bottom: 1.5px solid #000000;
          padding-bottom: 2pt;
          margin: 0;
        }
        #oficial-a4-sheet .a4-body-copy {
          margin-top: 10pt;
          font-family: 'Times New Roman', Times, serif !important;
          font-size: 12pt;
          line-height: 1.42;
          text-align: justify;
          color: #000000;
        }
        #declaracao-servico-a4-sheet .a4-body-copy,
        #guia-ferias-a4-sheet .a4-body-copy,
        #guia-colocacao-a4-sheet .a4-body-copy,
        #cadastro-docente-a4-sheet .a4-body-copy {
          margin-top: 12pt;
          font-family: 'Times New Roman', Times, serif !important;
          font-size: 12pt;
          line-height: 1.5;
          text-align: justify;
          color: #000000;
        }
        #oficial-a4-sheet .a4-body-copy p {
          font-family: 'Times New Roman', Times, serif !important;
          font-size: 12pt;
          line-height: 1.42;
          text-align: justify;
          text-indent: 1.25cm;
          margin: 0 0 8pt 0;
          color: #000000;
        }
        #declaracao-servico-a4-sheet .a4-body-copy p,
        #guia-ferias-a4-sheet .a4-body-copy p,
        #guia-colocacao-a4-sheet .a4-body-copy p,
        #cadastro-docente-a4-sheet .a4-body-copy p {
          font-family: 'Times New Roman', Times, serif !important;
          font-size: 12pt;
          line-height: 1.5;
          text-align: justify;
          text-indent: 1.25cm;
          margin: 0 0 10pt 0;
          color: #000000;
        }
        #guia-ferias-a4-sheet .a4-body-copy p.a4-underscore-divider,
        #guia-colocacao-a4-sheet .a4-body-copy p.a4-equals-divider {
          text-indent: 0 !important;
          text-align: left !important;
          margin: 10pt 0 !important;
          overflow: hidden !important;
        }
        #guia-ferias-a4-sheet .a4-divider-line,
        #guia-colocacao-a4-sheet .a4-divider-line {
          display: block !important;
          width: 100% !important;
          overflow: hidden !important;
          white-space: nowrap !important;
          text-indent: 0 !important;
          line-height: 1.5 !important;
        }
        #oficial-a4-sheet .a4-body-copy strong,
        #declaracao-servico-a4-sheet .a4-body-copy strong,
        #guia-ferias-a4-sheet .a4-body-copy strong,
        #guia-colocacao-a4-sheet .a4-body-copy strong,
        #cadastro-docente-a4-sheet .a4-body-copy strong {
          font-family: 'Times New Roman', Times, serif !important;
          font-size: 12pt;
          font-weight: 700;
        }
        #oficial-a4-sheet .a4-footer-block,
        #declaracao-servico-a4-sheet .a4-footer-block,
        #guia-ferias-a4-sheet .a4-footer-block,
        #guia-colocacao-a4-sheet .a4-footer-block,
        #cadastro-docente-a4-sheet .a4-footer-block {
          margin-top: 14pt;
          padding-top: 2pt;
          border: 0;
        }
        #oficial-a4-sheet .a4-date-line,
        #oficial-a4-sheet .a4-date-line span {
          font-family: 'Times New Roman', Times, serif !important;
          font-size: 12pt;
          line-height: 1.35;
          text-align: right;
          margin-bottom: 20pt;
          color: #000000;
        }
        #declaracao-servico-a4-sheet .a4-date-line,
        #declaracao-servico-a4-sheet .a4-date-line span,
        #guia-ferias-a4-sheet .a4-date-line,
        #guia-ferias-a4-sheet .a4-date-line span,
        #guia-colocacao-a4-sheet .a4-date-line,
        #guia-colocacao-a4-sheet .a4-date-line span,
        #cadastro-docente-a4-sheet .a4-date-line,
        #cadastro-docente-a4-sheet .a4-date-line span {
          font-family: 'Times New Roman', Times, serif !important;
          font-size: 12pt;
          line-height: 1.35;
          text-align: center;
          margin-bottom: 20pt;
          color: #000000;
        }
        #oficial-a4-sheet .a4-sig-container {
          text-align: center;
          width: 280px;
          margin: 0 auto;
          position: relative;
        }
        #declaracao-servico-a4-sheet .a4-sig-container,
        #guia-ferias-a4-sheet .a4-sig-container,
        #guia-colocacao-a4-sheet .a4-sig-container,
        #cadastro-docente-a4-sheet .a4-sig-container {
          text-align: center;
          width: 280px;
          margin: 0 auto;
        }
        #oficial-a4-sheet .a4-sig-role {
          font-family: 'Times New Roman', Times, serif !important;
          font-size: 12pt;
          font-weight: 700;
          line-height: 1.3;
          margin: 0 0 2pt 0;
          color: #000000;
        }
        #oficial-a4-sheet .a4-sig-img-wrap {
          display: flex;
          align-items: center;
          justify-content: center;
          height: 72px;
          margin: -12px auto -18px auto;
          position: relative;
          z-index: 2;
          pointer-events: none;
        }
        #oficial-a4-sheet .a4-sig-img {
          height: 80px;
          max-height: 80px;
          width: auto;
          max-width: 260px;
          object-fit: contain;
          filter: brightness(0);
          -webkit-filter: brightness(0);
          display: block;
          margin: 0 auto;
        }
        #declaracao-servico-a4-sheet .a4-sig-role,
        #guia-ferias-a4-sheet .a4-sig-role,
        #guia-colocacao-a4-sheet .a4-sig-role,
        #cadastro-docente-a4-sheet .a4-sig-role {
          font-family: 'Times New Roman', Times, serif !important;
          font-size: 12pt;
          font-weight: 700;
          line-height: 1.3;
          margin: 0 0 26pt 0;
          color: #000000;
        }
        #oficial-a4-sheet .a4-sig-line,
        #declaracao-servico-a4-sheet .a4-sig-line,
        #guia-ferias-a4-sheet .a4-sig-line,
        #guia-colocacao-a4-sheet .a4-sig-line,
        #cadastro-docente-a4-sheet .a4-sig-line {
          border-bottom: 1px solid #000000;
          width: 250px;
          margin: 0 auto;
          position: relative;
          z-index: 1;
        }
        #oficial-a4-sheet .a4-sig-name,
        #declaracao-servico-a4-sheet .a4-sig-name,
        #guia-ferias-a4-sheet .a4-sig-name,
        #guia-colocacao-a4-sheet .a4-sig-name,
        #cadastro-docente-a4-sheet .a4-sig-name {
          font-family: 'Times New Roman', Times, serif !important;
          font-size: 12pt;
          font-weight: 700;
          line-height: 1.3;
          margin: 5pt 0 0 0;
          color: #000000;
        }

        @media print {
          @page {
            size: A4 portrait;
            margin: 0mm !important;
          }
          * {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          html,
          body {
            display: block !important;
            background: #ffffff !important;
            background-color: #ffffff !important;
            margin: 0 !important;
            padding: 0 !important;
            width: 210mm !important;
            height: 296mm !important;
            max-height: 296mm !important;
            overflow: hidden !important;
            border: 0 !important;
            outline: 0 !important;
            box-shadow: none !important;
          }
          #root,
          #root > div,
          #main-content,
          #declaracao-efectividade-page,
          #declaracao-efectividade-page > main,
          #declaracao-efectividade-page > main > div,
          #declaracao-efectividade-page > main > div > div {
            display: block !important;
            background: #ffffff !important;
            background-color: #ffffff !important;
            margin: 0 !important;
            padding: 0 !important;
            min-height: 0 !important;
            height: auto !important;
            max-height: 296mm !important;
            width: 100% !important;
            max-width: 100% !important;
            min-width: 0 !important;
            transform: none !important;
            zoom: 1 !important;
            overflow: hidden !important;
            border: 0 !important;
            outline: 0 !important;
            box-shadow: none !important;
          }
          #siteHeader,
          #ucore-hero-section,
          #ucore-cloud-footer,
          #page-tabs-bar,
          #service-left-sidebar,
          #btn-floating-support-chat,
          #system-toast-notification,
          .skip-to-content-link,
          .no-print,
          header:not(.a4-header-block):not(#oficial-a4-sheet *):not(#declaracao-servico-a4-sheet *):not(#guia-ferias-a4-sheet *):not(#guia-colocacao-a4-sheet *):not(#cadastro-docente-a4-sheet *):not(#ficha-avaliacao-a4-sheet *),
          footer:not(#oficial-a4-sheet *):not(#declaracao-servico-a4-sheet *):not(#guia-ferias-a4-sheet *):not(#guia-colocacao-a4-sheet *):not(#cadastro-docente-a4-sheet *):not(#ficha-avaliacao-a4-sheet *),
          nav,
          aside {
            display: none !important;
            visibility: hidden !important;
            height: 0 !important;
            width: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: hidden !important;
          }
          #oficial-a4-sheet img,
          #declaracao-servico-a4-sheet img,
          #guia-ferias-a4-sheet img,
          #guia-colocacao-a4-sheet img,
          #cadastro-docente-a4-sheet img,
          #ficha-avaliacao-a4-sheet img,
          .a4-emblem-img,
          .ficha-emblem-img {
            display: block !important;
            visibility: visible !important;
            opacity: 1 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          #oficial-a4-sheet,
          #oficial-a4-sheet *,
          #declaracao-servico-a4-sheet,
          #declaracao-servico-a4-sheet *,
          #guia-ferias-a4-sheet,
          #guia-ferias-a4-sheet *,
          #guia-colocacao-a4-sheet,
          #guia-colocacao-a4-sheet * {
            font-family: 'Times New Roman', Times, serif !important;
          }
          #cadastro-docente-a4-sheet,
          #cadastro-docente-a4-sheet *,
          #ficha-avaliacao-a4-sheet,
          #ficha-avaliacao-a4-sheet * {
            font-family: 'Times New Roman', Times, serif !important;
          }
          #oficial-a4-sheet,
          #declaracao-servico-a4-sheet,
          #guia-ferias-a4-sheet,
          #guia-colocacao-a4-sheet,
          #cadastro-docente-a4-sheet {
            display: block !important;
            box-sizing: border-box !important;
            box-shadow: none !important;
            border: 0 !important;
            outline: 0 !important;
            border-radius: 0 !important;
            background: #ffffff !important;
            padding: 15mm 20mm !important;
            margin: 0 auto !important;
            width: 210mm !important;
            max-width: 210mm !important;
            min-height: 0 !important;
            height: 296mm !important;
            max-height: 296mm !important;
            overflow: hidden !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
            page-break-after: avoid !important;
            break-after: avoid !important;
            page-break-before: avoid !important;
            break-before: avoid !important;
          }
          html:has(#ficha-avaliacao-module),
          body:has(#ficha-avaliacao-module),
          html:has(#ficha-avaliacao-a4-sheet),
          body:has(#ficha-avaliacao-a4-sheet),
          html:has(#ficha-avaliacao-module) #root,
          html:has(#ficha-avaliacao-module) #root > div,
          html:has(#ficha-avaliacao-a4-sheet) #root,
          html:has(#ficha-avaliacao-a4-sheet) #root > div,
          html:has(#ficha-avaliacao-module) #main-content,
          html:has(#ficha-avaliacao-a4-sheet) #main-content,
          html:has(#ficha-avaliacao-module) #declaracao-efectividade-page,
          html:has(#ficha-avaliacao-module) #declaracao-efectividade-page > main,
          html:has(#ficha-avaliacao-module) #declaracao-efectividade-page > main > div,
          html:has(#ficha-avaliacao-module) #declaracao-efectividade-page > main > div > div,
          html:has(#ficha-avaliacao-a4-sheet) #declaracao-efectividade-page,
          html:has(#ficha-avaliacao-a4-sheet) #declaracao-efectividade-page > main,
          html:has(#ficha-avaliacao-a4-sheet) #declaracao-efectividade-page > main > div,
          html:has(#ficha-avaliacao-a4-sheet) #declaracao-efectividade-page > main > div > div,
          #ficha-avaliacao-module,
          #ficha-avaliacao-live-preview-panel {
            height: auto !important;
            max-height: none !important;
            overflow: visible !important;
          }
          #ficha-avaliacao-a4-sheet {
            display: block !important;
            box-sizing: border-box !important;
            box-shadow: none !important;
            border: 0 !important;
            outline: 0 !important;
            border-radius: 0 !important;
            background: #ffffff !important;
            padding: 16mm 18mm !important;
            margin: 0 auto !important;
            width: 210mm !important;
            max-width: 210mm !important;
            min-height: 297mm !important;
            height: auto !important;
            max-height: none !important;
            overflow: visible !important;
          }
          #ficha-avaliacao-a4-sheet .a4-eval-section,
          #ficha-avaliacao-a4-sheet table {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
        }
      `}</style>

      {/* Hero Banner */}
      <div className="no-print">
        <Hero
          onOpenGetStarted={onOpenGetStarted}
          customTitle={
            activeTab === 'declaracao-servico'
              ? 'Declaração de Serviço'
              : activeTab === 'guia-ferias'
              ? 'Guia de Férias'
              : activeTab === 'guia-colocacao'
              ? 'Guia de Colocação'
              : activeTab === 'ficha-avaliacao'
              ? 'Ficha de Avaliação de Desempenho Docente'
              : activeTab === 'cadastro-docente'
              ? 'Pedido de Vaga'
              : activeTab === 'pedidos'
              ? 'Serviços Rápidos — Pedidos dos Utilizadores'
              : 'Registo e Declarações Oficiais'
          }
          compact="ultra"
          isLoggedIn={isLoggedIn}
        />
      </div>

      {/* ================================================================= */}
      {/* EXEMPLAR WORKSPACE SHELL: Left Sidebar Card + Right Content Panel */}
      {/* ================================================================= */}
      <main className="flex-1 max-w-[1400px] mx-auto w-full px-3.5 sm:px-6 lg:px-8 py-5 sm:py-8">
        <div className="flex flex-col lg:flex-row items-start gap-5 lg:gap-7">
          {/* MOBILE SERVICE SWITCHER (< 768px) */}
          {(canManageHrDocs || canAccessFichaAvaliacao || canAccessCadastroDocente || canManageQuickRequests) && (
            <div className="md:hidden no-print w-full">
              <MobileFilterChips
                activeId={activeTab === 'view-ficha' ? 'form' : activeTab}
                onChange={(id) => {
                  triggerHaptic('selection');
                  setActiveTab(id as ActiveTab);
                }}
                chips={[
                  ...(canManageHrDocs
                    ? [
                        { id: 'form', label: 'Efectividade' },
                        { id: 'declaracao-servico', label: 'Decl. Serviço' },
                        { id: 'guia-ferias', label: 'Guia Férias' },
                        { id: 'guia-colocacao', label: 'Colocação' },
                      ]
                    : []),
                  ...(canAccessFichaAvaliacao
                    ? [{ id: 'ficha-avaliacao', label: 'Avaliação' }]
                    : []),
                  ...(canAccessCadastroDocente
                    ? [{ id: 'cadastro-docente', label: 'Pedido de Vaga' }]
                    : []),
                  ...(canManageQuickRequests
                    ? [
                        {
                          id: 'pedidos',
                          label: 'Pedidos',
                          count: quickRequestsCount > 0 ? quickRequestsCount : undefined,
                        },
                      ]
                    : []),
                ]}
              />
            </div>
          )}

          {/* LEFT SIDEBAR SELECTOR — VISÍVEL CONFORME CARGO AUTORIZADO */}
          {(canManageHrDocs || canAccessFichaAvaliacao || canAccessCadastroDocente || canManageQuickRequests) && (
            <aside
              id="service-left-sidebar"
              aria-label="Selecção de tipos de serviço e operações"
              className="hidden md:block no-print w-full lg:w-[308px] shrink-0 lg:sticky lg:top-24 bg-white rounded-[24px] border border-[#E8E8ED] shadow-[var(--shadow-soft-card)] p-4 space-y-5 text-left"
            >
              {/* Group 1: Tipos de Serviço */}
              <div>
                <p className="text-xs font-semibold text-[#6E6E73] px-3 mb-1.5">
                  Tipos de serviço
                </p>
                <div className="space-y-1">
                  {canManageHrDocs && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        setActiveTab('form');
                      }}
                      className={`w-full rounded-[14px] px-3.5 py-2.5 flex items-center gap-3 text-left text-sm transition-all active:scale-[0.97] cursor-pointer ${
                        activeTab === 'form' || activeTab === 'view-ficha'
                          ? 'bg-[#F3F5F8] text-[#E05A4F] font-bold'
                          : 'text-[#1E2024] hover:bg-[#F3F5F8] font-medium'
                      }`}
                    >
                      <SigreIcon name="apartment" size={16} className={`shrink-0 ${activeTab === 'form' || activeTab === 'view-ficha' ? 'text-[#E05A4F]' : 'text-[#6E6E73]'}`} />
                      <span className="leading-snug">Declaração de Efectividade</span>
                    </button>
                  )}

                  {canManageHrDocs && (
                    <button
                      id="tab-declaracao-servico"
                      type="button"
                      {...getPrefetchHandlers('tab-declaracao-servico')}
                      onClick={() => {
                        triggerHaptic('selection');
                        setActiveTab('declaracao-servico');
                      }}
                      className={`w-full rounded-[14px] px-3.5 py-2.5 flex items-center gap-3 text-left text-sm transition-all active:scale-[0.97] cursor-pointer ${
                        activeTab === 'declaracao-servico'
                          ? 'bg-[#F3F5F8] text-[#E05A4F] font-bold'
                          : 'text-[#1E2024] hover:bg-[#F3F5F8] font-medium'
                      }`}
                    >
                      <SigreIcon name="account_balance" size={16} className={`shrink-0 ${activeTab === 'declaracao-servico' ? 'text-[#E05A4F]' : 'text-[#6E6E73]'}`} />
                      <span className="leading-snug">Declaração de Serviço</span>
                    </button>
                  )}

                  {canManageHrDocs && (
                    <button
                      id="tab-guia-ferias"
                      type="button"
                      {...getPrefetchHandlers('tab-guia-ferias')}
                      onClick={() => {
                        triggerHaptic('selection');
                        setActiveTab('guia-ferias');
                      }}
                      className={`w-full rounded-[14px] px-3.5 py-2.5 flex items-center gap-3 text-left text-sm transition-all active:scale-[0.97] cursor-pointer ${
                        activeTab === 'guia-ferias'
                          ? 'bg-[#F3F5F8] text-[#E05A4F] font-bold'
                          : 'text-[#1E2024] hover:bg-[#F3F5F8] font-medium'
                      }`}
                    >
                      <SigreIcon name="date_range" size={16} className={`shrink-0 ${activeTab === 'guia-ferias' ? 'text-[#E05A4F]' : 'text-[#6E6E73]'}`} />
                      <span className="leading-snug">Guia de Férias</span>
                    </button>
                  )}

                  {canManageHrDocs && (
                    <button
                      id="tab-guia-colocacao"
                      type="button"
                      {...getPrefetchHandlers('tab-guia-colocacao')}
                      onClick={() => {
                        triggerHaptic('selection');
                        setActiveTab('guia-colocacao');
                      }}
                      className={`w-full rounded-[14px] px-3.5 py-2.5 flex items-center gap-3 text-left text-sm transition-all active:scale-[0.97] cursor-pointer ${
                        activeTab === 'guia-colocacao'
                          ? 'bg-[#F3F5F8] text-[#E05A4F] font-bold'
                          : 'text-[#1E2024] hover:bg-[#F3F5F8] font-medium'
                      }`}
                    >
                      <SigreIcon name="location_on" size={16} className={`shrink-0 ${activeTab === 'guia-colocacao' ? 'text-[#E05A4F]' : 'text-[#6E6E73]'}`} />
                      <span className="leading-snug">Guia de Colocação</span>
                    </button>
                  )}

                  {canAccessFichaAvaliacao && (
                    <button
                      id="tab-ficha-avaliacao"
                      type="button"
                      {...getPrefetchHandlers('tab-ficha-avaliacao')}
                      onClick={() => {
                        triggerHaptic('selection');
                        setActiveTab('ficha-avaliacao');
                      }}
                      className={`w-full rounded-[14px] px-3.5 py-2.5 flex items-center gap-3 text-left text-sm transition-all active:scale-[0.97] cursor-pointer ${
                        activeTab === 'ficha-avaliacao'
                          ? 'bg-[#F3F5F8] text-[#E05A4F] font-bold'
                          : 'text-[#1E2024] hover:bg-[#F3F5F8] font-medium'
                      }`}
                    >
                      <SigreIcon name="fact_check" size={16} className={`shrink-0 ${activeTab === 'ficha-avaliacao' ? 'text-[#E05A4F]' : 'text-[#6E6E73]'}`} />
                      <span className="leading-snug">Ficha de Avaliação</span>
                    </button>
                  )}

                  {canAccessCadastroDocente && (
                    <button
                      id="tab-cadastro-docente"
                      type="button"
                      {...getPrefetchHandlers('tab-cadastro-docente')}
                      onClick={() => {
                        triggerHaptic('selection');
                        setActiveTab('cadastro-docente');
                      }}
                      className={`w-full rounded-[14px] px-3.5 py-2.5 flex items-center gap-3 text-left text-sm transition-all active:scale-[0.97] cursor-pointer ${
                        activeTab === 'cadastro-docente'
                          ? 'bg-[#F3F5F8] text-[#E05A4F] font-bold'
                          : 'text-[#1E2024] hover:bg-[#F3F5F8] font-medium'
                      }`}
                    >
                      <SigreIcon name="person_add" size={16} className={`shrink-0 ${activeTab === 'cadastro-docente' ? 'text-[#E05A4F]' : 'text-[#6E6E73]'}`} />
                      <span className="leading-snug">Pedido de Vaga</span>
                    </button>
                  )}

                  {canManageQuickRequests && (
                    <div className="pt-2.5 mt-2.5 border-t border-[#E8E8ED]">
                      <p className="text-xs font-semibold text-[#6E6E73] px-3 mb-1.5">
                        Pedidos de utilizadores
                      </p>
                      <button
                        id="tab-servicos-rapidos-pedidos"
                        type="button"
                        {...getPrefetchHandlers('tab-servicos-rapidos')}
                        onClick={() => {
                          triggerHaptic('selection');
                          setActiveTab('pedidos');
                        }}
                        className={`w-full rounded-[14px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left text-sm transition-all active:scale-[0.97] cursor-pointer ${
                          activeTab === 'pedidos'
                            ? 'bg-[#F3F5F8] text-[#E05A4F] font-bold'
                            : 'text-[#1E2024] hover:bg-[#F3F5F8] font-medium'
                        }`}
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <SigreIcon name="bolt" size={16} className={`shrink-0 ${activeTab === 'pedidos' ? 'text-[#E05A4F]' : 'text-[#6E6E73]'}`} />
                          <span className="leading-snug">Serviços Rápidos</span>
                        </span>
                        {quickRequestsCount > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-[#E05A4F] text-white text-[11px] font-bold shrink-0 tabular-nums">
                            {quickRequestsCount}
                          </span>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </aside>
          )}

          {/* RIGHT MAIN PANEL */}
          <div className="flex-1 min-w-0 w-full">
            {/* ============================================================== */}
            {/* SERVICE 1: DECLARAÇÃO DE EFECTIVIDADE                          */}
            {/* ============================================================== */}
            {isAdmin && activeTab === 'form' && (
              <div className="space-y-6 animate-in fade-in duration-150">
                {/* Exemplar Top Title Bar */}
                <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#E8E8ED]">
                  <div className="flex items-center gap-3.5">
                    <div className="w-11 h-11 rounded-full bg-[#F3F5F8] border border-[#E8E8ED] flex items-center justify-center text-[#1E2024] shrink-0">
                      <SigreIcon name="apartment" size={20} />
                    </div>
                    <div>
                      <h1 className="text-xl sm:text-2xl font-bold text-[#1E2024] tracking-tight">
                        Declaração de Efectividade
                      </h1>
                    </div>
                  </div>

                  {isAdminOrDirector ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleClearForm}
                        className="h-10 px-4 rounded-full border border-[#E8E8ED] bg-white hover:bg-[#F3F5F8] text-xs font-semibold text-[#1E2024] flex items-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer"
                      >
                        <SigreIcon name="add" size={14} />
                        <span>Novo Registo</span>
                      </button>
                      <ActionProgressButton
                        variant="primary"
                        size="sm"
                        icon="file_download"
                        actionKey="efectividade-header-pdf"
                        onClick={() => handleDownloadPdf()}
                        className="h-10 px-4 text-xs"
                      >
                        Transferir PDF
                      </ActionProgressButton>
                      <button
                        type="button"
                        onClick={handlePrintDocument}
                        className="h-10 px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1E2024] text-xs font-semibold flex items-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer"
                      >
                        <SigreIcon name="print" size={14} />
                        <span>Imprimir A4</span>
                      </button>
                    </div>
                  ) : (
                    <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#F3F5F8] text-[#1E2024] border border-[#E8E8ED] text-xs font-semibold">
                      <SigreIcon name="verified_user" size={14} className="text-[#E05A4F]" />
                      <span>Envio Directo para a Administração Municipal</span>
                    </div>
                  )}
                </div>

                {/* ========================================================== */}
                {/* BARRA DE OPÇÕES NO TOPO: Base de Dados | Pré-visualização | Formulário */}
                {/* ========================================================== */}
                {cloudSaveError && (
                  <div className="no-print flex items-start justify-between gap-3 rounded-[20px] border border-[#E05A4F]/25 bg-[#FDECEB] px-4 py-3 text-xs sm:text-sm text-[#1E2024]">
                    <div className="flex items-start gap-2.5">
                      <SigreIcon name="warning" size={16} className="text-[#C94237] shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold text-[#1E2024]">Falha na gravação na nuvem</p>
                        <p className="mt-0.5 text-[#1E2024]">{cloudSaveError}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCloudSaveError(null)}
                      className="p-1 rounded-full text-[#C94237] hover:bg-[#E05A4F]/15 transition-all active:scale-[0.97] cursor-pointer"
                      aria-label="Fechar alerta"
                    >
                      <SigreIcon name="close" size={16} />
                    </button>
                  </div>
                )}

                {isAdminOrDirector && (
                  <div className="no-print flex flex-wrap items-center gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 bg-white p-1.5 sm:p-2 rounded-full border border-[#E8E8ED] shadow-[var(--shadow-soft-pill)] w-full sm:w-fit">
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          setEfectividadeSubView('database');
                        }}
                        className={`flex-1 sm:flex-initial justify-center h-10 px-3.5 sm:px-5 rounded-full text-xs sm:text-sm font-semibold flex items-center gap-2 transition-all active:scale-[0.97] cursor-pointer whitespace-nowrap ${
                          efectividadeSubView === 'database'
                            ? 'bg-[#F3F5F8] text-[#1E2024] font-bold shadow-[var(--shadow-soft-pill)]'
                            : 'text-[#6E6E73] hover:text-[#1E2024] hover:bg-[#F3F5F8]'
                        }`}
                      >
                        <SigreIcon name="database" size={16} className="shrink-0" />
                        <span>Base de Dados ({serverTotalCount ?? records.length})</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          setEfectividadeSubView('preview');
                        }}
                        className={`flex-1 sm:flex-initial justify-center h-10 px-3.5 sm:px-5 rounded-full text-xs sm:text-sm font-semibold flex items-center gap-2 transition-all active:scale-[0.97] cursor-pointer whitespace-nowrap ${
                          efectividadeSubView === 'preview'
                            ? 'bg-[#F3F5F8] text-[#1E2024] font-bold shadow-[var(--shadow-soft-pill)]'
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
                          setEfectividadeSubView('form');
                        }}
                        className={`flex-1 sm:flex-initial justify-center h-10 px-3.5 sm:px-5 rounded-full text-xs sm:text-sm font-semibold flex items-center gap-2 transition-all active:scale-[0.97] cursor-pointer whitespace-nowrap ${
                          efectividadeSubView === 'form'
                            ? 'bg-[#F3F5F8] text-[#1E2024] font-bold shadow-[var(--shadow-soft-pill)]'
                            : 'text-[#6E6E73] hover:text-[#1E2024] hover:bg-[#F3F5F8]'
                        }`}
                      >
                        <SigreIcon name="edit" size={16} className="shrink-0" />
                        <span>Formulário</span>
                      </button>
                    </div>

                    <ActionProgressButton
                      variant="secondary"
                      size="sm"
                      icon="sync"
                      isLoading={isSyncingCloud}
                      busyLabel="A sincronizar..."
                      actionKey="efectividade-sync"
                      onClick={() => void handleForceSyncEfectividade()}
                      className="h-10 px-4 text-xs sm:text-sm"
                      title="Limpar cache e sincronizar declarações directamente do servidor na nuvem"
                    >
                      Sincronizar Dados
                    </ActionProgressButton>
                  </div>
                )}

                {/* ========================================================== */}
                {/* OPÇÃO 1: BASE DE DADOS DA DECLARAÇÃO DE EFECTIVIDADE       */}
                {/* ========================================================== */}
                {efectividadeSubView === 'database' && (
                  <section className="no-print bg-white rounded-[28px] p-4 sm:p-6 border border-[#E8E8ED] shadow-[var(--shadow-soft-card)] space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-full bg-[#F3F5F8] flex items-center justify-center text-[#1E2024] shrink-0">
                          <SigreIcon name="database" size={16} />
                        </div>
                        <div className="min-w-0">
                          <h2 className="text-sm sm:text-base font-bold text-[#1E2024] break-words">
                            Base de Dados (Declaração de Efectividade: {serverTotalCount ?? records.length})
                          </h2>
                          <p className="text-xs text-[#6E6E73]">
                            Consulte ou seleccione qualquer funcionário para carregar automaticamente no documento
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                        <div className="relative w-full sm:w-64">
                          <SigreIcon name="search" size={16} className="text-[#6E6E73] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="search"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Pesquisar nome, B.I. ou agente..."
                            className="w-full min-h-[48px] h-12 pl-10 pr-3.5 rounded-full border border-[#E8E8ED] bg-[#FFFFFF] focus:bg-white text-[16px] text-[#1E2024] placeholder:text-[#6E6E73] outline-none focus:border-2 focus:border-[#E05A4F] transition-colors"
                          />
                        </div>

                        <select
                          value={schoolFilter}
                          onChange={(e) => setSchoolFilter(e.target.value)}
                          className="min-h-[48px] h-12 px-3.5 rounded-full border border-[#E8E8ED] bg-[#FFFFFF] focus:bg-white text-[16px] text-[#1E2024] outline-none focus:border-2 focus:border-[#E05A4F] w-full sm:w-auto sm:max-w-[200px] truncate cursor-pointer"
                        >
                          <option value="ALL">Todas as Escolas</option>
                          {uniqueSchools.map((sc) => (
                            <option key={sc} value={sc}>
                              {sc}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('selection');
                            setIsBackupModalOpen(true);
                          }}
                          className="min-h-[48px] h-12 px-3.5 rounded-full border border-[#E8E8ED] bg-white hover:bg-[#F3F5F8] text-xs font-semibold text-[#1E2024] inline-flex items-center gap-1.5 cursor-pointer transition-all active:scale-[0.97]"
                        >
                          <SigreIcon name="inventory_2" size={14} />
                          <span>Cofre de Backups</span>
                        </button>
                      </div>
                    </div>

                    {mobileFilterChipsData.length > 1 && (
                      <div className="md:hidden">
                        <MobileFilterChips
                          chips={mobileFilterChipsData}
                          activeId={yearFilter}
                          onChange={(id) => {
                            triggerHaptic('selection');
                            setYearFilter(id);
                          }}
                        />
                      </div>
                    )}

                    {/* Mobile Compact Cards (< 768px) */}
                    <div className="md:hidden space-y-3">
                      {safeArray(filteredRecords).length === 0 ? (
                        <div className="p-6 text-center text-sm text-[#6E6E73] bg-[#F3F5F8] rounded-[16px] border border-[#E8E8ED]">
                          Nenhum funcionário encontrado com estes filtros.
                        </div>
                      ) : (
                        safeArray(paginatedRecords).map((item) => (
                          <div
                            key={item.id}
                            className={`rounded-[16px] bg-[#FFFFFF] border p-4 space-y-3 ${
                              formData.id === item.id ? 'border-[#E05A4F] ring-1 ring-[#E05A4F]/20' : 'border-[#E8E8ED]'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <h3 className="text-[16px] font-semibold text-[#1E2024] leading-snug break-words">
                                  {item.nome}
                                </h3>
                                <p className="text-xs text-[#6E6E73] mt-0.5 truncate">
                                  {item.funcao || 'Docente'}
                                </p>
                              </div>
                              <span className="shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#F3F5F8] text-[#1E2024]">
                                {item.categoria || 'Efectivo'}
                              </span>
                            </div>

                            <div className="space-y-1 text-xs text-[#1E2024]">
                              <p className="font-mono">
                                Agente <strong className="text-[#1E2024]">{item.agente || '—'}</strong>, B.I. {item.bi || '—'}
                              </p>
                              <p className="line-clamp-2 text-[#6E6E73]">
                                {item.escola || 'Escola não especificada'}
                              </p>
                              <p className="text-[11px] text-[#6E6E73]">
                                Emissão: {item.dataEmissao || item.cadastradoEm || '—'}
                              </p>
                            </div>

                            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#E8E8ED]">
                              <button
                                type="button"
                                onClick={() => {
                                  handleStartEditRecord(item);
                                  setEfectividadeSubView('preview');
                                }}
                                className="min-h-[44px] px-3 rounded-[12px] bg-[#F3F5F8] text-[#1E2024] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer"
                              >
                                <SigreIcon name="visibility" size={16} />
                                <span>Visualizar</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadPdf(item)}
                                className="min-h-[44px] px-3 rounded-[12px] bg-[#E05A4F] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-[var(--shadow-soft-cta)] transition-all active:scale-[0.97] cursor-pointer"
                              >
                                <SigreIcon name="file_download" size={16} />
                                <span>PDF</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleStartEditRecord(item)}
                                className="min-h-[44px] px-3 rounded-[12px] border border-[#E8E8ED] bg-white text-[#1E2024] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer"
                              >
                                <SigreIcon name="edit" size={16} />
                                <span>Editar</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  triggerHaptic('warning');
                                  handleDeleteRecord(item.id, item.nome);
                                }}
                                className="min-h-[44px] px-3 rounded-[12px] border border-[#E05A4F]/30 bg-[#FDECEB] text-[#C94237] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer"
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
                      <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
                        <table className="w-full border-collapse text-xs min-w-[780px]">
                          <thead className="sticky top-0 z-10 bg-[#F3F5F8]">
                            <tr>
                              <th className="text-center px-3 py-2.5 border-b border-[#E8E8ED] font-semibold text-[#6E6E73] w-12">
                                N.º
                              </th>
                              <th className="text-left px-3.5 py-2.5 border-b border-[#E8E8ED] font-semibold text-[#6E6E73]">
                                Nome Completo
                              </th>
                              <th className="text-left px-3.5 py-2.5 border-b border-[#E8E8ED] font-semibold text-[#6E6E73]">
                                B.I.
                              </th>
                              <th className="text-left px-3.5 py-2.5 border-b border-[#E8E8ED] font-semibold text-[#6E6E73]">
                                N.º Agente
                              </th>
                              <th className="text-left px-3.5 py-2.5 border-b border-[#E8E8ED] font-semibold text-[#6E6E73]">
                                Categoria & Escola
                              </th>
                              <th className="text-right px-3.5 py-2.5 border-b border-[#E8E8ED] font-semibold text-[#6E6E73]">
                                Acções
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E8E8ED]">
                            {filteredRecords.length === 0 ? (
                              <tr>
                                <td colSpan={6} className="px-4 py-8 text-center text-[#6E6E73]">
                                  Nenhum funcionário encontrado com estes filtros.
                                </td>
                              </tr>
                            ) : (
                              paginatedRecords.map((item, idx) => (
                                <tr
                                  key={item.id}
                                  className={`hover:bg-[#F3F5F8] transition-colors ${
                                    formData.id === item.id ? 'bg-[#F3F5F8]' : ''
                                  }`}
                                >
                                  <td className="px-3 py-2.5 text-center font-mono text-[#6E6E73] tabular-nums">
                                    {String(recordsPageOffset + idx + 1).padStart(2, '0')}
                                  </td>
                                  <td className="px-3.5 py-2.5 font-bold text-[#1E2024] whitespace-nowrap">
                                    {item.nome}
                                  </td>
                                  <td className="px-3.5 py-2.5 font-mono text-[#1E2024] whitespace-nowrap">
                                    {item.bi}
                                  </td>
                                  <td className="px-3.5 py-2.5 font-mono text-[#1E2024] font-semibold whitespace-nowrap">
                                    {item.agente}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-[#6E6E73] max-w-[260px] truncate">
                                    <span className="font-semibold text-[#1E2024]">
                                      {item.categoria}
                                    </span>{' '}— {item.escola}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                                    <div className="inline-flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          handleStartEditRecord(item);
                                          setEfectividadeSubView('preview');
                                        }}
                                        className="px-3 py-1.5 rounded-full bg-[#F3F5F8] text-[#1E2024] text-[11px] font-semibold hover:bg-[#E8E8ED] cursor-pointer inline-flex items-center gap-1 transition-all active:scale-[0.97]"
                                        title="Ver pré-visualização da declaração"
                                      >
                                        <SigreIcon name="visibility" size={12} />
                                        <span>Ver Documento</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDownloadPdf(item)}
                                        className="px-3 py-1.5 rounded-full bg-[#E05A4F] text-white text-[11px] font-semibold hover:brightness-95 cursor-pointer inline-flex items-center gap-1 transition-all active:scale-[0.97]"
                                        title="Transferir Declaração em PDF (1 Página A4)"
                                      >
                                        <SigreIcon name="file_download" size={12} />
                                        <span>PDF</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleStartEditRecord(item)}
                                        className="p-1.5 rounded-full border border-[#E8E8ED] text-[#1E2024] hover:bg-[#F3F5F8] cursor-pointer transition-all active:scale-[0.97]"
                                        title="Editar no formulário"
                                      >
                                        <SigreIcon name="edit" size={14} />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          triggerHaptic('warning');
                                          handleDeleteRecord(item.id, item.nome);
                                        }}
                                        className="p-1.5 rounded-full border border-[#E05A4F]/25 text-[#C94237] hover:bg-[#FDECEB] cursor-pointer transition-all active:scale-[0.97]"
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
                    {totalRecordPages > 1 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E8E8ED] text-xs text-[#6E6E73]">
                        <span>
                          A mostrar <strong className="text-[#1E2024]">{recordsPageOffset + 1}–{Math.min(recordsPageOffset + RECORDS_PAGE_SIZE, filteredRecords.length)}</strong> de <strong className="text-[#1E2024]">{filteredRecords.length}</strong> registos
                        </span>
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={safeRecordsPage <= 1}
                            onClick={() => {
                              triggerHaptic('selection');
                              setRecordsPage((p) => Math.max(1, p - 1));
                            }}
                            className="min-h-[44px] md:min-h-0 px-3 py-1 rounded-full border border-[#E8E8ED] bg-white text-[#1E2024] font-semibold hover:bg-[#F3F5F8] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-all active:scale-[0.97]"
                          >
                            Anterior
                          </button>
                          <span className="px-2 font-semibold text-[#1E2024] tabular-nums">
                            {safeRecordsPage} / {totalRecordPages}
                          </span>
                          <button
                            type="button"
                            disabled={safeRecordsPage >= totalRecordPages}
                            onClick={() => {
                              triggerHaptic('selection');
                              setRecordsPage((p) => Math.min(totalRecordPages, p + 1));
                            }}
                            className="min-h-[44px] md:min-h-0 px-3 py-1 rounded-full border border-[#E8E8ED] bg-white text-[#1E2024] font-semibold hover:bg-[#F3F5F8] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-all active:scale-[0.97]"
                          >
                            Próxima
                          </button>
                        </div>
                      </div>
                    )}
                  </section>
                )}

                {/* ========================================================== */}
                {/* OPÇÃO 2: PRÉ-VISUALIZAÇÃO DO DOCUMENTO SENDO PREENCHIDO    */}
                {/* ========================================================== */}
                <section
                  id="efectividade-live-preview-panel"
                  className={`${
                    efectividadeSubView === 'preview' ? 'block' : 'hidden print:block'
                  } bg-white rounded-[28px] p-4 sm:p-6 border border-[#E8E8ED] shadow-[var(--shadow-soft-card)] space-y-4 print:border-0 print:p-0 print:shadow-none print:ring-0`}
                >
                  <div className="no-print flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E8E8ED]">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-full bg-[#F3F5F8] flex items-center justify-center text-[#1E2024] shrink-0">
                        <SigreIcon name="description" size={16} />
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                        <h2 className="text-sm sm:text-base font-bold text-[#1E2024]">
                          Pré-visualização A4
                        </h2>
                        <span className="text-xs font-bold text-[#E05A4F] break-words">— {liveEfectividadeRecord.nome}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex items-center bg-[#F3F5F8] p-1 rounded-full border border-[#E8E8ED]">
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('selection');
                            handleInputChange('tratamento', 'Senhor');
                          }}
                          className={`px-3 py-1 rounded-full text-xs font-semibold transition-all active:scale-[0.97] cursor-pointer ${
                            formData.tratamento === 'Senhor'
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
                            handleInputChange('tratamento', 'Senhora');
                          }}
                          className={`px-3 py-1 rounded-full text-xs font-semibold transition-all active:scale-[0.97] cursor-pointer ${
                            formData.tratamento === 'Senhora'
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
                        actionKey="efectividade-preview-pdf"
                        onClick={() => handleDownloadPdf(liveEfectividadeRecord)}
                        className="hidden md:inline-flex h-9 px-3.5 text-xs"
                      >
                        Transferir PDF
                      </ActionProgressButton>

                      <button
                        type="button"
                        onClick={handlePrintDocument}
                        className="hidden md:inline-flex h-9 px-3.5 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1E2024] text-xs font-semibold items-center gap-1.5 cursor-pointer transition-all active:scale-[0.97]"
                      >
                        <SigreIcon name="print" size={14} />
                        <span>Imprimir A4</span>
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto bg-[#F3F5F8] p-2.5 sm:p-6 rounded-[20px] border border-[#E8E8ED] print:overflow-visible print:bg-white print:p-0 print:border-0">
                    {renderOfficialEfectividadeSheet(liveEfectividadeRecord, manualTratamento)}
                  </div>

                  <div className={`md:hidden no-print sticky bottom-3 z-20 pt-1 ${isKeyboardOpen ? 'hidden' : ''}`}>
                    <div className="bg-white/95 backdrop-blur-xs rounded-[18px] p-2 border border-[#E8E8ED] shadow-[var(--shadow-soft-pill)]">
                      <NativeActionButtons direction="row">
                        <NativeActionButton
                          variant="primary"
                          fullWidth
                          icon={<SigreIcon name="file_download" size={16} />}
                          onClick={() => handleDownloadPdf(liveEfectividadeRecord)}
                        >
                          Transferir PDF
                        </NativeActionButton>
                        <NativeActionButton
                          variant="outlined"
                          fullWidth
                          icon={<SigreIcon name="print" size={16} />}
                          onClick={handlePrintDocument}
                        >
                          Imprimir A4
                        </NativeActionButton>
                      </NativeActionButtons>
                    </div>
                  </div>
                </section>

                {/* ========================================================== */}
                {/* OPÇÃO 3: FORMULÁRIO NO ESTILO DO EXEMPLAR                   */}
                {/* ========================================================== */}
                {efectividadeSubView === 'form' && (
                  <div className="no-print bg-white rounded-[28px] p-4 sm:p-6 md:p-8 border border-[#E8E8ED] shadow-[var(--shadow-soft-card)] space-y-6 sm:space-y-7">
                  {/* Real-Time Duplicate Warning Alert */}
                  {currentDuplicate && currentDuplicate.duplicateRecord && (
                    <div
                      role="alert"
                      className="bg-[#F3F5F8] border border-[#E8E8ED] rounded-[20px] p-4 flex items-start gap-3.5 text-[#1E2024]"
                    >
                      <SigreIcon name="warning" size={20} className="text-[#E05A4F] shrink-0 mt-0.5" />
                      <div className="space-y-1.5 flex-1">
                        <p className="text-xs sm:text-sm font-bold text-[#1E2024]">
                          Registo Existente na Base de Dados
                        </p>
                        <p className="text-xs text-[#1E2024] leading-relaxed">
                          Já existe um funcionário registado{' '}
                          <strong>
                            {currentDuplicate.reason === 'bi'
                              ? `com o B.I. n.º "${currentDuplicate.duplicateRecord.bi}"`
                              : `com o N.º de Agente "${currentDuplicate.duplicateRecord.agente}"`}
                          </strong>
                          : <span className="font-bold">{currentDuplicate.duplicateRecord.nome}</span> (
                          {currentDuplicate.duplicateRecord.escola}).
                        </p>
                        <div className="pt-1 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => handleStartEditRecord(currentDuplicate.duplicateRecord!)}
                            className="text-xs font-semibold text-white bg-[#E05A4F] hover:brightness-95 px-4 py-1.5 rounded-full shadow-[var(--shadow-soft-cta)] transition-all active:scale-[0.97] cursor-pointer"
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
                        Modo de edição activo
                      </span>
                    </div>
                  )}

                  <form onSubmit={handleSubmitForm} className="space-y-7">
                    {/* 1. Identificação pessoal */}
                    <div className="space-y-5">
                      <div className="flex items-center gap-3">
                        <h3 className="text-[13px] font-bold text-[#1E2024] whitespace-nowrap">
                          Identificação pessoal e filiação
                        </h3>
                        <div className="h-px bg-[#E8E8ED] flex-1" />
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5">
                        <div>
                          <label
                            htmlFor="field-nome"
                            className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                          >
                            Nome completo
                          </label>
                          <input
                            id="field-nome"
                            type="text"
                            value={formData.nome}
                            onChange={(e) => handleInputChange('nome', e.target.value)}
                            placeholder="Ex.: João Baptista Manuel"
                            className={pillInputClass(Boolean(formErrors.nome))}
                          />
                          {formErrors.nome && (
                            <p className="text-[#E05A4F] text-xs mt-1 font-medium">
                              {formErrors.nome}
                            </p>
                          )}
                        </div>

                        <div>
                          <label
                            htmlFor="field-tratamento"
                            className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                          >
                            Género / Tratamento oficial
                          </label>
                          <select
                            id="field-tratamento"
                            value={formData.tratamento}
                            onChange={(e) => handleInputChange('tratamento', e.target.value as any)}
                            className={pillInputClass(Boolean(formErrors.tratamento))}
                          >
                            <option value="Senhor">Masculino — o Senhor</option>
                            <option value="Senhora">Feminino — a Senhora</option>
                          </select>
                        </div>

                        <div>
                          <label
                            htmlFor="field-pai"
                            className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                          >
                            Nome do pai
                          </label>
                          <input
                            id="field-pai"
                            type="text"
                            value={formData.pai}
                            onChange={(e) => handleInputChange('pai', e.target.value)}
                            placeholder="Nome completo do pai"
                            className={pillInputClass(Boolean(formErrors.pai))}
                          />
                          {formErrors.pai && (
                            <p className="text-[#E05A4F] text-xs mt-1 font-medium">
                              {formErrors.pai}
                            </p>
                          )}
                        </div>

                        <div>
                          <label
                            htmlFor="field-mae"
                            className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                          >
                            Nome da mãe
                          </label>
                          <input
                            id="field-mae"
                            type="text"
                            value={formData.mae}
                            onChange={(e) => handleInputChange('mae', e.target.value)}
                            placeholder="Nome completo da mãe"
                            className={pillInputClass(Boolean(formErrors.mae))}
                          />
                          {formErrors.mae && (
                            <p className="text-[#E05A4F] text-xs mt-1 font-medium">
                              {formErrors.mae}
                            </p>
                          )}
                        </div>

                        <div>
                          <label
                            htmlFor="field-nascimento"
                            className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                          >
                            Data de nascimento
                          </label>
                          <SigreDatePicker
                            id="field-nascimento"
                            value={formData.nascimento}
                            onChange={(val) => handleInputChange('nascimento', val)}
                            aria-label="Data de nascimento"
                          />
                          {formErrors.nascimento && (
                            <p className="text-[#E05A4F] text-xs mt-1 font-medium">
                              {formErrors.nascimento}
                            </p>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label
                              htmlFor="field-naturalidade"
                              className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                            >
                              Naturalidade
                            </label>
                            <input
                              id="field-naturalidade"
                              type="text"
                              value={formData.naturalidade}
                              onChange={(e) => handleInputChange('naturalidade', e.target.value)}
                              placeholder="Ex.: Quêssua"
                              className={pillInputClass(Boolean(formErrors.naturalidade))}
                            />
                            {formErrors.naturalidade && (
                              <p className="text-[#E05A4F] text-xs mt-1 font-medium">
                                {formErrors.naturalidade}
                              </p>
                            )}
                          </div>

                          <div>
                            <label
                              htmlFor="field-provNat"
                              className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                            >
                              Província
                            </label>
                            <SigreLocationSelect
                              id="field-provNat"
                              kind="provincia"
                              value={formData.provNat}
                              invalid={Boolean(formErrors.provNat)}
                              onChange={(val) => handleInputChange('provNat', normalizeProvinceName(val))}
                              aria-label="Província de naturalidade"
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* 2. Bilhete de Identidade e Enquadramento */}
                    <div className="space-y-5">
                      <div className="flex items-center gap-3">
                        <h3 className="text-[13px] font-bold text-[#1E2024] whitespace-nowrap">
                          Bilhete de Identidade e enquadramento profissional
                        </h3>
                        <div className="h-px bg-[#E8E8ED] flex-1" />
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5">
                        <div>
                          <label
                            htmlFor="field-bi"
                            className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                          >
                            Bilhete de Identidade n.º
                          </label>
                          <input
                            id="field-bi"
                            type="text"
                            value={formData.bi}
                            onChange={(e) =>
                              handleInputChange('bi', e.target.value.toUpperCase())
                            }
                            placeholder="Ex.: 005417082ME010"
                            maxLength={14}
                            className={`${pillInputClass(Boolean(formErrors.bi))} font-mono uppercase`}
                          />
                          {formErrors.bi && (
                            <p className="text-[#E05A4F] text-xs mt-1 font-medium">
                              {formErrors.bi}
                            </p>
                          )}
                        </div>

                        <div>
                          <label
                            htmlFor="field-biEmissao"
                            className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                          >
                            Data de emissão do B.I.
                          </label>
                          <SigreDatePicker
                            id="field-biEmissao"
                            value={formData.biEmissao}
                            onChange={(val) => handleInputChange('biEmissao', val)}
                            aria-label="Data de emissão do B.I."
                          />
                          {formErrors.biEmissao && (
                            <p className="text-[#E05A4F] text-xs mt-1 font-medium">
                              {formErrors.biEmissao}
                            </p>
                          )}
                        </div>

                        <div>
                          <label
                            htmlFor="field-agente"
                            className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                          >
                            Número de Agente
                          </label>
                          <input
                            id="field-agente"
                            type="text"
                            value={formData.agente}
                            onChange={(e) => handleInputChange('agente', e.target.value)}
                            placeholder="Ex.: 54170829"
                            className={`${pillInputClass(Boolean(formErrors.agente))} font-mono`}
                          />
                          {formErrors.agente && (
                            <p className="text-[#E05A4F] text-xs mt-1 font-medium">
                              {formErrors.agente}
                            </p>
                          )}
                        </div>

                        <div>
                          <label
                            htmlFor="field-funcao"
                            className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                          >
                            Funções exercidas
                          </label>
                          <input
                            id="field-funcao"
                            type="text"
                            value={formData.funcao}
                            onChange={(e) => handleInputChange('funcao', e.target.value)}
                            placeholder="Ex.: Docente"
                            className={pillInputClass(Boolean(formErrors.funcao))}
                          />
                          {formErrors.funcao && (
                            <p className="text-[#E05A4F] text-xs mt-1 font-medium">
                              {formErrors.funcao}
                            </p>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label
                              htmlFor="field-categoria"
                              className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                            >
                              Categoria profissional
                            </label>
                            <input
                              id="field-categoria"
                              type="text"
                              value={formData.categoria}
                              onChange={(e) => handleInputChange('categoria', e.target.value)}
                              placeholder="Ex.: P.E.P.E.S."
                              className={pillInputClass(Boolean(formErrors.categoria))}
                            />
                            {formErrors.categoria && (
                              <p className="text-[#E05A4F] text-xs mt-1 font-medium">
                                {formErrors.categoria}
                              </p>
                            )}
                          </div>

                          <div>
                            <label
                              htmlFor="field-grau"
                              className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                            >
                              Grau
                            </label>
                            <input
                              id="field-grau"
                              type="text"
                              value={formData.grau}
                              onChange={(e) => handleInputChange('grau', e.target.value)}
                              placeholder="Ex.: 11.º Grau"
                              className={pillInputClass(Boolean(formErrors.grau))}
                            />
                            {formErrors.grau && (
                              <p className="text-[#E05A4F] text-xs mt-1 font-medium">
                                {formErrors.grau}
                              </p>
                            )}
                          </div>
                        </div>

                        <div>
                          <label className="block text-[13px] font-semibold text-[#1E2024] mb-1.5">
                            Sector e Município de colocação
                          </label>
                          <div className="w-full min-h-[50px] md:min-h-0 md:h-11 px-4 rounded-[12px] md:rounded-[14px] bg-[#F3F5F8] border border-[#E8E8ED] text-[15px] md:text-sm text-[#1E2024] font-medium flex items-center">
                            Sector da {formData.sector || 'Educação'} — Município do{' '}
                            {formData.municipio || 'Quêssua'}
                          </div>
                        </div>

                        <div className="md:col-span-2">
                          <label
                            htmlFor="field-escola"
                            className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                          >
                            Escola ou Complexo Escolar de colocação
                          </label>

                          <div className="relative" ref={schoolDropdownRef}>
                            <div className="relative flex items-center">
                              <input
                                id="field-escola"
                                type="text"
                                autoComplete="off"
                                value={formData.escola}
                                onChange={(e) => {
                                  handleInputChange('escola', e.target.value);
                                  setShowSchoolSuggestions(true);
                                }}
                                onFocus={() => setShowSchoolSuggestions(true)}
                                placeholder="Escreva o nome da escola ou seleccione das sugestões..."
                                className={`${pillInputClass(Boolean(formErrors.escola))} pr-20`}
                              />
                              <div className="absolute right-2.5 flex items-center gap-1">
                                {formData.escola && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      triggerHaptic('selection');
                                      handleInputChange('escola', '');
                                      setShowSchoolSuggestions(true);
                                    }}
                                    className="p-1 rounded-full text-[#6E6E73] hover:text-[#1E2024] hover:bg-[#E8E8ED] transition-all active:scale-[0.97] cursor-pointer"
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
                                  className="p-1.5 rounded-full text-[#6E6E73] hover:text-[#1E2024] hover:bg-[#E8E8ED] transition-all active:scale-[0.97] cursor-pointer"
                                  title="Ver escolas registadas"
                                  aria-label="Ver lista de escolas registadas"
                                >
                                  <SigreIcon
                                    name="expand_more"
                                    size={16}
                                    className={`transition-transform duration-200 ${
                                      showSchoolSuggestions ? 'rotate-180' : ''
                                    }`}
                                  />
                                </button>
                              </div>
                            </div>

                            {/* Dropdown com sugestões dinâmicas de escolas já registadas */}
                            {showSchoolSuggestions && (
                              <div className="absolute left-0 right-0 top-full mt-1.5 bg-white rounded-[20px] shadow-[var(--shadow-soft-modal)] border border-[#E8E8ED] z-50 max-h-64 overflow-y-auto p-1.5 animate-in fade-in zoom-in-95 duration-150">
                                <div className="px-3 py-1.5 text-[11px] font-semibold text-[#6E6E73] flex items-center justify-between border-b border-[#E8E8ED] mb-1">
                                  <span>Sugestões de Escolas ({schoolSuggestions.length})</span>
                                  {formData.escola.trim() && !isExactRegisteredSchool && (
                                    <span className="text-[#E05A4F] font-semibold">
                                      Escola nova/personalizada
                                    </span>
                                  )}
                                </div>

                                {/* Banner caso a pessoa tenha escrito uma escola não registada */}
                                {formData.escola.trim() && !isExactRegisteredSchool && (
                                  <div className="p-2.5 mb-1.5 bg-[#F3F5F8] rounded-[16px] border border-[#E8E8ED] text-xs flex items-center justify-between gap-2">
                                    <div className="min-w-0">
                                      <div className="font-bold text-[#1E2024] flex items-center gap-1.5 truncate">
                                        <SigreIcon name="school" size={14} className="text-[#E05A4F] shrink-0" />
                                        <span className="truncate">Usar «{formData.escola}»</span>
                                      </div>
                                      <p className="text-[11px] text-[#6E6E73] truncate">
                                        Esta escola não estava na lista e será registada no documento.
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
                                      O nome que escreveu será utilizado directamente na emissão da declaração.
                                    </div>
                                  </div>
                                ) : (
                                  <div className="space-y-0.5">
                                    {schoolSuggestions.map((schoolName) => {
                                      const isSelected =
                                        formData.escola.trim().toLowerCase() === schoolName.toLowerCase();
                                      const isNewRequested =
                                        schoolName.includes('314') ||
                                        schoolName.toLowerCase().includes('técnico agrário') ||
                                        schoolName.includes('27009');
                                      return (
                                        <button
                                          key={schoolName}
                                          type="button"
                                          onClick={() => {
                                            triggerHaptic('selection');
                                            handleInputChange('escola', schoolName);
                                            setShowSchoolSuggestions(false);
                                          }}
                                          className={`w-full text-left px-3 py-2 rounded-[14px] text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                            isSelected
                                              ? 'bg-[#E05A4F] text-white font-semibold'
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
                                          <div className="flex items-center gap-1.5 shrink-0">
                                            {isNewRequested && (
                                              <span
                                                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                                                  isSelected
                                                    ? 'bg-white/20 text-white'
                                                    : 'bg-[#F3F5F8] text-[#1E2024]'
                                                }`}
                                              >
                                                Nova Opção
                                              </span>
                                            )}
                                            {isSelected && (
                                              <SigreIcon name="check" size={14} className="text-white shrink-0" />
                                            )}
                                          </div>
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Dica contextual sobre a escola digitada */}
                          {(isExactRegisteredSchool || formData.escola.trim()) && (
                            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              {isExactRegisteredSchool ? (
                                <span className="text-[#1E2024] font-medium inline-flex items-center gap-1">
                                  <SigreIcon name="check" size={14} className="text-[#E05A4F]" />
                                  Escola oficial registada no Município de Quêssua
                                </span>
                              ) : (
                                <span className="text-[#1E2024] font-medium inline-flex items-center gap-1">
                                  <SigreIcon name="school" size={14} className="text-[#6E6E73]" />
                                  Escola personalizada
                                </span>
                              )}
                              <span className="text-[#6E6E73]">
                                {allAvailableSchools.length} opções
                              </span>
                            </div>
                          )}

                          {formErrors.escola && (
                            <p className="text-[#E05A4F] text-xs mt-1 font-medium">
                              {formErrors.escola}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* 3. Finalidade e Entidade Emissora */}
                    <div className="space-y-5">
                      <div className="flex items-center gap-3">
                        <h3 className="text-[13px] font-bold text-[#1E2024] whitespace-nowrap">
                          Finalidade da declaração e homologação
                        </h3>
                        <div className="h-px bg-[#E8E8ED] flex-1" />
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5">
                        <div className="md:col-span-2">
                          <label
                            htmlFor="field-finalidade"
                            className="block text-[13px] font-semibold text-[#1E2024] mb-1.5"
                          >
                            Finalidade da declaração
                          </label>
                          <input
                            id="field-finalidade"
                            type="text"
                            value={formData.finalidade}
                            onChange={(e) => handleInputChange('finalidade', e.target.value)}
                            placeholder="Ex.: Instrução do processo de candidatura ao Concurso Público..."
                            className={pillInputClass(Boolean(formErrors.finalidade))}
                          />
                          <ServicePurposeSelector
                            serviceType="DECLARACAO_EFECTIVIDADE"
                            value={formData.finalidade}
                            onSelect={(text) => handleInputChange('finalidade', text)}
                          />
                          {formErrors.finalidade && (
                            <p className="text-[#E05A4F] text-xs mt-1 font-medium">
                              {formErrors.finalidade}
                            </p>
                          )}
                        </div>

                        <div>
                          <label className="block text-[13px] font-semibold text-[#1E2024] mb-1.5">
                            Director Municipal / Responsável pela Assinatura
                          </label>
                          <input
                            type="text"
                            value={formData.director}
                            onChange={(e) => handleInputChange('director', e.target.value)}
                            placeholder="Belízio Miguel dos Santos António"
                            className={pillInputClass(false)}
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-[13px] font-semibold text-[#1E2024] mb-1.5">
                              Local de emissão
                            </label>
                            <input
                              type="text"
                              value={formData.local}
                              onChange={(e) => handleInputChange('local', e.target.value)}
                              placeholder="Quêssua"
                              className={pillInputClass(false)}
                            />
                          </div>

                          <div>
                            <label className="block text-[13px] font-semibold text-[#1E2024] mb-1.5">
                              Data de emissão
                            </label>
                            <SigreDatePicker
                              value={formData.dataEmissao}
                              onChange={(val) => handleInputChange('dataEmissao', val)}
                              aria-label="Data de emissão"
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Submit Action Buttons */}
                    <div className="pt-4 border-t border-[#E8E8ED] flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-3">
                        <button
                          type="submit"
                          disabled={isSavingRecord}
                          className="h-11 px-7 rounded-full bg-[#E05A4F] hover:brightness-95 disabled:opacity-60 text-white font-semibold text-sm shadow-[var(--shadow-soft-cta)] transition-all active:scale-[0.97] cursor-pointer flex items-center gap-2"
                        >
                          {isSavingRecord ? (
                            <SigreIcon name="sync" spinning size={16} />
                          ) : (
                            <SigreIcon name="check" size={16} />
                          )}
                          <span>
                            {isSavingRecord
                              ? 'A gravar na nuvem...'
                              : !isAdminOrDirector
                              ? 'Enviar Requerimento à Administração Municipal'
                              : formData.id
                              ? 'Guardar alterações no registo'
                              : 'Guardar na Base de Dados & Gerar Declaração'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={handleClearForm}
                          className="h-11 px-5 rounded-full bg-white hover:bg-[#F3F5F8] text-[#1E2024] font-semibold text-sm border border-[#E8E8ED] transition-all active:scale-[0.97] cursor-pointer flex items-center gap-2"
                        >
                          <SigreIcon name="restart_alt" size={16} className="text-[#6E6E73]" />
                          <span>Limpar campos</span>
                        </button>
                      </div>
                    </div>
                  </form>
                  </div>
                )}
              </div>
            )}

            {/* ============================================================== */}
            {/* SERVICE 2: DECLARAÇÃO DE SERVIÇO (CONTA & SALÁRIO)             */}
            {/* ============================================================== */}
            {canManageHrDocs && activeTab === 'declaracao-servico' && (
              <Suspense fallback={<TabSectionFallback />}>
                <DeclaracaoServicoSection
                  isLoggedIn={isLoggedIn}
                  currentUser={currentUser}
                />
              </Suspense>
            )}

            {/* ============================================================== */}
            {/* SERVICE 3: GUIA DE FÉRIAS (CADASTRO DE PESSOAL)                */}
            {/* ============================================================== */}
            {canManageHrDocs && activeTab === 'guia-ferias' && (
              <Suspense fallback={<TabSectionFallback />}>
                <GuiaFeriasSection
                  isLoggedIn={isLoggedIn}
                  currentUser={currentUser}
                />
              </Suspense>
            )}

            {/* ============================================================== */}
            {/* SERVICE 4: GUIA DE COLOCAÇÃO (CADASTRO DE PESSOAL)             */}
            {/* ============================================================== */}
            {canManageHrDocs && activeTab === 'guia-colocacao' && (
              <Suspense fallback={<TabSectionFallback />}>
                <GuiaColocacaoSection
                  isLoggedIn={isLoggedIn}
                  currentUser={currentUser}
                />
              </Suspense>
            )}

            {/* ============================================================== */}
            {/* SERVICE 5: FICHA DE AVALIAÇÃO DE DESEMPENHO DOCENTE            */}
            {/* ============================================================== */}
            {canAccessFichaAvaliacao && activeTab === 'ficha-avaliacao' && (
              <Suspense fallback={<TabSectionFallback />}>
                <FichaAvaliacaoSection
                  isLoggedIn={isLoggedIn}
                  currentUser={currentUser}
                />
              </Suspense>
            )}

            {/* ============================================================== */}
            {/* SERVICE 6: CADASTRO DOCENTE (PEDIDO DE VAGA — QUÊSSUA)         */}
            {/* ============================================================== */}
            {canAccessCadastroDocente && activeTab === 'cadastro-docente' && (
              <Suspense fallback={<TabSectionFallback />}>
                <CadastroDocenteVagaSection
                  isLoggedIn={isLoggedIn}
                  currentUser={currentUser}
                />
              </Suspense>
            )}

            {/* ============================================================== */}
            {/* TAB: BASE DE DADOS COMPLETA (GESTÃO & BACKUPS)                 */}
            {/* ============================================================== */}
            {canManageHrDocs && activeTab === 'database' && (
              <div className="space-y-6 animate-in fade-in duration-150">
                <div className="bg-white rounded-[28px] border border-[#E8E8ED] shadow-[var(--shadow-soft-card)] p-6 sm:p-8 space-y-5">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5">
                      <div className="w-11 h-11 rounded-full bg-[#F3F5F8] flex items-center justify-center text-[#1E2024] shrink-0">
                        <SigreIcon name="group" size={20} />
                      </div>
                      <div>
                        <h1 className="text-xl sm:text-2xl font-bold text-[#1E2024] tracking-tight">
                          Utilizadores e Funcionários Registados
                        </h1>
                        <p className="text-xs sm:text-sm text-[#6E6E73]">
                          Controlo centralizado anti-duplicação de pessoal docente e administrativo
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          setIsBackupModalOpen(true);
                        }}
                        className="h-10 px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1E2024] text-xs font-semibold flex items-center gap-2 cursor-pointer transition-all active:scale-[0.97]"
                      >
                        <SigreIcon name="inventory_2" size={16} className="text-[#6E6E73]" />
                        <span>Cofre de Backups & Restaurar</span>
                      </button>

                      {isSuperAdmin && records.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('warning');
                            handleClearDatabase();
                          }}
                          className="h-10 px-4 rounded-full bg-[#FDECEB] hover:bg-[#E05A4F]/15 text-[#C94237] text-xs font-semibold flex items-center gap-2 border border-[#E05A4F]/25 cursor-pointer transition-all active:scale-[0.97]"
                        >
                          <SigreIcon name="delete" size={16} className="text-[#C94237]" />
                          <span>Esvaziar Base</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          setFormData(getInitialFormState(currentUser));
                          setActiveTab('form');
                        }}
                        className="h-10 px-4 rounded-full border border-[#E8E8ED] bg-white hover:bg-[#F3F5F8] text-[#1E2024] text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all active:scale-[0.97]"
                      >
                        <SigreIcon name="add" size={16} />
                        <span>Novo Registo</span>
                      </button>
                    </div>
                  </div>

                  {/* Filters & Search */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                    <div className="sm:col-span-2 relative">
                      <SigreIcon name="search" size={16} className="text-[#6E6E73] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Pesquisar por nome, B.I., número de agente ou categoria..."
                        className="w-full min-h-[48px] md:min-h-0 h-auto md:h-11 pl-10 pr-4 rounded-full border border-[#E8E8ED] bg-[#FFFFFF] focus:bg-white text-[16px] text-[#1E2024] placeholder:text-[#6E6E73] outline-none focus:border-2 focus:border-[#E05A4F] transition-colors"
                      />
                    </div>

                    <div>
                      <select
                        value={schoolFilter}
                        onChange={(e) => setSchoolFilter(e.target.value)}
                        className="w-full min-h-[48px] md:min-h-0 h-auto md:h-11 px-4 rounded-full border border-[#E8E8ED] bg-[#FFFFFF] focus:bg-white text-[16px] text-[#1E2024] outline-none focus:border-2 focus:border-[#E05A4F] cursor-pointer"
                      >
                        <option value="ALL">Todas as Escolas</option>
                        {uniqueSchools.map((sc) => (
                          <option key={sc} value={sc}>
                            {sc}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {mobileFilterChipsData.length > 1 && (
                    <div className="md:hidden">
                      <MobileFilterChips
                        chips={mobileFilterChipsData}
                        activeId={yearFilter}
                        onChange={(id) => {
                          triggerHaptic('selection');
                          setYearFilter(id);
                        }}
                      />
                    </div>
                  )}
                </div>

                {/* Table & Mobile Cards */}
                <div className="bg-white rounded-[28px] border border-[#E8E8ED] shadow-[var(--shadow-soft-card)] overflow-hidden">
                  <div className="p-4 sm:p-5 bg-[#F3F5F8] border-b border-[#E8E8ED] flex flex-wrap items-center justify-between gap-2 text-xs text-[#6E6E73] font-semibold">
                    <span>
                      Total de Registos Encontrados: <strong className="text-[#1E2024]">{filteredRecords.length}</strong>
                    </span>
                    <span className="text-[11px] text-[#6E6E73]">
                      Prevenção activa de B.I. e Agente duplicados
                    </span>
                  </div>

                  {filteredRecords.length === 0 ? (
                    <div className="p-12 text-center text-[#6E6E73] space-y-3">
                      <SigreIcon name="group" size={40} className="text-[#6E6E73]/50 mx-auto" />
                      <p className="text-sm font-semibold text-[#1E2024]">
                        Nenhum funcionário encontrado com estes filtros.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          setSearchQuery('');
                          setSchoolFilter('ALL');
                          setYearFilter('ALL');
                        }}
                        className="min-h-[44px] px-4 text-xs text-[#E05A4F] hover:underline font-semibold cursor-pointer"
                      >
                        Limpar filtros
                      </button>
                    </div>
                  ) : (
                    <>
                      {/* Mobile Native Cards (< 768px) */}
                      <div className="md:hidden p-4 space-y-3">
                        {safeArray(paginatedRecords).map((item) => (
                          <div
                            key={item.id}
                            className="rounded-[16px] bg-[#FFFFFF] border border-[#E8E8ED] p-4 space-y-3"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <h3 className="text-[16px] font-semibold text-[#1E2024] leading-snug break-words">
                                  {item.nome}
                                </h3>
                                <p className="text-xs text-[#6E6E73] mt-0.5 truncate">
                                  {item.funcao}, {item.grau}
                                </p>
                              </div>
                              <span className="shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#F3F5F8] text-[#1E2024]">
                                {item.categoria}
                              </span>
                            </div>

                            <div className="space-y-1 text-xs text-[#1E2024]">
                              <p className="font-mono">
                                Agente <strong className="text-[#1E2024]">{item.agente}</strong>, B.I. {item.bi}
                              </p>
                              <p className="line-clamp-2 text-[#6E6E73]">{item.escola}</p>
                              <p className="text-[11px] text-[#6E6E73]">Registado em {item.cadastradoEm}</p>
                            </div>

                            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#E8E8ED]">
                              <button
                                type="button"
                                onClick={() => {
                                  triggerHaptic('selection');
                                  handleOpenViewFicha(item);
                                }}
                                className="min-h-[44px] px-3 rounded-[12px] bg-[#F3F5F8] text-[#1E2024] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer"
                              >
                                <SigreIcon name="visibility" size={16} />
                                <span>Ficha</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadPdf(item)}
                                className="min-h-[44px] px-3 rounded-[12px] bg-[#E05A4F] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-[var(--shadow-soft-cta)] transition-all active:scale-[0.97] cursor-pointer"
                              >
                                <SigreIcon name="file_download" size={16} />
                                <span>PDF</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleStartEditRecord(item)}
                                className="min-h-[44px] px-3 rounded-[12px] border border-[#E8E8ED] bg-white text-[#1E2024] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer"
                              >
                                <SigreIcon name="edit" size={16} />
                                <span>Editar</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  triggerHaptic('warning');
                                  handleDeleteRecord(item.id, item.nome);
                                }}
                                className="min-h-[44px] px-3 rounded-[12px] border border-[#E05A4F]/30 bg-[#FDECEB] text-[#C94237] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer"
                              >
                                <SigreIcon name="delete" size={16} />
                                <span>Eliminar</span>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* Desktop Table (>= 768px) */}
                      <SoftTableShell className="hidden md:block rounded-none border-0 shadow-none">
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="bg-[#F3F5F8] text-[#6E6E73] font-semibold border-b border-[#E8E8ED]">
                                <th className="py-3 px-4 w-12 text-center">N.º</th>
                                <th className="py-3 px-4">Nome Completo</th>
                                <th className="py-3 px-3">B.I.</th>
                                <th className="py-3 px-3">N.º Agente</th>
                                <th className="py-3 px-3">Categoria & Grau</th>
                                <th className="py-3 px-4">Escola / Estabelecimento</th>
                                <th className="py-3 px-3">Data Registo</th>
                                <th className="py-3 px-4 text-center">Acções</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E8E8ED]">
                              {paginatedRecords.map((item, index) => (
                                <tr key={item.id} className="hover:bg-[#F3F5F8] transition-colors">
                                  <td className="py-3 px-4 text-center font-bold text-[#6E6E73] tabular-nums">
                                    {String(recordsPageOffset + index + 1).padStart(2, '0')}
                                  </td>
                                  <td className="py-3 px-4">
                                    <div className="font-bold text-[#1E2024] text-sm">{item.nome}</div>
                                    <div className="text-[11px] text-[#6E6E73]">{item.funcao}</div>
                                  </td>
                                  <td className="py-3 px-3 font-mono font-semibold text-[#1E2024]">
                                    {item.bi}
                                  </td>
                                  <td className="py-3 px-3 font-bold text-[#1E2024] font-mono">
                                    {item.agente}
                                  </td>
                                  <td className="py-3 px-3">
                                    <span className="font-semibold text-[#1E2024]">
                                      {item.categoria}
                                    </span>
                                    <div className="text-[11px] text-[#6E6E73]">{item.grau}</div>
                                  </td>
                                  <td className="py-3 px-4 text-[#1E2024] font-medium">
                                    {item.escola}
                                  </td>
                                  <td className="py-3 px-3 text-[#6E6E73] text-[11px]">
                                    {item.cadastradoEm}
                                  </td>
                                  <td className="py-3 px-4 text-center">
                                    <div className="inline-flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          triggerHaptic('selection');
                                          handleOpenViewFicha(item);
                                        }}
                                        className="px-2.5 py-1 rounded-full border border-[#E8E8ED] text-[#1E2024] hover:bg-[#F3F5F8] text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-all active:scale-[0.97]"
                                      >
                                        <SigreIcon name="visibility" size={14} />
                                        <span>Ficha</span>
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() => handleDownloadPdf(item)}
                                        className="inline-flex items-center gap-1 bg-[#E05A4F] hover:brightness-95 text-white text-[11px] font-semibold py-1 px-2.5 rounded-full cursor-pointer transition-all active:scale-[0.97]"
                                      >
                                        <SigreIcon name="file_download" size={14} />
                                        <span>PDF</span>
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() => handleStartEditRecord(item)}
                                        className="p-1.5 rounded-full border border-[#E8E8ED] text-[#1E2024] hover:bg-[#F3F5F8] cursor-pointer transition-all active:scale-[0.97]"
                                        title="Editar dados"
                                      >
                                        <SigreIcon name="edit" size={14} />
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() => {
                                          triggerHaptic('warning');
                                          handleDeleteRecord(item.id, item.nome);
                                        }}
                                        className="p-1.5 rounded-full bg-[#FDECEB] hover:bg-[#E05A4F]/15 text-[#C94237] cursor-pointer transition-all active:scale-[0.97]"
                                        title="Eliminar registo"
                                      >
                                        <SigreIcon name="delete" size={14} />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </SoftTableShell>

                      {totalRecordPages > 1 && (
                        <div className="px-4 py-3 bg-[#F3F5F8] border-t border-[#E8E8ED] flex flex-wrap items-center justify-between gap-2 text-xs text-[#6E6E73]">
                          <span>
                            A mostrar <strong className="text-[#1E2024]">{recordsPageOffset + 1}–{Math.min(recordsPageOffset + RECORDS_PAGE_SIZE, filteredRecords.length)}</strong> de <strong className="text-[#1E2024]">{filteredRecords.length}</strong> registos
                          </span>
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={safeRecordsPage <= 1}
                              onClick={() => {
                                triggerHaptic('selection');
                                setRecordsPage((p) => Math.max(1, p - 1));
                              }}
                              className="min-h-[44px] md:min-h-0 px-3 py-1 rounded-full border border-[#E8E8ED] bg-white text-[#1E2024] font-semibold hover:bg-[#F3F5F8] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-all active:scale-[0.97]"
                            >
                              Anterior
                            </button>
                            <span className="px-2 font-semibold text-[#1E2024] tabular-nums">
                              {safeRecordsPage} / {totalRecordPages}
                            </span>
                            <button
                              type="button"
                              disabled={safeRecordsPage >= totalRecordPages}
                              onClick={() => {
                                triggerHaptic('selection');
                                setRecordsPage((p) => Math.min(totalRecordPages, p + 1));
                              }}
                              className="min-h-[44px] md:min-h-0 px-3 py-1 rounded-full border border-[#E8E8ED] bg-white text-[#1E2024] font-semibold hover:bg-[#F3F5F8] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-all active:scale-[0.97]"
                            >
                              Próxima
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}

            {/* ============================================================== */}
            {/* TAB: PEDIDOS DOS USUÁRIOS                                      */}
            {/* ============================================================== */}
            {activeTab === 'pedidos' && (
              <div className="space-y-6 animate-in fade-in duration-150">
                <Suspense fallback={<TabSectionFallback />}>
                  <QuickRequestsManagementView
                    currentUser={currentUser}
                    activeRole={
                      currentUser?.role === 'admin' ||
                      currentUser?.email === 'dmedoquessua@gmail.com'
                        ? 'admin'
                        : ((currentUser?.role || 'diretor') as any)
                    }
                    schoolName={currentUser?.schoolName || ''}
                    onNavigateToDeclaracaoEfectividade={
                      isAdmin ? () => setActiveTab('form') : undefined
                    }
                    showToast={showToast}
                  />
                </Suspense>
              </div>
            )}

            {/* ============================================================== */}
            {/* TAB: FICHA DE CADASTRO OFICIAL / DECLARAÇÃO (FOLHA A4 PDF)     */}
            {/* ============================================================== */}
            {isAdmin && activeTab === 'view-ficha' && selectedRecordForView && (
              <div className="space-y-6 animate-in fade-in duration-150">
                <div className="no-print bg-white rounded-[28px] p-4 sm:p-5 border border-[#E8E8ED] shadow-[var(--shadow-soft-card)] flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        setActiveTab('form');
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E2024] bg-[#F3F5F8] hover:bg-[#E8E8ED] px-3.5 py-2 rounded-full transition-all active:scale-[0.97] cursor-pointer"
                    >
                      <SigreIcon name="arrow_back" size={16} />
                      <span>Voltar ao Serviço</span>
                    </button>
                    <div>
                      <h2 className="text-sm sm:text-base font-bold text-[#1E2024]">
                        Ficha Oficial de <span className="text-[#E05A4F]">{selectedRecordForView.nome}</span>
                      </h2>
                      <p className="text-xs text-[#6E6E73]">
                        B.I.: {selectedRecordForView.bi}, Agente: {selectedRecordForView.agente}
                      </p>
                      {(() => {
                        const att = computeTeacherAttendanceStats(undefined, selectedRecordForView.nome);
                        if (att.total === 0 || att.rate === null) return null;
                        return (
                          <p className="text-[11px] font-semibold text-[#1E2024] mt-0.5 tabular-nums">
                            Livro de Ponto: <span className="text-[#E05A4F]">{att.rate}%</span> ({att.presentes} presença{att.presentes === 1 ? '' : 's'}, {att.faltas} falta{att.faltas === 1 ? '' : 's'})
                          </p>
                        );
                      })()}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {(() => {
                      const activeIsFem = resolveIsFeminino(
                        selectedRecordForView.nome,
                        selectedRecordForView.tratamento,
                        viewGenderOverride
                      );
                      return (
                        <div
                          role="group"
                          aria-label="Concordância de género do documento"
                          className="inline-flex items-center bg-[#F3F5F8] p-1 rounded-full border border-[#E8E8ED] mr-1"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic('selection');
                              handleToggleFichaGender('Senhor');
                            }}
                            className={`px-3 py-1 rounded-full text-xs font-semibold transition-all active:scale-[0.97] cursor-pointer ${
                              !activeIsFem
                                ? 'bg-white text-[#1E2024] shadow-[var(--shadow-soft-pill)]'
                                : 'text-[#6E6E73] hover:text-[#1E2024]'
                            }`}
                          >
                            Masculino (Senhor)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic('selection');
                              handleToggleFichaGender('Senhora');
                            }}
                            className={`px-3 py-1 rounded-full text-xs font-semibold transition-all active:scale-[0.97] cursor-pointer ${
                              activeIsFem
                                ? 'bg-white text-[#1E2024] shadow-[var(--shadow-soft-pill)]'
                                : 'text-[#6E6E73] hover:text-[#1E2024]'
                            }`}
                          >
                            Feminino (Senhora)
                          </button>
                        </div>
                      );
                    })()}

                    <ActionProgressButton
                      variant="primary"
                      size="sm"
                      icon="file_download"
                      actionKey="efectividade-ficha-pdf"
                      onClick={() => handleDownloadPdf(selectedRecordForView)}
                      className="hidden md:inline-flex px-4 py-2 text-xs"
                    >
                      Transferir PDF
                    </ActionProgressButton>

                    <button
                      type="button"
                      onClick={handlePrintDocument}
                      className="hidden md:inline-flex items-center gap-2 bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1E2024] px-4 py-2 rounded-full text-xs font-semibold transition-all active:scale-[0.97] cursor-pointer"
                    >
                      <SigreIcon name="print" size={16} />
                      <span>Imprimir A4</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleStartEditRecord(selectedRecordForView)}
                      className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 bg-white hover:bg-[#F3F5F8] text-[#1E2024] px-3.5 py-2 rounded-full text-xs font-semibold transition-all active:scale-[0.97] cursor-pointer border border-[#E8E8ED]"
                    >
                      <SigreIcon name="edit" size={14} />
                      <span>Editar</span>
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto bg-[#F3F5F8] p-2.5 sm:p-6 rounded-[20px] border border-[#E8E8ED] print:overflow-visible print:bg-white print:p-0 print:border-0">
                  {renderOfficialEfectividadeSheet(selectedRecordForView, viewGenderOverride)}
                </div>

                <div className={`md:hidden no-print sticky bottom-3 z-20 pt-1 ${isKeyboardOpen ? 'hidden' : ''}`}>
                  <div className="bg-white/95 backdrop-blur-xs rounded-[18px] p-2 border border-[#E8E8ED] shadow-[var(--shadow-soft-pill)]">
                    <NativeActionButtons direction="row">
                      <NativeActionButton
                        variant="primary"
                        fullWidth
                        icon={<SigreIcon name="file_download" size={16} />}
                        onClick={() => handleDownloadPdf(selectedRecordForView)}
                      >
                        Transferir PDF
                      </NativeActionButton>
                      <NativeActionButton
                        variant="outlined"
                        fullWidth
                        icon={<SigreIcon name="print" size={16} />}
                        onClick={handlePrintDocument}
                      >
                        Imprimir A4
                      </NativeActionButton>
                    </NativeActionButtons>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Modal de Confirmação para Eliminar Registo Individual */}
      {recordToDelete && (
        <ModalShell
          isOpen={Boolean(recordToDelete)}
          onClose={() => setRecordToDelete(null)}
          maxWidthClass="max-w-md"
          title="Eliminar Registo?"
        >
          <div className="space-y-5">
            <div className="w-12 h-12 rounded-[16px] bg-[#FDECEB] text-[#C94237] flex items-center justify-center mx-auto">
              <SigreIcon name="delete" size={24} />
            </div>

            <p className="text-center text-xs sm:text-sm text-[#6E6E73] leading-relaxed">
              Tem a certeza que deseja eliminar o registo de{' '}
              <strong className="text-[#1E2024] font-bold">{recordToDelete.nome}</strong> da base
              de dados?
            </p>

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2.5 sm:gap-3 pt-2">
              <button
                type="button"
                onClick={() => setRecordToDelete(null)}
                className="w-full sm:flex-1 h-11 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1E2024] text-xs sm:text-sm font-semibold transition-all active:scale-[0.97] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('warning');
                  executeDeleteRecord(recordToDelete.id, recordToDelete.nome);
                }}
                className="w-full sm:flex-1 h-11 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-xs sm:text-sm font-semibold shadow-[var(--shadow-soft-cta)] transition-all active:scale-[0.97] cursor-pointer flex items-center justify-center gap-2"
              >
                <SigreIcon name="delete" size={16} />
                <span>Sim, Eliminar</span>
              </button>
            </div>
          </div>
        </ModalShell>
      )}

      {/* Modal de Confirmação para Esvaziar Toda a Base de Dados (Exclusivo Belízio) */}
      {showClearAllModal && (
        <ModalShell
          isOpen={showClearAllModal}
          onClose={() => {
            setShowClearAllModal(false);
            setClearAllConfirmationCode('');
          }}
          maxWidthClass="max-w-md"
          title="Esvaziar Toda a Base de Dados?"
        >
          <div className="space-y-5">
            <div className="w-12 h-12 rounded-[16px] bg-[#FDECEB] text-[#C94237] flex items-center justify-center mx-auto">
              <SigreIcon name="warning" size={24} />
            </div>

            <div className="text-center space-y-2">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FDECEB] text-[#C94237] text-[11px] font-semibold">
                <SigreIcon name="lock" size={14} />
                <span>Autorização do Administrador Máximo</span>
              </div>
              <p className="text-xs sm:text-sm text-[#6E6E73] leading-relaxed">
                Tem a certeza que deseja eliminar{' '}
                <strong className="text-[#1E2024]">todos os {records.length} funcionários registados</strong> da base de
                dados?
              </p>
              <div className="text-[11px] text-[#1E2024] bg-[#F3F5F8] p-3.5 rounded-[18px] border border-[#E05A4F]/25 text-left space-y-2 font-medium">
                <p>
                  Por segurança, um <strong>ponto de restauro de segurança</strong> será criado
                  no cofre antes da limpeza.
                </p>
                <div>
                  <label className="block text-[11px] font-semibold text-[#6E6E73] mb-1">
                    Introduza o código de autorização mestre do servidor
                  </label>
                  <input
                    type="password"
                    value={clearAllConfirmationCode}
                    onChange={(e) => setClearAllConfirmationCode(e.target.value)}
                    placeholder="Código de autorização mestre"
                    className="w-full min-h-[48px] md:min-h-0 md:h-10 px-3.5 rounded-[12px] md:rounded-[14px] bg-[#FFFFFF] border border-[#E8E8ED] focus:bg-white text-[16px] font-mono font-bold text-[#1E2024] outline-none focus:border-2 focus:border-[#E05A4F]"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2.5 sm:gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowClearAllModal(false);
                  setClearAllConfirmationCode('');
                }}
                className="w-full sm:flex-1 h-11 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1E2024] text-xs sm:text-sm font-semibold transition-all active:scale-[0.97] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('warning');
                  executeClearDatabase();
                }}
                disabled={clearAllConfirmationCode.trim().length < 4}
                className="w-full sm:flex-1 h-11 rounded-full bg-[#E05A4F] hover:brightness-95 disabled:opacity-40 text-white text-xs sm:text-sm font-semibold shadow-[var(--shadow-soft-cta)] transition-all active:scale-[0.97] cursor-pointer flex items-center justify-center gap-2"
              >
                <SigreIcon name="delete" size={16} />
                <span>Esvaziar Tudo</span>
              </button>
            </div>
          </div>
        </ModalShell>
      )}

      {/* Modal do Cofre de Backups e Restauração Instantânea (carregado sob demanda) */}
      {isBackupModalOpen && (
        <Suspense fallback={<ModalLoadingSkeleton label="A abrir gestor de backups..." />}>
          <BackupManagerModal
            isOpen={isBackupModalOpen}
            onClose={() => setIsBackupModalOpen(false)}
            currentUser={currentUser}
            onRestoreComplete={reloadRecords}
          />
        </Suspense>
      )}
    </div>
  );
};
