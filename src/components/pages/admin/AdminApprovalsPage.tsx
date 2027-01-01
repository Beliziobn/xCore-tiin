import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ShieldCheck, CheckCircle2, XCircle, Clock, Search, Building2, RefreshCw, Check, X, Award, Eye, UserCheck, UserX, AlertTriangle, GraduationCap, Briefcase, LayoutGrid, List, FileCheck, Trash2 } from 'lucide-react';
import type {
  PendingApplication,
  AdminDirector,
  AdminSchool,
  PendingApprovalComplementaryData,
  AdminStaffRole,
  SchoolStaffRole,
} from '../../../types';
import type { CloudPageCursor } from '../../../utils/firestoreSync';
import { PaginationControls } from '../../PaginationControls';
import { getPendingApplications, approveApplicationAsync, rejectApplicationAsync, assignUserCargoAsync, syncApplicationsFromServer, syncArchivedApplicationsPage, getApplicationsCountsFromServer, deleteApplication, clearAllHomologatedData, schoolsMatch, deduplicateApplicationsList, normalizeSchoolText, OFFICIAL_DME_ADMIN_EMAIL } from '../../../utils/authApprovalStorage';
import {
  ADMIN_CARGO_PROFILES,
  SCHOOL_CARGO_PROFILES,
  inferAdminStaffRole,
  inferSchoolStaffRole,
} from '../../../utils/roleCargoService';
import { runWithActionProgress } from '../../../utils/actionProgress';
import { buildInitialDirectorDossier, saveDirector } from '../../../utils/directorStorage';
import { resolveCanonicalSchool, isPlaceholderSchoolName } from '../../../utils/schoolMatcher';
import {
  PAGINATION_PAGE_SIZE,
  type DashboardStats,
} from '../../../utils/firestoreSync';
import { Hero } from '../../Hero';
import { CapsulePillBarChart } from '../../charts/SigreCharts';
import { SigreDatePicker } from '../../ui/SigreDatePicker';
import { SigreIcon } from '../../ui/SigreIcon';
import { SigreCheckbox } from '../../ui/SigreCheckbox';
import { SigreAutoTextarea } from '../../ui/SigreAutoTextarea';
import { ModalShell } from '../../ui/SigrePrimitives';
import { useSaveFeedback } from '../../ui/SaveFeedbackProvider';
import { formatAngolaPhoneDisplay, formatDateTimeNoSeconds } from '../../ui/ValidatedField';
import { MobileFilterChips, NativeBottomSheet } from '../../mobile-native';
import { safeArray } from '../../../utils/gradeDataSanitizer';
import { AdminAbsenceReportsPanel } from '../../attendance/AdminAbsenceReportsPanel';
import {
  ABSENCE_REPORTS_UPDATED_EVENT,
  getStoredAbsenceReports,
  syncAbsenceReportsFromCloud,
} from '../../../utils/absenceReportStorage';

interface AdminApprovalsPageProps {
  onOpenGetStarted?: () => void;
  isLoggedIn?: boolean;
  adminName?: string;
  directors?: AdminDirector[];
  schools?: AdminSchool[];
  onAddDirectorGlobal?: (director: AdminDirector) => void;
  onAddTeacherGlobal?: (teacher: any) => void;
  showToast?: (msg: string) => void;
}

