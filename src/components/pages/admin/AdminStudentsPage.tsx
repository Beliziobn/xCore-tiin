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
  setActiveDirectorSchoolId,
} from '../../../utils/studentStorage';
import { doesStudentBelongToSchool, resolveCanonicalSchool } from '../../../utils/schoolMatcher';
import { countRealStudentDocuments, computeRealAttendanceRate } from '../../../utils/networkCounts';

interface AdminStudentsPageProps {
  onOpenGetStarted: () => void;
  students: AdminStudent[];
  schools: AdminSchool[];
  onOpenRegisterModal?: () => void;
  onAddStudentGlobal?: (student: AdminStudent) => void;
  onSwitchToDirectorStudents?: (schoolId?: string, schoolName?: string) => void;
  isLoggedIn?: boolean;
}

export const AdminStudentsPage: React.FC<AdminStudentsPageProps> = ({
  onOpenGetStarted,
  students,
  schools,
  onOpenRegisterModal,
  onAddStudentGlobal,
  onSwitchToDirectorStudents,
  isLoggedIn,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [schoolQuotaSearch, setSchoolQuotaSearch] = useState('');
  const [docFilter, setDocFilter] = useState('all');
  const [schoolFilter, setSchoolFilter] = useState('all');
  const [selectedStudentId, setSelectedStudentId] = useState<string>(students[0]?.id || '');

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

  // Compute student quota reconciliation & gender summary per school (Total, Feminino, Masculino, Declarados, Pendentes)
  const schoolStudentQuotaList = useMemo(() => {
    return schools.map((sc) => ({
      school: sc,
      quota: getSchoolStudentQuotaStatus(sc, students),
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

  const totalDeclaredStudentsAllSchools = useMemo(
    () => schoolStudentQuotaList.reduce((acc, item) => acc + item.quota.declaredTotal, 0),
    [schoolStudentQuotaList]
  );
  const totalRegisteredStudentsAllSchools = useMemo(
    () => schoolStudentQuotaList.reduce((acc, item) => acc + item.quota.registeredCount, 0),
    [schoolStudentQuotaList]
  );
  const totalFemaleAllSchools = useMemo(
    () => schoolStudentQuotaList.reduce((acc, item) => acc + item.quota.registeredFemaleCount, 0),
    [schoolStudentQuotaList]
  );
  const totalMaleAllSchools = useMemo(
    () => schoolStudentQuotaList.reduce((acc, item) => acc + item.quota.registeredMaleCount, 0),
    [schoolStudentQuotaList]
  );
  const totalPendingStudentsAllSchools = useMemo(
    () => schoolStudentQuotaList.reduce((acc, item) => acc + item.quota.pendingCount, 0),
    [schoolStudentQuotaList]
  );
  const totalAlbinoAllSchools = useMemo(
    () => schoolStudentQuotaList.reduce((acc, item) => acc + item.quota.registeredAlbinoCount, 0),
    [schoolStudentQuotaList]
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

  const availableSchools = Array.from(new Set(schools.map((s) => s.name)));

  const getRegistrationDataFromAdminStudent = (st: AdminStudent): StudentRegistrationData => {
    if (st.registrationData) return st.registrationData;
    const normDoc = (st.numeroDocumento || '').replace(/[\s./-]+/g, '').trim().toUpperCase();
    const matchingDetailed = detailedStudents.find(
      (d) =>
        d.id === st.id ||
        (normDoc &&
          normDoc !== 'SEMDOCUMENTO' &&
          d.numeroDocumento &&
          d.numeroDocumento.replace(/[\s./-]+/g, '').trim().toUpperCase() === normDoc)
    );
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
      telefone: '+244 923 000 000',
      endereco: st.location || 'Quêssua, Malanje',
      provincia: 'Malanje',
      municipio: 'Quêssua',
    };
  };

  const consolidatedStudentsForMatrix = useMemo(() => {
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
  }, [detailedStudents, students]);

  // Filtered students list
  const filteredStudents = useMemo(() => {
    const selectedSchoolObj =
      schoolFilter !== 'all' ? schools.find((s) => s.name === schoolFilter) : undefined;
    return students.filter((student) => {
      const effectiveSchoolName = student.registrationData?.escola || student.schoolName || '';
      const matchesSearch =
        student.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        student.guardianName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        effectiveSchoolName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        student.location.toLowerCase().includes(searchTerm.toLowerCase()) ||
        student.gradeClass.toLowerCase().includes(searchTerm.toLowerCase());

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
    <div id="admin-students-page" className="w-full min-h-screen bg-white text-[#1D1D1F]">
      {/* Hero Header: "Meus alunos" */}
      <Hero
        onOpenGetStarted={onOpenGetStarted}
        isLoggedIn={isLoggedIn}
        customTitle="Meus alunos"
        customSubtitle=""
      />

      <div className="max-w-[1180px] mx-auto px-4 sm:px-8 pt-5 pb-24 sm:py-10">
        {/* Barra institucional com acesso direto à Matrícula de Alunos e Painel do Director */}
        <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4 px-4 py-3 border border-[#E5E5EA] rounded-[10px] text-[13px] text-[#6E6E73] mb-6 sm:mb-8 bg-white">
          <span className="text-[#1D1D1F] font-semibold">
            Direcção Municipal da Educação
          </span>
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
              className="bg-[#f75142] hover:bg-[#e04436] text-white px-4 py-1.5 rounded-[8px] text-[13px] font-bold transition-colors whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>Matricular Aluno</span>
            </button>
            {onSwitchToDirectorStudents && (
              <button
                type="button"
                onClick={() => onSwitchToDirectorStudents()}
                className="text-[#1D1D1F] border border-[#E5E5EA] hover:bg-[#F5F5F7] px-3.5 py-1.5 rounded-[8px] text-[13px] font-medium transition-colors whitespace-nowrap cursor-pointer"
              >
                Painel do Director
              </button>
            )}
          </div>
        </div>

        {/* Cabeçalho e KPIs limpos sem caixas coloridas (SigreAlunosMinimal) */}
        <div className="mb-10">
          <div className="flex flex-wrap items-end justify-between gap-6 mb-7">
            <div>
              <h1 className="text-[26px] font-semibold tracking-[-0.02em] text-[#002133] leading-tight">
                Quantidades de Alunos por Escola — 2026/2027
              </h1>
            </div>
            <input
              id="q"
              type="search"
              value={schoolQuotaSearch}
              onChange={(e) => setSchoolQuotaSearch(e.target.value)}
              placeholder="Pesquisar escola..."
              aria-label="Pesquisar escola"
              className="w-full sm:w-[280px] px-3.5 py-2 border border-[#E5E5EA] focus:border-[#1D1D1F] rounded-[9px] text-[14px] text-[#1D1D1F] placeholder:text-[#86868B] outline-none bg-white transition-colors"
            />
          </div>

          <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 sm:gap-6 py-4 border-t border-b border-[#E5E5EA] mb-6">
            <div className="min-w-0">
              <div className="text-[11px] uppercase tracking-[0.04em] text-[#86868B] mb-1 truncate">
                Total Alunos
              </div>
              <div className="text-[20px] sm:text-[22px] font-semibold tabular-nums tracking-[-0.02em] text-[#1D1D1F]">
                {totalRegisteredStudentsAllSchools.toLocaleString('pt-AO')}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[11px] uppercase tracking-[0.04em] text-[#86868B] mb-1 truncate">
                Feminino
              </div>
              <div className="text-[20px] sm:text-[22px] font-semibold tabular-nums tracking-[-0.02em] text-[#6E6E73]">
                {totalFemaleAllSchools.toLocaleString('pt-AO')}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[11px] uppercase tracking-[0.04em] text-[#86868B] mb-1 truncate">
                Masculino
              </div>
              <div className="text-[20px] sm:text-[22px] font-semibold tabular-nums tracking-[-0.02em] text-[#6E6E73]">
                {totalMaleAllSchools.toLocaleString('pt-AO')}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[11px] uppercase tracking-[0.04em] text-[#86868B] mb-1 truncate">
                Albinismo
              </div>
              <div className="text-[20px] sm:text-[22px] font-semibold tabular-nums tracking-[-0.02em] text-[#1D1D1F]">
                {totalAlbinoAllSchools.toLocaleString('pt-AO')}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[11px] uppercase tracking-[0.04em] text-[#86868B] mb-1 truncate">
                Quota Declarada
              </div>
              <div className="text-[20px] sm:text-[22px] font-semibold tabular-nums tracking-[-0.02em] text-[#1D1D1F]">
                {totalDeclaredStudentsAllSchools.toLocaleString('pt-AO')}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[11px] uppercase tracking-[0.04em] text-[#86868B] mb-1 truncate">
                Pendentes
              </div>
              <div className="text-[20px] sm:text-[22px] font-semibold tabular-nums tracking-[-0.02em] text-[#1D1D1F]">
                {totalPendingStudentsAllSchools.toLocaleString('pt-AO')}
              </div>
            </div>
          </section>

          {/* Tabela minimalista (substitui os cartões redundantes) */}
          {filteredSchoolStudentQuotaList.length === 0 ? (
            <div className="py-10 text-center border-b border-[#E5E5EA] text-[14px] text-[#6E6E73]">
              Nenhuma unidade escolar encontrada para a pesquisa.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[14px]">
                <thead>
                  <tr>
                    <th className="text-left text-[11px] font-semibold uppercase tracking-[0.04em] text-[#86868B] py-3 px-3.5 border-b border-[#E5E5EA]">
                      Unidade Escolar
                    </th>
                    <th className="text-right text-[11px] font-semibold uppercase tracking-[0.04em] text-[#86868B] py-3 px-3.5 border-b border-[#E5E5EA] tabular-nums">
                      Alunos (F / M)
                    </th>
                    <th className="text-right text-[11px] font-semibold uppercase tracking-[0.04em] text-[#86868B] py-3 px-3.5 border-b border-[#E5E5EA] tabular-nums">
                      Albinismo
                    </th>
                    <th className="text-right text-[11px] font-semibold uppercase tracking-[0.04em] text-[#86868B] py-3 px-3.5 border-b border-[#E5E5EA] tabular-nums">
                      Quota
                    </th>
                    <th className="text-right text-[11px] font-semibold uppercase tracking-[0.04em] text-[#86868B] py-3 px-3.5 border-b border-[#E5E5EA] tabular-nums">
                      Pendentes
                    </th>
                    <th className="text-right text-[11px] font-semibold uppercase tracking-[0.04em] text-[#86868B] py-3 px-3.5 border-b border-[#E5E5EA] tabular-nums">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSchoolStudentQuotaList.map(({ school, quota }) => {
                    const isFilteringThisSchool = schoolFilter === school.name;
                    return (
                      <tr
                        key={school.id}
                        className="hover:bg-[#F5F5F7] transition-colors"
                      >
                        <td className="py-4 px-3.5 border-b border-[#E5E5EA] align-middle">
                          <div className="font-medium text-[#1D1D1F]">
                            {school.name}
                          </div>
                          <div className="text-[12px] text-[#86868B] mt-0.5">
                            {school.category} · {school.natureza || 'Pública'}
                          </div>
                        </td>
                        <td className="py-4 px-3.5 border-b border-[#E5E5EA] align-middle text-right tabular-nums">
                          <strong className="font-semibold text-[#1D1D1F]">
                            {quota.registeredCount.toLocaleString('pt-AO')}
                          </strong>
                          <div className="text-[12px] text-[#6E6E73]">
                            F: {quota.registeredFemaleCount} · M: {quota.registeredMaleCount}
                          </div>
                        </td>
                        <td className="py-4 px-3.5 border-b border-[#E5E5EA] align-middle text-right tabular-nums text-[#1D1D1F]">
                          {quota.registeredAlbinoCount.toLocaleString('pt-AO')}
                        </td>
                        <td className="py-4 px-3.5 border-b border-[#E5E5EA] align-middle text-right tabular-nums text-[#1D1D1F]">
                          {quota.declaredTotal.toLocaleString('pt-AO')}
                        </td>
                        <td className="py-4 px-3.5 border-b border-[#E5E5EA] align-middle text-right tabular-nums">
                          <strong className="font-semibold text-[#1D1D1F]">
                            {quota.pendingCount.toLocaleString('pt-AO')}
                          </strong>
                        </td>
                        <td className="py-4 px-3.5 border-b border-[#E5E5EA] align-middle">
                          <div className="flex items-center justify-end gap-4 text-[13px] whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setSchoolFilter(isFilteringThisSchool ? 'all' : school.name)}
                              className={`cursor-pointer transition-colors ${
                                isFilteringThisSchool
                                  ? 'text-[#1D1D1F] font-semibold underline'
                                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                              }`}
                            >
                              {isFilteringThisSchool ? 'A filtrar' : 'Filtrar alunos'}
                            </button>
                            {onSwitchToDirectorStudents && (
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveDirectorSchoolId(school.id);
                                  onSwitchToDirectorStudents(school.id, school.name);
                                }}
                                className="text-[#002133] hover:underline font-medium cursor-pointer"
                                title="Abrir painel do Director desta Escola"
                              >
                                Painel →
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
          )}
        </div>

        {/* Filter and Action Bar (Apenas Filtro e Exportação — sem botão Cadastrar) */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 sm:gap-4 mb-8 bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          {/* Left: Filter dropdowns */}
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="text-xs font-bold text-slate-700 whitespace-nowrap w-full sm:w-auto">Filtro:</span>
            <div className="relative flex-1 sm:flex-initial min-w-[140px]">
              <select
                value={docFilter}
                onChange={(e) => setDocFilter(e.target.value)}
                className="w-full appearance-none bg-slate-100 hover:bg-slate-200/70 text-slate-800 text-xs font-semibold py-2.5 min-h-[40px] pl-3 pr-8 rounded-xl border border-transparent focus:outline-none focus:ring-2 focus:ring-[#f75142] cursor-pointer"
              >
                <option value="all">Todos os Alunos</option>
                <option value="with-docs">Com Documentos (Regular)</option>
                <option value="without-docs">Sem Documentos (Pendente)</option>
                <option value="albino">Alunos com Albinismo</option>
              </select>
              <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-slate-500">
                ▼
              </div>
            </div>

            <div className="relative flex-1 sm:flex-initial min-w-[140px] max-w-full">
              <select
                value={schoolFilter}
                onChange={(e) => setSchoolFilter(e.target.value)}
                className="w-full max-w-full appearance-none bg-slate-100 hover:bg-slate-200/70 text-slate-800 text-xs font-semibold py-2.5 min-h-[40px] pl-3 pr-8 rounded-xl border border-transparent focus:outline-none focus:ring-2 focus:ring-[#f75142] cursor-pointer truncate"
              >
                <option value="all">Todas as Escolas</option>
                {availableSchools.map((school) => (
                  <option key={school} value={school}>
                    {school}
                  </option>
                ))}
              </select>
              <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-slate-500">
                ▼
              </div>
            </div>
          </div>

          {/* Center: Search input */}
          <div className="relative flex-1 md:max-w-md min-w-0">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Pesquisar escola ou aluno registado..."
              className="w-full pl-9 pr-4 py-2.5 min-h-[40px] bg-slate-50 border border-slate-200 rounded-xl text-xs placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#f75142]"
            />
          </div>

          {/* Right: Actions (Matricular Aluno + PDF A-Z) */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
            <button
              id="admin-btn-baixar-listas-turma"
              onClick={() => setIsTurmaPdfModalOpen(true)}
              className="w-full sm:w-auto flex items-center justify-center gap-2 bg-slate-100 hover:bg-slate-200/70 text-slate-800 text-xs font-bold uppercase tracking-wider px-4 py-2.5 min-h-[42px] rounded-xl border border-slate-200 shadow-2xs hover:shadow-xs transition-all cursor-pointer text-center"
              title="Baixar lista de alunos por turma em PDF organizada de A a Z"
            >
              <FileDown className="w-4 h-4 text-[#f75142] shrink-0" />
              <span>Listas PDF A-Z</span>
            </button>
            <button
              type="button"
              id="admin-btn-matricular-aluno"
              onClick={() => {
                if (onOpenRegisterModal) {
                  onOpenRegisterModal();
                } else {
                  setIsRegisterModalOpen(true);
                }
              }}
              className="w-full sm:w-auto flex items-center justify-center gap-2 bg-[#f75142] hover:bg-[#e04436] text-white text-xs font-black uppercase tracking-wider px-5 py-2.5 min-h-[42px] rounded-xl shadow-sm hover:shadow transition-all active:scale-95 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Matricular Aluno</span>
            </button>
          </div>
        </div>

        {/* Selected Student Quick Bar */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            Aluno Selecionado
          </span>
          {activeStudent && (
            <span className="text-xs font-medium text-[#002133] bg-slate-100 px-3 py-1 rounded-md border border-slate-200 inline-flex items-center gap-1.5 max-w-full">
              <School className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span className="truncate">{activeStudent.schoolName}</span>
            </span>
          )}
        </div>

        {activeStudent && (
          <div className="space-y-6 mb-10">
            <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-5 border-b border-slate-200">
              <div className="flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-xl bg-slate-100 text-[#002133] flex items-center justify-center shrink-0">
                  <UserCheck className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base font-semibold text-[#002133] leading-tight">
                      {activeStudent.name}
                    </h3>
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-slate-100 text-[#002133] border border-slate-200">
                      Matrícula Regular
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                    <span className="font-medium text-slate-700">{activeStudent.gradeClass} • {activeStudent.turma}</span>
                    <span>•</span>
                    <span>{activeStudent.schoolName}</span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 text-xs text-slate-600 flex-wrap">
                <button
                  type="button"
                  onClick={() => setIsDetailModalOpen(true)}
                  className="bg-[#002133] hover:bg-slate-800 text-white px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Ficha Oficial</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStudentToDelete({ id: activeStudent.id, name: activeStudent.name })}
                  className="bg-rose-50 hover:bg-rose-100 text-rose-700 px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 border border-rose-200 cursor-pointer transition-colors"
                  title="Apagar cadastro deste aluno"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Apagar</span>
                </button>
                <span className="bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200 flex items-center gap-1.5 font-medium">
                  <School className="w-3.5 h-3.5 text-slate-500" />
                  {activeStudent.location}
                </span>
                <span className="bg-slate-100 text-[#002133] px-3 py-1.5 rounded-lg border border-slate-200 font-semibold tabular-nums">
                  Presença: {activeStudent.presenceRate}%
                </span>
              </div>
            </div>

            {/* Organized Content Layout for Optimal Reading - No cramped card boxes */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-y-5 gap-x-5 pt-5">
              {/* 1. Género */}
              <div className="flex flex-col">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Género
                </span>
                <span className="text-sm font-bold text-slate-900 leading-snug">
                  {activeStudent.gender === 'F' ? 'Feminino' : 'Masculino'}
                </span>
              </div>

              {/* 2. Albinismo */}
              <div className="flex flex-col">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Albinismo
                </span>
                <span className="text-sm font-bold text-slate-900 leading-snug">
                  {activeStudent.albinismo || activeStudent.registrationData?.albinismo ? 'Sim' : 'Não'}
                </span>
              </div>

              {/* 2. Sala & Espaço */}
              <div className="flex flex-col">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Sala de Aula
                </span>
                <span className="text-sm font-bold text-slate-900 leading-snug">
                  {activeStudent.room}
                </span>
                <span className="text-[11px] text-slate-500 mt-0.5">Espaço Físico</span>
              </div>

              {/* 3. Turma */}
              <div className="flex flex-col">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Turma
                </span>
                <span className="text-sm font-bold text-slate-900 leading-snug">
                  {activeStudent.turma}
                </span>
                <span className="text-[11px] text-slate-500 mt-0.5">Período Letivo</span>
              </div>

              {/* 4. Encarregados */}
              <div className="flex flex-col">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Encarregado(a)
                </span>
                <span className="text-sm font-bold text-slate-900 leading-snug">
                  {activeStudent.guardianName}
                </span>
                <span className="text-[11px] text-slate-500 mt-0.5">{activeStudent.guardianPhone}</span>
              </div>

              {/* 5. Documentação */}
              <div className="flex flex-col">
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 mb-1">
                  Documentação
                </span>
                <span className={`text-sm font-semibold leading-snug ${activeStudent.hasDocuments ? 'text-[#002133]' : 'text-rose-700'}`}>
                  {activeStudent.hasDocuments ? 'Completa (B.I./Cédula)' : 'Pendente de Entrega'}
                </span>
              </div>

              {/* 6. Assiduidade */}
              <div className="flex flex-col">
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 mb-1">
                  Taxa de Presença
                </span>
                <span className="text-sm font-semibold text-[#002133] tabular-nums leading-snug">
                  {activeStudent.presenceRate}%
                </span>
              </div>
            </div>
          </div>

            {/* Indicadores da Unidade */}
            <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 pb-4 mb-5 border-b border-slate-200">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Métricas de Documentação & Desempenho — {activeStudent.schoolName}
                </h4>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
                <div className="sm:pr-4">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 block">
                    Com Documentos
                  </span>
                  <div className="flex items-baseline gap-1.5 mt-1">
                    <span className="text-2xl font-bold text-[#002133] tabular-nums">
                      {totalWithDocsInScope.toLocaleString()}
                    </span>
                    <span className="text-xs text-slate-500">alunos</span>
                  </div>
                </div>

                <div className="pt-3 sm:pt-0 sm:px-4">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 block">
                    Sem Documentos
                  </span>
                  <div className="flex items-baseline gap-1.5 mt-1">
                    <span className="text-2xl font-bold text-[#002133] tabular-nums">
                      {totalWithoutDocsInScope.toLocaleString()}
                    </span>
                    <span className="text-xs text-slate-500">pendentes</span>
                  </div>
                </div>

                <div className="pt-3 sm:pt-0 sm:px-4">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 block">
                    Desempenho do Aluno
                  </span>
                  <div className="flex items-baseline gap-1.5 mt-1">
                    <span className="text-2xl font-bold text-[#002133] tabular-nums">
                      {activeStudent.performanceScore.toFixed(1)}
                    </span>
                    <span className="text-xs text-slate-500 font-medium">/ 10</span>
                  </div>
                </div>

                <div className="pt-3 sm:pt-0 sm:pl-4">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 block">
                    Presença Média
                  </span>
                  <div className="flex items-baseline gap-1.5 mt-1">
                    <span className="text-2xl font-bold text-[#002133] tabular-nums">
                      {avgPresenceInScope}%
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Complete Students Table */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <h4 className="text-sm font-semibold text-[#002133]">
              Registros de Alunos da Rede Sigre ({filteredStudents.length})
            </h4>
            {students.length > 0 && (
              <button
                type="button"
                onClick={() => setIsConfirmClearAllOpen(true)}
                className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                title="Apagar todos os cadastros de alunos"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Apagar Todos os Alunos</span>
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200 uppercase tracking-wider">
                <tr>
                  <th className="p-3.5">Aluno</th>
                  <th className="p-3.5">Gênero</th>
                  <th className="p-3.5">Albinismo</th>
                  <th className="p-3.5">Escola</th>
                  <th className="p-3.5">Classe</th>
                  <th className="p-3.5">Sala & Turma</th>
                  <th className="p-3.5">Encarregado(s)</th>
                  <th className="p-3.5">Documentação</th>
                  <th className="p-3.5 text-center">Nota</th>
                  <th className="p-3.5 text-center">Presença</th>
                  <th className="p-3.5 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStudents.map((st) => {
                  const isSelected = st.id === activeStudent?.id;
                  const isAlbino = Boolean(st.albinismo || st.registrationData?.albinismo);
                  return (
                    <tr
                      key={st.id}
                      onClick={() => setSelectedStudentId(st.id)}
                      className={`hover:bg-[#fef2f1]/50 cursor-pointer transition-colors ${
                        isSelected ? 'bg-[#fef2f1]/80 font-medium' : ''
                      }`}
                    >
                      <td className="p-3.5 font-bold text-slate-900 flex items-center gap-2">
                        <UsersIcon className={`w-4 h-4 ${isSelected ? 'text-[#f75142]' : 'text-slate-400'}`} />
                        {st.name}
                      </td>
                      <td className="p-3.5 text-slate-600 font-medium">
                        {st.gender === 'F' ? 'Feminino' : 'Masculino'}
                      </td>
                      <td className="p-3.5">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold border ${
                            isAlbino
                              ? 'bg-[#002133] text-white border-[#002133]'
                              : 'bg-slate-50 text-slate-600 border-slate-200'
                          }`}
                        >
                          {isAlbino ? 'Sim' : 'Não'}
                        </span>
                      </td>
                      <td className="p-3.5 text-slate-700 font-medium">{st.schoolName}</td>
                      <td className="p-3.5 font-semibold text-slate-800">{st.gradeClass}</td>
                      <td className="p-3.5 text-slate-600">
                        {st.room} • {st.turma}
                      </td>
                      <td className="p-3.5 text-slate-600 max-w-xs truncate">{st.guardianName}</td>
                      <td className="p-3.5">
                        {st.hasDocuments ? (
                          <span className="inline-flex items-center gap-1 text-[#002133] font-medium bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                            <CheckCircle className="w-3 h-3 text-slate-600" />
                            {st.documentType || 'Regularizado'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-rose-700 font-medium bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                            <AlertCircle className="w-3 h-3" />
                            {st.documentType || 'Pendente'}
                          </span>
                        )}
                      </td>
                      <td className="p-3.5 text-center font-semibold text-[#002133] tabular-nums">
                        {st.performanceScore.toFixed(1)}
                      </td>
                      <td className="p-3.5 text-center font-medium text-[#002133] tabular-nums">
                        {st.presenceRate}%
                      </td>
                      <td className="p-3.5 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setBoletimStudent(getRegistrationDataFromAdminStudent(st));
                            }}
                            className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-[#002133] rounded-md font-semibold text-[11px] cursor-pointer transition-colors flex items-center gap-1"
                            title="Gerar Boletim Oficial de Matrícula"
                          >
                            <FileCheck className="w-3 h-3 text-[#002133]" />
                            <span className="hidden sm:inline">Boletim</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedStudentId(st.id);
                              setIsDetailModalOpen(true);
                            }}
                            className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg font-bold text-[11px] cursor-pointer transition-colors"
                          >
                            Ficha
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setStudentToDelete({ id: st.id, name: st.name });
                            }}
                            className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg font-bold text-[11px] cursor-pointer transition-colors flex items-center gap-1"
                            title="Apagar cadastro deste aluno"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span className="hidden sm:inline">Apagar</span>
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

      {/* Modal de Confirmação para Apagar 1 Aluno */}
      {studentToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white w-full max-w-md rounded-2xl border border-slate-200 shadow-2xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">Apagar Cadastro do Aluno</h3>
                <p className="text-xs text-slate-500">Esta ação remove o registo do sistema e atualiza as estatísticas da escola.</p>
              </div>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed bg-slate-50 p-3 rounded-xl border border-slate-200">
              Tem a certeza que deseja apagar o cadastro de <strong className="text-slate-900">{studentToDelete.name}</strong>?
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setStudentToDelete(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteStudent}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold cursor-pointer transition-colors flex items-center gap-1.5"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white w-full max-w-md rounded-2xl border border-slate-200 shadow-2xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">Apagar Todos os Alunos</h3>
                <p className="text-xs text-slate-500">Remove todos os cadastros de alunos do sistema.</p>
              </div>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed bg-rose-50 p-3 rounded-xl border border-rose-200">
              Tem a certeza que deseja apagar <strong>todos os {students.length} alunos cadastrados</strong>? As contagens de alunos nas escolas serão zeradas.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsConfirmClearAllOpen(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmClearAllStudents}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold cursor-pointer transition-colors flex items-center gap-1.5"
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
          setDetailedStudents(getStoredStudents());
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
