import React, { useState, useEffect, useMemo, useRef, useDeferredValue, Suspense } from 'react';
import { Search, Plus, User as UserIcon, ShieldCheck, FileText, Edit3, CheckCircle2, Trash2, Clock } from 'lucide-react';
import { Hero } from '../../Hero';
import { PaginationControls } from '../../PaginationControls';
import type { AdminSchool, AdminTeacher, DirectorTeacher, TeacherRegistrationData, UserAccount } from '../../../types';
import { getAdminCargoProfile, hasCargoCapability } from '../../../utils/roleCargoService';
import { CargoReadOnlyBanner } from '../../common/CargoReadOnlyBanner';
import {
  getStoredTeachers,
  deleteTeacher,
  distributeTeacherTurmas,
  getEffectiveTeacherAssignments,
  getSchoolTeacherQuotaStatus,
  mergeUnifiedDetailedTeachers,
  isSameCanonicalTeacher,
  isSubdirectorOrNonTeachingRole
} from '../../../utils/teacherStorage';
import { normalizeTeacherSchedule } from '../../../utils/teacherSchedule';
import { initialAdminSchools } from '../../../data/adminData';
import { lazyWithChunkRetry } from '../../../utils/runtimeRecovery';
import {
  loadDirectorTeacherEditModal,
  loadTeacherRegistrationModal,
  loadTeacherDetailModal,
  loadTeacherAnalyticalMatrixModal,
} from '../../../utils/routePrefetch';
import { ModalLoadingSkeleton } from '../../common/ViewSkeletons';

const DirectorTeacherEditModal = lazyWithChunkRetry(loadDirectorTeacherEditModal);
const TeacherRegistrationModal = lazyWithChunkRetry(loadTeacherRegistrationModal);
const TeacherDetailModal = lazyWithChunkRetry(loadTeacherDetailModal);
const TeacherAnalyticalMatrixModal = lazyWithChunkRetry(loadTeacherAnalyticalMatrixModal);
import {
  areSameCanonicalSchool,
  deduplicateSchoolsCanonical,
  resolveCanonicalSchool,
} from '../../../utils/schoolMatcher';
import { CapsulePillBarChart } from '../../charts/SigreCharts';
import {
  TeacherAccountStatusBadge,
  getTeacherAccountStatusMeta,
  type TeacherAccountStatusKey,
} from '../../teacher/TeacherAccountStatusBadge';
import { DuplicateTeachersBanner } from '../../teacher/DuplicateTeachersBanner';
import { VerifiedBadge, isTeacherRecordComplete } from '../../ui/VerifiedBadge';
import { ConfirmDestructiveAction } from '../../ui/SigrePrimitives';
import { MobileFilterChips, NativeBottomSheet } from '../../mobile-native';
import { safeArray } from '../../../utils/gradeDataSanitizer';

interface AdminTeachersPageProps {
  onOpenGetStarted: () => void;
  teachers: AdminTeacher[];
  schools?: AdminSchool[];
  onAddTeacherGlobal?: (teacher: AdminTeacher) => void;
  onOpenRegisterModal: () => void;
  isLoggedIn?: boolean;
  currentUser?: UserAccount | null;
}

