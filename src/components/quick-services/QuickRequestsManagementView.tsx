import React, { useState, useEffect, useMemo } from 'react';
import { QuickRequestsListSkeleton } from '../common/ViewSkeletons';
import {
  FileText,
  CheckCircle2,
  Clock,
  AlertCircle,
  Search,
  Filter,
  RefreshCw,
  Phone,
  Mail,
  User,
  School,
  GraduationCap,
  Building2,
  Calendar,
  MessageSquare,
  Send,
  ExternalLink,
  Check,
  X,
  FileCheck,
  ChevronDown,
  Loader2,
  Printer,
  Sparkles,
  ShieldCheck,
  Share2,
  Copy,
  Layers,
  ArrowRight,
  Trash2,
  AlertTriangle,
  Ban,
  ArrowRightLeft,
  Users,
  BookOpen,
  Eye,
  Edit3,
} from 'lucide-react';
import type { QuickServiceRequest, QuickServiceStatus, QuickServiceType, UserAccount } from '../../types';
import type { CloudPageCursor } from '../../utils/firestoreSync';
import {
  fetchQuickRequests,
  getCachedQuickRequests,
  fetchArchivedQuickRequestsPage,
  getQuickRequestsServerCounts,
  submitQuickServiceRequest,
  updateQuickRequestStatus,
  deleteQuickRequest,
  clearAllQuickRequests,
  verifyStudentEnrollmentInSchool,
  extractStudentGradesFromPautas,
  getDestinationSchoolTurmaVacancies,
  schoolsMatch,
  type DestinationTurmaVacancyInfo,
} from '../../utils/quickServicesStorage';
import { PAGINATION_PAGE_SIZE } from '../../utils/firestoreSync';
import { getRegisteredSchoolsFromStorage, getStoredStudents } from '../../utils/studentStorage';
import { OfficialDocumentModal } from './OfficialDocumentModal';
import { EditQuickRequestModal } from './EditQuickRequestModal';
import { PaginationControls } from '../PaginationControls';
import { isFemaleFirstName } from '../../utils/genderGrammar';
import {
  StatusPill,
  ConfirmDestructiveAction,
  SoftCard,
} from '../ui/SigrePrimitives';

const DIRECTOR_ALLOWED_SERVICES: QuickServiceType[] = [
  'BOLETIM_NOTAS',
  'DECLARACAO_MATRICULA',
  'GUIA_TRANSFERENCIA',
];

const STUDENT_ACADEMIC_SERVICES: QuickServiceType[] = [
  'BOLETIM_NOTAS',
  'DECLARACAO_MATRICULA',
  'GUIA_TRANSFERENCIA',
];

interface QuickRequestsManagementViewProps {
  currentUser?: UserAccount | null;
  activeRole: 'admin' | 'diretor' | 'professor';
  schoolName?: string;
  onNavigateToDeclaracaoEfectividade?: () => void;
  onOpenNewRequestModal?: () => void;
  showToast?: (msg: string) => void;
}

