import React, { useState, useMemo, useEffect } from 'react';
import {
  Search,
  Plus,
  Filter,
  CheckCircle,
  AlertCircle,
  FileCheck,
  FileX,
  ChevronDown,
  GraduationCap,
  FileText,
  Edit3,
  FileDown,
  Trash2,
  Clock,
  School,
  Users
} from 'lucide-react';
import { Hero } from '../../Hero';
import { directorStudentsData as initialStudents } from '../../../data/directorData';
import { DirectorRegistrationModal } from './DirectorRegistrationModal';
import { TurmaStudentListPdfModal } from '../../modals/TurmaStudentListPdfModal';
import { normalizeClasseName, normalizeTurmaName } from '../../../utils/turmaStudentsService';
import type { DirectorStudent, AdminStudent, AdminSchool, StudentRegistrationData, UserAccount } from '../../../types';
import { StatCardItem } from '../../StatCardItem';
import { SchoolAnnouncementsBanner } from '../../announcements/SchoolAnnouncementsBanner';
import { getDemandStatus } from '../../../utils/announcementStorage';
import { StudentAnalyticalMatrixModal } from '../../modals/StudentAnalyticalMatrixModal';
import { StudentDetailModal } from '../../modals/StudentDetailModal';
import { StudentRegistrationModal } from '../../modals/StudentRegistrationModal';
import {
  getStoredStudents,
  saveStudent,
  deleteStudent,
  getRegisteredSchoolsFromStorage,
  getSchoolStudentQuotaStatus,
  getActiveDirectorSchool,
  setActiveDirectorSchoolId,
} from '../../../utils/studentStorage';
import {
  resolveCanonicalSchool,
  doesStudentBelongToSchool,
} from '../../../utils/schoolMatcher';

interface DirectorStudentsPageProps {
  onOpenGetStarted: () => void;
  isLoggedIn?: boolean;
  onAddStudentGlobal?: (student: AdminStudent) => void;
  schools?: AdminSchool[];
  currentUser?: UserAccount | null;
}

