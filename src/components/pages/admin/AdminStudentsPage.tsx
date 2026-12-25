import React, { useState, useMemo, useEffect } from 'react';
import {
  Search,
  Plus,
  Users as UsersIcon,
  UserCheck,
  School,
  CheckCircle,
  AlertCircle,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  Edit3,
  Download,
  GraduationCap,
  FileCheck,
  FileDown,
  Trash2,
  Clock
} from 'lucide-react';
import { Hero } from '../../Hero';
import { PaginationControls } from '../../PaginationControls';
import type { AdminStudent, AdminSchool, StudentRegistrationData } from '../../../types';
import { StudentAnalyticalMatrixModal } from '../../modals/StudentAnalyticalMatrixModal';
import { StudentDetailModal } from '../../modals/StudentDetailModal';
import { StudentRegistrationModal } from '../../modals/StudentRegistrationModal';
import { BoletimMatriculaModal } from '../../modals/BoletimMatriculaModal';
import { TurmaStudentListPdfModal } from '../../modals/TurmaStudentListPdfModal';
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

interface AdminStudentsPageProps {
  onOpenGetStarted: () => void;
  students: AdminStudent[];
  schools: AdminSchool[];
  onOpenRegisterModal?: () => void;
  onAddStudentGlobal?: (student: AdminStudent) => void;
  isLoggedIn?: boolean;
}

