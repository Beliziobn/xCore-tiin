import React, { useState, useMemo, useEffect } from 'react';
import { 
  Search, 
  Plus, 
  Filter, 
  CheckCircle, 
  CheckCircle2, 
  Clock, 
  Calendar, 
  ChevronDown, 
  UserCheck, 
  Users, 
  Sparkles, 
  RotateCcw,
  BookOpen,
  ShieldCheck,
  Edit3,
  LayoutGrid,
  List,
  GraduationCap,
  Eye,
  Trash2,
  AlertCircle,
  FileSpreadsheet
} from 'lucide-react';
import { Hero } from '../../Hero';
import { directorTeachersData as initialTeachers } from '../../../data/directorData';
import { DirectorRegistrationModal } from './DirectorRegistrationModal';
import { DirectorTeacherEditModal } from '../../modals/DirectorTeacherEditModal';
import { TeacherRegistrationModal } from '../../modals/TeacherRegistrationModal';
import type {
  AdminSchool,
  DirectorTeacher,
  AdminTeacher,
  PendingApplication,
  TeacherRegistrationData,
  DirectorClass,
} from '../../../types';
import {
  getApplicationsForDirector,
  approveApplicationAsync,
  rejectApplicationAsync,
  OFFICIAL_DME_ADMIN_EMAIL,
} from '../../../utils/authApprovalStorage';
import {
  getStoredTeachers,
  getRegistrationDataFromDirectorTeacher,
  saveTeacher,
  deleteTeacher,
  distributeTeacherTurmas,
  assignResponsibleTeacherToClassTurma,
  getOrInitializeSchoolClasses,
  isSameCanonicalTeacher,
  isSubdirectorOrNonTeachingRole,
  getSubdirectorRoleProfile,
  getEffectiveTeacherAssignments,
  getTeacherAssignmentTimestamp,
  resolveLatestAssignedTurmas,
} from '../../../utils/teacherStorage';
import { normalizeClasseName, normalizeTurmaName } from '../../../utils/turmaStudentsService';
import { TeacherApplicationModal } from '../../modals/TeacherApplicationModal';
import { StatCardItem } from '../../StatCardItem';
import {
  areSameCanonicalSchool,
  doesTeacherBelongToSchool,
  isPlaceholderSchoolName,
  resolveCanonicalSchool,
} from '../../../utils/schoolMatcher';

const STORAGE_KEY_DIRECTOR_TEACHERS = 'ucore_director_teachers_v1';

interface DirectorTeachersPageProps {
  onOpenGetStarted: () => void;
  isLoggedIn?: boolean;
  onAddTeacherGlobal?: (teacher: AdminTeacher) => void;
  onNavigateToAttendance?: () => void;
  onNavigateToApprovals?: () => void;
  onOpenExcelExport?: () => void;
  schoolName?: string;
  directorName?: string;
}

