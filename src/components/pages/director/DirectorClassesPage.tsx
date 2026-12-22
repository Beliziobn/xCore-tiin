import React, { useState, useMemo, useEffect } from 'react';
import { Search, Plus, Filter, BookOpen, Layers, Users, ChevronDown, CheckCircle2, Award, Ban, AlertCircle, FileDown, Edit3 } from 'lucide-react';
import { Hero } from '../../Hero';
import { directorClassesData as initialClasses, directorTeachersData as initialTeachers } from '../../../data/directorData';
import { DirectorRegistrationModal } from './DirectorRegistrationModal';
import { TurmaStudentListPdfModal } from '../../modals/TurmaStudentListPdfModal';
import { DirectorTurmaGradeLaunchModal } from '../../modals/DirectorTurmaGradeLaunchModal';
import type { AdminTeacher, DirectorClass, DirectorTeacher, UserAccount } from '../../../types';
import { StatCardItem } from '../../StatCardItem';
import { MAX_TURMA_CAPACITY } from '../../../data/classesConfig';
import {
  canDirectorOrSubdirectorLaunchGrades,
  getDisciplinasForClass,
  getGradingScaleForClass,
} from '../../../utils/miniPautaStorage';
import { saveClassToFirestore } from '../../../utils/firestoreSync';
import {
  assignResponsibleTeacherToClassTurma,
  getOrInitializeSchoolClasses,
  getStoredTeachers,
  isSameCanonicalTeacher,
  isSubdirectorOrNonTeachingRole,
  getEffectiveTeacherAssignments,
  getTeacherAssignmentTimestamp,
  resolveLatestAssignedTurmas,
} from '../../../utils/teacherStorage';
import { normalizeClasseName, normalizeTurmaName } from '../../../utils/turmaStudentsService';
import {
  areSameCanonicalSchool,
  doesTeacherBelongToSchool,
  isPlaceholderSchoolName,
  resolveCanonicalSchool,
} from '../../../utils/schoolMatcher';
import type { AdminSchool } from '../../../types';

interface DirectorClassesPageProps {
  onOpenGetStarted: () => void;
  isLoggedIn?: boolean;
  onNavigateToPautas?: (classe?: string, turma?: string) => void;
  onTeacherUpdated?: (teacher: AdminTeacher) => void;
  schoolName?: string;
  currentUser?: UserAccount | null;
}