export const AdminApprovalsPage: React.FC<AdminApprovalsPageProps> = ({
  onOpenGetStarted,
  isLoggedIn = true,
  adminName = 'DME Quêssua (Administrador Central)',
  directors = [],
  schools = [],
  onAddDirectorGlobal,
  onAddTeacherGlobal,
  showToast,
}) => {
  const { notifySuccess, notifyWarning } = useSaveFeedback();
  const [activeAdminSection, setActiveAdminSection] = useState<'approvals' | 'absence_reports'>('approvals');
  const [pendingAbsenceReportsCount, setPendingAbsenceReportsCount] = useState<number>(
    () => getStoredAbsenceReports().filter((r) => r.status === 'submetido').length
  );
  const [applications, setApplications] = useState<PendingApplication[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'todos' | 'pendente' | 'indefinido' | 'aprovado' | 'rejeitado'>('pendente');

  useEffect(() => {
    const refreshCount = () => {
      setPendingAbsenceReportsCount(
        getStoredAbsenceReports().filter((r) => r.status === 'submetido').length
      );
    };
    refreshCount();
    void syncAbsenceReportsFromCloud().then((list) => {
      setPendingAbsenceReportsCount(list.filter((r) => r.status === 'submetido').length);
    });
    window.addEventListener(ABSENCE_REPORTS_UPDATED_EVENT, refreshCount);
    return () => window.removeEventListener(ABSENCE_REPORTS_UPDATED_EVENT, refreshCount);
  }, []);
  const [roleScopeFilter, setRoleScopeFilter] = useState<'todos' | 'diretor' | 'membro_dme' | 'funcionario' | 'professor'>('todos');
  const [selectedSchoolFilter, setSelectedSchoolFilter] = useState<string>('todas');
  const [selectedClasseFilter, setSelectedClasseFilter] = useState<string>('todas');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [selectedApp, setSelectedApp] = useState<PendingApplication | null>(null);
  const [isMobileFilterSheetOpen, setIsMobileFilterSheetOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [archiveCursor, setArchiveCursor] = useState<CloudPageCursor | null>(null);
  const [hasMoreArchive, setHasMoreArchive] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [serverCounts, setServerCounts] = useState<{
    total: number;
    pendentes: number;
    indefinidos?: number;
    aprovados: number;
    rejeitados: number;
  } | null>(null);
  const hasInitializedStatusRef = useRef(false);

  // Approval Modal State
  const [isApproveModalOpen, setIsApproveModalOpen] = useState(false);
  const [appToApprove, setAppToApprove] = useState<PendingApplication | null>(null);
  const [targetSchoolName, setTargetSchoolName] = useState('');
  const [dispatchNumber, setDispatchNumber] = useState('Despacho n.º 104/DME/2026');
  const [appointmentYear, setAppointmentYear] = useState(2026);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Complementary Fields State (Directly filled by Admin when physical documents are in hand)
  const [nivelAcademico, setNivelAcademico] = useState<string>('Licenciado');
  const [nivelAcademicoOutro, setNivelAcademicoOutro] = useState<string>('');
  const [anosServico, setAnosServico] = useState<number>(6);
  const [classificacaoPedagogica, setClassificacaoPedagogica] = useState<string>('Com magistério e com IMNE completo');
  const [especialidadeCurso, setEspecialidadeCurso] = useState<string>('Gestão e Administração Escolar');
  const [regimeTrabalho, setRegimeTrabalho] = useState<string>('Efectivo');
  const [numeroMecanograficoOuNif, setNumeroMecanograficoOuNif] = useState<string>('');
  const [numeroCertificadoDiploma, setNumeroCertificadoDiploma] = useState<string>('');
  const [documentosConferidosPresencialmente, setDocumentosConferidosPresencialmente] = useState<boolean>(true);
  const [dataInicioFuncoes, setDataInicioFuncoes] = useState<string>(new Date().toISOString().split('T')[0]);
  const [approvalNotes, setApprovalNotes] = useState<string>('');
  const [approveScope, setApproveScope] = useState<'escola' | 'administracao'>('escola');
  const [approveAdminRole, setApproveAdminRole] = useState<AdminStaffRole>('chefe_reparticao');
  const [approveSchoolRole, setApproveSchoolRole] = useState<SchoolStaffRole>('diretor_geral');

  // Edit Cargo Modal State (for already-approved accounts)
  const [appToEditCargo, setAppToEditCargo] = useState<PendingApplication | null>(null);
  const [editCargoScope, setEditCargoScope] = useState<'escola' | 'administracao'>('escola');
  const [editCargoAdminRole, setEditCargoAdminRole] = useState<AdminStaffRole>('chefe_reparticao');
  const [editCargoSchoolRole, setEditCargoSchoolRole] = useState<SchoolStaffRole>('diretor_geral');
  const [editCargoSchoolName, setEditCargoSchoolName] = useState<string>('');
  const [isSavingCargo, setIsSavingCargo] = useState(false);

  // Rejection Modal State
  const [isRejectModalOpen, setIsRejectModalOpen] = useState(false);
  const [appToReject, setAppToReject] = useState<PendingApplication | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Clear Homologados Modal State
  const [isClearHomologadosModalOpen, setIsClearHomologadosModalOpen] = useState(false);
  const [isClearingHomologados, setIsClearingHomologados] = useState(false);

  // Delete Individual Application State
  const [appToDelete, setAppToDelete] = useState<PendingApplication | null>(null);
  const [isDeletingApp, setIsDeletingApp] = useState(false);

  const handleClearAllHomologados = async () => {
    setIsClearingHomologados(true);
    try {
      const result = await clearAllHomologatedData();
      await loadApplications();
      getApplicationsCountsFromServer(true)
        .then(setServerCounts)
        .catch((err) => console.error('[AdminApprovals] Erro ao atualizar contadores após limpar homologados:', err));
      showToast?.(result.message || 'Todos os dados homologados foram eliminados com sucesso!');
    } catch (e) {
      console.error('Erro ao limpar homologados:', e);
    } finally {
      setIsClearingHomologados(false);
      setIsClearHomologadosModalOpen(false);
    }
  };

  const handleConfirmDeleteApp = async () => {
    if (!appToDelete) return;
    setIsDeletingApp(true);
    try {
      await deleteApplication(appToDelete.id);
      await loadApplications();
      getApplicationsCountsFromServer(true)
        .then(setServerCounts)
        .catch((err) => console.error('[AdminApprovals] Erro ao atualizar contadores após eliminar:', err));
      showToast?.(`Registo de "${appToDelete.fullName}" eliminado com sucesso.`);
    } catch (e) {
      console.error('Erro ao eliminar:', e);
    } finally {
      setIsDeletingApp(false);
      setAppToDelete(null);
    }
  };

  const refreshLocalApplications = () => {
    const all = getPendingApplications();
    const unified = deduplicateApplicationsList(all);
    setApplications(unified);
    if (!hasInitializedStatusRef.current && unified.length > 0) {
      hasInitializedStatusRef.current = true;
      const pendCount = unified.filter((a) => a.status === 'pendente').length;
      const appCount = unified.filter((a) => a.status === 'aprovado').length;
      if (pendCount === 0 && appCount > 0) {
        setStatusFilter('todos');
      }
    }
  };

  const loadApplications = async (force: boolean = false) => {
    let unified: PendingApplication[] = [];
    const [allRes, countsRes] = await Promise.all([
      syncApplicationsFromServer(force).catch((err) => {
        console.error('[AdminApprovals] Erro ao carregar candidaturas:', err);
        return null;
      }),
      getApplicationsCountsFromServer(force).catch((err) => {
        console.error('[AdminApprovals] Erro ao obter contadores de candidaturas:', err);
        return null;
      }),
    ]);

    if (allRes) {
      unified = deduplicateApplicationsList(allRes);
    } else {
      unified = deduplicateApplicationsList(getPendingApplications());
    }

    setApplications(unified);
    const localPend = unified.filter((a) => String(a.status || 'pendente').toLowerCase() === 'pendente').length;
    if (countsRes) {
      setServerCounts(countsRes);
      const pendingBadge = typeof countsRes.pendentes === 'number' ? countsRes.pendentes : localPend;
      window.dispatchEvent(new CustomEvent('sigre-pending-apps-count-updated', { detail: { pending: pendingBadge } }));
    } else {
      window.dispatchEvent(new CustomEvent('sigre-pending-apps-count-updated', { detail: { pending: localPend } }));
    }

    if (!hasInitializedStatusRef.current && unified.length > 0) {
      hasInitializedStatusRef.current = true;
      const pendCount = unified.filter((a) => a.status === 'pendente').length;
      const appCount = unified.filter((a) => a.status === 'aprovado').length;
      if (pendCount === 0 && appCount > 0) {
        setStatusFilter('todos');
      }
    }
  };

  const loadArchiveStatusPage = async (
    targetStatus: 'todos' | 'pendente' | 'indefinido' | 'aprovado' | 'rejeitado',
    append: boolean = false
  ) => {
    if (isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const res = await syncArchivedApplicationsPage({
        status: targetStatus === 'indefinido' ? 'todos' : targetStatus,
        pageSize: PAGINATION_PAGE_SIZE,
        cursor: append ? archiveCursor : null,
      });
      setApplications(res.merged);
      setArchiveCursor(res.lastDoc);
      setHasMoreArchive(res.hasMore);
    } catch (err) {
      console.error('[AdminApprovals] Erro ao carregar arquivo paginado de candidaturas:', err);
      refreshLocalApplications();
    } finally {
      setIsLoadingMore(false);
    }
  };

  useEffect(() => {
    loadApplications(false);
    const handleSync = () => refreshLocalApplications();
    const handleStatsUpdated = (ev: Event) => {
      const s = (ev as CustomEvent<{ stats?: DashboardStats }>).detail?.stats;
      if (s && typeof s.totalApplications === 'number') {
        setServerCounts({
          total: s.totalApplications,
          pendentes: s.pendingApplications ?? 0,
          aprovados: s.approvedApplications ?? 0,
          rejeitados: s.rejectedApplications ?? 0,
        });
      }
    };
    window.addEventListener('sigre-data-synced', handleSync);
    window.addEventListener('sigre-homologados-cleared', handleSync);
    window.addEventListener('sigre-dashboard-stats-updated', handleStatsUpdated);
    return () => {
      window.removeEventListener('sigre-data-synced', handleSync);
      window.removeEventListener('sigre-homologados-cleared', handleSync);
      window.removeEventListener('sigre-dashboard-stats-updated', handleStatsUpdated);
    };
  }, []);

  // Load archived/completed records strictly on demand via paginated getDocs when switching tabs (Rule 2)
  useEffect(() => {
    setArchiveCursor(null);
    setHasMoreArchive(false);
    if (
      statusFilter === 'aprovado' ||
      statusFilter === 'rejeitado' ||
      statusFilter === 'indefinido' ||
      statusFilter === 'todos'
    ) {
      loadArchiveStatusPage(statusFilter, false);
    }
  }, [statusFilter]);

  // Unified canonical school options matching Minhas Escolas (avoids raw typo duplicates from applications)
  const availableSchoolOptions = useMemo(() => {
    const map = new Map<string, string>();
    schools.forEach((s) => {
      if (s?.name) {
        const clean = s.name.trim().replace(/\s+/g, ' ');
        const key = normalizeSchoolText(clean);
        if (key && !map.has(key)) map.set(key, clean);
      }
    });
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'pt'));
  }, [schools]);

  const extractAppClasseTokens = (app: PendingApplication): string[] => {
    const rawAny = app as any;
    const reg = rawAny?.registrationData || {};
    const candidates: string[] = [];
    if (typeof rawAny?.classe === 'string' && rawAny.classe.trim()) candidates.push(rawAny.classe.trim());
    if (typeof rawAny?.gradeClass === 'string' && rawAny.gradeClass.trim()) candidates.push(rawAny.gradeClass.trim());
    if (typeof reg?.classe === 'string' && reg.classe.trim()) candidates.push(reg.classe.trim());
    if (Array.isArray(reg?.classes)) {
      reg.classes.forEach((c: any) => {
        if (typeof c === 'string' && c.trim()) candidates.push(c.trim());
      });
    }
    if (Array.isArray(reg?.selectedClasses)) {
      reg.selectedClasses.forEach((c: any) => {
        if (typeof c === 'string' && c.trim()) candidates.push(c.trim());
      });
    }
    return Array.from(new Set(candidates));
  };

  const availableClasseOptions = useMemo(() => {
    const set = new Set<string>();
    applications.forEach((app) => {
      extractAppClasseTokens(app).forEach((c) => set.add(c));
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt', { numeric: true }));
  }, [applications]);

  // Filtered applications
  const filteredApps = useMemo(() => {
    return applications.filter((app) => {
      const st = String(app.status || 'pendente').toLowerCase();
      // Status filter
      if (statusFilter === 'aprovado') {
        if (st !== 'aprovado' && st !== 'homologado') return false;
      } else if (statusFilter === 'rejeitado') {
        if (st !== 'rejeitado' && st !== 'indeferido') return false;
      } else if (statusFilter === 'indefinido') {
        if (st !== 'indefinido' && st !== 'em_analise') return false;
      } else if (statusFilter !== 'todos' && st !== statusFilter) {
        return false;
      }

      // Role Scope filter
      if (roleScopeFilter !== 'todos') {
        if (roleScopeFilter === 'diretor' && app.type !== 'diretor' && app.schoolRole !== 'diretor_geral') return false;
        if (roleScopeFilter === 'membro_dme' && app.type !== 'membro_dme' && app.scope !== 'administracao') return false;
        if (
          roleScopeFilter === 'funcionario' &&
          app.type !== 'funcionario' &&
          app.schoolRole !== 'subdiretor_pedagogico' &&
          app.schoolRole !== 'subdiretor_administrativo' &&
          app.schoolRole !== 'secretario_escolar'
        ) {
          return false;
        }
        if (roleScopeFilter === 'professor' && app.type !== 'professor' && app.schoolRole !== 'professor') return false;
      }

      // School filter (normalized so minor spacing differences never hide records)
      if (selectedSchoolFilter !== 'todas' && !schoolsMatch(app.schoolName, selectedSchoolFilter, app.schoolId)) {
        return false;
      }

      // Classe filter
      if (selectedClasseFilter !== 'todas') {
        const classesOfApp = extractAppClasseTokens(app);
        if (!classesOfApp.some((c) => c.toLowerCase() === selectedClasseFilter.toLowerCase())) {
          return false;
        }
      }

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = (app.fullName || '').toLowerCase().includes(q);
        const matchesBi = (app.biNumber || '').toLowerCase().includes(q);
        const matchesEmail = (app.email || '').toLowerCase().includes(q);
        const matchesSchool = (app.schoolName || '').toLowerCase().includes(q);
        const matchesPhone = (app.phone || '').toLowerCase().includes(q);
        const matchesRole = (app.roleRequested || '').toLowerCase().includes(q);
        return matchesName || matchesBi || matchesEmail || matchesSchool || matchesPhone || matchesRole;
      }

      return true;
    });
  }, [applications, statusFilter, roleScopeFilter, selectedSchoolFilter, selectedClasseFilter, searchQuery]);

  const LIST_PAGE_SIZE = 25;
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, roleScopeFilter, selectedSchoolFilter, selectedClasseFilter, searchQuery, viewMode]);

  const paginatedApps = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filteredApps.length / LIST_PAGE_SIZE));
    const safePage = Math.min(currentPage, totalPages);
    const start = (safePage - 1) * LIST_PAGE_SIZE;
    return filteredApps.slice(start, start + LIST_PAGE_SIZE);
  }, [filteredApps, currentPage]);

  // Metric counts (prefer exact server counts for global totals)
  const counts = useMemo(() => {
    const localTotal = applications.length;
    const localPendentes = applications.filter((a) => String(a.status || 'pendente').toLowerCase() === 'pendente').length;
    const localIndefinidos = applications.filter((a) => {
      const s = String(a.status || '').toLowerCase();
      return s === 'indefinido' || s === 'em_analise';
    }).length;
    const localAprovados = applications.filter((a) => {
      const s = String(a.status || '').toLowerCase();
      return s === 'aprovado' || s === 'homologado';
    }).length;
    const localRejeitados = applications.filter((a) => {
      const s = String(a.status || '').toLowerCase();
      return s === 'rejeitado' || s === 'indeferido';
    }).length;

    const total = serverCounts ? serverCounts.total : localTotal;
    const pendentes = serverCounts ? serverCounts.pendentes : localPendentes;
    const indefinidos = serverCounts?.indefinidos ?? localIndefinidos;
    const aprovados = serverCounts ? serverCounts.aprovados : localAprovados;
    const rejeitados = serverCounts ? serverCounts.rejeitados : localRejeitados;

    const directores = applications.filter((a) => a.type === 'diretor' || a.schoolRole === 'diretor_geral').length;
    const professores = applications.filter((a) => a.type === 'professor' || a.schoolRole === 'professor').length;
    const funcionarios = applications.filter(
      (a) =>
        a.type === 'funcionario' ||
        a.schoolRole === 'subdiretor_pedagogico' ||
        a.schoolRole === 'subdiretor_administrativo' ||
        a.schoolRole === 'secretario_escolar'
    ).length;
    const membrosDme = applications.filter((a) => a.type === 'membro_dme' || a.scope === 'administracao').length;
    const taxaAprovacao = total > 0 ? Math.round((aprovados / total) * 100) : 100;
    return {
      total,
      pendentes,
      indefinidos,
      aprovados,
      rejeitados,
      directores,
      professores,
      funcionarios,
      membrosDme,
      taxaAprovacao,
    };
  }, [applications, serverCounts]);

  // Open approve modal
  const handleOpenApprove = (app: PendingApplication) => {
    setAppToApprove(app);
    const isDmeStaff =
      app.type === 'membro_dme' ||
      app.scope === 'administracao' ||
      Boolean(app.adminRole);
    setApproveScope(isDmeStaff ? 'administracao' : 'escola');
    setApproveAdminRole(isDmeStaff ? inferAdminStaffRole(app) : 'chefe_reparticao');
    setApproveSchoolRole(!isDmeStaff ? inferSchoolStaffRole(app) : 'diretor_geral');
    setTargetSchoolName(
      isDmeStaff
        ? 'Direcção Municipal da Educação de Quêssua'
        : app.schoolName || schools[0]?.name || ''
    );
    setDispatchNumber(`Despacho de Homologação n.º ${Math.floor(100 + Math.random() * 900)}/DME/2026`);
    setAppointmentYear(2026);
    setApprovalNotes(
      isDmeStaff
        ? `Homologado como ${ADMIN_CARGO_PROFILES[inferAdminStaffRole(app)].label} na Direcção Municipal da Educação de Quêssua.`
        : `Homologado e empossado pela Direcção Municipal da Educação.`
    );

    // Intelligent default values for complementary fields based on candidate or role
    const defaultNivel = app.nivelAcademico || (
      isDmeStaff ? 'Licenciado' :
      app.type === 'diretor' ? 'Licenciado' :
      app.type === 'professor' ? 'Licenciado' :
      '11.ª a 12.ª classe'
    );
    setNivelAcademico(defaultNivel);
    setNivelAcademicoOutro(app.nivelAcademicoOutro || '');
    setAnosServico(typeof app.anosServico === 'number' ? app.anosServico : (app.type === 'diretor' || isDmeStaff ? 6 : 3));
    setClassificacaoPedagogica(app.classificacaoPedagogica || 'Com magistério e com IMNE completo');
    setEspecialidadeCurso(
      app.especialidadeCurso ||
      (isDmeStaff
        ? app.roleRequested || 'Administração e Inspecção Educativa'
        : app.type === 'diretor'
        ? 'Gestão e Administração Escolar'
        : app.subject || 'Educação Básica')
    );
    setRegimeTrabalho(app.regimeTrabalho || 'Efectivo');
    setNumeroMecanograficoOuNif(app.numeroMecanograficoOuNif || '');
    setNumeroCertificadoDiploma(app.numeroCertificadoDiploma || `DIP-MED-${Math.floor(100000 + Math.random() * 900000)}/2026`);
    setDocumentosConferidosPresencialmente(app.documentosConferidosPresencialmente ?? true);
    setDataInicioFuncoes(app.dataInicioFuncoes || new Date().toISOString().split('T')[0]);

    setIsApproveModalOpen(true);
  };

  // Open Edit Cargo modal for already-approved user
  const handleOpenEditCargo = (app: PendingApplication) => {
    const emailLow = String(app.email || '').trim().toLowerCase();
    if (emailLow === OFFICIAL_DME_ADMIN_EMAIL.toLowerCase()) {
      showToast?.('O cargo do Titular/Administrador Mestre da DME é protegido e não pode ser alterado.');
      return;
    }
    const isDme =
      app.type === 'membro_dme' ||
      app.scope === 'administracao' ||
      Boolean(app.adminRole);
    setAppToEditCargo(app);
    setEditCargoScope(isDme ? 'administracao' : 'escola');
    setEditCargoAdminRole(isDme ? inferAdminStaffRole(app) : 'chefe_reparticao');
    setEditCargoSchoolRole(!isDme ? inferSchoolStaffRole(app) : 'diretor_geral');
    setEditCargoSchoolName(
      !isDme && app.schoolName && !isPlaceholderSchoolName(app.schoolName)
        ? app.schoolName
        : schools[0]?.name || ''
    );
  };

  const handleConfirmEditCargo = async () => {
    if (!appToEditCargo || isSavingCargo) return;
    setIsSavingCargo(true);
    try {
      const assignedTitle =
        editCargoScope === 'administracao'
          ? ADMIN_CARGO_PROFILES[editCargoAdminRole].label
          : SCHOOL_CARGO_PROFILES[editCargoSchoolRole].label;
      const matchedSc =
        editCargoScope === 'escola'
          ? resolveCanonicalSchool(schools, {
              schoolName: editCargoSchoolName || appToEditCargo.schoolName,
              schoolId: appToEditCargo.schoolId,
            })
          : undefined;

      const res = await runWithActionProgress(
        {
          label: `A guardar e sincronizar cargo (${appToEditCargo.fullName})`,
          detail: `A atribuir "${assignedTitle}" na nuvem...`,
          doneDetail: 'Cargo actualizado e sincronizado.',
          category: 'save',
        },
        () =>
          assignUserCargoAsync({
            userId: appToEditCargo.userId || appToEditCargo.id,
            email: appToEditCargo.email,
            biNumber: appToEditCargo.biNumber,
            fullName: appToEditCargo.fullName,
            phone: appToEditCargo.phone,
            scope: editCargoScope,
            adminRole: editCargoScope === 'administracao' ? editCargoAdminRole : undefined,
            schoolRole: editCargoScope === 'escola' ? editCargoSchoolRole : undefined,
            cargoTitle: assignedTitle,
            schoolId: matchedSc?.id || (editCargoScope === 'escola' ? appToEditCargo.schoolId : undefined),
            schoolName:
              editCargoScope === 'administracao'
                ? 'Direcção Municipal da Educação de Quêssua'
                : matchedSc?.name || editCargoSchoolName || appToEditCargo.schoolName,
            assignedBy: adminName,
          })
      );

      if (res.success) {
        refreshLocalApplications();
        getApplicationsCountsFromServer().then(setServerCounts).catch(() => {});
        showToast?.(
          `Cargo de "${appToEditCargo.fullName}" alterado para "${assignedTitle}" e sincronizado com a sessão do utilizador!`
        );
        setAppToEditCargo(null);
      } else {
        showToast?.(res.error || 'Não foi possível alterar o cargo seleccionado.');
      }
    } catch (err) {
      console.error('[AdminApprovals] Erro ao alterar cargo:', err);
      showToast?.('Ocorreu um erro ao actualizar o cargo.');
    } finally {
      setIsSavingCargo(false);
    }
  };

  // Confirm approve (awaits Cloud Firestore + Server persistence so approvals immediately reflect across ALL devices)
  const handleConfirmApprove = async () => {
    if (!appToApprove || isSubmitting) return;
    setIsSubmitting(true);

    const finalNivelAcademico = nivelAcademico === 'Outro' && nivelAcademicoOutro.trim()
      ? nivelAcademicoOutro.trim()
      : nivelAcademico;

    const matchedTargetSchool =
      approveScope === 'escola'
        ? resolveCanonicalSchool(schools, {
            schoolId: appToApprove.schoolId,
            schoolName: targetSchoolName || appToApprove.schoolName,
          })
        : undefined;
    const canonicalSchoolName =
      approveScope === 'administracao'
        ? 'Direcção Municipal da Educação de Quêssua'
        : matchedTargetSchool?.name ||
          (!isPlaceholderSchoolName(targetSchoolName) ? targetSchoolName : '') ||
          appToApprove.schoolName;
    const canonicalSchoolId =
      approveScope === 'administracao'
        ? undefined
        : matchedTargetSchool?.id || appToApprove.schoolId;

    const assignedCargoTitle =
      approveScope === 'administracao'
        ? ADMIN_CARGO_PROFILES[approveAdminRole].label
        : SCHOOL_CARGO_PROFILES[approveSchoolRole].label;
    const assignedType =
      approveScope === 'administracao'
        ? 'membro_dme'
        : approveSchoolRole === 'professor'
        ? 'professor'
        : approveSchoolRole === 'secretario_escolar'
        ? 'funcionario'
        : 'diretor';

    const compData: PendingApprovalComplementaryData = {
      nivelAcademico: finalNivelAcademico,
      nivelAcademicoOutro: nivelAcademicoOutro.trim(),
      anosServico: Number(anosServico) || 0,
      classificacaoPedagogica,
      especialidadeCurso: especialidadeCurso.trim() || 'Gestão e Administração Escolar',
      regimeTrabalho,
      numeroMecanograficoOuNif: numeroMecanograficoOuNif.trim(),
      numeroCertificadoDiploma: numeroCertificadoDiploma.trim(),
      documentosConferidosPresencialmente,
      dataInicioFuncoes,
      observacoesComplementares: `${dispatchNumber} - ${approvalNotes.trim() || 'Homologação e posse oficial concedidas.'}`,
      targetSchoolId: canonicalSchoolId,
      targetSchoolName: canonicalSchoolName,
      assignedScope: approveScope,
      assignedAdminRole: approveScope === 'administracao' ? approveAdminRole : undefined,
      assignedSchoolRole: approveScope === 'escola' ? approveSchoolRole : undefined,
      assignedCargoTitle,
      assignedType,
    };

    try {
      const res = await approveApplicationAsync(appToApprove.id, adminName, compData);
      if (res.success && res.app) {
        const updated = res.app;
        refreshLocalApplications();

        // Add to global directors state only if School leadership (non-professor)
        if (onAddDirectorGlobal && updated.scope === 'escola' && updated.schoolRole !== 'professor') {
          const dirId = updated.userId || 'dir-' + Date.now();
          const targetSchool =
            schools.find((s) =>
              schoolsMatch(s.name, targetSchoolName || updated.schoolName, s.id, updated.schoolId)
            ) || {
            id: 'sch-temp',
            name: targetSchoolName || updated.schoolName,
            directorName: updated.fullName,
            studentsCount: 0,
            teachersCount: 0,
            roomsCount: 0,
            studentsWithDocs: 0,
            studentsWithoutDocs: 0,
            performanceScore: 0,
            status: 'Ativo' as const,
          };
          const baseDossier = buildInitialDirectorDossier(targetSchool, 0);

          const fullRegistrationData: any = {
            ...baseDossier,
            id: dirId,
            nomeCompleto: updated.fullName,
            biNif: updated.biNumber,
            telefone: updated.phone || '',
            emailPessoal: updated.email,
            nomeEscola: targetSchoolName || updated.schoolName,
            dataNomeacao: dataInicioFuncoes || `${appointmentYear}-02-01`,
            nivelAcademico: finalNivelAcademico,
            nivelAcademicoOutro: nivelAcademicoOutro.trim(),
            anosServicoEducacao: Number(anosServico) || 6,
            regime: regimeTrabalho,
            classificacaoPedagogica: classificacaoPedagogica,
            possuiValidacaoHabilitacoesCargo: documentosConferidosPresencialmente,
            historicoAlteracoes: [
              {
                id: `audit-${Date.now()}`,
                data: new Date().toISOString(),
                autor: adminName,
                acao: 'Homologação',
                detalhes: `Homologação ministerial/municipal pelo Administrador com conferência presencial de documentos em mãos. ${dispatchNumber}. Nível: ${finalNivelAcademico}, ${anosServico} anos de serviço, Regime: ${regimeTrabalho}.`,
              },
              ...(baseDossier.historicoAlteracoes || []),
            ],
          };

          const newDirector: AdminDirector = {
            id: dirId,
            name: updated.fullName,
            schoolName: targetSchoolName || updated.schoolName,
            phone: updated.phone || '',
            email: updated.email,
            appointmentYear: appointmentYear,
            status: 'Ativo',
            performanceRating: 95,
            teachersCount: targetSchool.teachersCount || 0,
            studentsCount: targetSchool.studentsCount || 0,
            location: 'Quêssua, Malanje',
            registrationData: fullRegistrationData,
          };
          onAddDirectorGlobal(newDirector);
          saveDirector(fullRegistrationData, adminName);
        }

        // Add to global teachers state if Teacher (using exact canonical stored entry so schoolId, BI, and registrationData never get lost)
        if (onAddTeacherGlobal && updated.type === 'professor') {
          let storedMatch: any = null;
          try {
            const rawAdmins = localStorage.getItem('ucore_admin_teachers');
            const list = rawAdmins ? JSON.parse(rawAdmins) : [];
            if (Array.isArray(list)) {
              const targetBi = String(updated.biNumber || '').trim().replace(/\s+/g, '').toUpperCase();
              const targetEmail = String(updated.email || '').trim().toLowerCase();
              storedMatch = list.find(
                (t: any) =>
                  t &&
                  (t.id === updated.userId ||
                    t.id === updated.id ||
                    (targetBi.length >= 5 && String(t.biNif || '').trim().replace(/\s+/g, '').toUpperCase() === targetBi) ||
                    (targetEmail && String(t.email || '').trim().toLowerCase() === targetEmail))
              );
            }
          } catch {}

          const teacherEntry: any = storedMatch || {
            id: updated.userId || updated.id,
            name: updated.fullName,
            nomeCompleto: updated.fullName,
            schoolName: canonicalSchoolName || updated.schoolName,
            nomeEscola: canonicalSchoolName || updated.schoolName,
            schoolId: canonicalSchoolId,
            escolaId: canonicalSchoolId,
            subject: compData?.especialidadeCurso || updated.subject || 'Língua Portuguesa',
            classAssigned: updated.gradeClass || 'A atribuir',
            gradeClass: updated.gradeClass || 'A atribuir',
            room: updated.assignedRoom || 'A atribuir',
            turma: updated.assignedTurma || 'A atribuir',
            shift: updated.assignedShift || 'Manhã',
            directorName: adminName,
            status: 'Ativo',
            email: updated.email,
            phone: updated.phone,
            biNif: updated.biNumber,
            qualification: compData?.nivelAcademico || 'Licenciado',
            gender: 'M',
            assignedTurmas: [],
          };
          onAddTeacherGlobal(teacherEntry);
        }

        const approvedMsg = `Registo de "${updated.fullName}" (${updated.roleRequested || 'Quadros DME'}) homologado e protegido no SIGRE.`;
        if (showToast) {
          showToast(approvedMsg);
        } else {
          notifySuccess(approvedMsg);
        }
      }
    } finally {
      setIsSubmitting(false);
      setIsApproveModalOpen(false);
      setAppToApprove(null);
    }
  };

  // Open reject modal
  const handleOpenReject = (app: PendingApplication) => {
    setAppToReject(app);
    setRejectReason('');
    setIsRejectModalOpen(true);
  };

  // Confirm reject / invalidate homologation (awaits Cloud Firestore + Server persistence)
  const handleConfirmReject = async () => {
    if (!appToReject || !rejectReason.trim() || isSubmitting) return;
    setIsSubmitting(true);
    const wasApproved = appToReject.status === 'aprovado';

    try {
      const res = await rejectApplicationAsync(appToReject.id, rejectReason.trim(), adminName);
      if (res.success) {
        refreshLocalApplications();
        const rejectMsg = wasApproved
          ? `Homologação de "${appToReject.fullName}" invalidada. A conta encontra-se agora inactiva (acesso suspenso mesmo com credenciais).`
          : `Inscrição de "${appToReject.fullName}" indeferida e conta marcada como inactiva.`;
        if (showToast) {
          showToast(rejectMsg);
        } else {
          notifyWarning(rejectMsg);
        }
      }
    } finally {
      setIsSubmitting(false);
      setIsRejectModalOpen(false);
      setAppToReject(null);
    }
  };

  return (
    <div id="admin-approvals-page" className="w-full min-h-screen bg-[var(--sigre-bg)]">
      <Hero
        onOpenGetStarted={onOpenGetStarted}
        customTitle="Homologações"
        isLoggedIn={isLoggedIn}
      />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 relative z-10 space-y-5">
        {/* Top Segmented Switcher: Homologações de Contas/Cargos vs Relatórios de Faltas */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-[var(--sigre-bg)] rounded-xl w-fit tabular-nums">
            <button
              type="button"
              onClick={() => setActiveAdminSection('approvals')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-2 ${
                activeAdminSection === 'approvals'
                  ? 'bg-white text-[var(--sigre-ink)] shadow-xs'
                  : 'text-[var(--sigre-muted)] hover:text-[var(--sigre-ink)]'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              Homologações &amp; Cargos ({counts.pendentes})
            </button>
            <button
              type="button"
              onClick={() => setActiveAdminSection('absence_reports')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-2 ${
                activeAdminSection === 'absence_reports'
                  ? 'bg-white text-[var(--sigre-ink)] shadow-xs'
                  : 'text-[var(--sigre-muted)] hover:text-[var(--sigre-ink)]'
              }`}
            >
              <FileCheck className="w-4 h-4" />
              Relatórios de Faltas ({pendingAbsenceReportsCount})
            </button>
          </div>
        </div>

        {activeAdminSection === 'absence_reports' ? (
          <AdminAbsenceReportsPanel
            adminName={adminName}
            showToast={showToast}
            onPendingCountChange={setPendingAbsenceReportsCount}
          />
        ) : (
          <>
        {/* Bento Row 1 (8/4): Unified Controls + Distribution Chart */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <section className="lg:col-span-8 bg-white rounded-[28px] border-0 shadow-[var(--shadow-soft-card)] ring-1 ring-[var(--sigre-ink)]/[0.04] p-4 sm:p-5 space-y-4 flex flex-col justify-between">
            {/* Status Tabs + Primary Actions */}
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
              <div className="inline-flex items-center gap-1 p-1.5 rounded-full bg-[var(--sigre-bg)] overflow-x-auto scrollbar-none tabular-nums max-w-full">
                {[
                  { key: 'pendente', label: `Pendentes (${counts.pendentes})`, icon: Clock },
                  { key: 'indefinido', label: `Indefinidos (${counts.indefinidos})`, icon: AlertTriangle },
                  { key: 'aprovado', label: `Homologados (${counts.aprovados})`, icon: CheckCircle2 },
                  { key: 'rejeitado', label: `Rejeitados (${counts.rejeitados})`, icon: XCircle },
                  { key: 'todos', label: `Todos (${counts.total})`, icon: null },
                ].map((tab) => {
                  const Icon = tab.icon;
                  const active = statusFilter === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setStatusFilter(tab.key as any)}
                      className={`px-3.5 py-2 rounded-full text-xs font-semibold transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer border-0 active:scale-[0.97] ${
                        active
                          ? 'bg-white text-[var(--sigre-ink)] shadow-[var(--shadow-soft-pill)]'
                          : 'bg-transparent text-[var(--sigre-muted)] hover:text-[var(--sigre-ink)]'
                      }`}
                    >
                      {Icon && <Icon className={`w-3.5 h-3.5 ${active ? 'text-[var(--sigre-accent)]' : ''}`} />}
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    setIsSyncing(true);
                    try {
                      await loadApplications(true);
                    } catch (err) {
                      console.error('[AdminApprovals] Erro na sincronização manual:', err);
                    } finally {
                      setTimeout(() => setIsSyncing(false), 500);
                    }
                  }}
                  className="px-4 py-2 rounded-full bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)] text-[var(--sigre-ink)] text-xs font-semibold transition-colors border-0 flex items-center gap-1.5 cursor-pointer active:scale-[0.97]"
                  title="Sincronizar"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-[var(--sigre-accent)]' : ''}`} />
                  <span>{isSyncing ? 'A sincronizar...' : 'Sincronizar'}</span>
                </button>

                {counts.aprovados > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsClearHomologadosModalOpen(true)}
                    className="px-3.5 py-2 rounded-full bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)] text-[var(--sigre-muted)] hover:text-[var(--sigre-accent)] text-xs font-medium transition-colors border-0 flex items-center gap-1.5 cursor-pointer active:scale-[0.97]"
                    title="Limpar registos já homologados"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Limpar homologados</span>
                    <span className="text-[11px] font-semibold tabular-nums opacity-85">
                      ({counts.aprovados})
                    </span>
                  </button>
                )}
              </div>
            </div>

            {/* Role Filter Segmented Track + Search + School + View Toggle */}
            <div className="flex flex-col gap-3">
              <div className="inline-flex items-center gap-1 p-1.5 rounded-full bg-[var(--sigre-bg)] overflow-x-auto scrollbar-none tabular-nums max-w-full self-start">
                {[
                  { key: 'todos', label: `Todas (${counts.total})`, icon: null },
                  { key: 'diretor', label: `Directores (${counts.directores})`, icon: Building2 },
                  { key: 'membro_dme', label: `DME (${counts.membrosDme})`, icon: ShieldCheck },
                  { key: 'funcionario', label: `Quadro (${counts.funcionarios})`, icon: Briefcase },
                  { key: 'professor', label: `Professores (${counts.professores})`, icon: GraduationCap },
                ].map((roleTab) => {
                  const Icon = roleTab.icon;
                  const active = roleScopeFilter === roleTab.key;
                  return (
                    <button
                      key={roleTab.key}
                      type="button"
                      onClick={() => setRoleScopeFilter(roleTab.key as any)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap border-0 active:scale-[0.97] ${
                        active
                          ? 'bg-white text-[var(--sigre-ink)] shadow-[var(--shadow-soft-pill)]'
                          : 'bg-transparent text-[var(--sigre-muted)] hover:text-[var(--sigre-ink)]'
                      }`}
                    >
                      {Icon && <Icon className={`w-3.5 h-3.5 ${active ? 'text-[var(--sigre-accent)]' : ''}`} />}
                      <span>{roleTab.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-col lg:flex-row lg:flex-wrap gap-2.5 items-stretch lg:items-center">
                <div className="relative flex-1 min-w-0 lg:min-w-[220px]">
                  <Search className="w-4 h-4 text-[var(--sigre-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Pesquisar nome, escola ou B.I."
                    className="w-full h-10 pl-10 pr-9 bg-[var(--sigre-bg)] border-0 rounded-full text-xs sm:text-sm text-[var(--sigre-ink)] focus:outline-none focus:bg-white focus:ring-2 focus:ring-[var(--sigre-ink)]/10 focus:shadow-[var(--shadow-soft-card)] transition-all placeholder:text-[var(--sigre-muted)]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--sigre-muted)] hover:text-[var(--sigre-ink)] cursor-pointer"
                      title="Limpar pesquisa"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="w-full lg:w-auto min-w-0 lg:min-w-[160px] lg:max-w-[210px] shrink-0">
                  <select
                    value={selectedSchoolFilter}
                    onChange={(e) => setSelectedSchoolFilter(e.target.value)}
                    className="w-full h-10 soft-toolbar-select truncate"
                  >
                    <option value="todas">Todas as escolas ({availableSchoolOptions.length})</option>
                    {availableSchoolOptions.map((sName) => (
                      <option key={sName} value={sName}>
                        {sName}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="w-full lg:w-auto min-w-0 lg:min-w-[130px] lg:max-w-[160px] shrink-0">
                  <select
                    value={selectedClasseFilter}
                    onChange={(e) => setSelectedClasseFilter(e.target.value)}
                    className="w-full h-10 soft-toolbar-select truncate"
                  >
                    <option value="todas">Classes ({availableClasseOptions.length})</option>
                    {availableClasseOptions.map((cName) => (
                      <option key={cName} value={cName}>
                        {cName}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-1 bg-[var(--sigre-bg)] p-1 rounded-full shrink-0 self-end md:self-auto">
                  <button
                    type="button"
                    onClick={() => setViewMode('cards')}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer border-0 active:scale-[0.97] ${
                      viewMode === 'cards'
                        ? 'bg-white text-[var(--sigre-ink)] shadow-[var(--shadow-soft-pill)]'
                        : 'bg-transparent text-[var(--sigre-muted)] hover:text-[var(--sigre-ink)]'
                    }`}
                    title="Dossiês"
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Cartões</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('table')}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer border-0 active:scale-[0.97] ${
                      viewMode === 'table'
                        ? 'bg-white text-[var(--sigre-ink)] shadow-[var(--shadow-soft-pill)]'
                        : 'bg-transparent text-[var(--sigre-muted)] hover:text-[var(--sigre-ink)]'
                    }`}
                    title="Lista"
                  >
                    <List className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Lista</span>
                  </button>
                </div>
              </div>
            </div>
          </section>

          <section className="lg:col-span-4 bg-white rounded-[28px] border-0 shadow-[var(--shadow-soft-card)] ring-1 ring-[var(--sigre-ink)]/[0.04] p-5 flex flex-col justify-between">
            <div className="flex items-baseline justify-between gap-2 mb-3">
              <h2 className="text-sm font-semibold text-[var(--sigre-ink)]">Estado dos Pedidos</h2>
              <span className="text-xs font-medium text-[var(--sigre-muted)] tabular-nums">{counts.total} total</span>
            </div>
            <CapsulePillBarChart
              height={128}
              data={[
                { label: 'Pendentes', value: counts.pendentes, color: '#E05A4F', displayValue: String(counts.pendentes) },
                { label: 'Homolog.', value: counts.aprovados, color: '#232529', displayValue: String(counts.aprovados) },
                { label: 'Indef.', value: counts.indefinidos, color: '#383B42', displayValue: String(counts.indefinidos) },
                { label: 'Rejeit.', value: counts.rejeitados, color: '#6E6E73', displayValue: String(counts.rejeitados) },
              ]}
            />
          </section>
        </div>

        {/* Mobile Search & Quick Filter Chips (< 768px) */}
        <div className="md:hidden space-y-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-[var(--sigre-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Pesquisar nome, escola ou B.I."
              className="w-full min-h-[48px] pl-10 pr-10 rounded-[10px] border border-[var(--sigre-border)] bg-[var(--sigre-surface)] text-[16px] text-[var(--sigre-ink)] placeholder:text-[var(--sigre-muted)] focus:outline-none focus:border-2 focus:border-[var(--sigre-accent)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] flex items-center justify-center text-[var(--sigre-muted)]"
                aria-label="Limpar pesquisa"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <MobileFilterChips
            activeId={statusFilter}
            onChange={(id) => setStatusFilter(id as any)}
            onOpenFilters={() => setIsMobileFilterSheetOpen(true)}
            activeFilterCount={
              (roleScopeFilter !== 'todos' ? 1 : 0) +
              (selectedSchoolFilter !== 'todas' ? 1 : 0) +
              (selectedClasseFilter !== 'todas' ? 1 : 0)
            }
            chips={[
              { id: 'pendente', label: 'Pendentes', count: counts.pendentes },
              { id: 'aprovado', label: 'Homologados', count: counts.aprovados },
              { id: 'indefinido', label: 'Indefinidos', count: counts.indefinidos },
              { id: 'rejeitado', label: 'Rejeitados', count: counts.rejeitados },
              { id: 'todos', label: 'Todos', count: counts.total },
            ]}
          />
        </div>

        {/* Empty State */}
        {filteredApps.length === 0 ? (
          <div className="bg-white rounded-[28px] p-10 text-center border-0 shadow-[var(--shadow-soft-card)] ring-1 ring-[var(--sigre-ink)]/[0.04]">
            <p className="text-sm font-semibold text-[var(--sigre-ink)]">
              {statusFilter === 'aprovado'
                ? 'Sem registos homologados.'
                : 'Nenhum pedido encontrado.'}
            </p>
            <button
              type="button"
              onClick={() => {
                setStatusFilter('todos');
                setSelectedSchoolFilter('todas');
                setSearchQuery('');
              }}
              className="mt-4 px-5 py-2 bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)] text-[var(--sigre-ink)] text-xs font-semibold rounded-full border-0 transition-colors cursor-pointer"
            >
              Limpar filtros
            </button>
          </div>
        ) : (
          <>
          {/* Mobile Native Cards (< 768px) */}
          <div className="md:hidden space-y-3">
            {safeArray(paginatedApps).map((app) => {
              const isPending = app?.status === 'pendente';
              const isApproved = app?.status === 'aprovado';
              const isRejected = app?.status === 'rejeitado';
              const roleLabel =
                app?.roleRequested ||
                (app?.type === 'membro_dme' || app?.scope === 'administracao'
                  ? 'Quadro DME'
                  : app?.type === 'professor'
                  ? 'Professor(a)'
                  : app?.type === 'funcionario'
                  ? 'Funcionário(a)'
                  : 'Director(a)');

              return (
                <article
                  key={app?.id}
                  className={`rounded-[16px] bg-[var(--sigre-surface)] border border-[var(--sigre-border)] p-4 space-y-3 ${
                    isRejected ? 'opacity-80' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <h3 className="text-[16px] font-semibold text-[var(--sigre-ink)] leading-snug break-words">
                        {app?.fullName || 'Candidato(a)'}
                      </h3>
                    </div>
                    <span
                      className={`shrink-0 inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                        isApproved
                          ? 'bg-[var(--sigre-accent)] text-white'
                          : isRejected
                          ? 'bg-[var(--sigre-accent-soft)] text-[var(--sigre-accent-hover)]'
                          : 'bg-[var(--sigre-bg)] text-[var(--sigre-ink)]'
                      }`}
                    >
                      {isApproved ? 'Homologado' : isRejected ? 'Indeferido' : 'Pendente'}
                    </span>
                  </div>

                  <div className="space-y-1 text-[13px] text-[var(--sigre-muted)] leading-snug">
                    <p className="font-medium text-[var(--sigre-ink)]/80 truncate">
                      {roleLabel}, {app?.schoolName || 'Rede DME'}
                    </p>
                    <p className="font-mono truncate">
                      B.I.: {app?.biNumber || '—'}, {app?.phone || 'Sem telefone'}
                    </p>
                    {isRejected && app?.rejectionReason && (
                      <p className="text-[var(--sigre-accent-hover)] truncate">Motivo: {app.rejectionReason}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--sigre-border)]/70">
                    <button
                      type="button"
                      onClick={() => setSelectedApp(app)}
                      className="min-h-[44px] px-3.5 rounded-[12px] bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)] text-[13px] font-semibold text-[var(--sigre-ink)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Eye className="w-4 h-4" />
                      <span>Dossiê</span>
                    </button>

                    {isPending && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleOpenReject(app)}
                          className="min-h-[44px] px-3.5 rounded-[12px] bg-[var(--sigre-accent-soft)] hover:bg-[var(--sigre-accent-soft)]/80 text-[13px] font-semibold text-[var(--sigre-accent-hover)] inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <UserX className="w-4 h-4" />
                          <span>Recusar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenApprove(app)}
                          className="flex-1 min-h-[44px] px-3.5 rounded-[12px] bg-[var(--sigre-accent)] hover:brightness-95 text-[13px] font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <UserCheck className="w-4 h-4" />
                          <span>Homologar</span>
                        </button>
                      </>
                    )}

                    {isApproved && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleOpenEditCargo(app)}
                          className="min-h-[44px] px-3.5 rounded-[12px] bg-[var(--sigre-bg)] text-[13px] font-semibold text-[var(--sigre-ink)] inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Briefcase className="w-4 h-4" />
                          <span>Cargo</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenReject(app)}
                          className="min-h-[44px] px-3.5 rounded-[12px] bg-[var(--sigre-bg)] text-[13px] font-semibold text-[var(--sigre-ink)] inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <UserX className="w-4 h-4" />
                          <span>Invalidar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setAppToDelete(app)}
                          className="min-h-[44px] min-w-[44px] rounded-[12px] bg-[var(--sigre-accent-soft)] text-[var(--sigre-accent-hover)] inline-flex items-center justify-center cursor-pointer"
                          aria-label={`Eliminar ${app?.fullName}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}

                    {isRejected && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleOpenApprove(app)}
                          className="flex-1 min-h-[44px] px-3.5 rounded-[12px] bg-[var(--sigre-accent)] text-[13px] font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <UserCheck className="w-4 h-4" />
                          <span>Reactivar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setAppToDelete(app)}
                          className="min-h-[44px] min-w-[44px] rounded-[12px] bg-[var(--sigre-accent-soft)] text-[var(--sigre-accent-hover)] inline-flex items-center justify-center cursor-pointer"
                          aria-label={`Eliminar ${app?.fullName}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          <div className="hidden md:block">
          {viewMode === 'cards' ? (
          /* Soft Cards View */
          <div className="space-y-3.5">
            {paginatedApps.map((app) => {
              const isPending = app.status === 'pendente';
              const isApproved = app.status === 'aprovado';
              const isRejected = app.status === 'rejeitado';
              const roleLabel =
                app.roleRequested ||
                (app.type === 'membro_dme' || app.scope === 'administracao'
                  ? 'Quadro DME'
                  : app.type === 'professor'
                  ? 'Professor(a)'
                  : app.type === 'funcionario'
                  ? 'Funcionário(a)'
                  : 'Director(a)');

              return (
                <article
                  key={app.id}
                  className={`bg-white rounded-[24px] p-4 sm:p-5 border-0 shadow-[var(--shadow-soft-card)] ring-1 ring-[var(--sigre-ink)]/[0.04] hover:shadow-[var(--shadow-soft-hover)] transition-all overflow-hidden min-w-0 ${
                    isRejected ? 'opacity-80' : ''
                  }`}
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3.5 min-w-0">
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      <div className="w-11 h-11 rounded-full bg-[var(--sigre-accent)]/12 text-[var(--sigre-accent)] font-bold text-sm flex items-center justify-center shrink-0">
                        {app.fullName.charAt(0)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-[var(--sigre-ink)] truncate">
                            {app.fullName}
                          </h3>
                          <span className="text-xs text-[var(--sigre-muted)]">{roleLabel}</span>
                          {(app.isLinkRequest || app.linkedTeacherId) && (
                            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[var(--sigre-accent)]/10 text-[var(--sigre-accent)]">
                              Pedido de vínculo
                            </span>
                          )}
                          {isPending && (
                            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[var(--sigre-bg)] text-[var(--sigre-ink-secondary)]">
                              Pendente
                            </span>
                          )}
                          {isApproved && (
                            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[var(--sigre-accent)] text-white">
                              Homologado
                            </span>
                          )}
                          {isRejected && (
                            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[var(--sigre-accent)]/10 text-[var(--sigre-accent)]">
                              Indeferido
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--sigre-muted)] mt-0.5 min-w-0">
                          <span className="truncate">{app.schoolName}</span>
                          {app.biNumber && <span className="font-mono text-[var(--sigre-muted)]/80">{app.biNumber}</span>}
                        </div>
                        {isRejected && app.rejectionReason && (
                          <p className="text-[11px] text-[var(--sigre-accent)] mt-0.5 truncate">
                            Motivo: {app.rejectionReason}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0 pt-2 md:pt-0">
                      <button
                        type="button"
                        onClick={() => setSelectedApp(app)}
                        className="px-4 py-1.5 min-h-[36px] rounded-full text-xs font-semibold border-0 bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)] text-[var(--sigre-ink)] transition-colors flex items-center gap-1.5 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5 text-[var(--sigre-muted)]" />
                        <span>Dossiê</span>
                      </button>

                      {isApproved && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleOpenEditCargo(app)}
                            className="px-4 py-1.5 min-h-[36px] rounded-full text-xs font-semibold border-0 bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)] text-[var(--sigre-ink)] transition-colors flex items-center gap-1.5 cursor-pointer"
                            title="Alterar cargo"
                          >
                            <Briefcase className="w-3.5 h-3.5 text-[var(--sigre-muted)]" />
                            <span>Cargo</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenReject(app)}
                            className="px-4 py-1.5 min-h-[36px] rounded-full text-xs font-semibold border-0 bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)] text-[var(--sigre-ink-secondary)] transition-colors flex items-center gap-1.5 cursor-pointer"
                            title="Invalidar"
                          >
                            <UserX className="w-3.5 h-3.5 text-[var(--sigre-muted)]" />
                            <span>Invalidar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setAppToDelete(app)}
                            className="w-9 h-9 rounded-full border-0 bg-[var(--sigre-accent)]/10 text-[var(--sigre-accent)] hover:bg-[var(--sigre-accent)]/15 transition-colors flex items-center justify-center cursor-pointer"
                            title="Eliminar"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}

                      {isRejected && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleOpenApprove(app)}
                            className="px-4 py-1.5 min-h-[36px] rounded-full text-xs font-semibold border-0 bg-[var(--sigre-accent)] hover:brightness-95 text-white shadow-[var(--shadow-soft-cta)] transition-all flex items-center gap-1.5 cursor-pointer"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>Reactivar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setAppToDelete(app)}
                            className="w-9 h-9 rounded-full border-0 bg-[var(--sigre-accent)]/10 text-[var(--sigre-accent)] hover:bg-[var(--sigre-accent)]/15 transition-colors flex items-center justify-center cursor-pointer"
                            title="Eliminar"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}

                      {isPending && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleOpenReject(app)}
                            className="px-4 py-1.5 min-h-[36px] rounded-full text-xs font-semibold border-0 bg-[var(--sigre-accent)]/10 text-[var(--sigre-accent)] hover:bg-[var(--sigre-accent)]/15 transition-colors flex items-center gap-1.5 cursor-pointer"
                          >
                            <UserX className="w-3.5 h-3.5" />
                            <span>Recusar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenApprove(app)}
                            className="px-4 py-1.5 min-h-[36px] rounded-full text-xs font-semibold border-0 bg-[var(--sigre-accent)] hover:brightness-95 text-white shadow-[var(--shadow-soft-cta)] transition-all flex items-center gap-1.5 cursor-pointer"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>Homologar</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          /* Soft Floating Table View */
          <div className="soft-table-wrap">
            <div className="w-full overflow-x-auto px-2 sm:px-3 py-3">
              <table className="soft-table w-full text-left text-xs text-[var(--sigre-ink-secondary)]">
                <thead>
                  <tr>
                    <th scope="col">Candidato / Cargo</th>
                    <th scope="col">Escola Afecta</th>
                    <th scope="col">Identificação</th>
                    <th scope="col">Habilitações</th>
                    <th scope="col">Estado</th>
                    <th scope="col" className="text-right">Acções</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedApps.map((app) => {
                    const isPending = app.status === 'pendente';
                    const isApproved = app.status === 'aprovado';
                    const isRejected = app.status === 'rejeitado';

                    return (
                      <tr key={app.id}>
                        <td>
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-full bg-[var(--sigre-accent)]/12 text-[var(--sigre-accent)] font-bold flex items-center justify-center shrink-0">
                              {app.fullName.charAt(0)}
                            </div>
                            <div className="min-w-0">
                              <strong className="block text-[var(--sigre-ink)] font-semibold">{app.fullName}</strong>
                              <span className="text-[11px] text-[var(--sigre-muted)]">
                                {app.roleRequested ||
                                  (app.type === 'membro_dme' || app.scope === 'administracao'
                                    ? 'Quadro da DME'
                                    : app.type === 'professor'
                                    ? 'Professor(a)'
                                    : app.type === 'funcionario'
                                    ? 'Funcionário(a)'
                                    : 'Director(a) Geral')}
                              </span>
                              {(app.isLinkRequest || app.linkedTeacherId) && (
                                <span className="inline-block ml-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[var(--sigre-accent)]/10 text-[var(--sigre-accent)]">
                                  Pedido de vínculo
                                </span>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="font-medium text-[var(--sigre-ink)]">
                          {app.schoolName}
                        </td>
                        <td>
                          <span className="font-mono text-[var(--sigre-ink-secondary)] font-medium">{app.biNumber}</span>
                          <span className="block text-[11px] text-[var(--sigre-muted)]">{app.phone}</span>
                        </td>
                        <td>
                          <span className="text-[var(--sigre-ink)] font-medium">{app.nivelAcademico || 'Licenciado'}</span>
                          <span className="block text-[11px] text-[var(--sigre-muted)]">{app.regimeTrabalho || 'Efectivo'}</span>
                        </td>
                        <td>
                          {isPending && (
                            <span className="inline-flex items-center text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[var(--sigre-bg)] text-[var(--sigre-ink-secondary)]">
                              Pendente
                            </span>
                          )}
                          {isApproved && (
                            <span className="inline-flex items-center text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[var(--sigre-accent)] text-white">
                              Homologado
                            </span>
                          )}
                          {isRejected && (
                            <span className="inline-flex items-center text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[var(--sigre-accent)]/10 text-[var(--sigre-accent)]">
                              Indeferido
                            </span>
                          )}
                        </td>
                        <td className="text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedApp(app)}
                              className="w-8 h-8 rounded-full border-0 bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)] text-[var(--sigre-ink-secondary)] flex items-center justify-center transition-colors cursor-pointer"
                              title="Ver Ficha"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            {isApproved && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditCargo(app)}
                                  className="px-3 py-1.5 rounded-full border-0 bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)] text-[var(--sigre-ink)] font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
                                  title="Atribuir ou alterar cargo funcional"
                                >
                                  <Briefcase className="w-3 h-3 text-[var(--sigre-muted)]" />
                                  <span>Cargo</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenReject(app)}
                                  className="px-3 py-1.5 rounded-full border-0 bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)] text-[var(--sigre-ink-secondary)] font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
                                  title="Invalidar Homologação"
                                >
                                  <UserX className="w-3 h-3 text-[var(--sigre-muted)]" />
                                  <span>Invalidar</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setAppToDelete(app)}
                                  className="w-8 h-8 rounded-full border-0 bg-[var(--sigre-accent)]/10 hover:bg-[var(--sigre-accent)]/15 text-[var(--sigre-accent)] flex items-center justify-center transition-colors cursor-pointer"
                                  title="Eliminar Homologação"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                            {isRejected && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleOpenApprove(app)}
                                  className="px-3 py-1.5 rounded-full border-0 bg-[var(--sigre-accent)] hover:brightness-95 text-white font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
                                  title="Validar e Reactivar Homologação"
                                >
                                  <Check className="w-3 h-3 text-white" />
                                  <span>Validar</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setAppToDelete(app)}
                                  className="w-8 h-8 rounded-full border-0 bg-[var(--sigre-accent)]/10 hover:bg-[var(--sigre-accent)]/15 text-[var(--sigre-accent)] flex items-center justify-center transition-colors cursor-pointer"
                                  title="Eliminar Registo"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                            {isPending && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleOpenReject(app)}
                                  className="w-8 h-8 rounded-full border-0 bg-[var(--sigre-accent)]/10 hover:bg-[var(--sigre-accent)]/15 text-[var(--sigre-accent)] flex items-center justify-center transition-colors cursor-pointer"
                                  title="Invalidar / Indeferir"
                                >
                                  <UserX className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenApprove(app)}
                                  className="px-3 py-1.5 rounded-full border-0 bg-[var(--sigre-accent)] hover:brightness-95 text-white font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
                                  title="Homologar"
                                >
                                  <Check className="w-3 h-3 text-white" />
                                  <span>Homologar</span>
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
          </div>
          </>
        )}

        {filteredApps.length > 0 && (
          <PaginationControls
            currentPage={currentPage}
            totalItems={filteredApps.length}
            pageSize={LIST_PAGE_SIZE}
            onPageChange={setCurrentPage}
            itemLabel="homologações"
          />
        )}

        {/* Paginated Load More for Archived/All Queries (Rule 2) */}
        {hasMoreArchive && (
          <div className="mt-6 flex justify-center">
            <button
              type="button"
              disabled={isLoadingMore}
              onClick={() => loadArchiveStatusPage(statusFilter, true)}
              className="px-6 py-2.5 rounded-full bg-white hover:bg-[var(--sigre-bg)] border-0 shadow-[var(--shadow-soft-card)] ring-1 ring-[var(--sigre-ink)]/[0.04] text-xs font-semibold text-[var(--sigre-ink)] flex items-center gap-2 transition-all cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingMore ? 'animate-spin' : ''}`} />
              <span>
                {isLoadingMore
                  ? 'A carregar mais registos...'
                  : `Carregar mais registos (próximos ${PAGINATION_PAGE_SIZE})`}
              </span>
            </button>
          </div>
        )}
          </>
        )}

      </main>

      {/* Mobile NativeBottomSheet Filters */}
      <NativeBottomSheet
        isOpen={isMobileFilterSheetOpen}
        onClose={() => setIsMobileFilterSheetOpen(false)}
        title="Filtros de Homologações"
        subtitle="Refine por perfil, escola ou classe"
        footer={
          <div className="flex items-center gap-2 w-full">
            <button
              type="button"
              onClick={() => {
                setRoleScopeFilter('todos');
                setSelectedSchoolFilter('todas');
                setSelectedClasseFilter('todas');
                setIsMobileFilterSheetOpen(false);
              }}
              className="flex-1 min-h-[44px] rounded-[12px] bg-[var(--sigre-bg)] text-[var(--sigre-ink)] text-[14px] font-semibold"
            >
              Limpar
            </button>
            <button
              type="button"
              onClick={() => setIsMobileFilterSheetOpen(false)}
              className="flex-1 min-h-[44px] rounded-[12px] bg-[var(--sigre-accent)] text-white text-[14px] font-semibold"
            >
              Aplicar
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block text-[13px] font-semibold text-[var(--sigre-ink)] mb-1.5">Perfil / Âmbito</label>
            <select
              value={roleScopeFilter}
              onChange={(e) => setRoleScopeFilter(e.target.value as any)}
              className="w-full min-h-[48px] px-3.5 rounded-[10px] border border-[var(--sigre-border)] bg-[var(--sigre-surface)] text-[16px] text-[var(--sigre-ink)]"
            >
              <option value="todos">Todos os Perfis ({counts.total})</option>
              <option value="diretor">Directores ({counts.directores})</option>
              <option value="membro_dme">Quadro DME ({counts.membrosDme})</option>
              <option value="funcionario">Funcionários ({counts.funcionarios})</option>
              <option value="professor">Professores ({counts.professores})</option>
            </select>
          </div>
          <div>
            <label className="block text-[13px] font-semibold text-[var(--sigre-ink)] mb-1.5">Escola</label>
            <select
              value={selectedSchoolFilter}
              onChange={(e) => setSelectedSchoolFilter(e.target.value)}
              className="w-full min-h-[48px] px-3.5 rounded-[10px] border border-[var(--sigre-border)] bg-[var(--sigre-surface)] text-[16px] text-[var(--sigre-ink)]"
            >
              <option value="todas">Todas as escolas ({availableSchoolOptions.length})</option>
              {availableSchoolOptions.map((sName) => (
                <option key={sName} value={sName}>
                  {sName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[13px] font-semibold text-[var(--sigre-ink)] mb-1.5">Classe</label>
            <select
              value={selectedClasseFilter}
              onChange={(e) => setSelectedClasseFilter(e.target.value)}
              className="w-full min-h-[48px] px-3.5 rounded-[10px] border border-[var(--sigre-border)] bg-[var(--sigre-surface)] text-[16px] text-[var(--sigre-ink)]"
            >
              <option value="todas">Todas as classes ({availableClasseOptions.length})</option>
              {availableClasseOptions.map((cName) => (
                <option key={cName} value={cName}>
                  {cName}
                </option>
              ))}
            </select>
          </div>
        </div>
      </NativeBottomSheet>

      {/* APPROVE MODAL - Light ModalShell */}
      <ModalShell
        isOpen={Boolean(isApproveModalOpen && appToApprove)}
        onClose={() => setIsApproveModalOpen(false)}
        title={
          appToApprove?.type === 'membro_dme' || appToApprove?.scope === 'administracao'
            ? 'Homologação de Cargo na Direcção Municipal (DME)'
            : 'Homologação e Enquadramento Funcional'
        }
        subtitle={appToApprove?.fullName || ''}
        icon="workspace_premium"
        maxWidthClass="max-w-2xl"
        footer={
          <>
            <button
              type="button"
              onClick={() => setIsApproveModalOpen(false)}
              className="w-full sm:w-auto px-5 py-2.5 min-h-[42px] text-xs font-semibold text-[var(--sigre-ink)] bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)] rounded-full cursor-pointer transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={handleConfirmApprove}
              className="w-full sm:w-auto px-5 py-2.5 min-h-[42px] text-xs font-semibold bg-[var(--sigre-accent)] hover:brightness-95 disabled:opacity-50 text-white rounded-full cursor-pointer flex items-center justify-center gap-1.5 transition-all"
            >
              {isSubmitting ? (
                <span>A homologar dados...</span>
              ) : (
                <>
                  <Check className="w-4 h-4 shrink-0" />
                  <span>Confirmar Homologação</span>
                </>
              )}
            </button>
          </>
        }
      >
        {appToApprove && (
          <div className="space-y-4 text-xs">
            {/* Candidate Quick Summary */}
            <div className="bg-[var(--sigre-bg)] p-4 rounded-[20px]">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <span className="text-[var(--sigre-muted)] block font-medium text-[11px]">Candidato(a)</span>
                  <strong className="text-[var(--sigre-ink)] text-xs">{appToApprove.fullName}</strong>
                </div>
                <div>
                  <span className="text-[var(--sigre-muted)] block font-medium text-[11px]">N.º do B.I.</span>
                  <span className="font-mono text-[var(--sigre-ink)] text-xs font-semibold">{appToApprove.biNumber}</span>
                </div>
                <div>
                  <span className="text-[var(--sigre-muted)] block font-medium text-[11px]">Cargo Solicitado</span>
                  <span className="text-[var(--sigre-ink)] text-xs font-medium">
                    {appToApprove.roleRequested ||
                      (appToApprove.type === 'membro_dme' || appToApprove.scope === 'administracao'
                        ? 'Chefe de Repartição / Ensino Geral'
                        : 'Director(a) Geral')}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--sigre-muted)] block font-medium text-[11px]">Contacto</span>
                  <span className="text-[var(--sigre-ink)] text-xs">{appToApprove.phone}</span>
                </div>
              </div>
            </div>

            {/* SECTION 1: Nomeação Institucional e Atribuição Funcional de Cargo */}
            <div className="p-4 bg-[var(--sigre-bg)] rounded-[20px] space-y-3">
              <div className="flex items-center gap-2 font-semibold text-[var(--sigre-ink)] text-xs">
                <Building2 className="w-4 h-4 text-[var(--sigre-accent)]" />
                <span>
                  {approveScope === 'administracao'
                    ? '1. Lotação e Atribuição de Cargo na DME'
                    : '1. Atribuição de Cargo e Afectação Escolar'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--sigre-ink-secondary)] mb-1">
                    Âmbito de Enquadramento
                  </label>
                  <select
                    value={approveScope}
                    onChange={(e) => {
                      const nextScope = e.target.value as 'escola' | 'administracao';
                      setApproveScope(nextScope);
                      if (nextScope === 'administracao') {
                        setTargetSchoolName('Direcção Municipal da Educação de Quêssua');
                      } else if (!targetSchoolName || targetSchoolName.includes('Direcção Municipal')) {
                        setTargetSchoolName(appToApprove.schoolName && !appToApprove.schoolName.includes('Direcção Municipal') ? appToApprove.schoolName : schools[0]?.name || '');
                      }
                    }}
                    className="w-full px-3.5 py-2.5 bg-white border-0 ring-1 ring-[var(--sigre-border)] rounded-[14px] text-xs font-semibold text-[var(--sigre-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--sigre-accent)]/25"
                  >
                    <option value="escola">Unidade Escolar (Direcção / Docência)</option>
                    <option value="administracao">Direcção Municipal da Educação (DME)</option>
                  </select>
                </div>

                {approveScope === 'administracao' ? (
                  <div>
                    <label className="block text-xs font-semibold text-[var(--sigre-ink-secondary)] mb-1">
                      Cargo Funcional Atribuído na DME
                    </label>
                    <select
                      value={approveAdminRole}
                      onChange={(e) => setApproveAdminRole(e.target.value as AdminStaffRole)}
                      className="w-full px-3.5 py-2.5 bg-white border-0 ring-1 ring-[var(--sigre-border)] rounded-[14px] text-xs font-semibold text-[var(--sigre-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--sigre-accent)]/25"
                    >
                      <option value="chefe_reparticao">Chefe de Repartição / Ensino Geral</option>
                      <option value="inspetor_escolar">Inspector(a) Escolar Municipal</option>
                      <option value="tecnico_estatistica">Técnico(a) de Planeamento e Estatística</option>
                      <option value="tecnico_recursos_humanos">Técnico(a) de Recursos Humanos / Secretaria</option>
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-[var(--sigre-ink-secondary)] mb-1">
                      Cargo Funcional Atribuído na Escola
                    </label>
                    <select
                      value={approveSchoolRole}
                      onChange={(e) => setApproveSchoolRole(e.target.value as SchoolStaffRole)}
                      className="w-full px-3.5 py-2.5 bg-white border-0 ring-1 ring-[var(--sigre-border)] rounded-[14px] text-xs font-semibold text-[var(--sigre-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--sigre-accent)]/25"
                    >
                      <option value="diretor_geral">Director(a) Geral da Unidade Escolar</option>
                      <option value="subdiretor_pedagogico">Subdirector(a) Pedagógico(a)</option>
                      <option value="subdiretor_administrativo">Subdirector(a) Administrativo(a)</option>
                      <option value="secretario_escolar">Secretário(a) Escolar</option>
                      <option value="coordenador_pedagogico">Coordenador(a) Pedagógico(a) / Turno</option>
                      <option value="professor">Professor(a) / Docente</option>
                    </select>
                  </div>
                )}
              </div>

              {approveScope === 'administracao' ? (
                <div className="p-3 rounded-[14px] bg-white text-[11px] text-[var(--sigre-ink-secondary)]">
                  <span className="font-semibold text-[var(--sigre-ink)]">Competências do Cargo: </span>
                  {ADMIN_CARGO_PROFILES[approveAdminRole].accessScope}
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-[var(--sigre-ink-secondary)] mb-1">
                    Escola Afecta ao Mandato
                  </label>
                  <select
                    value={targetSchoolName}
                    onChange={(e) => setTargetSchoolName(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border-0 ring-1 ring-[var(--sigre-border)] rounded-[14px] text-xs font-semibold text-[var(--sigre-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--sigre-accent)]/25"
                  >
                    {schools.map((s) => (
                      <option key={s.id} value={s.name}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--sigre-ink-secondary)] mb-1">
                    N.º do Despacho de Nomeação / Portaria
                  </label>
                  <input
                    type="text"
                    value={dispatchNumber}
                    onChange={(e) => setDispatchNumber(e.target.value)}
                    placeholder="Ex.: Despacho n.º 104/DME/2026"
                    className="w-full px-3.5 py-2.5 bg-white border-0 ring-1 ring-[var(--sigre-border)] rounded-[14px] text-xs text-[var(--sigre-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--sigre-accent)]/25"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--sigre-ink-secondary)] mb-1">
                    Ano de Posse / Entrada em Exercício
                  </label>
                  <input
                    type="number"
                    value={appointmentYear}
                    onChange={(e) => setAppointmentYear(Number(e.target.value))}
                    className="w-full px-3.5 py-2.5 bg-white border-0 ring-1 ring-[var(--sigre-border)] rounded-[14px] text-xs text-[var(--sigre-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--sigre-accent)]/25"
                  />
                </div>
              </div>
            </div>

            {/* SECTION 2: Dados Complementares de Enquadramento */}
            <div className="p-4 bg-[var(--sigre-bg)] rounded-[20px] space-y-3">
              <div className="flex items-center gap-2 font-semibold text-[var(--sigre-ink)] text-xs">
                <GraduationCap className="w-4 h-4 text-[var(--sigre-accent)]" />
                <span>2. Dados Complementares de Enquadramento (Documentos em Mãos)</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--sigre-ink-secondary)] mb-1">
                    Nível Académico / Habilitações Oficiais (SIGE)
                  </label>
                  <select
                    value={nivelAcademico}
                    onChange={(e) => setNivelAcademico(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border-0 ring-1 ring-[var(--sigre-border)] rounded-[14px] text-xs font-medium text-[var(--sigre-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--sigre-accent)]/25"
                  >
                    <option value="Licenciado">Licenciado</option>
                    <option value="Bacharelato">Bacharelato</option>
                    <option value="Pós-licenciado (mestrado / doutoramento)">Pós-licenciado (Mestrado / Doutoramento)</option>
                    <option value="11.ª a 12.ª classe">11.ª a 12.ª classe (Técnico Médio / Magistério)</option>
                    <option value="9.ª a 10.ª classe">9.ª a 10.ª classe</option>
                    <option value="7.ª a 8.ª classe">7.ª a 8.ª classe</option>
                    <option value="Ensino Primário">Ensino Primário</option>
                    <option value="Outro">Outro nível</option>
                  </select>
                </div>

                {nivelAcademico === 'Outro' ? (
                  <div>
                    <label className="block text-xs font-semibold text-[var(--sigre-ink-secondary)] mb-1">
                      Especifique o Nível Académico
                    </label>
                    <input
                      type="text"
                      value={nivelAcademicoOutro}
                      onChange={(e) => setNivelAcademicoOutro(e.target.value)}
                      placeholder="Ex.: Especialização Internacional"
                      className="w-full px-3.5 py-2.5 bg-white border-0 ring-1 ring-[var(--sigre-border)] rounded-[14px] text-xs text-[var(--sigre-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--sigre-accent)]/25"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-[var(--sigre-ink-secondary)] mb-1">
                      Regime de Trabalho / Vínculo
                    </label>
                    <select
                      value={regimeTrabalho}
                      onChange={(e) => setRegimeTrabalho(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-white border-0 ring-1 ring-[var(--sigre-border)] rounded-[14px] text-xs font-medium text-[var(--sigre-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--sigre-accent)]/25"
                    >
                      <option value="Efectivo">Efectivo (Quadro Definitivo MED)</option>
                      <option value="Em comissão de serviço">Em comissão de serviço</option>
                      <option value="Contratado">Contratado a termo</option>
                      <option value="Colaborador">Colaborador</option>
                      <option value="Outro">Outro</option>
                    </select>
                  </div>
                )}
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label className="block text-xs font-semibold text-[var(--sigre-ink-secondary)]">
                    Tempo de Serviço na Educação (Anos)
                  </label>
                  <div className="flex items-center gap-1">
                    {[0, 2, 5, 10, 15].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setAnosServico(preset)}
                        className={`px-2.5 py-0.5 text-[11px] rounded-full font-semibold transition-colors cursor-pointer ${
                          anosServico === preset
                            ? 'bg-[var(--sigre-accent)] text-white'
                            : 'bg-white text-[var(--sigre-muted)] ring-1 ring-[var(--sigre-border)] hover:text-[var(--sigre-ink)]'
                        }`}
                      >
                        {preset}a
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAnosServico(Math.max(0, anosServico - 1))}
                    className="w-9 h-9 rounded-full bg-white ring-1 ring-[var(--sigre-border)] hover:bg-[var(--sigre-bg)] text-[var(--sigre-ink)] font-bold flex items-center justify-center cursor-pointer"
                  >
                    -
                  </button>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={anosServico}
                    onChange={(e) => setAnosServico(Math.max(0, parseInt(e.target.value, 10) || 0))}
                    className="flex-1 px-3 py-2 bg-white border-0 ring-1 ring-[var(--sigre-border)] rounded-[14px] text-xs font-bold text-center text-[var(--sigre-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--sigre-accent)]/25"
                  />
                  <button
                    type="button"
                    onClick={() => setAnosServico(anosServico + 1)}
                    className="w-9 h-9 rounded-full bg-white ring-1 ring-[var(--sigre-border)] hover:bg-[var(--sigre-bg)] text-[var(--sigre-ink)] font-bold flex items-center justify-center cursor-pointer"
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--sigre-ink-secondary)] mb-1">
                    Classificação / Formação Pedagógica
                  </label>
                  <select
                    value={classificacaoPedagogica}
                    onChange={(e) => setClassificacaoPedagogica(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border-0 ring-1 ring-[var(--sigre-border)] rounded-[14px] text-xs font-medium text-[var(--sigre-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--sigre-accent)]/25"
                  >
                    <option value="Com magistério e com IMNE completo">Com magistério e com IMNE completo</option>
                    <option value="Com magistério e sem IMNE">Com magistério e sem IMNE</option>
                    <option value="Sem magistério e com formação pedagógica">Sem magistério e com formação pedagógica</option>
                    <option value="Sem magistério e sem formação pedagógica">Sem magistério e sem formação pedagógica</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[var(--sigre-ink-secondary)] mb-1">
                    Especialidade / Curso de Formação
                  </label>
                  <input
                    type="text"
                    value={especialidadeCurso}
                    onChange={(e) => setEspecialidadeCurso(e.target.value)}
                    placeholder="Ex.: Gestão e Administração Escolar"
                    className="w-full px-3.5 py-2.5 bg-white border-0 ring-1 ring-[var(--sigre-border)] rounded-[14px] text-xs text-[var(--sigre-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--sigre-accent)]/25"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--sigre-ink-secondary)] mb-1">
                    N.º do Certificado / Diploma de Habilitações
                  </label>
                  <input
                    type="text"
                    value={numeroCertificadoDiploma}
                    onChange={(e) => setNumeroCertificadoDiploma(e.target.value)}
                    placeholder="Ex.: DIP-MED-2018/88921"
                    className="w-full px-3.5 py-2.5 bg-white border-0 ring-1 ring-[var(--sigre-border)] rounded-[14px] text-xs font-mono text-[var(--sigre-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--sigre-accent)]/25"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--sigre-ink-secondary)] mb-1">
                    N.º Mecanográfico (Folha) ou NIF
                  </label>
                  <input
                    type="text"
                    value={numeroMecanograficoOuNif}
                    onChange={(e) => setNumeroMecanograficoOuNif(e.target.value)}
                    placeholder="Ex.: MEC-008921 ou NIF oficial"
                    className="w-full px-3.5 py-2.5 bg-white border-0 ring-1 ring-[var(--sigre-border)] rounded-[14px] text-xs font-mono text-[var(--sigre-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--sigre-accent)]/25"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-[var(--sigre-ink-secondary)] mb-1">
                    Data Oficial de Início de Funções
                  </label>
                  <SigreDatePicker
                    value={dataInicioFuncoes}
                    onChange={(val) => setDataInicioFuncoes(val)}
                    aria-label="Data Oficial de Início de Funções"
                  />
                </div>

                <div className="flex items-center">
                  <SigreCheckbox
                    checked={documentosConferidosPresencialmente}
                    onChange={setDocumentosConferidosPresencialmente}
                    label={
                      <span className="text-xs font-semibold text-[var(--sigre-ink)]">
                        Documentos físicos originais conferidos presencialmente
                      </span>
                    }
                    containerClassName="w-full bg-white rounded-[16px] ring-1 ring-[var(--sigre-border)]"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--sigre-ink-secondary)] mb-1">
                Parecer / Observações do Administrador
              </label>
              <SigreAutoTextarea
                minRows={2}
                value={approvalNotes}
                onChange={(e) => setApprovalNotes(e.target.value)}
                placeholder="Ex.: Processo conferido de acordo com o estatuto dos agentes da Educação. Apto para início de exercício funcional."
                className="w-full p-3 bg-[var(--sigre-bg)] border-0 rounded-[14px] text-xs text-[var(--sigre-ink)] focus:outline-none focus:bg-white focus:ring-2 focus:ring-[var(--sigre-accent)]/25"
              />
            </div>

            <div className="bg-[var(--sigre-bg)] rounded-[16px] p-3.5 text-xs text-[var(--sigre-ink)] flex items-start gap-2">
              <Check className="w-4 h-4 text-[var(--sigre-accent)] mt-0.5 shrink-0" />
              <span>
                {approveScope === 'administracao' ? (
                  <>
                    Ao confirmar a homologação, o funcionário passa a integrar a <strong>Direcção Municipal da Educação (DME)</strong> no cargo funcional de <strong>{ADMIN_CARGO_PROFILES[approveAdminRole].label}</strong>, com permissões reflectidas imediatamente na sua sessão.
                  </>
                ) : (
                  <>
                    Ao confirmar a homologação, o quadro ficará <strong>Activo</strong> no cargo de <strong>{SCHOOL_CARGO_PROFILES[approveSchoolRole].label}</strong> ({targetSchoolName || appToApprove.schoolName}), com acesso imediato no Sigre.
                  </>
                )}
              </span>
            </div>
          </div>
        )}
      </ModalShell>

      {/* REJECT MODAL */}
      <ModalShell
        isOpen={Boolean(isRejectModalOpen && appToReject)}
        onClose={() => setIsRejectModalOpen(false)}
        title={
          appToReject?.status === 'aprovado'
            ? 'Invalidar Homologação e Desactivar Acesso'
            : 'Indeferir / Invalidar Homologação'
        }
        subtitle={appToReject?.fullName || ''}
        icon="person_off"
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setIsRejectModalOpen(false)}
              className="px-5 py-2.5 text-xs font-semibold text-[var(--sigre-ink)] bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)] rounded-full cursor-pointer transition-colors"
            >
              Voltar
            </button>
            <button
              type="button"
              disabled={!rejectReason.trim() || isSubmitting}
              onClick={handleConfirmReject}
              className="px-5 py-2.5 text-xs font-semibold bg-[var(--sigre-accent)] hover:brightness-95 disabled:opacity-50 text-white rounded-full cursor-pointer transition-all"
            >
              {isSubmitting
                ? 'A registar...'
                : appToReject?.status === 'aprovado'
                ? 'Confirmar Invalidação'
                : 'Confirmar Indeferimento'}
            </button>
          </>
        }
      >
        {appToReject && (
          <div className="space-y-3">
            <p className="text-xs text-[var(--sigre-muted)] leading-relaxed">
              {appToReject.status === 'aprovado'
                ? 'Ao invalidar esta homologação, o utilizador ficará imediatamente inactivo e não poderá aceder ao sistema mesmo utilizando as suas credenciais até que a homologação volte a ser validada:'
                : 'Indique a fundamentação institucional para a recusa ou invalidação desta homologação (a conta ficará inactiva até nova validação):'}
            </p>

            <SigreAutoTextarea
              minRows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Ex.: Homologação suspensa para conferência documental; despacho de nomeação pendente de verificação; substituição funcional..."
              className="w-full p-3 bg-[var(--sigre-bg)] border-0 rounded-[14px] text-xs text-[var(--sigre-ink)] focus:outline-none focus:bg-white focus:ring-2 focus:ring-[var(--sigre-accent)]/25"
            />
          </div>
        )}
      </ModalShell>

      {/* DETAIL MODAL (Dossiê Institucional) */}
      <ModalShell
        isOpen={Boolean(selectedApp)}
        onClose={() => setSelectedApp(null)}
        title="Dossiê Institucional"
        subtitle={selectedApp?.roleRequested || 'Director Geral'}
        icon="description"
        maxWidthClass="max-w-[560px]"
        footer={
          selectedApp ? (
            <>
              {(selectedApp.status === 'pendente' || selectedApp.status === 'aprovado') && (
                <button
                  type="button"
                  onClick={() => {
                    const app = selectedApp;
                    setSelectedApp(null);
                    handleOpenReject(app);
                  }}
                  className="h-10 px-4 rounded-full bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)] text-[var(--sigre-ink-secondary)] text-[13px] font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <SigreIcon name="cancel" size={16} hoverEffect="none" />
                  <span>{selectedApp.status === 'aprovado' ? 'Invalidar' : 'Recusar'}</span>
                </button>
              )}
              {selectedApp.status === 'aprovado' && (
                <button
                  type="button"
                  onClick={() => {
                    const app = selectedApp;
                    setSelectedApp(null);
                    handleOpenEditCargo(app);
                  }}
                  className="h-10 px-4 rounded-full bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)] text-[var(--sigre-ink)] text-[13px] font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <SigreIcon name="badge" size={16} hoverEffect="none" />
                  <span>Alterar Cargo</span>
                </button>
              )}
              {(selectedApp.status === 'pendente' || selectedApp.status === 'rejeitado') && (
                <button
                  type="button"
                  onClick={() => {
                    const app = selectedApp;
                    setSelectedApp(null);
                    handleOpenApprove(app);
                  }}
                  className="h-10 px-5 rounded-full bg-[var(--sigre-accent)] hover:brightness-95 text-white text-[13px] font-semibold transition-all cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <SigreIcon name="verified" size={16} hoverEffect="none" />
                  <span>Homologar</span>
                </button>
              )}
            </>
          ) : undefined
        }
      >
        {selectedApp && (
          <div className="space-y-4 text-[13px]">
            <div className="p-4 bg-[var(--sigre-bg)] rounded-[20px] space-y-2.5">
              <div className="grid grid-cols-[150px_1fr] sm:grid-cols-[180px_1fr] gap-3 text-left items-baseline">
                <span className="text-[var(--sigre-muted)] font-medium">Nome Completo</span>
                <span className="font-semibold text-[var(--sigre-ink)] break-words min-w-0">{selectedApp.fullName}</span>
              </div>
              <div className="grid grid-cols-[150px_1fr] sm:grid-cols-[180px_1fr] gap-3 text-left items-baseline">
                <span className="text-[var(--sigre-muted)] font-medium">Cargo Pretendido</span>
                <span className="font-semibold text-[var(--sigre-ink)] break-words min-w-0">{selectedApp.roleRequested || 'Director Geral'}</span>
              </div>
              <div className="grid grid-cols-[150px_1fr] sm:grid-cols-[180px_1fr] gap-3 text-left items-baseline">
                <span className="text-[var(--sigre-muted)] font-medium">N.º do B.I. / NIF</span>
                <span className="font-mono font-semibold text-[var(--sigre-ink)] break-all min-w-0">{selectedApp.biNumber || '—'}</span>
              </div>
              <div className="grid grid-cols-[150px_1fr] sm:grid-cols-[180px_1fr] gap-3 text-left items-baseline">
                <span className="text-[var(--sigre-muted)] font-medium">Escola Afecta</span>
                <span className="font-semibold text-[var(--sigre-ink)] break-words min-w-0">{selectedApp.schoolName || '—'}</span>
              </div>
              <div className="grid grid-cols-[150px_1fr] sm:grid-cols-[180px_1fr] gap-3 text-left items-baseline">
                <span className="text-[var(--sigre-muted)] font-medium">E-mail</span>
                <span className="text-[var(--sigre-ink)] break-all min-w-0">{selectedApp.email || '—'}</span>
              </div>
              <div className="grid grid-cols-[150px_1fr] sm:grid-cols-[180px_1fr] gap-3 text-left items-baseline">
                <span className="text-[var(--sigre-muted)] font-medium">Telefone</span>
                <span className="text-[var(--sigre-ink)] tabular-nums">{formatAngolaPhoneDisplay(selectedApp.phone) || '—'}</span>
              </div>
              <div className="grid grid-cols-[150px_1fr] sm:grid-cols-[180px_1fr] gap-3 text-left items-baseline">
                <span className="text-[var(--sigre-muted)] font-medium">Submissão</span>
                <span className="text-[var(--sigre-ink)] tabular-nums">{formatDateTimeNoSeconds(selectedApp.createdAt)}</span>
              </div>
              <div className="grid grid-cols-[150px_1fr] sm:grid-cols-[180px_1fr] gap-3 text-left items-center">
                <span className="text-[var(--sigre-muted)] font-medium">Situação</span>
                <span>
                  <span className={`inline-block px-2.5 py-0.5 rounded-full font-semibold capitalize text-[11.5px] ${
                    selectedApp.status === 'aprovado'
                      ? 'bg-[var(--sigre-bg)] text-[var(--sigre-ink)]'
                      : selectedApp.status === 'pendente'
                      ? 'bg-[var(--sigre-accent)]/10 text-[var(--sigre-accent)]'
                      : 'bg-[var(--sigre-bg)] text-[var(--sigre-muted)]'
                  }`}>
                    {selectedApp.status === 'aprovado' ? 'Homologado' : selectedApp.status}
                  </span>
                </span>
              </div>
            </div>

            {(selectedApp.nivelAcademico || typeof selectedApp.anosServico === 'number' || selectedApp.regimeTrabalho) && (
              <div className="p-4 bg-[var(--sigre-bg)] rounded-[20px] space-y-2.5 text-[13px]">
                <div className="flex items-center gap-1.5 font-semibold text-[var(--sigre-ink)] pb-1">
                  <SigreIcon name="school" size={18} className="text-[var(--sigre-accent)]" hoverEffect="none" />
                  <span>Enquadramento Oficial</span>
                </div>
                {selectedApp.nivelAcademico && (
                  <div className="grid grid-cols-[150px_1fr] sm:grid-cols-[180px_1fr] gap-3 text-left">
                    <span className="text-[var(--sigre-muted)] font-medium">Nível Académico</span>
                    <span className="font-semibold text-[var(--sigre-ink)] break-words min-w-0">{selectedApp.nivelAcademico}</span>
                  </div>
                )}
                {typeof selectedApp.anosServico === 'number' && (
                  <div className="grid grid-cols-[150px_1fr] sm:grid-cols-[180px_1fr] gap-3 text-left">
                    <span className="text-[var(--sigre-muted)] font-medium">Tempo de Serviço</span>
                    <span className="font-semibold text-[var(--sigre-ink)] tabular-nums">{selectedApp.anosServico} anos</span>
                  </div>
                )}
                {selectedApp.regimeTrabalho && (
                  <div className="grid grid-cols-[150px_1fr] sm:grid-cols-[180px_1fr] gap-3 text-left">
                    <span className="text-[var(--sigre-muted)] font-medium">Regime de Trabalho</span>
                    <span className="font-semibold text-[var(--sigre-ink)] break-words min-w-0">{selectedApp.regimeTrabalho}</span>
                  </div>
                )}
                {selectedApp.classificacaoPedagogica && (
                  <div className="grid grid-cols-[150px_1fr] sm:grid-cols-[180px_1fr] gap-3 text-left">
                    <span className="text-[var(--sigre-muted)] font-medium">Classif. Pedagógica</span>
                    <span className="text-[var(--sigre-ink)] font-medium break-words min-w-0">{selectedApp.classificacaoPedagogica}</span>
                  </div>
                )}
                {selectedApp.especialidadeCurso && (
                  <div className="grid grid-cols-[150px_1fr] sm:grid-cols-[180px_1fr] gap-3 text-left">
                    <span className="text-[var(--sigre-muted)] font-medium">Especialidade</span>
                    <span className="text-[var(--sigre-ink)] font-medium break-words min-w-0">{selectedApp.especialidadeCurso}</span>
                  </div>
                )}
                {selectedApp.numeroCertificadoDiploma && (
                  <div className="grid grid-cols-[150px_1fr] sm:grid-cols-[180px_1fr] gap-3 text-left">
                    <span className="text-[var(--sigre-muted)] font-medium">Diploma</span>
                    <span className="font-mono text-[var(--sigre-ink)] font-semibold break-all min-w-0">{selectedApp.numeroCertificadoDiploma}</span>
                  </div>
                )}
                {selectedApp.numeroMecanograficoOuNif && (
                  <div className="grid grid-cols-[150px_1fr] sm:grid-cols-[180px_1fr] gap-3 text-left">
                    <span className="text-[var(--sigre-muted)] font-medium">Mecanográfico / NIF</span>
                    <span className="font-mono text-[var(--sigre-ink)] font-semibold break-all min-w-0">{selectedApp.numeroMecanograficoOuNif}</span>
                  </div>
                )}
                {selectedApp.documentosConferidosPresencialmente && (
                  <div className="flex items-center gap-1.5 text-[var(--sigre-ink)] font-medium pt-2 border-t border-[var(--sigre-border)]">
                    <SigreIcon name="check_circle" size={16} filled className="text-[var(--sigre-muted)]" hoverEffect="none" />
                    <span>Documentos originais conferidos presencialmente</span>
                  </div>
                )}
              </div>
            )}

            {selectedApp.notes && (
              <div className="p-4 bg-[var(--sigre-bg)] rounded-[20px]">
                <span className="font-semibold text-[var(--sigre-ink)] block mb-1">Notas e Despacho</span>
                <p className="text-[var(--sigre-ink-secondary)] leading-relaxed">
                  {selectedApp.notes
                    .replace(/\s*\(?\s*dmedoquessua@gmail\.com\s*\)?/gi, '')
                    .replace(/\s{2,}/g, ' ')
                    .trim()}
                </p>
              </div>
            )}
          </div>
        )}
      </ModalShell>

      {/* CLEAR ALL HOMOLOGADOS CONFIRMATION MODAL */}
      <ModalShell
        isOpen={isClearHomologadosModalOpen}
        onClose={() => setIsClearHomologadosModalOpen(false)}
        title="Apagar Dados Homologados"
        subtitle="Acção irreversível de limpeza central"
        icon="warning"
        maxWidthClass="max-w-md"
        zIndexClass="z-[70]"
        footer={
          <>
            <button
              type="button"
              disabled={isClearingHomologados}
              onClick={() => setIsClearHomologadosModalOpen(false)}
              className="px-5 py-2.5 text-xs font-semibold text-[var(--sigre-ink)] bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)] rounded-full cursor-pointer transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={isClearingHomologados}
              onClick={handleClearAllHomologados}
              className="px-5 py-2.5 text-xs font-semibold bg-[var(--sigre-accent)] hover:brightness-95 disabled:opacity-50 text-white rounded-full flex items-center gap-1.5 cursor-pointer transition-all"
            >
              {isClearingHomologados ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>A eliminar...</span>
                </>
              ) : (
                <>
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Eliminar Todos os Homologados</span>
                </>
              )}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-xs sm:text-sm text-[var(--sigre-ink-secondary)] leading-relaxed">
            Tem a certeza que deseja <strong>apagar todos os dados já homologados</strong> no sistema?
          </p>

          <div className="bg-[var(--sigre-bg)] rounded-[20px] p-4 text-xs text-[var(--sigre-ink-secondary)] space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold text-[var(--sigre-ink)]">
              <ShieldCheck className="w-4 h-4 text-[var(--sigre-accent)]" />
              <span>Elementos que serão eliminados:</span>
            </div>
            <ul className="list-disc list-inside space-y-1 text-[11px] text-[var(--sigre-muted)]">
              <li>Todas as candidaturas aprovadas / homologadas ({counts.aprovados} registo(s)).</li>
              <li>Directores e professores homologados registados na base central.</li>
              <li>Declarações e registos com estatuto homologado na rede DME Quêssua.</li>
            </ul>
          </div>

          <p className="text-[11px] text-[var(--sigre-muted)]">
            Os pedidos ainda <em>pendentes</em> de avaliação serão preservados intactos.
          </p>
        </div>
      </ModalShell>

      {/* DELETE INDIVIDUAL APPLICATION MODAL */}
      <ModalShell
        isOpen={Boolean(appToDelete)}
        onClose={() => setAppToDelete(null)}
        title="Eliminar Registo Homologado"
        subtitle="Remover homologação de quadro"
        icon="delete_forever"
        maxWidthClass="max-w-md"
        zIndexClass="z-[70]"
        footer={
          <>
            <button
              type="button"
              disabled={isDeletingApp}
              onClick={() => setAppToDelete(null)}
              className="px-5 py-2.5 text-xs font-semibold text-[var(--sigre-ink)] bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)] rounded-full cursor-pointer transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={isDeletingApp}
              onClick={handleConfirmDeleteApp}
              className="px-5 py-2.5 text-xs font-semibold bg-[var(--sigre-accent)] hover:brightness-95 disabled:opacity-50 text-white rounded-full flex items-center gap-1.5 cursor-pointer transition-all"
            >
              {isDeletingApp ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>A eliminar...</span>
                </>
              ) : (
                <>
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Eliminar Registo</span>
                </>
              )}
            </button>
          </>
        }
      >
        {appToDelete && (
          <div className="space-y-3">
            <p className="text-xs sm:text-sm text-[var(--sigre-ink-secondary)] leading-relaxed">
              Deseja eliminar a homologação de <strong>{appToDelete.fullName}</strong> ({appToDelete.roleRequested || 'Quadro'}) afecto(a) à escola <strong>{appToDelete.schoolName}</strong>?
            </p>
            <div className="p-3.5 bg-[var(--sigre-bg)] rounded-[20px] text-xs space-y-1">
              <div><span className="text-[var(--sigre-muted)]">B.I.:</span> <strong className="text-[var(--sigre-ink)] font-mono">{appToDelete.biNumber}</strong></div>
              <div><span className="text-[var(--sigre-muted)]">Homologado por:</span> <span className="text-[var(--sigre-ink-secondary)]">{appToDelete.approvedBy || 'DME'}</span></div>
              {appToDelete.approvedAt && <div><span className="text-[var(--sigre-muted)]">Data:</span> <span className="text-[var(--sigre-ink-secondary)]">{appToDelete.approvedAt}</span></div>}
            </div>
          </div>
        )}
      </ModalShell>

      {/* EDIT / REASSIGN CARGO MODAL */}
      <ModalShell
        isOpen={Boolean(appToEditCargo)}
        onClose={() => setAppToEditCargo(null)}
        title="Atribuir / Alterar Cargo Funcional"
        subtitle={appToEditCargo?.fullName || ''}
        icon="work"
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              disabled={isSavingCargo}
              onClick={() => setAppToEditCargo(null)}
              className="w-full sm:w-auto min-h-[40px] px-5 py-2 text-xs font-semibold text-[var(--sigre-ink)] bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)] rounded-full cursor-pointer transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={isSavingCargo}
              onClick={handleConfirmEditCargo}
              className="w-full sm:w-auto min-h-[40px] px-5 py-2 text-xs font-semibold bg-[var(--sigre-accent)] hover:brightness-95 disabled:opacity-50 text-white rounded-full flex items-center justify-center gap-1.5 cursor-pointer transition-all"
            >
              <Check className="w-4 h-4 text-white" />
              <span>{isSavingCargo ? 'A sincronizar...' : 'Guardar e Sincronizar Cargo'}</span>
            </button>
          </>
        }
      >
        {appToEditCargo && (
          <div className="space-y-4 text-xs">
            <div>
              <label className="block font-semibold text-[var(--sigre-ink-secondary)] mb-1">Âmbito Institucional</label>
              <select
                value={editCargoScope}
                onChange={(e) => {
                  const nextScope = e.target.value as 'escola' | 'administracao';
                  setEditCargoScope(nextScope);
                  if (nextScope === 'escola' && (!editCargoSchoolName || editCargoSchoolName.includes('Direcção Municipal'))) {
                    setEditCargoSchoolName(schools[0]?.name || '');
                  }
                }}
                className="w-full px-3.5 py-2.5 bg-[var(--sigre-bg)] border-0 rounded-[14px] text-xs font-semibold text-[var(--sigre-ink)] focus:outline-none focus:bg-white focus:ring-2 focus:ring-[var(--sigre-accent)]/25"
              >
                <option value="administracao">Direcção Municipal da Educação (DME)</option>
                <option value="escola">Unidade Escolar (Direcção / Docência)</option>
              </select>
            </div>

            {editCargoScope === 'administracao' ? (
              <>
                <div>
                  <label className="block font-semibold text-[var(--sigre-ink-secondary)] mb-1">Cargo na DME</label>
                  <select
                    value={editCargoAdminRole}
                    onChange={(e) => setEditCargoAdminRole(e.target.value as AdminStaffRole)}
                    className="w-full px-3.5 py-2.5 bg-[var(--sigre-bg)] border-0 rounded-[14px] text-xs font-semibold text-[var(--sigre-ink)] focus:outline-none focus:bg-white focus:ring-2 focus:ring-[var(--sigre-accent)]/25"
                  >
                    <option value="chefe_reparticao">Chefe de Repartição / Ensino Geral</option>
                    <option value="inspetor_escolar">Inspector(a) Escolar Municipal</option>
                    <option value="tecnico_estatistica">Técnico(a) de Planeamento e Estatística</option>
                    <option value="tecnico_recursos_humanos">Técnico(a) de Recursos Humanos / Secretaria</option>
                  </select>
                </div>
                <div className="p-3.5 rounded-[20px] bg-[var(--sigre-bg)] space-y-1">
                  <p className="font-semibold text-[var(--sigre-ink)]">{ADMIN_CARGO_PROFILES[editCargoAdminRole].department}</p>
                  <p className="text-[11px] text-[var(--sigre-muted)]">{ADMIN_CARGO_PROFILES[editCargoAdminRole].accessScope}</p>
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="block font-semibold text-[var(--sigre-ink-secondary)] mb-1">Cargo na Escola</label>
                  <select
                    value={editCargoSchoolRole}
                    onChange={(e) => setEditCargoSchoolRole(e.target.value as SchoolStaffRole)}
                    className="w-full px-3.5 py-2.5 bg-[var(--sigre-bg)] border-0 rounded-[14px] text-xs font-semibold text-[var(--sigre-ink)] focus:outline-none focus:bg-white focus:ring-2 focus:ring-[var(--sigre-accent)]/25"
                  >
                    <option value="diretor_geral">Director(a) Geral da Unidade Escolar</option>
                    <option value="subdiretor_pedagogico">Subdirector(a) Pedagógico(a)</option>
                    <option value="subdiretor_administrativo">Subdirector(a) Administrativo(a)</option>
                    <option value="secretario_escolar">Secretário(a) Escolar</option>
                    <option value="coordenador_pedagogico">Coordenador(a) Pedagógico(a) / Turno</option>
                    <option value="professor">Professor(a) / Docente</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[var(--sigre-ink-secondary)] mb-1">Escola de Afectação</label>
                  <select
                    value={editCargoSchoolName}
                    onChange={(e) => setEditCargoSchoolName(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[var(--sigre-bg)] border-0 rounded-[14px] text-xs font-semibold text-[var(--sigre-ink)] focus:outline-none focus:bg-white focus:ring-2 focus:ring-[var(--sigre-accent)]/25"
                  >
                    {schools.map((s) => (
                      <option key={s.id} value={s.name}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="p-3.5 rounded-[20px] bg-[var(--sigre-bg)] space-y-1">
                  <p className="font-semibold text-[var(--sigre-ink)]">{SCHOOL_CARGO_PROFILES[editCargoSchoolRole].label}</p>
                  <p className="text-[11px] text-[var(--sigre-muted)]">{SCHOOL_CARGO_PROFILES[editCargoSchoolRole].accessScope}</p>
                </div>
              </>
            )}
          </div>
        )}
      </ModalShell>
    </div>
  );
};
