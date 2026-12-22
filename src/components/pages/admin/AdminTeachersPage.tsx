import React, { useState, useEffect, useMemo } from 'react';
import {
  Search,
  Plus,
  User as UserIcon,
  School,
  Phone,
  BookOpen,
  Check,
  ChevronRight,
  ShieldCheck,
  Award,
  Calendar,
  Layers,
  GraduationCap,
  Building,
  FileText,
  Edit3,
  CheckCircle2,
  Trash2,
  Clock,
  AlertCircle
} from 'lucide-react';
import { Hero } from '../../Hero';
import type { AdminSchool, AdminTeacher, TeacherRegistrationData } from '../../../types';
import {
  getStoredTeachers,
  deleteTeacher,
  getSchoolTeacherQuotaStatus,
  isSubdirectorOrNonTeachingRole
} from '../../../utils/teacherStorage';
import { initialAdminSchools } from '../../../data/adminData';
import { TeacherRegistrationModal } from '../../modals/TeacherRegistrationModal';
import { TeacherDetailModal } from '../../modals/TeacherDetailModal';
import { TeacherAnalyticalMatrixModal } from '../../modals/TeacherAnalyticalMatrixModal';
import {
  areSameCanonicalSchool,
  deduplicateSchoolsCanonical,
  resolveCanonicalSchool,
} from '../../../utils/schoolMatcher';

interface AdminTeachersPageProps {
  onOpenGetStarted: () => void;
  teachers: AdminTeacher[];
  schools?: AdminSchool[];
  onAddTeacherGlobal?: (teacher: AdminTeacher) => void;
  onOpenRegisterModal: () => void;
  isLoggedIn?: boolean;
}