export const DirectorStudentsPage: React.FC<DirectorStudentsPageProps> = ({
  onOpenGetStarted,
  isLoggedIn,
  onAddStudentGlobal,
  schools: propSchools,
  currentUser,
}) => {
  const [students, setStudents] = useState<DirectorStudent[]>(() => {
    try {
      const saved = localStorage.getItem('ucore_director_students');
      return saved ? JSON.parse(saved) : initialStudents;
    } catch {
      return initialStudents;
    }
  });
  const [selectedStudentId, setSelectedStudentId] = useState<string>(students[0]?.id || 'std-1');
  const [searchQuery, setSearchQuery] = useState('');
  const [docFilter, setDocFilter] = useState<'all' | 'with-docs' | 'without-docs'>('all');
  const [filterDropdownOpen, setFilterDropdownOpen] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isTurmaPdfModalOpen, setIsTurmaPdfModalOpen] = useState(false);
  const [turmaPdfClass, setTurmaPdfClass] = useState('4ª Classe');
  const [turmaPdfTurma, setTurmaPdfTurma] = useState('Turma A');

  // New detailed modals state
  const [isMatrixModalOpen, setIsMatrixModalOpen] = useState(false);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<StudentRegistrationData | null>(null);
  const [studentToDelete, setStudentToDelete] = useState<{ id: string; name: string } | null>(null);

  useEffect(() => {
    const handleSync = () => {
      try {
        const saved = localStorage.getItem('ucore_director_students');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) setStudents(parsed);
        }
      } catch {}
    };
    window.addEventListener('sigre-data-synced', handleSync);
    return () => window.removeEventListener('sigre-data-synced', handleSync);
  }, []);

  const handleConfirmDeleteDirectorStudent = () => {
    if (!studentToDelete) return;
    deleteStudent(studentToDelete.id, studentToDelete.name);
    setStudents((prev) => {
      const next = prev.filter((s) => s.id !== studentToDelete.id && s.name !== studentToDelete.name);
      try {
        localStorage.setItem('ucore_director_students', JSON.stringify(next));
      } catch {}
      return next;
    });
    setStudentToDelete(null);
  };

  const detailedStudents = useMemo(() => getStoredStudents(), [isModalOpen, isEditModalOpen, students]);

  const availableSchools = useMemo(() => {
    return propSchools && propSchools.length > 0 ? propSchools : getRegisteredSchoolsFromStorage();
  }, [propSchools, isModalOpen, isEditModalOpen]);

  const isSchoolBoundUser = useMemo(() => {
    return Boolean(
      currentUser &&
      currentUser.role !== 'admin' &&
      (currentUser.schoolId || currentUser.schoolName)
    );
  }, [currentUser]);

  const [selectedDirectorSchoolId, setSelectedDirectorSchoolId] = useState<string>(() => {
    const initial = getActiveDirectorSchool(
      propSchools,
      currentUser?.schoolName,
      currentUser?.schoolId,
      Boolean(currentUser && currentUser.role !== 'admin' && (currentUser.schoolId || currentUser.schoolName))
    );
    return initial?.id || '';
  });

  // Sync selectedDirectorSchoolId if Admin switched here via "Painel →" or when availableSchools first populates
  useEffect(() => {
    if (isSchoolBoundUser) return;
    const savedOrActive = getActiveDirectorSchool(
      availableSchools,
      currentUser?.schoolName,
      currentUser?.schoolId,
      false
    );
    if (savedOrActive && savedOrActive.id !== selectedDirectorSchoolId) {
      setSelectedDirectorSchoolId(savedOrActive.id);
    }
  }, [availableSchools, isSchoolBoundUser]);

  const activeDirectorSchool = useMemo(() => {
    if (isSchoolBoundUser) {
      return resolveCanonicalSchool(availableSchools, {
        schoolId: currentUser?.schoolId,
        schoolName: currentUser?.schoolName,
      });
    }
    if (selectedDirectorSchoolId) {
      const found = resolveCanonicalSchool(availableSchools, {
        schoolId: selectedDirectorSchoolId,
        schoolName: selectedDirectorSchoolId,
      });
      if (found) return found;
    }
    return getActiveDirectorSchool(
      availableSchools,
      currentUser?.schoolName,
      currentUser?.schoolId,
      isSchoolBoundUser
    );
  }, [availableSchools, selectedDirectorSchoolId, isSchoolBoundUser, currentUser?.schoolName, currentUser?.schoolId]);

  const directorSchoolQuota = useMemo(() => {
    if (!activeDirectorSchool) {
      const declared = 0;
      const registered = detailedStudents.length;
      const femaleCount = detailedStudents.filter((s) => s.genero === 'F').length;
      const maleCount = Math.max(0, registered - femaleCount);
      const pending = Math.max(0, declared - registered);
      return {
        schoolName: currentUser?.schoolName || 'Unidade Escolar da Direção',
        declaredTotal: declared,
        registeredCount: registered,
        registeredFemaleCount: femaleCount,
        registeredMaleCount: maleCount,
        pendingCount: pending,
        progressPercent: declared > 0 ? Math.min(100, Math.round((registered / declared) * 100)) : 0,
      };
    }
    const q = getSchoolStudentQuotaStatus(activeDirectorSchool, detailedStudents);
    return {
      ...q,
      schoolName: activeDirectorSchool.name,
    };
  }, [activeDirectorSchool, detailedStudents, students, currentUser?.schoolName]);

  const getRegistrationDataFromDirectorStudent = (st: DirectorStudent): StudentRegistrationData => {
    const matching = detailedStudents.find((d) => d.id === st.id || d.name === st.name);
    if (matching) return matching;

    return {
      id: st.id,
      name: st.name,
      nomeCompleto: st.name,
      genero: 'F',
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
      escola: directorSchoolQuota.schoolName || '',
      condicaoMatricula: st.condicaoMatricula || 'primeira_vez',
      alunoRepetente: st.condicaoMatricula === 'repetente',
      encarregado: st.guardianName || 'Encarregado Institucional',
      telefone: '+244 923 000 000',
      endereco: st.location || 'Zona Escolar de Quêssua',
      provincia: 'Malanje',
      municipio: 'Quêssua',
    };
  };

  const consolidatedStudentsForMatrix = useMemo(() => {
    const map = new Map<string, StudentRegistrationData>();
    detailedStudents.forEach((ds) => {
      if (activeDirectorSchool && !doesStudentBelongToSchool(ds, activeDirectorSchool, availableSchools)) {
        return;
      }
      map.set(ds.id || ds.name, ds);
    });
    students.forEach((st) => {
      const reg = st.registrationData || detailedStudents.find((d) => d.id === st.id || d.name === st.name);
      if (activeDirectorSchool) {
        if (!reg || !doesStudentBelongToSchool(reg, activeDirectorSchool, availableSchools)) {
          return;
        }
      }
      const resolvedReg = reg || getRegistrationDataFromDirectorStudent(st);
      if (!map.has(st.id) && !map.has(st.name)) {
        map.set(st.id, resolvedReg);
      }
    });
    return Array.from(map.values());
  }, [detailedStudents, students, activeDirectorSchool, availableSchools]);

  // Check demand status for matriculas
  const demandStatus = useMemo(() => getDemandStatus('matriculas'), []);

  // Merge detailedStudents belonging to this school with director students, strictly isolated to activeDirectorSchool
  const schoolScopedStudents = useMemo(() => {
    const mergedMap = new Map<string, DirectorStudent>();

    students.forEach((s) => {
      const reg =
        s.registrationData ||
        detailedStudents.find(
          (d) =>
            d.id === s.id ||
            (d.nomeCompleto || d.name || '').trim().toLowerCase() === (s.name || '').trim().toLowerCase()
        );

      if (activeDirectorSchool) {
        if (!reg || !doesStudentBelongToSchool(reg, activeDirectorSchool, availableSchools)) {
          return;
        }
      }
      mergedMap.set(s.id, reg ? { ...s, registrationData: reg } : s);
    });

    detailedStudents.forEach((ds) => {
      if (activeDirectorSchool && !doesStudentBelongToSchool(ds, activeDirectorSchool, availableSchools)) {
        return;
      }
      const sId = ds.id || `std-${ds.nomeCompleto || ds.name}`;
      const alreadyByName = Array.from(mergedMap.values()).some(
        (existing) =>
          existing.id === sId ||
          (existing.name || '').trim().toLowerCase() === (ds.nomeCompleto || ds.name || '').trim().toLowerCase()
      );
      if (!alreadyByName) {
        const hasDocs = ds.possuiDocumento ?? (ds.tipoDocumento !== 'sem Documento');
        mergedMap.set(sId, {
          id: sId,
          name: ds.nomeCompleto || ds.name || '',
          gradeClass: ds.classeEtapaModulo || ds.classe || '4ª Classe',
          room: ds.sala || 'Sala 01',
          turma: ds.turma || 'Turma A',
          teacherName: 'Corpo Docente da Escola',
          guardianName: ds.encarregado || 'Encarregado de Educação',
          location: ds.endereco || ds.escola || activeDirectorSchool?.name || 'Quêssua',
          hasDocuments: hasDocs,
          documentType: ds.documentType || ds.tipoDocumento || (hasDocs ? 'BI' : 'sem Documento'),
          numeroDocumento: ds.numeroDocumento,
          dataNascimento: ds.dataNascimento,
          idade: ds.idadeCalculada ?? ds.idade,
          condicaoMatricula: ds.condicaoMatricula,
          foto: ds.foto,
          anexoDocumentoNome: ds.anexoDocumentoNome,
          performanceScore: ds.averageGrade ?? 8.5,
          presenceRate: ds.attendanceRate ?? 97.0,
          registrationData: ds,
        });
      }
    });

    return Array.from(mergedMap.values());
  }, [students, detailedStudents, activeDirectorSchool, availableSchools]);

  // Filtered list strictly scoped to activeDirectorSchool
  const filteredStudents = useMemo(() => {
    return schoolScopedStudents.filter((s) => {
      const matchesSearch =
        s.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        s.gradeClass.toLowerCase().includes(searchQuery.toLowerCase()) ||
        s.room.toLowerCase().includes(searchQuery.toLowerCase()) ||
        s.guardianName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        s.teacherName.toLowerCase().includes(searchQuery.toLowerCase());

      const matchesDoc =
        docFilter === 'all' ||
        (docFilter === 'with-docs' && s.hasDocuments) ||
        (docFilter === 'without-docs' && !s.hasDocuments);

      return matchesSearch && matchesDoc;
    });
  }, [schoolScopedStudents, searchQuery, docFilter]);

  const currentStudent =
    filteredStudents.find((s) => s.id === selectedStudentId) ||
    filteredStudents[0] ||
    null;

  const handleCreateSuccess = (newStudent: any) => {
    const hasDocs = newStudent.tipoDocumento 
      ? newStudent.tipoDocumento !== 'sem Documento' 
      : (newStudent.hasDocuments ?? true);

    const resolvedTargetSchool = resolveCanonicalSchool(availableSchools, {
      schoolId: newStudent.schoolId || activeDirectorSchool?.id,
      schoolName: newStudent.escola || activeDirectorSchool?.name || directorSchoolQuota.schoolName,
    }) || activeDirectorSchool;

    const finalSchoolName =
      resolvedTargetSchool?.name ||
      newStudent.escola ||
      activeDirectorSchool?.name ||
      directorSchoolQuota.schoolName ||
      '';
    const finalSchoolId =
      resolvedTargetSchool?.id ||
      newStudent.schoolId ||
      activeDirectorSchool?.id;

    if (!isSchoolBoundUser && finalSchoolId && finalSchoolId !== selectedDirectorSchoolId) {
      setSelectedDirectorSchoolId(finalSchoolId);
      setActiveDirectorSchoolId(finalSchoolId);
    }

    const formatted: DirectorStudent = {
      id: newStudent.id || `std-${Date.now()}`,
      name: newStudent.name,
      gradeClass: newStudent.classe || newStudent.gradeClass || '4ª Classe',
      room: newStudent.sala || newStudent.room || 'Sala 03',
      turma: newStudent.turma || 'Turma A',
      teacherName: 'Prof. Santar Goes',
      guardianName: newStudent.encarregado || newStudent.guardianName || 'Encarregado Institucional',
      location: newStudent.endereco || finalSchoolName || 'Zona Escolar Central',
      hasDocuments: hasDocs,
      documentType: newStudent.tipoDocumento || (hasDocs ? 'BI' : 'sem Documento'),
      numeroDocumento: newStudent.numeroDocumento,
      dataNascimento: newStudent.dataNascimento,
      idade: newStudent.idade,
      condicaoMatricula: newStudent.condicaoMatricula,
      foto: newStudent.foto,
      anexoDocumentoNome: newStudent.anexoDocumentoNome,
      performanceScore: 8.5,
      presenceRate: 97.0,
      registrationData: {
        ...newStudent,
        escola: finalSchoolName,
        schoolId: finalSchoolId,
      },
    };
    setStudents((prev) => {
      const exists = prev.some((s) => s.id === formatted.id);
      if (exists) {
        return prev.map((s) => (s.id === formatted.id ? { ...s, ...formatted } : s));
      }
      return [formatted, ...prev];
    });
    setSelectedStudentId(formatted.id);
    setTurmaPdfClass(normalizeClasseName(newStudent.classeEtapaModulo || formatted.gradeClass) || '4ª Classe');
    setTurmaPdfTurma(normalizeTurmaName(formatted.turma) || 'Turma A');

    // Ensure full unified persistence across localStorage and Firestore preserving all registration fields
    const savedReg = saveStudent({
      ...newStudent,
      id: formatted.id,
      name: formatted.name,
      nomeCompleto: newStudent.nomeCompleto || formatted.name,
      genero: newStudent.genero === 'M' ? 'M' : 'F',
      dataNascimento: formatted.dataNascimento || '2016-05-10',
      idade: formatted.idade || 10,
      tipoDocumento: (formatted.documentType as any) || (hasDocs ? 'BI' : 'sem Documento'),
      numeroDocumento: formatted.numeroDocumento,
      naturezaEscola: newStudent.naturezaEscola || 'Pública',
      tipoEscolaModalidade: newStudent.tipoEscolaModalidade || 'primario_regular',
      classeEtapaModulo: newStudent.classeEtapaModulo || formatted.gradeClass,
      classe: formatted.gradeClass,
      turma: formatted.turma,
      sala: formatted.room,
      escola: finalSchoolName,
      schoolId: finalSchoolId,
      condicaoMatricula: (formatted.condicaoMatricula as any) || 'primeira_vez',
      alunoRepetente: formatted.condicaoMatricula === 'repetente',
      encarregado: formatted.guardianName,
      telefone: newStudent.telefone || '+244 923 000 000',
      endereco: formatted.location,
    });

    if (onAddStudentGlobal) {
      const adminFormatted: AdminStudent = {
        id: formatted.id,
        name: formatted.name,
        gender: newStudent.genero === 'M' ? 'M' : 'F',
        gradeClass: formatted.gradeClass,
        room: formatted.room,
        turma: formatted.turma || 'Turma A',
        guardianName: formatted.guardianName,
        location: formatted.location,
        presenceRate: formatted.presenceRate,
        hasDocuments: formatted.hasDocuments,
        documentType: formatted.documentType,
        numeroDocumento: formatted.numeroDocumento,
        dataNascimento: formatted.dataNascimento,
        idade: formatted.idade,
        condicaoMatricula: formatted.condicaoMatricula,
        foto: formatted.foto,
        anexoDocumentoNome: formatted.anexoDocumentoNome,
        performanceScore: formatted.performanceScore,
        schoolName: savedReg.escola || finalSchoolName,
        schoolId: savedReg.schoolId || finalSchoolId,
        schoolType: newStudent.naturezaEscola || 'Pública',
        registrationData: savedReg,
      };
      onAddStudentGlobal(adminFormatted);
    }
  };

  return (
    <div id="director-students-page" className="w-full min-h-screen bg-[#f7f3f3]">
      {/* Hero: "Meus alunos" matching 13.png */}
      <Hero
        onOpenGetStarted={onOpenGetStarted}
        isLoggedIn={isLoggedIn}
        customTitle="Meus alunos"
        customSubtitle=""
      />

      {/* Main Content Area */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        {/* Google-style Demand Announcement Banner for Matriculas */}
        <SchoolAnnouncementsBanner filterType="matriculas" className="mb-6" />

        {/* Controlo de Quota e Identificação Automática da Escola do Director */}
        <div className="mb-6 bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <School className="w-4 h-4 text-[#0b3d5c]" />
                <h3 className="text-xs sm:text-sm font-black text-slate-900">
                  Direção Escolar Activa: {directorSchoolQuota.schoolName}
                </h3>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!isSchoolBoundUser && availableSchools.length > 1 && (
                <select
                  value={activeDirectorSchool?.id || ''}
                  onChange={(e) => {
                    setSelectedDirectorSchoolId(e.target.value);
                    setActiveDirectorSchoolId(e.target.value);
                  }}
                  className="text-xs font-bold bg-slate-50 border border-slate-200 text-slate-800 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#0b3d5c] cursor-pointer"
                  title="Alternar escola da Direção Escolar"
                >
                  {availableSchools.map((sc) => (
                    <option key={sc.id} value={sc.id}>
                      Escola: {sc.name}
                    </option>
                  ))}
                </select>
              )}
              <div className="px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-center">
                <span className="block text-[9px] font-bold uppercase text-slate-500">Declarados</span>
                <span className="text-sm font-black text-slate-900">{directorSchoolQuota.declaredTotal}</span>
              </div>
              <div className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-center">
                <span className="block text-[9px] font-bold uppercase text-emerald-700">Cadastrados</span>
                <span className="text-sm font-black text-emerald-800">{directorSchoolQuota.registeredCount}</span>
              </div>
              <div className="px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-center">
                <span className="block text-[9px] font-bold uppercase text-rose-700">Feminino</span>
                <span className="text-sm font-black text-rose-800">{directorSchoolQuota.registeredFemaleCount}</span>
              </div>
              <div className="px-3 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200 text-center">
                <span className="block text-[9px] font-bold uppercase text-indigo-700">Masculino</span>
                <span className="text-sm font-black text-indigo-800">{directorSchoolQuota.registeredMaleCount}</span>
              </div>
              <div className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-center">
                <span className="block text-[9px] font-bold uppercase text-amber-800">Pendentes</span>
                <span className="text-sm font-black text-amber-900">{directorSchoolQuota.pendingCount}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Filter Bar matching 13.png: Filtro: Alunos v, Search, Cadastrar button */}
        <div className="reveal-up flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4 mb-8 bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-2xs">
          {/* Left: Filtro Dropdown */}
          <div className="relative">
            <button
              onClick={() => setFilterDropdownOpen((prev) => !prev)}
              className="inline-flex items-center gap-2 bg-slate-100 hover:bg-slate-200 text-slate-800 px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-colors cursor-pointer"
            >
              <Filter className="w-3.5 h-3.5 text-[#f75142]" />
              <span>
                Filtro: {docFilter === 'all' ? 'Alunos' : docFilter === 'with-docs' ? 'Com Documentos' : 'Sem Documentos'}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
            </button>

            {filterDropdownOpen && (
              <div className="absolute top-full left-0 mt-2 w-56 bg-white rounded-xl shadow-xl border border-slate-200 py-2 z-30 animate-in fade-in">
                <button
                  onClick={() => {
                    setDocFilter('all');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-slate-50 text-slate-700"
                >
                  Todos os Alunos ({students.length})
                </button>
                <button
                  onClick={() => {
                    setDocFilter('with-docs');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-slate-50 text-slate-700 flex items-center justify-between"
                >
                  <span>Com Documentos</span>
                  <span className="text-[10px] text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded-full font-bold">{students.filter((s) => s.hasDocuments).length}</span>
                </button>
                <button
                  onClick={() => {
                    setDocFilter('without-docs');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-slate-50 text-slate-700 flex items-center justify-between"
                >
                  <span>Sem Documentos</span>
                  <span className="text-[10px] text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded-full font-bold">{students.filter((s) => !s.hasDocuments).length}</span>
                </button>
              </div>
            )}
          </div>

          {/* Middle: Search input */}
          <div className="flex-1 max-w-lg relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Pesquisar aluno por nome, classe, encarregado ou sala..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2.5 rounded-xl border border-slate-200 focus:border-[#f75142] focus:ring-2 focus:ring-[#f75142]/20 outline-none text-xs text-slate-800 placeholder:text-slate-400 transition-all bg-white"
            />
          </div>

          {/* Right: Actions */}
          <div className="flex items-center gap-2">
            <button
              id="btn-baixar-listas-turma-director"
              onClick={() => setIsTurmaPdfModalOpen(true)}
              className="bg-slate-100 hover:bg-slate-200 text-slate-800 font-black text-xs uppercase tracking-wider px-4 py-2.5 rounded-xl transition-all duration-200 cursor-pointer border border-slate-200 flex items-center justify-center gap-2 shadow-2xs hover:shadow-xs active:scale-95 whitespace-nowrap"
              title="Baixar listas de alunos por turma em PDF organizadas de A a Z"
            >
              <FileDown className="w-4 h-4 text-[#f75142]" />
              <span>Baixar Listas por Turma (PDF A-Z)</span>
            </button>

            <button
              id="btn-cadastrar-aluno"
              onClick={() => setIsModalOpen(true)}
              className="bg-[#f75142] hover:bg-[#e04436] text-white font-black text-xs uppercase tracking-wider px-5 py-2.5 rounded-xl transition-all duration-200 cursor-pointer shadow-sm hover:shadow active:scale-95 flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Cadastrar</span>
            </button>
          </div>
        </div>

        {/* Informações do Aluno - Sem cards pesados, mantendo organização e máxima legibilidade */}
        <div className="reveal-up bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 mb-8 shadow-xs">
          {/* Header com dados do aluno e seletor rápido */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 mb-5 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#fef2f1] text-[#f75142] border border-[#fee4e2] flex items-center justify-center font-bold">
                <GraduationCap className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-900">
                  Ficha do Aluno Selecionado
                </h3>
                <p className="text-[11px] text-slate-400">
                  Dados cadastrais, alocação escolar e situação documental
                </p>
              </div>
            </div>

            {currentStudent && (
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setIsDetailModalOpen(true)}
                  className="bg-slate-900 hover:bg-slate-800 text-white px-3 py-1.5 rounded-xl font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors shadow-2xs"
                >
                  <FileText className="w-3.5 h-3.5 text-[#f75142]" />
                  <span>Ficha Individual (4 Seções)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingStudent(getRegistrationDataFromDirectorStudent(currentStudent));
                    setIsEditModalOpen(true);
                  }}
                  className="bg-slate-100 hover:bg-slate-200 text-slate-800 px-3 py-1.5 rounded-xl font-bold text-xs flex items-center gap-1.5 border border-slate-200 cursor-pointer transition-colors"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Editar</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStudentToDelete({ id: currentStudent.id, name: currentStudent.name })}
                  className="bg-rose-50 hover:bg-rose-100 text-rose-700 px-3 py-1.5 rounded-xl font-bold text-xs flex items-center gap-1.5 border border-rose-200 cursor-pointer transition-colors"
                  title="Apagar cadastro deste aluno"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Apagar</span>
                </button>
                <span
                  className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full border ${
                    currentStudent?.hasDocuments
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                  }`}
                >
                  {currentStudent?.hasDocuments ? 'Documentação Regular' : 'Pendente de Documentos'}
                </span>
              </div>
            )}
          </div>

          {!currentStudent ? (
            <div className="py-10 text-center text-slate-500">
              <GraduationCap className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-bold text-slate-700">Nenhum aluno cadastrado no sistema</p>
              <p className="text-xs text-slate-400 mt-1">
                Clique em &quot;Cadastrar&quot; acima para adicionar o primeiro registo discente.
              </p>
            </div>
          ) : (
            <>
              {/* Grid de Informações: 7 colunas organizadas sem cartões pesados */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-y-4 gap-x-6">
                {/* 1. Nome */}
                <div className="flex flex-col">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
                    Nome
                  </span>
                  <div className="flex items-center gap-2 mb-1">
                    {currentStudent.foto && (
                      <img
                        src={currentStudent.foto}
                        alt={currentStudent.name}
                        className="w-7 h-7 rounded-full object-cover border border-slate-200 shrink-0"
                      />
                    )}
                    <span className="text-sm font-bold text-slate-900 leading-snug break-words">
                      {currentStudent.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                    {currentStudent.idade && (
                      <span className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-semibold">
                        {currentStudent.idade} anos
                      </span>
                    )}
                    {currentStudent.condicaoMatricula && (
                      <span className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-semibold">
                        {currentStudent.condicaoMatricula === 'repetente' ? 'Repetente' : '1ª Vez'}
                      </span>
                    )}
                  </div>
                </div>

                {/* 2. Classe */}
                <div className="flex flex-col">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
                    Classe
                  </span>
                  <span className="text-sm font-black text-slate-900">
                    {currentStudent.gradeClass || '---'}
                  </span>
                  <span className="text-xs text-slate-500 mt-0.5">
                    Ciclo Primário
                  </span>
                </div>

                {/* 3. Sala */}
                <div className="flex flex-col">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
                    Sala
                  </span>
                  <span className="text-sm font-black text-slate-900">
                    {currentStudent.room || '---'}
                  </span>
                  <span className="text-xs text-slate-500 mt-0.5">
                    Bloco B
                  </span>
                </div>

                {/* 4. Turma */}
                <div className="flex flex-col">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
                    Turma
                  </span>
                  <span className="text-sm font-black text-slate-900">
                    {currentStudent.turma || '---'}
                  </span>
                  <span className="text-xs text-slate-500 mt-0.5">
                    Turno Manhã
                  </span>
                </div>

                {/* 5. Nome dos Professores */}
                <div className="flex flex-col">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
                    Nome dos Professores
                  </span>
                  <span className="text-sm font-bold text-slate-900 leading-tight">
                    {currentStudent.teacherName || '---'}
                  </span>
                  <span className="text-xs text-slate-500 mt-0.5">
                    Professor Regente
                  </span>
                </div>

                {/* 6. Nome dos Encarregados */}
                <div className="flex flex-col">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
                    Nome dos Encarregados
                  </span>
                  <span className="text-sm font-bold text-slate-900 leading-tight">
                    {currentStudent.guardianName || '---'}
                  </span>
                  <span className="text-xs text-slate-500 mt-0.5">
                    {currentStudent.guardianPhone || 'Contato Autorizado'}
                  </span>
                </div>

                {/* 7. Localização */}
                <div className="flex flex-col">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
                    Localização
                  </span>
                  <span className="text-sm font-bold text-slate-900 leading-tight">
                    {currentStudent.location || '---'}
                  </span>
                  <span className="text-xs text-slate-500 mt-0.5">
                    Área de Cobertura
                  </span>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Second Row: Métricas e Indicadores da Unidade - Layout Limpo e Organizado */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-xs">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-100">
            <div>
              <h4 className="text-xs font-black uppercase tracking-wider text-slate-900">
                Métricas Consolidadas da Turma & Regularização
              </h4>
              <p className="text-[11px] text-slate-400">
                Situação documental, aproveitamento médio e frequência escolar dos discentes
              </p>
            </div>
            <span className="text-[10px] font-semibold bg-slate-50 text-slate-600 px-2.5 py-1 rounded-lg border border-slate-200/70">
              Ano Lectivo 2026 / 2027
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 pt-2">
            {/* 1. Alunos com Documentos */}
            <div
              className="flex flex-col justify-between cursor-pointer group"
              onClick={() => {
                setDocFilter('with-docs');
                document.getElementById('director-students-table')?.scrollIntoView({ behavior: 'smooth' });
              }}
            >
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1 block group-hover:text-[#f75142] transition-colors">
                  Alunos com Documentos
                </span>
                <div className="flex items-baseline gap-1.5 mt-0.5">
                  <span className="text-3xl font-black text-slate-900 tracking-tight group-hover:text-[#f75142] transition-colors">
                    {schoolScopedStudents.filter((s) => s.hasDocuments).length}
                  </span>
                  <span className="text-xs text-slate-500 font-medium">
                    {schoolScopedStudents.length > 0 ? `${Math.round((schoolScopedStudents.filter((s) => s.hasDocuments).length / schoolScopedStudents.length) * 100)}% da escola` : '0% da escola'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">Regularizados com certidão ou B.I.</p>
              </div>
              <div className="mt-3">
                <span className="inline-flex items-center text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Documentação Homologada
                </span>
              </div>
            </div>

            {/* 2. Alunos sem Documentos */}
            <div
              className="flex flex-col justify-between cursor-pointer group"
              onClick={() => {
                setDocFilter('without-docs');
                document.getElementById('director-students-table')?.scrollIntoView({ behavior: 'smooth' });
              }}
            >
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1 block group-hover:text-[#f75142] transition-colors">
                  Alunos sem Documentos
                </span>
                <div className="flex items-baseline gap-1.5 mt-0.5">
                  <span className="text-3xl font-black text-slate-900 tracking-tight group-hover:text-[#f75142] transition-colors">
                    {schoolScopedStudents.filter((s) => !s.hasDocuments).length}
                  </span>
                  <span className="text-xs text-slate-500 font-medium">
                    {schoolScopedStudents.length > 0 ? `${Math.round((schoolScopedStudents.filter((s) => !s.hasDocuments).length / schoolScopedStudents.length) * 100)}% pendentes` : '0% pendentes'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">Pendentes de certidão ou registo civil</p>
              </div>
              <div className="mt-3">
                <span className="inline-flex items-center text-[10px] font-bold px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                  Processo em Apoio
                </span>
              </div>
            </div>

            {/* 3. Desempenho Geral */}
            <div className="flex flex-col justify-between">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1 block">
                  Desempenho Geral
                </span>
                <div className="flex items-baseline gap-1.5 mt-0.5">
                  <span className="text-3xl font-black text-slate-900 tracking-tight">
                    {currentStudent ? String(currentStudent.performanceScore || '0.0') : '0.0'}
                  </span>
                  <span className="text-xs text-slate-500 font-medium">/ 10 valores</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">Aproveitamento médio curricular</p>
              </div>
              <div className="mt-3">
                <span className="inline-flex items-center text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                  {currentStudent ? 'Bom Rendimento' : 'Sem Registos'}
                </span>
              </div>
            </div>

            {/* 4. Presença dos Alunos */}
            <div className="flex flex-col justify-between">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1 block">
                  Presença dos Alunos
                </span>
                <div className="flex items-baseline gap-1.5 mt-0.5">
                  <span className="text-3xl font-black text-slate-900 tracking-tight">
                    {currentStudent ? `${currentStudent.presenceRate || 0}%` : '0%'}
                  </span>
                  <span className="text-xs text-slate-500 font-medium">assiduidade</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">Frequência geral nas salas de aula</p>
              </div>
              <div className="mt-3">
                <span className="inline-flex items-center text-[10px] font-bold px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                  Assiduidade Coletiva
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Registration Modal */}
      <DirectorRegistrationModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        entityType="alunos"
        onSuccess={handleCreateSuccess}
        schoolName={activeDirectorSchool?.name || directorSchoolQuota.schoolName}
        schoolId={activeDirectorSchool?.id}
        schools={activeDirectorSchool ? [activeDirectorSchool] : availableSchools}
        lockSchool={Boolean(activeDirectorSchool)}
      />

      {/* Analytical Matrix Modal */}
      <StudentAnalyticalMatrixModal
        isOpen={isMatrixModalOpen}
        onClose={() => setIsMatrixModalOpen(false)}
        students={consolidatedStudentsForMatrix}
      />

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
                onClick={handleConfirmDeleteDirectorStudent}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold cursor-pointer transition-colors flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Sim, Apagar</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Student Detail Modal */}
      <StudentDetailModal
        isOpen={isDetailModalOpen}
        onClose={() => setIsDetailModalOpen(false)}
        student={currentStudent ? getRegistrationDataFromDirectorStudent(currentStudent) : null}
        onEdit={(st) => {
          setEditingStudent(st);
          setIsEditModalOpen(true);
        }}
        onDelete={(st) => {
          deleteStudent(st.id, st.nomeCompleto || st.name);
          setStudents((prev) => {
            const next = prev.filter((s) => s.id !== st.id && s.name !== (st.nomeCompleto || st.name));
            try {
              localStorage.setItem('ucore_director_students', JSON.stringify(next));
            } catch {}
            return next;
          });
        }}
      />

      {/* Student Edit Modal */}
      <StudentRegistrationModal
        isOpen={isEditModalOpen}
        onClose={() => {
          setIsEditModalOpen(false);
          setEditingStudent(null);
        }}
        initialData={editingStudent}
        onSuccess={(_updated) => {
          setIsEditModalOpen(false);
          setEditingStudent(null);
        }}
        schoolName={editingStudent?.escola || activeDirectorSchool?.name || directorSchoolQuota.schoolName || ''}
        schoolId={editingStudent?.schoolId || activeDirectorSchool?.id}
        schools={activeDirectorSchool ? [activeDirectorSchool] : availableSchools}
        lockSchool={Boolean(activeDirectorSchool)}
      />

      {/* Turma Student List PDF Modal (A-Z) */}
      <TurmaStudentListPdfModal
        isOpen={isTurmaPdfModalOpen}
        onClose={() => setIsTurmaPdfModalOpen(false)}
        initialClass={turmaPdfClass}
        initialTurma={turmaPdfTurma}
        schoolName={directorSchoolQuota.schoolName || 'Unidade Escolar Municipal'}
      />
    </div>
  );
};