export const DirectorTeachersPage: React.FC<DirectorTeachersPageProps> = ({
  onOpenGetStarted,
  isLoggedIn,
  onAddTeacherGlobal,
  onNavigateToAttendance,
  onNavigateToApprovals,
  onOpenExcelExport,
  schoolName = '',
  directorName = 'Direcção Escolar',
}) => {
  const [teachers, setTeachers] = useState<DirectorTeacher[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_DIRECTOR_TEACHERS);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch (e) {
      console.error('Failed to load stored director teachers', e);
    }
    return initialTeachers;
  });

  const persistTeachers = (updated: DirectorTeacher[]) => {
    setTeachers(updated);
    try {
      localStorage.setItem(STORAGE_KEY_DIRECTOR_TEACHERS, JSON.stringify(updated));
    } catch (e) {
      console.error('Failed to persist director teachers', e);
    }
  };

  const [selectedTeacherId, setSelectedTeacherId] = useState<string>(teachers[0]?.id || 'prof-1');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterShift, setFilterShift] = useState<string>('all');
  const [onlyUnassignedFilter, setOnlyUnassignedFilter] = useState(false);
  const [filterDropdownOpen, setFilterDropdownOpen] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');

  // Teacher Editing State for School Director
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [teacherToEdit, setTeacherToEdit] = useState<DirectorTeacher | null>(null);
  const [editModalInitialTab, setEditModalInitialTab] = useState<'alocacao' | 'horario' | 'dossie'>('alocacao');
  const [isFullDossierModalOpen, setIsFullDossierModalOpen] = useState(false);
  const [dossierToEdit, setDossierToEdit] = useState<TeacherRegistrationData | null>(null);
  const [editToast, setEditToast] = useState<string | null>(null);
  const [teacherToDelete, setTeacherToDelete] = useState<DirectorTeacher | null>(null);

  const handleConfirmDeleteTeacher = () => {
    if (!teacherToDelete) return;
    const tName = teacherToDelete.name;
    const tBi = teacherToDelete.registrationData?.biNif;
    deleteTeacher(teacherToDelete.id, tName, tBi);
    const remaining = teachers.filter((t) => t.id !== teacherToDelete.id);
    persistTeachers(remaining);
    if (selectedTeacherId === teacherToDelete.id) {
      setSelectedTeacherId(remaining[0]?.id || '');
    }
    setTeacherToDelete(null);
    setEditToast(`Professor(a) "${tName}" foi apagado(a) do quadro e o respetivo nº do BI ficou disponível.`);
    setTimeout(() => setEditToast(null), 5000);
  };

  // Pending teacher applications & Turma distribution workflow
  const [activeTab, setActiveTab] = useState<'quadro' | 'distribuicao' | 'candidaturas'>('quadro');
  const [selectedDistClass, setSelectedDistClass] = useState<string>('Todas');
  const [pendingApplications, setPendingApplications] = useState<PendingApplication[]>(() => {
    return getApplicationsForDirector(schoolName).filter((a) => a.type === 'professor' && a.status === 'pendente');
  });
  const [selectedApplication, setSelectedApplication] = useState<PendingApplication | null>(null);
  const [approvalToast, setApprovalToast] = useState<string | null>(null);

  const [schoolClasses, setSchoolClasses] = useState<DirectorClass[]>(() =>
    getOrInitializeSchoolClasses(schoolName)
  );

  const refreshPending = () => {
    setPendingApplications(
      getApplicationsForDirector(schoolName).filter((a) => a.type === 'professor' && a.status === 'pendente')
    );
  };

  useEffect(() => {
    refreshPending();
    setSchoolClasses(getOrInitializeSchoolClasses(schoolName));
    const handleSync = () => {
      refreshPending();
      try {
        const raw = localStorage.getItem(STORAGE_KEY_DIRECTOR_TEACHERS);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) setTeachers(parsed);
        }
      } catch {}
      setSchoolClasses(getOrInitializeSchoolClasses(schoolName));
    };
    window.addEventListener('sigre-data-synced', handleSync);
    window.addEventListener('ucore-teachers-updated', handleSync);
    window.addEventListener('ucore-students-updated', handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      window.removeEventListener('sigre-data-synced', handleSync);
      window.removeEventListener('ucore-teachers-updated', handleSync);
      window.removeEventListener('ucore-students-updated', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, [schoolName]);

  const handleApproveTeacherApplication = async (appId: string, assignedData: { room: string; turma: string; shift: 'Manhã' | 'Tarde' }) => {
    const res = await approveApplicationAsync(appId, directorName);
    if (res.success && res.app) {
      const updated = res.app;
      refreshPending();
      setApprovalToast(`Candidatura de ${updated.fullName} validada e homologada com sucesso! Professor(a) inserido(a) no quadro.`);
      setTimeout(() => setApprovalToast(null), 4500);

      const newTeacher: DirectorTeacher = {
        id: updated.userId || 'prof-' + Date.now(),
        name: updated.fullName,
        schoolName: updated.schoolName || schoolName,
        schoolId: updated.schoolId,
        gradeClass: updated.gradeClass || '6ª Classe',
        room: assignedData.room,
        turma: assignedData.turma,
        directorName: directorName,
        location: `Sala ${assignedData.room} - Bloco Pedagógico`,
        subject: updated.subject || 'Língua Portuguesa',
        presenceRate: 100,
        shift: assignedData.shift,
        status: 'Ativo',
        email: updated.email,
        phone: updated.phone,
        schedule: [
          { day: 'Segunda', period: '07h30 - 09h10', subject: updated.subject || 'Língua Portuguesa', room: assignedData.room },
          { day: 'Quarta', period: '09h30 - 11h10', subject: updated.subject || 'Língua Portuguesa', room: assignedData.room },
        ],
      };

      const syncedTeacher = distributeTeacherTurmas(newTeacher, directorName);
      mergeIntoTeachersState([syncedTeacher]);
      setSchoolClasses(getOrInitializeSchoolClasses(schoolName));
      setSelectedTeacherId(syncedTeacher.id);

      if (onAddTeacherGlobal) {
        onAddTeacherGlobal({
          id: syncedTeacher.id,
          name: syncedTeacher.name,
          phone: updated.phone || syncedTeacher.phone || '+244 923 000 000',
          subject: syncedTeacher.subject,
          gradeClass: syncedTeacher.gradeClass,
          room: syncedTeacher.room,
          schoolName: syncedTeacher.schoolName || schoolName,
          schoolId: syncedTeacher.schoolId,
          status: 'Ativo',
          location: syncedTeacher.location,
          turma: syncedTeacher.turma,
          category: 'Professor Primário Efetivo',
          presenceRate: 100,
          assignedTurmas: syncedTeacher.assignedTurmas,
          registrationData: syncedTeacher.registrationData,
        });
      }
    }
  };

  const handleRejectTeacherApplication = async (appId: string, reason: string) => {
    const res = await rejectApplicationAsync(appId, reason, directorName);
    if (res.success) {
      refreshPending();
      setApprovalToast(`Candidatura docente indeferida. A notificação foi registrada.`);
      setTimeout(() => setApprovalToast(null), 4500);
    }
  };

  // Strictly isolate teachers to the active director's school (merging all 3 teacher stores canonically)
  const schoolTeachers = useMemo(() => {
    const targetSchoolName = (schoolName || '').trim();
    if (!targetSchoolName || isPlaceholderSchoolName(targetSchoolName)) {
      return [];
    }

    let allSchools: AdminSchool[] = [];
    try {
      const rawSc = localStorage.getItem('ucore_admin_schools');
      if (rawSc) {
        const parsedSc = JSON.parse(rawSc);
        if (Array.isArray(parsedSc)) allSchools = parsedSc;
      }
    } catch {}
    const targetSchoolObj: AdminSchool =
      resolveCanonicalSchool(allSchools, { schoolName: targetSchoolName }) ||
      ({ id: '', name: targetSchoolName } as AdminSchool);

    const mergedList: DirectorTeacher[] = [];
    const upsertTeacherEntry = (candidate: DirectorTeacher) => {
      if (!candidate || !candidate.name) return;
      if (String(candidate.status || 'Ativo').toLowerCase() === 'inativo') return;
      const roleProf = getSubdirectorRoleProfile(candidate);
      const effectiveCandAsg = roleProf.isNonTeaching
        ? []
        : getEffectiveTeacherAssignments(candidate);
      const firstCandAsg = effectiveCandAsg[0];
      const candAsgTs = getTeacherAssignmentTimestamp(candidate);
      const cleanCandReg = candidate.registrationData
        ? {
            ...candidate.registrationData,
            assignedTurmas: effectiveCandAsg,
            _clearAssignments: roleProf.isNonTeaching ? true : effectiveCandAsg.length === 0,
            ...(candAsgTs > 0 ? { _assignmentsUpdatedAt: candAsgTs } : {}),
          }
        : undefined;

      const formattedCandidate: DirectorTeacher = roleProf.isNonTeaching
        ? {
            ...candidate,
            status: candidate.status || 'Ativo',
            gradeClass: roleProf.areaAtuacao,
            room: roleProf.gabinete,
            turma: roleProf.turmaLabel,
            subject: roleProf.cargoLabel,
            assignedTurmas: [],
            _clearAssignments: true,
            _assignmentsUpdatedAt: candAsgTs,
            registrationData: cleanCandReg,
            schedule: [
              {
                day: 'Segunda a Sexta',
                period: '07h30 - 15h30',
                subject: roleProf.areaAtuacao,
                room: roleProf.gabinete,
              },
            ],
          }
        : {
            ...candidate,
            status: candidate.status || 'Ativo',
            gradeClass: firstCandAsg ? firstCandAsg.gradeClass : 'Sem turma atribuída',
            room: firstCandAsg ? firstCandAsg.room : 'A definir',
            turma: firstCandAsg ? firstCandAsg.turma : '---',
            shift: firstCandAsg?.shift || candidate.shift || 'Manhã',
            assignedTurmas: effectiveCandAsg,
            _clearAssignments: effectiveCandAsg.length === 0,
            _assignmentsUpdatedAt: candAsgTs,
            registrationData: cleanCandReg,
          };

      const idx = mergedList.findIndex((existing) =>
        isSameCanonicalTeacher(existing, formattedCandidate)
      );
      if (idx < 0) {
        mergedList.push(formattedCandidate);
      } else {
        const prev = mergedList[idx];
        const latestAssignments = resolveLatestAssignedTurmas(prev, formattedCandidate);
        const primaryAsg = latestAssignments.assignedTurmas[0];
        const baseMergedReg =
          formattedCandidate.registrationData || prev.registrationData
            ? {
                ...(prev.registrationData || {}),
                ...(formattedCandidate.registrationData || {}),
                assignedTurmas: roleProf.isNonTeaching ? [] : latestAssignments.assignedTurmas,
                _clearAssignments: roleProf.isNonTeaching ? true : latestAssignments._clearAssignments,
                _assignmentsUpdatedAt: latestAssignments._assignmentsUpdatedAt,
              }
            : undefined;
        mergedList[idx] = {
          ...prev,
          ...formattedCandidate,
          id: prev.id || formattedCandidate.id,
          schoolId: formattedCandidate.schoolId || prev.schoolId,
          status: formattedCandidate.status || prev.status || 'Ativo',
          gradeClass: roleProf.isNonTeaching
            ? roleProf.areaAtuacao
            : primaryAsg
              ? primaryAsg.gradeClass
              : 'Sem turma atribuída',
          room: roleProf.isNonTeaching
            ? roleProf.gabinete
            : primaryAsg
              ? primaryAsg.room
              : 'A definir',
          turma: roleProf.isNonTeaching
            ? roleProf.turmaLabel
            : primaryAsg
              ? primaryAsg.turma
              : '---',
          shift: primaryAsg?.shift || formattedCandidate.shift || prev.shift || 'Manhã',
          assignedTurmas: roleProf.isNonTeaching ? [] : latestAssignments.assignedTurmas,
          _clearAssignments: roleProf.isNonTeaching ? true : latestAssignments._clearAssignments,
          _assignmentsUpdatedAt: latestAssignments._assignmentsUpdatedAt,
          _updatedAt: Math.max(
            Number((prev as any)._updatedAt || 0),
            Number((formattedCandidate as any)._updatedAt || 0),
            latestAssignments._assignmentsUpdatedAt
          ),
          registrationData: baseMergedReg as any,
        };
      }
    };

    teachers.forEach((t) => {
      if (t && t.id) upsertTeacherEntry(t);
    });

    try {
      const detailed = getStoredTeachers();
      detailed.forEach((dt) => {
        if (!dt || !dt.id) return;
        const roleProf = getSubdirectorRoleProfile(dt);
        const effectiveAsg = roleProf.isNonTeaching ? [] : getEffectiveTeacherAssignments(dt);
        const firstAssigned = effectiveAsg[0];
        const resolvedShift: 'Manhã' | 'Tarde' | 'Integral' =
          firstAssigned?.shift ||
          dt.primaryShift ||
          (dt.turnos?.[0] === 'Tarde' ? 'Tarde' : 'Manhã');
        upsertTeacherEntry({
          id: dt.id,
          name: dt.nomeCompleto,
          schoolName: dt.nomeEscola,
          schoolId: dt.escolaId,
          gradeClass: roleProf.isNonTeaching
            ? roleProf.areaAtuacao
            : firstAssigned?.gradeClass || 'Sem turma atribuída',
          room: roleProf.isNonTeaching ? roleProf.gabinete : firstAssigned?.room || 'A definir',
          turma: roleProf.isNonTeaching ? roleProf.turmaLabel : firstAssigned?.turma || '---',
          directorName,
          location: dt.municipioEscola || 'Quêssua',
          subject: roleProf.isNonTeaching
            ? roleProf.cargoLabel
            : firstAssigned?.subject || dt.disciplinas || 'Ensino Geral',
          presenceRate: 99,
          shift: resolvedShift,
          status: dt.status || 'Ativo',
          phone: dt.telefone,
          email: dt.email,
          assignedTurmas: effectiveAsg,
          _clearAssignments: roleProf.isNonTeaching ? true : effectiveAsg.length === 0,
          _assignmentsUpdatedAt: (dt as any)._assignmentsUpdatedAt || (dt as any)._updatedAt || 0,
          _updatedAt: (dt as any)._updatedAt || (dt as any)._assignmentsUpdatedAt || 0,
          registrationData: dt,
          schedule: roleProf.isNonTeaching
            ? [
                {
                  day: 'Segunda a Sexta',
                  period: '07h30 - 15h30',
                  subject: roleProf.areaAtuacao,
                  room: roleProf.gabinete,
                },
              ]
            : [
                {
                  day: 'Segunda',
                  period: resolvedShift === 'Tarde' ? '13h00 - 17h15' : '07h30 - 12h00',
                  subject: dt.disciplinas || 'Ensino Geral',
                  room: firstAssigned?.room || 'A definir',
                },
              ],
        });
      });
    } catch {}

    return mergedList.filter((t) =>
      doesTeacherBelongToSchool(t, targetSchoolObj, allSchools.length > 0 ? allSchools : undefined)
    );
  }, [teachers, schoolName, directorName]);

  // Strictly teaching Docentes (excluding Directores, Subdirectores, Director Administrativo, Secretários)
  const teachingOnlySchoolTeachers = useMemo(
    () => schoolTeachers.filter((t) => !isSubdirectorOrNonTeachingRole(t)),
    [schoolTeachers]
  );

  // Teachers who still have zero assigned turmas (need assignment)
  const unassignedTeachingTeachers = useMemo(
    () =>
      teachingOnlySchoolTeachers.filter(
        (t) => getEffectiveTeacherAssignments(t).length === 0
      ),
    [teachingOnlySchoolTeachers]
  );

  // Filtered teachers
  const filteredTeachers = useMemo(() => {
    return schoolTeachers.filter((t) => {
      const matchesSearch =
        t.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        t.gradeClass.toLowerCase().includes(searchQuery.toLowerCase()) ||
        t.room.toLowerCase().includes(searchQuery.toLowerCase()) ||
        t.subject.toLowerCase().includes(searchQuery.toLowerCase());

      const matchesShift = filterShift === 'all' || t.shift === filterShift;
      const matchesUnassigned =
        !onlyUnassignedFilter ||
        (!isSubdirectorOrNonTeachingRole(t) &&
          getEffectiveTeacherAssignments(t).length === 0);
      return matchesSearch && matchesShift && matchesUnassigned;
    });
  }, [schoolTeachers, searchQuery, filterShift, onlyUnassignedFilter]);

  const teachingOnlyFilteredTeachers = useMemo(
    () => filteredTeachers.filter((t) => !isSubdirectorOrNonTeachingRole(t)),
    [filteredTeachers]
  );
  const nonTeachingFilteredCount = filteredTeachers.length - teachingOnlyFilteredTeachers.length;

  // Currently inspected teacher (strictly from this school, never falling back to another school's teacher)
  const currentTeacher =
    schoolTeachers.find((t) => t.id === selectedTeacherId) ||
    filteredTeachers[0] ||
    schoolTeachers[0] ||
    null;

  const handleCreateSuccess = (newTeacher: any) => {
    const effectiveAsg = getEffectiveTeacherAssignments(newTeacher);
    const primaryAsg = effectiveAsg[0];
    const nowTs = Date.now();
    const formatted: DirectorTeacher = {
      id: newTeacher.id,
      name: newTeacher.name,
      schoolName: newTeacher.schoolName || schoolName,
      schoolId: newTeacher.schoolId || newTeacher.registrationData?.escolaId,
      gradeClass: primaryAsg ? primaryAsg.gradeClass : 'Sem turma atribuída',
      room: primaryAsg ? primaryAsg.room : 'A definir',
      turma: primaryAsg ? primaryAsg.turma : '---',
      directorName: newTeacher.directorName || directorName,
      location: newTeacher.location || 'Pavilhão 1 - Bloco B',
      subject: newTeacher.subject,
      presenceRate: 100,
      shift: newTeacher.shift || (newTeacher.period === 'Tarde' ? 'Tarde' : 'Manhã'),
      status: 'Ativo',
      phone: newTeacher.phone,
      email: newTeacher.email || newTeacher.registrationData?.email,
      assignedTurmas: effectiveAsg,
      _clearAssignments: effectiveAsg.length === 0,
      _assignmentsUpdatedAt: nowTs,
      _updatedAt: nowTs,
      registrationData: newTeacher.registrationData,
      schedule: [
        {
          day: 'Segunda',
          period: '07h30 - 09h10',
          subject: newTeacher.subject,
          room: primaryAsg ? primaryAsg.room : 'A definir',
        },
        {
          day: 'Quarta',
          period: '09h30 - 11h10',
          subject: newTeacher.subject,
          room: primaryAsg ? primaryAsg.room : 'A definir',
        },
      ],
    };
    const syncedTeacher = distributeTeacherTurmas(formatted, directorName);
    mergeIntoTeachersState([syncedTeacher]);
    setSchoolClasses(getOrInitializeSchoolClasses(schoolName));
    setSelectedTeacherId(syncedTeacher.id);

    if (onAddTeacherGlobal) {
      const adminFormatted: AdminTeacher = {
        id: syncedTeacher.id,
        name: syncedTeacher.name,
        phone: syncedTeacher.phone || '+244 923 000 000',
        subject: syncedTeacher.subject,
        gradeClass: syncedTeacher.gradeClass,
        room: syncedTeacher.room,
        schoolName: syncedTeacher.schoolName || schoolName,
        schoolId: syncedTeacher.schoolId,
        status: 'Ativo',
        location: syncedTeacher.location || 'Pavilhão 1 - Bloco B',
        turma: syncedTeacher.turma,
        category: syncedTeacher.registrationData?.funcaoCategoria || 'Professor Primário Efetivo',
        presenceRate: 100,
        assignedTurmas: syncedTeacher.assignedTurmas,
        _clearAssignments: syncedTeacher._clearAssignments,
        _assignmentsUpdatedAt: syncedTeacher._assignmentsUpdatedAt,
        _updatedAt: syncedTeacher._updatedAt,
        registrationData: syncedTeacher.registrationData,
      };
      onAddTeacherGlobal(adminFormatted);
    }
  };

  // Director Teacher Editing Handlers
  const handleOpenEditModal = (
    teacher: DirectorTeacher,
    initialTab: 'alocacao' | 'horario' | 'dossie' = 'alocacao'
  ) => {
    setTeacherToEdit(teacher);
    setEditModalInitialTab(initialTab);
    setIsEditModalOpen(true);
  };

  const handleOpenFullDossier = (teacher: DirectorTeacher) => {
    const regData = getRegistrationDataFromDirectorTeacher(teacher, schoolName, directorName);
    setDossierToEdit(regData);
    setIsFullDossierModalOpen(true);
  };

  const mergeIntoTeachersState = (updatedRecords: DirectorTeacher[]) => {
    const merged: DirectorTeacher[] = [...teachers];
    updatedRecords.forEach((t) => {
      if (!t || (!t.id && !t.name)) return;
      const idx = merged.findIndex((ex) => isSameCanonicalTeacher(ex, t));
      if (idx >= 0) {
        merged[idx] = { ...merged[idx], ...t };
      } else {
        merged.unshift(t);
      }
    });
    persistTeachers(merged);
  };

  const handleSaveEditedTeacher = (updatedTeacher: DirectorTeacher) => {
    const teacherWithSchool: DirectorTeacher = {
      ...updatedTeacher,
      schoolName: updatedTeacher.schoolName || schoolName,
    };
    const syncedTeacher = distributeTeacherTurmas(teacherWithSchool, directorName);
    // Reload latest director teachers list so any uniqueness eviction is reflected locally too
    try {
      const rawLatest = localStorage.getItem('ucore_director_teachers_v1');
      const latestParsed: DirectorTeacher[] = rawLatest ? JSON.parse(rawLatest) : [];
      if (Array.isArray(latestParsed) && latestParsed.length > 0) {
        persistTeachers(latestParsed);
      } else {
        mergeIntoTeachersState([syncedTeacher]);
      }
    } catch {
      mergeIntoTeachersState([syncedTeacher]);
    }
    setSchoolClasses(getOrInitializeSchoolClasses(schoolName));
    setSelectedTeacherId(syncedTeacher.id);

    if (onAddTeacherGlobal) {
      onAddTeacherGlobal({
        id: syncedTeacher.id,
        name: syncedTeacher.name,
        phone: syncedTeacher.phone || '+244 923 000 000',
        subject: syncedTeacher.subject,
        gradeClass: syncedTeacher.gradeClass,
        room: syncedTeacher.room,
        schoolName: syncedTeacher.schoolName || schoolName,
        schoolId: syncedTeacher.schoolId,
        location: syncedTeacher.location || 'Pavilhão 1 - Bloco B',
        turma: syncedTeacher.turma,
        category: syncedTeacher.registrationData?.funcaoCategoria || 'Professor Primário Efetivo',
        presenceRate: syncedTeacher.presenceRate,
        assignedTurmas: syncedTeacher.assignedTurmas,
        _clearAssignments: syncedTeacher._clearAssignments,
        _assignmentsUpdatedAt: syncedTeacher._assignmentsUpdatedAt,
        _updatedAt: syncedTeacher._updatedAt,
        registrationData: syncedTeacher.registrationData,
      });
    }

    const turmasCount = syncedTeacher.assignedTurmas?.length || 0;
    setEditToast(
      turmasCount === 0
        ? `Atribuição atualizada: "${syncedTeacher.name}" ficou sem turma atribuída e a alteração foi sincronizada imediatamente.`
        : `Turmas e alocação do(a) Professor(a) "${syncedTeacher.name}" (${turmasCount} ${
            turmasCount === 1 ? 'turma sob responsabilidade' : 'turmas sob responsabilidade'
          }) atualizadas com sucesso pela Direção!`
    );
    setTimeout(() => setEditToast(null), 4500);
  };

  const handleAssignTeacherToTurmaDirect = (params: {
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
      setEditToast(
        `Ação não permitida: "${chosenTeacher.name}" exerce cargo de Subdirector(a) de Escola e não pode receber atribuição de turma.`
      );
      setTimeout(() => setEditToast(null), 4500);
      return;
    }

    // Track previous assignments snapshot to notify global store about ALL modified teachers (evicted + assigned)
    const prevSnapshot = new Map<string, string>();
    schoolTeachers.forEach((t) => {
      prevSnapshot.set(
        t.id,
        JSON.stringify(getEffectiveTeacherAssignments(t).map((a) => `${a.gradeClass}|${a.turma}`))
      );
    });

    const nextSchoolTeachers = assignResponsibleTeacherToClassTurma({
      gradeClass: params.gradeClass,
      turma: params.turma,
      room: params.room,
      shift: params.shift,
      subject: chosenTeacher?.subject || 'Regente (Todas as Disciplinas)',
      newTeacherId: params.newTeacherId || '',
      allSchoolTeachers: schoolTeachers,
      authorName: directorName,
    });

    mergeIntoTeachersState(nextSchoolTeachers);
    setSchoolClasses(getOrInitializeSchoolClasses(schoolName));

    if (onAddTeacherGlobal) {
      nextSchoolTeachers.forEach((updatedT) => {
        const afterSig = JSON.stringify(
          getEffectiveTeacherAssignments(updatedT).map((a) => `${a.gradeClass}|${a.turma}`)
        );
        if (prevSnapshot.get(updatedT.id) !== afterSig || updatedT.id === params.newTeacherId) {
          onAddTeacherGlobal({
            id: updatedT.id,
            name: updatedT.name,
            phone: updatedT.phone || '+244 923 000 000',
            subject: updatedT.subject,
            gradeClass: updatedT.gradeClass,
            room: updatedT.room,
            schoolName: updatedT.schoolName || schoolName,
            schoolId: updatedT.schoolId,
            location: updatedT.location || 'Pavilhão 1 - Bloco B',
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

    setEditToast(
      isUnassigning
        ? `Turma ${params.gradeClass} (${params.turma}) desvinculada — agora está disponível para atribuição.`
        : `Turma redefinida: ${params.gradeClass} (${params.turma}) atribuída exclusivamente ao(à) Prof. ${chosenTeacher!.name}!`
    );
    setTimeout(() => setEditToast(null), 4500);
  };

  const handleFullDossierSuccess = (savedData: TeacherRegistrationData) => {
    const updatedList = teachers.map((t) => {
      if (t.id === savedData.id || t.name.toLowerCase() === savedData.nomeCompleto.toLowerCase()) {
        return {
          ...t,
          name: savedData.nomeCompleto,
          phone: savedData.telefone,
          email: savedData.email,
          gradeClass: savedData.niveisLecciona[0]?.nome || t.gradeClass,
          subject: savedData.disciplinas || t.subject,
          registrationData: savedData,
        };
      }
      return t;
    });
    persistTeachers(updatedList);
    setEditToast(`Dossiê ministerial de "${savedData.nomeCompleto}" atualizado com sucesso!`);
    setTimeout(() => setEditToast(null), 4000);
  };


  return (
    <div id="director-teachers-page" className="w-full min-h-screen bg-[#f7f3f3]">
      {/* Hero: "Meus Professores" matching 11.png */}
      <Hero
        onOpenGetStarted={onOpenGetStarted}
        isLoggedIn={isLoggedIn}
        customTitle="Meus Professores"
        customSubtitle=""
      />

      {/* Main Content Area */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6">
        {/* Notificação Toast de Homologação */}
        {approvalToast && (
          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center justify-between shadow-xs animate-in fade-in">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <p className="text-sm font-semibold text-emerald-900">{approvalToast}</p>
            </div>
            <button
              onClick={() => setApprovalToast(null)}
              className="text-emerald-700 hover:text-emerald-900 text-xs font-bold px-2 py-1"
            >
              Fechar
            </button>
          </div>
        )}

        {/* Notificação Toast de Edição de Docente */}
        {editToast && (
          <div className="p-4 bg-blue-50 border border-blue-200 rounded-2xl flex items-center justify-between shadow-xs animate-in fade-in">
            <div className="flex items-center gap-3">
              <CheckCircle className="w-5 h-5 text-blue-600 shrink-0" />
              <p className="text-sm font-semibold text-blue-950">{editToast}</p>
            </div>
            <button
              onClick={() => setEditToast(null)}
              className="text-blue-700 hover:text-blue-900 text-xs font-bold px-2 py-1"
            >
              Fechar
            </button>
          </div>
        )}

        {/* Tab Switcher: Quadro Docente vs Distribuição de Turmas vs Candidaturas Pendentes */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
          <button
            id="tab-quadro-docente"
            onClick={() => setActiveTab('quadro')}
            className={`px-4 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'quadro'
                ? 'bg-[#002133] text-white shadow-xs'
                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Quadro Docente Ativo</span>
            <span className="ml-1 text-[10px] px-2 py-0.5 rounded-full bg-white/20 text-white font-semibold">
              {teachingOnlyFilteredTeachers.length} Docentes
            </span>
          </button>

          <button
            id="tab-distribuicao-turmas"
            onClick={() => setActiveTab('distribuicao')}
            className={`px-4 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'distribuicao'
                ? 'bg-[#f75142] text-white shadow-xs'
                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            <span>Distribuir & Redefinir Turmas</span>
            <span
              className={`ml-1 text-[10px] px-2 py-0.5 rounded-full font-bold ${
                activeTab === 'distribuicao'
                  ? 'bg-white text-[#f75142]'
                  : 'bg-rose-50 text-[#f75142]'
              }`}
            >
              Direção
            </span>
          </button>

          <button
            id="tab-candidaturas-docentes"
            onClick={() => setActiveTab('candidaturas')}
            className={`px-4 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'candidaturas'
                ? 'bg-[#f75142] text-white shadow-xs'
                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <Clock className="w-4 h-4" />
            <span>Candidaturas Docentes Pendentes</span>
            {pendingApplications.length > 0 && (
              <span className="ml-1 text-[10px] px-2 py-0.5 rounded-md bg-white text-[#f75142] font-black tabular-nums">
                {pendingApplications.length}
              </span>
            )}
          </button>

          <div className="sm:ml-auto flex flex-wrap items-center gap-2">
            {onOpenExcelExport && (
              <button
                id="btn-director-teachers-export-sige"
                type="button"
                onClick={onOpenExcelExport}
                className="px-4 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center gap-2 bg-[#0b3d5c] hover:bg-[#072a40] text-white shadow-xs"
                title="Exportar Relatório Estatístico SIGE 2026/2027 desta Escola (.xlsx)"
              >
                <FileSpreadsheet className="w-4 h-4 text-cyan-200" />
                <span>Exportar Dados Excel (SIGE)</span>
              </button>
            )}

            {onNavigateToApprovals && (
              <button
                id="btn-goto-full-approvals"
                onClick={onNavigateToApprovals}
                className="px-4 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer flex items-center gap-2 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white shadow-xs"
              >
                <ShieldCheck className="w-4 h-4 text-amber-200" />
                <span>Central de Inscrições da Escola</span>
              </button>
            )}
          </div>
        </div>

        {/* SEÇÃO DE DISTRIBUIÇÃO E REDEFINIÇÃO DE TURMAS DOS PROFESSORES */}
        {activeTab === 'distribuicao' && (
          <div className="space-y-6 animate-in fade-in">
            {/* Banner Explicativo e Filtro de Classes */}
            <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-md bg-rose-50 text-[#f75142] border border-rose-200 mb-2">
                    Competência da Direção Geral & Subdireção Pedagógica
                  </span>
                  <h3 className="text-base sm:text-lg font-black text-slate-900">
                    Distribuição e Redefinição de Turmas por Professor
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Defina ou altere qual professor é responsável por cada turma da escola, ou atribua múltiplas turmas a um mesmo docente.
                  </p>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold text-slate-500">Filtrar Classe:</span>
                  <select
                    value={selectedDistClass}
                    onChange={(e) => setSelectedDistClass(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-800"
                  >
                    <option value="Todas">Todas as Classes ({schoolClasses.length})</option>
                    {schoolClasses.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Quadro Rápido por Professor (Sem turma aparecem primeiro para facilitar) */}
              <div className="pt-3 border-t border-slate-100">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h4 className="text-xs font-black uppercase tracking-wider text-slate-700">
                    Professores da Escola (<span className="tabular-nums">{teachingOnlySchoolTeachers.length}</span>)
                    {unassignedTeachingTeachers.length > 0 && (
                      <span className="ml-2 font-bold normal-case text-amber-700">
                        — {unassignedTeachingTeachers.length} ainda sem turma
                      </span>
                    )}
                  </h4>
                  {unassignedTeachingTeachers.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleOpenEditModal(unassignedTeachingTeachers[0], 'alocacao')}
                      className="min-h-[38px] px-3.5 py-2 rounded-xl bg-[#f75142] hover:bg-[#e04436] text-white text-xs font-bold transition-colors cursor-pointer"
                    >
                      Dar turma ao próximo professor
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {[...teachingOnlySchoolTeachers]
                    .sort((a, b) => {
                      const aCount = getEffectiveTeacherAssignments(a).length;
                      const bCount = getEffectiveTeacherAssignments(b).length;
                      if (aCount === 0 && bCount > 0) return -1;
                      if (aCount > 0 && bCount === 0) return 1;
                      return a.name.localeCompare(b.name);
                    })
                    .map((t) => {
                    const isSubdirector = isSubdirectorOrNonTeachingRole(t);
                    const turmasList = isSubdirector ? [] : getEffectiveTeacherAssignments(t);
                    return (
                      <div
                        key={t.id}
                        className={`p-4 rounded-xl border transition-all flex flex-col justify-between gap-3 ${
                          turmasList.length === 0
                            ? 'border-amber-200 bg-amber-50/40'
                            : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2 mb-2">
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-lg bg-[#002133] text-white font-bold text-xs flex items-center justify-center shrink-0">
                                {t.name.charAt(0).toUpperCase()}
                              </div>
                              <div>
                                <h5 className="text-xs font-bold text-slate-900 leading-snug">
                                  {t.name}
                                </h5>
                                <p className="text-[11px] text-slate-500">
                                  {t.subject} • Turno {t.shift}
                                </p>
                              </div>
                            </div>
                            <span
                              className={`text-[10px] font-black px-2 py-0.5 rounded-md tabular-nums ${
                                isSubdirector
                                  ? 'bg-indigo-100 text-indigo-900'
                                  : turmasList.length === 0
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              }`}
                            >
                              {isSubdirector
                                ? 'Subdirecção'
                                : turmasList.length === 0
                                  ? 'Sem turma'
                                  : `${turmasList.length} ${turmasList.length === 1 ? 'Turma' : 'Turmas'}`}
                            </span>
                          </div>

                          {isSubdirector ? (
                            <div className="mt-2 px-2.5 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-[11px] font-semibold text-indigo-900">
                              Cargo Diretivo — Sem atribuição de turma
                            </div>
                          ) : turmasList.length === 0 ? (
                            <div className="mt-2 px-2.5 py-1.5 rounded-lg bg-white border border-amber-200 text-[11px] font-medium text-amber-900">
                              Ainda não tem turma. Clique em <strong>Dar Turma</strong> abaixo.
                            </div>
                          ) : (
                            <div className="flex flex-wrap gap-1.5 mt-2">
                              {turmasList.map((asg, i) => (
                                <span
                                  key={asg.id || i}
                                  className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg border ${
                                    i === 0
                                      ? 'bg-[#fef2f1] text-[#f75142] border-[#fee4e2]'
                                      : 'bg-slate-50 text-slate-700 border-slate-200'
                                  }`}
                                >
                                  <span>
                                    {asg.gradeClass} • {asg.turma}
                                  </span>
                                  <span className="text-slate-400">({asg.room})</span>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          {isSubdirector ? (
                            <span className="flex-1 min-h-[40px] py-2 px-3 rounded-lg bg-slate-200/80 text-slate-600 text-xs font-bold flex items-center justify-center gap-1.5 cursor-not-allowed">
                              <ShieldCheck className="w-3.5 h-3.5 text-slate-500" />
                              <span>Cargo Diretivo</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleOpenEditModal(t, 'alocacao')}
                              className={`flex-1 min-h-[40px] py-2 px-3 rounded-lg text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                                turmasList.length === 0
                                  ? 'bg-[#f75142] hover:bg-[#e04436]'
                                  : 'bg-[#002133] hover:bg-black'
                              }`}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>{turmasList.length === 0 ? 'Dar Turma' : 'Mudar Turma'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setTeacherToDelete(t)}
                            className="min-h-[40px] min-w-[40px] p-2 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 flex items-center justify-center transition-colors cursor-pointer"
                            title="Apagar Professor do Quadro"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Matriz de Turmas por Classe para Redefinição Direta pelo Diretor */}
            <div className="space-y-4">
              {schoolClasses
                .filter((cls) => selectedDistClass === 'Todas' || cls.name === selectedDistClass)
                .map((cls) => {
                  const turmasDetails =
                    cls.turmasDetails && cls.turmasDetails.length > 0
                      ? cls.turmasDetails
                      : (cls.turmas || ['Turma A', 'Turma B']).map((tName, idx) => ({
                          name: tName,
                          studentCount: Math.round((cls.studentCount || 40) / 2),
                          maxCapacity: 45,
                          shift: idx % 2 === 0 ? 'Manhã' : 'Tarde',
                          room: cls.room || `Sala 0${idx + 1}`,
                        }));

                  return (
                    <div
                      key={cls.id}
                      className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                        <div className="flex items-center gap-2.5">
                          <span className="px-3 py-1 rounded-lg bg-[#002133] text-white text-xs font-black">
                            {cls.name}
                          </span>
                          <span className="text-xs font-semibold text-slate-500">
                            {turmasDetails.length} {turmasDetails.length === 1 ? 'Turma ativa' : 'Turmas ativas'} • Período: {cls.period}
                          </span>
                        </div>
                        <span className="text-[11px] font-semibold text-slate-400">
                          Selecione abaixo o professor responsável por cada turma
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                        {turmasDetails.map((td) => {
                          const targetClsNorm = normalizeClasseName(cls.name);
                          const targetTurmaNorm = normalizeTurmaName(td.name);
                          const responsibleTeacher =
                            schoolTeachers.find((t) => {
                              if (isSubdirectorOrNonTeachingRole(t)) return false;
                              return getEffectiveTeacherAssignments(t).some(
                                (a) =>
                                  normalizeClasseName(a.gradeClass) === targetClsNorm &&
                                  normalizeTurmaName(a.turma) === targetTurmaNorm
                              );
                            }) ||
                            (td.responsibleTeacherId
                              ? schoolTeachers.find(
                                  (t) =>
                                    !isSubdirectorOrNonTeachingRole(t) &&
                                    t.id === td.responsibleTeacherId &&
                                    getEffectiveTeacherAssignments(t).some(
                                      (a) =>
                                        normalizeClasseName(a.gradeClass) === targetClsNorm &&
                                        normalizeTurmaName(a.turma) === targetTurmaNorm
                                    )
                                )
                              : undefined);

                          const shiftVal = (
                            td.shift === 'Tarde' ? 'Tarde' : 'Manhã'
                          ) as 'Manhã' | 'Tarde';

                          return (
                            <div
                              key={td.name}
                              className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col justify-between gap-3"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <div className="flex items-center gap-2">
                                    <span className="text-sm font-black text-slate-900">
                                      {cls.name} — {td.name}
                                    </span>
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-600">
                                      {td.room || cls.room} • {shiftVal}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-slate-500 mt-1">
                                    Professor Responsável Atual:{' '}
                                    {responsibleTeacher ? (
                                      <strong className="text-emerald-700">
                                        {responsibleTeacher.name} ({responsibleTeacher.subject})
                                      </strong>
                                    ) : (
                                      <strong className="text-amber-700">
                                        Sem professor regente designado
                                      </strong>
                                    )}
                                  </p>
                                </div>

                                {responsibleTeacher && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditModal(responsibleTeacher, 'alocacao')}
                                    className="text-[10px] font-bold text-[#f75142] hover:underline cursor-pointer shrink-0"
                                  >
                                    Ver Turmas
                                  </button>
                                )}
                              </div>

                              <div className="pt-2.5 border-t border-slate-200/70 space-y-1.5">
                                <label className="block text-[11px] font-bold text-slate-700">
                                  Escolher professor desta turma:
                                </label>
                                <select
                                  value={responsibleTeacher?.id || ''}
                                  onChange={(e) =>
                                    handleAssignTeacherToTurmaDirect({
                                      gradeClass: cls.name,
                                      turma: td.name,
                                      room: td.room || cls.room || 'Sala 01',
                                      shift: shiftVal,
                                      newTeacherId: e.target.value,
                                    })
                                  }
                                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs font-bold text-slate-900 focus:border-[#f75142] focus:ring-2 focus:ring-[#f75142]/20 outline-none cursor-pointer"
                                >
                                  <option value="">-- Deixar sem professor --</option>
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
                                          ? 'Disponível — sem turma'
                                          : `Já tem: ${tAsg.map((a) => `${a.gradeClass} ${a.turma}`).join(', ')}`;
                                      return (
                                        <option key={t.id} value={t.id}>
                                          {t.name} ({statusLabel})
                                        </option>
                                      );
                                    })}
                                </select>
                                <p className="text-[11px] text-slate-500">
                                  Basta escolher o nome na lista — grava automaticamente.
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        )}

        {/* 1. SEÇÃO DE CANDIDATURAS DOCENTES PENDENTES */}
        {activeTab === 'candidaturas' && (
          <div className="space-y-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Candidaturas de Professores Aguardando Validação da Direção
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Como Diretor(a), compete-lhe homologar os docentes da sua escola ({schoolName}) e alocar turma e sala.
                  </p>
                </div>
                <button
                  onClick={refreshPending}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Atualizar
                </button>
              </div>

              {pendingApplications.length === 0 ? (
                <div className="p-8 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200">
                  <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-2" />
                  <p className="text-sm font-bold text-slate-800">Homologações Centralizadas na DME</p>
                  <p className="text-xs text-slate-500 mt-1">
                    Todas as novas inscrições de professores e funcionários são encaminhadas diretamente para homologação central na Direcção Municipal da Educação ({OFFICIAL_DME_ADMIN_EMAIL}).
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {pendingApplications.map((app) => (
                    <div
                      key={app.id}
                      className="p-4 rounded-xl border border-amber-200/80 bg-gradient-to-br from-amber-50/40 via-white to-white hover:shadow-md transition-all flex flex-col justify-between gap-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-full bg-[#f75142] text-white flex items-center justify-center font-bold text-sm">
                            {app.fullName.charAt(0).toUpperCase()}
                          </div>
                          <div>
                            <h4 className="text-sm font-bold text-slate-900">{app.fullName}</h4>
                            <p className="text-xs text-slate-500">{app.email}</p>
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                          <Clock className="w-3 h-3" />
                          Aguardando Diretor
                        </span>
                      </div>

                      <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200/70 text-xs space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-slate-500">Disciplina / Cadeira:</span>
                          <span className="font-bold text-slate-800">{app.subject || 'Língua Portuguesa'}</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-500">Nível / Grau:</span>
                          <span className="font-semibold text-slate-700">{app.gradeClass || '6ª Classe'}</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-500">Bilhete de Identidade (BI):</span>
                          <span className="font-mono text-slate-800">{app.biNumber || '008892144LA012'}</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-500">Telemóvel:</span>
                          <span className="text-slate-700">{app.phone}</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-500">Data de Submissão:</span>
                          <span className="text-slate-600">{app.createdAt}</span>
                        </div>
                      </div>

                      {app.isPreRegistered && (
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                          <Sparkles className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span>Identificado nos Registros Prévios da Escola</span>
                        </div>
                      )}

                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-500">
                          Unidade: {app.schoolName}
                        </span>
                        <button
                          id={`btn-validar-docente-${app.id}`}
                          onClick={() => setSelectedApplication(app)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-all shadow-xs cursor-pointer"
                        >
                          <UserCheck className="w-4 h-4" />
                          <span>Validar Candidatura</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 2. SEÇÃO DE QUADRO DOCENTE EFETIVO */}
        {activeTab === 'quadro' && (
          <>
        {/* Guia Rápido para Professores Sem Turma (Fácil para qualquer utilizador) */}
        {unassignedTeachingTeachers.length > 0 && (
          <div className="mb-5 p-4 sm:p-5 rounded-2xl border border-amber-200 bg-amber-50/70 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-sm font-bold text-slate-900 tabular-nums">
                Faltam atribuir turmas a {unassignedTeachingTeachers.length}{' '}
                {unassignedTeachingTeachers.length === 1 ? 'professor' : 'professores'}
              </p>
              <p className="text-xs text-slate-600">
                Clique no botão vermelho para escolher a classe e a turma em 3 passos simples, sem precisar digitar nada.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleOpenEditModal(unassignedTeachingTeachers[0], 'alocacao')}
                className="min-h-[42px] px-4 py-2.5 rounded-xl bg-[#f75142] hover:bg-[#e04436] text-white text-xs font-bold transition-colors cursor-pointer"
              >
                Atribuir ao próximo professor
              </button>
              <button
                type="button"
                onClick={() => {
                  setOnlyUnassignedFilter((prev) => {
                    const next = !prev;
                    if (next) setViewMode('table');
                    return next;
                  });
                }}
                className={`min-h-[42px] px-4 py-2.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                  onlyUnassignedFilter
                    ? 'bg-[#002133] text-white border-[#002133]'
                    : 'bg-white text-slate-800 border-amber-300 hover:bg-amber-100/60'
                }`}
              >
                {onlyUnassignedFilter ? 'Mostrar todos' : 'Ver só sem turma'}
              </button>
            </div>
          </div>
        )}

        {/* Filter Bar matching 11.png: Filtro: Professores v, Search, Cadastrar button */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4 mb-8 bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-2xs">
          {/* Left: Filtro Dropdown */}
          <div className="relative">
            <button
              onClick={() => setFilterDropdownOpen((prev) => !prev)}
              className="inline-flex items-center gap-2 bg-slate-100 hover:bg-slate-200 text-slate-800 px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-colors cursor-pointer"
            >
              <Filter className="w-3.5 h-3.5 text-[#f75142]" />
              <span>
                Filtro: {filterShift === 'all' ? 'Professores' : `Turno ${filterShift}`}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
            </button>

            {filterDropdownOpen && (
              <div className="absolute top-full left-0 mt-2 w-52 bg-white rounded-xl shadow-xl border border-slate-200 py-2 z-30 animate-in fade-in">
                <button
                  onClick={() => {
                    setFilterShift('all');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-slate-50 text-slate-700"
                >
                  Todos os Professores
                </button>
                <button
                  onClick={() => {
                    setFilterShift('Manhã');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-slate-50 text-slate-700"
                >
                  Turno Manhã
                </button>
                <button
                  onClick={() => {
                    setFilterShift('Tarde');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-slate-50 text-slate-700"
                >
                  Turno Tarde
                </button>
              </div>
            )}
          </div>

          {/* Middle: Search input */}
          <div className="flex-1 max-w-lg relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Pesquisar por nome, classe, sala ou disciplina..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2.5 rounded-xl border border-slate-200 focus:border-[#f75142] focus:ring-2 focus:ring-[#f75142]/20 outline-none text-xs text-slate-800 placeholder:text-slate-400 transition-all bg-white"
            />
          </div>

          {/* Right: Actions */}
          <div className="flex items-center gap-2.5">
            {/* View Mode Toggle */}
            <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200">
              <button
                type="button"
                id="btn-view-cards"
                onClick={() => setViewMode('cards')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  viewMode === 'cards'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
                title="Visualização Detalhada do Docente"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Detalhes</span>
              </button>
              <button
                type="button"
                id="btn-view-table"
                onClick={() => setViewMode('table')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  viewMode === 'table'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
                title="Tabela do Quadro Completo"
              >
                <List className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Quadro Completo</span>
              </button>
            </div>

            <button
              id="btn-cadastrar-professor"
              onClick={() => setIsModalOpen(true)}
              className="bg-[#f75142] hover:bg-[#e04436] text-white font-black text-xs uppercase tracking-wider px-5 py-2.5 rounded-xl transition-all duration-200 cursor-pointer shadow-sm hover:shadow active:scale-95 flex items-center justify-center gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>Cadastrar</span>
            </button>
          </div>
        </div>

        {/* MODO 1: TABELA DO QUADRO COMPLETO */}
        {viewMode === 'table' ? (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50">
              <div>
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-900">
                  Quadro Docente da Escola ({teachingOnlyFilteredTeachers.length} {teachingOnlyFilteredTeachers.length === 1 ? 'Professor Docente' : 'Professores Docentes'}
                  {nonTeachingFilteredCount > 0 ? ` • ${nonTeachingFilteredCount} ${nonTeachingFilteredCount === 1 ? 'Subdirector/Cargo Não-Docente' : 'Subdirectores/Cargos Não-Docentes'}` : ''})
                </h3>
                <p className="text-xs text-slate-500">
                  Directores, Subdirectores e Directores Administrativos não contam como docentes nem recebem turmas
                </p>
              </div>
              <span className="text-[11px] font-semibold text-slate-500 bg-white px-3 py-1 rounded-full border border-slate-200">
                {schoolName}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-400">
                    <th className="py-3 px-4">Professor(a)</th>
                    <th className="py-3 px-4">Disciplina</th>
                    <th className="py-3 px-4">Classe & Turma</th>
                    <th className="py-3 px-4">Sala & Local</th>
                    <th className="py-3 px-4">Turno</th>
                    <th className="py-3 px-4">Assiduidade</th>
                    <th className="py-3 px-4 text-right">Ações da Direção</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTeachers.map((teacher) => {
                    const roleProf = getSubdirectorRoleProfile(teacher);
                    const rowAssignments = roleProf.isNonTeaching
                      ? []
                      : getEffectiveTeacherAssignments(teacher);
                    const hasNoTurma = !roleProf.isNonTeaching && rowAssignments.length === 0;
                    return (
                    <tr key={teacher.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-[#002133] text-white flex items-center justify-center font-bold text-xs shrink-0">
                            {teacher.name.charAt(0).toUpperCase()}
                          </div>
                          <div>
                            <span className="font-bold text-slate-900 block">{teacher.name}</span>
                            <span className="text-[11px] text-slate-400">{teacher.phone || '+244 923 000 000'}</span>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-slate-800">
                        {roleProf.isNonTeaching ? roleProf.cargoLabel : teacher.subject}
                      </td>
                      <td className="py-3.5 px-4">
                        {roleProf.isNonTeaching ? (
                          <div>
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-200">
                              Sem Turma (Cargo Diretivo)
                            </span>
                            <span className="text-[11px] text-slate-500 block mt-0.5">{roleProf.areaAtuacao}</span>
                          </div>
                        ) : hasNoTurma ? (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-md text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                            Sem turma ainda
                          </span>
                        ) : (
                          <>
                            <span className="font-bold text-slate-900 block">{rowAssignments[0].gradeClass}</span>
                            <span className="text-[11px] text-slate-500">{rowAssignments[0].turma}</span>
                            {rowAssignments.length > 1 && (
                              <div className="flex flex-wrap gap-1 mt-1">
                                {rowAssignments.slice(1).map((asg, idx) => (
                                  <span
                                    key={asg.id || idx}
                                    className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200"
                                  >
                                    +{asg.gradeClass} ({asg.turma})
                                  </span>
                                ))}
                              </div>
                            )}
                          </>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="font-semibold text-slate-800 block">
                          {roleProf.isNonTeaching ? roleProf.gabinete : teacher.room}
                        </span>
                        <span className="text-[11px] text-slate-400">{teacher.location}</span>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className={`inline-flex px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                          teacher.shift === 'Manhã'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-indigo-50 text-indigo-800 border-indigo-200'
                        }`}>
                          {teacher.shift}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1.5 font-bold text-emerald-700 tabular-nums">
                          <CheckCircle className="w-3.5 h-3.5" />
                          <span>{teacher.presenceRate || 98.5}%</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTeacherId(teacher.id);
                              setViewMode('cards');
                            }}
                            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                            title="Ver Ficha Detalhada"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {roleProf.isNonTeaching ? (
                            <span
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-black uppercase tracking-wider"
                              title="Subdirectores e Secretários não leccionam turmas"
                            >
                              <ShieldCheck className="w-3 h-3" />
                              <span>Cargo Diretivo</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleOpenEditModal(teacher, 'alocacao')}
                              className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg text-white text-xs font-bold transition-colors cursor-pointer ${
                                hasNoTurma
                                  ? 'bg-[#f75142] hover:bg-[#e04436]'
                                  : 'bg-[#002133] hover:bg-black'
                              }`}
                              title="Escolher ou alterar a turma deste professor"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>{hasNoTurma ? 'Dar Turma' : 'Mudar Turma'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenFullDossier(teacher)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-bold transition-all cursor-pointer"
                            title="Dossiê de 8 Etapas (SIGE)"
                          >
                            <GraduationCap className="w-3 h-3" />
                            <span className="hidden sm:inline">Dossiê</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setTeacherToDelete(teacher)}
                            className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg border border-transparent hover:border-rose-200 transition-colors cursor-pointer"
                            title="Apagar do Quadro"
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
        ) : !currentTeacher ? (
          /* MODO 2: VISUALIZAÇÃO DETALHADA COM CHIPS E SEÇÃO DO DOCENTE SELECIONADO */
          <div className="bg-white rounded-2xl border border-slate-200/80 p-10 text-center shadow-xs">
            <Users className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-bold text-slate-700">Nenhum professor cadastrado no sistema</p>
            <p className="text-xs text-slate-400 mt-1">
              Clique em &quot;Cadastrar&quot; acima para adicionar o primeiro docente ao quadro.
            </p>
          </div>
        ) : (
          <>
        {/* Quick Teacher Selector Chips */}
        <div className="mb-6 flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
          <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 shrink-0">
            Selecionar Docente:
          </span>
          {filteredTeachers.map((t) => (
            <button
              key={t.id}
              onClick={() => setSelectedTeacherId(t.id)}
              className={`text-xs px-3.5 py-1.5 rounded-full font-bold transition-all whitespace-nowrap cursor-pointer ${
                currentTeacher?.id === t.id
                  ? 'bg-[#f75142] text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {t.name}
            </button>
          ))}
        </div>

        {/* Informações do Docente - Sem cards pesados, mantendo organização e máxima legibilidade */}
        {(() => {
          const currentRoleProfile = getSubdirectorRoleProfile(currentTeacher);
          const isCurrentSubdirector = currentRoleProfile.isNonTeaching;
          return (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 mb-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-5 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold border ${
                isCurrentSubdirector
                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                  : 'bg-[#fef2f1] text-[#f75142] border-[#fee4e2]'
              }`}>
                <UserCheck className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-900">
                  {isCurrentSubdirector
                    ? `Dados do ${currentRoleProfile.cargoLabel}`
                    : 'Dados do Docente Selecionado'}
                </h3>
                <p className="text-[11px] text-slate-400">
                  {isCurrentSubdirector
                    ? 'Cargo de Direcção e Coordenação Escolar (Sem Regência de Turma)'
                    : 'Informações cadastrais e alocação pedagógica'}
                </p>
              </div>
            </div>

            {/* Ações da Direção para o Professor / Subdirector Selecionado */}
            <div className="flex items-center gap-2 flex-wrap">
              {isCurrentSubdirector ? (
                <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                  {currentRoleProfile.cargoLabel} (Sem Turmas)
                </span>
              ) : (
                <>
                  <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                    Docente Regular
                  </span>
                  <button
                    id="btn-editar-docente-selecionado"
                    type="button"
                    onClick={() => currentTeacher && handleOpenEditModal(currentTeacher, 'alocacao')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#002133] hover:bg-black text-white text-xs font-bold transition-all cursor-pointer shadow-2xs"
                    title="Distribuir e Redefinir Turmas, Sala e Horários do Professor"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-[#f75142]" />
                    <span>Distribuir / Redefinir Turmas</span>
                  </button>
                </>
              )}
              <button
                id="btn-editar-dossie-docente-selecionado"
                type="button"
                onClick={() => currentTeacher && handleOpenFullDossier(currentTeacher)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-all cursor-pointer shadow-2xs"
                title="Re-editar Dossiê de 8 Etapas (SIGE/MED) com Habilitações e Documentação"
              >
                <GraduationCap className="w-3.5 h-3.5" />
                <span>Dossiê Ministerial</span>
              </button>
              <button
                id="btn-apagar-docente-selecionado"
                type="button"
                onClick={() => currentTeacher && setTeacherToDelete(currentTeacher)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold transition-all cursor-pointer shadow-2xs"
                title="Apagar do Quadro"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Apagar Registo</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-y-4 gap-x-6">
            {/* 1. Nome */}
            <div className="flex flex-col">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
                Nome
              </span>
              <span className="text-sm font-bold text-slate-900 break-words">
                {currentTeacher.name}
              </span>
              <span className="text-xs text-slate-500 mt-0.5">
                {currentTeacher.shift}
              </span>
            </div>

            {/* 2. Nome da Escola */}
            <div className="flex flex-col">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
                Nome da Escola
              </span>
              <span className="text-sm font-bold text-slate-900 leading-snug">
                {currentTeacher.schoolName || schoolName}
              </span>
              <span className="text-xs text-slate-500 mt-0.5">
                Rede Pública
              </span>
            </div>

            {/* 3. Classe ou Área de Atuação */}
            <div className="flex flex-col">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
                {isCurrentSubdirector ? 'Área de Atuação' : 'Classe Principal'}
              </span>
              <span className="text-sm font-black text-slate-900">
                {isCurrentSubdirector ? currentRoleProfile.areaAtuacao : currentTeacher.gradeClass || '---'}
              </span>
              <span className="text-xs text-slate-500 mt-0.5">
                {isCurrentSubdirector
                  ? currentRoleProfile.cargoLabel
                  : getEffectiveTeacherAssignments(currentTeacher).length === 0
                  ? 'Aguardando atribuição pela Direção'
                  : getEffectiveTeacherAssignments(currentTeacher).length > 1
                  ? `+${getEffectiveTeacherAssignments(currentTeacher).length - 1} outra(s) turma(s)`
                  : 'Regência Principal'}
              </span>
            </div>

            {/* 4. Sala ou Gabinete */}
            <div className="flex flex-col">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
                {isCurrentSubdirector ? 'Gabinete / Sector' : 'Sala'}
              </span>
              <span className="text-sm font-black text-slate-900">
                {isCurrentSubdirector ? currentRoleProfile.gabinete : currentTeacher.room || '---'}
              </span>
              <span className="text-xs text-slate-500 mt-0.5">
                {isCurrentSubdirector ? 'Órgão Diretivo Escolar' : 'Capacidade 45'}
              </span>
            </div>

            {/* 5. Turma ou Estatuto de Regência */}
            <div className="flex flex-col">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
                {isCurrentSubdirector ? 'Regência de Turma' : 'Turma Principal'}
              </span>
              <span className={`text-sm font-black ${isCurrentSubdirector ? 'text-indigo-700' : 'text-slate-900'}`}>
                {isCurrentSubdirector ? 'Sem Turma (0 Turmas)' : currentTeacher.turma || '---'}
              </span>
              <span className="text-xs text-slate-500 mt-0.5">
                {isCurrentSubdirector ? 'Não lecciona turmas' : 'Ano Letivo 2026'}
              </span>
            </div>

            {/* 6. Nome dos Directores */}
            <div className="flex flex-col">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
                Nome dos Directores
              </span>
              <span className="text-sm font-bold text-slate-900 leading-tight">
                {currentTeacher.directorName || directorName}
              </span>
              <span className="text-xs text-slate-500 mt-0.5">
                Diretor Geral
              </span>
            </div>

            {/* 7. Localização */}
            <div className="flex flex-col">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
                Localização
              </span>
              <span className="text-sm font-bold text-slate-900 leading-tight">
                {currentTeacher.location || '---'}
              </span>
              <span className="text-xs text-slate-500 mt-0.5">
                Unidade Escolar
              </span>
            </div>
          </div>

          {/* Lista de Turmas (para Professores) OU Competências Institucionais (para Subdirectores) */}
          {isCurrentSubdirector ? (
            <div className="mt-5 pt-4 border-t border-slate-100">
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-[10px] font-black uppercase tracking-wider text-indigo-700">
                    Funções e Competências Institucionais do {currentRoleProfile.cargoLabel}:
                  </span>
                  <span className="text-[11px] font-semibold text-slate-500">
                    {currentRoleProfile.funcoesResumo}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 mt-1">
                  {currentRoleProfile.atribuicoesList.map((atrib, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1 rounded-xl bg-indigo-50/80 text-indigo-900 border border-indigo-200"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                      <span>{atrib}</span>
                    </span>
                  ))}
                </div>
              </div>
            </div>
          ) : (() => {
            const currentAsgs = getEffectiveTeacherAssignments(currentTeacher);
            return (
            <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold text-slate-500">
                  Turmas deste professor:
                </span>
                {currentAsgs.length === 0 ? (
                  <span className="inline-flex items-center text-xs font-bold px-3 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200">
                    Nenhuma turma atribuída ainda
                  </span>
                ) : (
                  currentAsgs.map((asg, idx) => (
                    <span
                      key={asg.id || idx}
                      className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1 rounded-lg border ${
                        idx === 0
                          ? 'bg-[#fef2f1] text-[#f75142] border-[#fee4e2]'
                          : 'bg-slate-50 text-slate-800 border-slate-200'
                      }`}
                    >
                      <span>
                        {asg.gradeClass} • {asg.turma}
                      </span>
                      <span className="text-[11px] font-medium opacity-80">
                        ({asg.room} • {asg.shift})
                      </span>
                    </span>
                  ))
                )}
              </div>
              <button
                type="button"
                onClick={() => handleOpenEditModal(currentTeacher, 'alocacao')}
                className={`min-h-[40px] px-4 py-2 rounded-xl text-white text-xs font-bold transition-colors cursor-pointer ${
                  currentAsgs.length === 0
                    ? 'bg-[#f75142] hover:bg-[#e04436]'
                    : 'bg-[#002133] hover:bg-black'
                }`}
              >
                {currentAsgs.length === 0 ? 'Dar Turma a este Professor' : 'Mudar ou Adicionar Turma'}
              </button>
            </div>
            );
          })()}
        </div>
          );
        })()}

        {/* Second Row: [Presença dos Professores] & [Horário das Aulas] */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Informações de Presença dos Professores - Layout Limpo e Sem Cards Pesados */}
          <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs flex flex-col justify-between min-h-[350px]">
            <div>
              <div className="flex items-center gap-2.5 pb-4 mb-4 border-b border-slate-100">
                <div className="w-9 h-9 rounded-xl bg-[#fef2f1] text-[#f75142] border border-[#fee4e2] flex items-center justify-center">
                  <CheckCircle className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-black uppercase tracking-wider text-slate-900">
                    Presença Docente
                  </h4>
                  <p className="text-xs text-slate-500">
                    Acompanhamento de assiduidade
                  </p>
                </div>
              </div>

              <div className="space-y-4 pt-2">
                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1 block">
                    Taxa Mensal de Presença
                  </span>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-4xl sm:text-5xl font-black text-slate-900 tracking-tight font-display">
                      {currentTeacher.presenceRate || 0}%
                    </span>
                    <span className="text-xs text-emerald-600 font-bold">Registado</span>
                  </div>
                  <p className="text-xs text-slate-500 mt-2">
                    Assiduidade do Mês • {currentTeacher.name.split(' ')[0]}
                  </p>
                </div>

                <div className="pt-4 border-t border-slate-100 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500 font-medium">Aulas Previstas:</span>
                    <span className="font-bold text-slate-800">{currentTeacher.schedule?.length || 0} aulas</span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500 font-medium">Aulas Ministradas:</span>
                    <span className="font-bold text-emerald-700">{currentTeacher.schedule?.length || 0} aulas</span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500 font-medium">Faltas Justificadas:</span>
                    <span className="font-bold text-slate-700">0 aulas</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-100">
              <span className="inline-flex items-center text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 w-full justify-center">
                Cumprimento do Calendário Escolar
              </span>
            </div>
          </div>

          {/* Horário das Aulas - Sem card pesado, mantendo a organização para leitura clara */}
          <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs flex flex-col justify-between min-h-[350px]">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-100">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#fef2f1] text-[#f75142] border border-[#fee4e2] flex items-center justify-center">
                    <Clock className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-900">
                      Horário das Aulas
                    </h4>
                    <p className="text-xs text-slate-500">
                      Grade Semanal • {currentTeacher.name} ({currentTeacher.gradeClass})
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-[#f75142] bg-[#fef2f1] border border-[#fee4e2] px-3 py-1 rounded-full">
                    {currentTeacher.room}
                  </span>
                  <button
                    type="button"
                    onClick={() => currentTeacher && handleOpenEditModal(currentTeacher, 'horario')}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-all cursor-pointer border border-slate-200"
                    title="Editar Grade Semanal e Tempos Lectivos"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-slate-600" />
                    <span>Editar Horário</span>
                  </button>
                </div>
              </div>

              {/* Schedule Table/Grid - Limpo e com alta legibilidade */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {currentTeacher.schedule?.map((item, idx) => (
                  <div
                    key={idx}
                    className="bg-slate-50 hover:bg-[#fef2f1]/40 rounded-xl p-3.5 border border-slate-200/70 transition-colors"
                  >
                    <div className="flex items-center justify-between text-xs font-bold text-[#f75142] mb-1.5">
                      <span className="font-black uppercase tracking-wider">{item.day}</span>
                      <span className="text-slate-500 text-[11px] font-semibold bg-white px-2 py-0.5 rounded-md border border-slate-200/60 shadow-2xs">
                        {item.period}
                      </span>
                    </div>
                    <div className="font-bold text-xs text-slate-900 leading-snug">
                      {item.subject}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1.5 flex items-center gap-1.5">
                      <span className="text-slate-400">Local:</span>
                      <span className="font-semibold text-slate-700">{item.room}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-5 pt-3.5 border-t border-slate-100 flex flex-wrap items-center justify-between text-xs text-slate-500 gap-2">
              <span className="font-medium">
                Carga Horária: <strong className="text-slate-800">{(currentTeacher.schedule?.length || 0) * 2} horas/semana</strong>
              </span>
              <span className="font-semibold text-slate-800">
                Disciplina Principal: <strong className="text-[#f75142]">{currentTeacher.subject}</strong>
              </span>
            </div>
          </div>
        </div>
          </>
        )}
        </>
        )}
      </div>

      {/* Modal: Validação de Candidatura Específica do Professor */}
      {selectedApplication && (
        <TeacherApplicationModal
          isOpen={selectedApplication !== null}
          onClose={() => setSelectedApplication(null)}
          application={selectedApplication}
          directorName={directorName}
          schoolName={schoolName}
          onApprove={(appId, assignedData) => {
            handleApproveTeacherApplication(appId, assignedData);
            setSelectedApplication(null);
          }}
          onReject={(appId, reason) => {
            handleRejectTeacherApplication(appId, reason);
            setSelectedApplication(null);
          }}
        />
      )}

      {/* Modal da Direção: Edição de Alocação, Sala, Turma e Grade de Horários */}
      <DirectorTeacherEditModal
        isOpen={isEditModalOpen}
        onClose={() => {
          setIsEditModalOpen(false);
          setTeacherToEdit(null);
        }}
        teacher={teacherToEdit}
        schoolName={schoolName}
        directorName={directorName}
        initialTab={editModalInitialTab}
        allSchoolTeachers={teachingOnlySchoolTeachers}
        onSave={handleSaveEditedTeacher}
        onOpenFullDossier={(teacher) => {
          setIsEditModalOpen(false);
          handleOpenFullDossier(teacher);
        }}
      />

      {/* Modal Ministerial de 8 Etapas: Dossiê e Re-edição Completa */}
      {isFullDossierModalOpen && dossierToEdit && (
        <TeacherRegistrationModal
          isOpen={isFullDossierModalOpen}
          onClose={() => {
            setIsFullDossierModalOpen(false);
            setDossierToEdit(null);
          }}
          initialData={dossierToEdit}
          defaultSchoolName={schoolName}
          defaultMunicipality="Quêssua"
          defaultProvince="Malanje"
          authorName={directorName}
          onSuccess={(savedData) => {
            handleFullDossierSuccess(savedData);
            setIsFullDossierModalOpen(false);
            setDossierToEdit(null);
          }}
        />
      )}

      {/* Registration Modal para Novos Cadastros */}
      <DirectorRegistrationModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        entityType="professores"
        onSuccess={handleCreateSuccess}
        schoolName={schoolName}
        directorName={directorName}
      />

      {/* Modal de Confirmação de Exclusão de Professor */}
      {teacherToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 border border-slate-200 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-black text-slate-900">
                  Apagar Professor(a) do Quadro?
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Tem a certeza que deseja apagar o registo de{' '}
                  <strong className="text-slate-900">{teacherToDelete.name}</strong>? Esta ação remove o docente do quadro da escola e liberta o respetivo número do BI para novo registo se necessário.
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
                onClick={handleConfirmDeleteTeacher}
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
