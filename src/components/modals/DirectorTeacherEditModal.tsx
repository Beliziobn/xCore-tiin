import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Check,
  Plus,
  Trash2,
  Clock,
  User,
  Building2,
  Edit3,
  Save,
  GraduationCap,
  AlertCircle,
  CheckCircle2,
  Ban,
  ChevronRight,
  Sun,
  Sunset,
  Layers,
} from 'lucide-react';
import type { DirectorTeacher, TeacherScheduleItem, TeacherTurmaAssignment } from '../../types';
import {
  getAssignableDisciplinasForClass,
  getAssignedDisciplinasForTeacherTurma,
  NO_DISCIPLINES_LABEL,
  isZeroDisciplinesMarker,
} from '../../utils/miniPautaStorage';
import {
  isSubdirectorOrNonTeachingRole,
  getSubdirectorRoleProfile,
  getEffectiveTeacherAssignments,
  findTurmaAssignmentConflict,
} from '../../utils/teacherStorage';
import {
  SCHEDULE_DAYS,
  SCHEDULE_PERIOD_PRESETS,
  computeTotalWeeklyHours,
  createScheduleItemId,
  findScheduleConflict,
  formatWeeklyHours,
  inferShiftFromPeriod,
  normalizeScheduleDay,
  normalizeTeacherSchedule,
  parsePeriodMinutes,
  sortScheduleItems,
} from '../../utils/teacherSchedule';
import { normalizeClasseName, normalizeTurmaName } from '../../utils/turmaStudentsService';
import { computeTeacherProfileCompleteness } from '../../utils/teacherIdentity';
import { VerifiedBadge } from '../ui/VerifiedBadge';
import { ModalShell, StatusPill } from '../ui/SigrePrimitives';
import {
  DEFAULT_ANO_LECTIVO,
  fetchRealRoomsAndTurmas,
  getCachedRealRooms,
  getCachedRealTurmas,
  saveRealTurmaConfirmed,
  type RealSchoolTurma,
} from '../../services/schoolStructureService';
import { allowsMultipleTeachersInTurma } from '../../data/educationStructure';

interface DirectorTeacherEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  teacher: DirectorTeacher | null;
  onSave: (updatedTeacher: DirectorTeacher) => void;
  onOpenFullDossier?: (teacher: DirectorTeacher) => void;
  onNavigateToRooms?: () => void;
  schoolName?: string;
  directorName?: string;
  initialTab?: 'alocacao' | 'horario' | 'dossie';
  allSchoolTeachers?: DirectorTeacher[];
}

const COMMON_DAYS = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const PERIOD_PRESETS = [
  '07h30 - 09h10',
  '09h30 - 11h10',
  '11h30 - 13h10',
  '13h00 - 14h40',
  '15h00 - 16h40',
  '17h00 - 18h40',
];
const PRIMARY_GRADES = [
  'Classe de Iniciação',
  '1ª Classe',
  '2ª Classe',
  '3ª Classe',
  '4ª Classe',
];
const COADJUVADA_GRADES = [
  '5ª Classe',
  '6ª Classe',
];
const SECONDARY_GRADES = [
  '7ª Classe',
  '8ª Classe',
  '9ª Classe',
  '10ª Classe',
  '11ª Classe',
  '12ª Classe',
];
const SPECIAL_GRADES = [
  'PRAEER Etapa 1',
  'PRAEER Etapa 2',
  'PRAEER Etapa 3',
];
const ALL_GRADES = [...PRIMARY_GRADES, ...COADJUVADA_GRADES, ...SECONDARY_GRADES, ...SPECIAL_GRADES];
const TURMA_PRESETS = ['Turma A', 'Turma B', 'Turma C', 'Turma D', 'Turma Única'];
const ROOM_PRESETS = [
  'Sala 01',
  'Sala 02',
  'Sala 03',
  'Sala 04',
  'Sala 05',
  'Sala 06',
  'Sala 07',
  'Sala 08',
  'Sala 09',
  'Sala 10',
  'Sala 11',
  'Sala 12',
];

function isPrimaryGrade(grade: string): boolean {
  const norm = normalizeClasseName(grade);
  return (
    PRIMARY_GRADES.includes(norm) ||
    COADJUVADA_GRADES.includes(norm) ||
    SPECIAL_GRADES.includes(norm) ||
    /praeer|praaer|etapa/i.test(String(grade || ''))
  );
}

