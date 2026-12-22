import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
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
import type { DirectorTeacher, TeacherTurmaAssignment } from '../../types';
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
import { normalizeClasseName, normalizeTurmaName } from '../../utils/turmaStudentsService';

interface DirectorTeacherEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  teacher: DirectorTeacher | null;
  onSave: (updatedTeacher: DirectorTeacher) => void;
  onOpenFullDossier?: (teacher: DirectorTeacher) => void;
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
  'PRAEER - Etapa 1',
  'PRAEER - Etapa 2',
  'PRAEER - Etapa 3',
];
const ALL_GRADES = [...PRIMARY_GRADES, ...SECONDARY_GRADES, ...SPECIAL_GRADES];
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
  return PRIMARY_GRADES.includes(grade) || SPECIAL_GRADES.includes(grade);
}

export const DirectorTeacherEditModal: React.FC<DirectorTeacherEditModalProps> = ({
  isOpen,
  onClose,
  teacher,
  onSave,
  onOpenFullDossier,
  schoolName = '',
  directorName = 'Diretor de Escola',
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
  const [gradeGroup, setGradeGroup] = useState<'primario' | 'secundario' | 'praeer'>('primario');
  const [selectedGrade, setSelectedGrade] = useState('1ª Classe');
  const [selectedTurma, setSelectedTurma] = useState('Turma A');
  const [selectedRoom, setSelectedRoom] = useState('Sala 01');
  const [selectedShift, setSelectedShift] = useState<'Manhã' | 'Tarde' | 'Integral'>('Manhã');
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>([]);
  const [editingAssignedIdx, setEditingAssignedIdx] = useState<number | null>(null);
  const [selectedIsRegent, setSelectedIsRegent] = useState(true);
  const [justAddedNotice, setJustAddedNotice] = useState<string | null>(null);

  // Schedule State
  const [schedule, setSchedule] = useState<
    { day: string; period: string; subject: string; room: string }[]
  >(teacher?.schedule ? [...teacher.schedule] : []);
  const [newDay, setNewDay] = useState('Segunda');
  const [newPeriod, setNewPeriod] = useState('07h30 - 09h10');
  const [newSubject, setNewSubject] = useState(teacher?.subject || 'Língua Portuguesa');
  const [newRoom, setNewRoom] = useState(teacher?.room || 'Sala 01');

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setErrorMsg(null);
      setJustAddedNotice(null);
    }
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
      setSchedule(teacher.schedule ? [...teacher.schedule] : []);
      setNewSubject(teacher.subject || 'Língua Portuguesa');
      setNewRoom(primaryAsg?.room && primaryAsg.room !== 'A definir' ? primaryAsg.room : 'Sala 01');
      setAssignedTurmas(initialAssignments);

      const preferredGrade =
        primaryAsg?.gradeClass && ALL_GRADES.includes(primaryAsg.gradeClass)
          ? primaryAsg.gradeClass
          : '1ª Classe';

      if (SECONDARY_GRADES.includes(preferredGrade)) {
        setGradeGroup('secundario');
      } else if (SPECIAL_GRADES.includes(preferredGrade)) {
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
      setEditingAssignedIdx(null);
      setSelectedIsRegent(true);
    }
  }, [teacher, schoolName, isOpen, initialTab, allSchoolTeachers]);

  const displayedGrades = useMemo(() => {
    if (gradeGroup === 'secundario') return SECONDARY_GRADES;
    if (gradeGroup === 'praeer') return SPECIAL_GRADES;
    return PRIMARY_GRADES;
  }, [gradeGroup]);

  if (!isOpen || !teacher) return null;

  const isNonTeaching = isSubdirectorOrNonTeachingRole(teacher);
  const roleProf = getSubdirectorRoleProfile(teacher);

  const getConflictForPair = (g: string, tm: string) =>
    findTurmaAssignmentConflict({
      gradeClass: g,
      turma: tm,
      schoolName: targetSchool || schoolName || teacher.schoolName,
      schoolId: teacher.schoolId,
      excludeTeacherId: teacher.id,
      excludeTeacher: teacher,
      allSchoolTeachers,
    });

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
    if (!selectedGrade || !selectedTurma) return null;
    if (hasInternalDuplicate(selectedGrade, selectedTurma)) return null;
    if (getConflictForPair(selectedGrade, selectedTurma).hasConflict) return null;
    const orderedSubjects = getAssignableDisciplinasForClass(selectedGrade).filter((d) =>
      selectedSubjects.includes(d)
    );
    return {
      id: `asg-${teacher.id}-${Date.now()}`,
      gradeClass: selectedGrade.trim(),
      turma: selectedTurma.trim(),
      room: selectedRoom.trim() || 'Sala 01',
      shift: selectedShift,
      subject: formatSubjectsLabel(orderedSubjects),
      isClassRegent: selectedIsRegent,
    };
  };

  const handleAddAssignedTurma = () => {
    if (isNonTeaching) {
      setErrorMsg('Subdirectores e Secretários exercem cargos diretivos e não leccionam turmas.');
      return;
    }
    if (!selectedGrade || !selectedTurma) {
      setErrorMsg('Escolha primeiro uma Classe (Passo 1) e uma Turma livre (Passo 2).');
      return;
    }
    if (hasInternalDuplicate(selectedGrade, selectedTurma)) {
      setErrorMsg(`Este professor já tem ${selectedGrade} · ${selectedTurma}.`);
      return;
    }
    const conflict = getConflictForPair(selectedGrade, selectedTurma);
    if (conflict.hasConflict) {
      setErrorMsg(
        `A turma ${selectedGrade} · ${selectedTurma} já pertence ao(à) Prof. ${conflict.ownerName}. Escolha uma turma livre (marcada a verde).`
      );
      return;
    }

    const newEntry = buildPendingEntry();
    if (!newEntry) return;

    setErrorMsg(null);
    const nextList = [...assignedTurmas, newEntry];
    setAssignedTurmas(nextList);
    setJustAddedNotice(
      `Turma ${newEntry.gradeClass} · ${newEntry.turma} adicionada! Pode adicionar outra ou clicar em "Guardar Turmas".`
    );

    // Advance automatically to the next free turma in the same class
    const nextFree = findFirstFreeTurmaForGrade(
      selectedGrade,
      nextList,
      targetSchool || schoolName || teacher.schoolName,
      teacher
    );
    setSelectedTurma(nextFree);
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

  const handleAddScheduleItem = () => {
    if (!newDay || !newPeriod || !newSubject) {
      setErrorMsg('Informe o Dia, Horário e Disciplina antes de adicionar.');
      return;
    }
    setErrorMsg(null);
    setSchedule((prev) => [
      ...prev,
      {
        day: newDay,
        period: newPeriod,
        subject: newSubject,
        room: newRoom || selectedRoom || 'Sala 01',
      },
    ]);
  };

  const handleRemoveScheduleItem = (index: number) => {
    setSchedule((prev) => prev.filter((_, idx) => idx !== index));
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
        _updatedAt: nowTs,
        schedule,
      };
      onSave(updatedSubdirector);
      onClose();
      return;
    }

    // ANTI-ERROR GUARD:
    // If a beginner picked a free Classe + Turma in the 3 steps while the teacher has 0 turmas
    // and clicked "Guardar" directly without clicking "+ Adicionar esta Turma" first,
    // automatically include their selection so their work is NEVER lost!
    let workingList = [...assignedTurmas];
    if (workingList.length === 0 && activeTab === 'alocacao') {
      const pending = buildPendingEntry();
      if (pending) {
        workingList = [pending];
      }
    }

    const seenPairs = new Set<string>();
    for (const asg of workingList) {
      const pairKey = `${normalizeClasseName(asg.gradeClass)}__${normalizeTurmaName(asg.turma)}`;
      if (seenPairs.has(pairKey)) {
        setErrorMsg(`A turma ${asg.gradeClass} · ${asg.turma} aparece duplicada.`);
        setActiveTab('alocacao');
        return;
      }
      seenPairs.add(pairKey);

      const conflict = getConflictForPair(asg.gradeClass, asg.turma);
      if (conflict.hasConflict) {
        setErrorMsg(
          `${asg.gradeClass} · ${asg.turma} já pertence ao(à) Prof. ${conflict.ownerName}. Remova-a ou escolha outra turma livre.`
        );
        setActiveTab('alocacao');
        return;
      }
    }

    const finalAssignments: TeacherTurmaAssignment[] = workingList.map((a) => ({
      ...a,
      gradeClass: a.gradeClass.trim(),
      turma: a.turma.trim(),
      room: a.room.trim() || 'Sala 01',
      subject: a.subject.trim() || NO_DISCIPLINES_LABEL,
    }));

    const primary = finalAssignments[0];

    const updatedTeacher: DirectorTeacher = {
      ...teacher,
      name: name.trim(),
      phone: phone.trim(),
      email: email.trim(),
      schoolName: targetSchool.trim(),
      gradeClass: primary ? primary.gradeClass : 'Sem turma atribuída',
      room: primary ? primary.room : 'A definir',
      turma: primary ? primary.turma : '---',
      shift: primary ? primary.shift : shift,
      subject: primary?.subject || subject.trim() || NO_DISCIPLINES_LABEL,
      location: location.trim(),
      presenceRate: Number(presenceRate) || 98,
      directorName: teacher.directorName || directorName,
      assignedTurmas: finalAssignments,
      _clearAssignments: finalAssignments.length === 0,
      _assignmentsUpdatedAt: nowTs,
      _updatedAt: nowTs,
      schedule,
    };

    onSave(updatedTeacher);
    onClose();
  };

  const availableSubjectsForGrade = getAssignableDisciplinasForClass(selectedGrade);
  const canAddSelected = Boolean(buildPendingEntry());
  const willAutoAssignOnSave = assignedTurmas.length === 0 && canAddSelected && !isNonTeaching;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[92dvh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
        {/* Clean Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-[#002133] text-white flex items-center justify-center font-bold text-base shrink-0">
              {teacher.name.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                {teacher.name}
              </h3>
              <p className="text-xs text-slate-600 flex items-center gap-1.5 flex-wrap">
                <span>Atribuir Turmas ao Professor</span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-slate-800 tabular-nums">
                  {assignedTurmas.length === 0
                    ? 'Ainda sem turma'
                    : `${assignedTurmas.length} ${assignedTurmas.length === 1 ? 'turma atribuída' : 'turmas atribuídas'}`}
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 flex items-center justify-center transition-colors cursor-pointer"
            title="Fechar"
            aria-label="Fechar janela"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Simple 3-Tab Navigation */}
        <div className="flex items-center gap-1 px-4 sm:px-6 pt-3 border-b border-slate-200 bg-white shrink-0 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('alocacao')}
            className={`px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-t-xl transition-colors cursor-pointer flex items-center gap-2 border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'alocacao'
                ? 'text-[#f75142] border-[#f75142] bg-rose-50/40'
                : 'text-slate-600 border-transparent hover:text-slate-900'
            }`}
          >
            <Building2 className="w-4 h-4" />
            <span>Atribuir Turmas ({assignedTurmas.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('horario')}
            className={`px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-t-xl transition-colors cursor-pointer flex items-center gap-2 border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'horario'
                ? 'text-[#f75142] border-[#f75142] bg-rose-50/40'
                : 'text-slate-600 border-transparent hover:text-slate-900'
            }`}
          >
            <Clock className="w-4 h-4" />
            <span>Horário ({schedule.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('dossie')}
            className={`px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-t-xl transition-colors cursor-pointer flex items-center gap-2 border-b-2 whitespace-nowrap shrink-0 ${
              activeTab === 'dossie'
                ? 'text-[#f75142] border-[#f75142] bg-rose-50/40'
                : 'text-slate-600 border-transparent hover:text-slate-900'
            }`}
          >
            <User className="w-4 h-4" />
            <span>Dados do Professor</span>
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-6 text-sm">
          {errorMsg && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 flex items-start gap-2.5 text-xs sm:text-sm"
            >
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <span className="font-medium leading-relaxed">{errorMsg}</span>
            </div>
          )}

          {justAddedNotice && (
            <div
              role="status"
              className="p-3.5 rounded-xl bg-slate-100 border border-slate-300 text-slate-900 flex items-start gap-2.5 text-xs sm:text-sm"
            >
              <CheckCircle2 className="w-5 h-5 text-[#002133] shrink-0 mt-0.5" />
              <span className="font-medium leading-relaxed">{justAddedNotice}</span>
            </div>
          )}

          {/* TAB 1: ULTRA-SIMPLE GUIDED TURMA ASSIGNMENT */}
          {activeTab === 'alocacao' && (
            <div className="space-y-6">
              {isNonTeaching ? (
                <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 space-y-1">
                  <p className="font-bold text-slate-900 text-sm">
                    Cargo Diretivo ({roleProf.cargoLabel})
                  </p>
                  <p className="text-xs leading-relaxed">
                    Subdirectores e Secretários Escolares exercem funções administrativas e de coordenação, pelo que não recebem turmas de aula.
                  </p>
                </div>
              ) : (
                <>
                  {/* SECTION A: TURMAS ALREADY ASSIGNED TO THIS TEACHER */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-bold text-slate-900">
                        Turmas atuais deste professor
                      </h4>
                      <span className="text-xs text-slate-500 tabular-nums">
                        {assignedTurmas.length}{' '}
                        {assignedTurmas.length === 1 ? 'turma' : 'turmas'}
                      </span>
                    </div>

                    {assignedTurmas.length === 0 ? (
                      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 text-xs sm:text-sm">
                        Este professor ainda não tem nenhuma turma. Siga os <strong>3 passos abaixo</strong> e clique em <strong>Guardar</strong>.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white overflow-hidden">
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
                              className="p-3.5 sm:p-4 space-y-3 hover:bg-slate-50/70 transition-colors"
                            >
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div className="space-y-0.5 min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-bold text-slate-900 text-sm sm:text-base">
                                      {asg.gradeClass} · {asg.turma}
                                    </span>
                                    {idx === 0 && (
                                      <span className="text-xs font-semibold text-[#f75142]">
                                        Principal
                                      </span>
                                    )}
                                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 tabular-nums">
                                      {turmaDiscsActive.length}{' '}
                                      {turmaDiscsActive.length === 1 ? 'disciplina' : 'disciplinas'}
                                    </span>
                                  </div>
                                  <div className="text-xs text-slate-600 flex items-center gap-1.5 flex-wrap">
                                    <span>{asg.room}</span>
                                    <span aria-hidden="true">·</span>
                                    <span>Turno da {asg.shift}</span>
                                    <span aria-hidden="true">·</span>
                                    <span className="truncate max-w-full">
                                      {turmaDiscsActive.length > 0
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
                                    className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap border ${
                                      isEditingThis
                                        ? 'bg-[#002133] text-white border-[#002133]'
                                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                                    }`}
                                  >
                                    Disciplinas ({turmaDiscsActive.length})
                                  </button>
                                  {idx > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => handleSetPrimaryTurma(idx)}
                                      className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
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
                                    className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 border border-rose-200 rounded-xl transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                    <span>Retirar</span>
                                  </button>
                                </div>
                              </div>

                              {isEditingThis && (
                                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-xs font-bold text-slate-800">
                                      Disciplinas atribuídas ({turmaDiscsActive.length} de {turmaDiscPool.length})
                                    </span>
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => handleSetExistingTurmaSubjects(idx, turmaDiscPool)}
                                        className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-bold text-slate-800 cursor-pointer"
                                      >
                                        Todas ({turmaDiscPool.length})
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleSetExistingTurmaSubjects(idx, [])}
                                        className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-bold text-slate-600 cursor-pointer"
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
                                          className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-left text-xs font-semibold transition cursor-pointer ${
                                            checked
                                              ? 'bg-[#002133] text-white border-[#002133]'
                                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                                          }`}
                                        >
                                          <span
                                            className={`w-3.5 h-3.5 rounded-[3px] grid place-items-center border shrink-0 ${
                                              checked
                                                ? 'bg-white border-white text-[#002133]'
                                                : 'border-slate-300 bg-white'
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

                  {/* SECTION B: GUIDED 3-STEP PICKER */}
                  <div className="border-t border-slate-200 pt-5 space-y-5">
                    <div>
                      <h4 className="text-sm sm:text-base font-bold text-slate-900">
                        {assignedTurmas.length === 0
                          ? 'Escolher a turma para este professor'
                          : 'Adicionar mais uma turma (opcional)'}
                      </h4>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Basta tocar nas opções abaixo. Turmas já ocupadas por outro professor ficam bloqueadas para evitar erros.
                      </p>
                    </div>

                    {/* STEP 1: CHOOSE GRADE */}
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs sm:text-sm font-bold text-slate-900">
                          Passo 1. Escolha a Classe
                        </span>
                        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
                          <button
                            type="button"
                            onClick={() => {
                              setGradeGroup('primario');
                              handleSelectGrade('1ª Classe');
                            }}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                              gradeGroup === 'primario'
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Primário (Ini–6ª)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setGradeGroup('secundario');
                              handleSelectGrade('7ª Classe');
                            }}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                              gradeGroup === 'secundario'
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Secundário (7ª–12ª)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setGradeGroup('praeer');
                              handleSelectGrade('PRAEER - Etapa 1');
                            }}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                              gradeGroup === 'praeer'
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            PRAEER
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {displayedGrades.map((grade) => {
                          const isSelected = selectedGrade === grade;
                          return (
                            <button
                              key={grade}
                              type="button"
                              onClick={() => handleSelectGrade(grade)}
                              className={`min-h-[44px] px-3 py-2.5 rounded-xl text-xs sm:text-sm font-semibold border transition-all cursor-pointer text-center ${
                                isSelected
                                  ? 'bg-[#002133] text-white border-[#002133] shadow-xs'
                                  : 'bg-white text-slate-800 border-slate-200 hover:border-slate-400 hover:bg-slate-50'
                              }`}
                            >
                              {grade}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* STEP 2: CHOOSE TURMA (VISUAL AVAILABILITY — IMPOSSIBLE TO PICK OCCUPIED) */}
                    <div className="space-y-2.5">
                      <span className="block text-xs sm:text-sm font-bold text-slate-900">
                        Passo 2. Escolha uma Turma livre de {selectedGrade}
                      </span>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        {TURMA_PRESETS.map((tm) => {
                          const alreadyMine = hasInternalDuplicate(selectedGrade, tm);
                          const conflict = getConflictForPair(selectedGrade, tm);
                          const isUnavailable = alreadyMine || conflict.hasConflict;
                          const isSelected = !isUnavailable && selectedTurma === tm;

                          return (
                            <button
                              key={tm}
                              type="button"
                              disabled={isUnavailable}
                              onClick={() => {
                                setErrorMsg(null);
                                setSelectedTurma(tm);
                              }}
                              className={`min-h-[56px] p-3 rounded-xl border text-left transition-all flex items-center justify-between gap-2 ${
                                isUnavailable
                                  ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                                  : isSelected
                                    ? 'bg-[#f75142] text-white border-[#f75142] shadow-xs cursor-pointer'
                                    : 'bg-white text-slate-900 border-slate-200 hover:border-[#002133] hover:bg-slate-50 cursor-pointer'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="font-bold text-sm leading-tight">{tm}</div>
                                <div
                                  className={`text-[11px] mt-0.5 truncate ${
                                    isSelected
                                      ? 'text-white/90'
                                      : isUnavailable
                                        ? 'text-slate-500'
                                        : 'text-slate-600 font-medium'
                                  }`}
                                >
                                  {alreadyMine
                                    ? 'Já atribuída aqui'
                                    : conflict.hasConflict
                                      ? `Ocupada: ${conflict.ownerName}`
                                      : 'Livre para atribuir'}
                                </div>
                              </div>
                              {isSelected ? (
                                <Check className="w-5 h-5 text-white shrink-0" />
                              ) : isUnavailable ? (
                                <Ban className="w-4 h-4 text-slate-400 shrink-0" />
                              ) : (
                                <CheckCircle2 className="w-4 h-4 text-[#002133] shrink-0" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* STEP 3: SHIFT, ROOM & SUBJECT (SIMPLE BIG CONTROLS) */}
                    <div className="space-y-3">
                      <span className="block text-xs sm:text-sm font-bold text-slate-900">
                        Passo 3. Confirme o Turno, Sala e Disciplina
                      </span>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {/* Shift buttons */}
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                            Turno
                          </label>
                          <div className="flex flex-wrap gap-1.5">
                            {(['Manhã', 'Tarde', 'Integral'] as const).map((sh) => {
                              const active = selectedShift === sh;
                              return (
                                <button
                                  key={sh}
                                  type="button"
                                  onClick={() => setSelectedShift(sh)}
                                  className={`flex-1 min-w-[82px] min-h-[42px] px-2.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                                    active
                                      ? 'bg-[#002133] text-white border-[#002133]'
                                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                  }`}
                                >
                                  {sh === 'Manhã' && <Sun className="w-3.5 h-3.5 shrink-0" />}
                                  {sh === 'Tarde' && <Sunset className="w-3.5 h-3.5 shrink-0" />}
                                  {sh === 'Integral' && <Layers className="w-3.5 h-3.5 shrink-0" />}
                                  <span>{sh}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Room */}
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                            Sala de Aula
                          </label>
                          <select
                            value={selectedRoom}
                            onChange={(e) => setSelectedRoom(e.target.value)}
                            className="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#f75142]"
                          >
                            {ROOM_PRESETS.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {/* Multi-discipline picker (0, 1, 2, 3, 4, 5, 6, 7+ disciplines) */}
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="text-xs font-bold text-slate-800 tabular-nums">
                            Disciplinas ({selectedSubjects.length} de {availableSubjectsForGrade.length})
                          </label>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedSubjects([...availableSubjectsForGrade])}
                              className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-bold text-slate-800 cursor-pointer"
                            >
                              Todas ({availableSubjectsForGrade.length})
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedSubjects([])}
                              className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-bold text-slate-600 cursor-pointer"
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
                                className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-left text-xs font-semibold transition cursor-pointer ${
                                  checked
                                    ? 'bg-[#002133] text-white border-[#002133]'
                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                <span
                                  className={`w-3.5 h-3.5 rounded-[3px] grid place-items-center border shrink-0 ${
                                    checked
                                      ? 'bg-white border-white text-[#002133]'
                                      : 'border-slate-300 bg-white'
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
                    </div>

                    {/* PLAIN-PORTUGUESE CONFIRMATION STRIP */}
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <p className="text-xs text-slate-500 font-medium">Resumo da escolha:</p>
                        {canAddSelected ? (
                          <p className="text-sm font-bold text-slate-900">
                            {selectedGrade} · {selectedTurma} · {selectedRoom} · {selectedSubjects.length}{' '}
                            {selectedSubjects.length === 1 ? 'disciplina' : 'disciplinas'}
                          </p>
                        ) : (
                          <p className="text-xs font-semibold text-slate-700">
                            Todas as turmas de {selectedGrade} já estão atribuídas. Escolha outra classe no Passo 1.
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={!canAddSelected}
                        onClick={handleAddAssignedTurma}
                        className="min-h-[44px] px-5 py-2.5 bg-[#002133] hover:bg-[#00314d] disabled:bg-slate-300 disabled:cursor-not-allowed text-white rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Adicionar esta Turma</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 2: HORÁRIO SEMANAL */}
          {activeTab === 'horario' && (
            <div className="space-y-5">
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                <h4 className="font-bold text-slate-900 text-sm">
                  Adicionar aula ao horário semanal
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Dia da Semana
                    </label>
                    <select
                      value={newDay}
                      onChange={(e) => setNewDay(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-sm font-semibold text-slate-900"
                    >
                      {COMMON_DAYS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Horário
                    </label>
                    <select
                      value={newPeriod}
                      onChange={(e) => setNewPeriod(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-sm font-semibold text-slate-900"
                    >
                      {PERIOD_PRESETS.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Disciplina
                    </label>
                    <input
                      type="text"
                      value={newSubject}
                      onChange={(e) => setNewSubject(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-sm text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Sala
                    </label>
                    <select
                      value={newRoom}
                      onChange={(e) => setNewRoom(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-sm font-semibold text-slate-900"
                    >
                      {ROOM_PRESETS.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={handleAddScheduleItem}
                    className="min-h-[42px] px-4 py-2 bg-[#002133] hover:bg-[#00314d] text-white rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Adicionar Aula</span>
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <h4 className="text-sm font-bold text-slate-900">
                    Aulas registadas ({schedule.length})
                  </h4>
                  <span className="text-xs text-slate-600 tabular-nums">
                    Estimativa: <strong>{schedule.length * 2} horas/semana</strong>
                  </span>
                </div>

                {schedule.length === 0 ? (
                  <div className="p-6 text-center bg-slate-50 rounded-xl border border-slate-200 text-slate-500 text-xs sm:text-sm">
                    Nenhuma aula registada no horário semanal.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden bg-white">
                    {schedule.map((item, idx) => (
                      <div
                        key={idx}
                        className="p-3.5 flex items-center justify-between gap-3 hover:bg-slate-50"
                      >
                        <div className="flex items-center gap-3 flex-wrap text-xs sm:text-sm">
                          <span className="font-bold text-[#f75142] min-w-[76px]">{item.day}</span>
                          <span className="font-mono font-semibold text-slate-700 tabular-nums">
                            {item.period}
                          </span>
                          <span className="font-bold text-slate-900">{item.subject}</span>
                          <span className="text-slate-500">· {item.room}</span>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleRemoveScheduleItem(idx)}
                          className="min-w-[38px] min-h-[38px] flex items-center justify-center text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer"
                          title="Remover aula"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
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
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Nome Completo do Professor
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-300 rounded-xl text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#f75142]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Escola de Lotação
                  </label>
                  <input
                    type="text"
                    value={targetSchool}
                    readOnly
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-100 border border-slate-200 rounded-xl text-sm text-slate-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Telefone
                  </label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+244 923 000 000"
                    className="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#f75142]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Email
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="professor@escola.ao"
                    className="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#f75142]"
                  />
                </div>
              </div>

              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <GraduationCap className="w-4 h-4 text-slate-700" />
                    <span className="font-bold text-slate-900 text-sm">
                      Dossiê Oficial Completo (SIGE/MED)
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">
                    Nível: {teacher.registrationData?.nivelAcademico || 'Licenciado'} · Vínculo:{' '}
                    {teacher.registrationData?.regimeTrabalho || 'Efectivo'}
                  </p>
                </div>

                {onOpenFullDossier && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenFullDossier(teacher);
                    }}
                    className="min-h-[42px] px-4 py-2 bg-white hover:bg-slate-100 text-slate-900 border border-slate-300 rounded-xl text-xs font-bold transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Edit3 className="w-4 h-4" />
                    <span>Abrir Dossiê Completo</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Clean High-Clarity Footer */}
        <div className="px-5 py-4 border-t border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-slate-50 shrink-0">
          <div className="text-xs text-slate-600">
            {willAutoAssignOnSave ? (
              <span>
                Ao clicar em guardar, será atribuída automaticamente:{' '}
                <strong className="text-slate-900">
                  {selectedGrade} · {selectedTurma}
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
              className="min-h-[44px] px-4 py-2 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-200/70 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="min-h-[44px] px-6 py-2 text-xs sm:text-sm font-bold bg-[#f75142] hover:bg-[#e04436] text-white rounded-xl cursor-pointer shadow-xs inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <Save className="w-4 h-4" />
              <span>
                {willAutoAssignOnSave
                  ? `Guardar e Atribuir (${selectedGrade} · ${selectedTurma})`
                  : 'Guardar Alterações'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