export const QuickRequestsManagementView: React.FC<QuickRequestsManagementViewProps> = ({
  currentUser,
  activeRole,
  schoolName = '',
  onNavigateToDeclaracaoEfectividade,
  onOpenNewRequestModal,
  showToast,
}) => {
  const [requests, setRequests] = useState<QuickServiceRequest[]>(() => getCachedQuickRequests());
  const [isLoading, setIsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'TODOS' | QuickServiceStatus>('TODOS');
  const [typeFilter, setTypeFilter] = useState<'TODOS' | QuickServiceType>('TODOS');
  const [managementTab, setManagementTab] = useState<'PEDIDOS_ORIGEM' | 'CONSULTAS_VAGA_DESTINO'>('PEDIDOS_ORIGEM');
  const [archiveCursor, setArchiveCursor] = useState<CloudPageCursor | null>(null);
  const [hasMoreArchive, setHasMoreArchive] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [editingRequest, setEditingRequest] = useState<QuickServiceRequest | null>(null);
  const REQUESTS_PAGE_SIZE = 20;
  const [currentPage, setCurrentPage] = useState(1);
  const [serverCounts, setServerCounts] = useState<{
    total: number;
    pendentes: number;
    concluidos: number;
  } | null>(null);

  // Modals state
  const [documentModalRequest, setDocumentModalRequest] = useState<QuickServiceRequest | null>(null);
  const [docModalInitialMode, setDocModalInitialMode] = useState<'requerimento' | 'emissao'>('requerimento');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [notifyModalRequest, setNotifyModalRequest] = useState<QuickServiceRequest | null>(null);
  const [notificationMessage, setNotificationMessage] = useState('');
  const [targetStatus, setTargetStatus] = useState<QuickServiceStatus>('CONCLUIDO');
  const [isDispatching, setIsDispatching] = useState(false);
  const [copiedProtocol, setCopiedProtocol] = useState<string | null>(null);

  // Transfer Vacancy Validation & Reservation Modal (Destination School Director)
  const [vacancyModalRequest, setVacancyModalRequest] = useState<QuickServiceRequest | null>(null);
  const [selectedVacancyTurma, setSelectedVacancyTurma] = useState<string>('Turma A');
  const [vacancyResponseNotes, setVacancyResponseNotes] = useState<string>('');
  const [isSubmittingVacancyResponse, setIsSubmittingVacancyResponse] = useState(false);

  // Direct Emission Modal for School Director / Admin (Boletins, Matrículas & Frequência, Transferências)
  const [isDirectEmitModalOpen, setIsDirectEmitModalOpen] = useState(false);
  const [directServiceType, setDirectServiceType] = useState<'BOLETIM_NOTAS' | 'DECLARACAO_MATRICULA' | 'GUIA_TRANSFERENCIA'>('BOLETIM_NOTAS');
  const [directStudentName, setDirectStudentName] = useState('');
  const [directStudentBi, setDirectStudentBi] = useState('');
  const [directStudentClasse, setDirectStudentClasse] = useState('7ª Classe');
  const [directStudentTurma, setDirectStudentTurma] = useState('Turma A');
  const [directStudentPeriodo, setDirectStudentPeriodo] = useState('Manhã');
  const [directTrimestre, setDirectTrimestre] = useState('1º Trimestre');
  const [directPurpose, setDirectPurpose] = useState('Abono de Família / Comprovativo Escolar');
  const [directDestinationSchool, setDirectDestinationSchool] = useState('');
  const [directCustomDestinationSchool, setDirectCustomDestinationSchool] = useState('');
  const [directGuardianName, setDirectGuardianName] = useState('');
  const [directGuardianPhone, setDirectGuardianPhone] = useState('');
  const [isSubmittingDirect, setIsSubmittingDirect] = useState(false);

  const isMasterAdmin =
    currentUser?.email?.trim().toLowerCase() === 'dmedoquessua@gmail.com' ||
    (currentUser?.role === 'admin' && activeRole === 'admin');
  const isDirectorOnly = !isMasterAdmin;

  const activeDirectorSchoolName = useMemo(() => {
    return (
      schoolName ||
      currentUser?.schoolName ||
      (isMasterAdmin ? 'Complexo Escolar Católico n.º 166 MJE São Pedro – Quêssua' : '')
    ).trim();
  }, [schoolName, currentUser, isMasterAdmin]);

  const registeredSchools = useMemo(() => {
    return getRegisteredSchoolsFromStorage();
  }, []);

  const schoolEnrolledStudents = useMemo(() => {
    const all = getStoredStudents();
    if (isMasterAdmin && !schoolName) return all;
    return all.filter((s) => {
      const sSchool = (s.escola || (s as any).nomeEscola || '').trim();
      return sSchool ? schoolsMatch(sSchool, activeDirectorSchoolName) : false;
    });
  }, [activeDirectorSchoolName, isMasterAdmin, schoolName]);

  // Live enrollment check inside Direct Emission Modal
  const directEnrollmentCheck = useMemo(() => {
    if (!directStudentName.trim()) return null;
    return verifyStudentEnrollmentInSchool({
      studentName: directStudentName.trim(),
      studentBiOrProcesso: directStudentBi.trim() || undefined,
      schoolName: activeDirectorSchoolName,
      studentClasse: directStudentClasse,
      studentTurma: directStudentTurma,
    });
  }, [directStudentName, directStudentBi, activeDirectorSchoolName, directStudentClasse, directStudentTurma]);

  const loadRequests = async (showSpinner = false) => {
    if (showSpinner) setIsLoading(true);
    try {
      const data = await fetchQuickRequests();
      setRequests(data);
      if (isMasterAdmin) {
        getQuickRequestsServerCounts()
          .then(setServerCounts)
          .catch((err) => console.error('[QuickServices] Erro ao obter contagens do servidor:', err));
      }
    } catch (e) {
      console.error('[QuickServices] Failed to load requests:', e);
    } finally {
      setIsLoading(false);
    }
  };

  const loadArchivePage = async (
    targetStatus: 'TODOS' | QuickServiceStatus,
    append: boolean = false
  ) => {
    if (isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const page = await fetchArchivedQuickRequestsPage({
        status: targetStatus,
        pageSize: PAGINATION_PAGE_SIZE,
        cursor: append ? archiveCursor : null,
      });
      setRequests((prev) => {
        const map = new Map<string, QuickServiceRequest>();
        prev.forEach((r) => {
          if (r && r.id) map.set(r.id, r);
        });
        page.items.forEach((r) => {
          if (r && r.id) map.set(r.id, { ...(map.get(r.id) || {}), ...r });
        });
        return Array.from(map.values());
      });
      setArchiveCursor(page.lastDoc);
      setHasMoreArchive(page.hasMore);
    } catch (e) {
      console.error('[QuickServices] Failed to load archived page:', e);
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleClearAll = async () => {
    setConfirmClearAll(false);
    setIsLoading(true);
    try {
      await clearAllQuickRequests();
      setRequests([]);
      setServerCounts({ total: 0, pendentes: 0, concluidos: 0 });
      showToast?.(`Todos os pedidos foram zerados com sucesso.`);
    } catch (err) {
      console.error('[QuickServices] Erro ao zerar pedidos:', err);
      showToast?.('Erro ao zerar pedidos.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadRequests();

    const handleCreated = (e: any) => {
      if (e?.detail) {
        setRequests((prev) => [e.detail, ...prev.filter((r) => r.id !== e.detail.id)]);
      }
    };
    const handleUpdated = (e: any) => {
      if (e?.detail) {
        setRequests((prev) => prev.map((r) => (r.id === e.detail.id ? e.detail : r)));
      }
    };
    const handleDataSynced = () => {
      try {
        const raw = localStorage.getItem('sigre_quick_services_local_cache');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) setRequests(parsed);
        }
      } catch {}
    };

    window.addEventListener('sigre_quick_request_created', handleCreated);
    window.addEventListener('sigre_quick_request_updated', handleUpdated);
    window.addEventListener('sigre-data-synced', handleDataSynced);

    return () => {
      window.removeEventListener('sigre_quick_request_created', handleCreated);
      window.removeEventListener('sigre_quick_request_updated', handleUpdated);
      window.removeEventListener('sigre-data-synced', handleDataSynced);
    };
  }, []);

  // Load archived/completed requests via paginated getDocs on demand (Rule 2)
  useEffect(() => {
    setArchiveCursor(null);
    setHasMoreArchive(false);
    if (
      statusFilter === 'CONCLUIDO' ||
      statusFilter === 'REJEITADO' ||
      statusFilter === 'CANCELADO' ||
      statusFilter === 'SEM_VAGA_DESTINO' ||
      statusFilter === 'TODOS'
    ) {
      loadArchivePage(statusFilter, false);
    }
  }, [statusFilter]);

  // Requests where the user's school is the Origin School (or all for Master Admin)
  const originScopedRequests = useMemo(() => {
    if (isMasterAdmin) {
      return requests;
    }

    return requests.filter((r) => {
      if (!DIRECTOR_ALLOWED_SERVICES.includes(r.serviceType)) {
        return false;
      }
      if (!activeDirectorSchoolName) return false;
      const targetSchool = (r.targetSchoolName || '').trim();
      return targetSchool ? schoolsMatch(targetSchool, activeDirectorSchoolName) : false;
    });
  }, [requests, isMasterAdmin, activeDirectorSchoolName]);

  // Transfer Vacancy Consultation requests directed TO this school as the Destination School
  const destinationVacancyRequests = useMemo(() => {
    return requests.filter((r) => {
      if (r.serviceType !== 'GUIA_TRANSFERENCIA') return false;
      if (isMasterAdmin) return true;
      const destSchool = (
        r.destinationSchoolName ||
        r.details?.destinationSchool ||
        r.details?.purpose ||
        ''
      ).trim();
      if (!destSchool || !activeDirectorSchoolName) return false;
      return schoolsMatch(destSchool, activeDirectorSchoolName);
    });
  }, [requests, isMasterAdmin, activeDirectorSchoolName]);

  const pendingIncomingVacancyCount = useMemo(() => {
    return destinationVacancyRequests.filter((r) => r.status === 'AGUARDANDO_VAGA_DESTINO').length;
  }, [destinationVacancyRequests]);

  const activeListSource =
    managementTab === 'CONSULTAS_VAGA_DESTINO' ? destinationVacancyRequests : originScopedRequests;

  // Apply service type, status filter and search query
  const displayedRequests = useMemo(() => {
    return activeListSource.filter((r) => {
      if (managementTab === 'PEDIDOS_ORIGEM' && typeFilter !== 'TODOS' && r.serviceType !== typeFilter) {
        return false;
      }
      if (statusFilter !== 'TODOS' && r.status !== statusFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchesProtocol = (r.protocol || '').toLowerCase().includes(query);
        const matchesRequester = (r.requesterName || '').toLowerCase().includes(query);
        const matchesPhone = (r.requesterPhone || '').includes(query);
        const matchesStudent = (r.details?.studentName || '').toLowerCase().includes(query);
        const matchesEmployee = (r.details?.employeeName || '').toLowerCase().includes(query);
        const matchesSchool = (r.targetSchoolName || '').toLowerCase().includes(query);
        const matchesDestSchool = (
          r.destinationSchoolName ||
          r.details?.destinationSchool ||
          r.details?.purpose ||
          ''
        )
          .toLowerCase()
          .includes(query);
        return (
          matchesProtocol ||
          matchesRequester ||
          matchesPhone ||
          matchesStudent ||
          matchesEmployee ||
          matchesSchool ||
          matchesDestSchool
        );
      }
      return true;
    });
  }, [activeListSource, managementTab, typeFilter, statusFilter, searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [managementTab, typeFilter, statusFilter, searchQuery]);

  const paginatedRequests = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(displayedRequests.length / REQUESTS_PAGE_SIZE));
    const safePage = Math.min(currentPage, totalPages);
    const start = (safePage - 1) * REQUESTS_PAGE_SIZE;
    return displayedRequests.slice(start, start + REQUESTS_PAGE_SIZE);
  }, [displayedRequests, currentPage]);

  // Precompute student enrollment & boletim previews ONLY for the 20 visible paginated requests (eliminates N x JSON.parse on every render)
  const visibleRequestChecksMap = useMemo(() => {
    const map = new Map<
      string,
      {
        enrollmentCheck: ReturnType<typeof verifyStudentEnrollmentInSchool> | null;
        boletimGradesPreview: ReturnType<typeof extractStudentGradesFromPautas> | null;
      }
    >();
    paginatedRequests.forEach((req) => {
      const details = req.details || {};
      const isStudentService = STUDENT_ACADEMIC_SERVICES.includes(req.serviceType);
      const enrollmentCheck = isStudentService
        ? verifyStudentEnrollmentInSchool({
            studentName: details.studentName || req.requesterName,
            studentBiOrProcesso: details.studentBiOrProcesso,
            schoolName: req.targetSchoolName || activeDirectorSchoolName,
            studentClasse: details.studentClasse,
            studentTurma: details.studentTurma,
          })
        : null;
      const boletimGradesPreview =
        req.serviceType === 'BOLETIM_NOTAS' && enrollmentCheck?.isEnrolled
          ? extractStudentGradesFromPautas({
              studentName: enrollmentCheck.matchedName || details.studentName || req.requesterName,
              schoolName: req.targetSchoolName || activeDirectorSchoolName,
              classe: enrollmentCheck.classe || details.studentClasse || '7ª Classe',
              turma: enrollmentCheck.turma || details.studentTurma || 'Turma A',
              trimestre: details.trimestre || '1º Trimestre',
            })
          : null;
      map.set(req.id, { enrollmentCheck, boletimGradesPreview });
    });
    return map;
  }, [paginatedRequests, activeDirectorSchoolName]);

  const counts = useMemo(() => {
    const localTotal = originScopedRequests.length;
    const localPendentes = originScopedRequests.filter((r) => r.status === 'PENDENTE').length;
    const localConcluidos = originScopedRequests.filter((r) => r.status === 'CONCLUIDO').length;
    return {
      total: isMasterAdmin && serverCounts ? Math.max(serverCounts.total, localTotal) : localTotal,
      pendentes: isMasterAdmin && serverCounts ? Math.max(serverCounts.pendentes, localPendentes) : localPendentes,
      emAnalise: originScopedRequests.filter(
        (r) =>
          r.status === 'EM_ANALISE' ||
          r.status === 'AGUARDANDO_VAGA_DESTINO' ||
          r.status === 'VAGA_CONFIRMADA'
      ).length,
      concluidos: isMasterAdmin && serverCounts ? Math.max(serverCounts.concluidos, localConcluidos) : localConcluidos,
      efectividade: originScopedRequests.filter((r) => r.serviceType === 'DECLARACAO_EFECTIVIDADE').length,
      servico: originScopedRequests.filter((r) => r.serviceType === 'DECLARACAO_SERVICO').length,
      ferias: originScopedRequests.filter((r) => r.serviceType === 'GUIA_FERIAS').length,
      colocacao: originScopedRequests.filter((r) => r.serviceType === 'GUIA_COLOCACAO').length,
      boletins: originScopedRequests.filter((r) => r.serviceType === 'BOLETIM_NOTAS').length,
      matriculas: originScopedRequests.filter((r) => r.serviceType === 'DECLARACAO_MATRICULA').length,
      transferencias: originScopedRequests.filter((r) => r.serviceType === 'GUIA_TRANSFERENCIA').length,
    };
  }, [originScopedRequests, isMasterAdmin, serverCounts]);

  // Compute turma vacancies when Vacancy Modal is open
  const destinationTurmaVacancies = useMemo<DestinationTurmaVacancyInfo[]>(() => {
    if (!vacancyModalRequest) return [];
    const destSchool =
      vacancyModalRequest.destinationSchoolName ||
      vacancyModalRequest.details?.destinationSchool ||
      vacancyModalRequest.details?.purpose ||
      activeDirectorSchoolName;
    const classe =
      vacancyModalRequest.details?.enrolledClasse ||
      vacancyModalRequest.details?.studentClasse ||
      '7ª Classe';
    return getDestinationSchoolTurmaVacancies({
      destinationSchoolName: destSchool,
      classe,
      allRequests: requests,
    });
  }, [vacancyModalRequest, activeDirectorSchoolName, requests]);

  const handleCopyProtocol = (protocol: string) => {
    navigator.clipboard.writeText(protocol);
    setCopiedProtocol(protocol);
    if (showToast) showToast(`Protocolo "${protocol}" copiado para a área de transferência!`);
    setTimeout(() => setCopiedProtocol(null), 2500);
  };

  // Automatic rejection when student is not enrolled in the school
  const handleAutoRejectUnenrolled = async (req: QuickServiceRequest, reasonMsg?: string) => {
    const citizenName = req.requesterName || 'Encarregado(a) de Educação';
    const studentName = req.details?.studentName || req.requesterName;
    const school = req.targetSchoolName || activeDirectorSchoolName;
    const author = isMasterAdmin
      ? 'Belízio dos Santos (Administrador Central DME)'
      : `${currentUser?.firstName || 'Direção'} ${currentUser?.lastName || 'Escolar'}`.trim();

    const officialRejectionMessage = `Exmo(a). Sr(a). ${citizenName}, informamos que o pedido referente ao protocolo ${req.protocol} (${req.title}) foi INDEFERIDO AUTOMATICAMENTE pela Direção da instituição "${school}", uma vez que após verificação nos registos oficiais de matrícula e pautas pedagógicas constatou-se que o(a) educando(a) "${studentName}" não consta como matriculado(a) nesta instituição no presente ano lectivo. ${reasonMsg || ''}`;

    const res = await updateQuickRequestStatus(req.id, {
      status: 'REJEITADO',
      responseMessage: officialRejectionMessage,
      resolvedBy: author,
      details: {
        enrollmentVerified: false,
      },
    });

    if (res.success && res.request) {
      setRequests((prev) => prev.map((r) => (r.id === req.id ? res.request! : r)));
      showToast?.(`Pedido ${req.protocol} indeferido: aluno sem registo de matrícula na escola.`);
    } else {
      showToast?.('Erro ao registar indeferimento automático.');
    }
  };

  // Origin School Director sends Vacancy Consultation Request to Destination School
  const handleRequestVacancyFromDestination = async (
    req: QuickServiceRequest,
    enrollmentInfo: ReturnType<typeof verifyStudentEnrollmentInSchool>
  ) => {
    const destSchool =
      req.destinationSchoolName ||
      req.details?.destinationSchool ||
      req.details?.purpose ||
      'Escola de Destino';
    const author = isMasterAdmin
      ? 'Administração Municipal DME'
      : `${currentUser?.firstName || 'Director(a)'} ${currentUser?.lastName || ''}`.trim();

    const res = await updateQuickRequestStatus(req.id, {
      status: 'AGUARDANDO_VAGA_DESTINO',
      responseMessage: `Vínculo escolar comprovado na escola de origem (${req.targetSchoolName || activeDirectorSchoolName}). Foi enviada uma consulta formal de disponibilidade de vaga na ${enrollmentInfo.classe || req.details?.studentClasse || '7ª Classe'} para a Direção da escola de destino (${destSchool}). Aguarde a confirmação da vaga.`,
      resolvedBy: author,
      destinationSchoolName: destSchool,
      details: {
        destinationSchool: destSchool,
        enrollmentVerified: true,
        enrolledStudentId: enrollmentInfo.studentId,
        enrolledCodigoMatricula: enrollmentInfo.codigoMatricula,
        enrolledClasse: enrollmentInfo.classe,
        enrolledTurma: enrollmentInfo.turma,
        enrolledTurno: enrollmentInfo.turno,
        enrolledSala: enrollmentInfo.sala,
        vacancyRequestedAt: new Date().toISOString(),
        vacancyRequestedBy: `${author} (${req.targetSchoolName || activeDirectorSchoolName})`,
      },
    });

    if (res.success && res.request) {
      setRequests((prev) => prev.map((r) => (r.id === req.id ? res.request! : r)));
      showToast?.(`Consulta de vaga enviada para "${destSchool}" com sucesso!`);
    } else {
      showToast?.('Erro ao solicitar consulta de vaga à escola de destino.');
    }
  };

  // Open Vacancy Validation Modal for Destination School Director
  const handleOpenVacancyValidationModal = (req: QuickServiceRequest) => {
    setVacancyModalRequest(req);
    const destSchool =
      req.destinationSchoolName ||
      req.details?.destinationSchool ||
      req.details?.purpose ||
      activeDirectorSchoolName;
    const classe = req.details?.enrolledClasse || req.details?.studentClasse || '7ª Classe';
    const turmas = getDestinationSchoolTurmaVacancies({
      destinationSchoolName: destSchool,
      classe,
      allRequests: requests,
    });
    const firstAvailable = turmas.find((t) => !t.isFull);
    setSelectedVacancyTurma(firstAvailable ? firstAvailable.turma : 'Turma A');
    setVacancyResponseNotes(req.details?.vacancyNotes || '');
  };

  // Destination School Director confirms vacancy & reserves seat OR rejects due to lack of vacancy
  const handleConfirmOrRejectVacancy = async (decision: 'CONFIRM' | 'REJECT') => {
    if (!vacancyModalRequest) return;
    setIsSubmittingVacancyResponse(true);

    try {
      const destSchool =
        vacancyModalRequest.destinationSchoolName ||
        vacancyModalRequest.details?.destinationSchool ||
        vacancyModalRequest.details?.purpose ||
        activeDirectorSchoolName;
      const classe =
        vacancyModalRequest.details?.enrolledClasse ||
        vacancyModalRequest.details?.studentClasse ||
        '7ª Classe';
      const responderName = isMasterAdmin
        ? 'Belízio dos Santos (DME Quêssua)'
        : `${currentUser?.firstName || 'Director(a)'} ${currentUser?.lastName || ''} (${destSchool})`.trim();

      const chosenTurmaObj = destinationTurmaVacancies.find((t) => t.turma === selectedVacancyTurma);

      if (decision === 'CONFIRM') {
        if (!chosenTurmaObj || chosenTurmaObj.isFull) {
          showToast?.('A turma selecionada não possui vagas disponíveis.');
          return;
        }

        const msg = `A Direção da escola de destino (${destSchool}) CONFIRMOU A DISPONIBILIDADE DE VAGA para o(a) aluno(a) ${vacancyModalRequest.details?.studentName} na ${classe} e reservou lugar na ${chosenTurmaObj.turma} (${chosenTurmaObj.turno}, ${chosenTurmaObj.sala}). A escola de origem já pode emitir a Guia de Transferência Oficial.`;

        const res = await updateQuickRequestStatus(vacancyModalRequest.id, {
          status: 'VAGA_CONFIRMADA',
          responseMessage: msg,
          resolvedBy: responderName,
          destinationSchoolName: destSchool,
          details: {
            destinationSchool: destSchool,
            vacancyRespondedAt: new Date().toISOString(),
            vacancyRespondedBy: responderName,
            vacancyNotes:
              vacancyResponseNotes.trim() ||
              `Vaga validada e lugar reservado na ${chosenTurmaObj.turma} (${chosenTurmaObj.turno}).`,
            reservedTurma: chosenTurmaObj.turma,
            reservedTurno: chosenTurmaObj.turno,
            reservedSala: chosenTurmaObj.sala,
          },
        });

        if (res.success && res.request) {
          setRequests((prev) => prev.map((r) => (r.id === vacancyModalRequest.id ? res.request! : r)));
          setVacancyModalRequest(null);
          showToast?.(
            `Vaga confirmada e lugar reservado na ${chosenTurmaObj.turma} (${destSchool})!`
          );
        } else {
          showToast?.('Erro ao confirmar vaga na escola de destino.');
        }
      } else {
        const msg = `A Direção da escola de destino (${destSchool}) informou que NÃO HÁ VAGA DISPONÍVEL para enquadrar o(a) aluno(a) ${vacancyModalRequest.details?.studentName} na ${classe}. ${
          vacancyResponseNotes.trim()
            ? `Justificação: ${vacancyResponseNotes.trim()}`
            : 'Todas as turmas desta classe atingiram a capacidade máxima.'
        }`;

        const res = await updateQuickRequestStatus(vacancyModalRequest.id, {
          status: 'SEM_VAGA_DESTINO',
          responseMessage: msg,
          resolvedBy: responderName,
          destinationSchoolName: destSchool,
          details: {
            destinationSchool: destSchool,
            vacancyRespondedAt: new Date().toISOString(),
            vacancyRespondedBy: responderName,
            vacancyNotes:
              vacancyResponseNotes.trim() ||
              'Sem disponibilidade de vagas nas turmas da classe pretendida.',
            reservedTurma: undefined,
            reservedTurno: undefined,
            reservedSala: undefined,
          },
        });

        if (res.success && res.request) {
          setRequests((prev) => prev.map((r) => (r.id === vacancyModalRequest.id ? res.request! : r)));
          setVacancyModalRequest(null);
          showToast?.(`Indisponibilidade de vaga comunicada à escola de origem.`);
        } else {
          showToast?.('Erro ao registar resposta de indisponibilidade de vaga.');
        }
      }
    } catch (err) {
      console.error('[QuickServices] Erro ao responder pedido de vaga:', err);
      showToast?.('Erro ao comunicar resposta de vaga.');
    } finally {
      setIsSubmittingVacancyResponse(false);
    }
  };

  const handleOpenIncomingFormalDocument = (req: QuickServiceRequest) => {
    setDocModalInitialMode('requerimento');
    setDocumentModalRequest(req);
  };

  // Open Official Document Modal with enriched enrollment & Mini-Pauta grades snapshot
  const handleOpenOfficialDocumentWithVerification = async (
    req: QuickServiceRequest,
    enrollmentInfo?: ReturnType<typeof verifyStudentEnrollmentInSchool>
  ) => {
    if (req.status === 'CANCELADO') {
      showToast?.('Emissão bloqueada: este pedido foi cancelado pelo requerente.');
      setDocModalInitialMode('requerimento');
      setDocumentModalRequest(req);
      return;
    }

    const details = req.details || {};
    if (STUDENT_ACADEMIC_SERVICES.includes(req.serviceType)) {
      const check =
        enrollmentInfo ||
        verifyStudentEnrollmentInSchool({
          studentName: details.studentName || req.requesterName,
          studentBiOrProcesso: details.studentBiOrProcesso,
          schoolName: req.targetSchoolName || activeDirectorSchoolName,
          studentClasse: details.studentClasse,
          studentTurma: details.studentTurma,
        });

      if (!check.isEnrolled) {
        showToast?.(
          'Emissão bloqueada: o aluno não consta como matriculado nesta escola. Utilize a opção de indeferimento automático.'
        );
        return;
      }

      if (
        req.serviceType === 'GUIA_TRANSFERENCIA' &&
        req.status !== 'VAGA_CONFIRMADA' &&
        req.status !== 'CONCLUIDO' &&
        !details.reservedTurma
      ) {
        showToast?.(
          'Emissão bloqueada: antes de transferir o aluno, solicite vaga à escola de destino e aguarde a confirmação da turma reservada.'
        );
        return;
      }

      let updatedDetails: QuickServiceRequest['details'] = {
        ...details,
        enrollmentVerified: true,
        enrolledStudentId: check.studentId,
        enrolledCodigoMatricula: check.codigoMatricula || details.studentBiOrProcesso,
        enrolledClasse: check.classe || details.studentClasse,
        enrolledTurma: check.turma || details.studentTurma,
        enrolledTurno: check.turno || details.studentPeriodo,
        enrolledSala: check.sala,
        studentClasse: check.classe || details.studentClasse,
        studentTurma: check.turma || details.studentTurma,
        studentPeriodo: check.turno || details.studentPeriodo,
      };

      if (req.serviceType === 'BOLETIM_NOTAS') {
        const extracted = extractStudentGradesFromPautas({
          studentName: check.matchedName || details.studentName || req.requesterName,
          schoolName: req.targetSchoolName || activeDirectorSchoolName,
          classe: check.classe || details.studentClasse || '7ª Classe',
          turma: check.turma || details.studentTurma || 'Turma A',
          trimestre: details.trimestre || '1º Trimestre',
        });

        updatedDetails = {
          ...updatedDetails,
          gradesSnapshot: extracted.gradesSnapshot,
          overallAverage: extracted.overallAverage,
          gradingScaleType: extracted.gradingScaleType,
          gradingScaleLabel: extracted.gradingScaleLabel,
          academicStatus: extracted.academicStatus,
        };
      }

      const enrichedRequest: QuickServiceRequest = {
        ...req,
        details: updatedDetails,
      };

      setDocModalInitialMode('emissao');
      setDocumentModalRequest(enrichedRequest);

      // Persist verified details in background
      await updateQuickRequestStatus(req.id, {
        status: req.status,
        details: updatedDetails,
      });
      setRequests((prev) => prev.map((r) => (r.id === req.id ? enrichedRequest : r)));
      return;
    }

    setDocModalInitialMode('emissao');
    setDocumentModalRequest(req);
  };

  const handleOpenNotifyModal = (
    req: QuickServiceRequest,
    presetType:
      | 'LEVANTAMENTO'
      | 'CONCLUIDO'
      | 'EM_ANALISE'
      | 'COMPARECER'
      | 'TRANSFERENCIA_ACEITE'
      | 'TRANSFERENCIA_NEGADA' = 'LEVANTAMENTO'
  ) => {
    setNotifyModalRequest(req);
    const citizenName = req.requesterName || 'Cidadão';
    const isFem = isFemaleFirstName(req.details?.employeeName || req.requesterName);
    const saudacao = isFem ? `Exma. Senhora ${citizenName}` : `Exmo. Senhor ${citizenName}`;
    const munidoMunida = isFem ? 'munida' : 'munido';
    const proto = req.protocol;
    const servTitle = req.title;
    const destSchool =
      req.destinationSchoolName || req.details?.destinationSchool || req.details?.purpose || 'Escola Pretendida';

    if (presetType === 'TRANSFERENCIA_ACEITE') {
      setTargetStatus('CONCLUIDO');
      setNotificationMessage(
        `${saudacao}, informamos que o pedido de transferência escolar (${proto}) do(a) educando(a) ${req.details?.studentName || ''} foi ACEITE. A Direção da escola de destino (${destSchool}) confirmou a vaga e reservou lugar na ${req.details?.reservedTurma || 'Turma A'} (${req.details?.reservedTurno || 'Manhã'}). A Guia de Transferência Oficial já foi emitida e encontra-se pronta para levantamento na Secretaria da nossa escola.`
      );
    } else if (presetType === 'TRANSFERENCIA_NEGADA') {
      setTargetStatus('REJEITADO');
      setNotificationMessage(
        `${saudacao}, informamos que o pedido de transferência escolar (${proto}) do(a) educando(a) ${req.details?.studentName || ''} para a instituição "${destSchool}" NÃO FOI ACEITE por indisponibilidade de vagas nas turmas da ${req.details?.studentClasse || 'classe pretendida'} na escola de destino (${req.details?.vacancyNotes || 'Lotação esgotada'}). O(A) aluno(a) mantém a sua matrícula activa na nossa instituição.`
      );
    } else if (presetType === 'LEVANTAMENTO') {
      setTargetStatus('CONCLUIDO');
      setNotificationMessage(
        `${saudacao}, informamos que o seu pedido com protocolo nº ${proto} (${servTitle}) foi deferido com sucesso pela Direção Escolar (${req.targetSchoolName || activeDirectorSchoolName}). O documento oficial encontra-se devidamente emitido, assinado e autenticado, pronto para levantamento presencial na Secretaria da instituição, nos dias úteis das 08h00 às 15h30. Por favor, compareça ${munidoMunida} do seu Bilhete de Identidade original.`
      );
    } else if (presetType === 'CONCLUIDO') {
      setTargetStatus('CONCLUIDO');
      setNotificationMessage(
        `${saudacao}, confirmamos que a sua solicitação ${proto} (${servTitle}) foi processada com êxito. O documento encontra-se concluído e disponível.`
      );
    } else if (presetType === 'EM_ANALISE') {
      setTargetStatus('EM_ANALISE');
      setNotificationMessage(
        `${saudacao}, a sua solicitação com protocolo ${proto} foi recebida e encontra-se presentemente em fase de verificação de vínculo de matrícula e pautas nos arquivos da Secretaria Escolar.`
      );
    } else {
      setTargetStatus('REJEITADO');
      setNotificationMessage(
        `${saudacao}, referente ao pedido ${proto}, solicitamos que compareça à Secretaria da instituição para regularização ou apresentação de elementos complementares necessários à emissão do documento.`
      );
    }
  };

  const handleSaveDispatchAndNotify = async (openWhatsAppAfter = false) => {
    if (!notifyModalRequest) return;
    setIsDispatching(true);

    try {
      const author = isMasterAdmin
        ? `Belízio dos Santos (Administrador Central DME - dmedoquessua@gmail.com)`
        : `${currentUser?.firstName || 'Direção'} ${currentUser?.lastName || 'Escolar'}`;

      const res = await updateQuickRequestStatus(notifyModalRequest.id, {
        status: targetStatus,
        responseMessage: notificationMessage.trim(),
        resolvedBy: author,
      });

      if (res.success && res.request) {
        setRequests((prev) =>
          prev.map((r) => (r.id === notifyModalRequest.id ? res.request! : r))
        );
        if (showToast) {
          showToast(`Despacho do pedido ${notifyModalRequest.protocol} registado com sucesso!`);
        }

        if (openWhatsAppAfter && notifyModalRequest.requesterPhone) {
          const cleanPhone = notifyModalRequest.requesterPhone.replace(/\D/g, '');
          const fullPhone = cleanPhone.startsWith('244') ? cleanPhone : `244${cleanPhone}`;
          const encoded = encodeURIComponent(notificationMessage.trim());
          const link = document.createElement('a');
          link.href = `https://wa.me/${fullPhone}?text=${encoded}`;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
        }

        setNotifyModalRequest(null);
      } else {
        if (showToast) {
          showToast(res.error || 'Erro ao gravar o despacho do pedido.');
        }
      }
    } catch (err) {
      console.error('[QuickServices] Erro ao gravar despacho do pedido:', err);
      showToast?.('Erro ao gravar o despacho do pedido.');
    } finally {
      setIsDispatching(false);
    }
  };

  const handleOpenDirectEmit = (type: 'BOLETIM_NOTAS' | 'DECLARACAO_MATRICULA' | 'GUIA_TRANSFERENCIA') => {
    setDirectServiceType(type);
    setDirectStudentName('');
    setDirectStudentBi('');
    setDirectDestinationSchool('');
    setDirectCustomDestinationSchool('');
    setDirectGuardianName('');
    setDirectGuardianPhone('');
    setIsDirectEmitModalOpen(true);
  };

  const handleSelectEnrolledStudentInModal = (studentId: string) => {
    const found = schoolEnrolledStudents.find((s) => s.id === studentId);
    if (!found) return;
    setDirectStudentName(found.nomeCompleto || found.name || '');
    setDirectStudentBi(found.codigoMatricula || found.numeroDocumento || '');
    setDirectStudentClasse(found.classe || '7ª Classe');
    setDirectStudentTurma(found.turma || 'Turma A');
    setDirectStudentPeriodo(found.turno || 'Manhã');
    if (found.encarregadoEducacao) setDirectGuardianName(found.encarregadoEducacao);
    if (found.telefone) setDirectGuardianPhone(found.telefone);
  };

  const handleSubmitDirectEmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!directStudentName.trim()) {
      showToast?.('Por favor, indique o nome completo do estudante.');
      return;
    }

    const enrollment = verifyStudentEnrollmentInSchool({
      studentName: directStudentName.trim(),
      studentBiOrProcesso: directStudentBi.trim() || undefined,
      schoolName: activeDirectorSchoolName,
      studentClasse: directStudentClasse,
      studentTurma: directStudentTurma,
    });

    if (!enrollment.isEnrolled) {
      showToast?.(
        'Emissão bloqueada: este estudante não consta como matriculado em nenhuma turma da escola.'
      );
      return;
    }

    const resolvedDestSchool =
      directDestinationSchool === '__OUTRA__'
        ? directCustomDestinationSchool.trim()
        : directDestinationSchool.trim();

    if (directServiceType === 'GUIA_TRANSFERENCIA' && !resolvedDestSchool) {
      showToast?.('Por favor, selecione a escola de destino para solicitar a vaga de transferência.');
      return;
    }

    setIsSubmittingDirect(true);

    try {
      let title = '';
      let details: QuickServiceRequest['details'] = {
        studentName: enrollment.matchedName || directStudentName.trim(),
        studentBiOrProcesso:
          enrollment.codigoMatricula || directStudentBi.trim() || 'Registo Escolar',
        studentClasse: enrollment.classe || directStudentClasse,
        studentTurma: enrollment.turma || directStudentTurma,
        studentPeriodo: enrollment.turno || directStudentPeriodo,
        enrollmentVerified: true,
        enrolledStudentId: enrollment.studentId,
        enrolledCodigoMatricula: enrollment.codigoMatricula,
        enrolledClasse: enrollment.classe,
        enrolledTurma: enrollment.turma,
        enrolledTurno: enrollment.turno,
        enrolledSala: enrollment.sala,
      };

      if (directServiceType === 'BOLETIM_NOTAS') {
        title = `Boletim de Notas - ${details.studentName} (${directTrimestre})`;
        const gradesData = extractStudentGradesFromPautas({
          studentName: details.studentName!,
          schoolName: activeDirectorSchoolName,
          classe: details.studentClasse!,
          turma: details.studentTurma!,
          trimestre: directTrimestre,
        });
        details = {
          ...details,
          trimestre: directTrimestre,
          academicYear: '2025/2026',
          gradesSnapshot: gradesData.gradesSnapshot,
          overallAverage: gradesData.overallAverage,
          gradingScaleType: gradesData.gradingScaleType,
          gradingScaleLabel: gradesData.gradingScaleLabel,
          academicStatus: gradesData.academicStatus,
        };
      } else if (directServiceType === 'DECLARACAO_MATRICULA') {
        title = `Declaração de Matrícula / Frequência - ${details.studentName}`;
        details = {
          ...details,
          academicYear: '2025/2026',
          purpose: directPurpose.trim() || 'Comprovativo de Matrícula e Frequência Escolar',
        };
      } else {
        title = `Guia de Transferência Escolar - ${details.studentName}`;
        details = {
          ...details,
          purpose: resolvedDestSchool,
          destinationSchool: resolvedDestSchool,
          vacancyRequestedAt: new Date().toISOString(),
          vacancyRequestedBy: `${currentUser?.firstName || 'Direção'} (${activeDirectorSchoolName})`,
        };
      }

      const res = await submitQuickServiceRequest({
        serviceType: directServiceType,
        title,
        requesterName: directGuardianName.trim() || details.studentName!,
        requesterPhone: directGuardianPhone.trim() || '',
        requesterRoleTitle: 'Pedido / Emissão pela Direção Escolar',
        targetRole: 'DIRECTOR',
        targetSchoolName: activeDirectorSchoolName,
        destinationSchoolName:
          directServiceType === 'GUIA_TRANSFERENCIA' ? resolvedDestSchool : undefined,
        details,
      });

      if (res.success && res.request) {
        if (directServiceType === 'GUIA_TRANSFERENCIA') {
          // Transfer requires destination school vacancy consultation first
          const vacRes = await updateQuickRequestStatus(res.request.id, {
            status: 'AGUARDANDO_VAGA_DESTINO',
            responseMessage: `Pedido de transferência registado com matrícula comprovada na ${details.studentClasse} (${details.studentTurma}). Consulta de vaga enviada para a Direção da escola de destino (${resolvedDestSchool}).`,
            resolvedBy: currentUser?.firstName
              ? `${currentUser.firstName} ${currentUser.lastName || ''}`.trim()
              : 'Direção Escolar',
            destinationSchoolName: resolvedDestSchool,
            details,
          });
          const updatedReq = vacRes.request || {
            ...res.request,
            status: 'AGUARDANDO_VAGA_DESTINO' as QuickServiceStatus,
            destinationSchoolName: resolvedDestSchool,
            details,
          };
          setRequests((prev) => [updatedReq, ...prev.filter((r) => r.id !== updatedReq.id)]);
          setIsDirectEmitModalOpen(false);
          showToast?.(
            `Consulta de vaga enviada para "${resolvedDestSchool}". A Guia será liberada após confirmação da vaga!`
          );
        } else {
          await updateQuickRequestStatus(res.request.id, {
            status: 'CONCLUIDO',
            responseMessage: 'Documento oficial emitido com matrícula e pauta verificadas pela Direção Escolar.',
            resolvedBy: currentUser?.firstName
              ? `${currentUser.firstName} ${currentUser.lastName || ''}`.trim()
              : 'Direção Escolar',
            details,
          });
          const updatedReq: QuickServiceRequest = {
            ...res.request,
            status: 'CONCLUIDO',
            details,
          };
          setRequests((prev) => [updatedReq, ...prev.filter((r) => r.id !== updatedReq.id)]);
          setIsDirectEmitModalOpen(false);
          setDocModalInitialMode('emissao');
          setDocumentModalRequest(updatedReq);
          showToast?.(`${title} gerado com sucesso!`);
        }
      } else {
        showToast?.(res.error || 'Erro ao emitir o documento.');
      }
    } catch (err) {
      console.error('[QuickServices] Erro na emissão direta do documento:', err);
      showToast?.('Erro ao emitir o documento.');
    } finally {
      setIsSubmittingDirect(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Header Card */}
      <SoftCard padding="md" className="space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold text-[#232529] tracking-tight">
              {isDirectorOnly
                ? 'Serviços Rápidos da Direcção Escolar'
                : 'Serviços Rápidos e Despachos'}
            </h1>
            <p className="text-xs sm:text-sm text-[#6E6E73] mt-1">
              {isDirectorOnly
                ? 'Emissão rápida de boletins, matrículas, transferências e resposta às solicitações da escola.'
                : 'Gestão centralizada de solicitações escolares, declarações e despachos administrativos.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenNewRequestModal && (
              <button
                type="button"
                onClick={onOpenNewRequestModal}
                className="btn--secondary text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                title="Registar nova solicitação de cidadão/utente"
              >
                <span>+ Novo Pedido</span>
              </button>
            )}

            <button
              type="button"
              onClick={loadRequests}
              disabled={isLoading}
              className="btn--secondary text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Actualizar</span>
            </button>

            {isMasterAdmin && onNavigateToDeclaracaoEfectividade && (
              <button
                type="button"
                onClick={onNavigateToDeclaracaoEfectividade}
                className="btn--secondary text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <span>Emitir Efectividade</span>
              </button>
            )}

            {isMasterAdmin && (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                disabled={isLoading}
                className="px-4 py-2 bg-[#F2F2F7] hover:bg-rose-100 border border-[#f75142]/25 text-[#f75142] font-semibold text-xs rounded-full inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ml-auto"
                title="Zerar e eliminar permanentemente todos os pedidos"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Zerar Pedidos</span>
              </button>
            )}
          </div>
        </div>

        {/* Direct Document Emission Action Bar */}
        <div className="pt-4 border-t border-[#E8E8ED] flex flex-wrap items-center gap-2.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#6E6E73] mr-1">
            Emissão Directa:
          </span>
          <button
            type="button"
            onClick={() => handleOpenDirectEmit('BOLETIM_NOTAS')}
            className="px-4 py-2 rounded-full bg-[#f75142] hover:bg-[#f75142] text-white font-semibold text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Emitir Boletim de Notas</span>
          </button>

          <button
            type="button"
            onClick={() => handleOpenDirectEmit('DECLARACAO_MATRICULA')}
            className="px-4 py-2 rounded-full bg-white hover:bg-[#F2F2F7] border border-[#E8E8ED] text-[#232529] font-semibold text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <FileCheck className="w-3.5 h-3.5 text-[#6E6E73]" />
            <span>Emitir Matrícula / Frequência</span>
          </button>

          <button
            type="button"
            onClick={() => handleOpenDirectEmit('GUIA_TRANSFERENCIA')}
            className="px-4 py-2 rounded-full bg-white hover:bg-[#F2F2F7] border border-[#E8E8ED] text-[#232529] font-semibold text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <ArrowRightLeft className="w-3.5 h-3.5 text-[#6E6E73]" />
            <span>Nova Transferência / Vaga</span>
          </button>
        </div>
      </SoftCard>

      {/* Explicit Confirmation Modal for Zerar Pedidos */}
      {isMasterAdmin && (
        <ConfirmDestructiveAction
          isOpen={confirmClearAll}
          onClose={() => setConfirmClearAll(false)}
          onConfirm={handleClearAll}
          title="Zerar Todos os Pedidos"
          description="Tem a certeza de que deseja eliminar permanentemente todos os pedidos registados no balcão de serviços rápidos?"
          confirmLabel="Sim, Zerar Pedidos"
          busyLabel="A eliminar..."
        />
      )}

      {/* Mode Switcher: Origin School Requests vs Incoming Transfer Vacancy Consultations */}
      <div className="bg-[#F2F2F7] rounded-full p-1 border border-[#E8E8ED] flex flex-wrap items-center gap-1 w-full sm:w-fit">
        <button
          type="button"
          onClick={() => setManagementTab('PEDIDOS_ORIGEM')}
          className={`px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            managementTab === 'PEDIDOS_ORIGEM'
              ? 'bg-white text-[#232529] shadow-2xs'
              : 'text-[#6E6E73] hover:text-[#232529]'
          }`}
        >
          <School className="w-4 h-4" />
          <span>Pedidos da Minha Escola ({originScopedRequests.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setManagementTab('CONSULTAS_VAGA_DESTINO')}
          className={`px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            managementTab === 'CONSULTAS_VAGA_DESTINO'
              ? 'bg-white text-[#232529] shadow-2xs'
              : 'text-[#6E6E73] hover:text-[#232529]'
          }`}
        >
          <ArrowRightLeft className="w-4 h-4" />
          <span>Vagas Solicitadas (Destino) ({destinationVacancyRequests.length})</span>
          {pendingIncomingVacancyCount > 0 && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#f75142] text-white tabular-nums">
              {pendingIncomingVacancyCount}
            </span>
          )}
        </button>
      </div>

      {/* Metric Stat Cards — 4 uniform clean KPI cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div
          onClick={() => {
            setStatusFilter('TODOS');
            setTypeFilter('TODOS');
          }}
          className="bg-white rounded-[20px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 flex flex-col justify-between text-left cursor-pointer hover:bg-[#F2F2F7] transition-colors"
        >
          <span className="text-xs font-medium text-[#6E6E73]">Total de Pedidos</span>
          <span className="tabular-nums text-3xl font-bold text-[#232529] tracking-tight mt-1">
            {counts.total}
          </span>
        </div>

        <div
          onClick={() => setStatusFilter('PENDENTE')}
          className={`bg-white rounded-[20px] border p-5 flex flex-col justify-between text-left cursor-pointer hover:bg-[#F2F2F7] transition-colors ${
            statusFilter === 'PENDENTE' ? 'border-[#f75142] ring-2 ring-[#f75142]/15' : 'border-[#E8E8ED]'
          }`}
        >
          <span className="text-xs font-medium text-[#6E6E73]">Pendentes</span>
          <span className={`tabular-nums text-3xl font-bold tracking-tight mt-1 ${counts.pendentes > 0 ? 'text-[#f75142]' : 'text-[#232529]'}`}>
            {counts.pendentes}
          </span>
        </div>

        <div
          onClick={() => setStatusFilter('EM_ANALISE')}
          className={`bg-white rounded-[20px] border p-5 flex flex-col justify-between text-left cursor-pointer hover:bg-[#F2F2F7] transition-colors ${
            statusFilter === 'EM_ANALISE' ? 'border-[#f75142] ring-2 ring-[#f75142]/15' : 'border-[#E8E8ED]'
          }`}
        >
          <span className="text-xs font-medium text-[#6E6E73]">Em Análise / Vagas</span>
          <span className="tabular-nums text-3xl font-bold text-[#232529] tracking-tight mt-1">
            {counts.emAnalise}
          </span>
        </div>

        <div
          onClick={() => setStatusFilter('CONCLUIDO')}
          className={`bg-white rounded-[20px] border p-5 flex flex-col justify-between text-left cursor-pointer hover:bg-[#F2F2F7] transition-colors ${
            statusFilter === 'CONCLUIDO' ? 'border-[#f75142] ring-2 ring-[#f75142]/15' : 'border-[#E8E8ED]'
          }`}
        >
          <span className="text-xs font-medium text-[#6E6E73]">Concluídos / Emitidos</span>
          <span className="tabular-nums text-3xl font-bold text-[#232529] tracking-tight mt-1">
            {counts.concluidos}
          </span>
        </div>
      </div>

      {/* Unified Search, Status Select & Service Type Filter Toolbar */}
      <div className="bg-white rounded-[20px] p-4 border border-[#E8E8ED] space-y-3">
        <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[#6E6E73] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Pesquisar protocolo, nome, telefone, aluno, escola ou B.I..."
              className="w-full pl-9 pr-8 py-2.5 bg-white border border-[#E8E8ED] rounded-[12px] text-xs sm:text-sm text-[#232529] placeholder:text-[#6E6E73] focus:border-[#f75142] outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6E6E73] hover:text-[#232529] cursor-pointer"
                aria-label="Limpar pesquisa"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-2 bg-white border border-[#E8E8ED] rounded-[12px] px-3 py-2.5">
              <Filter className="w-3.5 h-3.5 text-[#6E6E73] shrink-0" />
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                aria-label="Filtrar por estado"
                className="bg-transparent text-xs font-semibold text-[#232529] outline-none cursor-pointer pr-1"
              >
                <option value="TODOS">Todos os Estados</option>
                <option value="PENDENTE">Pendentes</option>
                <option value="EM_ANALISE">Em Análise</option>
                <option value="AGUARDANDO_VAGA_DESTINO">Aguardando Vaga</option>
                <option value="VAGA_CONFIRMADA">Vaga Confirmada</option>
                <option value="SEM_VAGA_DESTINO">Sem Vaga</option>
                <option value="CONCLUIDO">Concluídos</option>
                <option value="REJEITADO">Indeferidos</option>
                <option value="CANCELADO">Cancelados</option>
              </select>
            </div>

            {(searchQuery || statusFilter !== 'TODOS' || typeFilter !== 'TODOS') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('TODOS');
                  setTypeFilter('TODOS');
                }}
                className="px-4 py-2 rounded-full border border-[#E8E8ED] bg-white hover:bg-[#F2F2F7] text-xs font-semibold text-[#232529] cursor-pointer whitespace-nowrap shrink-0"
              >
                Limpar
              </button>
            )}
          </div>
        </div>

        {managementTab === 'PEDIDOS_ORIGEM' && (
          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#E8E8ED]">
            <button
              type="button"
              onClick={() => setTypeFilter('TODOS')}
              className={`filter-chip whitespace-nowrap shrink-0 rounded-full ${typeFilter === 'TODOS' ? 'is-active' : ''}`}
            >
              Todos os Serviços ({counts.total})
            </button>

            {!isDirectorOnly && (
              <>
                <button
                  type="button"
                  onClick={() => setTypeFilter('DECLARACAO_EFECTIVIDADE')}
                  className={`filter-chip whitespace-nowrap shrink-0 ${
                    typeFilter === 'DECLARACAO_EFECTIVIDADE' ? 'is-active' : ''
                  }`}
                >
                  Efectividade ({counts.efectividade})
                </button>

                <button
                  type="button"
                  onClick={() => setTypeFilter('DECLARACAO_SERVICO')}
                  className={`filter-chip whitespace-nowrap shrink-0 ${
                    typeFilter === 'DECLARACAO_SERVICO' ? 'is-active' : ''
                  }`}
                >
                  Declaração de Serviço ({counts.servico})
                </button>

                <button
                  type="button"
                  onClick={() => setTypeFilter('GUIA_FERIAS')}
                  className={`filter-chip whitespace-nowrap shrink-0 ${
                    typeFilter === 'GUIA_FERIAS' ? 'is-active' : ''
                  }`}
                >
                  Guia de Férias ({counts.ferias})
                </button>

                <button
                  type="button"
                  onClick={() => setTypeFilter('GUIA_COLOCACAO')}
                  className={`filter-chip whitespace-nowrap shrink-0 ${
                    typeFilter === 'GUIA_COLOCACAO' ? 'is-active' : ''
                  }`}
                >
                  Guia de Colocação ({counts.colocacao})
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setTypeFilter('BOLETIM_NOTAS')}
              className={`filter-chip whitespace-nowrap shrink-0 ${
                typeFilter === 'BOLETIM_NOTAS' ? 'is-active' : ''
              }`}
            >
              Boletins de Notas ({counts.boletins})
            </button>

            <button
              type="button"
              onClick={() => setTypeFilter('DECLARACAO_MATRICULA')}
              className={`filter-chip whitespace-nowrap shrink-0 ${
                typeFilter === 'DECLARACAO_MATRICULA' ? 'is-active' : ''
              }`}
            >
              Matrículas & Frequência ({counts.matriculas})
            </button>

            <button
              type="button"
              onClick={() => setTypeFilter('GUIA_TRANSFERENCIA')}
              className={`filter-chip whitespace-nowrap shrink-0 ${
                typeFilter === 'GUIA_TRANSFERENCIA' ? 'is-active' : ''
              }`}
            >
              Transferências ({counts.transferencias})
            </button>
          </div>
        )}
      </div>

      {/* Requests List */}
      {isLoading && requests.length === 0 ? (
        <QuickRequestsListSkeleton />
      ) : displayedRequests.length === 0 ? (
        <div className="bg-white rounded-[14px] p-12 border border-[#e8e8ea] text-center space-y-3">
          <h3 className="text-base font-semibold text-[#232529]">
            {managementTab === 'CONSULTAS_VAGA_DESTINO'
              ? 'Nenhuma consulta de vaga de transferência recebida para esta escola'
              : 'Nenhuma solicitação encontrada com os filtros actuais'}
          </h3>
          <p className="text-xs text-[#52606d] max-w-md mx-auto">
            {managementTab === 'CONSULTAS_VAGA_DESTINO'
              ? 'Quando outra escola enviar um pedido de consulta de vaga para transferir um aluno para a sua instituição, ele aparecerá aqui para validação de vagas por turma.'
              : searchQuery || statusFilter !== 'TODOS' || typeFilter !== 'TODOS'
              ? 'Foram aplicados filtros de pesquisa que restringiram os resultados.'
              : 'Nenhum pedido foi registado ainda na base de dados.'}
          </p>
          {(searchQuery || statusFilter !== 'TODOS' || typeFilter !== 'TODOS') && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('TODOS');
                setTypeFilter('TODOS');
              }}
              className="btn--secondary text-xs"
            >
              Limpar Filtros
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {paginatedRequests.map((req) => {
            const cleanPhone = (req.requesterPhone || '').replace(/\D/g, '');
            const fullPhone = cleanPhone.startsWith('244') ? cleanPhone : `244${cleanPhone}`;
            const details = req.details || {};
            const isStudentService = STUDENT_ACADEMIC_SERVICES.includes(req.serviceType);
            const precomputed = visibleRequestChecksMap.get(req.id);
            const enrollmentCheck = precomputed?.enrollmentCheck ?? null;
            const boletimGradesPreview = precomputed?.boletimGradesPreview ?? null;

            const destSchoolName =
              req.destinationSchoolName ||
              details.destinationSchool ||
              (req.serviceType === 'GUIA_TRANSFERENCIA' ? details.purpose : '') ||
              '';

            const isDestinationDirectorForThisRequest =
              req.serviceType === 'GUIA_TRANSFERENCIA' &&
              (isMasterAdmin ||
                managementTab === 'CONSULTAS_VAGA_DESTINO' ||
                Boolean(
                  destSchoolName &&
                    activeDirectorSchoolName &&
                    schoolsMatch(destSchoolName, activeDirectorSchoolName)
                ));

            const isTransferAwaitingVacancy =
              req.serviceType === 'GUIA_TRANSFERENCIA' &&
              req.status !== 'VAGA_CONFIRMADA' &&
              req.status !== 'CONCLUIDO' &&
              !details.reservedTurma;

            const isCancelled = req.status === 'CANCELADO';

            const isEmissionBlocked =
              isCancelled ||
              (isStudentService && enrollmentCheck && !enrollmentCheck.isEnrolled) ||
              isTransferAwaitingVacancy;

            return (
              <div
                key={req.id}
                className={`bg-white rounded-[14px] p-5 border transition-colors space-y-4 ${
                  isCancelled ? 'border-red-200 bg-red-50/15' : 'border-[#e8e8ea] hover:border-[#d1d1d6]'
                }`}
              >
                {/* Zona 1: Header Limpo — Protocolo, Título, Badge Semântico e Metadados */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3.5 border-b border-[#e8e8ea]">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleCopyProtocol(req.protocol)}
                        className="font-mono font-semibold text-xs bg-[#f4f4f6] hover:bg-[#e8e8ea] text-[#232529] px-2.5 py-1 rounded-md inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                        title="Clique para copiar protocolo"
                      >
                        <span>{req.protocol}</span>
                        <Copy className="w-3 h-3 text-[#52606d]" />
                      </button>

                      <h3 className="text-base font-semibold text-[#232529]">{req.title}</h3>

                      {req.status === 'PENDENTE' && (
                        <StatusPill tone="warning">Pendente</StatusPill>
                      )}
                      {req.status === 'EM_ANALISE' && (
                        <StatusPill tone="warning">Em Análise</StatusPill>
                      )}
                      {req.status === 'AGUARDANDO_VAGA_DESTINO' && (
                        <StatusPill tone="warning">Aguardando Vaga na Escola Destino</StatusPill>
                      )}
                      {req.status === 'VAGA_CONFIRMADA' && (
                        <StatusPill tone="neutral" icon="check_circle">
                          Vaga Confirmada ({details.reservedTurma || 'Turma Reservada'})
                        </StatusPill>
                      )}
                      {req.status === 'SEM_VAGA_DESTINO' && (
                        <StatusPill tone="alert-soft">Sem Vaga na Escola Destino</StatusPill>
                      )}
                      {req.status === 'CONCLUIDO' && (
                        <StatusPill tone="neutral" icon="task_alt">
                          Concluído / Emitido
                        </StatusPill>
                      )}
                      {req.status === 'REJEITADO' && (
                        <StatusPill tone="alert-soft">Indeferido / Rejeitado</StatusPill>
                      )}
                      {req.status === 'CANCELADO' && (
                        <StatusPill tone="alert-soft">Cancelado pelo Requerente</StatusPill>
                      )}
                    </div>

                    <div className="text-xs text-[#6E6E73] mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
                      <span className="numeric tabular-nums">
                        Submetido: {new Date(req.createdAt).toLocaleDateString('pt-AO')} às{' '}
                        {new Date(req.createdAt).toLocaleTimeString('pt-AO', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      {req.targetSchoolName && (
                        <span className="font-medium text-[#232529]">
                          Origem: {req.targetSchoolName}
                        </span>
                      )}
                      {destSchoolName && req.serviceType === 'GUIA_TRANSFERENCIA' && (
                        <span className="font-semibold text-[#232529]">
                          Destino: {destSchoolName}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {isCancelled && (
                  <div className="rounded-[10px] p-3.5 border border-red-200 bg-red-50/70 text-xs text-red-900 flex items-start gap-2.5">
                    <Ban className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-bold">Pedido Cancelado pelo Requerente</div>
                      <p className="text-[11px] mt-0.5">
                        {details.cancelReason || details.responseMessage || 'O requerente cancelou este pedido antes da emissão final.'}
                      </p>
                    </div>
                  </div>
                )}

                {/* Banner de Verificação Automática de Matrícula / Vínculo Escolar */}
                {isStudentService && enrollmentCheck && (
                  <div
                    className={`rounded-[10px] p-3.5 border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      enrollmentCheck.isEnrolled
                        ? 'bg-slate-50 border-slate-300 text-[#232529]'
                        : 'bg-red-50/80 border-red-200 text-red-950'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      {enrollmentCheck.isEnrolled ? (
                        <CheckCircle2 className="w-4 h-4 text-[#232529] shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      )}
                      <div className="space-y-0.5">
                        <div className="font-bold">
                          {enrollmentCheck.isEnrolled
                            ? `Matrícula Comprovada na Escola, ${enrollmentCheck.classe} (${enrollmentCheck.turma}, ${enrollmentCheck.turno}, ${enrollmentCheck.sala})`
                            : 'Emissão Bloqueada — Aluno Não Consta como Matriculado nesta Escola'}
                        </div>
                        <p className="text-[11px] opacity-90">
                          {enrollmentCheck.isEnrolled
                            ? `Vínculo confirmado nos registos da turma (${enrollmentCheck.matchedName}), N.º Matrícula/Processo: ${enrollmentCheck.codigoMatricula}`
                            : enrollmentCheck.reason}
                        </p>
                      </div>
                    </div>

                    {!enrollmentCheck.isEnrolled && req.status !== 'REJEITADO' && (
                      <button
                        type="button"
                        onClick={() => handleAutoRejectUnenrolled(req, enrollmentCheck.reason)}
                        className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white font-bold text-xs rounded-lg flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>Indeferir Automaticamente (Sem Matrícula)</span>
                      </button>
                    )}
                  </div>
                )}

                {/* Resumo Automático das Notas Extraídas das Mini-Pautas e Pauta da Turma (Para Boletins) */}
                {req.serviceType === 'BOLETIM_NOTAS' &&
                  enrollmentCheck?.isEnrolled &&
                  boletimGradesPreview && (
                    <div className="rounded-[10px] p-3.5 bg-slate-50 border border-slate-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        <BookOpen className="w-4 h-4 text-[#232529] shrink-0 mt-0.5" />
                        <div>
                          <div className="font-bold text-[#232529]">
                            Notas Puxadas Automaticamente das Mini-Pautas & Pauta da Turma ({details.trimestre || '1º Trimestre'})
                          </div>
                          <p className="text-[11px] text-[#52606d] mt-0.5">
                            {boletimGradesPreview.launchedDisciplinesCount} de{' '}
                            {boletimGradesPreview.totalDisciplinesCount} disciplinas com notas lançadas pelos professores, 
                            <strong>Média Geral: {boletimGradesPreview.overallAverage}</strong> (
                            {boletimGradesPreview.gradingScaleLabel}), Situação:{' '}
                            <strong>{boletimGradesPreview.academicStatus}</strong>
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleOpenOfficialDocumentWithVerification(req, enrollmentCheck)}
                        className="px-3 py-1.5 bg-[#f75142] hover:bg-[#f75142] text-white font-semibold text-xs rounded-lg flex items-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Ver / Imprimir Boletim Real</span>
                      </button>
                    </div>
                  )}

                {/* Painel do Fluxo Inter-Escolar de Vaga para Transferência */}
                {req.serviceType === 'GUIA_TRANSFERENCIA' && (
                  <div
                    className={`rounded-[10px] p-3.5 border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      req.status === 'VAGA_CONFIRMADA' || details.reservedTurma
                        ? 'bg-slate-50 border-[#E8E8ED] text-[#232529]'
                        : req.status === 'SEM_VAGA_DESTINO'
                        ? 'bg-red-50/80 border-red-200 text-red-950'
                        : 'bg-slate-50 border-slate-300 text-slate-900'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="font-bold flex items-center gap-1.5">
                        <ArrowRightLeft className="w-4 h-4 shrink-0" />
                        <span>
                          {req.status === 'VAGA_CONFIRMADA' || details.reservedTurma
                            ? `Vaga Confirmada na Escola Destino (${destSchoolName}), Lugar Reservado na ${details.reservedTurma} (${details.reservedTurno || 'Manhã'}, ${details.reservedSala || 'Sala 1'})`
                            : req.status === 'SEM_VAGA_DESTINO'
                            ? `Pedido Recusado pela Escola Destino (${destSchoolName}) — Sem Vagas Disponíveis`
                            : req.status === 'AGUARDANDO_VAGA_DESTINO'
                            ? `Aguardando Validação de Vaga por Turma na Escola Destino (${destSchoolName})`
                            : `Passo Obrigatório: Consultar Disponibilidade de Vaga na Escola Destino (${destSchoolName})`}
                        </span>
                      </div>
                      <p className="text-[11px] opacity-90">
                        {req.status === 'VAGA_CONFIRMADA' || details.reservedTurma
                          ? `Confirmado por ${details.vacancyRespondedBy || 'Direção da Escola Destino'}. ${details.vacancyNotes || ''} A Guia de Transferência já pode ser emitida e comunicada ao encarregado.`
                          : req.status === 'SEM_VAGA_DESTINO'
                          ? `Motivo: ${details.vacancyNotes || 'Turmas da classe pretendida sem vagas disponíveis.'} Comunique a resposta ao encarregado de educação.`
                          : req.status === 'AGUARDANDO_VAGA_DESTINO'
                          ? `Solicitação enviada por ${details.vacancyRequestedBy || 'Direção da Escola de Origem'}. O Director da escola de destino deve validar as vagas por turma e reservar o lugar.`
                          : 'Antes de emitir a Guia de Transferência, envie o pedido de consulta de vaga à escola pretendida.'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {(req.status === 'VAGA_CONFIRMADA' || details.reservedTurma) && (
                        <button
                          type="button"
                          onClick={() => handleOpenNotifyModal(req, 'TRANSFERENCIA_ACEITE')}
                          className="px-3 py-1.5 bg-[#f75142] hover:bg-[#f75142] text-white font-bold text-xs rounded-lg cursor-pointer"
                        >
                          Enviar Aceitação ao Encarregado
                        </button>
                      )}
                      {req.status === 'SEM_VAGA_DESTINO' && (
                        <button
                          type="button"
                          onClick={() => handleOpenNotifyModal(req, 'TRANSFERENCIA_NEGADA')}
                          className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white font-bold text-xs rounded-lg cursor-pointer"
                        >
                          Comunicar Negativa ao Encarregado
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Resumo Estruturado do Pedido + Barra de Ações */}
                {(() => {
                  const recipientLabel =
                    req.targetRole === 'ADMIN'
                      ? 'Direcção Municipal da Educação do Quêssua'
                      : req.targetSchoolName || activeDirectorSchoolName;
                  const summaryFields: Array<{ label: string; value: string; tone?: 'red' | 'blue' | 'bold' }> = [
                    {
                      label: 'Requerente',
                      value: `${details.tratamento ? `${details.tratamento} ` : ''}${req.requesterName}`,
                      tone: 'bold',
                    },
                    {
                      label: 'Contacto',
                      value: [req.requesterPhone, req.requesterEmail].filter(Boolean).join(', ') || '—',
                    },
                    {
                      label: 'Entidade Destino',
                      value: recipientLabel,
                    },
                  ];

                  if (isStudentService) {
                    summaryFields.push({
                      label: 'Aluno(a)',
                      value: details.studentName || req.requesterName,
                      tone: 'bold',
                    });
                    summaryFields.push({
                      label: 'Classe / Turma / Matrícula',
                      value:
                        [
                          enrollmentCheck?.classe || details.studentClasse,
                          enrollmentCheck?.turma || details.studentTurma,
                          enrollmentCheck?.codigoMatricula || details.studentBiOrProcesso,
                        ]
                          .filter(Boolean)
                          .join(', ') || '—',
                    });
                    if (req.serviceType === 'BOLETIM_NOTAS' && details.trimestre) {
                      summaryFields.push({ label: 'Trimestre', value: details.trimestre });
                    }
                    if (req.serviceType === 'GUIA_TRANSFERENCIA') {
                      summaryFields.push({
                        label: 'Escola Destino / Vaga',
                        value: `${destSchoolName || 'Instituição pretendida'}${
                          details.reservedTurma
                            ? ` (${details.reservedTurma}, ${details.reservedTurno || 'Manhã'})`
                            : ''
                        }`,
                      });
                    }
                  } else {
                    if (details.employeeBi || details.employeeAgente) {
                      summaryFields.push({
                        label: 'N.º Agente / B.I.',
                        value: [
                          details.employeeAgente ? `Ag. ${details.employeeAgente}` : '',
                          details.employeeBi ? `B.I. ${details.employeeBi}` : '',
                        ]
                          .filter(Boolean)
                          .join(', '),
                      });
                    }
                    if (details.funcao || details.employeeCategory || details.grau) {
                      summaryFields.push({
                        label: 'Função / Categoria / Grau',
                        value: [
                          details.funcao || details.sigreServico?.profissao || details.sigreGuiaFerias?.funcao,
                          details.employeeCategory,
                          details.grau,
                        ]
                          .filter(Boolean)
                          .join(', '),
                      });
                    }
                    if (details.employeeSchoolOrDepartment || req.targetSchoolName) {
                      summaryFields.push({
                        label: 'Local de Serviço',
                        value:
                          details.employeeSchoolOrDepartment || req.targetSchoolName || 'Direcção Municipal',
                      });
                    }
                    if (req.serviceType === 'DECLARACAO_SERVICO' && details.sigreServico) {
                      summaryFields.push({
                        label: 'Banco / Conta / Salário',
                        value: [
                          details.sigreServico.bancoFinal || details.sigreServico.banco,
                          details.sigreServico.conta,
                          details.sigreServico.salarioFormatado
                            ? `${details.sigreServico.salarioFormatado} Kz`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(', '),
                      });
                    }
                    if (req.serviceType === 'GUIA_FERIAS' && details.sigreGuiaFerias) {
                      summaryFields.push({
                        label: 'Licença / Período',
                        value: `${details.sigreGuiaFerias.tipolic} (${details.sigreGuiaFerias.dias} dias, ${details.sigreGuiaFerias.ini} a ${details.sigreGuiaFerias.fim})`,
                      });
                    }
                  }

                  if (details.purpose && req.serviceType !== 'GUIA_TRANSFERENCIA') {
                    summaryFields.push({ label: 'Finalidade', value: details.purpose });
                  }
                  if (details.notes) {
                    summaryFields.push({ label: 'Observações', value: details.notes });
                  }

                  return (
                    <>
                      <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-3 bg-[#F2F2F7] border border-[#e8e8ea] rounded-xl p-4 m-0">
                        {summaryFields.map((field) => (
                          <div key={field.label} className="min-w-0">
                            <dt className="text-[11px] font-bold uppercase tracking-wider text-[#52606d]">
                              {field.label}
                            </dt>
                            <dd
                              className={`m-0 mt-0.5 text-xs sm:text-sm break-words ${
                                field.tone === 'bold'
                                  ? 'font-bold text-[#232529]'
                                  : 'font-medium text-[#1e293b]'
                              }`}
                            >
                              {field.value}
                            </dd>
                          </div>
                        ))}
                      </dl>

                      {/* Card Footer Action Bar */}
                      <div className="pt-3 border-t border-[#e8e8ea] flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-3 text-xs text-[#52606d]">
                          <a
                            href={`https://wa.me/${fullPhone}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-[#232529] hover:text-slate-900 font-semibold hover:underline"
                          >
                            <Phone className="w-3.5 h-3.5" />
                            <span>WhatsApp: {req.requesterPhone}</span>
                          </a>
                          {req.requesterEmail && (
                            <span className="inline-flex items-center gap-1">
                              <Mail className="w-3.5 h-3.5" />
                              <span>{req.requesterEmail}</span>
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleOpenIncomingFormalDocument(req)}
                            className="px-3 py-2 bg-[#f75142] hover:bg-[#f75142] text-white font-semibold text-xs rounded-full inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Documento Formal</span>
                          </button>

                          {(isMasterAdmin || activeRole === 'diretor') && (
                            <button
                              type="button"
                              onClick={() => setEditingRequest(req)}
                              className="px-3 py-2 bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] font-semibold text-xs rounded-full inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0"
                              title="Editar informações do pedido e dados do documento"
                            >
                              <Edit3 className="w-3.5 h-3.5 text-[#f75142]" />
                              <span>Editar Pedido</span>
                            </button>
                          )}

                          {!isCancelled &&
                            req.serviceType === 'GUIA_TRANSFERENCIA' &&
                            enrollmentCheck?.isEnrolled &&
                            (req.status === 'PENDENTE' || req.status === 'EM_ANALISE') && (
                              <button
                                type="button"
                                onClick={() => handleRequestVacancyFromDestination(req, enrollmentCheck)}
                                className="px-3 py-2 bg-[#f75142] hover:bg-[#f75142] text-white font-semibold text-xs rounded-[10px] inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0"
                              >
                                <ArrowRightLeft className="w-3.5 h-3.5" />
                                <span>Solicitar Vaga</span>
                              </button>
                            )}

                          {!isCancelled &&
                            req.serviceType === 'GUIA_TRANSFERENCIA' &&
                            isDestinationDirectorForThisRequest &&
                            req.status !== 'CONCLUIDO' && (
                              <button
                                type="button"
                                onClick={() => handleOpenVacancyValidationModal(req)}
                                className="px-3 py-2 bg-[#f75142] hover:bg-[#f75142] text-white font-semibold text-xs rounded-[10px] inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0"
                              >
                                <Users className="w-3.5 h-3.5" />
                                <span>Validar Vagas</span>
                              </button>
                            )}

                          <button
                            type="button"
                            disabled={Boolean(isEmissionBlocked)}
                            onClick={() =>
                              handleOpenOfficialDocumentWithVerification(req, enrollmentCheck || undefined)
                            }
                            title={
                              isCancelled
                                ? 'Pedido cancelado pelo requerente'
                                : !enrollmentCheck?.isEnrolled && isStudentService
                                ? 'Emissão bloqueada: Aluno não matriculado nesta escola'
                                : isTransferAwaitingVacancy
                                ? 'Aguarde a confirmação de vaga pela Escola de Destino antes de emitir a Guia'
                                : 'Emitir Documento Oficial A4'
                            }
                            className={`btn--secondary text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                              isEmissionBlocked ? 'opacity-45 cursor-not-allowed' : ''
                            }`}
                          >
                            <Printer className="w-3.5 h-3.5 text-[#52606d]" />
                            <span>
                              {req.serviceType === 'BOLETIM_NOTAS'
                                ? 'Emitir Boletim'
                                : req.serviceType === 'GUIA_TRANSFERENCIA'
                                ? 'Emitir Guia'
                                : 'Emitir Documento'}
                            </span>
                          </button>

                          {!isCancelled && (
                            <button
                              type="button"
                              onClick={() =>
                                handleOpenNotifyModal(
                                  req,
                                  req.serviceType === 'GUIA_TRANSFERENCIA' && req.status === 'VAGA_CONFIRMADA'
                                    ? 'TRANSFERENCIA_ACEITE'
                                    : req.serviceType === 'GUIA_TRANSFERENCIA' && req.status === 'SEM_VAGA_DESTINO'
                                    ? 'TRANSFERENCIA_NEGADA'
                                    : 'LEVANTAMENTO'
                                )
                              }
                              className="btn--secondary text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                            >
                              <MessageSquare className="w-3.5 h-3.5 text-[#52606d]" />
                              <span>Responder</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>
            );
          })}

          {displayedRequests.length > REQUESTS_PAGE_SIZE && (
            <div className="pt-2">
              <PaginationControls
                currentPage={currentPage}
                totalItems={displayedRequests.length}
                pageSize={REQUESTS_PAGE_SIZE}
                onPageChange={setCurrentPage}
                itemLabel="pedidos"
              />
            </div>
          )}

          {hasMoreArchive && (
            <div className="pt-3 flex justify-center">
              <button
                type="button"
                disabled={isLoadingMore}
                onClick={() => loadArchivePage(statusFilter, true)}
                className="px-5 py-2.5 rounded-full bg-white hover:bg-[#F2F2F7] border border-[#E8E8ED] text-xs font-bold text-[#232529] shadow-xs flex items-center gap-2 transition-all cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingMore ? 'animate-spin' : ''}`} />
                <span>
                  {isLoadingMore
                    ? 'A carregar mais solicitações...'
                    : `Carregar mais solicitações (próximos ${PAGINATION_PAGE_SIZE})`}
                </span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Modal de Validação de Vagas por Turma e Reserva de Lugar (Director da Escola de Destino) */}
      {vacancyModalRequest && (
        <div className="fixed inset-0 z-[155] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="bg-white rounded-3xl p-6 sm:p-7 max-w-2xl w-full border border-slate-200 shadow-2xl space-y-5 animate-in fade-in zoom-in-95 duration-150 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between border-b border-slate-100 pb-4">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#232529] bg-slate-100 border border-slate-300 px-2.5 py-0.5 rounded-md">
                  Consulta Inter-Escolar de Vaga, {vacancyModalRequest.protocol}
                </span>
                <h3 className="text-lg font-bold text-[#232529] mt-1.5">
                  Validar Vagas por Turma & Reservar Lugar na Escola de Destino
                </h3>
                <p className="text-xs text-[#6E6E73] mt-0.5">
                  Aluno(a): <strong className="text-[#232529]">{vacancyModalRequest.details?.studentName}</strong> — Classe:{' '}
                  <strong className="text-[#232529]">
                    {vacancyModalRequest.details?.enrolledClasse ||
                      vacancyModalRequest.details?.studentClasse ||
                      '7ª Classe'}
                  </strong>{' '}
                  — Escola de Origem: <strong className="text-[#232529]">{vacancyModalRequest.targetSchoolName}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setVacancyModalRequest(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer p-1 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Disponibilidade de Vagas nas Turmas da{' '}
                  {vacancyModalRequest.details?.enrolledClasse ||
                    vacancyModalRequest.details?.studentClasse ||
                    '7ª Classe'}{' '}
                  ({vacancyModalRequest.destinationSchoolName || vacancyModalRequest.details?.destinationSchool || activeDirectorSchoolName})
                </label>
                <span className="text-[11px] text-slate-500 font-medium">
                  Capacidade máxima: 45 alunos / turma
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {destinationTurmaVacancies.map((item) => {
                  const isSelected = selectedVacancyTurma === item.turma;
                  const occupancyPercent = Math.min(
                    100,
                    Math.round((item.occupiedTotal / item.maxCapacity) * 100)
                  );
                  return (
                    <div
                      key={item.turma}
                      onClick={() => {
                        if (!item.isFull) setSelectedVacancyTurma(item.turma);
                      }}
                      className={`p-4 rounded-2xl border transition-all ${
                        item.isFull
                          ? 'bg-red-50/50 border-red-200 opacity-70 cursor-not-allowed'
                          : isSelected
                          ? 'bg-slate-100 border-2 border-[#232529] shadow-xs cursor-pointer'
                          : 'bg-slate-50 border-slate-200 hover:border-slate-300 cursor-pointer'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="font-bold text-sm text-[#232529]">
                          {item.turma} ({item.turno})
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                            !item.isFull
                              ? 'bg-[#f75142] text-white'
                              : 'bg-red-100 text-red-900'
                          }`}
                        >
                          {!item.isFull
                            ? `${item.availableVacancies} vagas livres`
                            : 'Lotação Esgotada'}
                        </span>
                      </div>

                      <div className="text-xs text-slate-600 flex items-center justify-between mb-2">
                        <span>{item.sala}</span>
                        <span className="font-mono font-semibold">
                          {item.occupiedTotal} / {item.maxCapacity} alunos
                        </span>
                      </div>

                      <div className="w-full h-2 bg-slate-200 rounded-sm overflow-hidden">
                        <div
                          className={`h-full rounded-sm ${
                            item.isFull
                              ? 'bg-red-600'
                              : occupancyPercent > 85
                              ? 'bg-[#f75142]'
                              : 'bg-[#f75142]'
                          }`}
                          style={{ width: `${occupancyPercent}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Observações / Despacho da Escola de Destino (Opcional)
              </label>
              <textarea
                rows={3}
                value={vacancyResponseNotes}
                onChange={(e) => setVacancyResponseNotes(e.target.value)}
                placeholder="Ex.: Vaga confirmada e lugar reservado na Turma A (Período da Manhã). O encarregado deverá apresentar a Guia de Transferência original na secretaria..."
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-slate-900 focus:bg-white focus:border-[#f75142] outline-none resize-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => handleConfirmOrRejectVacancy('REJECT')}
                disabled={isSubmittingVacancyResponse}
                className="px-4 py-2.5 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Ban className="w-4 h-4" />
                <span>Recusar Pedido (Sem Vaga Disponível)</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setVacancyModalRequest(null)}
                  className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => handleConfirmOrRejectVacancy('CONFIRM')}
                  disabled={
                    isSubmittingVacancyResponse ||
                    !destinationTurmaVacancies.some((t) => !t.isFull)
                  }
                  className="px-5 py-2.5 bg-[#f75142] hover:bg-[#f75142] text-white text-xs font-bold rounded-xl flex items-center gap-2 cursor-pointer shadow-xs disabled:opacity-50"
                >
                  {isSubmittingVacancyResponse ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>Confirmar Vaga e Reservar {selectedVacancyTurma}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Official Document Emission & Print Modal */}
      <OfficialDocumentModal
        isOpen={Boolean(documentModalRequest)}
        onClose={() => setDocumentModalRequest(null)}
        request={documentModalRequest}
        initialViewMode={docModalInitialMode}
        onEditRequest={
          isMasterAdmin || activeRole === 'diretor'
            ? (req) => setEditingRequest(req)
            : undefined
        }
        onOpenNotifyModal={(req) =>
          handleOpenNotifyModal(
            req,
            req.serviceType === 'GUIA_TRANSFERENCIA' ? 'TRANSFERENCIA_ACEITE' : 'LEVANTAMENTO'
          )
        }
        onMarkAsConcluidoAndNotify={async (req) => {
          const author = isMasterAdmin
            ? 'Belízio dos Santos (Administrador Central DME - dmedoquessua@gmail.com)'
            : `${currentUser?.firstName || 'Direção'} ${currentUser?.lastName || 'Escolar'}`.trim();
          const defaultMsg =
            req.serviceType === 'GUIA_TRANSFERENCIA'
              ? `Guia de Transferência Oficial (${req.protocol}) emitida após confirmação de vaga na escola de destino (${req.destinationSchoolName || req.details?.destinationSchool || req.details?.purpose}) na ${req.details?.reservedTurma || 'Turma A'}. Disponível para levantamento na Secretaria.`
              : `Documento oficial referente ao protocolo ${req.protocol} foi emitido com sucesso e autenticado pela Direção Escolar. Encontra-se pronto para levantamento presencial na nossa instituição.`;

          await updateQuickRequestStatus(req.id, {
            status: 'CONCLUIDO',
            responseMessage: defaultMsg,
            resolvedBy: author,
          });

          setRequests((prev) =>
            prev.map((r) =>
              r.id === req.id
                ? {
                    ...r,
                    status: 'CONCLUIDO',
                    details: {
                      ...r.details,
                      responseMessage: defaultMsg,
                      resolvedBy: author,
                      resolvedAt: new Date().toISOString(),
                    },
                  }
                : r
            )
          );

          if (showToast) {
            showToast(`Documento emitido e registado como Concluído!`);
          }
        }}
      />

      {/* Notify & Pickup Modal */}
      {notifyModalRequest && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="bg-white rounded-3xl p-6 sm:p-7 max-w-xl w-full border border-slate-200 shadow-2xl space-y-5 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <span className="font-mono text-xs font-bold bg-[#F2F2F7] text-[#232529] px-2.5 py-0.5 rounded-full">
                  {notifyModalRequest.protocol}
                </span>
                <h3 className="text-lg font-bold text-[#232529] mt-1">
                  Responder ao Encarregado / Requerente
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Destinatário: <strong>{notifyModalRequest.requesterName}</strong> (
                  {notifyModalRequest.requesterPhone})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNotifyModalRequest(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer p-1 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Quick Template Presets */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                Modelos de Resposta Rápida
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => handleOpenNotifyModal(notifyModalRequest, 'LEVANTAMENTO')}
                  className="p-2.5 bg-slate-50 hover:bg-slate-100 text-[#232529] border border-slate-300 rounded-xl text-left font-bold transition-colors cursor-pointer flex items-center gap-2"
                >
                  <Building2 className="w-4 h-4 text-[#232529] shrink-0" />
                  <span>Levantamento na Secretaria</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleOpenNotifyModal(notifyModalRequest, 'TRANSFERENCIA_ACEITE')}
                  className="p-2.5 bg-slate-50 hover:bg-slate-100 text-[#232529] border border-slate-300 rounded-xl text-left font-bold transition-colors cursor-pointer flex items-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 text-[#232529] shrink-0" />
                  <span>Transferência Aceite (Vaga Confirmada)</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleOpenNotifyModal(notifyModalRequest, 'TRANSFERENCIA_NEGADA')}
                  className="p-2.5 bg-red-50 hover:bg-red-100 text-red-950 border border-red-200 rounded-xl text-left font-bold transition-colors cursor-pointer flex items-center gap-2"
                >
                  <Ban className="w-4 h-4 text-red-700 shrink-0" />
                  <span>Transferência Negada (Sem Vaga)</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleOpenNotifyModal(notifyModalRequest, 'COMPARECER')}
                  className="p-2.5 bg-slate-50 hover:bg-slate-100 text-slate-900 border border-slate-300 rounded-xl text-left font-bold transition-colors cursor-pointer flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-[#f75142] shrink-0" />
                  <span>Indeferir / Solicitar Comparência</span>
                </button>
              </div>
            </div>

            {/* Target Status Selection */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Actualizar Estado do Pedido
              </label>
              <select
                value={targetStatus}
                onChange={(e) => setTargetStatus(e.target.value as QuickServiceStatus)}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm font-bold text-slate-900 focus:bg-white focus:border-[#f75142] outline-none"
              >
                <option value="CONCLUIDO">Concluído (Deferido / Documento emitido)</option>
                <option value="AGUARDANDO_VAGA_DESTINO">Aguardando Vaga na Escola de Destino</option>
                <option value="VAGA_CONFIRMADA">Vaga Confirmada na Escola de Destino</option>
                <option value="SEM_VAGA_DESTINO">Sem Vaga na Escola de Destino</option>
                <option value="EM_ANALISE">Em Análise</option>
                <option value="PENDENTE">Pendente</option>
                <option value="REJEITADO">Indeferido / Rejeitado</option>
              </select>
            </div>

            {/* Message Textarea */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Mensagem Oficial ao Requerente (Visualizada na Consulta & Enviada por WhatsApp)</label>
              <textarea
                rows={5}
                value={notificationMessage}
                onChange={(e) => setNotificationMessage(e.target.value)}
                placeholder="Escreva a resposta formal ao encarregado de educação..."
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-slate-900 focus:bg-white focus:border-[#f75142] outline-none resize-none leading-relaxed"
                required
              />
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setNotifyModalRequest(null)}
                className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl cursor-pointer"
              >
                Cancelar
              </button>

              <div className="flex flex-wrap items-center gap-2">
                {notifyModalRequest.requesterPhone && (
                  <button
                    type="button"
                    onClick={() => handleSaveDispatchAndNotify(true)}
                    disabled={isDispatching || !notificationMessage.trim()}
                    className="px-4 py-2.5 bg-[#f75142] hover:bg-[#f75142] text-white text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Gravar & Abrir WhatsApp</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleSaveDispatchAndNotify(false)}
                  disabled={isDispatching || !notificationMessage.trim()}
                  className="px-5 py-2.5 bg-[#f75142] hover:bg-[#f75142] text-white text-xs font-bold rounded-xl flex items-center gap-2 cursor-pointer shadow-xs disabled:opacity-50"
                >
                  {isDispatching ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>Registar Resposta Oficial</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Direct Emission Modal for Allowed Academic Services (Boletim de Notas, Matrícula & Frequência, Transferência) */}
      {isDirectEmitModalOpen && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="bg-white rounded-3xl p-6 sm:p-7 max-w-xl w-full border border-slate-200 shadow-2xl space-y-5 animate-in fade-in zoom-in-95 duration-150 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#232529] bg-slate-100 border border-slate-300 px-2.5 py-0.5 rounded-md">
                  Serviços Rápidos, Comprovação de Matrícula Obrigatória
                </span>
                <h3 className="text-lg font-bold text-[#232529] mt-1.5">
                  {directServiceType === 'BOLETIM_NOTAS' && 'Emitir Boletim de Notas (Pautas da Turma)'}
                  {directServiceType === 'DECLARACAO_MATRICULA' && 'Emitir Declaração de Matrícula & Frequência'}
                  {directServiceType === 'GUIA_TRANSFERENCIA' && 'Iniciar Transferência & Consulta de Vaga'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsDirectEmitModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer p-1 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitDirectEmit} className="space-y-4">
              {/* Selector between the 3 allowed student services */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Tipo de Serviço Escolar</label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setDirectServiceType('BOLETIM_NOTAS')}
                    className={`p-2.5 rounded-xl border text-xs font-bold text-center transition-colors cursor-pointer ${
                      directServiceType === 'BOLETIM_NOTAS'
                        ? 'bg-[#f75142] text-white border-[#232529]'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Boletim de Notas
                  </button>
                  <button
                    type="button"
                    onClick={() => setDirectServiceType('DECLARACAO_MATRICULA')}
                    className={`p-2.5 rounded-xl border text-xs font-bold text-center transition-colors cursor-pointer ${
                      directServiceType === 'DECLARACAO_MATRICULA'
                        ? 'bg-[#f75142] text-white border-[#232529]'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Matrícula & Frequência
                  </button>
                  <button
                    type="button"
                    onClick={() => setDirectServiceType('GUIA_TRANSFERENCIA')}
                    className={`p-2.5 rounded-xl border text-xs font-bold text-center transition-colors cursor-pointer ${
                      directServiceType === 'GUIA_TRANSFERENCIA'
                        ? 'bg-[#f75142] text-white border-[#232529]'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Guia de Transferência
                  </button>
                </div>
              </div>

              {/* Quick Selector from Enrolled Students in the School */}
              {schoolEnrolledStudents.length > 0 && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Selecionar Aluno Matriculado na Escola (Preenchimento Automático)
                  </label>
                  <select
                    defaultValue=""
                    onChange={(e) => handleSelectEnrolledStudentInModal(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:bg-white focus:border-[#f75142] outline-none"
                  >
                    <option value="">-- Escolha um aluno matriculado na escola ({schoolEnrolledStudents.length}) --</option>
                    {schoolEnrolledStudents.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.nomeCompleto || st.name}, {st.classe || '7ª Classe'} ({st.turma || 'Turma A'}), N.º {st.codigoMatricula || st.numeroDocumento || 'S/N'}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Nome Completo do Aluno(a)</label>
                  <input
                    type="text"
                    required
                    value={directStudentName}
                    onChange={(e) => setDirectStudentName(e.target.value)}
                    placeholder="Digite ou selecione o nome completo do aluno matriculado"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-slate-900 focus:bg-white focus:border-[#f75142] outline-none"
                  />
                </div>

                {/* Live Enrollment Verification Feedback inside Modal */}
                {directEnrollmentCheck && (
                  <div
                    className={`sm:col-span-2 p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
                      directEnrollmentCheck.isEnrolled
                        ? 'bg-slate-50 border-slate-300 text-[#232529]'
                        : 'bg-red-50 border-red-200 text-red-950'
                    }`}
                  >
                    {directEnrollmentCheck.isEnrolled ? (
                      <CheckCircle2 className="w-4 h-4 text-[#232529] shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <div className="font-bold">
                        {directEnrollmentCheck.isEnrolled
                          ? `Aluno Matriculado: ${directEnrollmentCheck.classe} (${directEnrollmentCheck.turma}, ${directEnrollmentCheck.turno})`
                          : 'Aluno Não Encontrado nos Registos de Matrícula desta Escola'}
                      </div>
                      <p className="text-[11px] opacity-90 mt-0.5">
                        {directEnrollmentCheck.isEnrolled
                          ? `Vínculo confirmado (${directEnrollmentCheck.matchedName}), N.º Matrícula: ${directEnrollmentCheck.codigoMatricula}`
                          : directEnrollmentCheck.reason}
                      </p>
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    B.I. ou N.º de Matrícula / Processo
                  </label>
                  <input
                    type="text"
                    value={directStudentBi}
                    onChange={(e) => setDirectStudentBi(e.target.value)}
                    placeholder="Ex.: MAT-2026-1001"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-slate-900 focus:bg-white focus:border-[#f75142] outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Classe</label>
                  <select
                    value={directStudentClasse}
                    onChange={(e) => setDirectStudentClasse(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-slate-900 focus:bg-white focus:border-[#f75142] outline-none"
                  >
                    {[
                      'Iniciação',
                      '1ª Classe',
                      '2ª Classe',
                      '3ª Classe',
                      '4ª Classe',
                      '5ª Classe',
                      '6ª Classe',
                      '7ª Classe',
                      '8ª Classe',
                      '9ª Classe',
                      '10ª Classe',
                      '11ª Classe',
                      '12ª Classe',
                    ].map((cl) => (
                      <option key={cl} value={cl}>
                        {cl}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Turma
                  </label>
                  <select
                    value={directStudentTurma}
                    onChange={(e) => setDirectStudentTurma(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-slate-900 focus:bg-white focus:border-[#f75142] outline-none"
                  >
                    {['Turma A', 'Turma B', 'Turma C', 'Turma D'].map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Período / Turno
                  </label>
                  <select
                    value={directStudentPeriodo}
                    onChange={(e) => setDirectStudentPeriodo(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-slate-900 focus:bg-white focus:border-[#f75142] outline-none"
                  >
                    <option value="Manhã">Manhã</option>
                    <option value="Tarde">Tarde</option>
                  </select>
                </div>

                {directServiceType === 'BOLETIM_NOTAS' && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Trimestre / Período Avaliativo (Puxado das Mini-Pautas)</label>
                    <select
                      value={directTrimestre}
                      onChange={(e) => setDirectTrimestre(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-slate-900 focus:bg-white focus:border-[#f75142] outline-none"
                    >
                      <option value="1º Trimestre">1º Trimestre</option>
                      <option value="2º Trimestre">2º Trimestre</option>
                      <option value="3º Trimestre">3º Trimestre</option>
                      <option value="Final do Ano Lectivo">Final do Ano Lectivo (Pauta Geral)</option>
                    </select>
                  </div>
                )}

                {directServiceType === 'DECLARACAO_MATRICULA' && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Finalidade da Declaração de Matrícula / Frequência</label>
                    <input
                      type="text"
                      required
                      value={directPurpose}
                      onChange={(e) => setDirectPurpose(e.target.value)}
                      placeholder="Ex.: Abono de Família / Comprovativo de Frequência Escolar"
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-slate-900 focus:bg-white focus:border-[#f75142] outline-none"
                    />
                  </div>
                )}

                {directServiceType === 'GUIA_TRANSFERENCIA' && (
                  <div className="sm:col-span-2 space-y-2">
                    <label className="block text-xs font-bold text-slate-700">
                      Escola de Destino Pretendida (Para Consulta de Vaga)</label>
                    <select
                      required
                      value={directDestinationSchool}
                      onChange={(e) => setDirectDestinationSchool(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-slate-900 focus:bg-white focus:border-[#f75142] outline-none"
                    >
                      <option value="">-- Selecione a Escola de Destino --</option>
                      {registeredSchools
                        .filter((s) => s.name !== activeDirectorSchoolName)
                        .map((s) => (
                          <option key={s.id} value={s.name}>
                            {s.name}
                          </option>
                        ))}
                      <option value="__OUTRA__">Outra Instituição de Ensino (Digitar nome)</option>
                    </select>

                    {directDestinationSchool === '__OUTRA__' && (
                      <input
                        type="text"
                        required
                        value={directCustomDestinationSchool}
                        onChange={(e) => setDirectCustomDestinationSchool(e.target.value)}
                        placeholder="Indique o nome da escola de destino"
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-slate-900 focus:bg-white focus:border-[#f75142] outline-none"
                      />
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Encarregado(a) de Educação
                  </label>
                  <input
                    type="text"
                    value={directGuardianName}
                    onChange={(e) => setDirectGuardianName(e.target.value)}
                    placeholder="Nome do Encarregado"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-slate-900 focus:bg-white focus:border-[#f75142] outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Telefone / WhatsApp
                  </label>
                  <input
                    type="text"
                    value={directGuardianPhone}
                    onChange={(e) => setDirectGuardianPhone(e.target.value)}
                    placeholder="9XX XXX XXX"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-slate-900 focus:bg-white focus:border-[#f75142] outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsDirectEmitModalOpen(false)}
                  className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={
                    isSubmittingDirect ||
                    Boolean(directEnrollmentCheck && !directEnrollmentCheck.isEnrolled)
                  }
                  className="px-5 py-2.5 bg-[#f75142] hover:bg-[#f75142] text-white text-xs font-bold rounded-xl flex items-center gap-2 cursor-pointer shadow-xs disabled:opacity-50"
                >
                  {isSubmittingDirect ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : directServiceType === 'GUIA_TRANSFERENCIA' ? (
                    <ArrowRightLeft className="w-4 h-4" />
                  ) : (
                    <Printer className="w-4 h-4" />
                  )}
                  <span>
                    {directServiceType === 'GUIA_TRANSFERENCIA'
                      ? 'Solicitar Vaga à Escola Destino'
                      : 'Gerar & Abrir Documento A4'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Admin / Director Edit Quick Service Request & Document Modal */}
      <EditQuickRequestModal
        isOpen={Boolean(editingRequest)}
        request={editingRequest}
        onClose={() => setEditingRequest(null)}
        showToast={showToast}
        onSaved={(updated) => {
          setRequests((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
          setDocumentModalRequest((prev) => (prev && prev.id === updated.id ? updated : prev));
          setEditingRequest(null);
        }}
      />
    </div>
  );
};