export const DirectorClassesPage: React.FC<DirectorClassesPageProps> = ({
  onOpenGetStarted,
  isLoggedIn,
  onNavigateToPautas,
  onTeacherUpdated,
  schoolName = '',
  currentUser = null,
}) => {
  const [classesList, setClassesList] = useState<DirectorClass[]>(() =>
    getOrInitializeSchoolClasses(schoolName)
  );
  const [selectedClassId, setSelectedClassId] = useState<string>(classesList[0]?.id || '');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCycle, setFilterCycle] = useState<string>('all');
  const [filterDropdownOpen, setFilterDropdownOpen] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);
  const [pdfModalClass, setPdfModalClass] = useState<string>('');
  const [pdfModalTurma, setPdfModalTurma] = useState<string>('');
  const [gradeLaunchTarget, setGradeLaunchTarget] = useState<{
    classe: string;
    turma: string;
    sala: string;
    turno: 'Manhã' | 'Tarde' | 'Noite';
    responsibleTeacherId?: string;
    responsibleTeacherName?: string;
  } | null>(null);
  const [redefineToast, setRedefineToast] = useState<string | null>(null);
  const canLaunchGradesByTurma = canDirectorOrSubdirectorLaunchGrades(currentUser);

  const [rawTeachers, setRawTeachers] = useState<DirectorTeacher[]>(() => {
    try {
      const raw = localStorage.getItem('ucore_director_teachers_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return initialTeachers;
  });

  useEffect(() => {
    const nextClasses = getOrInitializeSchoolClasses(schoolName);
    setClassesList(nextClasses);
    setSelectedClassId((prev) =>
      nextClasses.some((c) => c.id === prev) ? prev : nextClasses[0]?.id || ''
    );
    const handleSync = () => {
      setClassesList(getOrInitializeSchoolClasses(schoolName));
      try {
        const savedTeachers = localStorage.getItem('ucore_director_teachers_v1');
        if (savedTeachers) {
          const parsedTeachers = JSON.parse(savedTeachers);
          if (Array.isArray(parsedTeachers) && parsedTeachers.length > 0) {
            setRawTeachers(parsedTeachers);
          }
        }
      } catch {}
    };
    window.addEventListener('sigre-data-synced', handleSync);
    window.addEventListener('ucore-teachers-updated', handleSync);
    window.addEventListener('ucore-students-updated', handleSync);
    window.addEventListener('storage', handleSync);
    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel('sigre_realtime_channel');
        bc.onmessage = (ev) => {
          if (ev?.data?.type === 'TEACHER_ASSIGNMENTS_UPDATED') {
            handleSync();
          }
        };
      } catch {}
    }
    return () => {
      window.removeEventListener('sigre-data-synced', handleSync);
      window.removeEventListener('ucore-teachers-updated', handleSync);
      window.removeEventListener('ucore-students-updated', handleSync);
      window.removeEventListener('storage', handleSync);
      if (bc) {
        try {
          bc.close();
        } catch {}
      }
    };
  }, [schoolName]);

  const schoolTeachers = useMemo(() => {
    const targetSchoolName = (schoolName || '').trim();
    if (!targetSchoolName || isPlaceholderSchoolName(targetSchoolName)) return [];

    let allSchools: AdminSchool[] = [];
    try {
      const rawSc = localStorage.getItem('ucore_admin_schools');
      if (rawSc) {
        const parsed = JSON.parse(rawSc);
        if (Array.isArray(parsed)) allSchools = parsed;
      }
    } catch {}
    const targetSchoolObj: AdminSchool =
      resolveCanonicalSchool(allSchools, { schoolName: targetSchoolName }) ||
      ({ id: '', name: targetSchoolName } as AdminSchool);

    const mergedList: DirectorTeacher[] = [];
    const upsertDirCandidate = (cand: DirectorTeacher) => {
      if (!cand || !cand.name) return;
      if (String(cand.status || 'Ativo').toLowerCase() === 'inativo') return;
      const idx = mergedList.findIndex((existing) => isSameCanonicalTeacher(existing, cand));
      if (idx < 0) {
        const isNonTeaching = isSubdirectorOrNonTeachingRole(cand);
        const effAsg = isNonTeaching ? [] : getEffectiveTeacherAssignments(cand);
        const primaryAsg = effAsg[0];
        const asgTs = getTeacherAssignmentTimestamp(cand);
        mergedList.push({
          ...cand,
          status: cand.status || 'Ativo',
          gradeClass: isNonTeaching ? cand.gradeClass : primaryAsg ? primaryAsg.gradeClass : 'Sem turma atribuída',
          room: isNonTeaching ? cand.room : primaryAsg ? primaryAsg.room : 'A definir',
          turma: isNonTeaching ? cand.turma : primaryAsg ? primaryAsg.turma : '---',
          assignedTurmas: effAsg,
          _clearAssignments: isNonTeaching ? true : effAsg.length === 0,
          ...(asgTs > 0 ? { _assignmentsUpdatedAt: asgTs } : {}),
        });
      } else {
        const prev = mergedList[idx];
        const latestAssignments = resolveLatestAssignedTurmas(prev, cand);
        const primaryAsg = latestAssignments.assignedTurmas[0];
        const isNonTeaching = isSubdirectorOrNonTeachingRole(cand) || isSubdirectorOrNonTeachingRole(prev);
        const baseReg = cand.registrationData || prev.registrationData;
        mergedList[idx] = {
          ...prev,
          ...cand,
          id: prev.id || cand.id,
          schoolId: cand.schoolId || prev.schoolId,
          status: cand.status || prev.status || 'Ativo',
          gradeClass: isNonTeaching
            ? cand.gradeClass || prev.gradeClass
            : primaryAsg
              ? primaryAsg.gradeClass
              : 'Sem turma atribuída',
          room: isNonTeaching
            ? cand.room || prev.room
            : primaryAsg
              ? primaryAsg.room
              : 'A definir',
          turma: isNonTeaching
            ? cand.turma || prev.turma
            : primaryAsg
              ? primaryAsg.turma
              : '---',
          assignedTurmas: isNonTeaching ? [] : latestAssignments.assignedTurmas,
          _clearAssignments: isNonTeaching ? true : latestAssignments._clearAssignments,
          _assignmentsUpdatedAt: latestAssignments._assignmentsUpdatedAt,
          _updatedAt: Math.max(
            Number((prev as any)._updatedAt || 0),
            Number((cand as any)._updatedAt || 0),
            latestAssignments._assignmentsUpdatedAt
          ),
          registrationData: baseReg
            ? {
                ...baseReg,
                assignedTurmas: isNonTeaching ? [] : latestAssignments.assignedTurmas,
                _clearAssignments: isNonTeaching ? true : latestAssignments._clearAssignments,
                ...(latestAssignments._assignmentsUpdatedAt > 0
                  ? { _assignmentsUpdatedAt: latestAssignments._assignmentsUpdatedAt }
                  : {}),
              }
            : undefined,
        };
      }
    };

    rawTeachers.forEach((t) => {
      if (t && t.id) upsertDirCandidate(t);
    });
    try {
      getStoredTeachers().forEach((dt) => {
        if (!dt || !dt.id) return;
        const effectiveAsg = getEffectiveTeacherAssignments(dt);
        const firstAssigned = effectiveAsg[0];
        upsertDirCandidate({
          id: dt.id,
          name: dt.nomeCompleto,
          schoolName: dt.nomeEscola,
          schoolId: dt.escolaId,
          gradeClass: firstAssigned?.gradeClass || 'Sem turma atribuída',
          room: firstAssigned?.room || 'A definir',
          turma: firstAssigned?.turma || '---',
          directorName: 'Diretor de Escola',
          location: dt.municipioEscola || 'Quêssua',
          subject: firstAssigned?.subject || dt.disciplinas || 'Ensino Geral',
          presenceRate: 99,
          shift: firstAssigned?.shift || dt.primaryShift || 'Manhã',
          status: dt.status || 'Ativo',
          email: dt.email,
          phone: dt.telefone,
          assignedTurmas: effectiveAsg,
          _clearAssignments: effectiveAsg.length === 0,
          _assignmentsUpdatedAt: (dt as any)._assignmentsUpdatedAt || (dt as any)._updatedAt || 0,
          _updatedAt: (dt as any)._updatedAt || (dt as any)._assignmentsUpdatedAt || 0,
          registrationData: dt,
          schedule: [],
        });
      });
    } catch {}

    return mergedList.filter((t) =>
      doesTeacherBelongToSchool(t, targetSchoolObj, allSchools.length > 0 ? allSchools : undefined)
    );
  }, [rawTeachers, schoolName]);

  const handleAssignTeacherToTurma = (params: {
    gradeClass: string;
    turma: string;
    room: string;
    shift: 'Manhã' | 'Tarde' | 'Integral';
    newTeacherId: string;
  }) => {
    const isUnassigning = !params.newTeacherId;
    const chosenTeacher = isUnassigning
      ? undefined
      : schoolTeachers.find((t) => t.id === params.newTeacherId);
    if (!isUnassigning && !chosenTeacher) return;

    if (chosenTeacher && isSubdirectorOrNonTeachingRole(chosenTeacher)) {
      setRedefineToast(
        `Ação não permitida: "${chosenTeacher.name}" exerce cargo de Subdirector(a) de Escola e não pode receber atribuição de turma.`
      );
      setTimeout(() => setRedefineToast(null), 4000);
      return;
    }

    const prevSnapshot = new Map<string, string>();
    schoolTeachers.forEach((t) => {
      prevSnapshot.set(
        t.id,
        JSON.stringify(getEffectiveTeacherAssignments(t).map((a) => `${a.gradeClass}|${a.turma}`))
      );
    });

    const updatedTeachers = assignResponsibleTeacherToClassTurma({
      gradeClass: params.gradeClass,
      turma: params.turma,
      room: params.room,
      shift: params.shift,
      subject: chosenTeacher?.subject || 'Regente (Todas as Disciplinas)',
      newTeacherId: params.newTeacherId || '',
      allSchoolTeachers: schoolTeachers,
      authorName: 'Diretor de Escola',
    });

    setRawTeachers((prev) => {
      const byId = new Map<string, DirectorTeacher>();
      prev.forEach((t) => {
        if (t && t.id) byId.set(t.id, t);
      });
      updatedTeachers.forEach((t) => {
        if (t && t.id) byId.set(t.id, t);
      });
      return Array.from(byId.values());
    });
    setClassesList(getOrInitializeSchoolClasses(schoolName));

    if (onTeacherUpdated) {
      updatedTeachers.forEach((updatedT) => {
        const afterSig = JSON.stringify(
          getEffectiveTeacherAssignments(updatedT).map((a) => `${a.gradeClass}|${a.turma}`)
        );
        if (prevSnapshot.get(updatedT.id) !== afterSig || updatedT.id === params.newTeacherId) {
          onTeacherUpdated({
            id: updatedT.id,
            name: updatedT.name,
            phone: updatedT.phone || '+244 923 000 000',
            subject: updatedT.subject,
            gradeClass: updatedT.gradeClass,
            room: updatedT.room,
            schoolName: updatedT.schoolName || schoolName,
            schoolId: updatedT.schoolId,
            location: updatedT.location || 'Quêssua',
            turma: updatedT.turma,
            category: updatedT.registrationData?.funcaoCategoria || 'Professor Primário Efetivo',
            presenceRate: updatedT.presenceRate,
            assignedTurmas: updatedT.assignedTurmas,
            _clearAssignments: updatedT._clearAssignments,
            _assignmentsUpdatedAt: updatedT._assignmentsUpdatedAt,
            _updatedAt: updatedT._updatedAt,
            registrationData: updatedT.registrationData,
          });
        }
      });
    }

    setRedefineToast(
      isUnassigning
        ? `Turma ${params.gradeClass} (${params.turma}) desvinculada — agora está disponível para atribuição.`
        : `Turma ${params.gradeClass} (${params.turma}) atribuída exclusivamente ao(à) Prof. ${chosenTeacher!.name}!`
    );
    setTimeout(() => setRedefineToast(null), 4000);
  };

  // Filtered classes
  const filteredClasses = useMemo(() => {
    return classesList.filter((c) => {
      const matchesSearch =
        c.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        c.room.toLowerCase().includes(searchQuery.toLowerCase()) ||
        c.teachers.some((t) => t.toLowerCase().includes(searchQuery.toLowerCase()));

      let matchesCycle = true;
      if (filterCycle === 'primario') {
        matchesCycle = ['1ª Classe', '2ª Classe', '3ª Classe', '4ª Classe'].includes(c.name);
      } else if (filterCycle === 'secundario') {
        matchesCycle = ['5ª Classe', '6ª Classe', '7ª Classe', '8ª Classe', '9ª Classe'].includes(c.name);
      } else if (filterCycle === 'modulo') {
        matchesCycle = c.category === 'modulo' || c.name.startsWith('Módulo');
      } else if (filterCycle === 'praeer') {
        matchesCycle = c.category === 'praeer' || c.name.startsWith('PRAEER');
      }

      return matchesSearch && matchesCycle;
    });
  }, [classesList, searchQuery, filterCycle]);

  const currentClass =
    classesList.find((c) => c.id === selectedClassId) || filteredClasses[0] || classesList[0] || null;

  const handleCreateSuccess = (newClass: any) => {
    const normClassName = normalizeClasseName(newClass.gradeClass) || newClass.gradeClass;
    const normTurma = normalizeTurmaName(newClass.turma || 'Turma A');
    const cleanSchool = (schoolName || '').trim();
    const formatted: DirectorClass = {
      id: newClass.id,
      name: normClassName,
      schoolName: cleanSchool && !isPlaceholderSchoolName(cleanSchool) ? cleanSchool : undefined,
      category: normClassName?.startsWith('Módulo') ? 'modulo' : normClassName?.startsWith('PRAEER') ? 'praeer' : 'regular',
      period: newClass.period === 'Tarde' ? 'Tarde' : 'Manhã e Tarde',
      room: newClass.room || 'A definir',
      studentCount: newClass.studentCount || 0,
      teachers: [],
      turmas: [normTurma],
      turmasDetails: [
        { name: normTurma, studentCount: 0, maxCapacity: 45, shift: newClass.period === 'Tarde' ? 'Tarde' : 'Manhã', room: newClass.room || 'A definir', isFull: false },
      ],
    };
    setClassesList((prev) => {
      const nextSchool = [formatted, ...prev.filter((c) => c.id !== formatted.id)];
      try {
        const rawAll = localStorage.getItem('ucore_director_classes');
        const parsedAll: DirectorClass[] = rawAll ? JSON.parse(rawAll) : [];
        const otherSchools = Array.isArray(parsedAll)
          ? parsedAll.filter(
              (c) =>
                c &&
                c.id !== formatted.id &&
                !(
                  formatted.schoolName &&
                  c.schoolName &&
                  areSameCanonicalSchool({ name: c.schoolName }, { name: formatted.schoolName })
                )
            )
          : [];
        const mergedAll = [...nextSchool, ...otherSchools];
        localStorage.setItem('ucore_director_classes', JSON.stringify(mergedAll));
        localStorage.setItem('sigre_director_classes', JSON.stringify(mergedAll));
      } catch {}
      return nextSchool;
    });
    saveClassToFirestore(formatted).catch(() => {});
    setSelectedClassId(formatted.id);
  };

  return (
    <div id="director-classes-page" className="w-full min-h-screen bg-[#f7f3f3]">
      {/* Hero: "Minhas Classes" matching 20.png */}
      <Hero
        onOpenGetStarted={onOpenGetStarted}
        isLoggedIn={isLoggedIn}
        customTitle="Minhas Classes"
        customSubtitle=""
      />

      {/* Main Content Area */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        {redefineToast && (
          <div className="mb-6 p-3.5 sm:p-4 bg-emerald-50 border border-emerald-200 rounded-2xl flex flex-wrap sm:flex-nowrap items-start sm:items-center justify-between gap-2 shadow-2xs animate-in fade-in">
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5 sm:mt-0" />
              <span className="text-xs sm:text-sm font-bold text-emerald-950 break-words">{redefineToast}</span>
            </div>
            <button
              type="button"
              onClick={() => setRedefineToast(null)}
              className="text-xs font-bold text-emerald-700 hover:text-emerald-900 shrink-0 cursor-pointer"
            >
              Fechar
            </button>
          </div>
        )}
        {/* Filter Bar matching 20.png: Filtro: classes v, Search, Cadastrar button */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 sm:gap-4 mb-8 bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-2xs">
          {/* Left: Filtro Dropdown */}
          <div className="relative">
            <button
              onClick={() => setFilterDropdownOpen((prev) => !prev)}
              className="w-full md:w-auto min-h-[42px] inline-flex items-center justify-between md:justify-start gap-2 bg-slate-100 hover:bg-slate-200 text-slate-800 px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 min-w-0 truncate">
                <Filter className="w-3.5 h-3.5 text-[#f75142] shrink-0" />
                <span className="truncate">
                  Filtro: {
                    filterCycle === 'all' ? 'Todas as Classes' :
                    filterCycle === 'primario' ? '1ª à 4ª Classe' :
                    filterCycle === 'secundario' ? '5ª à 9ª Classe' :
                    filterCycle === 'modulo' ? 'Módulos 1, 2 e 3' :
                    'PRAEER Etapas 1, 2 e 3'
                  }
                </span>
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            </button>

            {filterDropdownOpen && (
              <div className="absolute top-full left-0 mt-2 w-full md:w-64 bg-white rounded-xl shadow-xl border border-slate-200 py-2 z-30 animate-in fade-in">
                <button
                  onClick={() => {
                    setFilterCycle('all');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-slate-50 text-slate-700"
                >
                  Todas as Classes e Módulos
                </button>
                <button
                  onClick={() => {
                    setFilterCycle('primario');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-slate-50 text-slate-700"
                >
                  Ensino Primário (1ª à 4ª Classe)
                </button>
                <button
                  onClick={() => {
                    setFilterCycle('secundario');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-slate-50 text-slate-700"
                >
                  Ensino Secundário (5ª à 9ª Classe)
                </button>
                <button
                  onClick={() => {
                    setFilterCycle('modulo');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-slate-50 text-slate-700"
                >
                  Módulos de Aceleração (1, 2 e 3)
                </button>
                <button
                  onClick={() => {
                    setFilterCycle('praeer');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-slate-50 text-slate-700"
                >
                  PRAEER (Etapa 1, 2 e 3)
                </button>
              </div>
            )}
          </div>

          {/* Middle: Search input */}
          <div className="flex-1 md:max-w-lg relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Pesquisar classe por nome, sala ou professor regente..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full min-h-[42px] pl-9 pr-4 py-2.5 rounded-xl border border-slate-200 focus:border-[#f75142] focus:ring-2 focus:ring-[#f75142]/20 outline-none text-xs text-slate-800 placeholder:text-slate-400 transition-all bg-white"
            />
          </div>

          {/* Actions */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
            {onNavigateToPautas && (
              <button
                id="btn-abrir-central-pautas-director"
                onClick={() =>
                  onNavigateToPautas(
                    currentClass?.name || '4ª Classe',
                    currentClass?.turmas?.[0] || 'Turma A'
                  )
                }
                className="w-full sm:w-auto min-h-[42px] bg-[#002133] hover:bg-[#00314d] text-white font-semibold text-xs px-4 py-2.5 rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-2"
                title="Abrir aba de Mini-Pautas dos Professores (Iº, IIº, IIIº Trimestre) e Pauta Final por Turma"
              >
                <Award className="w-4 h-4 shrink-0" />
                <span>Mini-Pautas & Pauta Final</span>
              </button>
            )}

            <button
              id="btn-baixar-listas-pdf-director"
              onClick={() => {
                setPdfModalClass(currentClass?.name || '4ª Classe');
                setPdfModalTurma('Turma A');
                setIsPdfModalOpen(true);
              }}
              className="w-full sm:w-auto min-h-[42px] bg-white hover:bg-slate-50 text-slate-800 font-semibold text-xs px-4 py-2.5 rounded-xl transition-colors cursor-pointer border border-slate-200 flex items-center justify-center gap-2"
              title="Baixar lista de alunos de qualquer turma em PDF organizada de A a Z"
            >
              <FileDown className="w-4 h-4 text-slate-600 shrink-0" />
              <span>Baixar Listas em PDF (A-Z)</span>
            </button>

            <button
              id="btn-cadastrar-classe"
              onClick={() => setIsModalOpen(true)}
              className="w-full sm:w-auto min-h-[42px] bg-[#f75142] hover:bg-[#e04436] text-white font-semibold text-xs px-5 py-2.5 rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-2"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Cadastrar</span>
            </button>
          </div>
        </div>

        {/* Classes Selector */}
        <div className="mb-6 flex items-center gap-1.5 overflow-x-auto pb-2 scrollbar-none">
          <span className="text-xs font-medium text-slate-500 shrink-0 mr-1">
            Classes:
          </span>
          {filteredClasses.map((c) => (
            <button
              key={c.id}
              onClick={() => setSelectedClassId(c.id)}
              className={`text-xs px-3.5 py-1.5 rounded-lg font-semibold transition-colors whitespace-nowrap cursor-pointer border ${
                currentClass?.id === c.id
                  ? 'bg-[#002133] text-white border-[#002133]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>

        {/* Metric Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5 sm:gap-5 mb-8 items-stretch">
          <StatCardItem
            id="dc-card-nome"
            size="sm"
            card={{
              id: 'nome',
              title: currentClass?.name || 'Classes',
              value: String(classesList.length),
              isClickable: false,
            }}
          />
          <StatCardItem
            id="dc-card-periodo"
            size="sm"
            card={{
              id: 'periodo',
              title: 'Período',
              value: currentClass ? currentClass.period?.split(' ')[0] || '---' : '---',
              isClickable: false,
            }}
          />
          <StatCardItem
            id="dc-card-sala"
            size="sm"
            card={{
              id: 'sala',
              title: 'Sala',
              value: currentClass?.room || '---',
              isClickable: false,
            }}
          />
          <StatCardItem
            id="dc-card-alunos"
            size="sm"
            card={{
              id: 'alunos',
              title: 'Nº Alunos',
              value: String(currentClass?.studentCount || 0),
              isClickable: true,
              actionText: 'Ver',
            }}
            onSelect={() => {
              document.getElementById('class-syllabus-section')?.scrollIntoView({ behavior: 'smooth' });
            }}
          />
          <StatCardItem
            id="dc-card-professores"
            size="sm"
            card={{
              id: 'professores',
              title: 'Professores',
              value: String(currentClass?.teachers?.length || 0),
              isClickable: false,
            }}
          />
        </div>

        {/* Detailed Class Syllabus & Assessment Overview */}
        <div id="class-syllabus-section" className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs">
          {currentClass ? (
            <>
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">
                    {currentClass.name}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {currentClass.turmas?.length > 0 ? currentClass.turmas.join(', ') : 'Nenhuma turma'} · {currentClass.period || 'Manhã e Tarde'} · {getGradingScaleForClass(currentClass.name).badgeLabel}
                  </p>
                </div>
              </div>

              {/* Disciplinas da Classe */}
              <div className="mt-5">
                <span className="text-xs font-semibold text-slate-500 block mb-2.5">
                  Disciplinas Curriculares ({getDisciplinasForClass(currentClass.name).length})
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {getDisciplinasForClass(currentClass.name).map((disc) => (
                    <span
                      key={disc}
                      className="px-2.5 py-1 rounded-md bg-slate-50 border border-slate-200 text-xs font-medium text-slate-800"
                    >
                      {disc}
                    </span>
                  ))}
                </div>
              </div>

              {/* Quadro de Vagas e Docentes por Turma */}
              <div className="mt-7 pt-5 border-t border-slate-100">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                  <h4 className="text-base font-bold text-slate-900">
                    Turmas ({currentClass.name})
                  </h4>
                  <span className="text-xs text-slate-500 tabular-nums">
                    Lotação máxima: {MAX_TURMA_CAPACITY} alunos/turma
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {(currentClass.turmasDetails || currentClass.turmas?.map((t, idx) => ({
                    name: t,
                    studentCount: 0,
                    maxCapacity: 45,
                    shift: idx === 0 ? 'Manhã' : 'Tarde',
                    room: currentClass.room || 'A definir',
                    isFull: false,
                  })) || []).map((turmaItem) => {
                    const isFull = (turmaItem.studentCount ?? 0) >= MAX_TURMA_CAPACITY;
                    const remaining = Math.max(0, MAX_TURMA_CAPACITY - (turmaItem.studentCount ?? 0));
                    return (
                      <div
                        key={turmaItem.name}
                        className="p-4 rounded-xl border border-slate-200 bg-white space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                            <span className="font-bold text-sm text-slate-900">
                              {turmaItem.name}
                            </span>
                            <span className="text-xs text-slate-500">
                              · {turmaItem.shift || currentClass.period} · {turmaItem.room || currentClass.room}
                            </span>
                          </div>
                          <span className={`text-xs font-semibold tabular-nums shrink-0 ${isFull ? 'text-rose-700' : 'text-slate-600'}`}>
                            {isFull ? 'Lotada' : `${remaining} vagas`}
                          </span>
                        </div>

                        <div className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="text-slate-500">Ocupação</span>
                            <span className="font-semibold text-slate-900 tabular-nums">
                              {turmaItem.studentCount} / {MAX_TURMA_CAPACITY}
                            </span>
                          </div>
                          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                isFull ? 'bg-rose-600' : 'bg-[#002133]'
                              }`}
                              style={{ width: `${Math.min(100, ((turmaItem.studentCount ?? 0) / MAX_TURMA_CAPACITY) * 100)}%` }}
                            />
                          </div>
                        </div>

                        {/* Professor Responsável da Turma */}
                        {(() => {
                          const targetClsNorm = normalizeClasseName(currentClass.name);
                          const targetTurmaNorm = normalizeTurmaName(turmaItem.name);
                          const responsibleTeacher =
                            schoolTeachers.find((t) => {
                              if (isSubdirectorOrNonTeachingRole(t)) return false;
                              return getEffectiveTeacherAssignments(t).some(
                                (a) =>
                                  normalizeClasseName(a.gradeClass) === targetClsNorm &&
                                  normalizeTurmaName(a.turma) === targetTurmaNorm
                              );
                            }) ||
                            (turmaItem.responsibleTeacherId
                              ? schoolTeachers.find(
                                  (t) =>
                                    !isSubdirectorOrNonTeachingRole(t) &&
                                    t.id === turmaItem.responsibleTeacherId &&
                                    getEffectiveTeacherAssignments(t).some(
                                      (a) =>
                                        normalizeClasseName(a.gradeClass) === targetClsNorm &&
                                        normalizeTurmaName(a.turma) === targetTurmaNorm
                                    )
                                )
                              : undefined);
                          const shiftVal = (
                            turmaItem.shift === 'Tarde' ? 'Tarde' : 'Manhã'
                          ) as 'Manhã' | 'Tarde';

                          return (
                            <>
                              <div className="pt-2.5 border-t border-slate-100 space-y-1.5">
                                <label className="block text-xs font-medium text-slate-600">
                                  Professor responsável
                                </label>
                                <select
                                  value={responsibleTeacher?.id || ''}
                                  onChange={(e) =>
                                    handleAssignTeacherToTurma({
                                      gradeClass: currentClass.name,
                                      turma: turmaItem.name,
                                      room: turmaItem.room || currentClass.room || 'Sala 01',
                                      shift: shiftVal,
                                      newTeacherId: e.target.value,
                                    })
                                  }
                                  className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-900 focus:border-slate-400 outline-none cursor-pointer"
                                >
                                  <option value="">Sem professor atribuído</option>
                                  {[...schoolTeachers]
                                    .filter((t) => !isSubdirectorOrNonTeachingRole(t))
                                    .sort((a, b) => {
                                      const aFree = getEffectiveTeacherAssignments(a).length === 0 ? 0 : 1;
                                      const bFree = getEffectiveTeacherAssignments(b).length === 0 ? 0 : 1;
                                      if (aFree !== bFree) return aFree - bFree;
                                      return a.name.localeCompare(b.name);
                                    })
                                    .map((t) => {
                                      const tAsg = getEffectiveTeacherAssignments(t);
                                      const statusLabel =
                                        tAsg.length === 0
                                          ? 'Disponível'
                                          : `${tAsg.map((a) => `${a.gradeClass} ${a.turma}`).join(', ')}`;
                                      return (
                                        <option key={t.id} value={t.id}>
                                          {t.name} ({statusLabel})
                                        </option>
                                      );
                                    })}
                                </select>
                              </div>

                              <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-end gap-1.5">
                                {canLaunchGradesByTurma && (
                                  <button
                                    type="button"
                                    id={`btn-lancar-notas-turma-${turmaItem.name.replace(/\s+/g, '-').toLowerCase()}`}
                                    onClick={() =>
                                      setGradeLaunchTarget({
                                        classe: currentClass.name || '4ª Classe',
                                        turma: turmaItem.name,
                                        sala: turmaItem.room || currentClass.room || 'Sala 01',
                                        turno: shiftVal,
                                        responsibleTeacherId: responsibleTeacher?.id,
                                        responsibleTeacherName: responsibleTeacher?.name,
                                      })
                                    }
                                    className="inline-flex items-center gap-1.5 bg-[#f75142] hover:bg-[#e04436] text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
                                    title="Lançar notas diretamente nesta turma específica"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                    <span>Lançar Notas</span>
                                  </button>
                                )}
                                {onNavigateToPautas && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onNavigateToPautas(
                                        currentClass.name || '4ª Classe',
                                        turmaItem.name
                                      )
                                    }
                                    className="inline-flex items-center gap-1.5 bg-[#002133] hover:bg-[#00314d] text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
                                    title="Ver Mini-Pautas dos Professores e Gerar Pauta desta Turma"
                                  >
                                    <Award className="w-3.5 h-3.5" />
                                    <span>Mini-Pautas & Pauta Final</span>
                                  </button>
                                )}
                                <button
                                  id={`btn-baixar-lista-turma-${turmaItem.name.replace(/\s+/g, '-').toLowerCase()}`}
                                  onClick={() => {
                                    setPdfModalClass(currentClass.name || 'Classe');
                                    setPdfModalTurma(turmaItem.name);
                                    setIsPdfModalOpen(true);
                                  }}
                                  className="inline-flex items-center gap-1.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
                                  title="Baixar lista completa de alunos da turma em PDF organizada de A a Z"
                                >
                                  <FileDown className="w-3.5 h-3.5 text-slate-600" />
                                  <span>Lista A-Z</span>
                                </button>
                              </div>
                            </>
                          );
                        })()}
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <div className="text-center py-8 text-slate-500">
              <BookOpen className="w-10 h-10 text-slate-300 mx-auto mb-2" />
              <p className="font-bold text-slate-700 text-sm">Nenhuma classe cadastrada</p>
              <p className="text-xs text-slate-500 mt-1">
                Ainda não existem classes de ensino adicionadas. Clique em "Cadastrar" para adicionar o primeiro ano de escolaridade.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Registration Modal */}
      <DirectorRegistrationModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        entityType="classes"
        onSuccess={handleCreateSuccess}
      />

      {/* Turma Student List PDF Modal (A-Z) */}
      <TurmaStudentListPdfModal
        isOpen={isPdfModalOpen}
        onClose={() => setIsPdfModalOpen(false)}
        initialClass={pdfModalClass}
        initialTurma={pdfModalTurma}
        schoolName={schoolName || 'Unidade Escolar Municipal de Quêssua'}
      />

      {/* Lançamento de Notas por Turma Específica (Exclusivo Directores & Subdirectores) */}
      {gradeLaunchTarget && canLaunchGradesByTurma && (
        <DirectorTurmaGradeLaunchModal
          isOpen={Boolean(gradeLaunchTarget)}
          onClose={() => setGradeLaunchTarget(null)}
          classe={gradeLaunchTarget.classe}
          turma={gradeLaunchTarget.turma}
          sala={gradeLaunchTarget.sala}
          turno={gradeLaunchTarget.turno}
          schoolName={schoolName || 'Unidade Escolar Municipal de Quêssua'}
          currentUser={currentUser}
          responsibleTeacherId={gradeLaunchTarget.responsibleTeacherId}
          responsibleTeacherName={gradeLaunchTarget.responsibleTeacherName}
          onSaved={(msg) => {
            setRedefineToast(msg);
            setTimeout(() => setRedefineToast(null), 4500);
          }}
        />
      )}
    </div>
  );
};
