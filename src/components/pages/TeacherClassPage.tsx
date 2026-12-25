import React, { useState, useMemo, useEffect } from 'react';
import { 
  Search, ArrowLeft, GraduationCap, Phone, User, CheckCircle2, AlertCircle, 
  Plus, Eye, Award, Sparkles, RefreshCw, FileText, CalendarCheck, Lock, 
  LayoutList, LayoutGrid, ArrowUpDown, X, Users, AlertTriangle, ChevronRight,
  Clock, Megaphone, Check, Save, ExternalLink, Filter, TrendingUp, TrendingDown,
  FileDown, Trash2
} from 'lucide-react';
import { StudentProfile, defaultDisciplinasList } from '../../data/teacherData';
import { StudentRegistrationModal } from '../modals/StudentRegistrationModal';
import { TurmaStudentListPdfModal } from '../modals/TurmaStudentListPdfModal';
import { PautaPdfExportModal } from '../modals/PautaPdfExportModal';
import type {
  StudentRegistrationData,
  SchoolAnnouncement,
  AdminSchool,
  UserAccount,
  TeacherTurmaAssignment,
} from '../../types';
import { getStoredAnnouncements, isAnnouncementExpired } from '../../utils/announcementStorage';
import { deleteStudent } from '../../utils/studentStorage';
import {
  getStoredTeachers,
  getEffectiveTeacherAssignments,
  getTeacherAssignmentTimestamp,
  isSameCanonicalTeacher,
} from '../../utils/teacherStorage';
import { areSameCanonicalSchool, isPlaceholderSchoolName, resolveCanonicalSchool } from '../../utils/schoolMatcher';
import {
  saveTeacherMiniPautaAsync,
  consolidateTurmaPauta,
  getTurmaRosterAndTeacherInfo,
  normalizeSalaLabel,
  normalizeStudentMatchKey,
  buildCanonicalMiniPautaId,
  calcMT,
  calcMFD,
  calcMACFromEvaluations,
  calcOfficialMT3ExamClass,
  calcOfficialMFED,
  calcOfficialMEC,
  calcOfficialMFDCombined,
  applySpecialExamOverride,
  isNationalExamClass,
  isTwelfthGradeExamClass,
  isArt35NegativeMention,
  roundOfficialUnit,
  getGradingScaleForClass,
  getDisciplinasForClass,
  getAssignedDisciplinasForTeacherTurma,
  getExistingMiniPautaRecord,
  isTeacherOwnerOfMiniPautaRecord,
  formatGradeForClass,
  isPassingGradeForClass,
  QUALITATIVE_SCALE_OPTIONS,
  numericToQualitativeLabel,
  qualitativeLabelToNumeric,
  QualitativeRatingLabel,
} from '../../utils/miniPautaStorage';
import { normalizeClasseName, normalizeTurmaName } from '../../utils/turmaStudentsService';

interface TeacherClassPageProps {
  onBackToStats: () => void;
  onSelectStudent: (student: StudentProfile) => void;
  onAddStudent?: (newStudent: StudentRegistrationData) => void;
  onNavigateToAttendance?: () => void;
  students: StudentProfile[];
  currentUser?: UserAccount | null;
  schoolName?: string;
  schoolId?: string;
  schools?: AdminSchool[];
}

