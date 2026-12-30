import React, { useState, useMemo, useEffect, useDeferredValue, Suspense } from 'react';
import { Search, Plus, Users as UsersIcon, CheckCircle, AlertCircle, FileCheck, FileDown, Trash2, Pencil } from 'lucide-react';
import { Hero } from '../../Hero';
import { PaginationControls } from '../../PaginationControls';
import type { AdminStudent, AdminSchool, StudentRegistrationData, UserAccount } from '../../../types';
import { getAdminCargoProfile, hasCargoCapability } from '../../../utils/roleCargoService';
import { CargoReadOnlyBanner } from '../../common/CargoReadOnlyBanner';
import { lazyWithChunkRetry } from '../../../utils/runtimeRecovery';
import {
  loadStudentAnalyticalMatrixModal,
  loadStudentDetailModal,
  loadStudentRegistrationModal,
  loadBoletimMatriculaModal,
  loadTurmaStudentListPdfModal,
} from '../../../utils/routePrefetch';
import { ModalLoadingSkeleton } from '../../common/ViewSkeletons';

const StudentAnalyticalMatrixModal = lazyWithChunkRetry(loadStudentAnalyticalMatrixModal);
const StudentDetailModal = lazyWithChunkRetry(loadStudentDetailModal);
const StudentRegistrationModal = lazyWithChunkRetry(loadStudentRegistrationModal);
const BoletimMatriculaModal = lazyWithChunkRetry(loadBoletimMatriculaModal);
const TurmaStudentListPdfModal = lazyWithChunkRetry(loadTurmaStudentListPdfModal);
import {
  getStoredStudents,
  deleteStudent,
  deleteAllStudents,
  getSchoolStudentQuotaStatus,
} from '../../../utils/studentStorage';
import { doesStudentBelongToSchool, resolveCanonicalSchool } from '../../../utils/schoolMatcher';
import {
  countRealStudentDocuments,
  computeRealAttendanceRate,
  countCanonicalStudents,
} from '../../../utils/networkCounts';
import { VariableRadiusSemiDonut } from '../../charts/SigreCharts';
import { ConfirmDestructiveAction } from '../../ui/SigrePrimitives';
import { MobileFilterChips, NativeBottomSheet } from '../../mobile-native';
import { safeArray } from '../../../utils/gradeDataSanitizer';

interface AdminStudentsPageProps {
  onOpenGetStarted: () => void;
  students: AdminStudent[];
  schools: AdminSchool[];
  onOpenRegisterModal?: () => void;
  onAddStudentGlobal?: (student: AdminStudent) => void | { ok: boolean; error?: string } | Promise<void | { ok: boolean; error?: string }>;
  isLoggedIn?: boolean;
  currentUser?: UserAccount | null;
}