export const AdminTeachersPage: React.FC<AdminTeachersPageProps> = ({
  onOpenGetStarted,
  teachers,
  schools: propSchools,
  onAddTeacherGlobal,
  onOpenRegisterModal,
  isLoggedIn,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [schoolFilter, setSchoolFilter] = useState('all');
  const [naturezaFilter, setNaturezaFilter] = useState('all');
  const [formacaoFilter, setFormacaoFilter] = useState('all');
  const [roleViewFilter, setRoleViewFilter] = useState<'docentes' | 'nao_docentes'>('docentes');

  // Stored detailed teachers state
  const [detailedTeachers, setDetailedTeachers] = useState<TeacherRegistrationData[]>(() => {
    return getStoredTeachers();
  });

  const [selectedTeacherId, setSelectedTeacherId] = useState<string>(() => {
    const list = getStoredTeachers().filter((t) => !isSubdirectorOrNonTeachingRole(t));
    return list[0]?.id || teachers[0]?.id || '';
  });

  // Modals state
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);
  const [editingTeacherData, setEditingTeacherData] = useState<TeacherRegistrationData | null>(null);
  const [preselectedSchoolName, setPreselectedSchoolName] = useState<string>('');
  const [preselectedSchoolId, setPreselectedSchoolId] = useState<string | undefined>(undefined);
  const [detailModalTeacher, setDetailModalTeacher] = useState<TeacherRegistrationData | null>(null);
  const [isMatrixModalOpen, setIsMatrixModalOpen] = useState(false);
  const [teacherToDelete, setTeacherToDelete] = useState<TeacherRegistrationData | null>(null);
  const [deleteToast, setDeleteToast] = useState<string | null>(null);

  // Sync stored teachers on mount, prop updates, and local/cloud real-time changes
  useEffect(() => {
    const refresh = () => {
      setDetailedTeachers(getStoredTeachers());
    };
    refresh();
    window.addEventListener('ucore-teachers-updated', refresh);
    window.addEventListener('sigre-data-synced', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('ucore-teachers-updated', refresh);
      window.removeEventListener('sigre-data-synced', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [teachers]);

  // Lista de escolas cadastradas no sistema com status de quota docente (Declarados vs Cadastrados vs Pendentes)
  const canonicalSchoolsList = useMemo(() => {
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
      ...(propSchools || []),
      ...fromStorage,
      ...initialAdminSchools,
    ]);
  }, [propSchools, detailedTeachers]);

  const schoolQuotaList = useMemo(() => {
    return canonicalSchoolsList.map((sc) => ({
      school: sc,
      quota: getSchoolTeacherQuotaStatus(sc, teachers),
    }));
  }, [canonicalSchoolsList, detailedTeachers, teachers]);

  const totalDeclaredAllSchools = useMemo(
    () => schoolQuotaList.reduce((acc, item) => acc + item.quota.declaredTotal, 0),
    [schoolQuotaList]
  );
  const totalRegisteredAllSchools = useMemo(
    () => schoolQuotaList.reduce((acc, item) => acc + item.quota.registeredCount, 0),
    [schoolQuotaList]
  );
  const totalPendingAllSchools = useMemo(
    () => schoolQuotaList.reduce((acc, item) => acc + item.quota.pendingCount, 0),
    [schoolQuotaList]
  );

  // Filtered teachers list (strictly separating actual teaching Docentes from Subdirectores/Director Administrativo/Não-Docentes)
  const filteredTeachers = useMemo(() => {
    const query = searchTerm.toLowerCase();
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

      return matchesSearch && matchesSchool && matchesNatureza && matchesFormacao;
    });
  }, [detailedTeachers, searchTerm, schoolFilter, naturezaFilter, formacaoFilter, roleViewFilter]);

  const activeTeacher: TeacherRegistrationData | undefined =
    filteredTeachers.find((t) => t.id === selectedTeacherId) ||
    filteredTeachers[0];

  const availableSchools = useMemo(() => {
    const names = new Set<string>();
    schoolQuotaList.forEach((item) => names.add(item.school.name));
    detailedTeachers.forEach((t) => names.add(t.nomeEscola));
    return Array.from(names);
  }, [detailedTeachers, schoolQuotaList]);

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
      `Professor(a) "${saved.nomeCompleto}" cadastrado(a) com sucesso na escola "${resolvedSchoolName}".`
    );
    setTimeout(() => setDeleteToast(null), 5000);
  };

  const handleDeleteTeacher = (teacher: TeacherRegistrationData) => {
    setTeacherToDelete(teacher);
  };

  const confirmDeleteTeacher = () => {
    if (!teacherToDelete) return;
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
    <div id="admin-teachers-page" className="w-full min-h-screen bg-[#f8f9fb]">
      {/* Hero Header */}
      <Hero
        onOpenGetStarted={onOpenGetStarted}
        isLoggedIn={isLoggedIn}
        customTitle="Meus Professores"
      />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
        {deleteToast && (
          <div className="p-4 rounded-xl bg-white border border-slate-300 text-[#002133] text-xs font-semibold flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#002133] shrink-0" />
              <span>{deleteToast}</span>
            </div>
            <button
              type="button"
              onClick={() => setDeleteToast(null)}
              className="text-[#002133] hover:underline text-xs font-semibold cursor-pointer"
            >
              Fechar
            </button>
          </div>
        )}

        {/* Action Header */}
        <div className="p-4 bg-white border border-slate-200 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#002133] text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <h2 className="font-semibold text-[#002133] text-sm sm:text-base">
              Cadastro Oficial de Docentes
            </h2>
          </div>
          <button
            onClick={() => {
              setEditingTeacherData(null);
              const chosenName = schoolFilter !== 'all' ? schoolFilter : (availableSchools[0] || '');
              const matched = resolveCanonicalSchool(canonicalSchoolsList, { schoolName: chosenName });
              setPreselectedSchoolName(matched?.name || chosenName);
              setPreselectedSchoolId(matched?.id);
              setIsRegisterModalOpen(true);
            }}
            className="px-4 py-2 bg-[#f75142] hover:bg-[#e04436] text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Novo Cadastro</span>
          </button>
        </div>

        {/* Controlo de Quotas Docentes por Escola */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-slate-200">
            <h3 className="text-sm sm:text-base font-semibold text-[#002133] flex items-center gap-2">
              <Clock className="w-4 h-4 text-slate-500 shrink-0" />
              <span>Quotas Docentes por Escola</span>
            </h3>
            <div className="grid grid-cols-3 divide-x divide-slate-200 border border-slate-200 rounded-lg bg-slate-50/70 w-full sm:w-auto shrink-0">
              <div className="px-2.5 sm:px-4 py-2 text-center min-w-0">
                <span className="block text-[10px] sm:text-[11px] font-medium text-slate-500 truncate">Declarados</span>
                <span className="text-sm font-bold text-[#002133] tabular-nums">{totalDeclaredAllSchools}</span>
              </div>
              <div className="px-2.5 sm:px-4 py-2 text-center min-w-0">
                <span className="block text-[10px] sm:text-[11px] font-medium text-slate-500 truncate">Cadastrados</span>
                <span className="text-sm font-bold text-[#002133] tabular-nums">{totalRegisteredAllSchools}</span>
              </div>
              <div className="px-2.5 sm:px-4 py-2 text-center bg-[#002133] text-white rounded-r-lg min-w-0">
                <span className="block text-[10px] sm:text-[11px] font-medium text-slate-300 truncate">Pendentes</span>
                <span className="text-sm font-bold text-white tabular-nums">{totalPendingAllSchools}</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {schoolQuotaList.map(({ school, quota }) => (
              <div
                key={school.id}
                className="p-4 rounded-xl border border-slate-200 bg-white flex flex-col justify-between gap-3 min-w-0 overflow-hidden"
              >
                <div className="min-w-0">
                  <h4 className="text-xs font-semibold text-[#002133] leading-snug line-clamp-2" title={school.name}>
                    {school.name}
                  </h4>
                  <div className="grid grid-cols-3 divide-x divide-slate-200 mt-3 pt-2.5 border-t border-slate-100 text-center">
                    <div className="px-1 min-w-0">
                      <span className="block text-[10px] sm:text-[11px] text-slate-500 font-medium truncate">Declarados</span>
                      <span className="text-sm font-bold text-[#002133] tabular-nums">{quota.declaredTotal}</span>
                    </div>
                    <div className="px-1 min-w-0">
                      <span className="block text-[10px] sm:text-[11px] text-slate-500 font-medium truncate">Cadastrados</span>
                      <span className="text-sm font-bold text-[#002133] tabular-nums">{quota.registeredCount}</span>
                    </div>
                    <div className="px-1 min-w-0">
                      <span className="block text-[10px] sm:text-[11px] text-slate-500 font-medium truncate">Pendentes</span>
                      <span className="text-sm font-bold text-[#002133] tabular-nums">{quota.pendingCount}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <div className="flex-1 h-1.5 bg-slate-200 rounded-sm overflow-hidden">
                    <div
                      className="h-full bg-[#002133] rounded-sm transition-all"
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
                    className="sigre-icon-btn text-[11px] font-bold text-[#f75142] hover:underline cursor-pointer shrink-0 flex items-center gap-0.5 py-1"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Cadastrar Docente</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Filter and Action Bar */}
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 bg-white p-3.5 sm:p-4 rounded-xl border border-slate-200">
          {/* Filters */}
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="text-xs font-bold text-slate-700 whitespace-nowrap w-full sm:w-auto">Filtros:</span>
            
            {/* School Filter */}
            <select
              value={schoolFilter}
              onChange={(e) => setSchoolFilter(e.target.value)}
              className="w-full sm:w-auto max-w-full bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold py-2.5 min-h-[40px] px-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#f75142] cursor-pointer truncate"
            >
              <option value="all">Todas as Escolas ({availableSchools.length})</option>
              {availableSchools.map((school) => (
                <option key={school} value={school}>
                  {school}
                </option>
              ))}
            </select>

            {/* Natureza Filter */}
            <select
              value={naturezaFilter}
              onChange={(e) => setNaturezaFilter(e.target.value)}
              className="w-full sm:w-auto max-w-full bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold py-2.5 min-h-[40px] px-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#f75142] cursor-pointer"
            >
              <option value="all">Todas as Naturezas</option>
              <option value="Pública">Pública</option>
              <option value="Público-Privada">Público-Privada</option>
              <option value="Privada">Privada</option>
            </select>

            {/* Formação Pedagógica Filter */}
            <select
              value={formacaoFilter}
              onChange={(e) => setFormacaoFilter(e.target.value)}
              className="w-full sm:w-auto max-w-full sm:max-w-xs bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold py-2.5 min-h-[40px] px-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#f75142] cursor-pointer truncate"
            >
              <option value="all">Todas as Classificações</option>
              <option value="Com magistério e com IMNE completo">Com magistério e com IMNE</option>
              <option value="Sem Magistério e com formação Pedagógica">Sem Magistério e com Formação</option>
              <option value="Sem Magistério e sem Formação pedagógica">Sem Magistério e sem Formação</option>
            </select>

            {/* Categoria Docente vs Cargos Diretivos Não-Docentes */}
            <select
              value={roleViewFilter}
              onChange={(e) => setRoleViewFilter(e.target.value as 'docentes' | 'nao_docentes')}
              className="w-full sm:w-auto max-w-full bg-[#002133] text-white text-xs font-bold py-2.5 min-h-[40px] px-3 rounded-xl border border-[#002133] focus:outline-none focus:ring-2 focus:ring-[#f75142] cursor-pointer truncate"
            >
              <option value="docentes">Quadro Docente (Apenas Professores)</option>
              <option value="nao_docentes">Subdirectores & Dir. Administrativo (Não-Docentes)</option>
            </select>
          </div>

          {/* Search Input */}
          <div className="relative flex-1 lg:max-w-md min-w-0">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Pesquisar por nome, BI/NIF, escola ou disciplina..."
              className="w-full pl-9 pr-4 py-2.5 min-h-[40px] bg-slate-50 border border-slate-200 rounded-xl text-xs placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#f75142]"
            />
          </div>
        </div>

        {/* Selected Teacher Quick Header */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-2">
            <span>Docente Inspecionado</span>
          </span>
          {activeTeacher && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditingTeacherData(activeTeacher);
                  setIsRegisterModalOpen(true);
                }}
                className="px-3 py-1.5 min-h-[36px] bg-slate-900 hover:bg-black text-white rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-2xs"
              >
                <Edit3 className="w-3.5 h-3.5 text-white" />
                <span>Editar Cadastro</span>
              </button>
              <button
                type="button"
                onClick={() => handleDeleteTeacher(activeTeacher)}
                className="px-3 py-1.5 min-h-[36px] bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-2xs"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Apagar Professor</span>
              </button>
            </div>
          )}
        </div>

        {/* Highlighted Inspected Teacher Card */}
        {activeTeacher && (
          <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-slate-100 text-[#002133] flex items-center justify-center shrink-0">
                  <UserIcon className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base sm:text-lg font-semibold text-[#002133] leading-tight break-words">
                      {activeTeacher.nomeCompleto}
                    </h3>
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-[#002133] border border-slate-200">
                      {activeTeacher.regimeTrabalho}
                    </span>
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-slate-50 text-slate-600 border border-slate-200">
                      Faixa: {activeTeacher.faixaEtaria}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-slate-700">{activeTeacher.funcaoCategoria}</span>
                    <span>•</span>
                    <span className="break-words">{activeTeacher.nomeEscola} ({activeTeacher.naturezaEscola})</span>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="bg-slate-100 text-[#002133] px-3 py-1 rounded-lg border border-slate-200 flex items-center gap-1.5 font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#002133] shrink-0" />
                  {activeTeacher.possuiValidacaoHabilitacoes ? 'Habilitações Validadas' : 'Validação Pendente'}
                </span>
                <span className="bg-slate-50 text-slate-600 px-3 py-1 rounded-lg border border-slate-200 flex items-center gap-1.5 font-medium">
                  <School className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  {activeTeacher.municipioEscola}
                </span>
              </div>
            </div>

            {/* Key Data Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-y-4 gap-x-6 pt-1">
              <div className="flex flex-col sm:col-span-2">
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 mb-0.5 flex items-center gap-1">
                  <Award className="w-3.5 h-3.5 text-slate-400" />
                  Classificação Pedagógica
                </span>
                <span className="text-xs font-semibold text-[#002133] leading-snug">
                  {activeTeacher.classificacaoPedagogica}
                </span>
                <span className="text-[11px] text-slate-500 mt-0.5">
                  {activeTeacher.temMagisterioCompleto ? 'Magistério Concluído' : 'Sem Magistério'}
                  {activeTeacher.temImneCompleto ? ' • IMNE Concluído' : ''}
                </span>
              </div>

              <div className="flex flex-col">
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 mb-0.5 flex items-center gap-1">
                  <GraduationCap className="w-3.5 h-3.5 text-slate-400" />
                  Nível Académico
                </span>
                <span className="text-xs font-semibold text-[#002133] leading-snug">
                  {activeTeacher.nivelAcademico === 'Outro' ? activeTeacher.nivelAcademicoOutro : activeTeacher.nivelAcademico}
                </span>
                <span className="text-[11px] text-slate-500 mt-0.5 tabular-nums">{activeTeacher.anosServico} anos de serviço</span>
              </div>

              <div className="flex flex-col sm:col-span-2">
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 mb-0.5 flex items-center gap-1">
                  <Layers className="w-3.5 h-3.5 text-slate-400" />
                  Nível / Modalidade
                </span>
                <div className="flex flex-wrap gap-1">
                  {(activeTeacher.niveisLecciona || []).map((nl, idx) => (
                    <span
                      key={idx}
                      className="text-[11px] font-medium bg-slate-100 text-slate-700 px-2 py-0.5 rounded border border-slate-200"
                    >
                      {nl?.nome || 'Ensino Primário'} {nl?.detalhe ? `[${nl.detalhe}]` : ''}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex flex-col">
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 mb-0.5 flex items-center gap-1">
                  <Phone className="w-3.5 h-3.5 text-slate-400" />
                  Telefone & Turno
                </span>
                <span className="text-xs font-mono font-semibold text-[#002133]">
                  {activeTeacher.telefone}
                </span>
                <span className="text-[11px] text-slate-500 mt-0.5">
                  Turno(s): {(activeTeacher.turnos || ['Manhã']).join(', ')}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Teachers Table */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-[#002133]">
              {roleViewFilter === 'docentes'
                ? `Corpo Docente Cadastrado (${filteredTeachers.length} ${filteredTeachers.length === 1 ? 'professor' : 'professores'})`
                : `Cargos Diretivos Não-Docentes (${filteredTeachers.length})`}
            </h4>
            <span className="text-xs text-slate-500 font-medium">
              Quêssua • Província de Malanje
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50/90 text-slate-500 font-semibold text-[11px] border-b border-slate-200 uppercase tracking-wider">
                <tr>
                  <th className="p-3.5">Docente & BI/NIF</th>
                  <th className="p-3.5">Escola & Natureza</th>
                  <th className="p-3.5">Níveis Lecciona</th>
                  <th className="p-3.5">Classificação Pedagógica</th>
                  <th className="p-3.5">Nível Académico</th>
                  <th className="p-3.5 text-center">Faixa Etária</th>
                  <th className="p-3.5 text-center">Validação</th>
                  <th className="p-3.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTeachers.map((t) => {
                  const isSelected = t.id === activeTeacher?.id;
                  return (
                    <tr
                      key={t.id}
                      onClick={() => setSelectedTeacherId(t.id)}
                      className={`hover:bg-slate-50/80 cursor-pointer transition-colors ${
                        isSelected ? 'bg-slate-100/90 font-medium' : ''
                      }`}
                    >
                      {/* Name & BI */}
                      <td className="p-3.5 font-bold text-slate-900">
                        <div className="flex items-center gap-2">
                          <UserIcon className={`w-4 h-4 shrink-0 ${isSelected ? 'text-slate-900' : 'text-slate-400'}`} />
                          <div>
                            <span className="block text-slate-900 font-bold">{t.nomeCompleto}</span>
                            <span className="text-[10px] font-mono text-slate-500">{t.biNif}</span>
                          </div>
                        </div>
                      </td>

                      {/* Escola & Natureza */}
                      <td className="p-3.5 text-slate-700">
                        <span className="block font-medium truncate max-w-xs">{t.nomeEscola}</span>
                        <span className="text-[10px] font-bold text-slate-500 uppercase">
                          {t.naturezaEscola}
                        </span>
                      </td>

                      {/* Níveis que lecciona */}
                      <td className="p-3.5 text-slate-600">
                        <div className="flex flex-col gap-0.5">
                          {(t.niveisLecciona || []).slice(0, 2).map((nl, idx) => (
                            <span key={idx} className="text-[11px] font-medium text-slate-800 truncate">
                              • {nl?.nome || 'Ensino Primário'} {nl?.detalhe ? `(${nl.detalhe})` : ''}
                            </span>
                          ))}
                          {(t.niveisLecciona || []).length > 2 && (
                            <span className="text-[10px] text-slate-400 font-semibold">
                              +{(t.niveisLecciona || []).length - 2} outro(s)
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Classificação pedagógica */}
                      <td className="p-3.5">
                        <span className={`inline-block px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                          t.classificacaoPedagogica === 'Com magistério e com IMNE completo'
                            ? 'bg-[#002133] text-white border-[#002133]'
                            : t.classificacaoPedagogica === 'Sem Magistério e com formação Pedagógica'
                            ? 'bg-slate-100 text-[#002133] border-slate-300'
                            : 'bg-white text-slate-700 border-slate-300'
                        }`}>
                          {t.classificacaoPedagogica}
                        </span>
                      </td>

                      {/* Nível académico */}
                      <td className="p-3.5 text-slate-700 font-medium">
                        {t.nivelAcademico === 'Outro' ? t.nivelAcademicoOutro : t.nivelAcademico}
                      </td>

                      {/* Faixa Etária */}
                      <td className="p-3.5 text-center font-mono font-bold text-slate-800">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[11px] border border-slate-200">
                          {t.faixaEtaria}
                        </span>
                      </td>

                      {/* Validação */}
                      <td className="p-3.5 text-center">
                        <span className={`inline-flex items-center gap-1 text-[11px] font-bold ${
                          t.possuiValidacaoHabilitacoes ? 'text-[#002133]' : 'text-slate-600'
                        }`}>
                          <ShieldCheck className="w-3.5 h-3.5" />
                          {t.possuiValidacaoHabilitacoes ? 'Validado' : 'Pendente'}
                        </span>
                      </td>

                      {/* Ações */}
                      <td className="p-3.5 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDetailModalTeacher(t);
                            }}
                            className="p-1.5 text-slate-600 hover:text-[#002133] hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                            title="Ver Ficha Completa"
                          >
                            <FileText className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingTeacherData(t);
                              setIsRegisterModalOpen(true);
                            }}
                            className="p-1.5 text-[#f75142] hover:bg-[#fef2f1] rounded-lg transition-colors cursor-pointer"
                            title="Editar Cadastro"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteTeacher(t);
                            }}
                            className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            title="Apagar Cadastro do Docente"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* 1. Modal: Novo Cadastro ou Edição de Professor (Admin escolhe livremente qualquer escola) */}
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
        defaultSchoolName={preselectedSchoolName || availableSchools[0] || 'Complexo Escolar Nº 12 - Quêssua Sede'}
        lockSchool={false}
        defaultMunicipality="Quêssua"
        defaultProvince="Malanje"
        authorName="Administrador Geral"
      />

      {/* 2. Modal: Ficha Cadastral Completa & Histórico de Auditoria */}
      <TeacherDetailModal
        isOpen={Boolean(detailModalTeacher)}
        onClose={() => setDetailModalTeacher(null)}
        teacher={detailModalTeacher}
        onEdit={(teacherToEdit) => {
          setEditingTeacherData(teacherToEdit);
          setIsRegisterModalOpen(true);
        }}
      />

      {/* 3. Modal: Matriz Analítica & Exportação */}
      <TeacherAnalyticalMatrixModal
        isOpen={isMatrixModalOpen}
        onClose={() => setIsMatrixModalOpen(false)}
        teachers={detailedTeachers}
      />

      {/* 4. Modal: Confirmação de Exclusão de Professor */}
      {teacherToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 border border-slate-200 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-black text-slate-900">
                  Apagar Cadastro do Professor(a)?
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Confirma a eliminação de{' '}
                  <strong className="text-slate-900">{teacherToDelete.nomeCompleto}</strong> (BI:{' '}
                  <span className="font-mono font-bold">{teacherToDelete.biNif}</span>)? O registo será removido da planilha oficial e o nº do BI ficará livre para novo cadastro.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setTeacherToDelete(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmDeleteTeacher}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Confirmar e Apagar</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
