import React, { Suspense, useState, useEffect, useMemo } from 'react';
import { Search, Plus, School, CheckCircle2, Clock, Eye, Edit3, RotateCcw, ChevronLeft, ChevronRight, Users, ShieldCheck, X, UserCheck } from 'lucide-react';
import { Hero } from '../../Hero';
import type { AdminDirector, AdminSchool, DirectorRegistrationData, PendingApplication } from '../../../types';
import { getStoredDirectors, buildInitialDirectorDossier } from '../../../utils/directorStorage';
import {
  getPendingApplications,
  approveApplicationAsync,
  rejectApplicationAsync,
  assignUserCargoAsync,
  syncApplicationsFromServer,
} from '../../../utils/authApprovalStorage';
import {
  mapDirectorCargoToSchoolRole,
  SCHOOL_CARGO_PROFILES,
} from '../../../utils/roleCargoService';
import { lazyWithChunkRetry } from '../../../utils/runtimeRecovery';
import {
  loadDirectorDetailModal,
  loadDirectorRegistrationModal,
  loadDirectorApplicationModal,
} from '../../../utils/routePrefetch';
import { ModalLoadingSkeleton } from '../../common/ViewSkeletons';
import { countCanonicalDirectors } from '../../../utils/networkCounts';
import { VariableRadiusSemiDonut } from '../../charts/SigreCharts';
import { VerifiedBadge } from '../../ui/VerifiedBadge';
import { MobileFilterChips, NativeBottomSheet } from '../../mobile-native';
import { safeArray } from '../../../utils/gradeDataSanitizer';
import type { UserAccount } from '../../../types';
import { getAdminCargoProfile, hasCargoCapability } from '../../../utils/roleCargoService';
import { CargoReadOnlyBanner } from '../../common/CargoReadOnlyBanner';

const DirectorDetailModal = lazyWithChunkRetry(loadDirectorDetailModal);
const DirectorRegistrationModal = lazyWithChunkRetry(loadDirectorRegistrationModal);
const DirectorApplicationModal = lazyWithChunkRetry(loadDirectorApplicationModal);

interface AdminDirectorsPageProps {
  onOpenGetStarted: () => void;
  directors: AdminDirector[];
  schools: AdminSchool[];
  onOpenRegisterModal: () => void;
  onUpdateDirector?: (director: AdminDirector) => void;
  onAddDirector?: (director: AdminDirector) => void;
  onNavigateToApprovals?: () => void;
  isLoggedIn?: boolean;
  currentUser?: UserAccount | null;
}