export const AdminStudentsPage: React.FC<AdminStudentsPageProps> = React.memo(({
  onOpenGetStarted,
  students,
  schools,
  onOpenRegisterModal,
  onAddStudentGlobal,
  isLoggedIn,
  currentUser = null,
}) => {
  const canManageStudents = !currentUser || hasCargoCapability(currentUser, 'canManageSchools');
  const canDeleteStudents = !currentUser || hasCargoCapability(currentUser, 'canDeleteData');
  const cargoLabel = currentUser ? (currentUser.cargoTitle || getAdminCargoProfile(currentUser).shortLabel) : undefined;
  const [activeViewTab, setActiveViewTab] = useState<'alunos' | 'quotas'>('alunos');
  const [searchTerm, setSearchTerm] = useState('');
  const deferredSearchTerm = useDeferredValue(searchTerm);
  const [schoolQuotaSearch, setSchoolQuotaSearch] = useState('');
  const deferredSchoolQuotaSearch = useDeferredValue(schoolQuotaSearch);
  const [quotaPage, setQuotaPage] = useState(1);
  const QUOTA_PAGE_SIZE = 15;
  const [docFilter, setDocFilter] = useState('all');
  const [schoolFilter, setSchoolFilter] = useState('all');
  const [selectedStudentId, setSelectedStudentId] = useState<string>(students[0]?.id || '');
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 25;

  // Modals state (Matrícula, Consulta, Matriz Analítica & Exclusão)
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<StudentRegistrationData | null>(null);
  const [isMatrixModalOpen, setIsMatrixModalOpen] = useState(false);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [isTurmaPdfModalOpen, setIsTurmaPdfModalOpen] = useState(false);
  const [boletimStudent, setBoletimStudent] = useState<StudentRegistrationData | null>(null);
  const [studentToDelete, setStudentToDelete] = useState<{ id: string; name: string } | null>(null);
  const [isConfirmClearAllOpen, setIsConfirmClearAllOpen] = useState(false);
  const [isMobileFilterSheetOpen, setIsMobileFilterSheetOpen] = useState(false);

  // Stored detailed students
  const [detailedStudents, setDetailedStudents] = useState<StudentRegistrationData[]>(() => {
    return getStoredStudents();
  });

  useEffect(() => {
    let syncTimer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (syncTimer) clearTimeout(syncTimer);
      syncTimer = setTimeout(() => {
        syncTimer = null;
        setDetailedStudents(getStoredStudents());
      }, 160);
    };
    window.addEventListener('sigre-data-synced', refresh);
    return () => {
      if (syncTimer) clearTimeout(syncTimer);
      window.removeEventListener('sigre-data-synced', refresh);
    };
  }, []);

  // O(1) lookup indexes for detailedStudents (eliminates O(N²) .find() inside loops)
  const detailedStudentsIndex = useMemo(() => {
    const byId = new Map<string, StudentRegistrationData>();
    const byDoc = new Map<string, StudentRegistrationData>();
    detailedStudents.forEach((d) => {
      if (d.id) byId.set(d.id, d);
      const normDoc = (d.numeroDocumento || '').replace(/[\s./-]+/g, '').trim().toUpperCase();
      if (normDoc && normDoc !== 'SEMDOCUMENTO' && !byDoc.has(normDoc)) {
        byDoc.set(normDoc, d);
      }
    });
    return { byId, byDoc };
  }, [detailedStudents]);

  // Compute student quota reconciliation lazily ONLY when user opens the 'quotas' tab (avoids O(Schools x Students) on mount)
  const schoolStudentQuotaList = useMemo(() => {
    if (activeViewTab !== 'quotas') return [];
    const preloaded = { allSchools: schools, storedDetailed: detailedStudents };
    return schools.map((sc) => ({
      school: sc,
      quota: getSchoolStudentQuotaStatus(sc, students, preloaded),
    }));
  }, [activeViewTab, schools, detailedStudents, students]);

  const filteredSchoolStudentQuotaList = useMemo(() => {
    if (activeViewTab !== 'quotas') return [];
    const term = deferredSchoolQuotaSearch.trim().toLowerCase();
    if (!term) return schoolStudentQuotaList;
    return schoolStudentQuotaList.filter(({ school }) => {
      const searchKey = `${school.name} ${school.category || ''} ${school.natureza || 'Pública'}`.toLowerCase();
      return searchKey.includes(term);
    });
  }, [activeViewTab, schoolStudentQuotaList, deferredSchoolQuotaSearch]);

  useEffect(() => {
    setQuotaPage(1);
  }, [deferredSchoolQuotaSearch]);

  const paginatedSchoolQuotaList = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filteredSchoolStudentQuotaList.length / QUOTA_PAGE_SIZE));
    const safePage = Math.min(quotaPage, totalPages);
    const start = (safePage - 1) * QUOTA_PAGE_SIZE;
    return filteredSchoolStudentQuotaList.slice(start, start + QUOTA_PAGE_SIZE);
  }, [filteredSchoolStudentQuotaList, quotaPage]);

  const totalDeclaredStudentsAllSchools = useMemo(
    () =>
      schools.reduce((acc, sc) => {
        const declared =
          typeof sc.declaredStudentsCount === 'number' && sc.declaredStudentsCount > 0
            ? sc.declaredStudentsCount
            : typeof sc.registrationData?.pessoal?.totalAlunosDeclarados === 'number' &&
              sc.registrationData.pessoal.totalAlunosDeclarados > 0
            ? sc.registrationData.pessoal.totalAlunosDeclarados
            : (sc.studentsWithDocs || 0) + (sc.studentsWithoutDocs || 0);
        return acc + Math.max(declared, 0);
      }, 0),
    [schools]
  );
  // Canonical single-source-of-truth totals directly from registered students
  const totalRegisteredStudentsAllSchools = useMemo(
    () => countCanonicalStudents(students),
    [students]
  );
  const totalFemaleAllSchools = useMemo(
    () => students.filter((s) => (s.gender || '').toUpperCase().startsWith('F')).length,
    [students]
  );
  const totalMaleAllSchools = useMemo(
    () => Math.max(0, totalRegisteredStudentsAllSchools - totalFemaleAllSchools),
    [totalRegisteredStudentsAllSchools, totalFemaleAllSchools]
  );
  const totalPendingStudentsAllSchools = useMemo(
    () => Math.max(0, totalDeclaredStudentsAllSchools - totalRegisteredStudentsAllSchools),
    [totalDeclaredStudentsAllSchools, totalRegisteredStudentsAllSchools]
  );
  const totalAlbinoAllSchools = useMemo(
    () => students.filter((s) => Boolean(s.albinismo || s.registrationData?.albinismo)).length,
    [students]
  );

  const handleConfirmDeleteStudent = () => {
    if (!studentToDelete) return;
    deleteStudent(studentToDelete.id, studentToDelete.name);
    setDetailedStudents(getStoredStudents());
    setStudentToDelete(null);
  };

  const handleConfirmClearAllStudents = () => {
    deleteAllStudents();
    setDetailedStudents([]);
    setIsConfirmClearAllOpen(false);
  };

  const availableSchools = useMemo(
    () => Array.from(new Set(schools.map((s) => s.name))),
    [schools]
  );

  const getRegistrationDataFromAdminStudent = (st: AdminStudent): StudentRegistrationData => {
    if (st.registrationData) return st.registrationData;
    const normDoc = (st.numeroDocumento || '').replace(/[\s./-]+/g, '').trim().toUpperCase();
    const matchingDetailed =
      (st.id ? detailedStudentsIndex.byId.get(st.id) : undefined) ||
      (normDoc && normDoc !== 'SEMDOCUMENTO' ? detailedStudentsIndex.byDoc.get(normDoc) : undefined);
    if (matchingDetailed) return matchingDetailed;

    return {
      id: st.id,
      name: st.name,
      nomeCompleto: st.name,
      genero: st.gender || 'F',
      albinismo: Boolean(st.albinismo || st.registrationData?.albinismo),
      dataNascimento: st.dataNascimento || '2016-05-10',
      idade: st.idade || 9,
      faixaEtariaCalculada: `${st.idade || 9} anos`,
      tipoDocumento: (st.documentType as any) || (st.hasDocuments ? 'BI' : 'sem Documento'),
      numeroDocumento: st.numeroDocumento,
      naturezaEscola: 'Pública',
      tipoEscolaModalidade: 'primario_regular',
      tipoEscolaNome: 'D. Ensino Primário Regular',
      classeEtapaModulo: st.gradeClass || '4.ª Classe',
      classe: st.gradeClass || '4ª Classe',
      turma: st.turma || 'Turma A',
      periodo: 'Manhã',
      turno: 'Manhã',
      sala: st.room || 'Sala 03',
      escola: st.schoolName || schools[0]?.name || '',
      schoolId: st.schoolId,
      condicaoMatricula: st.condicaoMatricula || 'primeira_vez',
      alunoRepetente: st.condicaoMatricula === 'repetente',
      encarregado: st.guardianName || 'Encarregado Institucional',
      telefone: (st as any).guardianPhone || '',
      endereco: st.location || 'Quêssua, Malanje',
      provincia: 'Malanje',
      municipio: 'Quêssua',
    };
  };

  const consolidatedStudentsForMatrix = useMemo(() => {
    // Only materialize full cross-tabulation matrix when the analytical matrix modal is open
    if (!isMatrixModalOpen) return [];
    const map = new Map<string, StudentRegistrationData>();
    detailedStudents.forEach((ds) =>
      map.set(ds.id || `${ds.name}::${ds.numeroDocumento || ds.escola}`, ds)
    );
    students.forEach((st) => {
      const reg = getRegistrationDataFromAdminStudent(st);
      const key = st.id || `${st.name}::${st.numeroDocumento || st.schoolName}`;
      if (!map.has(st.id) && !map.has(key)) {
        map.set(key, reg);
      }
    });
    return Array.from(map.values());
  }, [isMatrixModalOpen, detailedStudents, students, detailedStudentsIndex]);

  // Filtered students list
  const filteredStudents = useMemo(() => {
    const selectedSchoolObj =
      schoolFilter !== 'all' ? schools.find((s) => s.name === schoolFilter) : undefined;
    const termLow = deferredSearchTerm.toLowerCase();
    return students.filter((student) => {
      const effectiveSchoolName = student.registrationData?.escola || student.schoolName || '';
      const matchesSearch =
        !termLow ||
        (student.name || '').toLowerCase().includes(termLow) ||
        (student.guardianName || '').toLowerCase().includes(termLow) ||
        effectiveSchoolName.toLowerCase().includes(termLow) ||
        (student.location || '').toLowerCase().includes(termLow) ||
        (student.gradeClass || '').toLowerCase().includes(termLow);

      if (!matchesSearch) return false;
      if (schoolFilter !== 'all') {
        const matchesCanonical = selectedSchoolObj
          ? doesStudentBelongToSchool(student, selectedSchoolObj, schools)
          : effectiveSchoolName === schoolFilter || student.schoolName === schoolFilter;
        if (!matchesCanonical) return false;
      }
      if (docFilter === 'with-docs' && !student.hasDocuments) return false;
      if (docFilter === 'without-docs' && student.hasDocuments) return false;
      if (docFilter === 'albino' && !Boolean(student.albinismo || student.registrationData?.albinismo)) return false;
      return true;
    });
  }, [students, schools, deferredSearchTerm, schoolFilter, docFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [deferredSearchTerm, schoolFilter, docFilter]);

  const paginatedStudents = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filteredStudents.length / PAGE_SIZE));
    const safePage = Math.min(currentPage, totalPages);
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredStudents.slice(start, start + PAGE_SIZE);
  }, [filteredStudents, currentPage]);

  const activeStudent = students.find((s) => s.id === selectedStudentId) || filteredStudents[0] || students[0];

  // Dynamic real stats for the bottom cards strictly from real registered students in current scope
  const studentsInSchoolScope = useMemo(() => {
    if (schoolFilter === 'all') return students;
    const selectedSchoolObj = resolveCanonicalSchool(schools, { schoolName: schoolFilter });
    return students.filter((student) => {
      const effectiveSchoolName = student.registrationData?.escola || student.schoolName || '';
      return selectedSchoolObj
        ? doesStudentBelongToSchool(student, selectedSchoolObj, schools)
        : effectiveSchoolName === schoolFilter || student.schoolName === schoolFilter;
    });
  }, [students, schools, schoolFilter]);

  const docsInScope = useMemo(
    () => countRealStudentDocuments(studentsInSchoolScope),
    [studentsInSchoolScope]
  );

  const totalWithDocsInScope = docsInScope.withDocs;
  const totalWithoutDocsInScope = docsInScope.withoutDocs;

  const avgPresenceInScope = useMemo(() => {
    const rate = Number(computeRealAttendanceRate(studentsInSchoolScope));
    return (Number.isFinite(rate) ? rate : 0).toFixed(1);
  }, [studentsInSchoolScope]);

  return (
    <div id="admin-students-page" className="w-full min-h-screen bg-[#FFFFFF] text-[#232529]">
      {/* Hero Header */}
      <Hero
        onOpenGetStarted={onOpenGetStarted}
        isLoggedIn={isLoggedIn}
        customTitle="Gestão de Alunos da Rede"
        customSubtitle=""
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24 sm:py-10 text-left">
        {/* Barra superior de separadores e acções */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div className="inline-flex items-center gap-1 p-1.5 bg-[#F3F5F8]/85 rounded-full">
            <button
              type="button"
              onClick={() => setActiveViewTab('alunos')}
              className={`px-4 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                activeViewTab === 'alunos'
                  ? 'bg-white text-[#232529] shadow-[var(--shadow-soft-pill)]'
                  : 'text-[#6E6E73] hover:text-[#232529]'
              }`}
            >
              Alunos Registados ({totalRegisteredStudentsAllSchools.toLocaleString('pt-AO')})
            </button>
            <button
              type="button"
              onClick={() => setActiveViewTab('quotas')}
              className={`px-4 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                activeViewTab === 'quotas'
                  ? 'bg-white text-[#232529] shadow-[var(--shadow-soft-pill)]'
                  : 'text-[#6E6E73] hover:text-[#232529]'
              }`}
            >
              Quotas por Escola ({schools.length})
            </button>
          </div>

          {canManageStudents && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                id="admin-btn-matricular-aluno-topo"
                onClick={() => {
                  if (onOpenRegisterModal) {
                    onOpenRegisterModal();
                  } else {
                    setEditingStudent(null);
                    setIsRegisterModalOpen(true);
                  }
                }}
                className="bg-[#E05A4F] hover:brightness-95 text-white px-5 py-2.5 rounded-full text-xs font-semibold shadow-[var(--shadow-soft-cta)] transition-all whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>Matricular Aluno</span>
              </button>
            </div>
          )}
        </div>
        {!canManageStudents && (
          <div className="mb-5">
            <CargoReadOnlyBanner
              cargoLabel={cargoLabel}
              sectionLabel="o censo e as matrículas de alunos"
            />
          </div>
        )}

        {/* Bento Row 1 (8/4): 2x3 KPI Grid | Distribuição por Género */}
        <section className="mb-6 grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-3 gap-3.5">
            {[
              { label: 'Total Alunos', value: totalRegisteredStudentsAllSchools, tone: 'text-[#232529]' },
              { label: 'Feminino', value: totalFemaleAllSchools, tone: 'text-[#232529]' },
              { label: 'Masculino', value: totalMaleAllSchools, tone: 'text-[#232529]' },
              { label: 'Albinismo', value: totalAlbinoAllSchools, tone: totalAlbinoAllSchools > 0 ? 'text-[#232529]' : 'text-[#6E6E73]' },
              { label: 'Quota Declarada', value: totalDeclaredStudentsAllSchools, tone: 'text-[#232529]' },
              { label: 'Pendentes', value: totalPendingStudentsAllSchools, tone: totalPendingStudentsAllSchools > 0 ? 'text-[#E05A4F]' : 'text-[#6E6E73]' },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="bg-white rounded-[24px] px-5 py-4 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] min-w-0 flex flex-col justify-center"
              >
                <div className="text-[11px] font-medium text-[#6E6E73] mb-1 truncate">
                  {kpi.label}
                </div>
                <div className={`text-[22px] sm:text-[24px] font-semibold tabular-nums tracking-[-0.02em] ${kpi.tone}`}>
                  {kpi.value.toLocaleString('pt-AO')}
                </div>
              </div>
            ))}
          </div>

          <div className="lg:col-span-4 bg-white rounded-[28px] p-5 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] flex flex-col justify-between">
            <h2 className="text-sm font-semibold text-[#232529] mb-2">Distribuição por Género</h2>
            <VariableRadiusSemiDonut
              height={138}
              segments={[
                { label: 'Feminino', value: totalFemaleAllSchools, count: totalFemaleAllSchools, color: '#E05A4F' },
                { label: 'Masculino', value: totalMaleAllSchools, count: totalMaleAllSchools, color: '#232529' },
              ]}
            />
          </div>
        </section>

        {activeViewTab === 'quotas' ? (
          <div className="soft-table-wrap overflow-hidden">
            <div className="p-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[#232529]">
                  Quotas de Alunos por Escola ({filteredSchoolStudentQuotaList.length})
                </h3>
              </div>
              <div className="relative w-full sm:w-[280px]">
                <Search className="w-4 h-4 text-[#6E6E73] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="q"
                  type="search"
                  value={schoolQuotaSearch}
                  onChange={(e) => setSchoolQuotaSearch(e.target.value)}
                  placeholder="Pesquisar escola..."
                  aria-label="Pesquisar escola"
                  className="soft-toolbar-search w-full"
                />
              </div>
            </div>

            {paginatedSchoolQuotaList.length === 0 ? (
              <div className="py-12 text-center text-sm text-[#6E6E73]">
                Nenhuma unidade escolar encontrada para a pesquisa.
              </div>
            ) : (
              <>
              {/* Mobile Quotas Native Cards (< 768px) */}
              <div className="md:hidden px-3 pb-3 space-y-3">
                {safeArray(paginatedSchoolQuotaList).map(({ school, quota }) => {
                  const isFilteringThisSchool = schoolFilter === school?.name;
                  return (
                    <article
                      key={school?.id}
                      className="rounded-[16px] bg-[#FFFFFF] border border-[#E1E3E8] p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <h4 className="text-[16px] font-semibold text-[#1F1F1F] leading-snug flex-1">
                          {school?.name || 'Unidade Escolar'}
                        </h4>
                        <span
                          className={`shrink-0 inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold tabular-nums ${
                            quota.pendingCount > 0 ? 'bg-[#FDECEB] text-[#C94237]' : 'bg-[#F3F5F8] text-[#5F6368]'
                          }`}
                        >
                          Pend. {quota.pendingCount}
                        </span>
                      </div>
                      <div className="space-y-1 text-[13px] text-[#5F6368] tabular-nums">
                        <p>{school?.category} · {school?.natureza || 'Pública'}</p>
                        <p>
                          Registados: <strong className="text-[#1F1F1F]">{quota.registeredCount.toLocaleString('pt-AO')}</strong> (F: {quota.registeredFemaleCount} / M: {quota.registeredMaleCount})
                        </p>
                        <p>
                          Quota: {quota.declaredTotal.toLocaleString('pt-AO')} · Albinismo: {quota.registeredAlbinoCount}
                        </p>
                      </div>
                      <div className="pt-2 border-t border-[#E1E3E8]/70">
                        <button
                          type="button"
                          onClick={() => {
                            setSchoolFilter(isFilteringThisSchool ? 'all' : school.name);
                            setActiveViewTab('alunos');
                          }}
                          className={`w-full min-h-[44px] rounded-[12px] text-[13px] font-semibold cursor-pointer ${
                            isFilteringThisSchool
                              ? 'bg-[#E05A4F] text-white'
                              : 'bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[#1F1F1F]'
                          }`}
                        >
                          {isFilteringThisSchool ? 'A filtrar esta escola' : 'Ver alunos'}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>

              <div className="hidden md:block w-full overflow-x-auto px-2 sm:px-3 pb-3">
                <table className="soft-table w-full border-collapse text-xs">
                  <thead>
                    <tr>
                      <th className="text-left">Unidade Escolar</th>
                      <th className="text-right tabular-nums">Alunos (F / M)</th>
                      <th className="text-right tabular-nums">Albinismo</th>
                      <th className="text-right tabular-nums">Quota</th>
                      <th className="text-right tabular-nums">Pendentes</th>
                      <th className="text-right tabular-nums">Acções</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedSchoolQuotaList.map(({ school, quota }) => {
                      const isFilteringThisSchool = schoolFilter === school.name;
                      return (
                        <tr key={school.id}>
                          <td className="align-middle">
                            <div className="font-semibold text-[#232529]">{school.name}</div>
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#6E6E73] mt-0.5">
                              <span>{school.category}</span>
                        <span>{school.natureza || 'Pública'}</span>
                            </div>
                          </td>
                          <td className="align-middle text-right tabular-nums">
                            <strong className="font-bold text-[#232529]">
                              {quota.registeredCount.toLocaleString('pt-AO')}
                            </strong>
                            <div className="flex items-center justify-end gap-2.5 text-[11px] text-[#6E6E73]">
                              <span>F: {quota.registeredFemaleCount}</span>
                              <span>M: {quota.registeredMaleCount}</span>
                            </div>
                          </td>
                          <td className="align-middle text-right tabular-nums text-[#232529]">
                            {quota.registeredAlbinoCount.toLocaleString('pt-AO')}
                          </td>
                          <td className="align-middle text-right tabular-nums text-[#232529]">
                            {quota.declaredTotal.toLocaleString('pt-AO')}
                          </td>
                          <td className="align-middle text-right tabular-nums">
                            <strong className="font-bold text-[#232529]">
                              {quota.pendingCount.toLocaleString('pt-AO')}
                            </strong>
                          </td>
                          <td className="align-middle">
                            <div className="flex items-center justify-end gap-2 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => {
                                  setSchoolFilter(isFilteringThisSchool ? 'all' : school.name);
                                  setActiveViewTab('alunos');
                                }}
                                className={`px-3.5 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer transition-all ${
                                  isFilteringThisSchool
                                    ? 'bg-[#E05A4F] text-white shadow-[0_6px_16px_-8px_rgba(247,81,66,0.55)]'
                                    : 'bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529]'
                                }`}
                              >
                                {isFilteringThisSchool ? 'A filtrar' : 'Ver alunos'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              </>
            )}
            <div className="px-4 pb-4">
              <PaginationControls
                currentPage={quotaPage}
                totalItems={filteredSchoolStudentQuotaList.length}
                pageSize={QUOTA_PAGE_SIZE}
                onPageChange={setQuotaPage}
                itemLabel="escolas"
              />
            </div>
          </div>
        ) : (
          <>
            {/* Mobile Search + Quick Filter Chips (< 768px) */}
            <div className="md:hidden space-y-2.5 mb-4">
              <div className="relative">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#5F6368] pointer-events-none" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Pesquisar aluno, encarregado ou escola..."
                  className="w-full min-h-[48px] pl-10 pr-4 rounded-[10px] border border-[#C4C7C5] bg-[#FFFFFF] text-[16px] text-[#1F1F1F] placeholder:text-[#5F6368] focus:outline-none focus:border-2 focus:border-[#E05A4F]"
                />
              </div>
              <MobileFilterChips
                activeId={docFilter}
                onChange={setDocFilter}
                onOpenFilters={() => setIsMobileFilterSheetOpen(true)}
                activeFilterCount={schoolFilter !== 'all' ? 1 : 0}
                chips={[
                  { id: 'all', label: 'Todos' },
                  { id: 'with-docs', label: 'Com Docs' },
                  { id: 'without-docs', label: 'Sem Docs' },
                  { id: 'albino', label: 'Albinismo' },
                ]}
              />
            </div>

            {/* Barra de filtros e pesquisa suave (Desktop) */}
            <div className="hidden md:flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 mb-6 bg-white p-4 rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04]">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <select
                  value={docFilter}
                  onChange={(e) => setDocFilter(e.target.value)}
                  className="soft-toolbar-select flex-1 sm:flex-initial min-w-[175px] cursor-pointer"
                >
                  <option value="all">Todos os Alunos</option>
                  <option value="with-docs">Com Documentos (Regular)</option>
                  <option value="without-docs">Sem Documentos (Pendente)</option>
                  <option value="albino">Alunos com Albinismo</option>
                </select>

                <select
                  value={schoolFilter}
                  onChange={(e) => setSchoolFilter(e.target.value)}
                  className="soft-toolbar-select flex-1 sm:flex-initial min-w-[185px] max-w-full sm:max-w-[240px] truncate cursor-pointer"
                >
                  <option value="all">Todas as Escolas</option>
                  {availableSchools.map((school) => (
                    <option key={school} value={school}>
                      {school}
                    </option>
                  ))}
                </select>
              </div>

              <div className="relative flex-1 lg:max-w-md min-w-0">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6E6E73] pointer-events-none" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Pesquisar aluno, encarregado ou escola..."
                  className="soft-toolbar-search w-full"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  id="admin-btn-baixar-listas-turma"
                  onClick={() => setIsTurmaPdfModalOpen(true)}
                  className="w-full sm:w-auto flex items-center justify-center gap-2 bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] text-xs font-semibold px-4 py-2.5 rounded-full transition-colors cursor-pointer whitespace-nowrap"
                  title="Descarregar lista de alunos por turma em PDF"
                >
                  <FileDown className="w-4 h-4 text-[#E05A4F] shrink-0" />
                  <span>Listas PDF A-Z</span>
                </button>
              </div>
            </div>


            {/* Tabela completa de alunos */}
            <div className="soft-table-wrap overflow-hidden">
              <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                <h4 className="text-sm font-bold text-[#232529]">
                  Registos de Alunos da Rede Municipal ({filteredStudents.length})
                </h4>
                {canDeleteStudents && students.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsConfirmClearAllOpen(true)}
                    className="px-3.5 py-1.5 bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#6E6E73] hover:text-[#E05A4F] rounded-full text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
                    title="Apagar todos os registos de alunos"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Limpar registos</span>
                  </button>
                )}
              </div>

              {/* Mobile Students Native Cards (< 768px) */}
              <div className="md:hidden px-3 pb-3 space-y-3">
                {safeArray(paginatedStudents).length === 0 ? (
                  <div className="rounded-[16px] bg-[#FFFFFF] border border-[#E1E3E8] p-8 text-center text-[14px] text-[#5F6368]">
                    Nenhum aluno registado encontrado para os filtros actuais.
                  </div>
                ) : (
                  safeArray(paginatedStudents).map((st) => (
                    <article
                      key={st?.id}
                      className="rounded-[16px] bg-[#FFFFFF] border border-[#E1E3E8] p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="min-w-0 flex-1">
                          <h5 className="text-[16px] font-semibold text-[#1F1F1F] leading-snug break-words">
                            {st?.name || 'Estudante'}
                          </h5>
                        </div>
                        <span
                          className={`shrink-0 inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                            st?.hasDocuments ? 'bg-[#F3F5F8] text-[#1F1F1F]' : 'bg-[#FDECEB] text-[#C94237]'
                          }`}
                        >
                          {st?.hasDocuments ? st?.documentType || 'Regularizado' : st?.documentType || 'Pendente'}
                        </span>
                      </div>

                      <div className="space-y-1 text-[13px] text-[#5F6368] leading-snug">
                        <p className="font-medium text-[#1F1F1F]/80 truncate">
                          {st?.schoolName || 'Unidade Escolar'}
                        </p>
                        <p className="truncate">
                          {st?.gradeClass || '—'} · {st?.turma || '—'} · {st?.room || '—'}
                        </p>
                        <p className="truncate">
                          Enc.: {st?.guardianName || '—'} · Nota{' '}
                          {Number.isFinite(Number(st?.performanceScore))
                            ? Number(st.performanceScore).toFixed(1)
                            : '0.0'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E1E3E8]/70">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedStudentId(st.id);
                            setIsDetailModalOpen(true);
                          }}
                          className="flex-1 min-h-[44px] px-3 rounded-[12px] bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[13px] font-semibold text-[#1F1F1F] inline-flex items-center justify-center cursor-pointer"
                        >
                          Ficha
                        </button>
                        <button
                          type="button"
                          onClick={() => setBoletimStudent(getRegistrationDataFromAdminStudent(st))}
                          className="min-h-[44px] px-3 rounded-[12px] bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[13px] font-semibold text-[#1F1F1F] inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <FileCheck className="w-4 h-4" />
                          <span>Boletim</span>
                        </button>
                        {canManageStudents && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedStudentId(st.id);
                              setEditingStudent(getRegistrationDataFromAdminStudent(st));
                              setIsRegisterModalOpen(true);
                            }}
                            className="min-h-[44px] min-w-[44px] px-3 rounded-[12px] bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[13px] font-semibold text-[#1F1F1F] inline-flex items-center justify-center cursor-pointer"
                            aria-label={`Editar ${st?.name}`}
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                        )}
                        {canDeleteStudents && (
                          <button
                            type="button"
                            onClick={() => setStudentToDelete({ id: st.id, name: st.name })}
                            className="min-h-[44px] min-w-[44px] rounded-[12px] bg-[#FDECEB] hover:bg-[#FDECEB]/80 text-[#C94237] inline-flex items-center justify-center cursor-pointer"
                            aria-label={`Apagar ${st?.name}`}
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
                      <th className="text-left whitespace-nowrap">Aluno</th>
                      <th className="text-left whitespace-nowrap hidden xl:table-cell">Género</th>
                      <th className="text-left whitespace-nowrap hidden 2xl:table-cell">Albinismo</th>
                      <th className="text-left whitespace-nowrap">Escola</th>
                      <th className="text-left whitespace-nowrap">Classe e Turma</th>
                      <th className="text-left whitespace-nowrap hidden 2xl:table-cell">Encarregado</th>
                      <th className="text-left whitespace-nowrap">Documentação</th>
                      <th className="text-center whitespace-nowrap">Nota</th>
                      <th className="text-center whitespace-nowrap hidden xl:table-cell">Presença</th>
                      <th className="text-right whitespace-nowrap">Acção</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedStudents.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="py-12 text-center text-[#6E6E73]">
                          Nenhum aluno registado encontrado para os filtros actuais.
                        </td>
                      </tr>
                    ) : (
                      paginatedStudents.map((st) => {
                        const isSelected = st.id === activeStudent?.id;
                        const isAlbino = Boolean(st.albinismo || st.registrationData?.albinismo);
                        return (
                          <tr
                            key={st.id}
                            onClick={() => setSelectedStudentId(st.id)}
                            className={`cursor-pointer ${
                              isSelected ? '!bg-[#E05A4F]/[0.05]' : ''
                            }`}
                          >
                            <td className="font-semibold text-[#232529]">
                              <div className="flex items-center gap-2 min-w-0">
                                <UsersIcon className={`w-4 h-4 shrink-0 ${isSelected ? 'text-[#E05A4F]' : 'text-[#6E6E73]'}`} />
                                <div className="min-w-0">
                                  <span className="block truncate max-w-[200px]" title={st.name}>{st.name}</span>
                                  <span className="xl:hidden text-[11px] font-normal text-[#6E6E73]">
                                    {st.gender === 'F' ? 'Feminino' : 'Masculino'}
                                  </span>
                                </div>
                              </div>
                            </td>
                            <td className="text-[#383B42] font-medium whitespace-nowrap hidden xl:table-cell">
                              {st.gender === 'F' ? 'Feminino' : 'Masculino'}
                            </td>
                            <td className="hidden 2xl:table-cell">
                              <span
                                className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                                  isAlbino
                                    ? 'bg-[#F3F5F8] text-[#E05A4F]'
                                    : 'bg-[#F3F5F8] text-[#6E6E73]'
                                }`}
                              >
                                {isAlbino ? 'Sim' : 'Não'}
                              </span>
                            </td>
                            <td className="text-[#232529] font-medium max-w-[210px] truncate" title={st.schoolName}>{st.schoolName}</td>
                            <td className="whitespace-nowrap">
                              <span className="block font-semibold text-[#232529]">{st.gradeClass}</span>
                              <span className="text-[11px] text-[#6E6E73]">{st.room} · {st.turma}</span>
                            </td>
                            <td className="text-[#383B42] max-w-[180px] truncate hidden 2xl:table-cell" title={st.guardianName}>{st.guardianName}</td>
                            <td>
                              {st.hasDocuments ? (
                                <span className="inline-flex items-center gap-1 text-[#232529] font-semibold bg-[#F3F5F8] px-2.5 py-1 rounded-full whitespace-nowrap">
                                  <CheckCircle className="w-3 h-3" />
                                  {st.documentType || 'Regularizado'}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[#E05A4F] font-semibold bg-[#F3F5F8] px-2.5 py-1 rounded-full whitespace-nowrap">
                                  <AlertCircle className="w-3 h-3" />
                                  {st.documentType || 'Pendente'}
                                </span>
                              )}
                            </td>
                            <td className="text-center font-semibold text-[#232529] tabular-nums whitespace-nowrap">
                              {Number.isFinite(Number(st.performanceScore))
                                ? Number(st.performanceScore).toFixed(1)
                                : '0.0'}
                            </td>
                            <td className="text-center font-medium text-[#383B42] tabular-nums whitespace-nowrap hidden xl:table-cell">
                              {Number.isFinite(Number(st.presenceRate))
                                ? Number(st.presenceRate)
                                : 0}%
                            </td>
                            <td className="text-right">
                              <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setBoletimStudent(getRegistrationDataFromAdminStudent(st));
                                  }}
                                  className="px-3 py-1.5 bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] rounded-full font-semibold text-[11px] cursor-pointer transition-colors flex items-center gap-1"
                                  title="Gerar Boletim Oficial de Matrícula"
                                >
                                  <FileCheck className="w-3 h-3 text-[#6E6E73]" />
                                  <span className="hidden sm:inline">Boletim</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedStudentId(st.id);
                                    setIsDetailModalOpen(true);
                                  }}
                                  className="px-3 py-1.5 bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] rounded-full font-semibold text-[11px] cursor-pointer transition-colors"
                                >
                                  Ficha
                                </button>
                                {canManageStudents && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedStudentId(st.id);
                                      setEditingStudent(getRegistrationDataFromAdminStudent(st));
                                      setIsRegisterModalOpen(true);
                                    }}
                                    className="px-3 py-1.5 bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] rounded-full font-semibold text-[11px] cursor-pointer transition-colors flex items-center gap-1"
                                    title="Editar matrícula deste aluno"
                                  >
                                    <Pencil className="w-3 h-3 text-[#6E6E73]" />
                                    <span>Editar</span>
                                  </button>
                                )}
                                {canDeleteStudents && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setStudentToDelete({ id: st.id, name: st.name });
                                    }}
                                    className="px-3 py-1.5 bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#E05A4F] rounded-full font-semibold text-[11px] cursor-pointer transition-colors flex items-center gap-1"
                                    title="Apagar registo deste aluno"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    <span className="hidden sm:inline">Apagar</span>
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
              <div className="px-4 pb-4">
                <PaginationControls
                  currentPage={currentPage}
                  totalItems={filteredStudents.length}
                  pageSize={PAGE_SIZE}
                  onPageChange={setCurrentPage}
                  itemLabel="alunos"
                />
              </div>
            </div>
          </>
        )}
      </div>

      {/* Mobile NativeBottomSheet Filters */}
      <NativeBottomSheet
        isOpen={isMobileFilterSheetOpen}
        onClose={() => setIsMobileFilterSheetOpen(false)}
        title="Filtros e Listas de Alunos"
        subtitle="Selecione a escola ou exporte listas por turma"
        footer={
          <div className="flex items-center gap-2 w-full">
            <button
              type="button"
              onClick={() => {
                setSchoolFilter('all');
                setDocFilter('all');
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
              <option value="all">Todas as Escolas</option>
              {availableSchools.map((school) => (
                <option key={school} value={school}>
                  {school}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => {
              setIsMobileFilterSheetOpen(false);
              setIsTurmaPdfModalOpen(true);
            }}
            className="w-full min-h-[48px] rounded-[12px] bg-[#F3F5F8] text-[#1F1F1F] text-[14px] font-semibold flex items-center justify-center gap-2"
          >
            <FileDown className="w-4 h-4 text-[#E05A4F]" />
            <span>Listas PDF A-Z por Turma</span>
          </button>
        </div>
      </NativeBottomSheet>

      {/* Modal de Confirmação para Apagar 1 Aluno */}
      <ConfirmDestructiveAction
        isOpen={Boolean(studentToDelete)}
        onClose={() => setStudentToDelete(null)}
        onConfirm={handleConfirmDeleteStudent}
        title="Apagar Registo do Aluno"
        description={
          studentToDelete
            ? `Tem a certeza de que deseja apagar o registo de ${studentToDelete.name}? Esta acção remove o registo do sistema e actualiza as estatísticas da escola.`
            : ''
        }
        confirmLabel="Sim, Apagar"
      />

      {/* Modal de Confirmação para Apagar Todos os Alunos */}
      <ConfirmDestructiveAction
        isOpen={isConfirmClearAllOpen}
        onClose={() => setIsConfirmClearAllOpen(false)}
        onConfirm={handleConfirmClearAllStudents}
        title="Apagar Todos os Alunos"
        description={`Tem a certeza de que deseja apagar todos os ${students.length} alunos registados? As contagens de alunos nas escolas ficarão a zero.`}
        confirmLabel="Sim, Apagar Todos"
      />

      {/* Student Analytical Matrix Modal */}
      {isMatrixModalOpen && (
        <Suspense fallback={<ModalLoadingSkeleton label="A preparar matriz de alunos..." />}>
          <StudentAnalyticalMatrixModal
            isOpen={isMatrixModalOpen}
            onClose={() => setIsMatrixModalOpen(false)}
            students={consolidatedStudentsForMatrix}
          />
        </Suspense>
      )}

      {/* Student Detail Modal (Consulta, Edição e Exclusão para o Administrador) */}
      {isDetailModalOpen && (
        <Suspense fallback={<ModalLoadingSkeleton label="A abrir ficha do aluno..." />}>
          <StudentDetailModal
            isOpen={isDetailModalOpen}
            onClose={() => setIsDetailModalOpen(false)}
            student={activeStudent ? getRegistrationDataFromAdminStudent(activeStudent) : null}
            onEdit={(st) => {
              setIsDetailModalOpen(false);
              setEditingStudent(st);
              setIsRegisterModalOpen(true);
            }}
            onDelete={(st) => {
              deleteStudent(st.id, st.nomeCompleto || st.name);
              setDetailedStudents(getStoredStudents());
            }}
          />
        </Suspense>
      )}

      {/* Standalone Boletim de Matrícula Modal */}
      {boletimStudent && (
        <Suspense fallback={<ModalLoadingSkeleton label="A preparar boletim de matrícula..." />}>
          <BoletimMatriculaModal
            isOpen={Boolean(boletimStudent)}
            onClose={() => setBoletimStudent(null)}
            student={boletimStudent}
          />
        </Suspense>
      )}

      {/* Turma Student List PDF Modal (A-Z) */}
      {isTurmaPdfModalOpen && (
        <Suspense fallback={<ModalLoadingSkeleton label="A preparar lista de turma em PDF..." />}>
          <TurmaStudentListPdfModal
            isOpen={isTurmaPdfModalOpen}
            onClose={() => setIsTurmaPdfModalOpen(false)}
            initialClass="ALL"
            initialTurma="ALL"
            schoolName={schoolFilter === 'all' ? 'ALL' : schoolFilter}
            schools={schools}
            students={students}
            initialDocFilter={docFilter as 'all' | 'with-docs' | 'without-docs' | 'albino'}
            initialSearchTerm={searchTerm}
            allowAllScope={true}
          />
        </Suspense>
      )}

      {/* Modal de Matrícula / Edição de Aluno */}
      {isRegisterModalOpen && (
        <Suspense fallback={<ModalLoadingSkeleton label="A abrir formulário de matrícula..." />}>
          <StudentRegistrationModal
            isOpen={isRegisterModalOpen}
            onClose={() => {
              setIsRegisterModalOpen(false);
              setEditingStudent(null);
            }}
            initialData={editingStudent}
            schools={schools}
            schoolName={
              editingStudent?.escola ||
              (schoolFilter !== 'all' ? schoolFilter : schools[0]?.name || '')
            }
            schoolId={
              editingStudent?.schoolId ||
              (schoolFilter !== 'all'
                ? resolveCanonicalSchool(schools, { schoolName: schoolFilter })?.id
                : schools[0]?.id)
            }
            lockSchool={false}
            onSuccess={async (studentData) => {
              setDetailedStudents((prev) => [
                studentData,
                ...prev.filter((s) => s.id !== studentData.id),
              ]);
              const matchedSchool = resolveCanonicalSchool(schools, {
                schoolId: studentData.schoolId,
                schoolName: studentData.escola,
              });
              const resolvedSchoolName =
                matchedSchool?.name || studentData.escola || schools[0]?.name || 'Unidade Escolar';
              const resolvedSchoolId =
                matchedSchool?.id || studentData.schoolId || schools[0]?.id;
              const existingAdmin = students.find((s) => s.id === studentData.id);

              if (onAddStudentGlobal) {
                const hasDocs =
                  studentData.possuiDocumento ??
                  studentData.hasDocuments ??
                  (studentData.tipoDocumento ? studentData.tipoDocumento !== 'sem Documento' : true);
                const adminFormatted: AdminStudent = {
                  id: studentData.id,
                  name: studentData.nomeCompleto || studentData.name,
                  gender: studentData.genero === 'M' ? 'M' : 'F',
                  gradeClass: studentData.classeEtapaModulo || studentData.classe || '1ª Classe',
                  room: studentData.sala || 'Sala 1',
                  turma: studentData.turma || 'Turma A',
                  guardianName: studentData.encarregado || '—',
                  location: studentData.endereco || 'Quêssua, Malanje',
                  presenceRate: existingAdmin?.presenceRate ?? 97.0,
                  hasDocuments: hasDocs,
                  documentType: studentData.tipoDocumento || (hasDocs ? 'BI' : 'sem Documento'),
                  numeroDocumento: studentData.numeroDocumento,
                  dataNascimento: studentData.dataNascimento,
                  idade: studentData.idade,
                  albinismo: Boolean(studentData.albinismo),
                  condicaoMatricula: studentData.condicaoMatricula,
                  foto: studentData.foto,
                  anexoDocumentoNome: studentData.anexoDocumentoNome,
                  performanceScore: existingAdmin?.performanceScore ?? 0,
                  schoolName: resolvedSchoolName,
                  schoolId: resolvedSchoolId,
                  schoolType: studentData.naturezaEscola || 'Pública',
                  registrationData: {
                    ...studentData,
                    escola: resolvedSchoolName,
                    schoolId: resolvedSchoolId,
                  },
                };
                const saveOutcome = await onAddStudentGlobal(adminFormatted);
                if (saveOutcome && typeof saveOutcome === 'object' && saveOutcome.ok === false) {
                  return saveOutcome;
                }
              }
              if (schoolFilter !== 'all' && schoolFilter !== resolvedSchoolName) {
                setSchoolFilter(resolvedSchoolName);
              }
              setSelectedStudentId(studentData.id);
              setEditingStudent(null);
              return { ok: true };
            }}
          />
        </Suspense>
      )}
    </div>
  );
});