export const AdminStudentsPage: React.FC<AdminStudentsPageProps> = ({
  onOpenGetStarted,
  students,
  schools,
  onOpenRegisterModal,
  onAddStudentGlobal,
  isLoggedIn,
}) => {
  const [activeViewTab, setActiveViewTab] = useState<'alunos' | 'quotas'>('alunos');
  const [searchTerm, setSearchTerm] = useState('');
  const [schoolQuotaSearch, setSchoolQuotaSearch] = useState('');
  const [quotaPage, setQuotaPage] = useState(1);
  const QUOTA_PAGE_SIZE = 15;
  const [docFilter, setDocFilter] = useState('all');
  const [schoolFilter, setSchoolFilter] = useState('all');
  const [selectedStudentId, setSelectedStudentId] = useState<string>(students[0]?.id || '');
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 25;

  // Modals state (Matrícula, Consulta, Matriz Analítica & Exclusão)
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);
  const [isMatrixModalOpen, setIsMatrixModalOpen] = useState(false);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [isTurmaPdfModalOpen, setIsTurmaPdfModalOpen] = useState(false);
  const [boletimStudent, setBoletimStudent] = useState<StudentRegistrationData | null>(null);
  const [studentToDelete, setStudentToDelete] = useState<{ id: string; name: string } | null>(null);
  const [isConfirmClearAllOpen, setIsConfirmClearAllOpen] = useState(false);

  // Stored detailed students
  const [detailedStudents, setDetailedStudents] = useState<StudentRegistrationData[]>(() => {
    return getStoredStudents();
  });

  useEffect(() => {
    const refresh = () => {
      setDetailedStudents(getStoredStudents());
    };
    window.addEventListener('sigre-data-synced', refresh);
    return () => window.removeEventListener('sigre-data-synced', refresh);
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

  // Compute student quota reconciliation & gender summary per school (preloaded arrays avoid N x localStorage JSON.parse)
  const schoolStudentQuotaList = useMemo(() => {
    const preloaded = { allSchools: schools, storedDetailed: detailedStudents };
    return schools.map((sc) => ({
      school: sc,
      quota: getSchoolStudentQuotaStatus(sc, students, preloaded),
    }));
  }, [schools, detailedStudents, students]);

  const filteredSchoolStudentQuotaList = useMemo(() => {
    const term = schoolQuotaSearch.trim().toLowerCase();
    if (!term) return schoolStudentQuotaList;
    return schoolStudentQuotaList.filter(({ school }) => {
      const searchKey = `${school.name} ${school.category || ''} ${school.natureza || 'Pública'}`.toLowerCase();
      return searchKey.includes(term);
    });
  }, [schoolStudentQuotaList, schoolQuotaSearch]);

  useEffect(() => {
    setQuotaPage(1);
  }, [schoolQuotaSearch]);

  const paginatedSchoolQuotaList = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filteredSchoolStudentQuotaList.length / QUOTA_PAGE_SIZE));
    const safePage = Math.min(quotaPage, totalPages);
    const start = (safePage - 1) * QUOTA_PAGE_SIZE;
    return filteredSchoolStudentQuotaList.slice(start, start + QUOTA_PAGE_SIZE);
  }, [filteredSchoolStudentQuotaList, quotaPage]);

  const totalDeclaredStudentsAllSchools = useMemo(
    () => schoolStudentQuotaList.reduce((acc, item) => acc + item.quota.declaredTotal, 0),
    [schoolStudentQuotaList]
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
    const termLow = searchTerm.toLowerCase();
    return students.filter((student) => {
      const effectiveSchoolName = student.registrationData?.escola || student.schoolName || '';
      const matchesSearch =
        !termLow ||
        student.name.toLowerCase().includes(termLow) ||
        student.guardianName.toLowerCase().includes(termLow) ||
        effectiveSchoolName.toLowerCase().includes(termLow) ||
        student.location.toLowerCase().includes(termLow) ||
        student.gradeClass.toLowerCase().includes(termLow);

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
  }, [students, schools, searchTerm, schoolFilter, docFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, schoolFilter, docFilter]);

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
    return computeRealAttendanceRate(studentsInSchoolScope).toFixed(1);
  }, [studentsInSchoolScope]);

  return (
    <div id="admin-students-page" className="w-full min-h-screen bg-[#F2F2F7] text-[#232529]">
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
          <div className="inline-flex items-center gap-1 p-1.5 bg-[#F2F2F7]/85 rounded-full">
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

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              id="admin-btn-matricular-aluno-topo"
              onClick={() => {
                if (onOpenRegisterModal) {
                  onOpenRegisterModal();
                } else {
                  setIsRegisterModalOpen(true);
                }
              }}
              className="bg-[#f75142] hover:bg-[#f75142] text-white px-5 py-2.5 rounded-full text-xs font-semibold shadow-[var(--shadow-soft-cta)] transition-all whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Matricular Aluno</span>
            </button>
          </div>
        </div>

        {/* Bento Row 1 (8/4): 2x3 KPI Grid | Distribuição por Género */}
        <section className="mb-6 grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-3 gap-3.5">
            {[
              { label: 'Total Alunos', value: totalRegisteredStudentsAllSchools, tone: 'text-[#232529]' },
              { label: 'Feminino', value: totalFemaleAllSchools, tone: 'text-[#232529]' },
              { label: 'Masculino', value: totalMaleAllSchools, tone: 'text-[#232529]' },
              { label: 'Albinismo', value: totalAlbinoAllSchools, tone: totalAlbinoAllSchools > 0 ? 'text-[#232529]' : 'text-[#6E6E73]' },
              { label: 'Quota Declarada', value: totalDeclaredStudentsAllSchools, tone: 'text-[#232529]' },
              { label: 'Pendentes', value: totalPendingStudentsAllSchools, tone: totalPendingStudentsAllSchools > 0 ? 'text-[#f75142]' : 'text-[#6E6E73]' },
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
                { label: 'Feminino', value: totalFemaleAllSchools, count: totalFemaleAllSchools, color: '#f75142' },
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
                  Quotas de Alunos por Unidade Escolar ({filteredSchoolStudentQuotaList.length})
                </h3>
                <p className="text-xs text-[#6E6E73] mt-0.5">
                  Reconciliação entre alunos registados na plataforma e quota declarada por escola.
                </p>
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
              <div className="overflow-x-auto px-2 sm:px-3 pb-3">
                <table className="soft-table w-full min-w-[780px] border-collapse text-xs">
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
                                    ? 'bg-[#f75142] text-white shadow-[0_6px_16px_-8px_rgba(247,81,66,0.55)]'
                                    : 'bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529]'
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
            {/* Barra de filtros e pesquisa suave */}
            <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 mb-6 bg-white p-4 rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04]">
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
                  className="w-full sm:w-auto flex items-center justify-center gap-2 bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] text-xs font-semibold px-4 py-2.5 rounded-full transition-colors cursor-pointer whitespace-nowrap"
                  title="Descarregar lista de alunos por turma em PDF"
                >
                  <FileDown className="w-4 h-4 text-[#f75142] shrink-0" />
                  <span>Listas PDF A-Z</span>
                </button>
              </div>
            </div>

            {activeStudent && (
              <div className="mb-5 bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-[#F2F2F7] text-[#f75142] flex items-center justify-center shrink-0">
                    <UserCheck className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-[#232529] truncate">
                      {activeStudent.name}
                    </h3>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-[#6E6E73] min-w-0">
                      <span>{activeStudent.gradeClass}</span>
                        <span>{activeStudent.turma}</span>
                        <span className="truncate">{activeStudent.schoolName}</span>
                        <span>{activeStudent.hasDocuments ? 'Com Docs' : 'Sem Docs'}</span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setIsDetailModalOpen(true)}
                    className="bg-[#f75142] hover:bg-[#f75142] text-white px-4 py-2 rounded-full text-xs font-semibold shadow-[var(--shadow-soft-cta)] flex items-center gap-1.5 cursor-pointer transition-all"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Ficha Oficial</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStudentToDelete({ id: activeStudent.id, name: activeStudent.name })}
                    className="bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#f75142] px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                    title="Apagar registo deste aluno"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Apagar</span>
                  </button>
                </div>
              </div>
            )}

            {/* Tabela completa de alunos */}
            <div className="soft-table-wrap overflow-hidden">
              <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                <h4 className="text-sm font-bold text-[#232529]">
                  Registos de Alunos da Rede Municipal ({filteredStudents.length})
                </h4>
                {students.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsConfirmClearAllOpen(true)}
                    className="px-4 py-2 bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#f75142] rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                    title="Apagar todos os registos de alunos"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Apagar Todos os Alunos</span>
                  </button>
                )}
              </div>

              <div className="overflow-x-auto px-2 sm:px-3 pb-3">
                <table className="soft-table w-full min-w-[1180px] text-left text-xs">
                  <thead>
                    <tr>
                      <th className="text-left">Aluno</th>
                      <th className="text-left">Género</th>
                      <th className="text-left">Albinismo</th>
                      <th className="text-left min-w-[200px]">Escola</th>
                      <th className="text-left">Classe</th>
                      <th className="text-left">Sala e Turma</th>
                      <th className="text-left">Encarregado</th>
                      <th className="text-left">Documentação</th>
                      <th className="text-center">Nota</th>
                      <th className="text-center">Presença</th>
                      <th className="text-right">Acção</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedStudents.length === 0 ? (
                      <tr>
                        <td colSpan={11} className="py-12 text-center text-[#6E6E73]">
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
                              isSelected ? '!bg-[#f75142]/[0.05]' : ''
                            }`}
                          >
                            <td className="font-semibold text-[#232529]">
                              <div className="flex items-center gap-2">
                                <UsersIcon className={`w-4 h-4 shrink-0 ${isSelected ? 'text-[#f75142]' : 'text-[#6E6E73]'}`} />
                                <span>{st.name}</span>
                              </div>
                            </td>
                            <td className="text-[#383B42] font-medium whitespace-nowrap">
                              {st.gender === 'F' ? 'Feminino' : 'Masculino'}
                            </td>
                            <td>
                              <span
                                className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                                  isAlbino
                                    ? 'bg-[#F2F2F7] text-[#f75142]'
                                    : 'bg-[#F2F2F7] text-[#6E6E73]'
                                }`}
                              >
                                {isAlbino ? 'Sim' : 'Não'}
                              </span>
                            </td>
                            <td className="text-[#232529] font-medium min-w-[200px]">{st.schoolName}</td>
                            <td className="font-semibold text-[#232529] whitespace-nowrap">{st.gradeClass}</td>
                            <td className="text-[#383B42] whitespace-nowrap">
                              <span className="block">{st.room}</span>
                              <span className="text-[11px] text-[#6E6E73]">{st.turma}</span>
                            </td>
                            <td className="text-[#383B42] max-w-xs truncate">{st.guardianName}</td>
                            <td>
                              {st.hasDocuments ? (
                                <span className="inline-flex items-center gap-1 text-[#232529] font-semibold bg-[#F2F2F7] px-2.5 py-1 rounded-full whitespace-nowrap">
                                  <CheckCircle className="w-3 h-3" />
                                  {st.documentType || 'Regularizado'}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[#f75142] font-semibold bg-[#F2F2F7] px-2.5 py-1 rounded-full whitespace-nowrap">
                                  <AlertCircle className="w-3 h-3" />
                                  {st.documentType || 'Pendente'}
                                </span>
                              )}
                            </td>
                            <td className="text-center font-semibold text-[#232529] tabular-nums">
                              {st.performanceScore.toFixed(1)}
                            </td>
                            <td className="text-center font-medium text-[#383B42] tabular-nums">
                              {st.presenceRate}%
                            </td>
                            <td className="text-right">
                              <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setBoletimStudent(getRegistrationDataFromAdminStudent(st));
                                  }}
                                  className="px-3 py-1.5 bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] rounded-full font-semibold text-[11px] cursor-pointer transition-colors flex items-center gap-1"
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
                                  className="px-3 py-1.5 bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] rounded-full font-semibold text-[11px] cursor-pointer transition-colors"
                                >
                                  Ficha
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setStudentToDelete({ id: st.id, name: st.name });
                                  }}
                                  className="px-3 py-1.5 bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#f75142] rounded-full font-semibold text-[11px] cursor-pointer transition-colors flex items-center gap-1"
                                  title="Apagar registo deste aluno"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span className="hidden sm:inline">Apagar</span>
                                </button>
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

      {/* Modal de Confirmação para Apagar 1 Aluno */}
      {studentToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#232529]/45 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-white w-full max-w-md rounded-[28px] shadow-[0_24px_60px_-20px_rgba(35,37,41,0.32)] ring-1 ring-[#232529]/[0.05] p-6 space-y-4 text-left">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-full bg-[#F2F2F7] text-[#f75142] flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#232529]">Apagar Registo do Aluno</h3>
                <p className="text-xs text-[#6E6E73]">Esta acção remove o registo do sistema e actualiza as estatísticas da escola.</p>
              </div>
            </div>
            <p className="text-xs text-[#383B42] leading-relaxed bg-[#F2F2F7] p-4 rounded-[18px]">
              Tem a certeza de que deseja apagar o registo de <strong className="text-[#232529]">{studentToDelete.name}</strong>?
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setStudentToDelete(null)}
                className="px-4 py-2.5 bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] rounded-full text-xs font-semibold cursor-pointer transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteStudent}
                className="px-5 py-2.5 bg-[#f75142] hover:bg-[#f75142] text-white rounded-full text-xs font-semibold shadow-[var(--shadow-soft-cta)] cursor-pointer transition-all flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Sim, Apagar</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Confirmação para Apagar Todos os Alunos */}
      {isConfirmClearAllOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#232529]/45 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-white w-full max-w-md rounded-[28px] shadow-[0_24px_60px_-20px_rgba(35,37,41,0.32)] ring-1 ring-[#232529]/[0.05] p-6 space-y-4 text-left">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-full bg-[#F2F2F7] text-[#f75142] flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#232529]">Apagar Todos os Alunos</h3>
                <p className="text-xs text-[#6E6E73]">Remove todos os registos de alunos do sistema.</p>
              </div>
            </div>
            <p className="text-xs text-[#383B42] leading-relaxed bg-[#F2F2F7] p-4 rounded-[18px]">
              Tem a certeza de que deseja apagar <strong>todos os {students.length} alunos registados</strong>? As contagens de alunos nas escolas ficarão a zero.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsConfirmClearAllOpen(false)}
                className="px-4 py-2.5 bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] rounded-full text-xs font-semibold cursor-pointer transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmClearAllStudents}
                className="px-5 py-2.5 bg-[#f75142] hover:bg-[#f75142] text-white rounded-full text-xs font-semibold shadow-[var(--shadow-soft-cta)] cursor-pointer transition-all flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Sim, Apagar Todos</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Student Analytical Matrix Modal */}
      <StudentAnalyticalMatrixModal
        isOpen={isMatrixModalOpen}
        onClose={() => setIsMatrixModalOpen(false)}
        students={consolidatedStudentsForMatrix}
      />

      {/* Student Detail Modal (Somente Consulta e Apagar para o Director Municipal) */}
      <StudentDetailModal
        isOpen={isDetailModalOpen}
        onClose={() => setIsDetailModalOpen(false)}
        student={activeStudent ? getRegistrationDataFromAdminStudent(activeStudent) : null}
        onDelete={(st) => {
          deleteStudent(st.id, st.nomeCompleto || st.name);
          setDetailedStudents(getStoredStudents());
        }}
      />

      {/* Standalone Boletim de Matrícula Modal */}
      {boletimStudent && (
        <BoletimMatriculaModal
          isOpen={Boolean(boletimStudent)}
          onClose={() => setBoletimStudent(null)}
          student={boletimStudent}
        />
      )}

      {/* Turma Student List PDF Modal (A-Z) */}
      <TurmaStudentListPdfModal
        isOpen={isTurmaPdfModalOpen}
        onClose={() => setIsTurmaPdfModalOpen(false)}
        initialClass="4ª Classe"
        initialTurma="Turma A"
        schoolName={activeStudent?.schoolName || schools[0]?.name || 'Unidade Escolar Municipal'}
      />

      {/* Modal de Matrícula de Aluno (acessível diretamente na sessão do Administrador/DME com escolha livre da escola) */}
      <StudentRegistrationModal
        isOpen={isRegisterModalOpen}
        onClose={() => setIsRegisterModalOpen(false)}
        schools={schools}
        schoolName={schoolFilter !== 'all' ? schoolFilter : schools[0]?.name || ''}
        schoolId={
          schoolFilter !== 'all'
            ? resolveCanonicalSchool(schools, { schoolName: schoolFilter })?.id
            : schools[0]?.id
        }
        lockSchool={false}
        onSuccess={(studentData) => {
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
              guardianName: studentData.encarregado || 'Não informado',
              location: studentData.endereco || 'Quêssua, Malanje',
              presenceRate: 97.0,
              hasDocuments: hasDocs,
              documentType: studentData.tipoDocumento || (hasDocs ? 'BI' : 'sem Documento'),
              numeroDocumento: studentData.numeroDocumento,
              dataNascimento: studentData.dataNascimento,
              idade: studentData.idade,
              albinismo: Boolean(studentData.albinismo),
              condicaoMatricula: studentData.condicaoMatricula,
              foto: studentData.foto,
              anexoDocumentoNome: studentData.anexoDocumentoNome,
              performanceScore: 0,
              schoolName: resolvedSchoolName,
              schoolId: resolvedSchoolId,
              schoolType: studentData.naturezaEscola || 'Pública',
              registrationData: {
                ...studentData,
                escola: resolvedSchoolName,
                schoolId: resolvedSchoolId,
              },
            };
            onAddStudentGlobal(adminFormatted);
          }
          if (schoolFilter !== 'all' && schoolFilter !== resolvedSchoolName) {
            setSchoolFilter(resolvedSchoolName);
          }
          setSelectedStudentId(studentData.id);
        }}
      />
    </div>
  );
};