export const AdminDirectorsPage: React.FC<AdminDirectorsPageProps> = ({
  onOpenGetStarted,
  directors,
  schools,
  onOpenRegisterModal,
  onUpdateDirector,
  onAddDirector,
  onNavigateToApprovals,
  isLoggedIn,
  currentUser = null,
}) => {
  const canEditDirectors =
    !currentUser ||
    hasCargoCapability(currentUser, 'canManageSchools') ||
    hasCargoCapability(currentUser, 'canManageDmeStaff');
  const cargoLabel = currentUser ? (currentUser.cargoTitle || getAdminCargoProfile(currentUser).shortLabel) : undefined;
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [naturezaFilter, setNaturezaFilter] = useState('all');
  const [formacaoFilter, setFormacaoFilter] = useState('all');

  // Pagination state (default: 10 items per page)
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Detailed stored director registration records (source of truth for rich dossiers)
  const [detailedDirectors, setDetailedDirectors] = useState<DirectorRegistrationData[]>(() => {
    return getStoredDirectors();
  });

  // Modals / Drawer state
  const [detailModalDirector, setDetailModalDirector] = useState<DirectorRegistrationData | null>(null);
  const [editingDirectorData, setEditingDirectorData] = useState<DirectorRegistrationData | null>(null);
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);
  const [isMobileFilterSheetOpen, setIsMobileFilterSheetOpen] = useState(false);

  // Pending Director Candidacies Workflow State
  const [activeTab, setActiveTab] = useState<'diretores' | 'candidaturas'>('diretores');
  const [pendingApplications, setPendingApplications] = useState<PendingApplication[]>(() => {
    return getPendingApplications('diretor').filter((a) => a.status === 'pendente');
  });
  const [selectedApplication, setSelectedApplication] = useState<PendingApplication | null>(null);
  const [approvalToast, setApprovalToast] = useState<string | null>(null);

  const refreshPending = () => {
    setPendingApplications(getPendingApplications('diretor').filter((a) => a.status === 'pendente'));
  };

  // Sync stored directors and pending candidacies on mount and real-time updates
  useEffect(() => {
    const handleSync = () => {
      setDetailedDirectors(getStoredDirectors());
      refreshPending();
    };
    handleSync();
    syncApplicationsFromServer(false)
      .then(() => refreshPending())
      .catch((err) => console.error('[AdminDirectors] Erro ao sincronizar candidaturas:', err));
    window.addEventListener('sigre-data-synced', handleSync);
    return () => window.removeEventListener('sigre-data-synced', handleSync);
  }, []);

  const handleApproveApplication = async (appId: string) => {
    const res = await approveApplicationAsync(appId, 'Administrador Central (DME)');
    if (res.success && res.app) {
      const updated = res.app;
      refreshPending();
      setApprovalToast(`Candidatura de ${updated.fullName} homologada com sucesso! Director(a) credenciado(a).`);
      setTimeout(() => setApprovalToast(null), 4500);

      if (onAddDirector) {
        const newDirector: AdminDirector = {
          id: 'dir-' + Date.now(),
          name: updated.fullName,
          schoolName: updated.schoolName,
          email: updated.email,
          phone: updated.phone,
          status: 'Ativo',
          appointmentYear: 2026,
          performanceRating: 9.8,
          teachersCount: 0,
          studentsCount: 0,
          location: updated.municipality || 'Quêssua',
        };
        onAddDirector(newDirector);
      }
    }
  };

  const handleRejectApplication = async (appId: string, reason: string) => {
    const res = await rejectApplicationAsync(appId, reason, 'Administrador Central (DME)');
    if (res.success) {
      refreshPending();
      setApprovalToast(`Candidatura recusada. Notificação emitida para o candidato.`);
      setTimeout(() => setApprovalToast(null), 4500);
    }
  };

  // Reset pagination when search or filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, statusFilter, naturezaFilter, formacaoFilter, pageSize]);

  // Helper to resolve detailed registration dossier for any director — ALWAYS preserving d.id
  const getDossierForDirector = (d: AdminDirector): DirectorRegistrationData => {
    if (d.registrationData) {
      return {
        ...d.registrationData,
        id: d.id || d.registrationData.id,
        nomeCompleto: d.registrationData.nomeCompleto || d.name,
        nomeEscola: d.registrationData.nomeEscola || d.schoolName,
        telefone: d.registrationData.telefone || d.phone,
        emailInstitucional: d.registrationData.emailInstitucional || d.email,
      };
    }
    const found =
      detailedDirectors.find((sd) => sd.id === d.id) ||
      detailedDirectors.find(
        (sd) =>
          sd.nomeCompleto.trim().toLowerCase() === d.name.trim().toLowerCase() &&
          (!d.schoolName || sd.nomeEscola === d.schoolName)
      );
    if (found) {
      return {
        ...found,
        id: d.id || found.id,
      };
    }

    const matchedSchool: AdminSchool = schools.find((s) => s.name === d.schoolName) || schools[0] || {
      id: d.id || 'esc-quessua-01',
      name: d.schoolName || 'Direcção Municipal da Educação do Quêssua',
      directorName: d.name || 'Director Municipal da Educação',
      location: d.location || 'Município do Quêssua',
      category: 'Ensino Primário',
      teachersCount: d.teachersCount || 0,
      roomsCount: 0,
      turmasCount: 0,
      studentsWithDocs: d.studentsCount || 0,
      studentsWithoutDocs: 0,
      performanceRate: (d.performanceRating || 0) * 10,
      attendanceRate: 100,
      phone: d.phone || '',
      email: d.email || 'dmedoquessua@gmail.com',
    };
    const fallbackDossier = buildInitialDirectorDossier(matchedSchool, 0);
    return {
      ...fallbackDossier,
      id: d.id || fallbackDossier.id,
      nomeCompleto: d.name || fallbackDossier.nomeCompleto,
      nomeEscola: d.schoolName || fallbackDossier.nomeEscola,
      telefone: d.phone || fallbackDossier.telefone,
      emailInstitucional: d.email || fallbackDossier.emailInstitucional,
      situacaoMandato: d.status === 'Anterior' ? 'Anterior / Histórico' : fallbackDossier.situacaoMandato,
    };
  };

  // Filtered directors calculation
  const filteredDirectors = useMemo(() => {
    return directors.filter((dir) => {
      const dossier = getDossierForDirector(dir);
      const query = searchTerm.trim().toLowerCase();
      const matchesSearch =
        query === '' ||
        dir.name.toLowerCase().includes(query) ||
        dir.schoolName.toLowerCase().includes(query) ||
        dir.email.toLowerCase().includes(query) ||
        dir.phone.toLowerCase().includes(query) ||
        (dossier?.biNif && dossier.biNif.toLowerCase().includes(query));

      if (!matchesSearch) return false;
      if (statusFilter !== 'all' && dir.status !== statusFilter) return false;
      if (naturezaFilter !== 'all' && dossier?.naturezaEscola !== naturezaFilter) return false;
      if (formacaoFilter !== 'all' && dossier?.classificacaoPedagogica !== formacaoFilter) return false;
      return true;
    });
  }, [directors, detailedDirectors, searchTerm, statusFilter, naturezaFilter, formacaoFilter]);

  // Dynamic summary metrics calculated from canonical single source of truth
  const totalDirectors = countCanonicalDirectors(directors, schools);
  const activeDirectorsCount = useMemo(() => {
    return directors.filter((d) => d.status === 'Ativo').length;
  }, [directors]);

  const evaluatingDirectorsCount = useMemo(() => {
    return directors.filter((d) => d.status === 'Em Avaliação').length;
  }, [directors]);

  // Check if any filter is active
  const hasActiveFilters =
    searchTerm.trim() !== '' ||
    statusFilter !== 'all' ||
    naturezaFilter !== 'all' ||
    formacaoFilter !== 'all';

  const handleClearFilters = () => {
    setSearchTerm('');
    setStatusFilter('all');
    setNaturezaFilter('all');
    setFormacaoFilter('all');
    setCurrentPage(1);
  };

  // Pagination slice
  const totalFiltered = filteredDirectors.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const startIndex = (safeCurrentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalFiltered);
  const paginatedDirectors = filteredDirectors.slice(startIndex, endIndex);

  const handleDirectorSaved = async (saved: DirectorRegistrationData) => {
    // DirectorRegistrationModal já confirmou a gravação em base de dados via saveDirectorAsync(saved).
    // Apenas refresca a lista local e propaga o estado para App sem disparar escritas duplicadas concorrentes.
    const updatedList = getStoredDirectors();
    setDetailedDirectors(updatedList);

    const updatedAdminDirector: AdminDirector = {
      id: saved.id,
      name: saved.nomeCompleto,
      schoolName: saved.nomeEscola,
      phone: saved.telefone,
      email: saved.emailInstitucional || saved.emailPessoal,
      appointmentYear: parseInt(saved.dataNomeacao.split('-')[0], 10) || 2025,
      status: saved.situacaoMandato === 'Anterior / Histórico' ? 'Anterior' : 'Ativo',
      performanceRating: 92,
      teachersCount: saved.professoresSobDirecao || 0,
      studentsCount: saved.alunosSobDirecao || 0,
      location: `${saved.municipioEscola} (${saved.provinciaEscola})`,
      registrationData: saved,
    };

    if (onUpdateDirector) {
      await Promise.resolve(onUpdateDirector(updatedAdminDirector));
    } else if (onAddDirector) {
      await Promise.resolve(onAddDirector(updatedAdminDirector));
    }

    const mappedSchoolRole = mapDirectorCargoToSchoolRole(saved.cargo);
    const cargoLabel = saved.cargo || SCHOOL_CARGO_PROFILES[mappedSchoolRole].label;
    const emailCandidate = (saved.emailInstitucional || saved.emailPessoal || '').trim();
    if (emailCandidate || saved.biNif) {
      assignUserCargoAsync({
        userId: saved.id,
        email: emailCandidate,
        biNumber: saved.biNif,
        fullName: saved.nomeCompleto,
        phone: saved.telefone,
        scope: 'escola',
        schoolRole: mappedSchoolRole,
        cargoTitle: cargoLabel,
        schoolId: saved.escolaId,
        schoolName: saved.nomeEscola,
        assignedBy: 'Administração Municipal (DME)',
      })
        .then((res) => {
          if (res.success) {
            setApprovalToast(`Cargo "${cargoLabel}" de ${saved.nomeCompleto} guardado e sincronizado com a sessão!`);
            setTimeout(() => setApprovalToast(null), 4000);
          }
        })
        .catch(() => {});
    }

    setEditingDirectorData(null);
    setIsRegisterModalOpen(false);
  };

  return (
    <div id="admin-directors-page" className="w-full min-h-screen bg-[#FFFFFF]">
      {/* Hero Header */}
      <Hero
        onOpenGetStarted={onOpenGetStarted}
        isLoggedIn={isLoggedIn}
        customTitle="Meus Directores"
        customSubtitle=""
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        {!canEditDirectors && (
          <CargoReadOnlyBanner
            cargoLabel={cargoLabel}
            sectionLabel="o quadro de directores"
          />
        )}
        
        {/* 1. Bento Row 1 (8/4): Resumo & Acções | Distribuição de Situação */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <div className="lg:col-span-8 bg-white rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <span className="text-xs font-medium text-[#6E6E73] block">Directores da Rede</span>
                <div className="text-3xl font-semibold text-[#232529] tabular-nums tracking-tight mt-0.5">
                  {totalDirectors}
                </div>
              </div>

              {canEditDirectors && (
                <button
                  id="admin-btn-cadastrar-director"
                  onClick={() => setIsRegisterModalOpen(true)}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-[#E05A4F] hover:brightness-95 text-white text-xs font-semibold px-5 py-2.5 rounded-full shadow-[var(--shadow-soft-cta)] transition-all active:scale-[0.97] cursor-pointer whitespace-nowrap"
                >
                <Plus className="w-4 h-4" />
                <span>Novo registo</span>
              </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="rounded-[20px] bg-[#F8F9FA] p-4 ring-1 ring-[#E8E8ED]">
                <span className="text-[11px] font-medium text-[#6E6E73] block">Activos</span>
                <span className="text-xl font-semibold text-[#232529] tabular-nums mt-0.5 block">{activeDirectorsCount}</span>
              </div>
              <div className="rounded-[20px] bg-[#F8F9FA] p-4 ring-1 ring-[#E8E8ED]">
                <span className="text-[11px] font-medium text-[#6E6E73] block">Em avaliação</span>
                <span className={`text-xl font-semibold tabular-nums mt-0.5 block ${evaluatingDirectorsCount > 0 ? 'text-[#E05A4F]' : 'text-[#6E6E73]'}`}>
                  {evaluatingDirectorsCount}
                </span>
              </div>
              <div className="col-span-2 sm:col-span-1 rounded-[20px] bg-[#F8F9FA] p-4 ring-1 ring-[#E8E8ED]">
                <span className="text-[11px] font-medium text-[#6E6E73] block">Candidaturas</span>
                <span className={`text-xl font-semibold tabular-nums mt-0.5 block ${pendingApplications.length > 0 ? 'text-[#E05A4F]' : 'text-[#6E6E73]'}`}>
                  {pendingApplications.length}
                </span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-4 bg-white rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 flex flex-col justify-between">
            <h2 className="text-sm font-semibold text-[#232529] mb-2">Situação dos Mandatos</h2>
            <VariableRadiusSemiDonut
              height={138}
              centerValue={activeDirectorsCount}
              centerLabel={activeDirectorsCount === 1 ? 'Activo' : 'Activos'}
              segments={[
                { label: 'Activos', value: activeDirectorsCount, count: activeDirectorsCount, color: '#E05A4F' },
                { label: 'Em avaliação', value: evaluatingDirectorsCount, count: evaluatingDirectorsCount, color: '#383B42' },
                { label: 'Outros', value: Math.max(0, totalDirectors - activeDirectorsCount - evaluatingDirectorsCount), count: Math.max(0, totalDirectors - activeDirectorsCount - evaluatingDirectorsCount), color: '#6E6E73' },
              ]}
            />
          </div>
        </div>

        {/* Notificação de Homologação */}
        {approvalToast && (
          <div className="p-4 bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.05] flex items-center justify-between gap-3 animate-in fade-in">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-[#F3F5F8] text-[#232529] flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <p className="text-sm font-medium text-[#232529]">{approvalToast}</p>
            </div>
            <button
              onClick={() => setApprovalToast(null)}
              className="px-3 py-1.5 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] text-xs font-semibold cursor-pointer transition-colors"
            >
              Fechar
            </button>
          </div>
        )}

        {/* Tab Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1.5 rounded-full bg-[#F3F5F8]/85 overflow-x-auto max-w-full scrollbar-none">
            <button
              id="tab-diretores-homologados"
              onClick={() => setActiveTab('diretores')}
              className={`px-4 py-2 text-xs font-semibold rounded-full transition-all cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeTab === 'diretores'
                  ? 'bg-white text-[#232529] shadow-[var(--shadow-soft-pill)]'
                  : 'text-[#6E6E73] hover:text-[#232529]'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>Directores Homologados</span>
              <span className={`text-[11px] px-2 py-0.5 rounded-full tabular-nums ${
                activeTab === 'diretores' ? 'bg-[#F3F5F8] text-[#232529]' : 'bg-white/60 text-[#6E6E73]'
              }`}>
                {filteredDirectors.length}
              </span>
            </button>

            <button
              id="tab-candidaturas-pendentes"
              onClick={() => {
                setActiveTab('candidaturas');
                syncApplicationsFromServer(false)
                  .then(() => refreshPending())
                  .catch((err) => console.error('[AdminDirectors] Erro ao sincronizar candidaturas na aba:', err));
              }}
              className={`px-4 py-2 text-xs font-semibold rounded-full transition-all cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeTab === 'candidaturas'
                  ? 'bg-white text-[#232529] shadow-[var(--shadow-soft-pill)]'
                  : 'text-[#6E6E73] hover:text-[#232529]'
              }`}
            >
              <Clock className="w-4 h-4" />
              <span>Candidaturas Pendentes</span>
              {pendingApplications.length > 0 && (
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#E05A4F] text-white font-semibold tabular-nums">
                  {pendingApplications.length}
                </span>
              )}
            </button>
          </div>

          {onNavigateToApprovals && (
            <button
              id="btn-goto-full-admin-approvals"
              onClick={onNavigateToApprovals}
              className="px-4 py-2.5 text-xs font-semibold rounded-full transition-all cursor-pointer flex items-center gap-2 bg-[#E05A4F] hover:brightness-95 text-white shadow-[var(--shadow-soft-cta)]"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Central de Homologação</span>
            </button>
          )}
        </div>

        {/* Secção de Candidaturas Pendentes */}
        {activeTab === 'candidaturas' && (
          <div className="space-y-4">
            <div className="bg-white p-5 sm:p-6 rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04]">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-5 pb-4 border-b border-[#232529]/[0.06]">
                <h3 className="text-sm font-semibold text-[#232529]">
                  Inscrições de Directores Pendentes
                </h3>
                <button
                  onClick={() => {
                    syncApplicationsFromServer(true)
                      .then(() => refreshPending())
                      .catch((err) => console.error('[AdminDirectors] Erro ao atualizar candidaturas:', err));
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#232529] bg-[#F3F5F8] hover:bg-[#E8E8ED] px-4 py-2 rounded-full transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Actualizar</span>
                </button>
              </div>

              {pendingApplications.length === 0 ? (
                <div className="p-10 text-center bg-[#F8F9FA] rounded-[24px]">
                  <CheckCircle2 className="w-9 h-9 text-[#6E6E73] mx-auto mb-2" />
                  <p className="text-sm font-semibold text-[#232529]">Sem candidaturas pendentes</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {pendingApplications.map((app) => (
                    <div
                      key={app.id}
                      className="p-5 rounded-[24px] bg-[#F8F9FA] hover:bg-white shadow-[0_6px_20px_-14px_rgba(35,37,41,0.16)] ring-1 ring-[#232529]/[0.04] transition-all flex flex-col justify-between gap-4 min-w-0"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-full bg-[#E05A4F]/12 text-[#E05A4F] flex items-center justify-center font-bold text-sm shrink-0">
                            {app.fullName.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <h4 className="text-sm font-semibold text-[#232529] break-words">{app.fullName}</h4>
                            <p className="text-xs text-[#6E6E73] break-all">{app.email}</p>
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[#F3F5F8] text-[#383B42] shrink-0">
                          <Clock className="w-3 h-3" />
                          Pendente
                        </span>
                      </div>

                      <div className="space-y-2 rounded-[18px] bg-white p-3.5 text-xs ring-1 ring-[#232529]/[0.04]">
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-[#6E6E73] shrink-0">Unidade Escolar:</span>
                          <span className="font-semibold text-[#232529] text-right break-words min-w-0">{app.schoolName}</span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-[#6E6E73] shrink-0">Jurisdição:</span>
                          <span className="font-medium text-[#383B42] text-right break-words min-w-0">{app.municipality}</span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-[#6E6E73] shrink-0">Bilhete de Identidade:</span>
                          <span className="font-mono text-[#232529] text-right break-all min-w-0">{app.biNumber || '—'}</span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-[#6E6E73] shrink-0">Submetido em:</span>
                          <span className="text-[#6E6E73] text-right">{app.createdAt}</span>
                        </div>
                      </div>

                      {app.isPreRegistered && (
                        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#232529] bg-[#F3F5F8] px-3 py-1.5 rounded-full w-fit">
                          <ShieldCheck className="w-3.5 h-3.5 text-[#6E6E73] shrink-0" />
                          <span>Censo Escolar Pré-Registado</span>
                        </div>
                      )}

                      <div className="pt-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <span className="text-[11px] text-[#6E6E73]">
                          Autoridade: Administrador Central
                        </span>
                        <button
                          id={`btn-validar-candidatura-${app.id}`}
                          onClick={() => setSelectedApplication(app)}
                          className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-xs font-semibold shadow-[var(--shadow-soft-cta)] transition-all cursor-pointer"
                        >
                          <UserCheck className="w-4 h-4 shrink-0" />
                          <span>Validar Candidatura</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 2. Conteúdo do Quadro Homologado (pesquisa, filtros e tabela) */}
        {activeTab === 'diretores' && (
          <>
        {/* 2. Pesquisa e filtros em barra suave (Desktop) */}
        <div className="hidden md:block bg-white rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
            {/* Campo de pesquisa */}
            <div className="relative flex-1 min-w-0">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6E6E73] pointer-events-none" />
              <input
                id="director-search-input"
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Pesquisar director por nome, B.I. ou escola"
                className="soft-toolbar-search w-full"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6E6E73] hover:text-[#232529] p-1 rounded-full hover:bg-[#E8E8ED] transition-colors cursor-pointer"
                  title="Limpar pesquisa"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Filtros */}
            <div className="flex items-center gap-2 flex-wrap">
              <select
                id="director-status-filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="soft-toolbar-select w-full sm:w-auto max-w-full cursor-pointer"
              >
                <option value="all">Situação (Todas)</option>
                <option value="Ativo">Activo ({activeDirectorsCount})</option>
                <option value="Em Avaliação">Em avaliação ({evaluatingDirectorsCount})</option>
                <option value="Anterior">Anterior</option>
              </select>

              <select
                id="director-natureza-filter"
                value={naturezaFilter}
                onChange={(e) => setNaturezaFilter(e.target.value)}
                className="soft-toolbar-select w-full sm:w-auto max-w-full cursor-pointer"
              >
                <option value="all">Natureza (Todas)</option>
                <option value="Pública">Pública</option>
                <option value="Privada">Privada</option>
                <option value="Público-Privada">Público-Privada</option>
              </select>

              <select
                id="director-formacao-filter"
                value={formacaoFilter}
                onChange={(e) => setFormacaoFilter(e.target.value)}
                className="soft-toolbar-select w-full sm:w-auto max-w-full sm:max-w-[230px] truncate cursor-pointer"
              >
                <option value="all">Formação pedagógica (Todas)</option>
                <option value="Com magistério e com IMNE completo">Magistério / IMNE Completo</option>
                <option value="Sem Magistério e com formação Pedagógica">Com Formação Pedagógica</option>
                <option value="Sem Magistério e sem Formação pedagógica">Sem Formação Pedagógica</option>
              </select>

              {hasActiveFilters && (
                <button
                  id="director-clear-filters-btn"
                  onClick={handleClearFilters}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold text-[#E05A4F] bg-[#F3F5F8] hover:bg-[#E8E8ED] transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Limpar</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Mobile Quick Filters & Search Trigger (< 768px) */}
        <div className="md:hidden space-y-2.5">
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#5F6368] pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Pesquisar director, B.I. ou escola"
              className="w-full min-h-[48px] pl-10 pr-10 rounded-[10px] border border-[#C4C7C5] bg-[#FFFFFF] text-[16px] text-[#1F1F1F] placeholder:text-[#5F6368] focus:outline-none focus:border-2 focus:border-[#E05A4F]"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] flex items-center justify-center text-[#5F6368]"
                aria-label="Limpar pesquisa"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <MobileFilterChips
            activeId={statusFilter}
            onChange={setStatusFilter}
            onOpenFilters={() => setIsMobileFilterSheetOpen(true)}
            activeFilterCount={(naturezaFilter !== 'all' ? 1 : 0) + (formacaoFilter !== 'all' ? 1 : 0)}
            chips={[
              { id: 'all', label: 'Todos', count: directors.length },
              { id: 'Ativo', label: 'Activos', count: activeDirectorsCount },
              { id: 'Em Avaliação', label: 'Em avaliação', count: evaluatingDirectorsCount },
              { id: 'Anterior', label: 'Anterior' },
            ]}
          />
        </div>

        {/* 3. Tabela suave e legível */}
        <div className="soft-table-wrap overflow-hidden">
          {/* Cabeçalho da listagem com contador e selector de registos */}
          <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#232529]">
                Listagem de Directores
              </h2>
              <p className="text-xs text-[#6E6E73] font-normal mt-0.5">
                {totalFiltered === 0 ? (
                  <span>Nenhum director encontrado com os filtros seleccionados</span>
                ) : (
                  <span>
                    A exibir {startIndex + 1}–{endIndex} de {totalFiltered} directores
                    {hasActiveFilters && ' (filtrados)'}
                  </span>
                )}
              </p>
            </div>

            <div className="flex items-center gap-2 self-start sm:self-auto">
              <span className="text-xs text-[#6E6E73] font-medium">Por página:</span>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="soft-toolbar-select !h-8 !py-1 !text-xs !min-w-[78px] cursor-pointer"
              >
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={31}>Todos</option>
              </select>
            </div>
          </div>

          {/* Visualização Desktop */}
          <div className="hidden md:block w-full overflow-x-auto px-2 sm:px-3 pb-3">
            <table className="soft-table w-full text-left border-collapse">
              <thead>
                <tr>
                  <th>Director</th>
                  <th>Escola</th>
                  <th>Mandato</th>
                  <th>Comunidade escolar</th>
                  <th>Formação</th>
                  <th>Situação</th>
                  <th className="text-right">Acções</th>
                </tr>
              </thead>
              <tbody>
                {paginatedDirectors.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 px-4 text-center">
                      <div className="max-w-md mx-auto text-center space-y-3">
                        <div className="w-12 h-12 rounded-full bg-[#F3F5F8] text-[#6E6E73] mx-auto flex items-center justify-center">
                          <Search className="w-5 h-5" />
                        </div>
                        <p className="text-sm font-semibold text-[#232529]">
                          Nenhum director corresponde aos critérios de pesquisa
                        </p>
                        <p className="text-xs text-[#6E6E73]">
                          Tente ajustar o termo digitado ou redefinir os filtros de situação e formação.
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  paginatedDirectors.map((d) => {
                    const dossier = getDossierForDirector(d);
                    const isAtivo = d.status === 'Ativo';
                    const isEmAvaliacao = d.status === 'Em Avaliação';

                    return (
                      <tr
                        key={d.id}
                        className="group cursor-pointer"
                        onClick={() => setDetailModalDirector(dossier)}
                      >
                        {/* 1. Director */}
                        <td>
                          <div className="font-semibold text-[#232529] text-sm inline-flex items-center gap-1.5">
                            <span>{d.name}</span>
                            <VerifiedBadge category="director" size={15} />
                          </div>
                          <div className="text-xs text-[#6E6E73] font-mono mt-0.5">
                            BI: {dossier?.biNif || '—'}
                          </div>
                        </td>

                        {/* 2. Escola */}
                        <td>
                          <div className="font-medium text-[#232529] text-sm">
                            {d.schoolName}
                          </div>
                          <div className="text-xs text-[#6E6E73] mt-0.5 flex items-center gap-1.5">
                            <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#F3F5F8] text-[#6E6E73]">
                              {dossier?.naturezaEscola || 'Pública'}
                            </span>
                            <span>{dossier?.municipioEscola || 'Quêssua'}</span>
                          </div>
                        </td>

                        {/* 3. Mandato */}
                        <td className="whitespace-nowrap">
                          <span className="text-sm font-medium text-[#383B42]">
                            Desde {d.appointmentYear}
                          </span>
                        </td>

                        {/* 4. Comunidade escolar */}
                        <td className="whitespace-nowrap">
                          <div className="text-sm text-[#6E6E73]">
                            <span className="font-semibold text-[#232529]">{d.teachersCount}</span> docentes{' '}
                            <span className="font-semibold text-[#232529]">{d.studentsCount}</span> alunos
                          </div>
                        </td>

                        {/* 5. Formação */}
                        <td className="max-w-[210px]">
                          <div
                            className="text-xs font-semibold text-[#232529] truncate"
                            title={dossier?.classificacaoPedagogica}
                          >
                            {dossier?.classificacaoPedagogica || 'Magistério / IMNE Completo'}
                          </div>
                          <div className="text-[11px] text-[#6E6E73] mt-0.5 truncate">
                            {dossier?.nivelAcademico || 'Licenciatura'}
                          </div>
                        </td>

                        {/* 6. Situação */}
                        <td className="whitespace-nowrap">
                          {isAtivo && (
                            <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-[#F3F5F8] text-[#232529]">
                              Activo
                            </span>
                          )}
                          {isEmAvaliacao && (
                            <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-[#F3F5F8] text-[#383B42]">
                              Em avaliação
                            </span>
                          )}
                          {!isAtivo && !isEmAvaliacao && (
                            <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-[#F3F5F8] text-[#6E6E73]">
                              {d.status}
                            </span>
                          )}
                        </td>

                        {/* 7. Acções */}
                        <td className="text-right whitespace-nowrap">
                          <div
                            className="inline-flex items-center gap-1.5 justify-end"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              onClick={() => setDetailModalDirector(dossier)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] transition-colors cursor-pointer"
                              title="Ver ficha completa no painel lateral"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Ver ficha</span>
                            </button>
                            {canEditDirectors && (
                              <button
                                onClick={() => setEditingDirectorData(dossier)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#E05A4F] transition-colors cursor-pointer"
                                title="Editar ficha"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>Editar</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Layout telemóvel: cartões nativos MD3 branco */}
          <div className="md:hidden px-3 pb-3 space-y-3">
            {safeArray(paginatedDirectors).length === 0 ? (
              <div className="p-8 text-center space-y-3 rounded-[16px] bg-[#FFFFFF] border border-[#E1E3E8]">
                <Search className="w-8 h-8 text-[#5F6368] mx-auto" />
                <p className="text-[15px] font-semibold text-[#1F1F1F]">
                  Nenhum director encontrado
                </p>
              </div>
            ) : (
              safeArray(paginatedDirectors).map((d) => {
                const dossier = getDossierForDirector(d);
                const isAtivo = d?.status === 'Ativo';
                const isEmAvaliacao = d?.status === 'Em Avaliação';

                return (
                  <article
                    key={d?.id}
                    className="rounded-[16px] bg-[#FFFFFF] border border-[#E1E3E8] p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="min-w-0 flex-1">
                        <h3 className="text-[16px] font-semibold text-[#1F1F1F] leading-snug inline-flex items-center gap-1.5 flex-wrap">
                          <span className="break-words">{d?.name || 'Director(a)'}</span>
                          <VerifiedBadge category="director" size={15} />
                        </h3>
                      </div>

                      <span
                        className={`shrink-0 inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                          isAtivo
                            ? 'bg-[#FDECEB] text-[#C94237]'
                            : isEmAvaliacao
                            ? 'bg-[#F3F5F8] text-[#1F1F1F]'
                            : 'bg-[#F3F5F8] text-[#5F6368]'
                        }`}
                      >
                        {isAtivo ? 'Activo' : isEmAvaliacao ? 'Em avaliação' : d?.status || 'Activo'}
                      </span>
                    </div>

                    <div className="space-y-1 text-[13px] text-[#5F6368] leading-snug">
                      <p className="font-medium text-[#1F1F1F]/80 truncate">
                        {d?.schoolName || 'Unidade Escolar'}
                      </p>
                      <p className="font-mono truncate">
                        B.I.: {dossier?.biNif || '—'} · Mandato desde {d?.appointmentYear || '—'}
                      </p>
                      <p className="tabular-nums truncate">
                        {d?.teachersCount ?? 0} docentes · {d?.studentsCount ?? 0} alunos · {dossier?.naturezaEscola || 'Pública'}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-[#E1E3E8]/70">
                      <button
                        type="button"
                        onClick={() => setDetailModalDirector(dossier)}
                        className="flex-1 min-h-[44px] px-3 rounded-[12px] bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[13px] font-semibold text-[#1F1F1F] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Eye className="w-4 h-4" />
                        <span>Ver ficha</span>
                      </button>
                      {canEditDirectors && (
                        <button
                          type="button"
                          onClick={() => setEditingDirectorData(dossier)}
                          className="min-h-[44px] px-4 rounded-[12px] bg-[#FDECEB] hover:bg-[#FDECEB]/80 text-[13px] font-semibold text-[#C94237] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" />
                          <span>Editar</span>
                        </button>
                      )}
                    </div>
                  </article>
                );
              })
            )}
          </div>

          {/* 5. Paginação */}
          {totalFiltered > 0 && (
            <div className="px-5 py-4 border-t border-[#232529]/[0.06] flex flex-col sm:flex-row items-center justify-between gap-3">
              <span className="text-xs text-[#6E6E73] font-medium">
                Página {safeCurrentPage} de {totalPages} ({totalFiltered} directores no total)
              </span>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={safeCurrentPage <= 1}
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-full text-xs font-semibold bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Anterior</span>
                </button>

                <div className="flex items-center gap-1">
                  {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
                    <button
                      key={pageNum}
                      onClick={() => setCurrentPage(pageNum)}
                      className={`w-8 h-8 rounded-full text-xs font-semibold transition-all cursor-pointer tabular-nums ${
                        pageNum === safeCurrentPage
                          ? 'bg-[#E05A4F] text-white shadow-[0_8px_18px_-8px_rgba(247,81,66,0.55)]'
                          : 'bg-[#F3F5F8] text-[#232529] hover:bg-[#E8E8ED]'
                      }`}
                    >
                      {pageNum}
                    </button>
                  ))}
                </div>

                <button
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={safeCurrentPage >= totalPages}
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-full text-xs font-semibold bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <span>Seguinte</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
        </>
        )}
      </div>

      {/* Mobile NativeBottomSheet Filters */}
      <NativeBottomSheet
        isOpen={isMobileFilterSheetOpen}
        onClose={() => setIsMobileFilterSheetOpen(false)}
        title="Filtros de Directores"
        subtitle="Refine por natureza e formação"
        footer={
          <div className="flex items-center gap-2 w-full">
            <button
              type="button"
              onClick={() => {
                handleClearFilters();
                setIsMobileFilterSheetOpen(false);
              }}
              className="flex-1 min-h-[44px] rounded-[12px] bg-[#F3F5F8] text-[#1F1F1F] text-[14px] font-semibold"
            >
              Limpar
            </button>
            <button
              type="button"
              onClick={() => setIsMobileFilterSheetOpen(false)}
              className="flex-1 min-h-[44px] rounded-[12px] bg-[#E05A4F] text-white text-[14px] font-semibold"
            >
              Aplicar
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">Natureza da Escola</label>
            <select
              value={naturezaFilter}
              onChange={(e) => setNaturezaFilter(e.target.value)}
              className="w-full min-h-[48px] px-3.5 rounded-[10px] border border-[#C4C7C5] bg-[#FFFFFF] text-[16px] text-[#1F1F1F]"
            >
              <option value="all">Todas</option>
              <option value="Pública">Pública</option>
              <option value="Privada">Privada</option>
              <option value="Público-Privada">Público-Privada</option>
            </select>
          </div>
          <div>
            <label className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">Formação Pedagógica</label>
            <select
              value={formacaoFilter}
              onChange={(e) => setFormacaoFilter(e.target.value)}
              className="w-full min-h-[48px] px-3.5 rounded-[10px] border border-[#C4C7C5] bg-[#FFFFFF] text-[16px] text-[#1F1F1F]"
            >
              <option value="all">Todas</option>
              <option value="Com magistério e com IMNE completo">Magistério / IMNE Completo</option>
              <option value="Sem Magistério e com formação Pedagógica">Com Formação Pedagógica</option>
              <option value="Sem Magistério e sem Formação pedagógica">Sem Formação Pedagógica</option>
            </select>
          </div>
        </div>
      </NativeBottomSheet>

      {/* Modal: Validação de Candidatura Específica do Director */}
      {selectedApplication && (
        <Suspense fallback={<ModalLoadingSkeleton label="A abrir candidatura..." />}>
          <DirectorApplicationModal
            isOpen={selectedApplication !== null}
            onClose={() => setSelectedApplication(null)}
            application={selectedApplication}
            onApprove={(appId) => {
              handleApproveApplication(appId);
              setSelectedApplication(null);
            }}
            onReject={(appId, reason) => {
              handleRejectApplication(appId, reason);
              setSelectedApplication(null);
            }}
          />
        </Suspense>
      )}

      {/* Drawer / Painel Lateral: Ver Ficha Cadastral Completa / Histórico */}
      {detailModalDirector && (
        <Suspense fallback={<ModalLoadingSkeleton label="A abrir ficha de direcção..." />}>
          <DirectorDetailModal
            isOpen={detailModalDirector !== null}
            onClose={() => setDetailModalDirector(null)}
            director={detailModalDirector}
            onEdit={(dir) => {
              setDetailModalDirector(null);
              setEditingDirectorData(dir);
            }}
          />
        </Suspense>
      )}

      {/* Modal: Editar Director Existente */}
      {editingDirectorData && (
        <Suspense fallback={<ModalLoadingSkeleton label="A abrir edição de director..." />}>
          <DirectorRegistrationModal
            isOpen={editingDirectorData !== null}
            onClose={() => setEditingDirectorData(null)}
            schools={schools}
            initialData={editingDirectorData}
            authorName="Administrador Municipal"
            onSuccess={handleDirectorSaved}
          />
        </Suspense>
      )}

      {/* Modal: Homologar Novo Director */}
      {isRegisterModalOpen && (
        <Suspense fallback={<ModalLoadingSkeleton label="A abrir homologação..." />}>
          <DirectorRegistrationModal
            isOpen={isRegisterModalOpen}
            onClose={() => setIsRegisterModalOpen(false)}
            schools={schools}
            authorName="Administrador Municipal"
            onSuccess={handleDirectorSaved}
          />
        </Suspense>
      )}
    </div>
  );
};

