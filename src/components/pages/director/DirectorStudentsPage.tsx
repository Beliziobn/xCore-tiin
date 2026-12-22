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
  allStudents?: AdminStudent[];
  currentUser?: UserAccount | null;
}

export const DirectorStudentsPage: React.FC<DirectorStudentsPageProps> = ({
  onOpenGetStarted,
  isLoggedIn,
  onAddStudentGlobal,
  schools: propSchools,
  allStudents = [],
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
  const [docFilter, setDocFilter] = useState<'all' | 'with-docs' | 'without-docs' | 'albino'>('all');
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
  const [syncTick, setSyncTick] = useState(0);

  useEffect(() => {
    const handleSync = () => {
      try {
        const saved = localStorage.getItem('ucore_director_students');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) setStudents(parsed);
        }
      } catch {}
      setSyncTick((t) => t + 1);
    };
    window.addEventListener('sigre-data-synced', handleSync);
    window.addEventListener('ucore-students-updated', handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      window.removeEventListener('sigre-data-synced', handleSync);
      window.removeEventListener('ucore-students-updated', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, []);

  const handleConfirmDeleteDirectorStudent = () => {
    if (!studentToDelete) return;
    deleteStudent(studentToDelete.id, studentToDelete.name);
    setStudents((prev) => {
      const next = prev.filter((s) => s.id !== studentToDelete.id);
      try {
        localStorage.setItem('ucore_director_students', JSON.stringify(next));
      } catch {}
      return next;
    });
    setStudentToDelete(null);
  };

  const detailedStudents = useMemo(
    () => getStoredStudents(),
    [isModalOpen, isEditModalOpen, students, allStudents, syncTick]
  );

  const availableSchools = useMemo(() => {
    return propSchools && propSchools.length > 0 ? propSchools : getRegisteredSchoolsFromStorage();
  }, [propSchools, isModalOpen, isEditModalOpen, syncTick]);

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
      const resolved = resolveCanonicalSchool(availableSchools, {
        schoolId: currentUser?.schoolId,
        schoolName: currentUser?.schoolName,
      });
      if (resolved) return resolved;
      if (currentUser?.schoolName || currentUser?.schoolId) {
        return {
          id: currentUser?.schoolId || 'scoped-school',
          name: currentUser?.schoolName || '',
        } as AdminSchool;
      }
      return undefined;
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
      return {
        schoolName: currentUser?.schoolName || 'Unidade Escolar da Direção',
        declaredTotal: 0,
        registeredCount: 0,
        registeredFemaleCount: 0,
        registeredMaleCount: 0,
        registeredAlbinoCount: 0,
        pendingCount: 0,
        progressPercent: 0,
      };
    }
    const q = getSchoolStudentQuotaStatus(activeDirectorSchool, [
      ...detailedStudents,
      ...allStudents,
    ]);
    return {
      ...q,
      schoolName: activeDirectorSchool.name,
    };
  }, [activeDirectorSchool, detailedStudents, allStudents, students, currentUser?.schoolName, syncTick]);

  const getRegistrationDataFromDirectorStudent = (st: DirectorStudent): StudentRegistrationData => {
    const matching = detailedStudents.find((d) => d.id === st.id || d.name === st.name);
    if (matching) return matching;

    return {
      id: st.id,
      name: st.name,
      nomeCompleto: st.name,
      genero: 'F',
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
    if (!activeDirectorSchool) return [];
    const map = new Map<string, StudentRegistrationData>();
    detailedStudents.forEach((ds) => {
      if (!doesStudentBelongToSchool(ds, activeDirectorSchool, availableSchools)) {
        return;
      }
      map.set(ds.id || `${ds.name}::${ds.numeroDocumento || ds.codigoMatricula || Math.random()}`, ds);
    });
    students.forEach((st) => {
      const reg =
        st.registrationData ||
        detailedStudents.find(
          (d) =>
            d.id === st.id ||
            (st.numeroDocumento &&
              d.numeroDocumento &&
              d.numeroDocumento.trim().toUpperCase() === st.numeroDocumento.trim().toUpperCase())
        );
      if (!reg || !doesStudentBelongToSchool(reg, activeDirectorSchool, availableSchools)) {
        return;
      }
      const resolvedReg = reg || getRegistrationDataFromDirectorStudent(st);
      if (!map.has(st.id)) {
        map.set(st.id, resolvedReg);
      }
    });
    return Array.from(map.values());
  }, [detailedStudents, students, activeDirectorSchool, availableSchools]);

  // Check demand status for matriculas
  const demandStatus = useMemo(() => getDemandStatus('matriculas'), []);

  // Merge detailedStudents belonging to this school with director students, strictly isolated to activeDirectorSchool
  const schoolScopedStudents = useMemo(() => {
    if (!activeDirectorSchool) return [];
    const mergedMap = new Map<string, DirectorStudent>();
    const hasExistingWithSameIdOrDoc = (candidateId: string, candidateDoc?: string) => {
      if (mergedMap.has(candidateId)) return true;
      const cleanDoc = (candidateDoc || '').replace(/[\s./-]+/g, '').trim().toUpperCase();
      if (!cleanDoc || cleanDoc === 'SEMDOCUMENTO' || cleanDoc === 'NA' || cleanDoc === 'PENDENTE') {
        return false;
      }
      return Array.from(mergedMap.values()).some((existing) => {
        const exDoc = (existing.numeroDocumento || existing.registrationData?.numeroDocumento || '')
          .replace(/[\s./-]+/g, '')
          .trim()
          .toUpperCase();
        return Boolean(exDoc && exDoc === cleanDoc);
      });
    };

    students.forEach((s) => {
      const reg =
        s.registrationData ||
        detailedStudents.find(
          (d) =>
            d.id === s.id ||
            (s.numeroDocumento &&
              d.numeroDocumento &&
              d.numeroDocumento.trim().toUpperCase() === s.numeroDocumento.trim().toUpperCase())
        );

      const candidateForMatch = reg || s;
      if (!doesStudentBelongToSchool(candidateForMatch, activeDirectorSchool, availableSchools)) {
        return;
      }
      mergedMap.set(s.id, reg ? { ...s, registrationData: reg } : s);
    });

    detailedStudents.forEach((ds) => {
      if (!doesStudentBelongToSchool(ds, activeDirectorSchool, availableSchools)) {
        return;
      }
      const sId = ds.id || `std-${ds.codigoMatricula || ds.numeroDocumento || ds.nomeCompleto || ds.name}`;
      if (!hasExistingWithSameIdOrDoc(sId, ds.numeroDocumento)) {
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
          albinismo: Boolean(ds.albinismo),
          condicaoMatricula: ds.condicaoMatricula,
          foto: ds.foto,
          anexoDocumentoNome: ds.anexoDocumentoNome,
          performanceScore: ds.averageGrade ?? 8.5,
          presenceRate: ds.attendanceRate ?? 97.0,
          registrationData: ds,
        });
      }
    });

    // Also include any AdminStudent from unified state strictly belonging to this school (ensures 100% parity with Admin)
    allStudents.forEach((ast) => {
      if (!ast || !doesStudentBelongToSchool(ast, activeDirectorSchool, availableSchools)) {
        return;
      }
      const sId = ast.id || `std-${ast.numeroDocumento || ast.name}`;
      if (!hasExistingWithSameIdOrDoc(sId, ast.numeroDocumento || ast.registrationData?.numeroDocumento)) {
        mergedMap.set(sId, {
          id: sId,
          name: ast.name,
          gradeClass: ast.gradeClass || ast.registrationData?.classeEtapaModulo || '4ª Classe',
          room: ast.room || ast.registrationData?.sala || 'Sala 01',
          turma: ast.turma || ast.registrationData?.turma || 'Turma A',
          teacherName: 'Corpo Docente da Escola',
          guardianName: ast.guardianName || ast.registrationData?.encarregado || 'Encarregado de Educação',
          location: ast.location || ast.registrationData?.endereco || activeDirectorSchool?.name || 'Quêssua',
          hasDocuments: ast.hasDocuments,
          documentType: ast.documentType || ast.registrationData?.tipoDocumento || (ast.hasDocuments ? 'BI' : 'sem Documento'),
          numeroDocumento: ast.numeroDocumento || ast.registrationData?.numeroDocumento,
          dataNascimento: ast.dataNascimento || ast.registrationData?.dataNascimento,
          idade: ast.idade ?? ast.registrationData?.idade,
          albinismo: Boolean(ast.albinismo || ast.registrationData?.albinismo),
          condicaoMatricula: ast.condicaoMatricula || ast.registrationData?.condicaoMatricula,
          foto: ast.foto || ast.registrationData?.foto,
          anexoDocumentoNome: ast.anexoDocumentoNome || ast.registrationData?.anexoDocumentoNome,
          performanceScore: ast.performanceScore ?? 8.5,
          presenceRate: ast.presenceRate ?? 97.0,
          registrationData: ast.registrationData,
        });
      }
    });

    return Array.from(mergedMap.values());
  }, [students, detailedStudents, allStudents, activeDirectorSchool, availableSchools, syncTick]);

  // Filtered list strictly scoped to activeDirectorSchool
  const filteredStudents = useMemo(() => {
    return schoolScopedStudents.filter((s) => {
      const matchesSearch =
        s.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        s.gradeClass.toLowerCase().includes(searchQuery.toLowerCase()) ||
        s.room.toLowerCase().includes(searchQuery.toLowerCase()) ||
        s.guardianName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        s.teacherName.toLowerCase().includes(searchQuery.toLowerCase());

      const isAlbino = Boolean(s.albinismo || s.registrationData?.albinismo);
      const matchesDoc =
        docFilter === 'all' ||
        (docFilter === 'with-docs' && s.hasDocuments) ||
        (docFilter === 'without-docs' && !s.hasDocuments) ||
        (docFilter === 'albino' && isAlbino);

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

    const resolvedTargetSchool =
      resolveCanonicalSchool(availableSchools, {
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

    const ensuredId = newStudent.id || `std-${Date.now()}`;
    const studentDisplayName = newStudent.nomeCompleto || newStudent.name || '';
    const studentGrade = newStudent.classeEtapaModulo || newStudent.classe || newStudent.gradeClass || '4ª Classe';
    const studentRoom = newStudent.sala || newStudent.room || 'Sala 03';
    const studentTurma = newStudent.turma || 'Turma A';
    const studentGuardian = newStudent.encarregado || newStudent.guardianName || 'Encarregado Institucional';
    const studentLocation = newStudent.endereco || finalSchoolName || 'Zona Escolar Central';

    // Avoid redundant double-write if StudentRegistrationModal already persisted this exact canonical student
    const alreadyPersistedExact = Boolean(
      newStudent.id &&
        newStudent.escola === finalSchoolName &&
        (!finalSchoolId || newStudent.schoolId === finalSchoolId) &&
        getStoredStudents().some(
          (st) =>
            st.id === newStudent.id &&
            st.escola === finalSchoolName &&
            (!finalSchoolId || st.schoolId === finalSchoolId)
        )
    );

    const savedReg: StudentRegistrationData = alreadyPersistedExact
      ? {
          ...newStudent,
          id: ensuredId,
          name: studentDisplayName,
          nomeCompleto: studentDisplayName,
          escola: finalSchoolName,
          schoolId: finalSchoolId,
        }
      : saveStudent({
          ...newStudent,
          id: ensuredId,
          name: studentDisplayName,
          nomeCompleto: studentDisplayName,
          genero: newStudent.genero === 'M' ? 'M' : 'F',
          dataNascimento: newStudent.dataNascimento || '2016-05-10',
          idade: newStudent.idade || 10,
          tipoDocumento: (newStudent.tipoDocumento as any) || (hasDocs ? 'BI' : 'sem Documento'),
          numeroDocumento: newStudent.numeroDocumento,
          naturezaEscola: newStudent.naturezaEscola || 'Pública',
          tipoEscolaModalidade: newStudent.tipoEscolaModalidade || 'primario_regular',
          classeEtapaModulo: studentGrade,
          classe: newStudent.classe || studentGrade,
          turma: studentTurma,
          sala: studentRoom,
          escola: finalSchoolName,
          schoolId: finalSchoolId,
          condicaoMatricula: (newStudent.condicaoMatricula as any) || 'primeira_vez',
          alunoRepetente: newStudent.condicaoMatricula === 'repetente',
          encarregado: studentGuardian,
          telefone: newStudent.telefone || '+244 923 000 000',
          endereco: studentLocation,
        });

    const formatted: DirectorStudent & { escola?: string; schoolName?: string; schoolId?: string } = {
      id: savedReg.id || ensuredId,
      name: savedReg.nomeCompleto || savedReg.name,
      gradeClass: savedReg.classeEtapaModulo || savedReg.classe || studentGrade,
      room: savedReg.sala || studentRoom,
      turma: savedReg.turma || studentTurma,
      teacherName: 'Corpo Docente da Escola',
      guardianName: savedReg.encarregado || studentGuardian,
      location: savedReg.endereco || studentLocation,
      escola: savedReg.escola || finalSchoolName,
      schoolName: savedReg.escola || finalSchoolName,
      schoolId: savedReg.schoolId || finalSchoolId,
      hasDocuments: hasDocs,
      documentType: savedReg.tipoDocumento || (hasDocs ? 'BI' : 'sem Documento'),
      numeroDocumento: savedReg.numeroDocumento,
      dataNascimento: savedReg.dataNascimento,
      idade: savedReg.idade,
      albinismo: Boolean(savedReg.albinismo),
      condicaoMatricula: savedReg.condicaoMatricula,
      foto: savedReg.foto,
      anexoDocumentoNome: savedReg.anexoDocumentoNome,
      performanceScore: 0,
      presenceRate: 97.0,
      registrationData: savedReg,
    };

    setStudents((prev) => {
      const exists = prev.some((s) => s.id === formatted.id);
      if (exists) {
        return prev.map((s) => (s.id === formatted.id ? { ...s, ...formatted } : s));
      }
      return [formatted, ...prev];
    });
    setSelectedStudentId(formatted.id);
    setTurmaPdfClass(normalizeClasseName(savedReg.classeEtapaModulo || formatted.gradeClass) || '4ª Classe');
    setTurmaPdfTurma(normalizeTurmaName(formatted.turma) || 'Turma A');
    setSyncTick((t) => t + 1);

    if (onAddStudentGlobal) {
      const adminFormatted: AdminStudent = {
        id: formatted.id,
        name: formatted.name,
        gender: savedReg.genero === 'M' ? 'M' : 'F',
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
        albinismo: Boolean(savedReg.albinismo),
        condicaoMatricula: formatted.condicaoMatricula,
        foto: formatted.foto,
        anexoDocumentoNome: formatted.anexoDocumentoNome,
        performanceScore: formatted.performanceScore,
        schoolName: savedReg.escola || finalSchoolName,
        schoolId: savedReg.schoolId || finalSchoolId,
        schoolType: savedReg.naturezaEscola || 'Pública',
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
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-5 pb-24 sm:py-12">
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

            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full md:w-auto min-w-0">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 min-w-0">
                <button
                  type="button"
                  id="btn-matricular-aluno-topo"
                  onClick={() => setIsModalOpen(true)}
                  className="w-full sm:w-auto bg-[#f75142] hover:bg-[#e04436] text-white font-black text-xs uppercase tracking-wider px-4 py-2.5 min-h-[42px] rounded-xl transition-all duration-200 cursor-pointer shadow-sm hover:shadow active:scale-95 flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>Matricular Aluno</span>
                </button>
                {!isSchoolBoundUser && availableSchools.length > 1 && (
                  <select
                    value={activeDirectorSchool?.id || ''}
                    onChange={(e) => {
                      setSelectedDirectorSchoolId(e.target.value);
                      setActiveDirectorSchoolId(e.target.value);
                    }}
                    className="w-full sm:w-auto max-w-full text-xs font-bold bg-slate-50 border border-slate-200 text-slate-800 rounded-xl px-3 py-2.5 min-h-[42px] focus:outline-none focus:ring-2 focus:ring-[#0b3d5c] cursor-pointer truncate"
                    title="Alternar escola da Direção Escolar"
                  >
                    {availableSchools.map((sc) => (
                      <option key={sc.id} value={sc.id}>
                        Escola: {sc.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
                <div className="px-2 sm:px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-center min-w-0">
                  <span className="block text-[9px] font-semibold uppercase text-slate-500 truncate">Declarados</span>
                  <span className="text-sm font-bold text-slate-900 tabular-nums">{directorSchoolQuota.declaredTotal}</span>
                </div>
                <div className="px-2 sm:px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-center min-w-0">
                  <span className="block text-[9px] font-semibold uppercase text-slate-500 truncate">Cadastrados</span>
                  <span className="text-sm font-bold text-slate-900 tabular-nums">{directorSchoolQuota.registeredCount}</span>
                </div>
                <div className="px-2 sm:px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-center min-w-0">
                  <span className="block text-[9px] font-semibold uppercase text-slate-500 truncate">Feminino</span>
                  <span className="text-sm font-bold text-slate-900 tabular-nums">{directorSchoolQuota.registeredFemaleCount}</span>
                </div>
                <div className="px-2 sm:px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-center min-w-0">
                  <span className="block text-[9px] font-semibold uppercase text-slate-500 truncate">Masculino</span>
                  <span className="text-sm font-bold text-slate-900 tabular-nums">{directorSchoolQuota.registeredMaleCount}</span>
                </div>
                <div className="px-2 sm:px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-center min-w-0">
                  <span className="block text-[9px] font-semibold uppercase text-slate-500 truncate">Albinismo</span>
                  <span className="text-sm font-bold text-slate-900 tabular-nums">{directorSchoolQuota.registeredAlbinoCount}</span>
                </div>
                <div className="px-2 sm:px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-center min-w-0">
                  <span className="block text-[9px] font-semibold uppercase text-slate-500 truncate">Pendentes</span>
                  <span className="text-sm font-bold text-slate-900 tabular-nums">{directorSchoolQuota.pendingCount}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Filter Bar: Filtro: Alunos, Search, PDF A-Z, Matricular Aluno button */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4 mb-8 bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-2xs">
          {/* Left: Filtro Dropdown */}
          <div className="relative">
            <button
              onClick={() => setFilterDropdownOpen((prev) => !prev)}
              className="w-full md:w-auto inline-flex items-center justify-between md:justify-start gap-2 bg-slate-100 hover:bg-slate-200 text-slate-800 px-4 py-2.5 min-h-[42px] rounded-xl text-xs font-black uppercase tracking-wider transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <Filter className="w-3.5 h-3.5 text-[#f75142] shrink-0" />
                <span className="truncate">
                  Filtro: {docFilter === 'all' ? 'Alunos' : docFilter === 'with-docs' ? 'Com Documentos' : docFilter === 'without-docs' ? 'Sem Documentos' : 'Com Albinismo'}
                </span>
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            </button>

            {filterDropdownOpen && (
              <div className="absolute top-full left-0 mt-2 w-full sm:w-56 bg-white rounded-xl shadow-xl border border-slate-200 py-2 z-30 animate-in fade-in">
                <button
                  onClick={() => {
                    setDocFilter('all');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2.5 text-xs font-semibold hover:bg-slate-50 text-slate-700"
                >
                  Todos os Alunos ({schoolScopedStudents.length})
                </button>
                <button
                  onClick={() => {
                    setDocFilter('with-docs');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2.5 text-xs font-semibold hover:bg-slate-50 text-slate-700 flex items-center justify-between"
                >
                  <span>Com Documentos</span>
                  <span className="text-xs text-slate-500 font-semibold tabular-nums">{schoolScopedStudents.filter((s) => s.hasDocuments).length}</span>
                </button>
                <button
                  onClick={() => {
                    setDocFilter('without-docs');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2.5 text-xs font-semibold hover:bg-slate-50 text-slate-700 flex items-center justify-between"
                >
                  <span>Sem Documentos</span>
                  <span className="text-xs text-slate-500 font-semibold tabular-nums">{schoolScopedStudents.filter((s) => !s.hasDocuments).length}</span>
                </button>
                <button
                  onClick={() => {
                    setDocFilter('albino');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2.5 text-xs font-semibold hover:bg-slate-50 text-slate-700 flex items-center justify-between"
                >
                  <span>Com Albinismo</span>
                  <span className="text-xs text-slate-500 font-semibold tabular-nums">
                    {schoolScopedStudents.filter((s) => Boolean(s.albinismo || s.registrationData?.albinismo)).length}
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Middle: Search input */}
          <div className="flex-1 md:max-w-lg relative min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Pesquisar aluno por nome, classe, encarregado ou sala..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2.5 min-h-[42px] rounded-xl border border-slate-200 focus:border-[#f75142] focus:ring-2 focus:ring-[#f75142]/20 outline-none text-xs text-slate-800 placeholder:text-slate-400 transition-all bg-white"
            />
          </div>

          {/* Right: Actions */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
            <button
              id="btn-baixar-listas-turma-director"
              onClick={() => setIsTurmaPdfModalOpen(true)}
              className="w-full sm:w-auto bg-slate-100 hover:bg-slate-200 text-slate-800 font-black text-xs uppercase tracking-wider px-4 py-2.5 min-h-[42px] rounded-xl transition-all duration-200 cursor-pointer border border-slate-200 flex items-center justify-center gap-2 shadow-2xs hover:shadow-xs active:scale-95 text-center"
              title="Baixar listas de alunos por turma em PDF organizadas de A a Z"
            >
              <FileDown className="w-4 h-4 text-[#f75142] shrink-0" />
              <span>Listas PDF A-Z</span>
            </button>

            <button
              id="btn-cadastrar-aluno"
              onClick={() => setIsModalOpen(true)}
              className="w-full sm:w-auto bg-[#f75142] hover:bg-[#e04436] text-white font-black text-xs uppercase tracking-wider px-5 py-2.5 min-h-[42px] rounded-xl transition-all duration-200 cursor-pointer shadow-sm hover:shadow active:scale-95 flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Matricular Aluno</span>
            </button>
          </div>
        </div>

        {/* Informações do Aluno - Sem cards pesados, mantendo organização e máxima legibilidade */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 mb-8 shadow-xs">
          {/* Header com dados do aluno e seletor rápido */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 mb-5 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 flex items-center justify-center">
                <GraduationCap className="w-4 h-4" />
              </div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">
                Ficha do Aluno Selecionado
              </h3>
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
                  className={`text-[11px] font-semibold px-2.5 py-1 rounded-md border ${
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
              {/* Grid de Informações: 8 colunas organizadas sem cartões pesados */}
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-y-4 gap-x-5">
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

                {/* 2. Albinismo */}
                <div className="flex flex-col">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
                    Albinismo
                  </span>
                  <span className="text-sm font-black text-slate-900">
                    {currentStudent.albinismo || currentStudent.registrationData?.albinismo ? 'Sim' : 'Não'}
                  </span>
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

        {/* Second Row: Métricas e Indicadores da Unidade */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-100">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-900">
              Métricas Consolidadas da Turma & Regularização
            </h4>
            <span className="text-[11px] font-semibold text-slate-500">
              Ano Lectivo 2026 / 2027
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 pt-1">
            {/* 1. Alunos com Documentos */}
            <div
              className="flex flex-col justify-between cursor-pointer group"
              onClick={() => {
                setDocFilter('with-docs');
                document.getElementById('director-students-table')?.scrollIntoView({ behavior: 'smooth' });
              }}
            >
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1 block group-hover:text-slate-900 transition-colors">
                  Com Documentos
                </span>
                <div className="flex items-baseline gap-2 mt-0.5 tabular-nums">
                  <span className="text-3xl font-bold text-slate-900 tracking-tight">
                    {schoolScopedStudents.filter((s) => s.hasDocuments).length}
                  </span>
                  <span className="text-xs text-emerald-700 font-semibold">
                    {schoolScopedStudents.length > 0 ? `${Math.round((schoolScopedStudents.filter((s) => s.hasDocuments).length / schoolScopedStudents.length) * 100)}%` : '0%'}
                  </span>
                </div>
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
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1 block group-hover:text-slate-900 transition-colors">
                  Sem Documentos
                </span>
                <div className="flex items-baseline gap-2 mt-0.5 tabular-nums">
                  <span className="text-3xl font-bold text-slate-900 tracking-tight">
                    {schoolScopedStudents.filter((s) => !s.hasDocuments).length}
                  </span>
                  <span className="text-xs text-amber-700 font-semibold">
                    {schoolScopedStudents.length > 0 ? `${Math.round((schoolScopedStudents.filter((s) => !s.hasDocuments).length / schoolScopedStudents.length) * 100)}%` : '0%'}
                  </span>
                </div>
              </div>
            </div>

            {/* 3. Desempenho Geral */}
            <div className="flex flex-col justify-between">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1 block">
                  Desempenho Geral
                </span>
                <div className="flex items-baseline gap-1.5 mt-0.5 tabular-nums">
                  <span className="text-3xl font-bold text-slate-900 tracking-tight">
                    {currentStudent ? String(currentStudent.performanceScore || '0.0') : '0.0'}
                  </span>
                  <span className="text-xs text-slate-500 font-medium">/ 10 valores</span>
                </div>
              </div>
            </div>

            {/* 4. Presença dos Alunos */}
            <div className="flex flex-col justify-between">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1 block">
                  Assiduidade
                </span>
                <div className="flex items-baseline gap-1.5 mt-0.5 tabular-nums">
                  <span className="text-3xl font-bold text-slate-900 tracking-tight">
                    {currentStudent ? `${currentStudent.presenceRate || 0}%` : '0%'}
                  </span>
                  <span className="text-xs text-slate-500 font-medium">presença média</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Lista Completa de Alunos Matriculados na Escola */}
        <div
          id="director-students-table"
          className="mt-8 bg-white rounded-2xl border border-slate-200 overflow-hidden"
        >
          <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50/50">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-900 tabular-nums">
              Alunos Matriculados ({filteredStudents.length})
            </h4>
            <span className="text-xs font-semibold text-slate-600">
              {directorSchoolQuota.schoolName}
            </span>
          </div>

          {filteredStudents.length === 0 ? (
            <div className="py-10 px-4 text-center text-slate-500">
              <GraduationCap className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-bold text-slate-700">
                {schoolScopedStudents.length === 0
                  ? 'Nenhum aluno cadastrado nesta escola ainda'
                  : 'Nenhum aluno encontrado para os filtros aplicados'}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                {schoolScopedStudents.length === 0
                  ? 'Utilize o botão "Cadastrar" acima para matricular alunos nesta unidade escolar.'
                  : 'Limpe a pesquisa ou altere o filtro de documentação para visualizar todos os alunos.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 text-slate-500 font-bold text-[10px] uppercase tracking-wider border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4">Aluno(a)</th>
                    <th className="py-3 px-4">Classe & Turma</th>
                    <th className="py-3 px-4">Sala</th>
                    <th className="py-3 px-4">Albinismo</th>
                    <th className="py-3 px-4">Encarregado</th>
                    <th className="py-3 px-4">Documentação</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStudents.map((st) => {
                    const isSelected = currentStudent?.id === st.id;
                    const isAlbino = Boolean(st.albinismo || st.registrationData?.albinismo);
                    return (
                      <tr
                        key={st.id}
                        onClick={() => setSelectedStudentId(st.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-[#fef2f1]/60' : 'hover:bg-slate-50/80'
                        }`}
                      >
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5">
                            {st.foto ? (
                              <img
                                src={st.foto}
                                alt={st.name}
                                className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
                              />
                            ) : (
                              <div className="w-8 h-8 rounded-full bg-[#002133] text-white flex items-center justify-center font-bold text-xs shrink-0">
                                {(st.name || 'A').charAt(0).toUpperCase()}
                              </div>
                            )}
                            <div>
                              <span className="font-bold text-slate-900 block">{st.name}</span>
                              <span className="text-[10px] text-slate-500">
                                {st.registrationData?.codigoMatricula || st.id}
                                {st.idade ? ` • ${st.idade} anos` : ''}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-bold text-slate-800 block">{st.gradeClass || '---'}</span>
                          <span className="text-[10px] text-slate-500">{st.turma || 'Turma A'}</span>
                        </td>
                        <td className="py-3 px-4 font-semibold text-slate-700">
                          {st.room || 'Sala 01'}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                              isAlbino
                                ? 'bg-[#002133] text-white border-[#002133]'
                                : 'bg-slate-50 text-slate-600 border-slate-200'
                            }`}
                          >
                            {isAlbino ? 'Sim' : 'Não'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-700 font-medium">
                          {st.guardianName || '---'}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              st.hasDocuments
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-rose-50 text-rose-700 border-rose-200'
                            }`}
                          >
                            {st.hasDocuments ? st.documentType || 'BI' : 'Sem Documento'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedStudentId(st.id);
                                setIsDetailModalOpen(true);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold cursor-pointer transition-colors"
                            >
                              Ficha
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedStudentId(st.id);
                                setEditingStudent(getRegistrationDataFromDirectorStudent(st));
                                setIsEditModalOpen(true);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold border border-slate-200 cursor-pointer transition-colors"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => setStudentToDelete({ id: st.id, name: st.name })}
                              className="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold border border-rose-200 cursor-pointer transition-colors"
                              title="Apagar aluno"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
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
        </div>
      </div>

      {/* Registration Modal */}
      <DirectorRegistrationModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        entityType="alunos"
        onSuccess={handleCreateSuccess}
        schoolName={activeDirectorSchool?.name || currentUser?.schoolName || directorSchoolQuota.schoolName}
        schoolId={activeDirectorSchool?.id || currentUser?.schoolId}
        schools={activeDirectorSchool ? [activeDirectorSchool] : availableSchools}
        lockSchool={isSchoolBoundUser || Boolean(activeDirectorSchool)}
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
            const next = prev.filter((s) => s.id !== st.id);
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
        onSuccess={(updated) => {
          if (updated) {
            handleCreateSuccess(updated);
          }
          setIsEditModalOpen(false);
          setEditingStudent(null);
        }}
        schoolName={editingStudent?.escola || activeDirectorSchool?.name || currentUser?.schoolName || directorSchoolQuota.schoolName || ''}
        schoolId={editingStudent?.schoolId || activeDirectorSchool?.id || currentUser?.schoolId}
        schools={activeDirectorSchool ? [activeDirectorSchool] : availableSchools}
        lockSchool={isSchoolBoundUser || Boolean(activeDirectorSchool)}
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