export const TeacherClassPage: React.FC<TeacherClassPageProps> = ({
  onBackToStats,
  onSelectStudent,
  onAddStudent,
  onNavigateToAttendance,
  students,
  currentUser,
  schoolName = '',
  schoolId,
  schools,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterDoc, setFilterDoc] = useState<'all' | 'docs' | 'nodocs'>('all');
  const [filterGender, setFilterGender] = useState<'all' | 'F' | 'M'>('all');
  const [filterApproval, setFilterApproval] = useState<'all' | 'aprovado' | 'risco' | 'reprovado'>('all');
  const [filterGradeRange, setFilterGradeRange] = useState<'all' | 'excelente' | 'bom' | 'suficiente' | 'insuficiente'>('all');
  const [filterAttendance, setFilterAttendance] = useState<'all' | 'alta' | 'regular' | 'critica'>('all');
  const [quickFilterPreset, setQuickFilterPreset] = useState<'all' | 'aprovados' | 'risco' | 'reprovados' | 'alta_presenca' | 'critica_presenca' | 'excelente' | 'custom'>('all');
  const [sortBy, setSortBy] = useState<'numero' | 'nome' | 'media' | 'media_asc' | 'presenca' | 'presenca_asc' | 'status' | 'risco'>('numero');
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);
  const [isTurmaPdfModalOpen, setIsTurmaPdfModalOpen] = useState(false);
  const [isPautaPdfModalOpen, setIsPautaPdfModalOpen] = useState(false);
  const [isAnnouncementsModalOpen, setIsAnnouncementsModalOpen] = useState(false);
  const [isGradeModalOpen, setIsGradeModalOpen] = useState(false);

  const [activeWorkspaceTab, setActiveWorkspaceTab] = useState<'alunos' | 'lancar-notas'>('alunos');

  const [teacherVersion, setTeacherVersion] = useState(0);

  // Resolver turmas oficialmente atribuídas ao professor autenticado pela Direção/Subdireção Pedagógica
  const teacherAssignedTurmas: TeacherTurmaAssignment[] = useMemo(() => {
    if (!currentUser || currentUser.role !== 'professor') return [];
    const uEmail = (currentUser.email || '').trim().toLowerCase();
    const uName = `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim();
    const cleanSchool = (schoolName || currentUser.schoolName || '').trim();
    const userCand = {
      id: currentUser.id,
      biNif: currentUser.biNumber,
      email: uEmail,
      name: uName,
      schoolId: currentUser.schoolId,
      schoolName: cleanSchool,
    };

    const matchesUserRecord = (cand: any) => {
      if (!cand || typeof cand !== 'object') return false;
      return isSameCanonicalTeacher(cand, userCand);
    };

    try {
      const candidates: any[] = [];
      if (
        Array.isArray((currentUser as any).assignedTurmas) ||
        typeof (currentUser as any)._clearAssignments === 'boolean'
      ) {
        candidates.push(currentUser);
      }
      getStoredTeachers().forEach((t) => {
        if (matchesUserRecord(t)) candidates.push(t);
      });
      const rawDir = localStorage.getItem('ucore_director_teachers_v1');
      if (rawDir) {
        const parsedDir = JSON.parse(rawDir);
        if (Array.isArray(parsedDir)) {
          parsedDir.forEach((t: any) => {
            if (matchesUserRecord(t)) candidates.push(t);
          });
        }
      }
      const rawAdmin = localStorage.getItem('ucore_admin_teachers');
      if (rawAdmin) {
        const parsedAdmin = JSON.parse(rawAdmin);
        if (Array.isArray(parsedAdmin)) {
          parsedAdmin.forEach((t: any) => {
            if (matchesUserRecord(t)) candidates.push(t);
          });
        }
      }
      const rawUsers = localStorage.getItem('ucore_registered_users');
      if (rawUsers) {
        const parsedUsers = JSON.parse(rawUsers);
        if (Array.isArray(parsedUsers)) {
          parsedUsers.forEach((u: any) => {
            if (
              u &&
              (Array.isArray(u.assignedTurmas) || typeof u._clearAssignments === 'boolean') &&
              matchesUserRecord({
                ...u,
                biNif: u.biNumber || u.biNif,
                name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.name,
              })
            ) {
              candidates.push(u);
            }
          });
        }
      }

      if (candidates.length === 0) return [];
      let bestRec = candidates[0];
      let bestTs = getTeacherAssignmentTimestamp(bestRec);
      for (let i = 1; i < candidates.length; i++) {
        const cand = candidates[i];
        const candTs = getTeacherAssignmentTimestamp(cand);
        if (candTs > bestTs) {
          bestRec = cand;
          bestTs = candTs;
        } else if (candTs === bestTs) {
          const candAsg = getEffectiveTeacherAssignments(cand);
          const bestAsg = getEffectiveTeacherAssignments(bestRec);
          if (cand._clearAssignments && !bestRec._clearAssignments && bestAsg.length === 0) {
            bestRec = cand;
          } else if (candAsg.length > 0 && bestAsg.length === 0 && !bestRec._clearAssignments) {
            bestRec = cand;
          }
        }
      }
      return getEffectiveTeacherAssignments(bestRec);
    } catch {}
    return [];
  }, [currentUser, schoolName, teacherVersion]);

  // Detectar a classe, turma e sala inicial a partir da turma atribuída ao professor ou dos alunos da escola
  const initialStudent = students[0];
  const primaryAssigned = teacherAssignedTurmas[0];
  const [selectedMiniPautaClasse, setSelectedMiniPautaClasse] = useState<string>(() =>
    primaryAssigned?.gradeClass
      ? normalizeClasseName(primaryAssigned.gradeClass)
      : currentUser?.role === 'professor'
        ? ''
        : normalizeClasseName(initialStudent?.classe || '1ª Classe')
  );
  const [selectedMiniPautaTurma, setSelectedMiniPautaTurma] = useState<string>(() =>
    primaryAssigned?.turma
      ? normalizeTurmaName(primaryAssigned.turma)
      : currentUser?.role === 'professor'
        ? ''
        : normalizeTurmaName(initialStudent?.turma || 'Turma A')
  );
  const [selectedMiniPautaSala, setSelectedMiniPautaSala] = useState<string>('Todas as Salas');
  const [selectedTrimestre, setSelectedTrimestre] = useState<'I' | 'II' | 'III'>('I');
  const [selectedDiscipline, setSelectedDiscipline] = useState('Língua Portuguesa');
  const [gradeInputs, setGradeInputs] = useState<
    Record<string, { mac: number; nt: number; faltasInjustificadas?: number }>
  >({});
  const [extraExamInputs, setExtraExamInputs] = useState<
    Record<
      string,
      {
        exameNacional?: number | null;
        isExameCombinado?: boolean;
        notaCombinada1?: number | null;
        notaCombinada2?: number | null;
        exameRecurso?: number | null;
        exameExtraordinario?: number | null;
        exameMelhoria?: number | null;
        apreciacaoDescritiva?: string;
      }
    >
  >({});
  const [showSpecialExamsPanel, setShowSpecialExamsPanel] = useState(false);
  const [macCalcRowKey, setMacCalcRowKey] = useState<string | null>(null);
  const [macCalcRaw, setMacCalcRaw] = useState('');
  const [rawGradeStrings, setRawGradeStrings] = useState<Record<string, string>>({});
  const [gradeSaveNotification, setGradeSaveNotification] = useState<string | null>(null);
  const [gradeSaveError, setGradeSaveError] = useState<string | null>(null);
  const [isSavingGrades, setIsSavingGrades] = useState(false);
  const [studentToDelete, setStudentToDelete] = useState<{ id: string; name: string } | null>(null);
  const [miniPautasVersion, setMiniPautasVersion] = useState(0);

  useEffect(() => {
    const onUpdated = () => setMiniPautasVersion((v) => v + 1);
    const onTeachersUpdated = () => setTeacherVersion((v) => v + 1);
    const onStorageEvent = (e: StorageEvent) => {
      if (
        !e.key ||
        e.key === 'sigre_teacher_mini_pautas_v5_blank' ||
        e.key === 'ucore_admin_students' ||
        e.key === 'ucore_teacher_students'
      ) {
        setMiniPautasVersion((v) => v + 1);
      }
      if (
        !e.key ||
        e.key === 'ucore_registered_teachers_v2' ||
        e.key === 'ucore_director_teachers_v1' ||
        e.key === 'ucore_admin_teachers' ||
        e.key === 'ucore_registered_users' ||
        e.key === 'ucore_active_user' ||
        e.key === 'ucore_teachers_sync_ping' ||
        e.key === 'ucore_director_classes'
      ) {
        setTeacherVersion((v) => v + 1);
      }
    };
    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel('sigre_realtime_channel');
        bc.onmessage = (ev) => {
          if (ev?.data?.type === 'TEACHER_ASSIGNMENTS_UPDATED') {
            setTeacherVersion((v) => v + 1);
          } else if (ev?.data?.type === 'MINI_PAUTAS_UPDATED') {
            setMiniPautasVersion((v) => v + 1);
          }
        };
      } catch {}
    }
    window.addEventListener('sigre-minipautas-updated', onUpdated);
    window.addEventListener('ucore-students-updated', onUpdated);
    window.addEventListener('sigre-data-synced', onUpdated);
    window.addEventListener('sigre-data-synced', onTeachersUpdated);
    window.addEventListener('ucore-teachers-updated', onTeachersUpdated);
    window.addEventListener('ucore-auth-changed', onTeachersUpdated);
    window.addEventListener('storage', onStorageEvent);
    return () => {
      window.removeEventListener('sigre-minipautas-updated', onUpdated);
      window.removeEventListener('ucore-students-updated', onUpdated);
      window.removeEventListener('sigre-data-synced', onUpdated);
      window.removeEventListener('sigre-data-synced', onTeachersUpdated);
      window.removeEventListener('ucore-teachers-updated', onTeachersUpdated);
      window.removeEventListener('ucore-auth-changed', onTeachersUpdated);
      window.removeEventListener('storage', onStorageEvent);
      if (bc) {
        try {
          bc.close();
        } catch {}
      }
    };
  }, []);

  const isTeacherUser = currentUser?.role === 'professor';

  const effectiveSchoolName = useMemo(() => {
    const canonical = resolveCanonicalSchool(schools || [], {
      schoolId: schoolId || currentUser?.schoolId,
      schoolName: !isPlaceholderSchoolName(schoolName)
        ? schoolName
        : !isPlaceholderSchoolName(currentUser?.schoolName)
        ? currentUser?.schoolName
        : undefined,
    });
    return (
      canonical?.name ||
      (!isPlaceholderSchoolName(schoolName) ? schoolName : '') ||
      (!isPlaceholderSchoolName(currentUser?.schoolName) ? currentUser?.schoolName : '') ||
      ''
    );
  }, [schools, schoolId, schoolName, currentUser?.schoolId, currentUser?.schoolName]);

  const effectiveSchoolId = useMemo(() => {
    const canonical = resolveCanonicalSchool(schools || [], {
      schoolId: schoolId || currentUser?.schoolId,
      schoolName: effectiveSchoolName || undefined,
    });
    return canonical?.id || schoolId || currentUser?.schoolId;
  }, [schools, schoolId, currentUser?.schoolId, effectiveSchoolName]);

  // Sincronizar a seleção inicial com a turma atribuída ao professor
  useEffect(() => {
    if (teacherAssignedTurmas.length > 0) {
      const stillAssigned = teacherAssignedTurmas.some(
        (a) =>
          normalizeClasseName(a.gradeClass) === normalizeClasseName(selectedMiniPautaClasse) &&
          normalizeTurmaName(a.turma) === normalizeTurmaName(selectedMiniPautaTurma)
      );
      if (!stillAssigned) {
        const firstAsg = teacherAssignedTurmas[0];
        const nextC = normalizeClasseName(firstAsg.gradeClass || '4ª Classe');
        const nextT = normalizeTurmaName(firstAsg.turma || 'Turma A');
        setSelectedMiniPautaClasse(nextC);
        setSelectedMiniPautaTurma(nextT);
        const nextDiscs = getAssignedDisciplinasForTeacherTurma(firstAsg.subject, undefined, nextC);
        if (!nextDiscs.includes(selectedDiscipline)) {
          setSelectedDiscipline(nextDiscs[0] || 'Língua Portuguesa');
        }
      }
      return;
    }

    if (isTeacherUser) {
      if (selectedMiniPautaClasse !== '' || selectedMiniPautaTurma !== '') {
        setSelectedMiniPautaClasse('');
        setSelectedMiniPautaTurma('');
      }
      return;
    }
    if (students.length === 0) return;
    const hasMatchInCurrent = students.some(
      (s) =>
        normalizeClasseName(s.classe || '4ª Classe') === normalizeClasseName(selectedMiniPautaClasse) &&
        normalizeTurmaName(s.turma || 'Turma A') === normalizeTurmaName(selectedMiniPautaTurma)
    );
    if (!hasMatchInCurrent && students[0]) {
      const nextC = normalizeClasseName(students[0].classe || '4ª Classe');
      const nextT = normalizeTurmaName(students[0].turma || 'Turma A');
      setSelectedMiniPautaClasse(nextC);
      setSelectedMiniPautaTurma(nextT);
      const nextDiscs = getDisciplinasForClass(nextC);
      if (!nextDiscs.includes(selectedDiscipline)) {
        setSelectedDiscipline(nextDiscs[0] || 'Língua Portuguesa');
      }
    }
  }, [
    students,
    teacherAssignedTurmas,
    isTeacherUser,
    selectedMiniPautaClasse,
    selectedMiniPautaTurma,
    selectedDiscipline,
  ]);

  const activeTurmaInfo = useMemo(() => {
    return getTurmaRosterAndTeacherInfo(
      effectiveSchoolName,
      selectedMiniPautaClasse,
      selectedMiniPautaTurma,
      selectedMiniPautaSala,
      effectiveSchoolId
    );
  }, [
    effectiveSchoolName,
    effectiveSchoolId,
    selectedMiniPautaClasse,
    selectedMiniPautaTurma,
    selectedMiniPautaSala,
    students,
    miniPautasVersion,
  ]);

  const activeConsolidatedPauta = useMemo(() => {
    return consolidateTurmaPauta(
      selectedMiniPautaClasse,
      selectedMiniPautaTurma,
      effectiveSchoolName,
      selectedMiniPautaSala,
      effectiveSchoolId
    );
  }, [
    selectedMiniPautaClasse,
    selectedMiniPautaTurma,
    effectiveSchoolName,
    effectiveSchoolId,
    selectedMiniPautaSala,
    students,
    miniPautasVersion,
  ]);

  // Alunos filtrados exclusivamente pela turma ativa (sincronizado 1:1 com os alunos matriculados da turma)
  const activeTurmaStudents = useMemo(() => {
    if (isTeacherUser && teacherAssignedTurmas.length === 0) return [];
    const targetC = normalizeClasseName(selectedMiniPautaClasse);
    const targetT = normalizeTurmaName(selectedMiniPautaTurma);
    const propMatches = targetC
      ? students.filter(
          (s) =>
            normalizeClasseName(s.classe || '4ª Classe') === targetC &&
            normalizeTurmaName(s.turma || 'Turma A') === targetT
        )
      : students;

    if (!targetC || activeTurmaInfo.students.length === 0) {
      return propMatches;
    }

    const mergedByKey = new Map<string, StudentProfile>();
    const idToKey = new Map<string, string>();
    propMatches.forEach((ps) => {
      const k = normalizeStudentMatchKey(ps.name) || ps.id;
      mergedByKey.set(k, ps);
      if (ps.id) idToKey.set(ps.id, k);
    });

    activeTurmaInfo.students.forEach((rs, idx) => {
      const k = (rs.id && idToKey.get(rs.id)) || normalizeStudentMatchKey(rs.nomeCompleto);
      if (!k) return;
      if (!mergedByKey.has(k)) {
        const consStu = activeConsolidatedPauta.students.find(
          (cs) =>
            (cs.studentId && cs.studentId === rs.id) ||
            normalizeStudentMatchKey(cs.nomeCompleto) === normalizeStudentMatchKey(rs.nomeCompleto)
        );
        const grades = (Object.entries(consStu?.byDiscipline || {}) as Array<[string, any]>).map(([subj, val]) => ({
          subject: subj,
          p1: val.t1?.mac ?? 0,
          p2: val.t1?.npp ?? 0,
          trabalho: val.t1?.npt ?? 0,
          media: val.mfd ?? 0,
          status: isPassingGradeForClass(val.mfd ?? 0, targetC) ? ('Aprovado' as const) : ('Recuperação' as const),
        }));
        mergedByKey.set(k, {
          id: rs.id,
          name: rs.nomeCompleto,
          numeroChamada: rs.numeroOrdem || idx + 1,
          sala: rs.sala || activeTurmaInfo.sala || 'Sala 01',
          turma: targetT,
          periodo: rs.turno || activeTurmaInfo.turno || 'Manhã',
          classe: targetC,
          genero: rs.genero,
          idade: rs.idade,
          dataNascimento: rs.dataNascimento,
          condicaoMatricula: rs.condicaoMatricula,
          tipoDocumento: rs.tipoDocumento as any,
          numeroDocumento: rs.numeroDocumento,
          temDocumentos: rs.temDocumento,
          encarregado: rs.encarregado,
          telefone: rs.telefone,
          endereco: rs.endereco,
          presencaPercent: 100,
          faltas: 0,
          disciplinas: activeConsolidatedPauta.disciplinas,
          grades,
          schoolName: effectiveSchoolName,
          escola: effectiveSchoolName,
        } as StudentProfile);
      }
    });

    return Array.from(mergedByKey.values()).sort((a, b) =>
      (a.name || '').localeCompare(b.name || '', 'pt', { sensitivity: 'base' })
    );
  }, [
    students,
    teacherAssignedTurmas,
    isTeacherUser,
    selectedMiniPautaClasse,
    selectedMiniPautaTurma,
    activeTurmaInfo,
    activeConsolidatedPauta,
    effectiveSchoolName,
  ]);

  const activeTeacherName = useMemo(() => {
    if (currentUser && currentUser.role === 'professor' && currentUser.firstName) {
      return `${currentUser.firstName} ${currentUser.lastName || ''}`.trim();
    }
    return activeTurmaInfo.responsibleTeacherName || 'Professor(a) Titular';
  }, [currentUser, activeTurmaInfo.responsibleTeacherName]);

  const activeTeacherId = useMemo(() => {
    if (currentUser && currentUser.role === 'professor' && currentUser.id) {
      return currentUser.id;
    }
    return activeTurmaInfo.responsibleTeacherId || 'prof-titular';
  }, [currentUser, activeTurmaInfo.responsibleTeacherId]);

  const activeAssignment = useMemo(() => {
    return teacherAssignedTurmas.find(
      (a) =>
        normalizeClasseName(a.gradeClass) === normalizeClasseName(selectedMiniPautaClasse) &&
        normalizeTurmaName(a.turma) === normalizeTurmaName(selectedMiniPautaTurma)
    );
  }, [teacherAssignedTurmas, selectedMiniPautaClasse, selectedMiniPautaTurma]);

  const allowedModalClasses = useMemo(() => {
    return Array.from(
      new Set(teacherAssignedTurmas.map((a) => normalizeClasseName(a.gradeClass)))
    );
  }, [teacherAssignedTurmas]);

  const allowedModalTurmas = useMemo(() => {
    const normC = normalizeClasseName(selectedMiniPautaClasse);
    return Array.from(
      new Set(
        teacherAssignedTurmas
          .filter((a) => normalizeClasseName(a.gradeClass) === normC)
          .map((a) => normalizeTurmaName(a.turma))
      )
    );
  }, [teacherAssignedTurmas, selectedMiniPautaClasse]);

  const allowedModalDisciplines = useMemo(() => {
    if (!activeAssignment) return [];
    const matchingAssignments = teacherAssignedTurmas.filter(
      (a) =>
        normalizeClasseName(a.gradeClass) === normalizeClasseName(selectedMiniPautaClasse) &&
        normalizeTurmaName(a.turma) === normalizeTurmaName(selectedMiniPautaTurma)
    );
    const merged = matchingAssignments.flatMap((asg) =>
      getAssignedDisciplinasForTeacherTurma(asg.subject, undefined, selectedMiniPautaClasse)
    );
    return Array.from(new Set(merged));
  }, [activeAssignment, teacherAssignedTurmas, selectedMiniPautaClasse, selectedMiniPautaTurma]);

  useEffect(() => {
    if (allowedModalDisciplines.length === 0) {
      if (selectedDiscipline !== '') setSelectedDiscipline('');
    } else if (!allowedModalDisciplines.includes(selectedDiscipline)) {
      setSelectedDiscipline(allowedModalDisciplines[0]);
    }
  }, [allowedModalDisciplines, selectedDiscipline]);

  const existingMiniPautaForTarget = useMemo(() => {
    return getExistingMiniPautaRecord(
      effectiveSchoolName,
      selectedMiniPautaClasse,
      selectedMiniPautaTurma,
      selectedDiscipline
    );
  }, [
    effectiveSchoolName,
    selectedMiniPautaClasse,
    selectedMiniPautaTurma,
    selectedDiscipline,
    miniPautasVersion,
  ]);

  const isOwnMiniPauta = useMemo(() => {
    return isTeacherOwnerOfMiniPautaRecord(
      existingMiniPautaForTarget,
      activeTeacherId,
      activeTeacherName,
      {
        email: currentUser?.email,
        biNif: currentUser?.biNumber,
        schoolName: effectiveSchoolName,
      }
    );
  }, [existingMiniPautaForTarget, activeTeacherId, activeTeacherName, currentUser, effectiveSchoolName]);

  const canLaunchGrades = isTeacherUser && teacherAssignedTurmas.length > 0;
  const canEditCurrentMiniPauta =
    canLaunchGrades &&
    Boolean(activeAssignment) &&
    allowedModalDisciplines.includes(selectedDiscipline) &&
    isOwnMiniPauta;

  const handleConfirmDeleteStudent = () => {
    if (!studentToDelete) return;
    deleteStudent(studentToDelete.id, studentToDelete.name);
    setStudentToDelete(null);
  };

  // Helper para calcular média real de um aluno com base nas notas consolidadas em miniPautaStorage ou no perfil
  const getStudentMediaNum = (student: StudentProfile): number => {
    const stuClasse = normalizeClasseName(student.classe || selectedMiniPautaClasse || '4ª Classe');
    const stuTurma = normalizeTurmaName(student.turma || selectedMiniPautaTurma || 'Turma A');
    const scale = getGradingScaleForClass(stuClasse);

    // 1. Verificar primeiro na Pauta Consolidada da turma do aluno
    const pautaForStudent =
      stuClasse === activeConsolidatedPauta.classe && stuTurma === activeConsolidatedPauta.turma
        ? activeConsolidatedPauta
        : consolidateTurmaPauta(stuClasse, stuTurma, effectiveSchoolName, undefined, effectiveSchoolId);

    const consolidatedRecord = pautaForStudent.students.find(
      (cs) =>
        (cs.studentId && cs.studentId === student.id) ||
        normalizeStudentMatchKey(cs.nomeCompleto) === normalizeStudentMatchKey(student.name)
    );

    if (consolidatedRecord && Object.keys(consolidatedRecord.byDiscipline).length > 0) {
      return Number(consolidatedRecord.mediaFinalGeral.toFixed(1));
    }

    // 2. Fallback para student.grades caso existam
    if (student.grades && student.grades.length > 0) {
      const rawAvg = student.grades.reduce((acc, g) => acc + g.media, 0) / student.grades.length;
      if (scale.maxNumeric === 10 && rawAvg > 10) {
        return Number((rawAvg / 2).toFixed(1));
      }
      return Number(rawAvg.toFixed(1));
    }
    return 0;
  };

  const getStudentMedia = (student: StudentProfile): string => {
    const num = getStudentMediaNum(student);
    return formatGradeForClass(num, student.classe || '4ª Classe');
  };

  // Helper de diagnóstico de situação de aprovação de acordo com a escala da classe
  const getStudentStatusInfo = (student: StudentProfile) => {
    const classeName = student.classe || '4ª Classe';
    const scale = getGradingScaleForClass(classeName);
    const mediaNum = getStudentMediaNum(student);
    const presenca = student.presencaPercent ?? 100;

    if (scale.scaleType === 'qualitativo') {
      const qualLabel = numericToQualitativeLabel(mediaNum, 10);
      const isPass = mediaNum <= 0 || isPassingGradeForClass(mediaNum, classeName);
      if (mediaNum > 0 && !isPass) {
        return {
          status: 'reprovado' as const,
          label: `${qualLabel} (Retido)`,
          shortLabel: qualLabel,
          badgeClass: 'bg-red-50/60 text-red-700 font-bold border-red-200',
          icon: AlertCircle,
        };
      }
      return {
        status: 'aprovado' as const,
        label: mediaNum > 0 ? qualLabel : 'Em Avaliação',
        shortLabel: mediaNum > 0 ? qualLabel : '—',
        badgeClass: 'bg-neutral-100 text-neutral-800 border-neutral-300',
        icon: qualLabel === 'Excelente' ? Award : CheckCircle2,
      };
    }

    const minPass = scale.minPassNumeric; // 5 para 5ª-6ª/PRAEER 3, 10 para 7ª-12ª/Módulos
    const honraCut = scale.maxNumeric === 10 ? 9 : 17;
    const riscoCut = scale.maxNumeric === 10 ? 6 : 11;

    if (mediaNum > 0 && mediaNum < minPass) {
      return {
        status: 'reprovado' as const,
        label: `Negativa (< ${minPass} / ${scale.maxNumeric})`,
        shortLabel: 'Negativa',
        badgeClass: 'bg-red-50/60 text-red-700 font-bold border-red-200',
        icon: AlertCircle,
      };
    }
    if ((mediaNum > 0 && mediaNum < riscoCut) || presenca < 67) {
      return {
        status: 'risco' as const,
        label: presenca < 67 ? 'Risco por faltas (< 2/3)' : 'Apoio Pedagógico',
        shortLabel: 'Atenção',
        badgeClass: 'bg-neutral-100 text-neutral-800 border-neutral-300',
        icon: AlertTriangle,
      };
    }
    return {
      status: 'aprovado' as const,
      label: mediaNum >= honraCut ? `Excelente (≥ ${honraCut}/${scale.maxNumeric})` : `Positiva (≥ ${minPass}/${scale.maxNumeric})`,
      shortLabel: mediaNum >= honraCut ? 'Excelente' : 'Positiva',
      badgeClass: 'bg-neutral-100 text-neutral-800 border-neutral-300',
      icon: mediaNum >= honraCut ? Award : CheckCircle2,
    };
  };

  // Quick statistics calculated dynamically with the active turma data
  const stats = useMemo(() => {
    const total = activeTurmaStudents.length;
    const meninas = activeTurmaStudents.filter((s) => s.genero === 'F').length;
    const meninos = activeTurmaStudents.filter((s) => s.genero === 'M').length;
    const comDoc = activeTurmaStudents.filter((s) => s.temDocumentos).length;
    const semDoc = total - comDoc;

    let aprovadosCount = 0;
    let riscoCount = 0;
    let reprovadosCount = 0;
    let excelenteCount = 0;
    let bomCount = 0;
    let suficienteCount = 0;
    let insuficienteCount = 0;
    let altaPresencaCount = 0;
    let regularPresencaCount = 0;
    let criticaPresencaCount = 0;

    activeTurmaStudents.forEach((s) => {
      const scale = getGradingScaleForClass(s.classe || selectedMiniPautaClasse || '4ª Classe');
      const m = getStudentMediaNum(s);
      const p = s.presencaPercent ?? 0;

      const minPass = scale.minPassNumeric;
      const honraCut = scale.maxNumeric === 10 ? 9 : 17;
      const bomCut = scale.maxNumeric === 10 ? 7 : 14;
      const riscoCut = scale.maxNumeric === 10 ? 6 : 11;

      // Faixas de média
      if (m >= honraCut) excelenteCount++;
      else if (m >= bomCut) bomCount++;
      else if (m >= minPass) suficienteCount++;
      else if (m > 0) insuficienteCount++;

      // Assiduidade
      if (p >= 90) altaPresencaCount++;
      else if (p >= 75) regularPresencaCount++;
      else if (p > 0) criticaPresencaCount++;

      // Status de aprovação
      if (m === 0) {
        // Sem notas ainda
      } else if (m < minPass) reprovadosCount++;
      else if (m < riscoCut || p < 75) riscoCount++;
      else aprovadosCount++;
    });

    const avgPresencaRaw = total > 0
      ? activeTurmaStudents.reduce((acc, s) => acc + (s.presencaPercent ?? 0), 0) / total
      : 0;
    const avgPresencaFormatted = avgPresencaRaw.toFixed(1).replace('.', ',');

    const evaluatedMedias = activeTurmaStudents
      .map((s) => getStudentMediaNum(s))
      .filter((m) => m > 0);
    const avgGeralRaw = evaluatedMedias.length > 0
      ? evaluatedMedias.reduce((acc, m) => acc + m, 0) / evaluatedMedias.length
      : 0;
    const avgGeralFormatted = avgGeralRaw.toFixed(1).replace('.', ',');

    return { 
      total, 
      meninas, 
      meninos, 
      comDoc, 
      semDoc,
      aprovadosCount,
      riscoCount,
      reprovadosCount,
      excelenteCount,
      bomCount,
      suficienteCount,
      insuficienteCount,
      altaPresencaCount,
      regularPresencaCount,
      criticaPresencaCount,
      avgPresencaRaw, 
      avgPresencaFormatted, 
      avgGeralFormatted 
    };
  }, [activeTurmaStudents, activeConsolidatedPauta, miniPautasVersion]);

  // Aplicação do filtro rápido com predefinições em 1 clique
  const handleQuickPreset = (preset: 'all' | 'aprovados' | 'risco' | 'reprovados' | 'alta_presenca' | 'critica_presenca' | 'excelente') => {
    setQuickFilterPreset(preset);
    if (preset === 'all') {
      setFilterApproval('all');
      setFilterGradeRange('all');
      setFilterAttendance('all');
    } else if (preset === 'aprovados') {
      setFilterApproval('aprovado');
      setFilterGradeRange('all');
      setFilterAttendance('all');
      setSortBy('media');
    } else if (preset === 'risco') {
      setFilterApproval('risco');
      setFilterGradeRange('all');
      setFilterAttendance('all');
      setSortBy('risco');
    } else if (preset === 'reprovados') {
      setFilterApproval('reprovado');
      setFilterGradeRange('all');
      setFilterAttendance('all');
      setSortBy('media_asc');
    } else if (preset === 'alta_presenca') {
      setFilterApproval('all');
      setFilterGradeRange('all');
      setFilterAttendance('alta');
      setSortBy('presenca');
    } else if (preset === 'critica_presenca') {
      setFilterApproval('all');
      setFilterGradeRange('all');
      setFilterAttendance('critica');
      setSortBy('presenca_asc');
    } else if (preset === 'excelente') {
      setFilterApproval('all');
      setFilterGradeRange('excelente');
      setFilterAttendance('all');
      setSortBy('media');
    }
  };

  const resetAllFilters = () => {
    setSearchTerm('');
    setFilterDoc('all');
    setFilterGender('all');
    setFilterApproval('all');
    setFilterGradeRange('all');
    setFilterAttendance('all');
    setQuickFilterPreset('all');
    setSortBy('numero');
  };

  const hasActiveFilters =
    searchTerm !== '' ||
    filterDoc !== 'all' ||
    filterGender !== 'all' ||
    filterApproval !== 'all' ||
    filterGradeRange !== 'all' ||
    filterAttendance !== 'all' ||
    sortBy !== 'numero' ||
    quickFilterPreset !== 'all';

  const filteredAndSortedStudents = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    const result = activeTurmaStudents.filter((s) => {
      const matchesSearch =
        term === '' ||
        String(s.name || '').toLowerCase().includes(term) ||
        String(s.encarregado || (s as any).guardian || '').toLowerCase().includes(term) ||
        String(s.telefone || (s as any).phone || '').includes(term) ||
        String(s.numeroChamada ?? '').includes(term);

      const matchesDoc =
        filterDoc === 'all' ||
        (filterDoc === 'docs' && s.temDocumentos) ||
        (filterDoc === 'nodocs' && !s.temDocumentos);

      const matchesGender =
        filterGender === 'all' || s.genero === filterGender;

      const scale = getGradingScaleForClass(s.classe || selectedMiniPautaClasse || '4ª Classe');
      const mediaNum = getStudentMediaNum(s);
      const presencaNum = s.presencaPercent ?? 100;
      const minPass = scale.minPassNumeric;
      const riscoCut = scale.maxNumeric === 10 ? 5.4 : 10.5;
      const honraCut = scale.maxNumeric === 10 ? 8 : 16;
      const bomCut = scale.maxNumeric === 10 ? 7 : 14;

      // Filtro de Status de Aprovação
      const status = mediaNum === 0
        ? 'sem_notas'
        : mediaNum < minPass
        ? 'reprovado'
        : (mediaNum < riscoCut || presencaNum < 75)
        ? 'risco'
        : 'aprovado';
      const matchesApproval = filterApproval === 'all' || status === filterApproval;

      // Filtro de Faixa de Média
      let gradeRange = 'insuficiente';
      if (mediaNum >= honraCut) gradeRange = 'excelente';
      else if (mediaNum >= bomCut) gradeRange = 'bom';
      else if (mediaNum >= minPass) gradeRange = 'suficiente';
      const matchesGradeRange = filterGradeRange === 'all' || gradeRange === filterGradeRange;

      // Filtro de Assiduidade
      let attendanceRange = 'regular';
      if (presencaNum >= 90) attendanceRange = 'alta';
      else if (presencaNum < 75) attendanceRange = 'critica';
      const matchesAttendance = filterAttendance === 'all' || attendanceRange === filterAttendance;

      return matchesSearch && matchesDoc && matchesGender && matchesApproval && matchesGradeRange && matchesAttendance;
    });

    result.sort((a, b) => {
      const mediaA = getStudentMediaNum(a);
      const mediaB = getStudentMediaNum(b);
      const scaleA = getGradingScaleForClass(a.classe || selectedMiniPautaClasse || '4ª Classe');
      const scaleB = getGradingScaleForClass(b.classe || selectedMiniPautaClasse || '4ª Classe');
      const presencaA = a.presencaPercent ?? 100;
      const presencaB = b.presencaPercent ?? 100;

      if (sortBy === 'numero') {
        return (a.numeroChamada || 0) - (b.numeroChamada || 0);
      }
      if (sortBy === 'nome') {
        return a.name.localeCompare(b.name, 'pt');
      }
      if (sortBy === 'media') {
        return mediaB - mediaA;
      }
      if (sortBy === 'media_asc') {
        return mediaA - mediaB;
      }
      if (sortBy === 'presenca') {
        return presencaB - presencaA;
      }
      if (sortBy === 'presenca_asc') {
        return presencaA - presencaB;
      }
      if (sortBy === 'status') {
        const scoreA = mediaA >= scaleA.minPassNumeric && presencaA >= 75 ? 3 : (mediaA >= scaleA.minPassNumeric ? 2 : 1);
        const scoreB = mediaB >= scaleB.minPassNumeric && presencaB >= 75 ? 3 : (mediaB >= scaleB.minPassNumeric ? 2 : 1);
        if (scoreB !== scoreA) return scoreB - scoreA;
        return mediaB - mediaA;
      }
      if (sortBy === 'risco') {
        const riscoCutA = scaleA.maxNumeric === 10 ? 5.4 : 10.5;
        const riscoCutB = scaleB.maxNumeric === 10 ? 5.4 : 10.5;
        const urgencyA = mediaA > 0 && mediaA < scaleA.minPassNumeric ? 3 : ((mediaA > 0 && mediaA < riscoCutA) || presencaA < 75 ? 2 : 1);
        const urgencyB = mediaB > 0 && mediaB < scaleB.minPassNumeric ? 3 : ((mediaB > 0 && mediaB < riscoCutB) || presencaB < 75 ? 2 : 1);
        if (urgencyB !== urgencyA) return urgencyB - urgencyA;
        return mediaA - mediaB;
      }
      return 0;
    });

    return result;
  }, [activeTurmaStudents, activeConsolidatedPauta, miniPautasVersion, searchTerm, filterDoc, filterGender, filterApproval, filterGradeRange, filterAttendance, sortBy]);

  const handleSuccessRegistration = (data: StudentRegistrationData) => {
    if (onAddStudent) {
      onAddStudent(data);
    }
  };

  // Announcements list from local storage
  const announcements = useMemo(() => getStoredAnnouncements(), []);
  const activeAnnouncements = useMemo(() => announcements.filter(a => !isAnnouncementExpired(a)), [announcements]);
  const expiredAnnouncements = useMemo(() => announcements.filter(a => isAnnouncementExpired(a)), [announcements]);
  const [announcementsTab, setAnnouncementsTab] = useState<'ativos' | 'encerrados'>('ativos');

  return (
    <div className="w-full max-w-[1200px] mx-auto px-4 sm:px-6 pt-4 pb-24 md:pb-16 font-sans space-y-5 sm:space-y-6">
      {/* Botão de retorno superior */}
      <div className="flex items-center justify-between">
        <button
          onClick={onBackToStats}
          className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 hover:text-slate-950 bg-white hover:bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Estatísticas</span>
        </button>
      </div>

      {/* 1. Cabeçalho da Turma */}
      <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 sm:p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            {isTeacherUser && teacherAssignedTurmas.length === 0
              ? 'Sem turma atribuída pela Direção'
              : `${selectedMiniPautaTurma}, ${selectedMiniPautaClasse}`}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            {isTeacherUser && teacherAssignedTurmas.length === 0
              ? `${
                  resolveCanonicalSchool(schools || [], { schoolId, schoolName })?.name ||
                  (!isPlaceholderSchoolName(schoolName) ? schoolName : '') ||
                  currentUser?.schoolName ||
                  'Unidade Escolar'
                }, Ano lectivo 2026/2027, Aguardando atribuição`
              : `${activeAssignment?.shift || activeTurmaInfo.turno}, ${
                  activeAssignment?.room || activeTurmaInfo.sala
                }, ${
                  resolveCanonicalSchool(schools || [], { schoolId, schoolName })?.name ||
                  (!isPlaceholderSchoolName(schoolName) ? schoolName : '') ||
                  currentUser?.schoolName ||
                  'Unidade Escolar'
                }, Ano lectivo 2026/2027`}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            Docente: <span className="text-slate-800 font-semibold">{activeTeacherName}</span>
          </p>
          {isTeacherUser && teacherAssignedTurmas.length === 0 && (
            <div className="mt-3 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 flex items-center gap-2 max-w-2xl">
              <Lock className="w-4 h-4 text-slate-500 shrink-0" />
              <span>
                Disponível após atribuição pela Direcção.
              </span>
            </div>
          )}
          {teacherAssignedTurmas.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-medium text-slate-500 mr-1">
                Turmas ({teacherAssignedTurmas.length}):
              </span>
              {teacherAssignedTurmas.map((asg, idx) => {
                const isCurrent =
                  normalizeClasseName(asg.gradeClass) === normalizeClasseName(selectedMiniPautaClasse) &&
                  normalizeTurmaName(asg.turma) === normalizeTurmaName(selectedMiniPautaTurma);
                return (
                  <button
                    key={asg.id || `${asg.gradeClass}-${asg.turma}-${idx}`}
                    type="button"
                    onClick={() => {
                      const nextC = normalizeClasseName(asg.gradeClass || '4ª Classe');
                      const nextT = normalizeTurmaName(asg.turma || 'Turma A');
                      setSelectedMiniPautaClasse(nextC);
                      setSelectedMiniPautaTurma(nextT);
                      setSelectedMiniPautaSala('Todas as Salas');
                      const nextAsg = teacherAssignedTurmas.find(
                        (a) =>
                          normalizeClasseName(a.gradeClass) === nextC &&
                          normalizeTurmaName(a.turma) === nextT
                      );
                      const nextDiscs = getAssignedDisciplinasForTeacherTurma(
                        nextAsg?.subject,
                        undefined,
                        nextC
                      );
                      if (!nextDiscs.includes(selectedDiscipline)) {
                        setSelectedDiscipline(nextDiscs[0] || 'Língua Portuguesa');
                      }
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer border ${
                      isCurrent
                        ? 'bg-[#f75142] text-white border-[#232529]'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {normalizeClasseName(asg.gradeClass)}, {normalizeTurmaName(asg.turma)}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Ações principais à direita */}
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto shrink-0">
          {isTeacherUser && (
            <button
              id="btn-lancar-notas-teacher-header"
              type="button"
              disabled={!canLaunchGrades}
              onClick={() => {
                if (!canLaunchGrades) return;
                setActiveWorkspaceTab('lancar-notas');
                setTimeout(() => {
                  document.getElementById('lancar-notas-workspace')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }, 40);
              }}
              className="inline-flex items-center justify-center gap-2 text-xs font-semibold text-white bg-[#f75142] hover:bg-[#e03e2f] disabled:opacity-50 disabled:cursor-not-allowed px-4 py-2.5 rounded-xl transition-colors cursor-pointer flex-1 md:flex-initial whitespace-nowrap"
              title={
                canLaunchGrades
                  ? 'Abrir lançamento de notas (Mini-Pauta)'
                  : 'Solicite a atribuição de turma à Direcção para lançar notas'
              }
            >
              <Award className="w-4 h-4" />
              <span>Lançar Notas</span>
            </button>
          )}

          <button
            id="btn-lista-turma-teacher"
            type="button"
            disabled={isTeacherUser && teacherAssignedTurmas.length === 0}
            onClick={() => setIsTurmaPdfModalOpen(true)}
            className="inline-flex items-center justify-center gap-2 text-xs font-semibold text-white bg-[#f75142] hover:bg-[#f75142] disabled:opacity-50 disabled:cursor-not-allowed px-4 py-2.5 rounded-xl transition-colors cursor-pointer flex-1 md:flex-initial whitespace-nowrap"
            title="Emitir Lista Nominal Oficial da Turma (PDF / Impressão A4)"
          >
            <FileText className="w-4 h-4" />
            <span>Lista da Turma</span>
          </button>

          <button
            id="btn-exportar-pauta-teacher"
            onClick={() => setIsPautaPdfModalOpen(true)}
            className="inline-flex items-center justify-center gap-2 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 px-4 py-2.5 rounded-xl transition-colors cursor-pointer flex-1 md:flex-initial whitespace-nowrap"
            title="Exportar pauta oficial em formato PDF"
          >
            <FileDown className="w-4 h-4 text-slate-600" />
            <span>Exportar Pauta</span>
          </button>

          {onNavigateToAttendance && (
            <button
              id="btn-fazer-chamada-principal"
              onClick={onNavigateToAttendance}
              className="inline-flex items-center justify-center gap-2 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 px-4 py-2.5 rounded-xl transition-colors cursor-pointer flex-1 md:flex-initial whitespace-nowrap"
              title="Abrir livro de chamada e registo de presenças"
            >
              <CalendarCheck className="w-4 h-4 text-slate-600" />
              <span>Fazer chamada</span>
            </button>
          )}
        </div>
      </div>

      {/* Seletor de Modo da Turma */}
      {isTeacherUser && (
        <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-1.5 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveWorkspaceTab('alunos')}
            className={`w-full sm:w-auto sm:flex-1 sm:min-w-[200px] inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
              activeWorkspaceTab === 'alunos'
                ? 'bg-[#f75142] text-white'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Users className="w-4 h-4 shrink-0" />
            <span>Alunos ({stats.total})</span>
          </button>
          <button
            type="button"
            disabled={!canLaunchGrades}
            onClick={() => canLaunchGrades && setActiveWorkspaceTab('lancar-notas')}
            className={`w-full sm:w-auto sm:flex-1 sm:min-w-[200px] inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
              activeWorkspaceTab === 'lancar-notas'
                ? 'bg-[#f75142] text-white'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Award className="w-4 h-4 shrink-0" />
            <span>Lançar Notas</span>
            {Object.keys(gradeInputs).length > 0 && (
              <span className="ml-1 text-[11px] font-medium opacity-80">, Por guardar
              </span>
            )}
          </button>
        </div>
      )}

      {/* 2. 4 cartões compactos em linha única */}
      {activeWorkspaceTab === 'alunos' && (
        <>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5 sm:gap-4">
        <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 sm:p-5 flex flex-col justify-between min-h-[104px] min-w-0">
          <span className="text-xs font-medium text-slate-500 truncate">Alunos matriculados</span>
          <div className="mt-2">
            <div className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight tabular-nums">
              {stats.total}
            </div>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums truncate">
              {stats.meninas} F, {stats.meninos} M
            </p>
          </div>
        </div>

        <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 sm:p-5 flex flex-col justify-between min-h-[104px] min-w-0">
          <span className="text-xs font-medium text-slate-500 truncate">Sem documento</span>
          <div className="mt-2">
            <div className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight tabular-nums">
              {stats.semDoc}
            </div>
            <button
              onClick={() => {
                setFilterDoc('nodocs');
                document.getElementById('alunos-da-turma-section')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="sigre-icon-btn text-xs font-semibold text-slate-700 hover:text-slate-950 hover:underline mt-0.5 inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Ver</span>
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>
        </div>

        <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 sm:p-5 flex flex-col justify-between min-h-[104px] min-w-0">
          <span className="text-xs font-medium text-slate-500 truncate">Assiduidade</span>
          <div className="mt-2">
            <div className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight tabular-nums">
              {stats.avgPresencaFormatted}%
            </div>
          </div>
        </div>

        <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 sm:p-5 flex flex-col justify-between min-h-[104px] min-w-0">
          <span className="text-xs font-medium text-slate-500 truncate">Média da turma</span>
          <div className="mt-2">
            <div className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight tabular-nums">
              {stats.avgGeralFormatted}
            </div>
          </div>
        </div>
      </div>

      {/* 3. Barra de acções rápidas */}
      <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] px-5 py-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <h4 className="text-sm font-semibold text-slate-900">
          Lançamento de notas, 1.º / 2.º / 3.º Trimestres
        </h4>

        <div className="flex items-center gap-3 text-xs self-end sm:self-center">
          {canLaunchGrades && (
            <>
              <button
                type="button"
                onClick={() => setActiveWorkspaceTab('lancar-notas')}
                className="font-semibold text-[#f75142] hover:text-[#d93f31] inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                <span>Abrir Mini-Pauta de Notas</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button> </>
          )}
          <button
            type="button"
            onClick={() => setIsAnnouncementsModalOpen(true)}
            className="font-semibold text-slate-600 hover:text-slate-900 cursor-pointer transition-colors hover:underline"
          >
            Ver comunicados
          </button>
        </div>
      </div>

      {/* 4. Lista de alunos */}
      <div id="alunos-da-turma-section" className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-baseline gap-2">
            <h2 className="text-lg font-bold text-slate-900 tracking-tight tabular-nums">
              Alunos da turma, {stats.total}
            </h2>
            {filteredAndSortedStudents.length !== activeTurmaStudents.length && (
              <span className="text-xs text-slate-500 tabular-nums">, {filteredAndSortedStudents.length} filtrados
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 self-end sm:self-auto">
            <button
              id="btn-lista-turma-inline"
              type="button"
              disabled={isTeacherUser && teacherAssignedTurmas.length === 0}
              onClick={() => setIsTurmaPdfModalOpen(true)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-[#f75142] hover:bg-[#f75142] disabled:opacity-50 disabled:cursor-not-allowed px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
              title="Emitir Lista Nominal da Turma em PDF ou A4"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Lista da Turma (PDF)</span>
            </button>

            <button
              id="btn-exportar-pauta-inline"
              onClick={() => setIsPautaPdfModalOpen(true)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-950 bg-white hover:bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
              title="Exportar pauta oficial de notas e médias em PDF"
            >
              <FileDown className="w-3.5 h-3.5 text-slate-500" />
              <span>Exportar Pauta (PDF)</span>
            </button>

            <div className="flex items-center bg-slate-100 border border-slate-200 rounded-lg p-0.5">
              <button
                onClick={() => setViewMode('table')}
                className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-md transition-colors cursor-pointer ${
                  viewMode === 'table'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="Exibir pauta em tabela"
              >
                <LayoutList className="w-3.5 h-3.5" />
                <span>Pauta</span>
              </button>
              <button
                onClick={() => setViewMode('cards')}
                className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-md transition-colors cursor-pointer ${
                  viewMode === 'cards'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="Exibir fichas em grelha"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Fichas</span>
              </button>
            </div>
          </div>
        </div>

        {/* Barra de Filtros */}
        <div className="bg-slate-50 rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] p-3 sm:p-3.5 space-y-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar pt-0.5">
            {[
              { id: 'all', label: `Todos (${stats.total})` },
              { id: 'aprovados', label: `Aprovados (${stats.aprovadosCount})` },
              { id: 'risco', label: `Em Risco (${stats.riscoCount})` },
              { id: 'reprovados', label: `Abaixo da Média (${stats.reprovadosCount})` },
              { id: 'excelente', label: `Honra ≥16 (${stats.excelenteCount})` },
              { id: 'alta_presenca', label: `Assiduidade ≥90% (${stats.altaPresencaCount})` },
              { id: 'critica_presenca', label: `Faltas <75% (${stats.criticaPresencaCount})` },
            ].map((chip) => (
              <button
                key={chip.id}
                onClick={() => handleQuickPreset(chip.id as any)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors shrink-0 cursor-pointer border tabular-nums ${
                  quickFilterPreset === chip.id
                    ? 'bg-[#f75142] text-white border-[#232529]'
                    : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              placeholder="Pesquisar por nome do aluno ou nº de chamada..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setQuickFilterPreset('custom');
              }}
              className="w-full pl-10 pr-9 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:border-slate-400 transition-colors"
            />
            {searchTerm && (
              <button
                onClick={() => setSearchTerm('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded cursor-pointer"
                title="Limpar pesquisa"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5">
              <span className="text-[11px] font-medium text-slate-500">Situação:</span>
              <select
                value={filterApproval}
                onChange={(e) => {
                  setFilterApproval(e.target.value as any);
                  setQuickFilterPreset('custom');
                }}
                className="text-xs font-semibold text-slate-800 bg-transparent outline-none cursor-pointer"
              >
                <option value="all">Todas ({stats.total})</option>
                <option value="aprovado">Aprovados ({stats.aprovadosCount})</option>
                <option value="risco">Em Risco ({stats.riscoCount})</option>
                <option value="reprovado">Abaixo da Média ({stats.reprovadosCount})</option>
              </select>
            </div>

            {/* Filtro Faixa de Média */}
            <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5">
              <span className="text-[11px] font-medium text-slate-500">Média:</span>
              <select
                value={filterGradeRange}
                onChange={(e) => {
                  setFilterGradeRange(e.target.value as any);
                  setQuickFilterPreset('custom');
                }}
                className="text-xs font-semibold text-slate-800 bg-transparent outline-none cursor-pointer"
              >
                <option value="all">Todas as faixas</option>
                <option value="excelente">Excelente: 16 - 20 ({stats.excelenteCount})</option>
                <option value="bom">Bom: 14 - 15,9 ({stats.bomCount})</option>
                <option value="suficiente">Suficiente: 10 - 13,9 ({stats.suficienteCount})</option>
                <option value="insuficiente">Insuficiente: &lt; 10 ({stats.insuficienteCount})</option>
              </select>
            </div>

            {/* Filtro Assiduidade */}
            <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5">
              <span className="text-[11px] font-medium text-slate-500">Assiduidade:</span>
              <select
                value={filterAttendance}
                onChange={(e) => {
                  setFilterAttendance(e.target.value as any);
                  setQuickFilterPreset('custom');
                }}
                className="text-xs font-semibold text-slate-800 bg-transparent outline-none cursor-pointer"
              >
                <option value="all">Todas as presenças</option>
                <option value="alta">Alta: ≥ 90% ({stats.altaPresencaCount})</option>
                <option value="regular">Regular: 75% - 89% ({stats.regularPresencaCount})</option>
                <option value="critica">Crítica: &lt; 75% ({stats.criticaPresencaCount})</option>
              </select>
            </div>

            {/* Filtro Documentação */}
            <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5">
              <span className="text-[11px] font-medium text-slate-500">Documentos:</span>
              <select
                value={filterDoc}
                onChange={(e) => {
                  setFilterDoc(e.target.value as any);
                  setQuickFilterPreset('custom');
                }}
                className="text-xs font-bold text-slate-800 bg-transparent outline-none cursor-pointer"
              >
                <option value="all">Todas ({stats.total})</option>
                <option value="docs">Regulares ({stats.comDoc})</option>
                <option value="nodocs">Pendentes ({stats.semDoc})</option>
              </select>
            </div>

            {/* Filtro Género */}
            <div className="flex items-center gap-1 bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] px-2.5 py-1.5 shadow-2xs">
              <span className="text-[11px] font-bold text-slate-500">Género:</span>
              <select
                value={filterGender}
                onChange={(e) => {
                  setFilterGender(e.target.value as any);
                  setQuickFilterPreset('custom');
                }}
                className="text-xs font-bold text-slate-800 bg-transparent outline-none cursor-pointer"
              >
                <option value="all">Todos</option>
                <option value="F">Meninas ({stats.meninas})</option>
                <option value="M">Meninos ({stats.meninos})</option>
              </select>
            </div>

            {/* Ordenação */}
            <div className="flex items-center gap-1 bg-white rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] px-2.5 py-1.5 shadow-2xs">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span className="text-[11px] font-bold text-slate-500">Ordenar:</span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="text-xs font-bold text-slate-800 bg-transparent outline-none cursor-pointer"
              >
                <option value="numero">N.º de chamada (1 → N)</option>
                <option value="nome">Nome do aluno (A - Z)</option>
                <option value="media">Média: Maior para Menor (20 → 0)</option>
                <option value="media_asc">Média: Menor para Maior (0 → 20)</option>
                <option value="presenca">Assiduidade: Mais presentes (100% → 0%)</option>
                <option value="presenca_asc">Assiduidade: Mais faltas (0% → 100%)</option>
                <option value="status">Status: Aprovados primeiro</option>
                <option value="risco">Prioridade Pedagógica: Em Risco primeiro</option>
              </select>
            </div>

            {/* Botão limpar filtros */}
            {hasActiveFilters && (
              <button
                onClick={resetAllFilters}
                className="text-xs font-bold text-[#f75142] hover:text-[#d93f31] hover:underline cursor-pointer px-2 py-1 inline-flex items-center gap-1"
                title="Limpar todos os filtros ativos"
              >
                <X className="w-3 h-3" />
                <span>Limpar filtros</span>
              </button>
            )}
          </div>
        </div>

        {/* TABELA DE ALUNOS COM CABEÇALHO FIXO DURANTE ROLAGEM */}
        {viewMode === 'table' && filteredAndSortedStudents.length > 0 && (
          <div className="overflow-x-auto border border-slate-200 rounded-xl shadow-2xs max-h-[640px] relative">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-slate-50 z-10 border-b border-slate-200 shadow-2xs">
                <tr className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  <th className="py-3 px-3 text-center w-14 bg-slate-50">Nº</th>
                  <th className="py-3 px-4 bg-slate-50">Nome do Aluno</th>
                  <th className="py-3 px-4 text-center bg-slate-50 w-32">Sexo</th>
                  <th className="py-3 px-4 text-center bg-slate-50 w-28">Idade</th>
                  <th className="py-3 px-4 text-center bg-slate-50 w-36">Situação</th>
                  <th className="py-3 px-4 text-right bg-slate-50 w-28">Acção</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredAndSortedStudents.map((student) => {
                  const statusInfo = getStudentStatusInfo(student);
                  const StatusIcon = statusInfo.icon;

                  return (
                    <tr
                      key={student.id}
                      onClick={() => onSelectStudent(student)}
                      className="hover:bg-slate-50/90 transition-colors cursor-pointer group"
                    >
                      {/* N.º de Chamada */}
                      <td className="py-3 px-3 text-center">
                        <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-slate-100 text-slate-800 font-bold text-xs group-hover:bg-[#f75142] group-hover:text-white transition-colors">
                          {student.numeroChamada || '-'}
                        </span>
                      </td>

                      {/* Nome do Aluno */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          {student.foto ? (
                            <img
                              src={student.foto}
                              alt={student.name}
                              className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-full bg-slate-100 text-slate-700 font-bold text-xs flex items-center justify-center border border-slate-200 shrink-0 group-hover:border-[#232529] transition-colors">
                              {student.name.charAt(0)}
                            </div>
                          )}
                          <div className="text-sm font-bold text-slate-900 group-hover:text-[#f75142] transition-colors">
                            {student.name}
                          </div>
                        </div>
                      </td>

                      {/* Sexo */}
                      <td className="py-3 px-4 text-center text-xs text-slate-700 font-medium">
                        {student.genero === 'F' ? 'Feminino' : 'Masculino'}
                      </td>

                      {/* Idade */}
                      <td className="py-3 px-4 text-center font-medium text-slate-700 text-xs tabular-nums">
                        {student.idade || 9} anos
                      </td>

                      {/* Situação */}
                      <td className="py-3 px-4 text-center">
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md border ${statusInfo.badgeClass}`}
                          title={statusInfo.label}
                        >
                          <StatusIcon className="w-3.5 h-3.5 shrink-0" />
                          <span>{statusInfo.shortLabel}</span>
                        </span>
                      </td>

                      {/* Ação: Ver ficha e Apagar */}
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectStudent(student);
                            }}
                            className="inline-flex items-center gap-1 text-xs font-bold text-slate-700 hover:text-white hover:bg-[#f75142] bg-slate-100 px-3 py-1.5 rounded-lg transition-all cursor-pointer"
                          >
                            <span>Ver ficha</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setStudentToDelete({ id: student.id, name: student.name });
                            }}
                            className="inline-flex items-center gap-1 text-xs font-bold text-rose-700 hover:bg-rose-100 bg-rose-50 border border-rose-200 px-2.5 py-1.5 rounded-lg transition-all cursor-pointer"
                            title="Apagar cadastro deste aluno"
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

        {/* MODO GRELHA DE FICHAS (E adaptado para mobile) */}
        {(viewMode === 'cards' || filteredAndSortedStudents.length > 0) && (
          <div className={viewMode === 'cards' ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4' : 'hidden'}>
            {filteredAndSortedStudents.map((student) => {
              const media = getStudentMedia(student);
              const mediaFormatted = media.replace('.', ',');
              const mediaNum = parseFloat(media);
              const statusInfo = getStudentStatusInfo(student);
              const StatusIcon = statusInfo.icon;

              return (
                <div
                  key={student.id}
                  onClick={() => onSelectStudent(student)}
                  className="bg-white hover:bg-slate-50/60 border border-slate-200 hover:border-[#232529] rounded-2xl p-4 transition-all cursor-pointer hover:shadow-xs group flex flex-col justify-between"
                >
                  <div>
                    {/* Topo: Foto e Identificação */}
                    <div className="flex items-start justify-between gap-2.5 pb-3 border-b border-slate-100">
                      <div className="flex items-center gap-3">
                        <div className="relative shrink-0">
                          {student.foto ? (
                            <img
                              src={student.foto}
                              alt={student.name}
                              className="w-10 h-10 rounded-full object-cover border border-slate-200"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-full bg-slate-100 text-slate-800 font-bold text-xs flex items-center justify-center border border-slate-200 group-hover:bg-[#f75142] group-hover:text-white transition-colors">
                              {student.name.charAt(0)}
                            </div>
                          )}
                          <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-[#f75142] text-white text-[9px] font-bold flex items-center justify-center border border-white">
                            {student.numeroChamada || '-'}
                          </span>
                        </div>

                        <div>
                          <h4 className="text-sm font-bold text-slate-900 group-hover:text-[#f75142] transition-colors leading-snug line-clamp-1">
                            {student.name}
                          </h4>
                          <span className="text-xs text-slate-500 block mt-0.5 tabular-nums">
                            {student.idade || 9} anos, {student.genero === 'F' ? 'Feminino' : 'Masculino'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Dados Chave: Apenas Situação */}
                    <div className="py-2.5 flex items-center justify-between text-xs">
                      <span className="text-slate-400 font-bold text-[11px] uppercase">Situação:</span>
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md border ${statusInfo.badgeClass}`}
                        title={statusInfo.label}
                      >
                        <StatusIcon className="w-3 h-3 shrink-0" />
                        <span>{statusInfo.shortLabel}</span>
                      </span>
                    </div>
                  </div>

                  {/* Rodapé com Botão */}
                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setStudentToDelete({ id: student.id, name: student.name });
                      }}
                      className="inline-flex items-center gap-1 text-xs font-bold text-rose-600 hover:text-rose-800 cursor-pointer"
                      title="Apagar cadastro deste aluno"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Apagar</span>
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectStudent(student);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-bold text-slate-700 hover:text-[#232529] group-hover:underline cursor-pointer"
                    >
                      <span>Ver ficha</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Modal de Confirmação para Apagar Aluno */}
        {studentToDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-150">
            <div className="bg-white w-full max-w-md rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] shadow-2xl p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Apagar Registo do Aluno</h3>
                  <p className="text-xs text-slate-500">Esta ação remove o registo do sistema e atualiza as estatísticas da escola.</p>
                </div>
              </div>
              <p className="text-xs text-slate-700 leading-relaxed bg-slate-50 p-3 rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04]">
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

        {/* Estado vazio */}
        {filteredAndSortedStudents.length === 0 && (
          <div className="text-center py-12 px-4 bg-slate-50/60 rounded-xl border border-dashed border-slate-200">
            <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 text-slate-400 flex items-center justify-center mx-auto mb-2.5 shadow-2xs">
              <Search className="w-5 h-5" />
            </div>
            <h4 className="text-sm font-bold text-slate-800 mb-1">
              Nenhum aluno encontrado
            </h4>
            <p className="text-xs text-slate-500 max-w-sm mx-auto mb-3">
              Não encontramos alunos para o termo pesquisado ou filtros aplicados.
            </p>
            <button
              onClick={resetAllFilters}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-white bg-[#f75142] hover:bg-[#f75142] px-3.5 py-2 rounded-xl transition-all cursor-pointer shadow-2xs"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Restabelecer filtros</span>
            </button>
          </div>
        )}
      </div>
        </>
      )}

      {/* Modal: Ver Comunicados (Sem poluir a tela principal) */}
      {isAnnouncementsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] shadow-xl w-full max-w-xl max-h-[85vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-[#f75142] text-white flex items-center justify-center">
                  <Megaphone className="w-4 h-4 text-[#f75142]" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Comunicados & Editais da Escola
                  </h3>
                  <p className="text-xs text-slate-500">
                    Orientações da direção pedagógica e prazos administrativos
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsAnnouncementsModalOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Abas: Activos vs Encerrados */}
            <div className="px-5 pt-3 border-b border-slate-100 flex gap-4">
              <button
                onClick={() => setAnnouncementsTab('ativos')}
                className={`pb-2.5 text-xs font-bold transition-all border-b-2 cursor-pointer ${
                  announcementsTab === 'ativos'
                    ? 'border-[#f75142] text-[#f75142]'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Em vigor ({activeAnnouncements.length})
              </button>
              <button
                onClick={() => setAnnouncementsTab('encerrados')}
                className={`pb-2.5 text-xs font-bold transition-all border-b-2 cursor-pointer ${
                  announcementsTab === 'encerrados'
                    ? 'border-[#f75142] text-[#f75142]'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Encerrados ({expiredAnnouncements.length})
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 overflow-y-auto space-y-3.5 flex-1">
              {announcementsTab === 'ativos' && activeAnnouncements.map((ad) => (
                <div key={ad.id} className="p-4 rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] bg-slate-50/70 hover:bg-slate-50 transition-colors">
                  <div className="flex items-start justify-between gap-2 mb-1.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#232529] bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                      Em vigor
                    </span>
                    <span className="text-[11px] font-semibold text-slate-500">
                      Expira a {new Date(ad.expirationDate).toLocaleDateString('pt-PT')}
                    </span>
                  </div>
                  <h4 className="text-sm font-bold text-slate-900 mb-1">
                    {ad.title}
                  </h4>
                  <p className="text-xs text-slate-600 mb-3 leading-relaxed">
                    {ad.description}
                  </p>
                  {ad.demandType === 'notas' && (
                    <button
                      onClick={() => {
                        setIsAnnouncementsModalOpen(false);
                        setActiveWorkspaceTab('lancar-notas');
                      }}
                      className="text-xs font-bold text-[#f75142] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>Lançar notas agora</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}

              {announcementsTab === 'encerrados' && expiredAnnouncements.map((ad) => (
                <div key={ad.id} className="p-4 rounded-[20px] shadow-[0_6px_20px_-14px_rgba(35,37,41,0.14)] ring-1 ring-[#232529]/[0.04] bg-slate-50/40 text-slate-500">
                  <div className="flex items-start justify-between gap-2 mb-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                      Prazo encerrado
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Expirou a {new Date(ad.expirationDate).toLocaleDateString('pt-PT')}
                    </span>
                  </div>
                  <h4 className="text-sm font-bold text-slate-700 mb-1 line-through decoration-slate-400">
                    {ad.title}
                  </h4>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    {ad.description}
                  </p>
                </div>
              ))}

              {announcementsTab === 'ativos' && activeAnnouncements.length === 0 && (
                <div className="text-center py-8 text-xs text-slate-500 font-medium">
                  Não há editais ativos no momento.
                </div>
              )}
              {announcementsTab === 'encerrados' && expiredAnnouncements.length === 0 && (
                <div className="text-center py-8 text-xs text-slate-500 font-medium">
                  Nenhum edital encerrado no histórico.
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-slate-100 flex justify-end bg-slate-50">
              <button
                onClick={() => setIsAnnouncementsModalOpen(false)}
                className="text-xs font-bold text-slate-700 hover:text-slate-900 bg-white border border-slate-200 px-4 py-2 rounded-xl transition-all cursor-pointer shadow-2xs"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Área Guiada de Lançamento Oficial de Notas (Mini-Pauta) */}
      {(activeWorkspaceTab === 'lancar-notas' || isGradeModalOpen) && isTeacherUser && (
        <div
          id="lancar-notas-workspace"
          className="bg-white rounded-2xl border border-neutral-300 shadow-sm overflow-hidden animate-in fade-in duration-150"
        >
          {/* Cabeçalho da Mini-Pauta */}
          <div className="p-4 sm:p-5 border-b border-[#232529]/[0.06] flex flex-wrap items-center justify-between gap-3 bg-[#F2F2F7] text-[#232529]">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-white/10 text-white flex items-center justify-center border border-white/15">
                <Award className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-white">
                  Mini-Pauta de Notas, {selectedTrimestre}º Trimestre ({selectedDiscipline})
                </h3>
                <p className="text-xs text-neutral-300">
                  {selectedMiniPautaClasse}, {selectedMiniPautaTurma}, {activeTurmaInfo.sala}, Docente:{' '}
                  <strong className="text-white">{activeTeacherName}</strong>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveWorkspaceTab('alunos');
                setIsGradeModalOpen(false);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-bold bg-white/10 hover:bg-white/20 text-white px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Voltar à Lista da Turma</span>
            </button>
          </div>

          {/* Guia em 3 Passos Claros */}
          <div className="p-4 sm:p-5 bg-neutral-50 border-b border-neutral-200 grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Passo 1 */}
            <div className="bg-white border border-neutral-200 rounded-xl p-3 space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-neutral-900">
                1. Selecionar Classe, Turma e Sala
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={selectedMiniPautaClasse}
                  onChange={(e) => {
                    const nextC = normalizeClasseName(e.target.value);
                    setSelectedMiniPautaClasse(nextC);
                    setSelectedMiniPautaSala('Todas as Salas');
                    const nextTurmas = teacherAssignedTurmas
                      .filter((a) => normalizeClasseName(a.gradeClass) === nextC)
                      .map((a) => normalizeTurmaName(a.turma));
                    const nextT = nextTurmas[0] || selectedMiniPautaTurma;
                    setSelectedMiniPautaTurma(nextT);
                    const nextAsg = teacherAssignedTurmas.find(
                      (a) =>
                        normalizeClasseName(a.gradeClass) === nextC &&
                        normalizeTurmaName(a.turma) === nextT
                    );
                    const nextDiscs = getAssignedDisciplinasForTeacherTurma(
                      nextAsg?.subject,
                      undefined,
                      nextC
                    );
                    if (!nextDiscs.includes(selectedDiscipline)) {
                      setSelectedDiscipline(nextDiscs[0] || 'Língua Portuguesa');
                    }
                  }}
                  className="text-xs font-bold text-neutral-900 bg-neutral-50 border border-neutral-300 rounded-lg px-2 py-1.5 outline-none cursor-pointer"
                >
                  {allowedModalClasses.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>

                <select
                  value={selectedMiniPautaTurma}
                  onChange={(e) => {
                    const nextT = normalizeTurmaName(e.target.value);
                    setSelectedMiniPautaTurma(nextT);
                    setSelectedMiniPautaSala('Todas as Salas');
                    const nextAsg = teacherAssignedTurmas.find(
                      (a) =>
                        normalizeClasseName(a.gradeClass) === normalizeClasseName(selectedMiniPautaClasse) &&
                        normalizeTurmaName(a.turma) === nextT
                    );
                    const nextDiscs = getAssignedDisciplinasForTeacherTurma(
                      nextAsg?.subject,
                      undefined,
                      selectedMiniPautaClasse
                    );
                    if (!nextDiscs.includes(selectedDiscipline)) {
                      setSelectedDiscipline(nextDiscs[0] || 'Língua Portuguesa');
                    }
                  }}
                  className="text-xs font-bold text-neutral-900 bg-neutral-50 border border-neutral-300 rounded-lg px-2 py-1.5 outline-none cursor-pointer"
                >
                  {allowedModalTurmas.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>

                <select
                  value={selectedMiniPautaSala}
                  onChange={(e) => setSelectedMiniPautaSala(e.target.value)}
                  className="text-xs font-bold text-neutral-900 bg-neutral-50 border border-neutral-300 rounded-lg px-2 py-1.5 outline-none cursor-pointer"
                >
                  <option value="Todas as Salas">
                    {activeTurmaInfo.availableSalas.length === 1
                      ? activeTurmaInfo.availableSalas[0]
                      : `Todas`}
                  </option>
                  {activeTurmaInfo.availableSalas.length > 1 &&
                    activeTurmaInfo.availableSalas.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                </select>
              </div>
            </div>

            {/* Passo 2 */}
            <div className="bg-white border border-neutral-200 rounded-xl p-3 space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-neutral-900">
                2. Escolher Disciplina
              </div>
              <select
                value={selectedDiscipline}
                onChange={(e) => setSelectedDiscipline(e.target.value)}
                disabled={allowedModalDisciplines.length === 0}
                className="w-full text-xs font-bold text-neutral-900 bg-neutral-50 border border-neutral-300 rounded-lg px-2.5 py-1.5 outline-none cursor-pointer disabled:opacity-60"
              >
                {allowedModalDisciplines.length === 0 ? (
                  <option value="">Sem disciplinas atribuídas (0)</option>
                ) : (
                  allowedModalDisciplines.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))
                )}
              </select>
            </div>

            {/* Passo 3 */}
            <div className="bg-white border border-neutral-200 rounded-xl p-3 space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-neutral-900">
                3. Escolher Trimestre
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(['I', 'II', 'III'] as const).map((trim) => {
                  const isSubmitted = Boolean(existingMiniPautaForTarget?.trimestresSubmetidos?.includes(trim));
                  return (
                    <button
                      key={trim}
                      type="button"
                      onClick={() => setSelectedTrimestre(trim)}
                      className={`px-2 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1 border ${
                        selectedTrimestre === trim
                          ? 'bg-white text-[#232529] shadow-[var(--shadow-soft-pill)]'
                          : 'bg-neutral-50 text-neutral-700 border-neutral-300 hover:bg-neutral-100'
                      }`}
                    >
                      <span>{trim}º Trim</span>
                      {isSubmitted && (
                        <CheckCircle2
                          className={`w-3 h-3 ${selectedTrimestre === trim ? 'text-neutral-300' : 'text-neutral-700'}`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Barra normativa Decreto Executivo n.º 424/25 */}
          {(() => {
            const modalScale = getGradingScaleForClass(selectedMiniPautaClasse);
            const examClassActive = isNationalExamClass(selectedMiniPautaClasse);
            const isExamThirdTrim = examClassActive && selectedTrimestre === 'III';
            const isTwelfth = isTwelfthGradeExamClass(selectedMiniPautaClasse);
            return (
              <div className="px-5 py-2.5 bg-neutral-100 border-b border-neutral-200 text-[11px] font-semibold text-neutral-700 flex flex-wrap items-center justify-between gap-2">
                <span>
                  {selectedMiniPautaClasse}, 
                  <strong className="text-neutral-900">{modalScale.badgeText}</strong>
                </span>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-neutral-700">
                    {isExamThirdTrim ? (
                      <>
                        Anexo III (Classe de Exame):{' '}
                        <strong>
                          MT3 = (MT1 + MT2 + MAC3) ÷ 3, MFED = {isTwelfth ? '50% MT3 + 50% EN' : '60% MT3 + 40% EN'}
                        </strong>
                      </>
                    ) : (
                      <>
                        Decreto 424/25: <strong>MT = (MAC + NPT) ÷ 2</strong> (arredondamento às unidades)
                      </>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowSpecialExamsPanel((v) => !v)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                      showSpecialExamsPanel
                        ? 'bg-white text-[#232529] shadow-[var(--shadow-soft-pill)]'
                        : 'bg-white text-neutral-800 border-neutral-300 hover:bg-neutral-50'
                    }`}
                  >
                    {showSpecialExamsPanel ? 'Ocultar Época Especial' : 'Época Especial & Apreciação'}
                  </button>
                </div>
              </div>
            );
          })()}

          {!canEditCurrentMiniPauta && (
            <div className="px-5 py-2.5 bg-neutral-100 border-b border-neutral-300 text-xs font-bold text-neutral-900 flex items-center gap-2">
              <Lock className="w-4 h-4 shrink-0 text-neutral-700" />
              <span>
                {allowedModalDisciplines.length === 0
                  ? 'Nenhuma disciplina atribuída a esta turma pela Direcção.'
                  : !isOwnMiniPauta && existingMiniPautaForTarget
                  ? `Edição bloqueada: esta mini-pauta pertence ao(à) professor(a) ${existingMiniPautaForTarget.teacherName}.`
                  : 'Apenas o professor titular atribuído a esta turma e disciplina pode lançar ou editar estas notas.'}
              </span>
            </div>
          )}

          {gradeSaveNotification && (
            <div className="px-5 py-3 bg-[#F2F2F7] border-b border-[#232529]/[0.06] text-xs font-bold text-[#232529] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-[#f75142]" />
              <span>{gradeSaveNotification}</span>
            </div>
          )}

          {gradeSaveError && (
            <div
              role="alert"
              className="px-5 py-3 bg-[#f75142] text-white border-b border-[#f75142] text-xs font-bold flex items-center justify-between gap-2"
            >
              <span>{gradeSaveError}</span>
              <button
                type="button"
                onClick={() => setGradeSaveError(null)}
                className="underline text-white/90 hover:text-white shrink-0 cursor-pointer"
              >
                Fechar
              </button>
            </div>
          )}

          {/* Lista de Alunos Matriculados para Lançamento de Notas */}
          <div className="p-4 sm:p-5 overflow-x-auto space-y-4">
            {activeConsolidatedPauta.students.length === 0 ? (
              <div className="text-center py-10 px-4 bg-neutral-50 rounded-xl border border-dashed border-neutral-300">
                <Users className="w-8 h-8 text-neutral-400 mx-auto mb-2" />
                <h4 className="text-sm font-bold text-neutral-800 mb-1">
                  Nenhum aluno matriculado em {selectedMiniPautaClasse}, {selectedMiniPautaTurma}
                </h4>
              </div>
            ) : (() => {
              const modalScale = getGradingScaleForClass(selectedMiniPautaClasse);
              const examClassActive = isNationalExamClass(selectedMiniPautaClasse);
              const isExamThirdTrim = examClassActive && selectedTrimestre === 'III';

              return (
                <>
                  <div className="border border-neutral-300 rounded-xl overflow-hidden">
                    <table className="w-full text-left border-collapse text-xs tabular-nums">
                      <thead className="bg-neutral-100 text-neutral-800 border-b border-neutral-300 font-bold uppercase text-[11px]">
                        <tr>
                          <th className="py-2.5 px-3 text-center w-10">Nº</th>
                          <th className="py-2.5 px-3">Aluno Matriculado</th>
                          <th className="py-2.5 px-2 text-center w-32" title="Média das Avaliações Contínuas (Anexo III)">
                            MAC ({selectedTrimestre}ºT)
                          </th>
                          {isExamThirdTrim ? (
                            <>
                              <th className="py-2.5 px-2 text-center w-20 bg-neutral-200/70" title="MT3 = (MT1 + MT2 + MACT3) / 3">
                                MT3
                              </th>
                              <th className="py-2.5 px-2 text-center w-28" title="Nota do Exame Nacional (Anexo III)">
                                EN (Exame)
                              </th>
                              <th className="py-2.5 px-2 text-center w-24 bg-neutral-200/80" title="Média Final de Exame na Disciplina">
                                MFED
                              </th>
                            </>
                          ) : (
                            <>
                              <th className="py-2.5 px-2 text-center w-28" title="Nota da Prova Trimestral (Anexo III)">
                                NPT ({selectedTrimestre}ºT)
                              </th>
                              <th className="py-2.5 px-3 text-center w-24 bg-neutral-200/80">
                                MT{selectedTrimestre === 'I' ? '1' : selectedTrimestre === 'II' ? '2' : '3'}
                              </th>
                            </>
                          )}
                          <th className="py-2.5 px-2 text-center w-20" title="Faltas injustificadas no trimestre (Art. 25.º)">
                            Faltas
                          </th>
                          <th className="py-2.5 px-3 text-center w-28">Situação</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-200">
                        {activeConsolidatedPauta.students.map((stu, idx) => {
                          const trimKey = selectedTrimestre === 'I' ? 't1' : selectedTrimestre === 'II' ? 't2' : 't3';
                          const existingDisc = stu.byDiscipline[selectedDiscipline];
                          const savedTrim = existingDisc?.[trimKey] || { mac: 0, nt: 0, npt: 0, mt: 0 };

                          const inputKey = `${stu.studentId || stu.nomeCompleto}::${selectedMiniPautaClasse}::${selectedMiniPautaTurma}::${selectedDiscipline}::${selectedTrimestre}`;
                          const examKey = `${stu.studentId || stu.nomeCompleto}::${selectedMiniPautaClasse}::${selectedMiniPautaTurma}::${selectedDiscipline}`;

                          const currentEntry = gradeInputs[inputKey] ?? {
                            mac: savedTrim.mac,
                            nt: savedTrim.npt ?? savedTrim.nt ?? 0,
                            faltasInjustificadas: savedTrim.faltasInjustificadas ?? 0,
                          };
                          const currentExam = extraExamInputs[examKey] ?? {
                            exameNacional: existingDisc?.exameNacional ?? null,
                            isExameCombinado: Boolean(existingDisc?.isExameCombinado),
                            notaCombinada1: existingDisc?.notaCombinada1 ?? null,
                            notaCombinada2: existingDisc?.notaCombinada2 ?? null,
                            exameRecurso: existingDisc?.exameRecurso ?? null,
                            exameExtraordinario: existingDisc?.exameExtraordinario ?? null,
                            exameMelhoria: existingDisc?.exameMelhoria ?? null,
                            apreciacaoDescritiva: existingDisc?.apreciacaoDescritiva ?? '',
                          };

                          const mt1Val = existingDisc?.t1?.mt ?? 0;
                          const mt2Val = existingDisc?.t2?.mt ?? 0;
                          const liveMt = isExamThirdTrim
                            ? calcOfficialMT3ExamClass(mt1Val, mt2Val, currentEntry.mac)
                            : calcMT(currentEntry.mac, currentEntry.nt);
                          const liveMfed =
                            isExamThirdTrim && (currentExam.exameNacional ?? 0) > 0
                              ? calcOfficialMFED(liveMt, currentExam.exameNacional ?? 0, selectedMiniPautaClasse)
                              : liveMt;
                          const evalScore = isExamThirdTrim ? liveMfed : liveMt;
                          const isEvaluated = evalScore > 0;
                          const isPassed = !isEvaluated || isPassingGradeForClass(evalScore, selectedMiniPautaClasse);
                          const isDirtyRow = Boolean(gradeInputs[inputKey] || extraExamInputs[examKey]);

                          const updateScore = (field: 'mac' | 'nt', rawStr: string) => {
                            const fieldKey = `${inputKey}::${field}`;
                            setRawGradeStrings((prev) => ({ ...prev, [fieldKey]: rawStr }));
                            if (rawStr.trim() === '') {
                              setGradeInputs((prev) => ({
                                ...prev,
                                [inputKey]: {
                                  ...currentEntry,
                                  [field]: 0,
                                },
                              }));
                              return;
                            }
                            const parsed = parseFloat(rawStr.replace(',', '.'));
                            if (!Number.isFinite(parsed)) return;
                            const clamped = Math.max(0, Math.min(modalScale.maxNumeric, roundOfficialUnit(parsed)));
                            setGradeInputs((prev) => ({
                              ...prev,
                              [inputKey]: {
                                ...currentEntry,
                                [field]: clamped,
                              },
                            }));
                          };

                          const updateExamNumber = (
                            field: 'exameNacional' | 'notaCombinada1' | 'notaCombinada2' | 'exameRecurso' | 'exameExtraordinario' | 'exameMelhoria',
                            rawStr: string
                          ) => {
                            const trimmed = rawStr.trim();
                            if (trimmed === '') {
                              setExtraExamInputs((prev) => ({
                                ...prev,
                                [examKey]: { ...currentExam, [field]: null },
                              }));
                              return;
                            }
                            const parsed = parseFloat(trimmed.replace(',', '.'));
                            if (!Number.isFinite(parsed)) return;
                            const clamped = Math.max(0, Math.min(modalScale.maxNumeric, roundOfficialUnit(parsed)));
                            setExtraExamInputs((prev) => ({
                              ...prev,
                              [examKey]: { ...currentExam, [field]: clamped },
                            }));
                          };

                          const isMacCalcOpen = macCalcRowKey === inputKey;

                          return (
                            <tr key={stu.studentId || idx} className={`hover:bg-neutral-50 ${isDirtyRow ? 'bg-neutral-100/70' : ''}`}>
                              <td className="py-2.5 px-3 text-center font-bold text-neutral-600">
                                {idx + 1}
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="font-bold text-neutral-900 text-xs flex items-center gap-1.5">
                                  <span>{stu.nomeCompleto}</span>
                                  {isDirtyRow ? (
                                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-neutral-200 text-neutral-800 border border-neutral-300">
                                      Editado
                                    </span>
                                  ) : existingDisc?.trimestresSubmetidos?.includes(selectedTrimestre) ? (
                                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-700 border border-neutral-300">
                                      Guardado ✓
                                    </span>
                                  ) : null}
                                </div>
                                <div className="text-[10px] text-neutral-500 font-semibold flex items-center gap-2 mt-0.5">
                                  <span>Cód: {stu.codigo}</span> <span className="text-neutral-900 font-bold">{stu.sala || activeTurmaInfo.sala}</span>
                                  {existingDisc && existingDisc.mfd > 0 && (
                                    <> <span
                                        className={
                                          !isPassingGradeForClass(existingDisc.mfd, selectedMiniPautaClasse)
                                            ? 'text-red-700 font-bold'
                                            : 'text-neutral-700 font-bold'
                                        }
                                      >
                                        {examClassActive ? 'MFED' : 'MFD'}:{' '}
                                        {formatGradeForClass(existingDisc.mfd, selectedMiniPautaClasse)}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </td>

                              {/* Coluna MAC (com calculadora opcional de avaliações contínuas) */}
                              <td className="py-2 px-2 text-center">
                                {modalScale.scaleType === 'qualitativo' ? (
                                  <select
                                    disabled={!canEditCurrentMiniPauta}
                                    value={numericToQualitativeLabel(currentEntry.mac || 5, 10)}
                                    onChange={(e) => {
                                      if (!canEditCurrentMiniPauta) return;
                                      const num = qualitativeLabelToNumeric(
                                        e.target.value as QualitativeRatingLabel,
                                        10
                                      );
                                      setGradeInputs((prev) => ({
                                        ...prev,
                                        [inputKey]: {
                                          ...currentEntry,
                                          mac: num,
                                        },
                                      }));
                                    }}
                                    className="w-full px-2 py-1.5 bg-white border border-neutral-300 rounded-lg text-[11px] font-bold text-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900 disabled:bg-neutral-100 disabled:text-neutral-400"
                                  >
                                    {QUALITATIVE_SCALE_OPTIONS.map((opt) => (
                                      <option key={opt.label} value={opt.label}>
                                        {opt.shortLabel} - {opt.label}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <div className="inline-flex flex-col items-center gap-1">
                                    <div className="flex items-center gap-1">
                                      <input
                                        type="number"
                                        min="0"
                                        max={modalScale.maxNumeric}
                                        step="1"
                                        disabled={!canEditCurrentMiniPauta}
                                        value={
                                          `${inputKey}::mac` in rawGradeStrings
                                            ? rawGradeStrings[`${inputKey}::mac`]
                                            : String(currentEntry.mac)
                                        }
                                        onChange={(e) => {
                                          if (!canEditCurrentMiniPauta) return;
                                          updateScore('mac', e.target.value);
                                        }}
                                        onBlur={() => {
                                          setRawGradeStrings((prev) => {
                                            const fk = `${inputKey}::mac`;
                                            if (!(fk in prev)) return prev;
                                            const copy = { ...prev };
                                            delete copy[fk];
                                            return copy;
                                          });
                                        }}
                                        className={`w-16 px-2 py-1.5 bg-white border border-neutral-300 rounded-lg text-xs font-bold text-center focus:outline-none focus:ring-2 focus:ring-neutral-900/20 disabled:bg-neutral-100 ${
                                          currentEntry.mac > 0 && !isPassingGradeForClass(currentEntry.mac, selectedMiniPautaClasse)
                                            ? 'text-red-700'
                                            : 'text-neutral-900'
                                        }`}
                                      />
                                      {canEditCurrentMiniPauta && (
                                        <button
                                          type="button"
                                          title="Calcular MAC a partir de várias avaliações contínuas (ex: 12, 14, 15)"
                                          onClick={() => {
                                            setMacCalcRowKey(isMacCalcOpen ? null : inputKey);
                                            setMacCalcRaw('');
                                          }}
                                          className="px-1.5 py-1 rounded border border-neutral-300 bg-neutral-50 hover:bg-neutral-100 text-[10px] font-bold text-neutral-700 cursor-pointer"
                                        >
                                          Σ
                                        </button>
                                      )}
                                    </div>
                                    {isMacCalcOpen && (
                                      <div className="flex items-center gap-1 mt-0.5">
                                        <input
                                          type="text"
                                          placeholder="12, 14, 15"
                                          value={macCalcRaw}
                                          onChange={(e) => setMacCalcRaw(e.target.value)}
                                          className="w-24 px-1.5 py-1 text-[10px] bg-white border border-neutral-400 rounded text-neutral-900"
                                        />
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const nums = macCalcRaw
                                              .split(/[;,\s]+/)
                                              .map((x) => parseFloat(x.replace(',', '.')))
                                              .filter((n) => Number.isFinite(n) && n >= 0 && n <= modalScale.maxNumeric);
                                            if (nums.length > 0) {
                                              const computedMac = calcMACFromEvaluations(nums);
                                              setGradeInputs((prev) => ({
                                                ...prev,
                                                [inputKey]: { ...currentEntry, mac: computedMac },
                                              }));
                                            }
                                            setMacCalcRowKey(null);
                                            setMacCalcRaw('');
                                          }}
                                          className="px-2.5 py-1 rounded-full bg-[#F2F2F7] text-[#232529] text-[10px] font-bold cursor-pointer"
                                        >
                                          OK
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </td>

                              {/* Coluna NPT (Transição / I e II Trim) OU MT3 + EN + MFED (III Trim de Exame Nacional) */}
                              {isExamThirdTrim ? (
                                <>
                                  <td
                                    className={`py-2.5 px-2 text-center font-bold bg-neutral-100/80 ${
                                      liveMt > 0 && !isPassingGradeForClass(liveMt, selectedMiniPautaClasse)
                                        ? 'text-red-700'
                                        : 'text-neutral-900'
                                    }`}
                                  >
                                    {formatGradeForClass(liveMt, selectedMiniPautaClasse)}
                                  </td>
                                  <td className="py-2 px-2 text-center">
                                    <input
                                      type="number"
                                      min="0"
                                      max={modalScale.maxNumeric}
                                      step="1"
                                      disabled={!canEditCurrentMiniPauta}
                                      value={currentExam.exameNacional ?? ''}
                                      placeholder="EN"
                                      onChange={(e) => {
                                        if (!canEditCurrentMiniPauta) return;
                                        updateExamNumber('exameNacional', e.target.value);
                                      }}
                                      className={`w-16 px-2 py-1.5 bg-white border border-neutral-300 rounded-lg text-xs font-bold text-center focus:outline-none focus:ring-2 focus:ring-neutral-900/20 disabled:bg-neutral-100 ${
                                        (currentExam.exameNacional ?? 0) > 0 &&
                                        !isPassingGradeForClass(currentExam.exameNacional ?? 0, selectedMiniPautaClasse)
                                          ? 'text-red-700'
                                          : 'text-neutral-900'
                                      }`}
                                    />
                                  </td>
                                  <td
                                    className={`py-2.5 px-2 text-center font-bold bg-neutral-100 ${
                                      isEvaluated && !isPassed ? 'text-red-700' : 'text-neutral-900'
                                    }`}
                                  >
                                    {formatGradeForClass(liveMfed, selectedMiniPautaClasse)}
                                  </td>
                                </>
                              ) : (
                                <>
                                  <td className="py-2 px-2 text-center">
                                    {modalScale.scaleType === 'qualitativo' ? (
                                      <select
                                        disabled={!canEditCurrentMiniPauta}
                                        value={numericToQualitativeLabel(currentEntry.nt || 5, 10)}
                                        onChange={(e) => {
                                          if (!canEditCurrentMiniPauta) return;
                                          const num = qualitativeLabelToNumeric(
                                            e.target.value as QualitativeRatingLabel,
                                            10
                                          );
                                          setGradeInputs((prev) => ({
                                            ...prev,
                                            [inputKey]: {
                                              ...currentEntry,
                                              nt: num,
                                            },
                                          }));
                                        }}
                                        className="w-full px-2 py-1.5 bg-white border border-neutral-300 rounded-lg text-[11px] font-bold text-neutral-900 focus:outline-none focus:ring-1 focus:ring-neutral-900 disabled:bg-neutral-100 disabled:text-neutral-400"
                                      >
                                        {QUALITATIVE_SCALE_OPTIONS.map((opt) => (
                                          <option key={opt.label} value={opt.label}>
                                            {opt.shortLabel} - {opt.label}
                                          </option>
                                        ))}
                                      </select>
                                    ) : (
                                      <input
                                        type="number"
                                        min="0"
                                        max={modalScale.maxNumeric}
                                        step="1"
                                        disabled={!canEditCurrentMiniPauta}
                                        value={
                                          `${inputKey}::nt` in rawGradeStrings
                                            ? rawGradeStrings[`${inputKey}::nt`]
                                            : String(currentEntry.nt)
                                        }
                                        onChange={(e) => {
                                          if (!canEditCurrentMiniPauta) return;
                                          updateScore('nt', e.target.value);
                                        }}
                                        onBlur={() => {
                                          setRawGradeStrings((prev) => {
                                            const fk = `${inputKey}::nt`;
                                            if (!(fk in prev)) return prev;
                                            const copy = { ...prev };
                                            delete copy[fk];
                                            return copy;
                                          });
                                        }}
                                        className={`w-16 px-2 py-1.5 bg-white border border-neutral-300 rounded-lg text-xs font-bold text-center focus:outline-none focus:ring-2 focus:ring-neutral-900/20 disabled:bg-neutral-100 ${
                                          currentEntry.nt > 0 && !isPassingGradeForClass(currentEntry.nt, selectedMiniPautaClasse)
                                            ? 'text-red-700'
                                            : 'text-neutral-900'
                                        }`}
                                      />
                                    )}
                                  </td>

                                  <td
                                    className={`py-2.5 px-3 text-center font-bold bg-neutral-100 ${
                                      isEvaluated && !isPassed ? 'text-red-700' : 'text-neutral-900'
                                    }`}
                                  >
                                    {formatGradeForClass(liveMt, selectedMiniPautaClasse)}
                                  </td>
                                </>
                              )}

                              {/* Faltas Injustificadas no Trimestre (Art. 25.º) */}
                              <td className="py-2 px-2 text-center">
                                <input
                                  type="number"
                                  min="0"
                                  max="60"
                                  step="1"
                                  disabled={!canEditCurrentMiniPauta}
                                  value={currentEntry.faltasInjustificadas ?? 0}
                                  onChange={(e) => {
                                    if (!canEditCurrentMiniPauta) return;
                                    const val = Math.max(0, Math.min(60, parseInt(e.target.value || '0', 10) || 0));
                                    setGradeInputs((prev) => ({
                                      ...prev,
                                      [inputKey]: { ...currentEntry, faltasInjustificadas: val },
                                    }));
                                  }}
                                  className="w-14 px-1.5 py-1.5 bg-white border border-neutral-300 rounded-lg text-xs font-bold text-center text-neutral-900 disabled:bg-neutral-100"
                                />
                              </td>

                              <td className="py-2.5 px-3 text-center">
                                {(() => {
                                  const label = !isEvaluated
                                    ? 'Em Avaliação'
                                    : isPassed
                                    ? 'Positiva'
                                    : 'Negativa';
                                  const redNeg = isArt35NegativeMention(label);
                                  return (
                                    <span
                                      className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] border ${
                                        redNeg
                                          ? 'bg-red-50/70 text-red-700 font-bold border-red-200'
                                          : 'bg-neutral-100 text-neutral-900 font-semibold border-neutral-300'
                                      }`}
                                    >
                                      {label}
                                    </span>
                                  );
                                })()}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Painel Opcional de Época Especial (Arts. 31.º–34.º), Exame Combinado (MEC) e Apreciação Descritiva (Art. 16.º n.º 3) */}
                  {showSpecialExamsPanel && (
                    <div className="border border-neutral-300 rounded-xl overflow-hidden bg-white">
                      <div className="px-4 py-2.5 bg-neutral-100 border-b border-neutral-300 flex items-center justify-between">
                        <span className="text-xs font-bold uppercase tracking-wider text-neutral-900">
                          Época Especial, Exames Combinados (MEC) e Apreciação Descritiva, {selectedDiscipline}
                        </span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs tabular-nums">
                          <thead className="bg-neutral-50 border-b border-neutral-200 text-[10px] font-bold uppercase text-neutral-700">
                            <tr>
                              <th className="py-2 px-3">Aluno</th>
                              <th className="py-2 px-2 text-center w-24" title="Art. 31.º — Substitui nota anterior">
                                Recurso
                              </th>
                              <th className="py-2 px-2 text-center w-24" title="Art. 32.º — Substitui nota anterior">
                                Extraord.
                              </th>
                              <th className="py-2 px-2 text-center w-24" title="Art. 34.º — Prevalece a nota mais alta">
                                Melhoria
                              </th>
                              <th className="py-2 px-2 text-center w-44" title="Exame Combinado: MEC = (N1 + N2) / 2">
                                Combinado (N1 / N2)
                              </th>
                              <th className="py-2 px-3">Apreciação Descritiva (Art. 16.º)</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-neutral-200">
                            {activeConsolidatedPauta.students.map((stu, idx) => {
                              const existingDisc = stu.byDiscipline[selectedDiscipline];
                              const examKey = `${stu.studentId || stu.nomeCompleto}::${selectedMiniPautaClasse}::${selectedMiniPautaTurma}::${selectedDiscipline}`;
                              const currentExam = extraExamInputs[examKey] ?? {
                                exameNacional: existingDisc?.exameNacional ?? null,
                                isExameCombinado: Boolean(existingDisc?.isExameCombinado),
                                notaCombinada1: existingDisc?.notaCombinada1 ?? null,
                                notaCombinada2: existingDisc?.notaCombinada2 ?? null,
                                exameRecurso: existingDisc?.exameRecurso ?? null,
                                exameExtraordinario: existingDisc?.exameExtraordinario ?? null,
                                exameMelhoria: existingDisc?.exameMelhoria ?? null,
                                apreciacaoDescritiva: existingDisc?.apreciacaoDescritiva ?? '',
                              };

                              const setNum = (
                                field: 'exameRecurso' | 'exameExtraordinario' | 'exameMelhoria' | 'notaCombinada1' | 'notaCombinada2',
                                raw: string
                              ) => {
                                const trimmed = raw.trim();
                                const val =
                                  trimmed === ''
                                    ? null
                                    : Math.max(0, Math.min(modalScale.maxNumeric, roundOfficialUnit(parseFloat(trimmed.replace(',', '.')) || 0)));
                                setExtraExamInputs((prev) => ({
                                  ...prev,
                                  [examKey]: {
                                    ...currentExam,
                                    [field]: val,
                                    ...(field === 'notaCombinada1' || field === 'notaCombinada2'
                                      ? { isExameCombinado: true }
                                      : {}),
                                  },
                                }));
                              };

                              return (
                                <tr key={stu.studentId || idx} className="hover:bg-neutral-50">
                                  <td className="py-2 px-3 font-bold text-neutral-900 whitespace-nowrap">
                                    {idx + 1}. {stu.nomeCompleto}
                                  </td>
                                  <td className="py-1.5 px-2 text-center">
                                    <input
                                      type="number"
                                      min="0"
                                      max={modalScale.maxNumeric}
                                      disabled={!canEditCurrentMiniPauta}
                                      value={currentExam.exameRecurso ?? ''}
                                      placeholder="—"
                                      onChange={(e) => setNum('exameRecurso', e.target.value)}
                                      className="w-16 px-1.5 py-1 bg-white border border-neutral-300 rounded text-xs font-bold text-center text-neutral-900"
                                    />
                                  </td>
                                  <td className="py-1.5 px-2 text-center">
                                    <input
                                      type="number"
                                      min="0"
                                      max={modalScale.maxNumeric}
                                      disabled={!canEditCurrentMiniPauta}
                                      value={currentExam.exameExtraordinario ?? ''}
                                      placeholder="—"
                                      onChange={(e) => setNum('exameExtraordinario', e.target.value)}
                                      className="w-16 px-1.5 py-1 bg-white border border-neutral-300 rounded text-xs font-bold text-center text-neutral-900"
                                    />
                                  </td>
                                  <td className="py-1.5 px-2 text-center">
                                    <input
                                      type="number"
                                      min="0"
                                      max={modalScale.maxNumeric}
                                      disabled={!canEditCurrentMiniPauta}
                                      value={currentExam.exameMelhoria ?? ''}
                                      placeholder="—"
                                      onChange={(e) => setNum('exameMelhoria', e.target.value)}
                                      className="w-16 px-1.5 py-1 bg-white border border-neutral-300 rounded text-xs font-bold text-center text-neutral-900"
                                    />
                                  </td>
                                  <td className="py-1.5 px-2 text-center">
                                    <div className="flex items-center justify-center gap-1">
                                      <input
                                        type="number"
                                        min="0"
                                        max={modalScale.maxNumeric}
                                        disabled={!canEditCurrentMiniPauta}
                                        value={currentExam.notaCombinada1 ?? ''}
                                        placeholder="N1"
                                        onChange={(e) => setNum('notaCombinada1', e.target.value)}
                                        className="w-14 px-1 py-1 bg-white border border-neutral-300 rounded text-xs font-bold text-center text-neutral-900"
                                      />
                                      <span className="text-neutral-400">/</span>
                                      <input
                                        type="number"
                                        min="0"
                                        max={modalScale.maxNumeric}
                                        disabled={!canEditCurrentMiniPauta}
                                        value={currentExam.notaCombinada2 ?? ''}
                                        placeholder="N2"
                                        onChange={(e) => setNum('notaCombinada2', e.target.value)}
                                        className="w-14 px-1 py-1 bg-white border border-neutral-300 rounded text-xs font-bold text-center text-neutral-900"
                                      />
                                    </div>
                                  </td>
                                  <td className="py-1.5 px-3">
                                    <input
                                      type="text"
                                      disabled={!canEditCurrentMiniPauta}
                                      value={currentExam.apreciacaoDescritiva ?? ''}
                                      placeholder="Observação pedagógica qualitativa..."
                                      onChange={(e) => {
                                        setExtraExamInputs((prev) => ({
                                          ...prev,
                                          [examKey]: {
                                            ...currentExam,
                                            apreciacaoDescritiva: e.target.value,
                                          },
                                        }));
                                      }}
                                      className="w-full min-w-[200px] px-2 py-1 bg-white border border-neutral-300 rounded text-xs text-neutral-900"
                                    />
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              );
            })()}
          </div>

          {/* Rodapé com Acções de Gravação e Sincronização */}
          <div className="p-4 border-t border-neutral-200 flex flex-wrap items-center justify-between gap-3 bg-neutral-50">
            <button
              type="button"
              onClick={() => {
                setActiveWorkspaceTab('alunos');
                setIsGradeModalOpen(false);
              }}
              className="text-xs font-bold text-neutral-600 hover:text-neutral-900 px-3 py-2 cursor-pointer"
            >
              Ver Lista de Alunos
            </button>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={isSavingGrades || !canEditCurrentMiniPauta || activeConsolidatedPauta.students.length === 0}
                onClick={async () => {
                  if (isSavingGrades || !canEditCurrentMiniPauta || activeConsolidatedPauta.students.length === 0) return;
                  setIsSavingGrades(true);
                  setGradeSaveError(null);
                  setGradeSaveNotification(null);
                  try {
                  const modalScale = getGradingScaleForClass(selectedMiniPautaClasse);
                  const examClassActive = isNationalExamClass(selectedMiniPautaClasse);
                  const resolvedSchoolName =
                    effectiveSchoolName ||
                    activeConsolidatedPauta.schoolName ||
                    '';

                  const rows = activeConsolidatedPauta.students.map((stu, idx) => {
                    const existingDisc = stu.byDiscipline[selectedDiscipline];
                    const prevT1 = existingDisc?.t1
                      ? {
                          mac: existingDisc.t1.mac,
                          nt: existingDisc.t1.npt ?? existingDisc.t1.nt ?? 0,
                          faltasInjustificadas: existingDisc.t1.faltasInjustificadas ?? 0,
                        }
                      : { mac: 0, nt: 0, faltasInjustificadas: 0 };
                    const prevT2 = existingDisc?.t2
                      ? {
                          mac: existingDisc.t2.mac,
                          nt: existingDisc.t2.npt ?? existingDisc.t2.nt ?? 0,
                          faltasInjustificadas: existingDisc.t2.faltasInjustificadas ?? 0,
                        }
                      : { mac: 0, nt: 0, faltasInjustificadas: 0 };
                    const prevT3 = existingDisc?.t3
                      ? {
                          mac: existingDisc.t3.mac,
                          nt: existingDisc.t3.npt ?? existingDisc.t3.nt ?? 0,
                          faltasInjustificadas: existingDisc.t3.faltasInjustificadas ?? 0,
                        }
                      : { mac: 0, nt: 0, faltasInjustificadas: 0 };

                    const getTrimInput = (
                      trim: 'I' | 'II' | 'III',
                      fallback: { mac: number; nt: number; faltasInjustificadas?: number }
                    ) => {
                      const key = `${stu.studentId || stu.nomeCompleto}::${selectedMiniPautaClasse}::${selectedMiniPautaTurma}::${selectedDiscipline}::${trim}`;
                      return gradeInputs[key] ?? fallback;
                    };

                    const t1Input = getTrimInput('I', prevT1);
                    const t2Input = getTrimInput('II', prevT2);
                    const t3Input = getTrimInput('III', prevT3);

                    const examKey = `${stu.studentId || stu.nomeCompleto}::${selectedMiniPautaClasse}::${selectedMiniPautaTurma}::${selectedDiscipline}`;
                    const examState = extraExamInputs[examKey] ?? {
                      exameNacional: existingDisc?.exameNacional ?? null,
                      isExameCombinado: Boolean(existingDisc?.isExameCombinado),
                      notaCombinada1: existingDisc?.notaCombinada1 ?? null,
                      notaCombinada2: existingDisc?.notaCombinada2 ?? null,
                      exameRecurso: existingDisc?.exameRecurso ?? null,
                      exameExtraordinario: existingDisc?.exameExtraordinario ?? null,
                      exameMelhoria: existingDisc?.exameMelhoria ?? null,
                      apreciacaoDescritiva: existingDisc?.apreciacaoDescritiva ?? '',
                    };

                    const mt1 = calcMT(t1Input.mac, t1Input.nt);
                    const mt2 = calcMT(t2Input.mac, t2Input.nt);
                    const mt3 =
                      examClassActive && t3Input.nt <= 0
                        ? calcOfficialMT3ExamClass(mt1, mt2, t3Input.mac)
                        : calcMT(t3Input.mac, t3Input.nt);

                    const submittedSet = Array.from(
                      new Set<'I' | 'II' | 'III'>([
                        ...(existingDisc?.trimestresSubmetidos || []),
                        selectedTrimestre,
                      ])
                    );

                    const hasComb =
                      Boolean(examState.isExameCombinado) &&
                      ((examState.notaCombinada1 ?? 0) > 0 || (examState.notaCombinada2 ?? 0) > 0);
                    const mecVal = hasComb
                      ? calcOfficialMEC(examState.notaCombinada1 ?? 0, examState.notaCombinada2 ?? 0)
                      : null;
                    const mfedVal =
                      examClassActive && (examState.exameNacional ?? 0) > 0
                        ? calcOfficialMFED(mt3, examState.exameNacional ?? 0, selectedMiniPautaClasse)
                        : null;

                    const baseFinal = hasComb && mecVal
                      ? calcOfficialMFDCombined(t1Input.mac, t2Input.mac, t3Input.mac, mecVal)
                      : mfedVal
                      ? mfedVal
                      : calcMFD(mt1, mt2, mt3, submittedSet);

                    const mfd = applySpecialExamOverride(baseFinal, {
                      exameRecurso: examState.exameRecurso,
                      exameExtraordinario: examState.exameExtraordinario,
                      exameMelhoria: examState.exameMelhoria,
                    });
                    const passed = isPassingGradeForClass(mfd, selectedMiniPautaClasse);

                    return {
                      studentId: stu.studentId,
                      numero: idx + 1,
                      codigo: stu.codigo || `SIGRE-${String(idx + 1).padStart(3, '0')}`,
                      nomeCompleto: stu.nomeCompleto,
                      genero: stu.genero,
                      sala: stu.sala || activeTurmaInfo.sala,
                      t1: {
                        mac: t1Input.mac,
                        nt: t1Input.nt,
                        npt: t1Input.nt,
                        mt: mt1,
                        faltasInjustificadas: t1Input.faltasInjustificadas ?? 0,
                      },
                      t2: {
                        mac: t2Input.mac,
                        nt: t2Input.nt,
                        npt: t2Input.nt,
                        mt: mt2,
                        faltasInjustificadas: t2Input.faltasInjustificadas ?? 0,
                      },
                      t3: {
                        mac: t3Input.mac,
                        nt: t3Input.nt,
                        npt: t3Input.nt,
                        mt: mt3,
                        faltasInjustificadas: t3Input.faltasInjustificadas ?? 0,
                      },
                      exameNacional: examState.exameNacional ?? null,
                      isExameCombinado: hasComb,
                      notaCombinada1: examState.notaCombinada1 ?? null,
                      notaCombinada2: examState.notaCombinada2 ?? null,
                      mec: mecVal,
                      mfed: mfedVal,
                      exameRecurso: examState.exameRecurso ?? null,
                      exameExtraordinario: examState.exameExtraordinario ?? null,
                      exameMelhoria: examState.exameMelhoria ?? null,
                      apreciacaoDescritiva: examState.apreciacaoDescritiva || undefined,
                      mfd,
                      observacao: mfd <= 0 ? 'Em Avaliação' : passed ? 'Transita' : 'Não Transita',
                    };
                  });

                  const targetPrefix = `::${selectedMiniPautaClasse}::${selectedMiniPautaTurma}::${selectedDiscipline}`;
                  const saveRes = await saveTeacherMiniPautaAsync(
                    {
                      id: buildCanonicalMiniPautaId(
                        resolvedSchoolName,
                        selectedMiniPautaClasse,
                        selectedMiniPautaTurma,
                        selectedDiscipline
                      ),
                      teacherId: activeTeacherId,
                      teacherName: activeTeacherName,
                      schoolName: resolvedSchoolName,
                      classe: selectedMiniPautaClasse,
                      turma: selectedMiniPautaTurma,
                      sala: activeTurmaInfo.sala,
                      turno: activeTurmaInfo.turno,
                      anoLectivo: '2026/2027',
                      regimeClasse: [
                        '5ª Classe',
                        '6ª Classe',
                        '7ª Classe',
                        '8ª Classe',
                        '9ª Classe',
                        '10ª Classe',
                        '11ª Classe',
                        '12ª Classe',
                        '13ª Classe',
                        'Módulo 1',
                        'Módulo 2',
                        'Módulo 3',
                      ].includes(selectedMiniPautaClasse)
                        ? 'pluridocente'
                        : 'monodocente',
                      disciplina: selectedDiscipline,
                      trimestresSubmetidos: [selectedTrimestre],
                      status: 'submetida',
                      updatedAt: new Date().toISOString(),
                      _updatedAt: Date.now(),
                      rows,
                    },
                    { activeTrimestre: selectedTrimestre }
                  );

                  if (!saveRes.ok) {
                    const codePrefix = saveRes.code ? `[${saveRes.code}] ` : '';
                    setGradeSaveError(
                      `${codePrefix}${saveRes.error || 'Falha ao confirmar gravação das notas no Supabase.'}`
                    );
                    return;
                  }

                  setGradeInputs((prev) => {
                    const next: typeof prev = {};
                    Object.entries(prev).forEach(([k, val]) => {
                      if (!k.includes(`${targetPrefix}::`)) next[k] = val;
                    });
                    return next;
                  });
                  setExtraExamInputs((prev) => {
                    const next: typeof prev = {};
                    Object.entries(prev).forEach(([k, val]) => {
                      if (!k.endsWith(targetPrefix)) next[k] = val;
                    });
                    return next;
                  });
                  setRawGradeStrings((prev) => {
                    const next: typeof prev = {};
                    Object.entries(prev).forEach(([k, val]) => {
                      if (!k.includes(`${targetPrefix}::`)) next[k] = val;
                    });
                    return next;
                  });
                  setMiniPautasVersion((v) => v + 1);
                  setGradeSaveNotification(
                    `Notas do ${selectedTrimestre}º Trimestre de ${selectedDiscipline} (${selectedMiniPautaClasse}, ${selectedMiniPautaTurma}, ${modalScale.badgeText}) guardadas e sincronizadas!`
                  );
                  setTimeout(() => {
                    setGradeSaveNotification(null);
                  }, 4500);
                  } finally {
                    setIsSavingGrades(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-white bg-[#f75142] hover:bg-[#f75142] disabled:opacity-50 disabled:cursor-not-allowed px-4 py-2.5 rounded-xl transition-all shadow-2xs cursor-pointer active:scale-95"
              >
                <Save className="w-3.5 h-3.5 text-white" />
                <span>{isSavingGrades ? 'A gravar no servidor...' : `Guardar Notas (${selectedTrimestre}º Trimestre) & Sincronizar`}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Matrícula de Aluno */}
      <StudentRegistrationModal
        isOpen={isRegisterModalOpen}
        onClose={() => setIsRegisterModalOpen(false)}
        onSuccess={(data) => {
          handleSuccessRegistration(data);
        }}
        defaultGradeClass={selectedMiniPautaClasse}
        defaultTurma={selectedMiniPautaTurma}
        defaultRoom={activeTurmaInfo.sala}
        defaultPeriod={activeTurmaInfo.turno}
        schoolName={effectiveSchoolName || schoolName}
        schoolId={effectiveSchoolId}
        schools={schools}
        lockSchool={true}
      />

      {/* Modal de Lista de Alunos em PDF (A-Z) */}
      <TurmaStudentListPdfModal
        isOpen={isTurmaPdfModalOpen}
        onClose={() => setIsTurmaPdfModalOpen(false)}
        initialClass={selectedMiniPautaClasse}
        initialTurma={selectedMiniPautaTurma}
        schoolName={effectiveSchoolName || 'Unidade Escolar'}
        teacherAssignedTurmas={isTeacherUser ? teacherAssignedTurmas : undefined}
        professorTitular={activeTeacherName}
      />

      {/* Modal de Exportação da Pauta com Notas e Médias em PDF */}
      <PautaPdfExportModal
        isOpen={isPautaPdfModalOpen}
        onClose={() => setIsPautaPdfModalOpen(false)}
        students={activeTurmaStudents}
        teacherAssignedTurmas={isTeacherUser ? teacherAssignedTurmas : undefined}
        selectedDisciplineInitial={selectedDiscipline}
        metadata={{
          escola: effectiveSchoolName || 'Unidade Escolar',
          turma: selectedMiniPautaTurma,
          classe: selectedMiniPautaClasse,
          turno: activeTurmaInfo.turno,
          sala: activeTurmaInfo.sala,
          anoLectivo: '2026/2027',
          trimestre: `${selectedTrimestre}º Trimestre`,
          professorTitular: activeTeacherName,
        }}
      />
    </div>
  );
};