export const AdminTeachersPage: React.FC<AdminTeachersPageProps> = React.memo(({
  onOpenGetStarted,
  teachers,
  schools: propSchools,
  onAddTeacherGlobal,
  onOpenRegisterModal,
  isLoggedIn,
  currentUser = null,
}) => {
  const canManageTeachers = !currentUser || hasCargoCapability(currentUser, 'canManageSchools');
  const canDeleteTeachers = !currentUser || hasCargoCapability(currentUser, 'canDeleteData');
  const cargoLabel = currentUser ? (currentUser.cargoTitle || getAdminCargoProfile(currentUser).shortLabel) : undefined;
  const [searchTerm, setSearchTerm] = useState('');
  const deferredSearchTerm = useDeferredValue(searchTerm);
  const [schoolFilter, setSchoolFilter] = useState('all');
  const [naturezaFilter, setNaturezaFilter] = useState('all');
  const [formacaoFilter, setFormacaoFilter] = useState('all');
  const [roleViewFilter, setRoleViewFilter] = useState<'docentes' | 'nao_docentes'>('docentes');
  const [accountFilter, setAccountFilter] = useState<'all' | TeacherAccountStatusKey>('all');

  // Stored detailed teachers state (single read on mount)
  const [detailedTeachers, setDetailedTeachers] = useState<TeacherRegistrationData[]>(() => {
    return getStoredTeachers();
  });

  const [selectedTeacherId, setSelectedTeacherId] = useState<string>(() => {
    const firstTeaching = detailedTeachers.find((t) => !isSubdirectorOrNonTeachingRole(t));
    return firstTeaching?.id || teachers[0]?.id || '';
  });

  // Modals state
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);
  const [editingTeacherData, setEditingTeacherData] = useState<TeacherRegistrationData | null>(null);
  const [preselectedSchoolName, setPreselectedSchoolName] = useState<string>('');
  const [preselectedSchoolId, setPreselectedSchoolId] = useState<string | undefined>(undefined);
  const [detailModalTeacher, setDetailModalTeacher] = useState<TeacherRegistrationData | null>(null);
  const [isMatrixModalOpen, setIsMatrixModalOpen] = useState(false);
  const [teacherToDelete, setTeacherToDelete] = useState<TeacherRegistrationData | null>(null);
  const [scheduleModalTeacher, setScheduleModalTeacher] = useState<DirectorTeacher | null>(null);
  const [scheduleSchoolTeachers, setScheduleSchoolTeachers] = useState<DirectorTeacher[]>([]);
  const [deleteToast, setDeleteToast] = useState<string | null>(null);
  const [showSchoolQuotas, setShowSchoolQuotas] = useState(false);
  const [isMobileFilterSheetOpen, setIsMobileFilterSheetOpen] = useState(false);

  const prevTeachersPropRef = useRef(teachers);
  // Sync stored teachers only on real prop updates or local/cloud real-time events (avoids double mount render)
  useEffect(() => {
    let syncTimer: ReturnType<typeof setTimeout> | null = null;
    const refreshDebounced = () => {
      if (syncTimer) clearTimeout(syncTimer);
      syncTimer = setTimeout(() => {
        syncTimer = null;
        setDetailedTeachers(getStoredTeachers());
      }, 160);
    };
    if (prevTeachersPropRef.current !== teachers) {
      prevTeachersPropRef.current = teachers;
      setDetailedTeachers(getStoredTeachers());
    }
    window.addEventListener('ucore-teachers-updated', refreshDebounced);
    window.addEventListener('sigre-data-synced', refreshDebounced);
    window.addEventListener('storage', refreshDebounced);
    return () => {
      if (syncTimer) clearTimeout(syncTimer);
      window.removeEventListener('ucore-teachers-updated', refreshDebounced);
      window.removeEventListener('sigre-data-synced', refreshDebounced);
      window.removeEventListener('storage', refreshDebounced);
    };
  }, [teachers]);

  // Lista canónica de escolas: reutiliza propSchools já deduplicada do App.tsx sem re-ler localStorage em cada render
  const canonicalSchoolsList = useMemo(() => {
    if (propSchools && propSchools.length > 0) {
      return propSchools;
    }
    let fromStorage: AdminSchool[] = [];
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('ucore_admin_schools');
        if (raw) {
          const parsed: AdminSchool[] = JSON.parse(raw);
          if (Array.isArray(parsed)) fromStorage = parsed;
        }
      } catch {
        // ignore
      }
    }
    return deduplicateSchoolsCanonical([
      ...fromStorage,
      ...initialAdminSchools,
    ]);
  }, [propSchools]);

  // Calcula detalhe de quotas por escola apenas quando o painel expansível estiver aberto
  const schoolQuotaList = useMemo(() => {
    if (!showSchoolQuotas) return [];
    const allUnified = mergeUnifiedDetailedTeachers(teachers);
    const preloaded = { allUnified, allSchools: canonicalSchoolsList };
    return canonicalSchoolsList.map((sc) => ({
      school: sc,
      quota: getSchoolTeacherQuotaStatus(sc, teachers, preloaded),
    }));
  }, [showSchoolQuotas, canonicalSchoolsList, detailedTeachers, teachers]);

  const totalDeclaredAllSchools = useMemo(
    () =>
      canonicalSchoolsList.reduce(
        (acc, sc) =>
          acc +
          (sc.registrationData?.pessoal?.totalDocentesProfessores ?? sc.teachersCount ?? 0),
        0
      ),
    [canonicalSchoolsList]
  );
  const totalRegisteredAllSchools = useMemo(() => {
    const teachingActiveCount = detailedTeachers.filter(
      (t) =>
        String(t?.status || 'Ativo').toLowerCase() !== 'inativo' &&
        !isSubdirectorOrNonTeachingRole(t)
    ).length;
    if (teachingActiveCount > 0) return teachingActiveCount;
    return schoolQuotaList.reduce((acc, item) => acc + item.quota.registeredCount, 0);
  }, [detailedTeachers, schoolQuotaList]);
  const totalPendingAllSchools = useMemo(
    () =>
      showSchoolQuotas
        ? schoolQuotaList.reduce((acc, item) => acc + item.quota.pendingCount, 0)
        : Math.max(0, totalDeclaredAllSchools - totalRegisteredAllSchools),
    [showSchoolQuotas, schoolQuotaList, totalDeclaredAllSchools, totalRegisteredAllSchools]
  );

  // Filtered teachers list (strictly separating actual teaching Docentes from Subdirectores/Director Administrativo/Não-Docentes)
  const filteredTeachers = useMemo(() => {
    const query = deferredSearchTerm.toLowerCase();
    return detailedTeachers.filter((t) => {
      if (String(t.status || 'Ativo').toLowerCase() === 'inativo') return false;
      const isNonTeaching = isSubdirectorOrNonTeachingRole(t);
      if (roleViewFilter === 'docentes' && isNonTeaching) return false;
      if (roleViewFilter === 'nao_docentes' && !isNonTeaching) return false;

      const niveis = Array.isArray(t.niveisLecciona) ? t.niveisLecciona : [];
      const matchesSearch =
        (t.nomeCompleto || '').toLowerCase().includes(query) ||
        (t.biNif || '').toLowerCase().includes(query) ||
        (t.telefone || '').toLowerCase().includes(query) ||
        (t.disciplinas || '').toLowerCase().includes(query) ||
        (t.nomeEscola || '').toLowerCase().includes(query) ||
        niveis.some((n) => (n?.nome || '').toLowerCase().includes(query));

      const matchesSchool =
        schoolFilter === 'all' ||
        t.nomeEscola === schoolFilter ||
        areSameCanonicalSchool({ name: t.nomeEscola, id: t.escolaId }, { name: schoolFilter });
      const matchesNatureza = naturezaFilter === 'all' || t.naturezaEscola === naturezaFilter;
      const matchesFormacao = formacaoFilter === 'all' || t.classificacaoPedagogica === formacaoFilter;
      const matchesAccount =
        accountFilter === 'all' || getTeacherAccountStatusMeta(t).key === accountFilter;

      return matchesSearch && matchesSchool && matchesNatureza && matchesFormacao && matchesAccount;
    });
  }, [detailedTeachers, deferredSearchTerm, schoolFilter, naturezaFilter, formacaoFilter, roleViewFilter, accountFilter]);

  const PAGE_SIZE = 25;
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    setCurrentPage(1);
  }, [deferredSearchTerm, schoolFilter, naturezaFilter, formacaoFilter, roleViewFilter, accountFilter]);

  const paginatedTeachers = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filteredTeachers.length / PAGE_SIZE));
    const safePage = Math.min(currentPage, totalPages);
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredTeachers.slice(start, start + PAGE_SIZE);
  }, [filteredTeachers, currentPage]);

  const activeTeacher: TeacherRegistrationData | undefined =
    filteredTeachers.find((t) => t.id === selectedTeacherId) ||
    filteredTeachers[0];

  const availableSchools = useMemo(() => {
    const names = new Set<string>();
    canonicalSchoolsList.forEach((sc) => names.add(sc.name));
    detailedTeachers.forEach((t) => names.add(t.nomeEscola));
    return Array.from(names);
  }, [detailedTeachers, canonicalSchoolsList]);

  const handleTeacherSaved = (saved: TeacherRegistrationData) => {
    const updated = getStoredTeachers();
    setDetailedTeachers(updated);
    setSelectedTeacherId(saved.id);
    const matchedSchool = resolveCanonicalSchool(canonicalSchoolsList, {
      schoolId: saved.escolaId,
      schoolName: saved.nomeEscola,
    });
    const resolvedSchoolName = matchedSchool?.name || saved.nomeEscola || 'Unidade Escolar';
    const resolvedSchoolId = matchedSchool?.id || saved.escolaId;

    if (onAddTeacherGlobal) {
      const existingAssignments = Array.isArray(saved.assignedTurmas) ? saved.assignedTurmas : [];
      const primaryAsg = existingAssignments[0];
      onAddTeacherGlobal({
        id: saved.id,
        name: saved.nomeCompleto,
        phone: saved.telefone,
        ...(saved.email ? { email: saved.email } : {}),
        gradeClass: primaryAsg?.gradeClass || 'Sem turma atribuída',
        room: primaryAsg?.room || 'A definir',
        turma: primaryAsg?.turma || '---',
        category: saved.funcaoCategoria,
        location: `${saved.municipioEscola} (${saved.provinciaEscola})`,
        schoolName: resolvedSchoolName,
        schoolId: resolvedSchoolId,
        status: saved.status || 'Ativo',
        presenceRate: 99.0,
        subject: saved.disciplinas || 'Língua Portuguesa & Matemática',
        assignedTurmas: existingAssignments,
        ...(Array.isArray(saved.schedule) ? { schedule: saved.schedule } : {}),
        ...(saved._scheduleUpdatedAt ? { _scheduleUpdatedAt: saved._scheduleUpdatedAt } : {}),
        _clearAssignments: existingAssignments.length === 0,
        registrationData: {
          ...saved,
          escolaId: resolvedSchoolId,
          nomeEscola: resolvedSchoolName,
        },
      });
    }
    if (schoolFilter !== 'all' && schoolFilter !== resolvedSchoolName) {
      setSchoolFilter(resolvedSchoolName);
    }
    setDeleteToast(
      `Registo do professor(a) "${saved.nomeCompleto}" guardado na base de dados (${resolvedSchoolName}).`
    );
    setTimeout(() => setDeleteToast(null), 5000);
  };

  const handleOpenScheduleModal = (regTeacher: TeacherRegistrationData) => {
    let dirList: DirectorTeacher[] = [];
    try {
      const raw = localStorage.getItem('ucore_director_teachers_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) dirList = parsed;
    } catch {}

    const matchedSchool = resolveCanonicalSchool(canonicalSchoolsList, {
      schoolId: regTeacher.escolaId,
      schoolName: regTeacher.nomeEscola,
    });
    const resolvedSchoolName = matchedSchool?.name || regTeacher.nomeEscola || 'Unidade Escolar';
    const resolvedSchoolId = matchedSchool?.id || regTeacher.escolaId;

    const existingDir = dirList.find((d) =>
      isSameCanonicalTeacher(d, {
        id: regTeacher.id,
        name: regTeacher.nomeCompleto,
        biNif: regTeacher.biNif,
        email: regTeacher.email,
        schoolName: resolvedSchoolName,
        schoolId: resolvedSchoolId,
      })
    );

    const effAssignments = getEffectiveTeacherAssignments(regTeacher);
    const primaryAsg = effAssignments[0];
    const resolvedShift: 'Manhã' | 'Tarde' | 'Integral' =
      primaryAsg?.shift ||
      regTeacher.primaryShift ||
      existingDir?.shift ||
      (regTeacher.turnos?.[0] === 'Tarde' ? 'Tarde' : 'Manhã');

    const targetDirTeacher: DirectorTeacher = {
      id: existingDir?.id || regTeacher.id,
      name: regTeacher.nomeCompleto || existingDir?.name || 'Docente',
      schoolName: resolvedSchoolName,
      schoolId: resolvedSchoolId,
      gradeClass: primaryAsg?.gradeClass || existingDir?.gradeClass || 'Sem turma atribuída',
      room: primaryAsg?.room || existingDir?.room || 'A definir',
      turma: primaryAsg?.turma || existingDir?.turma || '---',
      directorName: existingDir?.directorName || 'Administrador Geral',
      location: existingDir?.location || regTeacher.municipioEscola || 'Quêssua',
      subject: regTeacher.disciplinas || existingDir?.subject || 'Língua Portuguesa',
      presenceRate: existingDir?.presenceRate ?? 98.5,
      shift: resolvedShift,
      status: regTeacher.status || existingDir?.status || 'Ativo',
      phone: regTeacher.telefone || existingDir?.phone || '',
      email: regTeacher.email || existingDir?.email || '',
      assignedTurmas: effAssignments.length > 0 ? effAssignments : existingDir?.assignedTurmas || [],
      _scheduleUpdatedAt: regTeacher._scheduleUpdatedAt || existingDir?._scheduleUpdatedAt,
      schedule: normalizeTeacherSchedule(
        Array.isArray(regTeacher.schedule)
          ? regTeacher.schedule
          : existingDir?.schedule || []
      ),
      registrationData: regTeacher,
    };

    const sameSchoolPeers = dirList.filter(
      (d) =>
        d &&
        !isSubdirectorOrNonTeachingRole(d) &&
        areSameCanonicalSchool(
          { id: d.schoolId, name: d.schoolName || d.registrationData?.nomeEscola || '' },
          { id: resolvedSchoolId, name: resolvedSchoolName }
        )
    );

    setScheduleSchoolTeachers(sameSchoolPeers);
    setScheduleModalTeacher(targetDirTeacher);
  };

  const handleSaveScheduleTeacher = (updatedTeacher: DirectorTeacher) => {
    if (!canManageTeachers) return;
    const syncedTeacher = distributeTeacherTurmas(updatedTeacher, 'Administrador Geral');
    setDetailedTeachers(getStoredTeachers());
    setSelectedTeacherId(syncedTeacher.id);
    if (onAddTeacherGlobal) {
      onAddTeacherGlobal({
        id: syncedTeacher.id,
        name: syncedTeacher.name,
        phone: syncedTeacher.phone || '',
        subject: syncedTeacher.subject,
        gradeClass: syncedTeacher.gradeClass,
        room: syncedTeacher.room,
        turma: syncedTeacher.turma,
        category: syncedTeacher.registrationData?.funcaoCategoria || 'Docente / Professor',
        location: syncedTeacher.location || 'Quêssua',
        schoolName: syncedTeacher.schoolName,
        schoolId: syncedTeacher.schoolId,
        status: syncedTeacher.status || 'Ativo',
        presenceRate: syncedTeacher.presenceRate ?? 98.5,
        assignedTurmas: syncedTeacher.assignedTurmas,
        schedule: syncedTeacher.schedule,
        _scheduleUpdatedAt: syncedTeacher._scheduleUpdatedAt,
        _clearAssignments: syncedTeacher._clearAssignments,
        _assignmentsUpdatedAt: syncedTeacher._assignmentsUpdatedAt,
        _updatedAt: syncedTeacher._updatedAt,
        registrationData: syncedTeacher.registrationData,
      });
    }
    const count = syncedTeacher.schedule?.length || 0;
    setDeleteToast(
      `Horário de "${syncedTeacher.name}" actualizado (${count} ${count === 1 ? 'aula' : 'aulas'}) e sincronizado em tempo real.`
    );
    setTimeout(() => setDeleteToast(null), 5000);
  };

  const handleDeleteTeacher = (teacher: TeacherRegistrationData) => {
    if (!canDeleteTeachers) return;
    setTeacherToDelete(teacher);
  };

  const confirmDeleteTeacher = () => {
    if (!canDeleteTeachers || !teacherToDelete) return;
    const updated = deleteTeacher(
      teacherToDelete.id,
      teacherToDelete.nomeCompleto,
      teacherToDelete.biNif
    );
    setDetailedTeachers(updated);
    if (selectedTeacherId === teacherToDelete.id) {
      setSelectedTeacherId(updated[0]?.id || '');
    }
    setDeleteToast(
      `Professor(a) "${teacherToDelete.nomeCompleto}" (BI: ${teacherToDelete.biNif}) foi apagado(a) com sucesso.`
    );
    setTeacherToDelete(null);
    setTimeout(() => setDeleteToast(null), 5000);
  };

  return (
    <div id="admin-teachers-page" className="w-full min-h-screen bg-[#F2F2F7] overflow-x-clip">
      {/* Hero Header */}
      <Hero
        onOpenGetStarted={onOpenGetStarted}
        isLoggedIn={isLoggedIn}
        customTitle="Meus Professores"
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        {deleteToast && (
          <div className="p-4 rounded-[20px] bg-white border border-[#E8E8ED] text-[#232529] text-xs font-semibold flex items-center justify-between gap-3 shadow-[var(--shadow-soft-card)]">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#E05A4F] shrink-0" />
              <span>{deleteToast}</span>
            </div>
            <button
              type="button"
              onClick={() => setDeleteToast(null)}
              className="px-3 py-1 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] text-xs font-semibold cursor-pointer"
            >
              Fechar
            </button>
          </div>
        )}

        {/* Bento Row 1 (8/4): Quotas Docentes | Gráfico Comparativo */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch min-w-0">
          <div className="lg:col-span-8 min-w-0 overflow-hidden bg-white rounded-[28px] border-0 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 sm:p-6 flex flex-col justify-between gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-[#232529]">
                  Quotas por Escola
                </h3>
                <span className="text-xs text-[#6E6E73] tabular-nums">{canonicalSchoolsList.length} escolas na rede</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowSchoolQuotas((v) => !v)}
                  className="px-4 py-2 bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] rounded-full text-xs font-semibold transition-colors cursor-pointer active:scale-[0.97]"
                >
                  {showSchoolQuotas ? 'Ocultar escolas' : `Ver ${canonicalSchoolsList.length} escolas`}
                </button>
                {canManageTeachers && (
                <button
                  onClick={() => {
                    setEditingTeacherData(null);
                    const chosenName = schoolFilter !== 'all' ? schoolFilter : (availableSchools[0] || '');
                    const matched = resolveCanonicalSchool(canonicalSchoolsList, { schoolName: chosenName });
                    setPreselectedSchoolName(matched?.name || chosenName);
                    setPreselectedSchoolId(matched?.id);
                    setIsRegisterModalOpen(true);
                  }}
                  className="px-5 py-2 bg-[#E05A4F] hover:brightness-95 text-white rounded-full text-xs font-semibold shadow-[var(--shadow-soft-cta)] transition-all cursor-pointer active:scale-[0.97] flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>Registar Docente</span>
                </button>
                )}
              </div>
            </div>
            {!canManageTeachers && (
              <div className="mt-3">
                <CargoReadOnlyBanner
                  cargoLabel={cargoLabel}
                  sectionLabel="o corpo docente da rede municipal"
                />
              </div>
            )}

            <div className="grid grid-cols-3 gap-2 sm:gap-3 tabular-nums">
              <div className="rounded-[20px] bg-[#F8F9FA] p-3 sm:p-4 ring-1 ring-[#E8E8ED] min-w-0">
                <span className="text-[11px] font-medium text-[#6E6E73] block truncate">Declarados</span>
                <strong className="text-lg sm:text-xl font-semibold text-[#232529] mt-0.5 block truncate">{totalDeclaredAllSchools}</strong>
              </div>
              <div className="rounded-[20px] bg-[#F8F9FA] p-3 sm:p-4 ring-1 ring-[#E8E8ED] min-w-0">
                <span className="text-[11px] font-medium text-[#6E6E73] block truncate">Registados</span>
                <strong className="text-lg sm:text-xl font-semibold text-[#232529] mt-0.5 block truncate">{totalRegisteredAllSchools}</strong>
              </div>
              <div className="rounded-[20px] bg-[#F8F9FA] p-3 sm:p-4 ring-1 ring-[#E8E8ED] min-w-0">
                <span className="text-[11px] font-medium text-[#6E6E73] block truncate">Pendentes</span>
                <strong className={`text-lg sm:text-xl font-semibold mt-0.5 block truncate ${totalPendingAllSchools > 0 ? 'text-[#E05A4F]' : 'text-[#6E6E73]'}`}>
                  {totalPendingAllSchools}
                </strong>
              </div>
            </div>
          </div>

          <div className="lg:col-span-4 min-w-0 overflow-hidden bg-white rounded-[28px] border-0 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 sm:p-5 flex flex-col justify-between">
            <h2 className="text-sm font-semibold text-[#232529] mb-2">Balanço Docente</h2>
            <CapsulePillBarChart
              height={128}
              data={[
                { label: 'Declarados', value: totalDeclaredAllSchools, color: '#232529', displayValue: String(totalDeclaredAllSchools) },
                { label: 'Registados', value: totalRegisteredAllSchools, color: '#383B42', displayValue: String(totalRegisteredAllSchools) },
                { label: 'Pendentes', value: totalPendingAllSchools, color: '#E05A4F', displayValue: String(totalPendingAllSchools) },
              ]}
            />
          </div>
        </div>

        {/* Expansão das Quotas por Escola */}
        {showSchoolQuotas && (
        <div className="bg-white rounded-[28px] border-0 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#232529]">Quotas por Unidade Escolar</h3>
            <button
              type="button"
              onClick={() => setShowSchoolQuotas(false)}
              className="px-3 py-1.5 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-xs font-semibold text-[#232529] cursor-pointer"
            >
              Fechar
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {schoolQuotaList.map(({ school, quota }) => (
                <div
                  key={school.id}
                  className="p-4 rounded-[20px] border-0 bg-[#F3F5F8]/75 flex flex-col justify-between gap-2.5 min-w-0 overflow-hidden"
                >
                  <div className="min-w-0">
                    <h4 className="text-xs font-semibold text-[#232529] leading-snug line-clamp-2" title={school.name}>
                      {school.name}
                    </h4>
                    <div className="flex items-center justify-between text-[11px] text-[#6E6E73] mt-2 tabular-nums">
                      <span><strong className="text-[#232529]">{quota.registeredCount}</strong>/{quota.declaredTotal}</span>
                      <span>Pendentes: <strong className="text-[#E05A4F]">{quota.pendingCount}</strong></span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex-1 h-1.5 bg-[#E8E8ED] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#E05A4F] rounded-full transition-all"
                        style={{ width: `${quota.progressPercent}%` }}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTeacherData(null);
                        setPreselectedSchoolName(school.name);
                        setPreselectedSchoolId(school.id);
                        setIsRegisterModalOpen(true);
                      }}
                      className="sigre-icon-btn text-[11px] font-semibold text-[#E05A4F] hover:underline cursor-pointer shrink-0 flex items-center gap-0.5 py-0.5"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Adicionar</span>
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </div>
        )}

        {/* Duplicate Reconciliation Banner */}
        <DuplicateTeachersBanner
          teachers={detailedTeachers}
          actorName="Administrador Geral"
          onMerged={(msg) => {
            setDetailedTeachers(getStoredTeachers());
            setDeleteToast(msg);
            setTimeout(() => setDeleteToast(null), 5000);
          }}
        />

        {/* Mobile Search + Quick Filter Chips (< 768px) */}
        <div className="md:hidden space-y-2.5">
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#5F6368] pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Pesquisar docente, B.I. ou escola..."
              className="w-full min-h-[48px] pl-10 pr-4 rounded-[10px] border border-[#C4C7C5] bg-[#FFFFFF] text-[16px] text-[#1F1F1F] placeholder:text-[#5F6368] focus:outline-none focus:border-2 focus:border-[#E05A4F]"
            />
          </div>
          <MobileFilterChips
            activeId={roleViewFilter}
            onChange={(id) => setRoleViewFilter(id as 'docentes' | 'nao_docentes')}
            onOpenFilters={() => setIsMobileFilterSheetOpen(true)}
            activeFilterCount={
              (schoolFilter !== 'all' ? 1 : 0) +
              (naturezaFilter !== 'all' ? 1 : 0) +
              (formacaoFilter !== 'all' ? 1 : 0) +
              (accountFilter !== 'all' ? 1 : 0)
            }
            chips={[
              { id: 'docentes', label: 'Docentes' },
              { id: 'nao_docentes', label: 'Não-Docentes' },
            ]}
          />
        </div>

        {/* Desktop Soft Filter and Search Toolbar */}
        <div className="hidden md:flex flex-col gap-3 bg-white p-4 sm:p-5 rounded-[28px] border-0 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04]">
          <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2.5">
            {/* Search Input aligned cleanly inside flex row */}
            <div className="relative flex-1 min-w-0">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6E6E73] pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Pesquisar nome, B.I., escola ou disciplina..."
                className="w-full h-10 pl-10 pr-4 bg-[#F3F5F8]/90 border-0 rounded-full text-xs sm:text-sm text-[#232529] placeholder:text-[#6E6E73] focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#232529]/10 focus:shadow-[var(--shadow-soft-card)] transition-all"
              />
            </div>

            <select
              value={schoolFilter}
              onChange={(e) => setSchoolFilter(e.target.value)}
              className="w-full lg:w-auto lg:max-w-[230px] soft-toolbar-select truncate"
            >
              <option value="all">Todas as Escolas ({availableSchools.length})</option>
              {availableSchools.map((school) => (
                <option key={school} value={school}>
                  {school}
                </option>
              ))}
            </select>

            <select
              value={naturezaFilter}
              onChange={(e) => setNaturezaFilter(e.target.value)}
              className="w-full lg:w-auto soft-toolbar-select"
            >
              <option value="all">Natureza</option>
              <option value="Pública">Pública</option>
              <option value="Público-Privada">Público-Privada</option>
              <option value="Privada">Privada</option>
            </select>

            <select
              value={formacaoFilter}
              onChange={(e) => setFormacaoFilter(e.target.value)}
              className="w-full lg:w-auto lg:max-w-[200px] soft-toolbar-select truncate"
            >
              <option value="all">Classificação</option>
              <option value="Com magistério e com IMNE completo">Com magistério e com IMNE</option>
              <option value="Sem Magistério e com formação Pedagógica">Sem Magistério e com Formação</option>
              <option value="Sem Magistério e sem Formação pedagógica">Sem Magistério e sem Formação</option>
            </select>

            <select
              value={roleViewFilter}
              onChange={(e) => setRoleViewFilter(e.target.value as 'docentes' | 'nao_docentes')}
              className="w-full lg:w-auto lg:max-w-[210px] soft-toolbar-select font-semibold truncate"
            >
              <option value="docentes">Quadro Docente</option>
              <option value="nao_docentes">Subdirectores (Não-Docentes)</option>
            </select>

            <select
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value as 'all' | TeacherAccountStatusKey)}
              className="w-full lg:w-auto lg:max-w-[195px] soft-toolbar-select truncate"
            >
              <option value="all">Todas as contas</option>
              <option value="sem_conta">Sem conta</option>
              <option value="parcial">Conta ligada · Parcial</option>
              <option value="completa">Conta ligada · Completa</option>
            </select>
          </div>
        </div>

        {/* Compact Selected Teacher Action Bar */}
        {activeTeacher && (
          <div className="bg-white rounded-[24px] border-0 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0 overflow-hidden">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-full bg-[#E05A4F]/12 text-[#E05A4F] flex items-center justify-center shrink-0">
                <UserIcon className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-[#232529] truncate inline-flex items-center gap-1.5 max-w-full">
                  <span className="truncate">{activeTeacher.nomeCompleto}</span>
                  <VerifiedBadge
                    entity={activeTeacher}
                    category={isSubdirectorOrNonTeachingRole(activeTeacher) ? 'subdirector' : 'teacher_complete'}
                    size={16}
                  />
                </h3>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#6E6E73] min-w-0 mt-0.5">
                  <span className="truncate">{activeTeacher.funcaoCategoria}</span>
                  <span className="truncate">{activeTeacher.nomeEscola}</span>
                  <span className="font-mono text-[#6E6E73]">{activeTeacher.biNif}</span>
                  <TeacherAccountStatusBadge teacher={activeTeacher} showPercent />
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {canManageTeachers && (
                <>
                  <button
                    type="button"
                    onClick={() => handleOpenScheduleModal(activeTeacher)}
                    className="px-4 py-2 min-h-[38px] rounded-full text-xs font-semibold border border-[#E1E3E8] bg-white hover:bg-[#F3F5F8] text-[#1F1F1F] transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Clock className="w-3.5 h-3.5 text-[#E05A4F]" />
                    <span>Horário</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingTeacherData(activeTeacher);
                      setIsRegisterModalOpen(true);
                    }}
                    className={`px-4 py-2 min-h-[36px] rounded-full text-xs font-semibold border-0 transition-colors cursor-pointer flex items-center gap-1.5 ${
                      !isSubdirectorOrNonTeachingRole(activeTeacher) && !isTeacherRecordComplete(activeTeacher)
                        ? 'bg-[#E05A4F] hover:brightness-95 text-white'
                        : 'bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529]'
                    }`}
                  >
                    <Edit3 className={`w-3.5 h-3.5 ${!isSubdirectorOrNonTeachingRole(activeTeacher) && !isTeacherRecordComplete(activeTeacher) ? 'text-white' : 'text-[#E05A4F]'}`} />
                    <span>
                      {!isSubdirectorOrNonTeachingRole(activeTeacher) && !isTeacherRecordComplete(activeTeacher)
                        ? 'Completar'
                        : 'Editar'}
                    </span>
                  </button>
                </>
              )}
              {canDeleteTeachers && (
                <button
                  type="button"
                  onClick={() => handleDeleteTeacher(activeTeacher)}
                  className="px-4 py-2 min-h-[36px] bg-[#E05A4F]/10 hover:bg-[#E05A4F]/15 text-[#E05A4F] border-0 rounded-full text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Apagar</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Teachers Soft Floating Table */}
        <div className="soft-table-wrap">
          <div className="px-5 pt-5 pb-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-[#232529]">
              {roleViewFilter === 'docentes'
                ? `Corpo Docente Registado (${filteredTeachers.length} ${filteredTeachers.length === 1 ? 'professor' : 'professores'})`
                : `Cargos Directivos Não-Docentes (${filteredTeachers.length})`}
            </h4>
            <span className="text-xs text-[#6E6E73] font-medium">
              Quêssua, Província de Malanje
            </span>
          </div>

          {/* Mobile Native Cards (< 768px) */}
          <div className="md:hidden px-3 pb-3 space-y-3">
            {safeArray(paginatedTeachers).length === 0 ? (
              <div className="rounded-[16px] bg-[#FFFFFF] border border-[#E1E3E8] p-8 text-center text-[14px] text-[#5F6368]">
                Nenhum docente encontrado para os filtros actuais.
              </div>
            ) : (
              safeArray(paginatedTeachers).map((t) => (
                <article
                  key={t?.id}
                  className="rounded-[18px] bg-[#FFFFFF] border border-[#E5E5EA] p-4 space-y-3 min-w-0 overflow-hidden"
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <h5 className="text-[16px] font-semibold text-[#1F1F1F] leading-snug inline-flex items-center gap-1.5 flex-wrap">
                        <span className="break-words">{t?.nomeCompleto || 'Docente'}</span>
                        <VerifiedBadge
                          entity={t}
                          category={isSubdirectorOrNonTeachingRole(t) ? 'subdirector' : 'teacher_complete'}
                          size={15}
                        />
                      </h5>
                    </div>
                    <span
                      className={`shrink-0 inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                        t?.possuiValidacaoHabilitacoes
                          ? 'bg-[#FDECEB] text-[#C94237]'
                          : 'bg-[#F3F5F8] text-[#5F6368]'
                      }`}
                    >
                      {t?.possuiValidacaoHabilitacoes ? 'Validado' : 'Pendente'}
                    </span>
                  </div>

                  <div className="space-y-1 text-[13px] text-[#5F6368] leading-snug">
                    <p className="font-medium text-[#1F1F1F]/80 truncate">
                      {t?.nomeEscola || 'Escola não indicada'}
                    </p>
                    <p className="font-mono truncate">
                      B.I.: {t?.biNif || '—'} · {t?.nivelAcademico === 'Outro' ? t?.nivelAcademicoOutro : t?.nivelAcademico || '—'}
                    </p>
                    <p className="truncate">
                      {t?.disciplinas || t?.funcaoCategoria || t?.classificacaoPedagogica || 'Docente'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-[#E1E3E8]/70">
                    <button
                      type="button"
                      onClick={() => setDetailModalTeacher(t)}
                      className="flex-1 min-h-[44px] px-3 rounded-[12px] bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[13px] font-semibold text-[#1F1F1F] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <FileText className="w-4 h-4" />
                      <span>Ver ficha</span>
                    </button>
                    {canManageTeachers && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleOpenScheduleModal(t)}
                          className="min-h-[44px] px-3 rounded-[12px] bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[13px] font-semibold text-[#1F1F1F] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          aria-label={`Horário de ${t?.nomeCompleto}`}
                        >
                          <Clock className="w-4 h-4 text-[#E05A4F]" />
                          <span>Horário</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTeacherData(t);
                            setIsRegisterModalOpen(true);
                          }}
                          className="min-h-[44px] px-3.5 rounded-[12px] bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[13px] font-semibold text-[#1F1F1F] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" />
                          <span>Editar</span>
                        </button>
                      </>
                    )}
                    {canDeleteTeachers && (
                      <button
                        type="button"
                        onClick={() => handleDeleteTeacher(t)}
                        className="min-h-[44px] min-w-[44px] rounded-[12px] bg-[#FDECEB] hover:bg-[#FDECEB]/80 text-[#C94237] inline-flex items-center justify-center cursor-pointer"
                        aria-label={`Apagar ${t?.nomeCompleto}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </article>
              ))
            )}
          </div>

          <div className="hidden md:block w-full overflow-x-auto px-2 sm:px-3 pb-3">
            <table className="soft-table w-full text-left text-xs">
              <thead>
                <tr>
                  <th className="whitespace-nowrap">Docente e B.I./NIF</th>
                  <th className="whitespace-nowrap">Escola e Natureza</th>
                  <th className="whitespace-nowrap">Níveis</th>
                  <th className="whitespace-nowrap">Classificação</th>
                  <th className="whitespace-nowrap">Nível Académico</th>
                  <th className="text-right whitespace-nowrap">Faixa Etária</th>
                  <th className="text-left min-w-[110px] whitespace-nowrap">Validação</th>
                  <th className="text-right min-w-[110px] whitespace-nowrap">Acções</th>
                </tr>
              </thead>
              <tbody>
                {paginatedTeachers.map((t) => {
                  const isSelected = t.id === activeTeacher?.id;
                  return (
                    <tr
                      key={t.id}
                      onClick={() => setSelectedTeacherId(t.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-[#E05A4F]/[0.04]' : ''
                      }`}
                    >
                      {/* Name & BI */}
                      <td className="font-semibold text-[#232529]">
                        <div className="flex items-center gap-2.5">
                          <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                            isSelected ? 'bg-[#E05A4F]/15 text-[#E05A4F]' : 'bg-[#F3F5F8] text-[#6E6E73]'
                          }`}>
                            <UserIcon className="w-3.5 h-3.5" />
                          </div>
                          <div className="space-y-0.5 min-w-0">
                            <span className="inline-flex items-center gap-1.5 text-[#232529] font-semibold">
                              <span className="truncate">{t.nomeCompleto}</span>
                              <VerifiedBadge
                                entity={t}
                                category={isSubdirectorOrNonTeachingRole(t) ? 'subdirector' : 'teacher_complete'}
                                size={15}
                              />
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-mono text-[#6E6E73]">{t.biNif}</span>
                              <TeacherAccountStatusBadge teacher={t} compact />
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Escola & Natureza */}
                      <td className="text-[#383B42]">
                        <span className="block font-medium truncate max-w-[210px]" title={t.nomeEscola}>{t.nomeEscola}</span>
                        <span className="text-[11px] font-medium text-[#6E6E73]">
                          {t.naturezaEscola}
                        </span>
                      </td>

                      {/* Níveis que lecciona */}
                      <td className="text-[#383B42]">
                        <div className="flex flex-col gap-0.5">
                          {(t.niveisLecciona || []).slice(0, 2).map((nl, idx) => (
                            <span key={idx} className="text-[11px] font-medium text-[#232529] truncate max-w-[160px]">
                              {nl?.nome || 'Ensino Primário'} {nl?.detalhe ? `(${nl.detalhe})` : ''}
                            </span>
                          ))}
                          {(t.niveisLecciona || []).length > 2 && (
                            <span className="text-[11px] text-[#6E6E73] font-medium">
                              +{(t.niveisLecciona || []).length - 2} outro(s)
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Classificação pedagógica */}
                      <td>
                        <span className="inline-block px-3 py-1 rounded-full text-[11px] font-medium bg-[#F3F5F8] text-[#383B42] border-0 max-w-[200px] truncate" title={t.classificacaoPedagogica}>
                          {t.classificacaoPedagogica}
                        </span>
                      </td>

                      {/* Nível académico */}
                      <td className="text-[#383B42] font-medium whitespace-nowrap">
                        {t.nivelAcademico === 'Outro' ? t.nivelAcademicoOutro : t.nivelAcademico}
                      </td>

                      {/* Faixa Etária */}
                      <td className="text-right font-mono font-semibold text-[#232529] tabular-nums whitespace-nowrap">
                        <span className="px-2.5 py-0.5 rounded-full bg-[#F3F5F8] text-[11px] border-0">
                          {t.faixaEtaria}
                        </span>
                      </td>

                      {/* Validação */}
                      <td className="text-left whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-3 py-1 rounded-full border-0 ${
                          t.possuiValidacaoHabilitacoes
                            ? 'bg-[#E05A4F]/10 text-[#E05A4F]'
                            : 'bg-[#F3F5F8] text-[#6E6E73]'
                        }`}>
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>{t.possuiValidacaoHabilitacoes ? 'Validado' : 'Pendente'}</span>
                        </span>
                      </td>

                      {/* Acções */}
                      <td className="text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDetailModalTeacher(t);
                            }}
                            className="w-8 h-8 rounded-full border-0 bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#383B42] flex items-center justify-center transition-colors cursor-pointer"
                            title="Ver Ficha Completa"
                          >
                            <FileText className="w-3.5 h-3.5" />
                          </button>
                          {canManageTeachers && (
                            <>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenScheduleModal(t);
                                }}
                                className="w-8 h-8 rounded-full border-0 bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#E05A4F] flex items-center justify-center transition-colors cursor-pointer"
                                title="Atribuir ou Editar Horário"
                                aria-label={`Horário de ${t.nomeCompleto}`}
                              >
                                <Clock className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingTeacherData(t);
                                  setIsRegisterModalOpen(true);
                                }}
                                className="w-8 h-8 rounded-full border-0 bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#E05A4F] flex items-center justify-center transition-colors cursor-pointer"
                                title="Editar Registo"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          {canDeleteTeachers && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteTeacher(t);
                              }}
                              className="w-8 h-8 rounded-full border-0 bg-[#E05A4F]/10 hover:bg-[#E05A4F]/15 text-[#E05A4F] flex items-center justify-center transition-colors cursor-pointer"
                              title="Apagar Registo do Docente"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="px-4 pb-4">
            <PaginationControls
              currentPage={currentPage}
              totalItems={filteredTeachers.length}
              pageSize={PAGE_SIZE}
              onPageChange={setCurrentPage}
              itemLabel="professores"
            />
          </div>
        </div>
      </div>

      {/* Mobile NativeBottomSheet Filters */}
      <NativeBottomSheet
        isOpen={isMobileFilterSheetOpen}
        onClose={() => setIsMobileFilterSheetOpen(false)}
        title="Filtros de Docentes"
        subtitle="Refine por escola, natureza, classificação ou conta"
        footer={
          <div className="flex items-center gap-2 w-full">
            <button
              type="button"
              onClick={() => {
                setSchoolFilter('all');
                setNaturezaFilter('all');
                setFormacaoFilter('all');
                setAccountFilter('all');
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
            <label className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">Escola</label>
            <select
              value={schoolFilter}
              onChange={(e) => setSchoolFilter(e.target.value)}
              className="w-full min-h-[48px] px-3.5 rounded-[10px] border border-[#C4C7C5] bg-[#FFFFFF] text-[16px] text-[#1F1F1F]"
            >
              <option value="all">Todas as Escolas ({availableSchools.length})</option>
              {availableSchools.map((school) => (
                <option key={school} value={school}>
                  {school}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">Natureza</label>
            <select
              value={naturezaFilter}
              onChange={(e) => setNaturezaFilter(e.target.value)}
              className="w-full min-h-[48px] px-3.5 rounded-[10px] border border-[#C4C7C5] bg-[#FFFFFF] text-[16px] text-[#1F1F1F]"
            >
              <option value="all">Todas</option>
              <option value="Pública">Pública</option>
              <option value="Público-Privada">Público-Privada</option>
              <option value="Privada">Privada</option>
            </select>
          </div>
          <div>
            <label className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">Classificação Pedagógica</label>
            <select
              value={formacaoFilter}
              onChange={(e) => setFormacaoFilter(e.target.value)}
              className="w-full min-h-[48px] px-3.5 rounded-[10px] border border-[#C4C7C5] bg-[#FFFFFF] text-[16px] text-[#1F1F1F]"
            >
              <option value="all">Todas</option>
              <option value="Com magistério e com IMNE completo">Com magistério e com IMNE</option>
              <option value="Sem Magistério e com formação Pedagógica">Sem Magistério e com Formação</option>
              <option value="Sem Magistério e sem Formação pedagógica">Sem Magistério e sem Formação</option>
            </select>
          </div>
          <div>
            <label className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">Estado da Conta</label>
            <select
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value as 'all' | TeacherAccountStatusKey)}
              className="w-full min-h-[48px] px-3.5 rounded-[10px] border border-[#C4C7C5] bg-[#FFFFFF] text-[16px] text-[#1F1F1F]"
            >
              <option value="all">Todas as contas</option>
              <option value="sem_conta">Sem conta</option>
              <option value="parcial">Conta ligada · Parcial</option>
              <option value="completa">Conta ligada · Completa</option>
            </select>
          </div>
        </div>
      </NativeBottomSheet>

      {/* 1. Modal: Novo Cadastro ou Edição de Professor (Admin escolhe livremente qualquer escola) */}
      {isRegisterModalOpen && (
        <Suspense fallback={<ModalLoadingSkeleton label="A abrir formulário docente..." />}>
          <TeacherRegistrationModal
            isOpen={isRegisterModalOpen}
            onClose={() => {
              setIsRegisterModalOpen(false);
              setEditingTeacherData(null);
            }}
            initialData={editingTeacherData}
            onSuccess={handleTeacherSaved}
            schools={canonicalSchoolsList}
            defaultSchoolId={preselectedSchoolId}
            defaultSchoolName={preselectedSchoolName || availableSchools[0] || 'Complexo Escolar N.º 12 - Quêssua Sede'}
            lockSchool={false}
            defaultMunicipality="Quêssua"
            defaultProvince="Malanje"
            authorName="Administrador Geral"
          />
        </Suspense>
      )}

      {/* 2. Modal: Ficha Cadastral Completa & Histórico de Auditoria */}
      {detailModalTeacher && (
        <Suspense fallback={<ModalLoadingSkeleton label="A abrir ficha docente..." />}>
          <TeacherDetailModal
            isOpen={Boolean(detailModalTeacher)}
            onClose={() => setDetailModalTeacher(null)}
            teacher={detailModalTeacher}
            onEdit={(teacherToEdit) => {
              setDetailModalTeacher(null);
              setEditingTeacherData(teacherToEdit);
              setIsRegisterModalOpen(true);
            }}
          />
        </Suspense>
      )}

      {/* 3. Modal: Matriz Analítica & Exportação */}
      {isMatrixModalOpen && (
        <Suspense fallback={<ModalLoadingSkeleton label="A preparar matriz docente..." />}>
          <TeacherAnalyticalMatrixModal
            isOpen={isMatrixModalOpen}
            onClose={() => setIsMatrixModalOpen(false)}
            teachers={detailedTeachers}
          />
        </Suspense>
      )}

      {/* 4. Modal: Atribuição de Turmas e Horário Semanal (Admin) */}
      {scheduleModalTeacher && (
        <Suspense fallback={<ModalLoadingSkeleton label="A abrir horário docente..." />}>
          <DirectorTeacherEditModal
            isOpen={Boolean(scheduleModalTeacher)}
            onClose={() => setScheduleModalTeacher(null)}
            teacher={scheduleModalTeacher}
            schoolName={scheduleModalTeacher.schoolName}
            directorName="Administrador Geral"
            initialTab="horario"
            allSchoolTeachers={scheduleSchoolTeachers}
            onSave={handleSaveScheduleTeacher}
          />
        </Suspense>
      )}

      {/* 5. Modal: Confirmação de Eliminação de Professor */}
      <ConfirmDestructiveAction
        isOpen={Boolean(teacherToDelete)}
        onClose={() => setTeacherToDelete(null)}
        onConfirm={confirmDeleteTeacher}
        title="Apagar Registo do Professor(a)?"
        description={
          teacherToDelete
            ? `Confirma a eliminação de ${teacherToDelete.nomeCompleto} (BI: ${teacherToDelete.biNif})? O registo será removido da planilha oficial e o n.º do BI ficará livre para novo registo.`
            : ''
        }
        confirmLabel="Confirmar e Apagar"
      />
    </div>
  );
});
