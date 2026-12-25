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
  const [applications, setApplications] = useState<PendingApplication[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'todos' | 'pendente' | 'indefinido' | 'aprovado' | 'rejeitado'>('pendente');
  const [roleScopeFilter, setRoleScopeFilter] = useState<'todos' | 'diretor' | 'membro_dme' | 'funcionario' | 'professor'>('todos');
  const [selectedSchoolFilter, setSelectedSchoolFilter] = useState<string>('todas');
  const [selectedClasseFilter, setSelectedClasseFilter] = useState<string>('todas');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [selectedApp, setSelectedApp] = useState<PendingApplication | null>(null);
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
  const [dispatchNumber, setDispatchNumber] = useState('Despacho nº 104/DME/2026');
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

  // Unified school options from registered schools and applications
  const availableSchoolOptions = useMemo(() => {
    const map = new Map<string, string>();
    schools.forEach((s) => {
      if (s?.name) {
        const clean = s.name.trim().replace(/\s+/g, ' ');
        const key = normalizeSchoolText(clean);
        if (key && !map.has(key)) map.set(key, clean);
      }
    });
    applications.forEach((a) => {
      if (a?.schoolName && a.type !== 'membro_dme' && a.scope !== 'administracao') {
        const clean = a.schoolName.trim().replace(/\s+/g, ' ');
        const key = normalizeSchoolText(clean);
        if (key && !map.has(key)) map.set(key, clean);
      }
    });
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'pt'));
  }, [schools, applications]);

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
    setDispatchNumber(`Despacho de Homologação nº ${Math.floor(100 + Math.random() * 900)}/DME/2026`);
    setAppointmentYear(2026);
    setApprovalNotes(
      isDmeStaff
        ? `Homologado como ${ADMIN_CARGO_PROFILES[inferAdminStaffRole(app)].label} na Direcção Municipal da Educação de Quêssua.`
        : `Homologado e empossado pela Direção Municipal da Educação.`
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
    if (emailLow === OFFICIAL_DME_ADMIN_EMAIL.toLowerCase() || emailLow === 'beliziodos20@gmail.com') {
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
        showToast?.(res.error || 'Não foi possível alterar o cargo selecionado.');
      }
    } catch (err) {
      console.error('[AdminApprovals] Erro ao alterar cargo:', err);
      showToast?.('Ocorreu um erro ao atualizar o cargo.');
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

        const notify = showToast || alert;
        notify(`Registo de "${updated.fullName}" (${updated.roleRequested || 'Quadros DME'}) homologado e sincronizado na nuvem com sucesso!`);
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
        const notify = showToast || alert;
        notify(
          wasApproved
            ? `Homologação de "${appToReject.fullName}" invalidada. A conta encontra-se agora inativa (acesso suspenso mesmo com credenciais).`
            : `Inscrição de "${appToReject.fullName}" indeferida e conta marcada como inativa.`
        );
      }
    } finally {
      setIsSubmitting(false);
      setIsRejectModalOpen(false);
      setAppToReject(null);
    }
  };

  return (
    <div id="admin-approvals-page" className="w-full min-h-screen bg-[#F2F2F7]">
      <Hero
        onOpenGetStarted={onOpenGetStarted}
        customTitle="Homologações"
        isLoggedIn={isLoggedIn}
      />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 relative z-10 space-y-5">
        {/* Bento Row 1 (8/4): Unified Controls + Distribution Chart */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <section className="lg:col-span-8 bg-white rounded-[28px] border-0 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 sm:p-5 space-y-4 flex flex-col justify-between">
            {/* Status Tabs + Primary Actions */}
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
              <div className="inline-flex items-center gap-1 p-1.5 rounded-full bg-[#F2F2F7] overflow-x-auto scrollbar-none tabular-nums max-w-full">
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
                          ? 'bg-white text-[#232529] shadow-[var(--shadow-soft-pill)]'
                          : 'bg-transparent text-[#6E6E73] hover:text-[#232529]'
                      }`}
                    >
                      {Icon && <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#f75142]' : ''}`} />}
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
                  className="px-4 py-2 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] text-xs font-semibold transition-colors border-0 flex items-center gap-1.5 cursor-pointer active:scale-[0.97]"
                  title="Sincronizar"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-[#f75142]' : ''}`} />
                  <span>{isSyncing ? 'A sincronizar...' : 'Sincronizar'}</span>
                </button>

                {counts.aprovados > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsClearHomologadosModalOpen(true)}
                    className="px-3.5 py-2 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#6E6E73] hover:text-[#f75142] text-xs font-medium transition-colors border-0 flex items-center gap-1.5 cursor-pointer active:scale-[0.97]"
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
              <div className="inline-flex items-center gap-1 p-1.5 rounded-full bg-[#F2F2F7] overflow-x-auto scrollbar-none tabular-nums max-w-full self-start">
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
                          ? 'bg-white text-[#232529] shadow-[var(--shadow-soft-pill)]'
                          : 'bg-transparent text-[#6E6E73] hover:text-[#232529]'
                      }`}
                    >
                      {Icon && <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#f75142]' : ''}`} />}
                      <span>{roleTab.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-col md:flex-row gap-2.5 items-stretch md:items-center">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-[#6E6E73] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Pesquisar nome, escola ou B.I."
                    className="w-full h-10 pl-10 pr-9 bg-[#F2F2F7] border-0 rounded-full text-xs sm:text-sm text-[#232529] focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#232529]/10 focus:shadow-[var(--shadow-soft-card)] transition-all placeholder:text-[#6E6E73]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6E6E73] hover:text-[#232529] cursor-pointer"
                      title="Limpar pesquisa"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="w-full md:w-auto min-w-0 md:min-w-[175px] md:max-w-[230px] shrink-0">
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

                <div className="w-full md:w-auto min-w-0 md:min-w-[155px] md:max-w-[180px] shrink-0">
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

                <div className="flex items-center gap-1 bg-[#F2F2F7] p-1 rounded-full shrink-0 self-end md:self-auto">
                  <button
                    type="button"
                    onClick={() => setViewMode('cards')}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer border-0 active:scale-[0.97] ${
                      viewMode === 'cards'
                        ? 'bg-white text-[#232529] shadow-[var(--shadow-soft-pill)]'
                        : 'bg-transparent text-[#6E6E73] hover:text-[#232529]'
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
                        ? 'bg-white text-[#232529] shadow-[var(--shadow-soft-pill)]'
                        : 'bg-transparent text-[#6E6E73] hover:text-[#232529]'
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

          <section className="lg:col-span-4 bg-white rounded-[28px] border-0 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 flex flex-col justify-between">
            <div className="flex items-baseline justify-between gap-2 mb-3">
              <h2 className="text-sm font-semibold text-[#232529]">Estado dos Pedidos</h2>
              <span className="text-xs font-medium text-[#6E6E73] tabular-nums">{counts.total} total</span>
            </div>
            <CapsulePillBarChart
              height={128}
              data={[
                { label: 'Pendentes', value: counts.pendentes, color: '#f75142', displayValue: String(counts.pendentes) },
                { label: 'Homolog.', value: counts.aprovados, color: '#232529', displayValue: String(counts.aprovados) },
                { label: 'Indef.', value: counts.indefinidos, color: '#383B42', displayValue: String(counts.indefinidos) },
                { label: 'Rejeit.', value: counts.rejeitados, color: '#6E6E73', displayValue: String(counts.rejeitados) },
              ]}
            />
          </section>
        </div>

        {/* Empty State */}
        {filteredApps.length === 0 ? (
          <div className="bg-white rounded-[28px] p-10 text-center border-0 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04]">
            <p className="text-sm font-semibold text-[#232529]">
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
              className="mt-4 px-5 py-2 bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] text-xs font-semibold rounded-full border-0 transition-colors cursor-pointer"
            >
              Limpar filtros
            </button>
          </div>
        ) : viewMode === 'cards' ? (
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
                  className={`bg-white rounded-[24px] p-4 sm:p-5 border-0 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] hover:shadow-[var(--shadow-soft-hover)] transition-all overflow-hidden min-w-0 ${
                    isRejected ? 'opacity-80' : ''
                  }`}
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3.5 min-w-0">
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      <div className="w-11 h-11 rounded-full bg-[#f75142]/12 text-[#f75142] font-bold text-sm flex items-center justify-center shrink-0">
                        {app.fullName.charAt(0)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-[#232529] truncate">
                            {app.fullName}
                          </h3>
                          <span className="text-xs text-[#6E6E73]">{roleLabel}</span>
                          {(app.isLinkRequest || app.linkedTeacherId) && (
                            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#f75142]/10 text-[#f75142]">
                              Pedido de vínculo
                            </span>
                          )}
                          {isPending && (
                            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#F2F2F7] text-[#383B42]">
                              Pendente
                            </span>
                          )}
                          {isApproved && (
                            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#f75142] text-white">
                              Homologado
                            </span>
                          )}
                          {isRejected && (
                            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#f75142]/10 text-[#f75142]">
                              Indeferido
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#6E6E73] mt-0.5 min-w-0">
                          <span className="truncate">{app.schoolName}</span>
                          {app.biNumber && <span className="font-mono text-[#6E6E73]/80">{app.biNumber}</span>}
                        </div>
                        {isRejected && app.rejectionReason && (
                          <p className="text-[11px] text-[#f75142] mt-0.5 truncate">
                            Motivo: {app.rejectionReason}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0 pt-2 md:pt-0">
                      <button
                        type="button"
                        onClick={() => setSelectedApp(app)}
                        className="px-4 py-1.5 min-h-[36px] rounded-full text-xs font-semibold border-0 bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] transition-colors flex items-center gap-1.5 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5 text-[#6E6E73]" />
                        <span>Dossiê</span>
                      </button>

                      {isApproved && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleOpenEditCargo(app)}
                            className="px-4 py-1.5 min-h-[36px] rounded-full text-xs font-semibold border-0 bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] transition-colors flex items-center gap-1.5 cursor-pointer"
                            title="Alterar cargo"
                          >
                            <Briefcase className="w-3.5 h-3.5 text-[#6E6E73]" />
                            <span>Cargo</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenReject(app)}
                            className="px-4 py-1.5 min-h-[36px] rounded-full text-xs font-semibold border-0 bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#383B42] transition-colors flex items-center gap-1.5 cursor-pointer"
                            title="Invalidar"
                          >
                            <UserX className="w-3.5 h-3.5 text-[#6E6E73]" />
                            <span>Invalidar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setAppToDelete(app)}
                            className="w-9 h-9 rounded-full border-0 bg-[#f75142]/10 text-[#f75142] hover:bg-[#f75142]/15 transition-colors flex items-center justify-center cursor-pointer"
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
                            className="px-4 py-1.5 min-h-[36px] rounded-full text-xs font-semibold border-0 bg-[#f75142] hover:brightness-95 text-white shadow-[var(--shadow-soft-cta)] transition-all flex items-center gap-1.5 cursor-pointer"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>Reactivar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setAppToDelete(app)}
                            className="w-9 h-9 rounded-full border-0 bg-[#f75142]/10 text-[#f75142] hover:bg-[#f75142]/15 transition-colors flex items-center justify-center cursor-pointer"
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
                            className="px-4 py-1.5 min-h-[36px] rounded-full text-xs font-semibold border-0 bg-[#f75142]/10 text-[#f75142] hover:bg-[#f75142]/15 transition-colors flex items-center gap-1.5 cursor-pointer"
                          >
                            <UserX className="w-3.5 h-3.5" />
                            <span>Recusar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenApprove(app)}
                            className="px-4 py-1.5 min-h-[36px] rounded-full text-xs font-semibold border-0 bg-[#f75142] hover:brightness-95 text-white shadow-[var(--shadow-soft-cta)] transition-all flex items-center gap-1.5 cursor-pointer"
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
            <div className="w-full overflow-x-clip px-2 sm:px-3 py-3">
              <table className="soft-table w-full text-left text-xs text-[#383B42]">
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
                            <div className="w-9 h-9 rounded-full bg-[#f75142]/12 text-[#f75142] font-bold flex items-center justify-center shrink-0">
                              {app.fullName.charAt(0)}
                            </div>
                            <div className="min-w-0">
                              <strong className="block text-[#232529] font-semibold">{app.fullName}</strong>
                              <span className="text-[11px] text-[#6E6E73]">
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
                                <span className="inline-block ml-1.5 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#f75142]/10 text-[#f75142]">
                                  Pedido de vínculo
                                </span>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="font-medium text-[#232529]">
                          {app.schoolName}
                        </td>
                        <td>
                          <span className="font-mono text-[#383B42] font-medium">{app.biNumber}</span>
                          <span className="block text-[11px] text-[#6E6E73]">{app.phone}</span>
                        </td>
                        <td>
                          <span className="text-[#232529] font-medium">{app.nivelAcademico || 'Licenciado'}</span>
                          <span className="block text-[11px] text-[#6E6E73]">{app.regimeTrabalho || 'Efectivo'}</span>
                        </td>
                        <td>
                          {isPending && (
                            <span className="inline-flex items-center text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#F2F2F7] text-[#383B42]">
                              Pendente
                            </span>
                          )}
                          {isApproved && (
                            <span className="inline-flex items-center text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#f75142] text-white">
                              Homologado
                            </span>
                          )}
                          {isRejected && (
                            <span className="inline-flex items-center text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#f75142]/10 text-[#f75142]">
                              Indeferido
                            </span>
                          )}
                        </td>
                        <td className="text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedApp(app)}
                              className="w-8 h-8 rounded-full border-0 bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#383B42] flex items-center justify-center transition-colors cursor-pointer"
                              title="Ver Ficha"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            {isApproved && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditCargo(app)}
                                  className="px-3 py-1.5 rounded-full border-0 bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
                                  title="Atribuir ou alterar cargo funcional"
                                >
                                  <Briefcase className="w-3 h-3 text-[#6E6E73]" />
                                  <span>Cargo</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenReject(app)}
                                  className="px-3 py-1.5 rounded-full border-0 bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#383B42] font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
                                  title="Invalidar Homologação"
                                >
                                  <UserX className="w-3 h-3 text-[#6E6E73]" />
                                  <span>Invalidar</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setAppToDelete(app)}
                                  className="w-8 h-8 rounded-full border-0 bg-[#f75142]/10 hover:bg-[#f75142]/15 text-[#f75142] flex items-center justify-center transition-colors cursor-pointer"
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
                                  className="px-3 py-1.5 rounded-full border-0 bg-[#f75142] hover:brightness-95 text-white font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
                                  title="Validar e Reactivar Homologação"
                                >
                                  <Check className="w-3 h-3 text-white" />
                                  <span>Validar</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setAppToDelete(app)}
                                  className="w-8 h-8 rounded-full border-0 bg-[#f75142]/10 hover:bg-[#f75142]/15 text-[#f75142] flex items-center justify-center transition-colors cursor-pointer"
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
                                  className="w-8 h-8 rounded-full border-0 bg-[#f75142]/10 hover:bg-[#f75142]/15 text-[#f75142] flex items-center justify-center transition-colors cursor-pointer"
                                  title="Invalidar / Indeferir"
                                >
                                  <UserX className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenApprove(app)}
                                  className="px-3 py-1.5 rounded-full border-0 bg-[#f75142] hover:brightness-95 text-white font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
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
              className="px-6 py-2.5 rounded-full bg-white hover:bg-[#F2F2F7] border-0 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] text-xs font-semibold text-[#232529] flex items-center gap-2 transition-all cursor-pointer disabled:opacity-60"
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

      </main>

      {/* APPROVE MODAL - Refined Structure */}
      {isApproveModalOpen && appToApprove && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[92dvh] flex flex-col p-4 sm:p-6 shadow-lg border border-slate-200 animate-in fade-in zoom-in-95 duration-200">
            {/* Header */}
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 shrink-0">
              <div className="flex items-center gap-3">
                <span className="w-10 h-10 rounded-xl bg-slate-100 text-[#232529] border border-slate-200 flex items-center justify-center shrink-0">
                  <Award className="w-5 h-5" />
                </span>
                <h3 className="text-base font-semibold text-[#232529]">
                  {appToApprove.type === 'membro_dme' || appToApprove.scope === 'administracao'
                    ? 'Homologação de Cargo na Direcção Municipal (DME)'
                    : 'Homologação e Enquadramento Funcional'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsApproveModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Form Body */}
            <div className="mt-4 space-y-4 overflow-y-auto pr-1 text-xs">
              {/* Candidate Quick Summary */}
              <div className="bg-slate-50 p-3.5 rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04]">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <span className="text-slate-400 block font-semibold text-[11px]">Candidato(a)</span>
                    <strong className="text-slate-900 text-xs">{appToApprove.fullName}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block font-semibold text-[11px]">N.º do BI</span>
                    <span className="font-mono text-slate-800 text-xs font-semibold">{appToApprove.biNumber}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block font-semibold text-[11px]">Cargo Solicitado</span>
                    <span className="text-slate-800 text-xs font-medium">
                      {appToApprove.roleRequested ||
                        (appToApprove.type === 'membro_dme' || appToApprove.scope === 'administracao'
                          ? 'Chefe de Repartição / Ensino Geral'
                          : 'Director(a) Geral')}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block font-semibold text-[11px]">Contacto</span>
                    <span className="text-slate-800 text-xs">{appToApprove.phone}</span>
                  </div>
                </div>
              </div>

              {/* SECTION 1: Nomeação Institucional e Atribuição Funcional de Cargo */}
              <div className="p-3.5 bg-slate-50 rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] space-y-3">
                <div className="flex items-center gap-2 font-semibold text-[#232529] text-xs">
                  <Building2 className="w-4 h-4 text-[#232529]" />
                  <span>
                    {approveScope === 'administracao'
                      ? '1. Lotação & Atribuição de Cargo na DME'
                      : '1. Atribuição de Cargo & Afetação Escolar'}
                  </span>
                </div>

                {/* Scope selector so Admin can confirm or reassign DME vs School */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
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
                      className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-[#f75142]/20"
                    >
                      <option value="escola">Unidade Escolar (Direcção / Docência)</option>
                      <option value="administracao">Direcção Municipal da Educação (DME)</option>
                    </select>
                  </div>

                  {approveScope === 'administracao' ? (
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Cargo Funcional Atribuído na DME
                      </label>
                      <select
                        value={approveAdminRole}
                        onChange={(e) => setApproveAdminRole(e.target.value as AdminStaffRole)}
                        className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-[#232529] focus:ring-2 focus:ring-[#f75142]/20"
                      >
                        <option value="chefe_reparticao">Chefe de Repartição / Ensino Geral</option>
                        <option value="inspetor_escolar">Inspector(a) Escolar Municipal</option>
                        <option value="tecnico_estatistica">Técnico(a) de Planeamento & Estatística</option>
                        <option value="tecnico_recursos_humanos">Técnico(a) de Recursos Humanos / Secretaria</option>
                      </select>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Cargo Funcional Atribuído na Escola
                      </label>
                      <select
                        value={approveSchoolRole}
                        onChange={(e) => setApproveSchoolRole(e.target.value as SchoolStaffRole)}
                        className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-[#232529] focus:ring-2 focus:ring-[#f75142]/20"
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
                  <div className="p-2.5 rounded-xl bg-white border border-slate-200 text-[11px] text-slate-700">
                    <span className="font-semibold text-[#232529]">Competências do Cargo: </span>
                    {ADMIN_CARGO_PROFILES[approveAdminRole].accessScope}
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Escola Afeta ao Mandato
                    </label>
                    <select
                      value={targetSchoolName}
                      onChange={(e) => setTargetSchoolName(e.target.value)}
                      className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-[#f75142]/20"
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
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      N.º do Despacho de Nomeação / Portaria
                    </label>
                    <input
                      type="text"
                      value={dispatchNumber}
                      onChange={(e) => setDispatchNumber(e.target.value)}
                      placeholder="Ex.: Despacho nº 104/DME/2026"
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:ring-2 focus:ring-[#f75142]/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Ano de Posse / Entrada em Exercício
                    </label>
                    <input
                      type="number"
                      value={appointmentYear}
                      onChange={(e) => setAppointmentYear(Number(e.target.value))}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:ring-2 focus:ring-[#f75142]/20"
                    />
                  </div>
                </div>
              </div>

              {/* SECTION 2: Dados Complementares de Enquadramento */}
              <div className="p-3.5 bg-slate-50 rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-semibold text-[#232529] text-xs">
                    <GraduationCap className="w-4 h-4 text-[#232529]" />
                    <span>2. Dados Complementares de Enquadramento (Documentos em Mãos)</span>
                  </div>
                </div>

                {/* Nível Académico & Outro */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Nível Académico / Habilitações Oficiais (SIGE)
                    </label>
                    <select
                      value={nivelAcademico}
                      onChange={(e) => setNivelAcademico(e.target.value)}
                      className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:ring-2 focus:ring-[#f75142]/20"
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
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Especifique o Nível Académico
                      </label>
                      <input
                        type="text"
                        value={nivelAcademicoOutro}
                        onChange={(e) => setNivelAcademicoOutro(e.target.value)}
                        placeholder="Ex.: Especialização Internacional"
                        className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:ring-2 focus:ring-[#f75142]/20"
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Regime de Trabalho / Vínculo
                      </label>
                      <select
                        value={regimeTrabalho}
                        onChange={(e) => setRegimeTrabalho(e.target.value)}
                        className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:ring-2 focus:ring-[#f75142]/20"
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

                {/* Tempo de Serviço na Educação com atalhos */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700">
                      Tempo de Serviço na Educação (Anos)
                    </label>
                    <div className="flex items-center gap-1">
                      {[0, 2, 5, 10, 15].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setAnosServico(preset)}
                          className={`px-2 py-0.5 text-[11px] rounded-md font-semibold transition-colors cursor-pointer ${
                            anosServico === preset
                              ? 'bg-[#f75142] text-white'
                              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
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
                      className="w-9 h-9 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-bold flex items-center justify-center cursor-pointer"
                    >
                      -
                    </button>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={anosServico}
                      onChange={(e) => setAnosServico(Math.max(0, parseInt(e.target.value, 10) || 0))}
                      className="flex-1 p-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-center text-slate-800 focus:ring-2 focus:ring-[#f75142]/20"
                    />
                    <button
                      type="button"
                      onClick={() => setAnosServico(anosServico + 1)}
                      className="w-9 h-9 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-bold flex items-center justify-center cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>

                {/* Classificação Pedagógica & Especialidade */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Classificação / Formação Pedagógica
                    </label>
                    <select
                      value={classificacaoPedagogica}
                      onChange={(e) => setClassificacaoPedagogica(e.target.value)}
                      className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:ring-2 focus:ring-[#f75142]/20"
                    >
                      <option value="Com magistério e com IMNE completo">Com magistério e com IMNE completo</option>
                      <option value="Com magistério e sem IMNE">Com magistério e sem IMNE</option>
                      <option value="Sem magistério e com formação pedagógica">Sem magistério e com formação pedagógica</option>
                      <option value="Sem magistério e sem formação pedagógica">Sem magistério e sem formação pedagógica</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Especialidade / Curso de Formação
                    </label>
                    <input
                      type="text"
                      value={especialidadeCurso}
                      onChange={(e) => setEspecialidadeCurso(e.target.value)}
                      placeholder="Ex.: Gestão e Administração Escolar"
                      className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:ring-2 focus:ring-[#f75142]/20"
                    />
                  </div>
                </div>

                {/* N.º Diploma & N.º Mecanográfico */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      N.º do Certificado / Diploma de Habilitações
                    </label>
                    <input
                      type="text"
                      value={numeroCertificadoDiploma}
                      onChange={(e) => setNumeroCertificadoDiploma(e.target.value)}
                      placeholder="Ex.: DIP-MED-2018/88921"
                      className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-800 focus:ring-2 focus:ring-[#f75142]/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      N.º Mecanográfico (Folha) ou NIF
                    </label>
                    <input
                      type="text"
                      value={numeroMecanograficoOuNif}
                      onChange={(e) => setNumeroMecanograficoOuNif(e.target.value)}
                      placeholder="Ex.: MEC-008921 ou NIF oficial"
                      className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-800 focus:ring-2 focus:ring-[#f75142]/20"
                    />
                  </div>
                </div>

                {/* Data de Início e Confirmação Presencial */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Data Oficial de Início de Funções
                    </label>
                    <input
                      type="date"
                      value={dataInicioFuncoes}
                      onChange={(e) => setDataInicioFuncoes(e.target.value)}
                      className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:ring-2 focus:ring-[#f75142]/20"
                    />
                  </div>

                  <div className="flex items-center">
                    <label className="flex items-center gap-2 p-2.5 bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] cursor-pointer hover:bg-slate-50 transition-colors w-full">
                      <input
                        type="checkbox"
                        checked={documentosConferidosPresencialmente}
                        onChange={(e) => setDocumentosConferidosPresencialmente(e.target.checked)}
                        className="w-4 h-4 text-[#232529] rounded-sm focus:ring-[#f75142]/20 border-slate-300"
                      />
                      <span className="text-xs font-semibold text-slate-800 select-none">
                        Documentos físicos originais conferidos presencialmente
                      </span>
                    </label>
                  </div>
                </div>
              </div>

              {/* SECTION 3: Despacho e Observações */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Parecer / Observações do Administrador
                </label>
                <textarea
                  rows={2}
                  value={approvalNotes}
                  onChange={(e) => setApprovalNotes(e.target.value)}
                  placeholder="Ex.: Processo conferido de acordo com o estatuto dos agentes da Educação. Apto para início de exercício funcional."
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:ring-2 focus:ring-[#f75142]/20"
                />
              </div>

              {/* Information Alert */}
              <div className="bg-slate-100 border border-slate-200 rounded-xl p-3 text-xs text-[#232529] flex items-start gap-2">
                <Check className="w-4 h-4 text-[#232529] mt-0.5 shrink-0" />
                <span>
                  {approveScope === 'administracao' ? (
                    <>
                      Ao confirmar a homologação, o funcionário passa a integrar a <strong>Direcção Municipal da Educação (DME)</strong> no cargo funcional de <strong>{ADMIN_CARGO_PROFILES[approveAdminRole].label}</strong>, com permissões refletidas imediatamente na sua sessão.
                    </>
                  ) : (
                    <>
                      Ao confirmar a homologação, o quadro ficará <strong>Activo</strong> no cargo de <strong>{SCHOOL_CARGO_PROFILES[approveSchoolRole].label}</strong> ({targetSchoolName || appToApprove.schoolName}), com acesso imediato no Sigre.
                    </>
                  )}
                </span>
              </div>
            </div>

            {/* Footer */}
            <div className="mt-5 pt-3 border-t border-slate-100 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsApproveModalOpen(false)}
                className="w-full sm:w-auto px-4 py-2.5 min-h-[42px] text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleConfirmApprove}
                className="w-full sm:w-auto px-5 py-2.5 min-h-[42px] text-xs font-semibold bg-[#f75142] hover:brightness-95 text-white rounded-xl cursor-pointer flex items-center justify-center gap-1.5"
              >
                {isSubmitting ? (
                  <span>A homologar dados...</span>
                ) : (
                  <>
                    <Check className="w-4 h-4 shrink-0" />
                    <span>Confirmar Homologação com Documentos</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* REJECT MODAL */}
      {isRejectModalOpen && appToReject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full p-4 sm:p-6 shadow-lg border border-slate-200 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <span className="w-9 h-9 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center">
                  <UserX className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {appToReject.status === 'aprovado'
                      ? 'Invalidar Homologação & Desativar Acesso'
                      : 'Indeferir / Invalidar Homologação'}
                  </h3>
                  <p className="text-xs text-slate-500">{appToReject.fullName}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsRejectModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <p className="text-xs text-slate-600 leading-relaxed">
                {appToReject.status === 'aprovado'
                  ? 'Ao invalidar esta homologação, o utilizador ficará imediatamente INATIVO e não poderá aceder ao sistema mesmo utilizando as suas credenciais até que a homologação volte a ser validada:'
                  : 'Indique a fundamentação institucional para a recusa ou invalidação desta homologação (a conta ficará inativa até nova validação):'}
              </p>

              <textarea
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Ex.: Homologação suspensa para conferência documental; despacho de nomeação pendente de verificação; substituição funcional..."
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-400"
              />
            </div>

            <div className="mt-6 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsRejectModalOpen(false)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={!rejectReason.trim() || isSubmitting}
                onClick={handleConfirmReject}
                className="px-5 py-2 text-xs font-bold bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-xl shadow-xs cursor-pointer"
              >
                {isSubmitting
                  ? 'A registar...'
                  : appToReject.status === 'aprovado'
                  ? 'Confirmar Invalidação (Tornar Inativo)'
                  : 'Confirmar Indeferimento'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DETAIL MODAL (Dossiê Institucional) */}
      {selectedApp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[92dvh] flex flex-col p-4 sm:p-6 shadow-lg border border-slate-200 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-10 h-10 rounded-xl bg-[#f75142] text-white flex items-center justify-center shrink-0">
                  <FileCheck className="w-5 h-5 text-white" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-[#232529] truncate">Dossiê Institucional do Candidato</h3>
                  <p className="text-xs text-slate-500 truncate">Registo nº {selectedApp.id}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedApp(null)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs overflow-y-auto pr-1 flex-1">
              <div className="p-3.5 bg-slate-50 rounded-xl space-y-2.5 border border-slate-200">
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 font-medium shrink-0">Nome Completo:</span>
                  <span className="font-bold text-slate-900 text-right break-words min-w-0">{selectedApp.fullName}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 font-medium shrink-0">Cargo Pretendido:</span>
                  <span className="font-bold text-slate-900 text-right break-words min-w-0">{selectedApp.roleRequested || 'Director Geral'}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 font-medium shrink-0">N.º do BI / NIF:</span>
                  <span className="font-mono font-bold text-slate-900 text-right break-all min-w-0">{selectedApp.biNumber}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 font-medium shrink-0">Escola Afeta:</span>
                  <span className="font-bold text-slate-900 text-right break-words min-w-0">{selectedApp.schoolName}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 font-medium shrink-0">E-mail:</span>
                  <span className="text-slate-900 text-right break-all min-w-0">{selectedApp.email}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 font-medium shrink-0">Telefone:</span>
                  <span className="text-slate-900 text-right">{selectedApp.phone}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 font-medium shrink-0">Data de Submissão:</span>
                  <span className="text-slate-900 text-right">{selectedApp.createdAt}</span>
                </div>
                <div className="flex justify-between items-center gap-3">
                  <span className="text-slate-500 font-medium shrink-0">Situação Actual:</span>
                  <span className={`px-2.5 py-0.5 rounded-md font-semibold capitalize text-[11px] border ${
                    selectedApp.status === 'aprovado'
                      ? 'bg-slate-100 text-[#232529] border-slate-300'
                      : selectedApp.status === 'pendente'
                      ? 'bg-slate-50 text-slate-700 border-slate-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                  }`}>
                    {selectedApp.status === 'aprovado' ? 'Homologado' : selectedApp.status}
                  </span>
                </div>
              </div>

              {/* Complementary data if available */}
              {(selectedApp.nivelAcademico || typeof selectedApp.anosServico === 'number' || selectedApp.regimeTrabalho) && (
                <div className="p-3.5 bg-slate-50 rounded-xl space-y-2 border border-slate-200 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-[#232529] mb-1">
                    <GraduationCap className="w-4 h-4 text-[#232529] shrink-0" />
                    <span>Dados de Enquadramento Oficial</span>
                  </div>
                  {selectedApp.nivelAcademico && (
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500 font-medium shrink-0">Nível Académico:</span>
                      <strong className="text-[#232529] text-right break-words min-w-0">{selectedApp.nivelAcademico}</strong>
                    </div>
                  )}
                  {typeof selectedApp.anosServico === 'number' && (
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500 font-medium shrink-0">Tempo de Serviço:</span>
                      <strong className="text-[#232529] text-right">{selectedApp.anosServico} anos</strong>
                    </div>
                  )}
                  {selectedApp.regimeTrabalho && (
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500 font-medium shrink-0">Regime de Trabalho:</span>
                      <strong className="text-[#232529] text-right break-words min-w-0">{selectedApp.regimeTrabalho}</strong>
                    </div>
                  )}
                  {selectedApp.classificacaoPedagogica && (
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500 font-medium shrink-0">Classif. Pedagógica:</span>
                      <span className="text-[#232529] font-medium text-right break-words min-w-0">{selectedApp.classificacaoPedagogica}</span>
                    </div>
                  )}
                  {selectedApp.especialidadeCurso && (
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500 font-medium shrink-0">Especialidade / Curso:</span>
                      <span className="text-[#232529] font-medium text-right break-words min-w-0">{selectedApp.especialidadeCurso}</span>
                    </div>
                  )}
                  {selectedApp.numeroCertificadoDiploma && (
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500 font-medium shrink-0">Diploma / Certificado:</span>
                      <span className="font-mono text-[#232529] font-semibold text-right break-all min-w-0">{selectedApp.numeroCertificadoDiploma}</span>
                    </div>
                  )}
                  {selectedApp.numeroMecanograficoOuNif && (
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500 font-medium shrink-0">Mecanográfico / NIF:</span>
                      <span className="font-mono text-[#232529] font-semibold text-right break-all min-w-0">{selectedApp.numeroMecanograficoOuNif}</span>
                    </div>
                  )}
                  {selectedApp.documentosConferidosPresencialmente && (
                    <div className="flex items-center gap-1.5 text-[#232529] font-semibold pt-1 border-t border-slate-200">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#232529] shrink-0" />
                      <span>Documentação física original conferida em mãos pela Administração</span>
                    </div>
                  )}
                </div>
              )}

              {selectedApp.notes && (
                <div className="p-3 bg-slate-50 rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04]">
                  <span className="font-bold text-slate-800 block mb-1">Notas e Despacho:</span>
                  <p className="text-slate-600 leading-relaxed">{selectedApp.notes}</p>
                </div>
              )}
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-2">
                {(selectedApp.status === 'pendente' || selectedApp.status === 'rejeitado') && (
                  <button
                    type="button"
                    onClick={() => {
                      const app = selectedApp;
                      setSelectedApp(null);
                      handleOpenApprove(app);
                    }}
                    className="px-4 py-2 bg-[#f75142] hover:brightness-95 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer flex items-center gap-1.5"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>
                      {selectedApp.status === 'rejeitado'
                        ? 'Validar & Reativar Homologação'
                        : 'Homologar com Documentos'}
                    </span>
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
                    className="px-3.5 py-2 border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[#232529] text-xs font-semibold rounded-xl transition-colors cursor-pointer flex items-center gap-1.5"
                  >
                    <Briefcase className="w-3.5 h-3.5" />
                    <span>Alterar Cargo</span>
                  </button>
                )}
                {(selectedApp.status === 'pendente' || selectedApp.status === 'aprovado') && (
                  <button
                    type="button"
                    onClick={() => {
                      const app = selectedApp;
                      setSelectedApp(null);
                      handleOpenReject(app);
                    }}
                    className="px-3.5 py-2 border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold rounded-xl transition-colors cursor-pointer flex items-center gap-1.5"
                  >
                    <UserX className="w-3.5 h-3.5" />
                    <span>
                      {selectedApp.status === 'aprovado'
                        ? 'Invalidar Homologação (Inativar)'
                        : 'Indeferir Homologação'}
                    </span>
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedApp(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CLEAR ALL HOMOLOGADOS CONFIRMATION MODAL */}
      {isClearHomologadosModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-rose-200 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-4 border-b border-rose-100">
              <div className="flex items-center gap-2.5">
                <span className="w-10 h-10 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center">
                  <AlertTriangle className="w-5 h-5 text-rose-600" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Apagar Dados Homologados</h3>
                  <p className="text-xs text-rose-600 font-medium">Acção irreversível de limpeza central</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsClearHomologadosModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Tem a certeza que deseja <strong>apagar todos os dados já homologados</strong> no sistema?
              </p>
              
              <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-900 space-y-1.5">
                <div className="flex items-center gap-1.5 font-bold text-rose-950">
                  <ShieldCheck className="w-4 h-4 text-rose-700" />
                  <span>Elementos que serão eliminados:</span>
                </div>
                <ul className="list-disc list-inside space-y-1 text-[11px] text-rose-800">
                  <li>Todas as candidaturas aprovadas / homologadas ({counts.aprovados} registo(s)).</li>
                  <li>Directores e professores homologados registados na base central.</li>
                  <li>Declarações e registos com estatuto homologado na rede DME Quêssua.</li>
                </ul>
              </div>

              <p className="text-[11px] text-slate-400">
                Os pedidos ainda <em>pendentes</em> de avaliação serão preservados intactos.
              </p>
            </div>

            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                disabled={isClearingHomologados}
                onClick={() => setIsClearHomologadosModalOpen(false)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isClearingHomologados}
                onClick={handleClearAllHomologados}
                className="px-5 py-2 text-xs font-bold bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-xl shadow-xs flex items-center gap-1.5 cursor-pointer"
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
            </div>
          </div>
        </div>
      )}

      {/* DELETE INDIVIDUAL APPLICATION MODAL */}
      {appToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <span className="w-10 h-10 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center">
                  <Trash2 className="w-5 h-5 text-rose-600" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Eliminar Registo Homologado</h3>
                  <p className="text-xs text-slate-500">Remover homologação de quadro</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAppToDelete(null)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Deseja eliminar a homologação de <strong>{appToDelete.fullName}</strong> ({appToDelete.roleRequested || 'Quadro'}) afeto(a) à escola <strong>{appToDelete.schoolName}</strong>?
              </p>
              <div className="p-3 bg-slate-50 rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] text-xs space-y-1">
                <div><span className="text-slate-400">BI:</span> <strong className="text-slate-800 font-mono">{appToDelete.biNumber}</strong></div>
                <div><span className="text-slate-400">Homologado por:</span> <span className="text-slate-700">{appToDelete.approvedBy || 'DME'}</span></div>
                {appToDelete.approvedAt && <div><span className="text-slate-400">Data:</span> <span className="text-slate-700">{appToDelete.approvedAt}</span></div>}
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                disabled={isDeletingApp}
                onClick={() => setAppToDelete(null)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isDeletingApp}
                onClick={handleConfirmDeleteApp}
                className="px-5 py-2 text-xs font-bold bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-xl shadow-xs flex items-center gap-1.5 cursor-pointer"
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
            </div>
          </div>
        </div>
      )}
      {/* EDIT / REASSIGN CARGO MODAL */}
      {appToEditCargo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-lg w-full p-4 sm:p-6 shadow-lg border border-slate-200 animate-in fade-in zoom-in-95 duration-200 max-h-[92dvh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-10 h-10 rounded-xl bg-slate-100 text-[#232529] border border-slate-200 flex items-center justify-center shrink-0">
                  <Briefcase className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-semibold text-[#232529]">Atribuir / Alterar Cargo Funcional</h3>
                  <p className="text-xs text-slate-500 truncate">{appToEditCargo.fullName}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAppToEditCargo(null)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Âmbito Institucional</label>
                <select
                  value={editCargoScope}
                  onChange={(e) => {
                    const nextScope = e.target.value as 'escola' | 'administracao';
                    setEditCargoScope(nextScope);
                    if (nextScope === 'escola' && (!editCargoSchoolName || editCargoSchoolName.includes('Direcção Municipal'))) {
                      setEditCargoSchoolName(schools[0]?.name || '');
                    }
                  }}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-[#f75142]/20"
                >
                  <option value="administracao">Direcção Municipal da Educação (DME)</option>
                  <option value="escola">Unidade Escolar (Direcção / Docência)</option>
                </select>
              </div>

              {editCargoScope === 'administracao' ? (
                <>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Cargo na DME</label>
                    <select
                      value={editCargoAdminRole}
                      onChange={(e) => setEditCargoAdminRole(e.target.value as AdminStaffRole)}
                      className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-[#232529] focus:ring-2 focus:ring-[#f75142]/20"
                    >
                      <option value="chefe_reparticao">Chefe de Repartição / Ensino Geral</option>
                      <option value="inspetor_escolar">Inspector(a) Escolar Municipal</option>
                      <option value="tecnico_estatistica">Técnico(a) de Planeamento & Estatística</option>
                      <option value="tecnico_recursos_humanos">Técnico(a) de Recursos Humanos / Secretaria</option>
                    </select>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                    <p className="font-semibold text-[#232529]">{ADMIN_CARGO_PROFILES[editCargoAdminRole].department}</p>
                    <p className="text-[11px] text-slate-600">{ADMIN_CARGO_PROFILES[editCargoAdminRole].accessScope}</p>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Cargo na Escola</label>
                    <select
                      value={editCargoSchoolRole}
                      onChange={(e) => setEditCargoSchoolRole(e.target.value as SchoolStaffRole)}
                      className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-[#232529] focus:ring-2 focus:ring-[#f75142]/20"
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
                    <label className="block font-bold text-slate-700 mb-1">Escola de Afetação</label>
                    <select
                      value={editCargoSchoolName}
                      onChange={(e) => setEditCargoSchoolName(e.target.value)}
                      className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-[#f75142]/20"
                    >
                      {schools.map((s) => (
                        <option key={s.id} value={s.name}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                    <p className="font-semibold text-[#232529]">{SCHOOL_CARGO_PROFILES[editCargoSchoolRole].label}</p>
                    <p className="text-[11px] text-slate-600">{SCHOOL_CARGO_PROFILES[editCargoSchoolRole].accessScope}</p>
                  </div>
                </>
              )}
            </div>

            <div className="mt-6 flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2">
              <button
                type="button"
                disabled={isSavingCargo}
                onClick={() => setAppToEditCargo(null)}
                className="w-full sm:w-auto min-h-[40px] px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isSavingCargo}
                onClick={handleConfirmEditCargo}
                className="w-full sm:w-auto min-h-[40px] px-5 py-2 text-xs font-semibold bg-[#f75142] hover:brightness-95 disabled:opacity-50 text-white rounded-xl flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Check className="w-4 h-4 text-white" />
                <span>{isSavingCargo ? 'A sincronizar...' : 'Guardar & Sincronizar Cargo'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