export const DirectorTeacherEditModal: React.FC<DirectorTeacherEditModalProps> = ({
  isOpen,
  onClose,
  teacher,
  onSave,
  onOpenFullDossier,
  onNavigateToRooms,
  schoolName = '',
  directorName = 'Director de Escola',
  initialTab = 'alocacao',
  allSchoolTeachers,
}) => {
  const [activeTab, setActiveTab] = useState<'alocacao' | 'horario' | 'dossie'>(initialTab);

  // Basic teacher profile fields (kept neatly in tab 3 so tab 1 stays ultra-simple)
  const [name, setName] = useState(teacher?.name || '');
  const [phone, setPhone] = useState(teacher?.phone || '');
  const [email, setEmail] = useState(teacher?.email || '');
  const [targetSchool, setTargetSchool] = useState(teacher?.schoolName || schoolName);
  const [shift, setShift] = useState<'Manhã' | 'Tarde' | 'Integral'>(teacher?.shift || 'Manhã');
  const [subject, setSubject] = useState(teacher?.subject || 'Língua Portuguesa');
  const [location, setLocation] = useState(teacher?.location || 'Pavilhão 1');
  const [presenceRate, setPresenceRate] = useState<number>(teacher?.presenceRate ?? 98.5);

  // Assigned Turmas state
  const [assignedTurmas, setAssignedTurmas] = useState<TeacherTurmaAssignment[]>([]);
  const [gradeGroup, setGradeGroup] = useState<'primario' | 'coadjuvada' | 'secundario' | 'praeer'>('primario');
  const [selectedGrade, setSelectedGrade] = useState('1ª Classe');
  const [selectedTurma, setSelectedTurma] = useState('Turma A');
  const [selectedRoom, setSelectedRoom] = useState('Sala 01');
  const [selectedShift, setSelectedShift] = useState<'Manhã' | 'Tarde' | 'Integral'>('Manhã');
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>([]);
  const [editingAssignedIdx, setEditingAssignedIdx] = useState<number | null>(null);
  const [selectedIsRegent, setSelectedIsRegent] = useState(true);
  const [justAddedNotice, setJustAddedNotice] = useState<string | null>(null);

  // Schedule State
  const [schedule, setSchedule] = useState<TeacherScheduleItem[]>(
    () => normalizeTeacherSchedule(teacher?.schedule)
  );
  const [newDay, setNewDay] = useState<string>('Segunda');
  const [newPeriod, setNewPeriod] = useState<string>('07h30 - 09h10');
  const [isCustomPeriod, setIsCustomPeriod] = useState<boolean>(false);
  const [customPeriodInput, setCustomPeriodInput] = useState<string>('07h30 - 09h10');
  const [newSubject, setNewSubject] = useState<string>(teacher?.subject || 'Língua Portuguesa');
  const [isCustomSubject, setIsCustomSubject] = useState<boolean>(false);
  const [newRoom, setNewRoom] = useState<string>(teacher?.room || 'Sala 01');
  const [newTurmaKey, setNewTurmaKey] = useState<string>('');
  const [editingScheduleIdx, setEditingScheduleIdx] = useState<number | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [realTurmasTick, setRealTurmasTick] = useState(0);
  const [selectedRealTurmaId, setSelectedRealTurmaId] = useState<string>('');
  const [hasTouchedPendingSubjects, setHasTouchedPendingSubjects] = useState(false);
  const [hasTouchedPendingTurma, setHasTouchedPendingTurma] = useState(false);

  const resolvedSchoolName = (teacher?.schoolName || targetSchool || schoolName || '').trim();
  const resolvedSchoolId = teacher?.schoolId || '';

  useEffect(() => {
    if (!isOpen || !resolvedSchoolName) return;
    void fetchRealRoomsAndTurmas(resolvedSchoolId, resolvedSchoolName, DEFAULT_ANO_LECTIVO).then(
      () => setRealTurmasTick((v) => v + 1)
    );
    let debounceTimer: number | null = null;
    const onStructUpdated = () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null;
        setRealTurmasTick((v) => v + 1);
      }, 160);
    };
    window.addEventListener('sigre-school-structure-updated', onStructUpdated);
    return () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      window.removeEventListener('sigre-school-structure-updated', onStructUpdated);
    };
  }, [isOpen, resolvedSchoolId, resolvedSchoolName]);

  const realSchoolTurmas = useMemo<RealSchoolTurma[]>(() => {
    if (!resolvedSchoolName) return [];
    return getCachedRealTurmas(resolvedSchoolId, resolvedSchoolName, DEFAULT_ANO_LECTIVO).filter(
      (t) => t.status !== 'Inativa'
    );
  }, [resolvedSchoolId, resolvedSchoolName, realTurmasTick, isOpen]);

  const realSchoolRooms = useMemo(() => {
    if (!resolvedSchoolName) return [];
    return getCachedRealRooms(resolvedSchoolId, resolvedSchoolName).filter(
      (r) => r.estado !== 'inactiva'
    );
  }, [resolvedSchoolId, resolvedSchoolName, realTurmasTick, isOpen]);

  const scheduleRoomOptions = useMemo(() => {
    const unique = new Set<string>();
    realSchoolRooms.forEach((r) => {
      if (r.nome && r.nome.trim()) unique.add(r.nome.trim());
    });
    realSchoolTurmas.forEach((rt) => {
      if (rt.salaNome && rt.salaNome.trim()) unique.add(rt.salaNome.trim());
    });
    assignedTurmas.forEach((a) => {
      if (a.room && a.room.trim() && a.room !== 'A definir' && a.room !== 'Sala por confirmar') {
        unique.add(a.room.trim());
      }
    });
    if (unique.size === 0) {
      ROOM_PRESETS.forEach((r) => unique.add(r));
    }
    if (newRoom && newRoom.trim() && newRoom !== 'A definir') {
      unique.add(newRoom.trim());
    }
    return Array.from(unique);
  }, [realSchoolRooms, realSchoolTurmas, assignedTurmas, newRoom]);

  const scheduleTurmaOptions = useMemo(() => {
    const map = new Map<
      string,
      { key: string; label: string; gradeClass: string; turma: string; room: string; shift: 'Manhã' | 'Tarde' | 'Noite' | 'Integral'; subject: string; isAssigned: boolean; turmaId?: string }
    >();
    assignedTurmas.forEach((a) => {
      const g = normalizeClasseName(a.gradeClass);
      const t = normalizeTurmaName(a.turma);
      if (!g || !t || t === '---') return;
      const key = `${g}::${t}`;
      map.set(key, {
        key,
        label: `${g}, ${t} (Atribuída)`,
        gradeClass: g,
        turma: t,
        room: a.room && a.room !== 'A definir' ? a.room : '',
        shift: a.shift || 'Manhã',
        subject: a.subject || '',
        isAssigned: true,
        turmaId: (a as any).turmaId,
      });
    });
    realSchoolTurmas.forEach((rt) => {
      const g = normalizeClasseName(rt.classe);
      const t = normalizeTurmaName(rt.nome);
      const key = `${g}::${t}`;
      if (map.has(key)) return;
      map.set(key, {
        key,
        label: `${g}, ${t}`,
        gradeClass: g,
        turma: t,
        room: rt.salaNome || '',
        shift: rt.turno === 'Tarde' ? 'Tarde' : rt.turno === 'Noite' ? 'Noite' : 'Manhã',
        subject: '',
        isAssigned: false,
        turmaId: rt.id,
      });
    });
    return Array.from(map.values());
  }, [assignedTurmas, realSchoolTurmas]);

  const selectedScheduleTurmaOption = useMemo(
    () => scheduleTurmaOptions.find((o) => o.key === newTurmaKey) || null,
    [scheduleTurmaOptions, newTurmaKey]
  );

  const scheduleSubjectOptions = useMemo(() => {
    const unique = new Set<string>();
    const addClean = (raw?: string) => {
      if (!raw || isZeroDisciplinesMarker(raw)) return;
      getAssignedDisciplinasForTeacherTurma(
        raw,
        undefined,
        selectedScheduleTurmaOption?.gradeClass || selectedGrade
      ).forEach((d) => {
        if (d && !isZeroDisciplinesMarker(d)) unique.add(d);
      });
    };
    if (selectedScheduleTurmaOption) {
      addClean(selectedScheduleTurmaOption.subject);
      getAssignableDisciplinasForClass(selectedScheduleTurmaOption.gradeClass).forEach((d) =>
        unique.add(d)
      );
    }
    assignedTurmas.forEach((a) => addClean(a.subject));
    addClean(teacher?.subject);
    addClean(teacher?.registrationData?.disciplinas);
    if (unique.size === 0) {
      getAssignableDisciplinasForClass(selectedGrade || '1ª Classe').forEach((d) => unique.add(d));
    }
    return Array.from(unique);
  }, [selectedScheduleTurmaOption, assignedTurmas, teacher, selectedGrade]);

  const effectiveSchedulePeriod = (isCustomPeriod ? customPeriodInput : newPeriod).trim();

  const liveScheduleConflict = useMemo(() => {
    if (activeTab !== 'horario') return null;
    if (!newDay || !effectiveSchedulePeriod) return null;
    const candidate: TeacherScheduleItem = {
      id: editingScheduleIdx !== null ? schedule[editingScheduleIdx]?.id : undefined,
      day: normalizeScheduleDay(newDay),
      period: effectiveSchedulePeriod,
      subject: newSubject.trim() || 'Aula',
      room: newRoom.trim() || 'A definir',
      gradeClass: selectedScheduleTurmaOption?.gradeClass,
      turma: selectedScheduleTurmaOption?.turma,
      turmaId: selectedScheduleTurmaOption?.turmaId,
      shift: inferShiftFromPeriod(effectiveSchedulePeriod, selectedScheduleTurmaOption?.shift),
    };
    return findScheduleConflict({
      candidate,
      teacherId: teacher?.id,
      teacherSchedule: schedule,
      otherSchoolTeachers: allSchoolTeachers,
      excludeIndex: editingScheduleIdx,
      excludeId: editingScheduleIdx !== null ? schedule[editingScheduleIdx]?.id : null,
    });
  }, [
    activeTab,
    newDay,
    effectiveSchedulePeriod,
    newSubject,
    newRoom,
    selectedScheduleTurmaOption,
    editingScheduleIdx,
    schedule,
    teacher?.id,
    allSchoolTeachers,
  ]);

  const totalWeeklyHours = useMemo(() => computeTotalWeeklyHours(schedule), [schedule]);

  const selectedRealTurmaObj = useMemo(
    () => realSchoolTurmas.find((t) => t.id === selectedRealTurmaId) || null,
    [realSchoolTurmas, selectedRealTurmaId]
  );

  // Auto-select first free real turma when modal opens or list updates (without wiping teacher/user disciplines)
  useEffect(() => {
    if (!isOpen) return;
    if (realSchoolTurmas.length === 0) {
      setSelectedRealTurmaId('');
      return;
    }
    const existingStillValid = realSchoolTurmas.some((t) => t.id === selectedRealTurmaId);
    if (!existingStillValid) {
      const firstFreeReal =
        realSchoolTurmas.find(
          (rt) =>
            !assignedTurmas.some(
              (a) =>
                normalizeClasseName(a.gradeClass) === normalizeClasseName(rt.classe) &&
                normalizeTurmaName(a.turma) === normalizeTurmaName(rt.nome)
            )
        ) || realSchoolTurmas[0];
      setSelectedRealTurmaId(firstFreeReal.id);
      setSelectedGrade(firstFreeReal.classe);
      setSelectedTurma(firstFreeReal.nome);
      setSelectedRoom(firstFreeReal.salaNome);
      setSelectedShift(
        firstFreeReal.turno === 'Tarde'
          ? 'Tarde'
          : firstFreeReal.turno === 'Noite'
            ? 'Integral'
            : 'Manhã'
      );
      if (!hasTouchedPendingSubjects) {
        const assignable = getAssignableDisciplinasForClass(firstFreeReal.classe);
        if (isZeroDisciplinesMarker(teacher?.subject)) {
          setSelectedSubjects([]);
        } else {
          const matchedFromTeacher = getAssignedDisciplinasForTeacherTurma(
            teacher?.subject,
            teacher?.registrationData?.disciplinas,
            firstFreeReal.classe
          ).filter((d) => assignable.includes(d));
          if (matchedFromTeacher.length > 0) {
            setSelectedSubjects(matchedFromTeacher);
          } else {
            const isMulti = allowsMultipleTeachersInTurma({
              classe: firstFreeReal.classe,
              levelId: firstFreeReal.nivelEnsino,
              modalidade: firstFreeReal.modalidade,
            });
            setSelectedSubjects(isMulti ? assignable.slice(0, 1) : assignable);
          }
        }
      }
    }
  }, [isOpen, realSchoolTurmas, selectedRealTurmaId, assignedTurmas, hasTouchedPendingSubjects, teacher]);

  const findFirstFreeTurmaForGrade = (
    grade: string,
    currentAssigned: TeacherTurmaAssignment[],
    resolvedSchool: string,
    targetTeacher: DirectorTeacher
  ): string => {
    const free = TURMA_PRESETS.find((tm) => {
      const alreadyHere = currentAssigned.some(
        (a) =>
          normalizeClasseName(a.gradeClass) === normalizeClasseName(grade) &&
          normalizeTurmaName(a.turma) === normalizeTurmaName(tm)
      );
      if (alreadyHere) return false;
      return !findTurmaAssignmentConflict({
        gradeClass: grade,
        turma: tm,
        schoolName: resolvedSchool,
        schoolId: targetTeacher.schoolId,
        excludeTeacherId: targetTeacher.id,
        excludeTeacher: targetTeacher,
        allSchoolTeachers,
      }).hasConflict;
    });
    return free || '';
  };

  const lastHydratedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      lastHydratedKeyRef.current = null;
      return;
    }
    const hydrationKey = `${teacher?.id || 'none'}::${initialTab}`;
    if (lastHydratedKeyRef.current === hydrationKey) return;
    lastHydratedKeyRef.current = hydrationKey;

    setActiveTab(initialTab);
    setErrorMsg(null);
    setJustAddedNotice(null);

    if (teacher) {
      setName(teacher.name);
      setPhone(teacher.phone || '');
      setEmail(teacher.email || '');
      const resolvedSchool = teacher.schoolName || schoolName;
      setTargetSchool(resolvedSchool);

      const isSubdirector = isSubdirectorOrNonTeachingRole(teacher);
      const initialAssignments: TeacherTurmaAssignment[] = isSubdirector
        ? []
        : getEffectiveTeacherAssignments(teacher).map((a) => ({ ...a }));
      const primaryAsg = initialAssignments[0];

      setShift(primaryAsg?.shift || teacher.shift || 'Manhã');
      setSubject(primaryAsg?.subject || teacher.subject || 'Língua Portuguesa');
      setLocation(teacher.location || 'Pavilhão 1');
      setPresenceRate(teacher.presenceRate ?? 98.5);
      setSchedule(normalizeTeacherSchedule(teacher.schedule));
      setEditingScheduleIdx(null);
      const defaultDisc =
        primaryAsg?.subject && !isZeroDisciplinesMarker(primaryAsg.subject)
          ? primaryAsg.subject.split(',')[0].trim()
          : teacher.subject && !isZeroDisciplinesMarker(teacher.subject)
            ? teacher.subject.split(',')[0].trim()
            : 'Língua Portuguesa';
      setNewSubject(defaultDisc);
      setIsCustomSubject(false);
      setIsCustomPeriod(false);
      const defaultPeriod =
        (primaryAsg?.shift || teacher.shift) === 'Tarde' ? '13h00 - 14h40' : '07h30 - 09h10';
      setNewPeriod(defaultPeriod);
      setCustomPeriodInput(defaultPeriod);
      setNewRoom(primaryAsg?.room && primaryAsg.room !== 'A definir' ? primaryAsg.room : 'Sala 01');
      setNewTurmaKey(
        primaryAsg?.gradeClass && primaryAsg?.turma && primaryAsg.turma !== '---'
          ? `${normalizeClasseName(primaryAsg.gradeClass)}::${normalizeTurmaName(primaryAsg.turma)}`
          : ''
      );
      setAssignedTurmas(initialAssignments);

      const normalizedPrimaryGrade = primaryAsg?.gradeClass
        ? normalizeClasseName(primaryAsg.gradeClass)
        : '';
      const preferredGrade =
        normalizedPrimaryGrade && ALL_GRADES.includes(normalizedPrimaryGrade)
          ? normalizedPrimaryGrade
          : primaryAsg?.gradeClass && ALL_GRADES.includes(primaryAsg.gradeClass)
            ? primaryAsg.gradeClass
            : '1ª Classe';

      if (COADJUVADA_GRADES.includes(preferredGrade)) {
        setGradeGroup('coadjuvada');
      } else if (SECONDARY_GRADES.includes(preferredGrade)) {
        setGradeGroup('secundario');
      } else if (SPECIAL_GRADES.includes(preferredGrade) || /praeer|praaer|etapa/i.test(preferredGrade)) {
        setGradeGroup('praeer');
      } else {
        setGradeGroup('primario');
      }

      const firstFree = findFirstFreeTurmaForGrade(
        preferredGrade,
        initialAssignments,
        resolvedSchool,
        teacher
      );

      setSelectedGrade(preferredGrade);
      setSelectedTurma(firstFree);
      setSelectedRoom(primaryAsg?.room && ROOM_PRESETS.includes(primaryAsg.room) ? primaryAsg.room : 'Sala 01');
      setSelectedShift(primaryAsg?.shift || teacher.shift || 'Manhã');
      const initialDiscs = getAssignedDisciplinasForTeacherTurma(
        primaryAsg?.subject || teacher.subject,
        teacher.registrationData?.disciplinas,
        preferredGrade
      );
      setSelectedSubjects(
        isZeroDisciplinesMarker(primaryAsg?.subject || teacher.subject)
          ? []
          : initialDiscs
      );
      setEditingAssignedIdx(initialAssignments.length > 0 ? 0 : null);
      setHasTouchedPendingSubjects(false);
      setHasTouchedPendingTurma(false);
      setSelectedRealTurmaId('');
      setSelectedIsRegent(true);
    }
  }, [teacher, schoolName, isOpen, initialTab, allSchoolTeachers]);

  const displayedGrades = useMemo(() => {
    if (gradeGroup === 'coadjuvada') return COADJUVADA_GRADES;
    if (gradeGroup === 'secundario') return SECONDARY_GRADES;
    if (gradeGroup === 'praeer') return SPECIAL_GRADES;
    return PRIMARY_GRADES;
  }, [gradeGroup]);

  if (!isOpen || !teacher) return null;

  const isNonTeaching = isSubdirectorOrNonTeachingRole(teacher);
  const roleProf = getSubdirectorRoleProfile(teacher);

  const isMultiTeacherGrade = (grade: string): boolean => {
    if (gradeGroup === 'coadjuvada') return true;
    return allowsMultipleTeachersInTurma({ classe: grade });
  };

  const getCycleSubjectConflict = (
    g: string,
    tm: string,
    turnoStr: string,
    subjectsList: string[]
  ): { hasConflict: boolean; ownerName?: string; conflictSubject?: string } => {
    // Pré-escolar & Primário Regular (Iniciação e 1.ª–4.ª): apenas 1 titular por turma.
    // Monodocência Assistida ou Coadjuvada (5.ª e 6.ª Classe) e Secundário permitem >1 docente na mesma turma.
    if (!isMultiTeacherGrade(g)) {
      const mono = findTurmaAssignmentConflict({
        gradeClass: g,
        turma: tm,
        schoolName: targetSchool || schoolName || teacher.schoolName,
        schoolId: teacher.schoolId,
        excludeTeacherId: teacher.id,
        excludeTeacher: teacher,
        allSchoolTeachers,
      });
      return { hasConflict: mono.hasConflict, ownerName: mono.ownerName };
    }

    // Monodocência Assistida/Coadjuvada (5.ª–6.ª) e I/II Ciclo: impedir apenas duplicação de (turma + disciplina + turno)
    const clsKey = normalizeClasseName(g);
    const turmaKey = normalizeTurmaName(tm);
    const shiftKey = String(turnoStr || 'Manhã').toLowerCase();
    const peerTeachers = (allSchoolTeachers || []).filter(
      (pt) => pt && pt.id !== teacher.id && !isSubdirectorOrNonTeachingRole(pt)
    );
    for (const pt of peerTeachers) {
      const peerAsgs = getEffectiveTeacherAssignments(pt);
      for (const pa of peerAsgs) {
        if (
          normalizeClasseName(pa.gradeClass) === clsKey &&
          normalizeTurmaName(pa.turma) === turmaKey &&
          String(pa.shift || 'Manhã').toLowerCase() === shiftKey
        ) {
          const peerSubjects = getAssignedDisciplinasForTeacherTurma(
            pa.subject,
            pt.registrationData?.disciplinas,
            pa.gradeClass
          ).map((s) => s.toLowerCase().trim());
          const overlapping = subjectsList.find((s) =>
            peerSubjects.includes(s.toLowerCase().trim())
          );
          if (overlapping) {
            return {
              hasConflict: true,
              ownerName: pt.name,
              conflictSubject: overlapping,
            };
          }
        }
      }
    }
    return { hasConflict: false };
  };

  const getConflictForPair = (g: string, tm: string) =>
    getCycleSubjectConflict(g, tm, selectedShift, selectedSubjects);

  const hasInternalDuplicate = (g: string, tm: string, ignoreIdx?: number) => {
    const clsKey = normalizeClasseName(g);
    const turmaKey = normalizeTurmaName(tm);
    return assignedTurmas.some(
      (item, i) =>
        i !== ignoreIdx &&
        normalizeClasseName(item.gradeClass) === clsKey &&
        normalizeTurmaName(item.turma) === turmaKey
    );
  };

  const handleSelectGrade = (grade: string) => {
    setErrorMsg(null);
    setJustAddedNotice(null);
    setSelectedGrade(grade);

    // Automatically select the first FREE turma in this class so the user never hits a conflict
    const firstFree = findFirstFreeTurmaForGrade(
      grade,
      assignedTurmas,
      targetSchool || schoolName || teacher.schoolName,
      teacher
    );
    setSelectedTurma(firstFree);

    // Pre-populate disciplines from teacher's existing assignment/registration (supports 0..7+ subjects)
    const assignableForGrade = getAssignableDisciplinasForClass(grade);
    if (isZeroDisciplinesMarker(teacher.subject)) {
      setSelectedSubjects([]);
    } else if (isPrimaryGrade(grade)) {
      const matched = getAssignedDisciplinasForTeacherTurma(
        teacher.subject,
        teacher.registrationData?.disciplinas,
        grade
      ).filter((d) => assignableForGrade.includes(d));
      setSelectedSubjects(matched.length > 0 ? matched : assignableForGrade);
    } else {
      const matched = getAssignedDisciplinasForTeacherTurma(
        teacher.subject,
        teacher.registrationData?.disciplinas,
        grade
      ).filter((d) => assignableForGrade.includes(d));
      setSelectedSubjects(matched.length > 0 ? matched : assignableForGrade.slice(0, 1));
    }
  };

  const formatSubjectsLabel = (list: string[]): string => {
    const clean = Array.from(new Set(list.map((s) => s.trim()).filter(Boolean)));
    if (clean.length === 0) return NO_DISCIPLINES_LABEL;
    return clean.join(', ');
  };

  const handleTogglePendingSubject = (disc: string) => {
    setHasTouchedPendingSubjects(true);
    setSelectedSubjects((prev) =>
      prev.includes(disc) ? prev.filter((d) => d !== disc) : [...prev, disc]
    );
  };

  const handleToggleExistingTurmaSubject = (idx: number, disc: string) => {
    setAssignedTurmas((prev) =>
      prev.map((asg, i) => {
        if (i !== idx) return asg;
        const assignable = getAssignableDisciplinasForClass(asg.gradeClass);
        const current = getAssignedDisciplinasForTeacherTurma(asg.subject, undefined, asg.gradeClass);
        const nextSet = new Set(current);
        if (nextSet.has(disc)) {
          nextSet.delete(disc);
        } else {
          nextSet.add(disc);
        }
        const ordered = assignable.filter((d) => nextSet.has(d));
        return {
          ...asg,
          subject: formatSubjectsLabel(ordered),
        };
      })
    );
  };

  const handleSetExistingTurmaSubjects = (idx: number, nextList: string[]) => {
    setAssignedTurmas((prev) =>
      prev.map((asg, i) =>
        i === idx
          ? {
              ...asg,
              subject: formatSubjectsLabel(nextList),
            }
          : asg
      )
    );
  };

  const buildPendingEntry = (): TeacherTurmaAssignment | null => {
    if (!selectedRealTurmaObj) return null;
    const g = selectedRealTurmaObj.classe;
    const tm = selectedRealTurmaObj.nome;
    const sh: 'Manhã' | 'Tarde' | 'Noite' =
      selectedRealTurmaObj.turno === 'Tarde'
        ? 'Tarde'
        : selectedRealTurmaObj.turno === 'Noite'
          ? 'Noite'
          : 'Manhã';
    if (hasInternalDuplicate(g, tm)) return null;
    if (getCycleSubjectConflict(g, tm, sh, selectedSubjects).hasConflict) return null;
    const orderedSubjects = getAssignableDisciplinasForClass(g).filter((d) =>
      selectedSubjects.includes(d)
    );
    return {
      id: `asg-${teacher.id}-${Date.now()}`,
      gradeClass: g.trim(),
      turma: tm.trim(),
      room: selectedRealTurmaObj.salaNome || 'Sala por confirmar',
      shift: sh as any,
      subject: formatSubjectsLabel(orderedSubjects),
      isClassRegent: !allowsMultipleTeachersInTurma({
        classe: g,
        levelId: selectedRealTurmaObj.nivelEnsino,
        modalidade: selectedRealTurmaObj.modalidade,
      })
        ? selectedIsRegent
        : false,
      ...( { turmaId: selectedRealTurmaObj.id, salaId: selectedRealTurmaObj.salaId } as any ),
    };
  };

  const handleAddAssignedTurma = () => {
    if (isNonTeaching) {
      setErrorMsg('Subdirectores e Secretários exercem cargos directivos e não leccionam turmas.');
      return;
    }
    if (!selectedRealTurmaObj) {
      setErrorMsg('Seleccione uma turma real criada em Minhas Salas.');
      return;
    }
    const g = selectedRealTurmaObj.classe;
    const tm = selectedRealTurmaObj.nome;
    const sh: 'Manhã' | 'Tarde' | 'Noite' =
      selectedRealTurmaObj.turno === 'Tarde'
        ? 'Tarde'
        : selectedRealTurmaObj.turno === 'Noite'
          ? 'Noite'
          : 'Manhã';
    if (hasInternalDuplicate(g, tm)) {
      setErrorMsg(`Este professor já tem ${g}, ${tm}.`);
      return;
    }
    const conflict = getCycleSubjectConflict(g, tm, sh, selectedSubjects);
    if (conflict.hasConflict) {
      setErrorMsg(
        conflict.conflictSubject
          ? `${conflict.conflictSubject} em ${g} ${tm} (${sh}) já está atribuída ao Prof. ${conflict.ownerName}.`
          : `A turma ${g}, ${tm} já tem professor titular (${conflict.ownerName}).`
      );
      return;
    }

    const newEntry = buildPendingEntry();
    if (!newEntry) return;

    setErrorMsg(null);
    const nextList = [...assignedTurmas, newEntry];
    setAssignedTurmas(nextList);
    setEditingAssignedIdx(nextList.length - 1);
    setHasTouchedPendingSubjects(false);
    setHasTouchedPendingTurma(false);
    setJustAddedNotice(
      `Turma ${newEntry.gradeClass}, ${newEntry.turma} (${newEntry.room}) adicionada.`
    );
  };

  const handleRemoveAssignedTurma = (idx: number) => {
    setErrorMsg(null);
    setJustAddedNotice(null);
    const removed = assignedTurmas[idx];
    const next = assignedTurmas.filter((_, i) => i !== idx);
    setAssignedTurmas(next);
    if (removed && removed.gradeClass === selectedGrade && !selectedTurma) {
      setSelectedTurma(removed.turma);
    }
  };

  const handleSetPrimaryTurma = (idx: number) => {
    if (idx <= 0 || idx >= assignedTurmas.length) return;
    const chosen = assignedTurmas[idx];
    const rest = assignedTurmas.filter((_, i) => i !== idx);
    setAssignedTurmas([chosen, ...rest]);
  };

  const handleSelectScheduleTurma = (key: string) => {
    setNewTurmaKey(key);
    const chosen = scheduleTurmaOptions.find((o) => o.key === key);
    if (!chosen) return;
    if (chosen.room) setNewRoom(chosen.room);
    if (chosen.shift === 'Tarde') {
      if (!isCustomPeriod && newPeriod.startsWith('07h')) setNewPeriod('13h00 - 14h40');
    } else if (chosen.shift === 'Noite') {
      if (!isCustomPeriod && (newPeriod.startsWith('07h') || newPeriod.startsWith('13h'))) {
        setNewPeriod('18h30 - 20h10');
      }
    }
    if (chosen.subject && !isZeroDisciplinesMarker(chosen.subject)) {
      const firstSub = getAssignedDisciplinasForTeacherTurma(
        chosen.subject,
        undefined,
        chosen.gradeClass
      )[0];
      if (firstSub) {
        setNewSubject(firstSub);
        setIsCustomSubject(false);
      }
    }
  };

  const handleEditScheduleItem = (index: number) => {
    const item = schedule[index];
    if (!item) return;
    setErrorMsg(null);
    setEditingScheduleIdx(index);
    setNewDay(normalizeScheduleDay(item.day) || 'Segunda');
    const isPreset = SCHEDULE_PERIOD_PRESETS.some((p) => p.value === item.period);
    if (isPreset) {
      setIsCustomPeriod(false);
      setNewPeriod(item.period);
    } else {
      setIsCustomPeriod(true);
      setCustomPeriodInput(item.period);
    }
    setNewSubject(item.subject || '');
    setIsCustomSubject(!scheduleSubjectOptions.includes(item.subject));
    setNewRoom(item.room || 'Sala 01');
    if (item.gradeClass && item.turma) {
      setNewTurmaKey(`${normalizeClasseName(item.gradeClass)}::${normalizeTurmaName(item.turma)}`);
    } else {
      setNewTurmaKey('');
    }
  };

  const handleCancelScheduleEdit = () => {
    setEditingScheduleIdx(null);
    setErrorMsg(null);
  };

  const handleAddOrUpdateScheduleItem = () => {
    const cleanDay = normalizeScheduleDay(newDay);
    const cleanPeriod = effectiveSchedulePeriod;
    const cleanSubject = newSubject.trim();
    const cleanRoom = newRoom.trim() || selectedRoom || 'Sala 01';

    if (!cleanDay || !cleanPeriod || !cleanSubject) {
      setErrorMsg('Informe o Dia, Horário e Disciplina antes de guardar a aula.');
      return;
    }
    if (!parsePeriodMinutes(cleanPeriod)) {
      setErrorMsg('Use um intervalo de horário válido (ex.: 07h30 - 09h10 ou 07:30 - 09:10).');
      return;
    }

    const candidate: TeacherScheduleItem = {
      id:
        editingScheduleIdx !== null && schedule[editingScheduleIdx]?.id
          ? schedule[editingScheduleIdx].id
          : createScheduleItemId({
              day: cleanDay,
              period: cleanPeriod,
              subject: cleanSubject,
              room: cleanRoom,
              gradeClass: selectedScheduleTurmaOption?.gradeClass,
              turma: selectedScheduleTurmaOption?.turma,
            }),
      day: cleanDay,
      period: cleanPeriod,
      subject: cleanSubject,
      room: cleanRoom,
      ...(selectedScheduleTurmaOption
        ? {
            gradeClass: selectedScheduleTurmaOption.gradeClass,
            turma: selectedScheduleTurmaOption.turma,
            ...(selectedScheduleTurmaOption.turmaId ? { turmaId: selectedScheduleTurmaOption.turmaId } : {}),
          }
        : {}),
      shift: inferShiftFromPeriod(cleanPeriod, selectedScheduleTurmaOption?.shift),
    };

    const conflict = findScheduleConflict({
      candidate,
      teacherId: teacher?.id,
      teacherSchedule: schedule,
      otherSchoolTeachers: allSchoolTeachers,
      excludeIndex: editingScheduleIdx,
      excludeId: editingScheduleIdx !== null ? schedule[editingScheduleIdx]?.id : null,
    });
    if (conflict) {
      setErrorMsg(conflict.message);
      return;
    }

    setErrorMsg(null);
    setSchedule((prev) => {
      const next =
        editingScheduleIdx !== null
          ? prev.map((it, i) => (i === editingScheduleIdx ? candidate : it))
          : [...prev, candidate];
      return sortScheduleItems(normalizeTeacherSchedule(next));
    });
    setEditingScheduleIdx(null);
  };

  const handleRemoveScheduleItem = (index: number) => {
    setSchedule((prev) => prev.filter((_, idx) => idx !== index));
    if (editingScheduleIdx === index) {
      setEditingScheduleIdx(null);
    } else if (editingScheduleIdx !== null && index < editingScheduleIdx) {
      setEditingScheduleIdx(editingScheduleIdx - 1);
    }
  };

  const handleSave = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!name.trim()) {
      setErrorMsg('O nome do professor é obrigatório.');
      setActiveTab('dossie');
      return;
    }

    const nowTs = Date.now();

    if (roleProf.isNonTeaching) {
      const updatedSubdirector: DirectorTeacher = {
        ...teacher,
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
        schoolName: targetSchool.trim(),
        gradeClass: roleProf.areaAtuacao,
        room: roleProf.gabinete,
        turma: roleProf.turmaLabel,
        shift,
        subject: roleProf.cargoLabel,
        location: location.trim(),
        presenceRate: Number(presenceRate) || 99,
        directorName: teacher.directorName || directorName,
        assignedTurmas: [],
        _clearAssignments: true,
        _assignmentsUpdatedAt: nowTs,
        _scheduleUpdatedAt: nowTs,
        _updatedAt: nowTs,
        schedule: sortScheduleItems(normalizeTeacherSchedule(schedule)),
      };
      onSave(updatedSubdirector);
      onClose();
      return;
    }

    // ANTI-ERROR GUARD:
    // If the user selected a free turma + subjects in Section B and clicked "Guardar"
    // directly without clicking "+ Adicionar esta Turma" first, automatically include it!
    let workingList = [...assignedTurmas];
    if (activeTab === 'alocacao') {
      if (workingList.length === 0) {
        const pending = buildPendingEntry();
        if (pending) {
          workingList = [pending];
        }
      } else if (hasTouchedPendingTurma || hasTouchedPendingSubjects) {
        const pending = buildPendingEntry();
        if (pending) {
          workingList = [...workingList, pending];
        }
      }
    }

    const seenPairs = new Set<string>();
    for (const asg of workingList) {
      const pairKey = `${normalizeClasseName(asg.gradeClass)}__${normalizeTurmaName(asg.turma)}`;
      if (seenPairs.has(pairKey)) {
        setErrorMsg(`A turma ${asg.gradeClass}, ${asg.turma} aparece duplicada.`);
        setActiveTab('alocacao');
        return;
      }
      seenPairs.add(pairKey);

      const conflict = getCycleSubjectConflict(
        asg.gradeClass,
        asg.turma,
        asg.shift || 'Manhã',
        getAssignedDisciplinasForTeacherTurma(asg.subject, undefined, asg.gradeClass)
      );
      if (conflict.hasConflict) {
        setErrorMsg(
          conflict.conflictSubject
            ? `${conflict.conflictSubject} em ${asg.gradeClass} ${asg.turma} já pertence ao Prof. ${conflict.ownerName}.`
            : `${asg.gradeClass}, ${asg.turma} já pertence ao Prof. ${conflict.ownerName}. Remova-a ou escolha outra turma livre.`
        );
        setActiveTab('alocacao');
        return;
      }
    }

    const finalAssignments: TeacherTurmaAssignment[] = workingList.map((a) => ({
      ...a,
      gradeClass: String(a.gradeClass || '').trim(),
      turma: String(a.turma || '').trim(),
      room: String(a.room || '').trim() || 'Sala por confirmar',
      subject: String(a.subject || '').trim() || NO_DISCIPLINES_LABEL,
    }));

    const primary = finalAssignments[0];
    const uniqueSubjectsSummary = Array.from(
      new Set(
        finalAssignments.flatMap((a) =>
          isZeroDisciplinesMarker(a.subject)
            ? []
            : getAssignedDisciplinasForTeacherTurma(a.subject, undefined, a.gradeClass)
        )
      )
    ).join(', ');

    const updatedTeacher: DirectorTeacher = {
      ...teacher,
      name: String(name || '').trim(),
      phone: String(phone || '').trim(),
      email: String(email || '').trim(),
      schoolName: String(targetSchool || '').trim(),
      gradeClass: primary ? primary.gradeClass : 'Sem turma atribuída',
      room: primary ? primary.room : 'A definir',
      turma: primary ? primary.turma : '---',
      shift: primary ? primary.shift : shift,
      subject:
        uniqueSubjectsSummary ||
        (finalAssignments.length > 0 ? NO_DISCIPLINES_LABEL : String(subject || '').trim() || NO_DISCIPLINES_LABEL),
      location: String(location || '').trim(),
      presenceRate: Number(presenceRate) || 98,
      directorName: teacher.directorName || directorName,
      assignedTurmas: finalAssignments,
      _clearAssignments: finalAssignments.length === 0,
      _assignmentsUpdatedAt: nowTs,
      _scheduleUpdatedAt: nowTs,
      _updatedAt: nowTs,
      schedule: sortScheduleItems(normalizeTeacherSchedule(schedule)),
    };

    // Sincronizar docente nas turmas reais associadas em Minhas Salas
    for (const rt of realSchoolTurmas) {
      const assignedHere = finalAssignments.some(
        (a: any) =>
          a.turmaId === rt.id ||
          (normalizeClasseName(a.gradeClass) === normalizeClasseName(rt.classe) &&
            normalizeTurmaName(a.turma) === normalizeTurmaName(rt.nome))
      );
      const alreadyListed = rt.teacherIds.includes(teacher.id);
      if (assignedHere && !alreadyListed) {
        void saveRealTurmaConfirmed(
          {
            ...rt,
            teacherIds: [...rt.teacherIds, teacher.id],
            teacherNames: [...rt.teacherNames, updatedTeacher.name],
          },
          { allowOverwriteExistingId: true }
        );
      } else if (!assignedHere && alreadyListed) {
        void saveRealTurmaConfirmed(
          {
            ...rt,
            teacherIds: rt.teacherIds.filter((id) => id !== teacher.id),
            teacherNames: rt.teacherNames.filter((n) => n !== teacher.name && n !== updatedTeacher.name),
          },
          { allowOverwriteExistingId: true }
        );
      }
    }

    onSave(updatedTeacher);
    onClose();
  };

  const availableSubjectsForGrade = getAssignableDisciplinasForClass(selectedGrade);
  const canAddSelected = Boolean(buildPendingEntry());
  const willAutoAssignOnSave = assignedTurmas.length === 0 && canAddSelected && !isNonTeaching;

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title={teacher.name}
      subtitle={`Atribuir Turmas ao Professor, ${
        assignedTurmas.length === 0
          ? 'Ainda sem turma'
          : `${assignedTurmas.length} ${assignedTurmas.length === 1 ? 'turma atribuída' : 'turmas atribuídas'}`
      }`}
      icon={
        <span className="font-bold text-base">
          {teacher.name.charAt(0).toUpperCase()}
        </span>
      }
      size="lg"
      footer={
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 w-full">
          <div className="text-xs text-[#6E6E73]">
            {willAutoAssignOnSave ? (
              <span>
                Ao clicar em guardar, será atribuída automaticamente:{' '}
                <strong className="text-[#232529]">
                  {selectedGrade}, {selectedTurma}
                </strong>
              </span>
            ) : (
              <span>
                As alterações ficam gravadas de imediato na conta do professor.
              </span>
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 py-2 text-xs sm:text-sm font-semibold text-[#232529] bg-[#F3F5F8] hover:bg-[#E8E8ED] rounded-full transition-colors cursor-pointer whitespace-nowrap"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="min-h-[42px] px-6 py-2 text-xs sm:text-sm font-semibold bg-[#E05A4F] hover:brightness-95 text-white rounded-full cursor-pointer shadow-[var(--shadow-soft-cta)] inline-flex items-center justify-center gap-2 transition-all whitespace-nowrap"
            >
              <Save className="w-4 h-4" />
              <span>
                {willAutoAssignOnSave
                  ? `Guardar e Atribuir (${selectedGrade}, ${selectedTurma})`
                  : 'Guardar Alterações'}
              </span>
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-5 text-sm">
        {/* 3-Tab Navigation */}
        <div className="flex items-center gap-1.5 p-1 bg-[#F3F5F8] rounded-full overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('alocacao')}
            className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-full transition-colors cursor-pointer flex items-center gap-2 whitespace-nowrap shrink-0 ${
              activeTab === 'alocacao'
                ? 'bg-[#E05A4F] text-white'
                : 'text-[#6E6E73] hover:text-[#232529]'
            }`}
          >
            <Building2 className="w-4 h-4" />
            <span>Atribuir Turmas ({assignedTurmas.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('horario')}
            className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-full transition-colors cursor-pointer flex items-center gap-2 whitespace-nowrap shrink-0 ${
              activeTab === 'horario'
                ? 'bg-[#E05A4F] text-white'
                : 'text-[#6E6E73] hover:text-[#232529]'
            }`}
          >
            <Clock className="w-4 h-4" />
            <span>Horário ({schedule.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('dossie')}
            className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-full transition-colors cursor-pointer flex items-center gap-2 whitespace-nowrap shrink-0 ${
              activeTab === 'dossie'
                ? 'bg-[#E05A4F] text-white'
                : 'text-[#6E6E73] hover:text-[#232529]'
            }`}
          >
            <User className="w-4 h-4" />
            <span>Dados do Professor</span>
          </button>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="p-3.5 rounded-[16px] bg-[#E05A4F]/8 ring-1 ring-[#E05A4F]/25 text-[#E05A4F] flex items-start gap-2.5 text-xs sm:text-sm"
          >
            <AlertCircle className="w-5 h-5 text-[#E05A4F] shrink-0 mt-0.5" />
            <span className="font-medium leading-relaxed">{errorMsg}</span>
          </div>
        )}

        {justAddedNotice && (
          <div
            role="status"
            className="p-3.5 rounded-[16px] bg-[#F8F9FA] ring-1 ring-[#E8E8ED] text-[#232529] flex items-start gap-2.5 text-xs sm:text-sm"
          >
            <CheckCircle2 className="w-5 h-5 text-[#E05A4F] shrink-0 mt-0.5" />
            <span className="font-medium leading-relaxed">{justAddedNotice}</span>
          </div>
        )}

        {/* TAB 1: GUIDED TURMA ASSIGNMENT */}
        {activeTab === 'alocacao' && (
          <div className="space-y-6">
            {isNonTeaching ? (
              <div className="p-5 rounded-[20px] bg-[#F8F9FA] ring-1 ring-[#E8E8ED] text-[#383B42] space-y-1">
                <p className="font-bold text-[#232529] text-sm">
                  Cargo Directivo ({roleProf.cargoLabel})
                </p>
                <p className="text-xs text-[#6E6E73] leading-relaxed">
                  Subdirectores e Secretários Escolares exercem funções administrativas e de coordenação, pelo que não recebem turmas de aula.
                </p>
              </div>
            ) : (
              <>
                {/* SECTION A: TURMAS ALREADY ASSIGNED */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-[#232529]">
                      Turmas actuais deste professor
                    </h4>
                    <span className="text-xs text-[#6E6E73] tabular-nums">
                      {assignedTurmas.length}{' '}
                      {assignedTurmas.length === 1 ? 'turma' : 'turmas'}
                    </span>
                  </div>

                  {assignedTurmas.length === 0 ? (
                    <div className="p-4 rounded-[20px] bg-[#F8F9FA] ring-1 ring-[#E8E8ED] text-[#6E6E73] text-xs sm:text-sm">
                      Sem turmas atribuídas.
                    </div>
                  ) : (
                    <div className="divide-y divide-[#E8E8ED] rounded-[20px] ring-1 ring-[#E8E8ED] bg-white overflow-hidden">
                      {assignedTurmas.map((asg, idx) => {
                        const turmaDiscPool = getAssignableDisciplinasForClass(asg.gradeClass);
                        const turmaDiscsActive = getAssignedDisciplinasForTeacherTurma(
                          asg.subject,
                          undefined,
                          asg.gradeClass
                        );
                        const isEditingThis = editingAssignedIdx === idx;
                        return (
                          <div
                            key={asg.id || idx}
                            className="p-4 space-y-3 hover:bg-[#F8F9FA] transition-colors"
                          >
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div className="space-y-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-bold text-[#232529] text-sm sm:text-base">
                                    {asg.gradeClass}, {asg.turma}
                                  </span>
                                  {idx === 0 && (
                                    <StatusPill tone="alert-soft">Principal</StatusPill>
                                  )}
                                  <StatusPill tone="neutral">
                                    {turmaDiscsActive.length}{' '}
                                    {turmaDiscsActive.length === 1 ? 'disciplina' : 'disciplinas'}
                                  </StatusPill>
                                </div>
                                <div className="text-xs text-[#6E6E73] flex items-center gap-2 flex-wrap">
                                  <span>{asg.room}</span>
                                  <span>· Turno da {asg.shift}</span>
                                  <span className="truncate max-w-full">
                                   , {turmaDiscsActive.length > 0
                                      ? turmaDiscsActive.join(', ')
                                      : NO_DISCIPLINES_LABEL}
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 flex-wrap shrink-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditingAssignedIdx(isEditingThis ? null : idx)
                                  }
                                  className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-full transition-colors cursor-pointer whitespace-nowrap ${
                                    isEditingThis
                                      ? 'bg-[#E05A4F] text-white'
                                      : 'bg-[#F3F5F8] text-[#232529] hover:bg-[#E8E8ED]'
                                  }`}
                                >
                                  Disciplinas ({turmaDiscsActive.length})
                                </button>
                                {idx > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => handleSetPrimaryTurma(idx)}
                                    className="min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-[#232529] bg-[#F3F5F8] hover:bg-[#E8E8ED] rounded-full transition-colors cursor-pointer whitespace-nowrap"
                                  >
                                    Principal
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (editingAssignedIdx === idx) setEditingAssignedIdx(null);
                                    handleRemoveAssignedTurma(idx);
                                  }}
                                  className="min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-[#E05A4F] bg-[#E05A4F]/10 hover:bg-[#E05A4F]/15 rounded-full transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Retirar</span>
                                </button>
                              </div>
                            </div>

                            {isEditingThis && (
                              <div className="p-3.5 rounded-[16px] bg-[#F8F9FA] ring-1 ring-[#E8E8ED] space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-xs font-bold text-[#232529]">
                                    Disciplinas atribuídas ({turmaDiscsActive.length} de {turmaDiscPool.length})
                                  </span>
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleSetExistingTurmaSubjects(idx, turmaDiscPool)}
                                      className="px-3 py-1 rounded-full bg-white ring-1 ring-[#E8E8ED] hover:bg-[#F3F5F8] text-[11px] font-semibold text-[#232529] cursor-pointer"
                                    >
                                      Todas ({turmaDiscPool.length})
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleSetExistingTurmaSubjects(idx, [])}
                                      className="px-3 py-1 rounded-full bg-white ring-1 ring-[#E8E8ED] hover:bg-[#F3F5F8] text-[11px] font-semibold text-[#6E6E73] cursor-pointer"
                                    >
                                      Limpar (0)
                                    </button>
                                  </div>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1.5">
                                  {turmaDiscPool.map((disc) => {
                                    const checked = turmaDiscsActive.includes(disc);
                                    return (
                                      <button
                                        key={disc}
                                        type="button"
                                        onClick={() => handleToggleExistingTurmaSubject(idx, disc)}
                                        className={`flex items-center gap-2 px-3 py-2 rounded-[12px] text-left text-xs font-semibold transition cursor-pointer ${
                                          checked
                                            ? 'bg-[#E05A4F] text-white'
                                            : 'bg-white text-[#383B42] ring-1 ring-[#E8E8ED] hover:bg-[#F3F5F8]'
                                        }`}
                                      >
                                        <span
                                          className={`w-4 h-4 rounded-[4px] grid place-items-center shrink-0 ${
                                            checked
                                              ? 'bg-white text-[#E05A4F]'
                                              : 'ring-1 ring-[#E8E8ED] bg-[#F3F5F8]'
                                          }`}
                                        >
                                          {checked && <Check className="w-2.5 h-2.5" />}
                                        </span>
                                        <span className="truncate">{disc}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* SECTION B: REAL TURMAS PICKER (APENAS TURMAS REAIS DE MINHAS SALAS) */}
                <div className="border-t border-[#E8E8ED] pt-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm sm:text-base font-bold text-[#232529]">
                        {assignedTurmas.length === 0
                          ? 'Atribuir turma real da escola'
                          : 'Adicionar outra turma real'}
                      </h4>
                      <p className="text-xs text-[#6E6E73] mt-0.5">
                        Apenas turmas reais criadas em Minhas Salas podem ser atribuídas.
                      </p>
                    </div>
                  </div>

                  {realSchoolTurmas.length === 0 ? (
                    <div className="p-4 rounded-[20px] bg-[#F8F9FA] ring-1 ring-[#E8E8ED] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <p className="text-xs sm:text-sm font-bold text-[#232529]">
                          Nenhuma turma criada nesta escola
                        </p>
                        <p className="text-xs text-[#6E6E73]">
                          Crie as salas e turmas em Minhas Salas antes de atribuir.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          if (onNavigateToRooms) {
                            onNavigateToRooms();
                          } else {
                            window.dispatchEvent(
                              new CustomEvent('sigre-navigate-view', { detail: { view: 'diretor-salas' } })
                            );
                          }
                        }}
                        className="h-9 px-4 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-xs font-semibold cursor-pointer shrink-0"
                      >
                        Ir para Minhas Salas
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-semibold text-[#6E6E73] mb-1.5">
                            Turma Real (Classe, Turma, Sala e Turno)
                          </label>
                          <select
                            value={selectedRealTurmaId}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              setSelectedRealTurmaId(nextId);
                              setHasTouchedPendingTurma(true);
                              setErrorMsg(null);
                              const found = realSchoolTurmas.find((t) => t.id === nextId);
                              if (found) {
                                setSelectedGrade(found.classe);
                                setSelectedTurma(found.nome);
                                setSelectedRoom(found.salaNome);
                                setSelectedShift(
                                  found.turno === 'Tarde'
                                    ? 'Tarde'
                                    : found.turno === 'Noite'
                                      ? 'Integral'
                                      : 'Manhã'
                                );
                                const assignable = getAssignableDisciplinasForClass(found.classe);
                                const preserved = selectedSubjects.filter((d) =>
                                  assignable.includes(d)
                                );
                                if (hasTouchedPendingSubjects && preserved.length > 0) {
                                  setSelectedSubjects(preserved);
                                } else {
                                  const matchedTeacherDiscs = isZeroDisciplinesMarker(teacher?.subject)
                                    ? []
                                    : getAssignedDisciplinasForTeacherTurma(
                                        teacher?.subject,
                                        teacher?.registrationData?.disciplinas,
                                        found.classe
                                      ).filter((d) => assignable.includes(d));
                                  if (matchedTeacherDiscs.length > 0) {
                                    setSelectedSubjects(matchedTeacherDiscs);
                                  } else {
                                    setSelectedSubjects(
                                      allowsMultipleTeachersInTurma({
                                        classe: found.classe,
                                        levelId: found.nivelEnsino,
                                        modalidade: found.modalidade,
                                      })
                                        ? assignable.slice(0, 1)
                                        : assignable
                                    );
                                  }
                                }
                              }
                            }}
                            className="w-full min-h-[42px] px-3.5 py-2 bg-[#F3F5F8] ring-1 ring-[#E8E8ED] rounded-[14px] text-xs sm:text-sm font-semibold text-[#232529] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F]"
                          >
                            {realSchoolTurmas.map((rt) => {
                              const alreadyMine = hasInternalDuplicate(rt.classe, rt.nome);
                              const monoConflict = !allowsMultipleTeachersInTurma({
                                classe: rt.classe,
                                levelId: rt.nivelEnsino,
                                modalidade: rt.modalidade,
                              })
                                ? getCycleSubjectConflict(rt.classe, rt.nome, rt.turno, [])
                                : { hasConflict: false, ownerName: '' };
                              const statusText = alreadyMine
                                ? ' (Já atribuída a este docente)'
                                : monoConflict.hasConflict
                                  ? ` (Titular: ${monoConflict.ownerName})`
                                  : '';
                              return (
                                <option
                                  key={rt.id}
                                  value={rt.id}
                                  disabled={alreadyMine || monoConflict.hasConflict}
                                >
                                  {rt.classe} — {rt.nome}, {rt.salaNome}, {rt.turno}
                                  {statusText}
                                </option>
                              );
                            })}
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-[#6E6E73] mb-1.5">
                            Sala e Turno (automático)
                          </label>
                          <input
                            type="text"
                            readOnly
                            value={
                              selectedRealTurmaObj
                                ? `${selectedRealTurmaObj.salaNome}, ${selectedRealTurmaObj.turno}`
                                : '---'
                            }
                            className="w-full min-h-[42px] px-3.5 py-2 bg-[#F8F9FA] ring-1 ring-[#E8E8ED] rounded-[14px] text-xs sm:text-sm font-semibold text-[#383B42] cursor-default select-none"
                          />
                        </div>
                      </div>
                    </>
                  )}

                  {realSchoolTurmas.length > 0 && selectedRealTurmaObj && (
                    <div className="space-y-3">

                    {/* Multi-discipline picker */}
                    <div className="p-4 rounded-[20px] bg-[#F8F9FA] ring-1 ring-[#E8E8ED] space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-xs font-bold text-[#232529] tabular-nums">
                          Disciplinas ({selectedSubjects.length} de {availableSubjectsForGrade.length})
                        </label>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setHasTouchedPendingSubjects(true);
                              setSelectedSubjects([...availableSubjectsForGrade]);
                            }}
                            className="px-3 py-1 rounded-full bg-white ring-1 ring-[#E8E8ED] hover:bg-[#F3F5F8] text-[11px] font-semibold text-[#232529] cursor-pointer"
                          >
                            Todas ({availableSubjectsForGrade.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setHasTouchedPendingSubjects(true);
                              setSelectedSubjects([]);
                            }}
                            className="px-3 py-1 rounded-full bg-white ring-1 ring-[#E8E8ED] hover:bg-[#F3F5F8] text-[11px] font-semibold text-[#6E6E73] cursor-pointer"
                          >
                            Limpar (0)
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1.5">
                        {availableSubjectsForGrade.map((dName) => {
                          const checked = selectedSubjects.includes(dName);
                          return (
                            <button
                              key={dName}
                              type="button"
                              onClick={() => handleTogglePendingSubject(dName)}
                              className={`flex items-center gap-2 px-3 py-2 rounded-[12px] text-left text-xs font-semibold transition cursor-pointer ${
                                checked
                                  ? 'bg-[#E05A4F] text-white'
                                  : 'bg-white text-[#383B42] ring-1 ring-[#E8E8ED] hover:bg-[#F3F5F8]'
                              }`}
                            >
                              <span
                                className={`w-4 h-4 rounded-[4px] grid place-items-center shrink-0 ${
                                  checked
                                    ? 'bg-white text-[#E05A4F]'
                                    : 'ring-1 ring-[#E8E8ED] bg-[#F3F5F8]'
                                }`}
                              >
                                {checked && <Check className="w-2.5 h-2.5" />}
                              </span>
                              <span className="truncate">{dName}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    {/* CONFIRMATION STRIP */}
                    <div className="p-4 rounded-[20px] bg-[#F8F9FA] ring-1 ring-[#E8E8ED] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <p className="text-xs text-[#6E6E73] font-medium">Resumo da escolha:</p>
                        {canAddSelected ? (
                          <p className="text-sm font-bold text-[#232529]">
                            {selectedRealTurmaObj.classe}, {selectedRealTurmaObj.nome}, {selectedRealTurmaObj.salaNome}, {selectedSubjects.length}{' '}
                            {selectedSubjects.length === 1 ? 'disciplina' : 'disciplinas'}
                          </p>
                        ) : (
                          <p className="text-xs font-semibold text-[#383B42]">
                            Esta turma já está atribuída ou existe conflito de disciplina/titular.
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={!canAddSelected}
                        onClick={handleAddAssignedTurma}
                        className="min-h-[42px] px-5 py-2.5 bg-[#E05A4F] hover:brightness-95 disabled:opacity-45 disabled:cursor-not-allowed text-white rounded-full text-xs sm:text-sm font-semibold transition-all cursor-pointer inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Adicionar esta Turma</span>
                      </button>
                    </div>
                  </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 2: HORÁRIO SEMANAL */}
        {activeTab === 'horario' && (
          <div className="space-y-5">
            <div className="p-4 sm:p-5 bg-[#F8F9FA] rounded-[20px] border border-[#E1E3E8] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-bold text-[#1F1F1F] text-sm">
                  {editingScheduleIdx !== null
                    ? 'Editar aula no horário semanal'
                    : 'Adicionar aula ao horário semanal'}
                </h4>
                {realSchoolRooms.length > 0 && (
                  <span className="text-xs text-[#5F6368] tabular-nums">
                    {realSchoolRooms.length} sala{realSchoolRooms.length === 1 ? '' : 's'} reais disponíveis
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {/* Dia da Semana */}
                <div>
                  <label className="block text-xs font-semibold text-[#5F6368] mb-1">
                    Dia da Semana
                  </label>
                  <select
                    value={newDay}
                    onChange={(e) => setNewDay(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 bg-white border border-[#E1E3E8] rounded-[12px] text-xs sm:text-sm font-semibold text-[#1F1F1F] focus:outline-none focus:ring-2 focus:ring-[#E05A4F]"
                  >
                    {SCHEDULE_DAYS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Turma / Classe */}
                <div>
                  <label className="block text-xs font-semibold text-[#5F6368] mb-1">
                    Classe e Turma
                  </label>
                  <select
                    value={newTurmaKey}
                    onChange={(e) => handleSelectScheduleTurma(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 bg-white border border-[#E1E3E8] rounded-[12px] text-xs sm:text-sm font-semibold text-[#1F1F1F] focus:outline-none focus:ring-2 focus:ring-[#E05A4F]"
                  >
                    <option value="">Opcional / Sem turma específica</option>
                    {scheduleTurmaOptions.map((opt) => (
                      <option key={opt.key} value={opt.key}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Horário */}
                <div>
                  <label className="block text-xs font-semibold text-[#5F6368] mb-1">
                    Turno / Horário
                  </label>
                  <select
                    value={isCustomPeriod ? '__custom__' : newPeriod}
                    onChange={(e) => {
                      if (e.target.value === '__custom__') {
                        setIsCustomPeriod(true);
                        setCustomPeriodInput(newPeriod);
                      } else {
                        setIsCustomPeriod(false);
                        setNewPeriod(e.target.value);
                      }
                    }}
                    className="w-full min-h-[42px] px-3 py-2 bg-white border border-[#E1E3E8] rounded-[12px] text-xs sm:text-sm font-semibold text-[#1F1F1F] focus:outline-none focus:ring-2 focus:ring-[#E05A4F]"
                  >
                    <optgroup label="Manhã">
                      {SCHEDULE_PERIOD_PRESETS.filter((p) => p.shift === 'Manhã').map((p) => (
                        <option key={p.value} value={p.value}>
                          {p.value}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Tarde">
                      {SCHEDULE_PERIOD_PRESETS.filter((p) => p.shift === 'Tarde').map((p) => (
                        <option key={p.value} value={p.value}>
                          {p.value}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Noite">
                      {SCHEDULE_PERIOD_PRESETS.filter((p) => p.shift === 'Noite').map((p) => (
                        <option key={p.value} value={p.value}>
                          {p.value}
                        </option>
                      ))}
                    </optgroup>
                    <option value="__custom__">Outro horário personalizado…</option>
                  </select>
                </div>

                {/* Custom Period input when selected */}
                {isCustomPeriod && (
                  <div>
                    <label className="block text-xs font-semibold text-[#5F6368] mb-1">
                      Intervalo Personalizado
                    </label>
                    <input
                      type="text"
                      value={customPeriodInput}
                      onChange={(e) => setCustomPeriodInput(e.target.value)}
                      placeholder="Ex.: 07h30 - 09h00"
                      className="w-full min-h-[42px] px-3 py-2 bg-white border border-[#E1E3E8] rounded-[12px] text-xs sm:text-sm font-mono tabular-nums text-[#1F1F1F] focus:outline-none focus:ring-2 focus:ring-[#E05A4F]"
                    />
                  </div>
                )}

                {/* Disciplina */}
                <div>
                  <label className="block text-xs font-semibold text-[#5F6368] mb-1">
                    Disciplina
                  </label>
                  {isCustomSubject ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={newSubject}
                        onChange={(e) => setNewSubject(e.target.value)}
                        placeholder="Nome da disciplina"
                        className="w-full min-h-[42px] px-3 py-2 bg-white border border-[#E1E3E8] rounded-[12px] text-xs sm:text-sm text-[#1F1F1F] focus:outline-none focus:ring-2 focus:ring-[#E05A4F]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setIsCustomSubject(false);
                          setNewSubject(scheduleSubjectOptions[0] || 'Língua Portuguesa');
                        }}
                        className="min-h-[42px] px-3 rounded-[12px] border border-[#E1E3E8] bg-white text-xs font-semibold text-[#5F6368] hover:text-[#1F1F1F] cursor-pointer whitespace-nowrap"
                      >
                        Lista
                      </button>
                    </div>
                  ) : (
                    <select
                      value={scheduleSubjectOptions.includes(newSubject) ? newSubject : '__custom__'}
                      onChange={(e) => {
                        if (e.target.value === '__custom__') {
                          setIsCustomSubject(true);
                          setNewSubject('');
                        } else {
                          setNewSubject(e.target.value);
                        }
                      }}
                      className="w-full min-h-[42px] px-3 py-2 bg-white border border-[#E1E3E8] rounded-[12px] text-xs sm:text-sm font-semibold text-[#1F1F1F] focus:outline-none focus:ring-2 focus:ring-[#E05A4F]"
                    >
                      {scheduleSubjectOptions.map((subj) => (
                        <option key={subj} value={subj}>
                          {subj}
                        </option>
                      ))}
                      <option value="__custom__">Outra disciplina…</option>
                    </select>
                  )}
                </div>

                {/* Sala */}
                <div>
                  <label className="block text-xs font-semibold text-[#5F6368] mb-1">
                    Sala
                  </label>
                  <select
                    value={newRoom}
                    onChange={(e) => setNewRoom(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 bg-white border border-[#E1E3E8] rounded-[12px] text-xs sm:text-sm font-semibold text-[#1F1F1F] focus:outline-none focus:ring-2 focus:ring-[#E05A4F]"
                  >
                    {scheduleRoomOptions.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Real-time Conflict Warning */}
              {liveScheduleConflict && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 p-3 rounded-[12px] bg-[#FDECEB] border border-[#E05A4F]/30 text-[#C94237] text-xs sm:text-sm font-medium"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    <strong>
                      {liveScheduleConflict.type === 'teacher'
                        ? 'Conflito de docente: '
                        : liveScheduleConflict.type === 'room'
                          ? 'Conflito de sala: '
                          : 'Conflito de turma: '}
                    </strong>
                    {liveScheduleConflict.message}
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                {editingScheduleIdx !== null && (
                  <button
                    type="button"
                    onClick={handleCancelScheduleEdit}
                    className="min-h-[40px] px-4 py-2 bg-white border border-[#E1E3E8] hover:bg-[#F3F5F8] text-[#1F1F1F] rounded-full text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Cancelar edição
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleAddOrUpdateScheduleItem}
                  disabled={Boolean(liveScheduleConflict)}
                  className="min-h-[40px] px-5 py-2 bg-[#E05A4F] hover:brightness-95 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-full text-xs sm:text-sm font-semibold transition-all cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  {editingScheduleIdx !== null ? (
                    <>
                      <Check className="w-4 h-4" />
                      <span>Guardar Alteração</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-4 h-4" />
                      <span>Adicionar Aula</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                <h4 className="text-sm font-bold text-[#1F1F1F]">
                  Aulas registadas ({schedule.length})
                </h4>
                <span className="text-xs text-[#5F6368] tabular-nums">
                  Carga horária real:{' '}
                  <strong className="text-[#1F1F1F]">
                    {formatWeeklyHours(totalWeeklyHours)}
                  </strong>
                </span>
              </div>

              {schedule.length === 0 ? (
                <div className="p-6 text-center bg-[#F8F9FA] rounded-[20px] border border-[#E1E3E8] text-[#5F6368] text-xs sm:text-sm">
                  Nenhuma aula atribuída no horário semanal. Selecione o dia, horário, turma e sala acima para adicionar.
                </div>
              ) : (
                <div className="divide-y divide-[#E1E3E8] rounded-[20px] border border-[#E1E3E8] overflow-hidden bg-white">
                  {schedule.map((item, idx) => {
                    const isEditingThis = editingScheduleIdx === idx;
                    return (
                      <div
                        key={item.id || `${item.day}-${item.period}-${idx}`}
                        className={`p-3.5 flex items-center justify-between gap-3 transition-colors ${
                          isEditingThis ? 'bg-[#FDECEB]/40' : 'hover:bg-[#F8F9FA]'
                        }`}
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs sm:text-sm">
                            <span className="font-bold text-[#C94237] min-w-[68px]">
                              {item.day}
                            </span>
                            <span className="font-mono font-semibold text-[#1F1F1F] tabular-nums">
                              {item.period}
                            </span>
                            <span className="text-[#5F6368]">—</span>
                            <span className="font-bold text-[#1F1F1F]">{item.subject}</span>
                          </div>
                          <div className="text-xs text-[#5F6368] flex flex-wrap items-center gap-x-2">
                            {item.gradeClass && item.turma && (
                              <>
                                <span>
                                  {item.gradeClass}, {item.turma}
                                </span>
                                <span>—</span>
                              </>
                            )}
                            <span>{item.room}</span>
                            {item.shift && (
                              <>
                                <span>—</span>
                                <span>{item.shift}</span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleEditScheduleItem(idx)}
                            className="w-10 h-10 flex items-center justify-center text-[#5F6368] hover:text-[#1F1F1F] rounded-full hover:bg-[#F3F5F8] transition-colors cursor-pointer"
                            title="Editar aula"
                            aria-label="Editar aula"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveScheduleItem(idx)}
                            className="w-10 h-10 flex items-center justify-center text-[#5F6368] hover:text-[#C94237] rounded-full hover:bg-[#FDECEB] transition-colors cursor-pointer"
                            title="Remover aula"
                            aria-label="Remover aula"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: DADOS DO PROFESSOR & DOSSIÊ */}
        {activeTab === 'dossie' && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#383B42] mb-1.5">
                  Nome Completo do Professor
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full min-h-[42px] px-3.5 py-2 bg-[#F3F5F8] ring-1 ring-[#E8E8ED] rounded-[14px] text-sm font-semibold text-[#232529] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#383B42] mb-1.5">
                  Escola de Lotação
                </label>
                <input
                  type="text"
                  value={targetSchool}
                  readOnly
                  className="w-full min-h-[42px] px-3.5 py-2 bg-[#F3F5F8] ring-1 ring-[#E8E8ED] rounded-[14px] text-sm text-[#6E6E73]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#383B42] mb-1.5">
                  Telefone
                </label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="9XX XXX XXX"
                  className="w-full min-h-[42px] px-3.5 py-2 bg-[#F3F5F8] ring-1 ring-[#E8E8ED] rounded-[14px] text-sm font-mono text-[#232529] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#383B42] mb-1.5">
                  Email
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="professor@escola.ao"
                  className="w-full min-h-[42px] px-3.5 py-2 bg-[#F3F5F8] ring-1 ring-[#E8E8ED] rounded-[14px] text-sm text-[#232529] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F]"
                />
              </div>
            </div>

            {(() => {
              const dossierComp = computeTeacherProfileCompleteness(teacher);
              const isSub = isSubdirectorOrNonTeachingRole(teacher);
              const isComplete = dossierComp.status === 'completa';
              return (
                <div className="p-4 bg-[#F8F9FA] rounded-[20px] ring-1 ring-[#E8E8ED] space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <GraduationCap className="w-4 h-4 text-[#E05A4F] shrink-0" />
                        <span className="font-bold text-[#232529] text-sm">
                          Dossiê Oficial Completo (SIGE/MED)
                        </span>
                        <span className="text-xs font-semibold text-[#E05A4F] tabular-nums">
                          {dossierComp.percent}%
                        </span>
                        {(isSub || isComplete) && (
                          <VerifiedBadge
                            verified
                            showLabel
                            size={14}
                            tooltip={
                              isSub
                                ? 'Subdirector(a) / Cargo Directivo verificado'
                                : 'Professor(a) verificado(a) — ficha completa'
                            }
                          />
                        )}
                      </div>
                      <p className="text-xs text-[#6E6E73]">
                        {isComplete
                          ? `Nível: ${teacher.registrationData?.nivelAcademico || 'Registado'}, Vínculo: ${teacher.registrationData?.regimeTrabalho || 'Registado'}.`
                          : `Em falta: ${dossierComp.missingFields
                              .slice(0, 4)
                              .map((f) => f.label)
                              .join(', ')}${dossierComp.missingFields.length > 4 ? ` (+${dossierComp.missingFields.length - 4})` : ''}.`}
                      </p>
                    </div>

                    {onOpenFullDossier && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenFullDossier(teacher);
                        }}
                        className={`min-h-[42px] px-4 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                          isComplete
                            ? 'bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529]'
                            : 'bg-[#E05A4F] hover:brightness-95 text-white'
                        }`}
                      >
                        <Edit3 className="w-4 h-4" />
                        <span>{isComplete ? 'Editar Dossiê' : 'Completar Dossiê'}</span>
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <div className="w-full h-2 rounded-full bg-[#F3F5F8] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#E05A4F] transition-all duration-300"
                      style={{ width: `${Math.max(4, Math.min(100, dossierComp.percent))}%` }}
                    />
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </div>
    </ModalShell>
  );
};

