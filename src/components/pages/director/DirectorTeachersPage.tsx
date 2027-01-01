import React, { useState, useMemo, useEffect, useRef, useDeferredValue, Suspense } from 'react';
import { Search, Plus, Filter, CheckCircle, CheckCircle2, Clock, ChevronDown, Users, RotateCcw, BookOpen, ShieldCheck, Edit3, LayoutGrid, List, GraduationCap, Eye, Trash2, UserCheck } from 'lucide-react';
import { Hero } from '../../Hero';
import { PaginationControls } from '../../PaginationControls';
import { directorTeachersData as initialTeachers } from '../../../data/directorData';
import type {
  AdminSchool,
  DirectorTeacher,
  AdminTeacher,
  PendingApplication,
  TeacherRegistrationData,
  DirectorClass,
  UserAccount,
} from '../../../types';
import { getApplicationsForDirector, approveApplicationAsync, rejectApplicationAsync } from '../../../utils/authApprovalStorage';
import { getStoredTeachers, getRegistrationDataFromDirectorTeacher, deleteTeacher, distributeTeacherTurmas, assignResponsibleTeacherToClassTurma, getOrInitializeSchoolClasses, isSameCanonicalTeacher, isSubdirectorOrNonTeachingRole, getSubdirectorRoleProfile, getEffectiveTeacherAssignments, getTeacherAssignmentTimestamp, resolveLatestAssignedTurmas } from '../../../utils/teacherStorage';
import { getAssignedDisciplinasForTeacherTurma, isZeroDisciplinesMarker } from '../../../utils/miniPautaStorage';
import { normalizeClasseName, normalizeTurmaName } from '../../../utils/turmaStudentsService';
import {
  computeTotalWeeklyHours,
  formatWeeklyHours,
  normalizeTeacherSchedule,
} from '../../../utils/teacherSchedule';
import { lazyWithChunkRetry } from '../../../utils/runtimeRecovery';
import {
  loadDirectorRegistrationModalWrapper,
  loadDirectorTeacherEditModal,
  loadTeacherRegistrationModal,
  loadTeacherApplicationModal,
} from '../../../utils/routePrefetch';
import { ModalLoadingSkeleton } from '../../common/ViewSkeletons';

const DirectorRegistrationModal = lazyWithChunkRetry(loadDirectorRegistrationModalWrapper);
const DirectorTeacherEditModal = lazyWithChunkRetry(loadDirectorTeacherEditModal);
const TeacherRegistrationModal = lazyWithChunkRetry(loadTeacherRegistrationModal);
const TeacherApplicationModal = lazyWithChunkRetry(loadTeacherApplicationModal);
import { doesTeacherBelongToSchool, isPlaceholderSchoolName, resolveCanonicalSchool } from '../../../utils/schoolMatcher';
import { getRegisteredSchoolsFromStorage } from '../../../utils/studentStorage';
import { TeacherAccountStatusBadge } from '../../teacher/TeacherAccountStatusBadge';
import { DuplicateTeachersBanner } from '../../teacher/DuplicateTeachersBanner';
import { computeTeacherProfileCompleteness } from '../../../utils/teacherIdentity';
import { VerifiedBadge, isTeacherRecordComplete } from '../../ui/VerifiedBadge';
import { ConfirmDestructiveAction } from '../../ui/SigrePrimitives';
import { MobileFilterChips, NativeBottomSheet } from '../../mobile-native';
import { safeArray } from '../../../utils/gradeDataSanitizer';
import { getSchoolCargoProfile, hasSchoolCargoCapability } from '../../../utils/roleCargoService';
import { CargoReadOnlyBanner } from '../../common/CargoReadOnlyBanner';

const STORAGE_KEY_DIRECTOR_TEACHERS = 'ucore_director_teachers_v1';

interface DirectorTeachersPageProps {
  onOpenGetStarted: () => void;
  isLoggedIn?: boolean;
  onAddTeacherGlobal?: (teacher: AdminTeacher) => void;
  onNavigateToAttendance?: () => void;
  onNavigateToApprovals?: () => void;
  onOpenExcelExport?: () => void;
  schoolName?: string;
  schoolId?: string;
  schools?: AdminSchool[];
  currentUser?: UserAccount | null;
  directorName?: string;
}

export const DirectorTeachersPage: React.FC<DirectorTeachersPageProps> = React.memo(({
  onOpenGetStarted,
  isLoggedIn,
  onAddTeacherGlobal,
  onNavigateToAttendance,
  onNavigateToApprovals,
  onOpenExcelExport,
  schoolName = '',
  schoolId,
  schools: propSchools,
  currentUser,
  directorName = 'Direcção Escolar',
}) => {
  const canManageTeachers = !currentUser || hasSchoolCargoCapability(currentUser, 'canManageTeachers');
  const canDeleteTeachers = !currentUser || hasSchoolCargoCapability(currentUser, 'canDeleteSchoolRecords');
  const canApproveRegistrations = Boolean(currentUser && hasSchoolCargoCapability(currentUser, 'canApproveRegistrations'));
  const teacherCargoLabel = currentUser
    ? currentUser.cargoTitle || getSchoolCargoProfile(currentUser).shortLabel
    : undefined;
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
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [filterShift, setFilterShift] = useState<string>('all');
  const [onlyUnassignedFilter, setOnlyUnassignedFilter] = useState(false);
  const [completenessFilter, setCompletenessFilter] = useState<'all' | 'parcial' | 'completa'>('all');
  const [filterDropdownOpen, setFilterDropdownOpen] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isMobileFilterSheetOpen, setIsMobileFilterSheetOpen] = useState(false);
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
    if (!canDeleteTeachers || !teacherToDelete) return;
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

  const prevSchoolNameRef = useRef(schoolName);

  useEffect(() => {
    if (prevSchoolNameRef.current !== schoolName) {
      prevSchoolNameRef.current = schoolName;
      refreshPending();
      setSchoolClasses(getOrInitializeSchoolClasses(schoolName));
    }
    let syncTimer: ReturnType<typeof setTimeout> | null = null;
    const handleSync = () => {
      if (syncTimer) clearTimeout(syncTimer);
      syncTimer = setTimeout(() => {
        syncTimer = null;
        refreshPending();
        try {
          const raw = localStorage.getItem(STORAGE_KEY_DIRECTOR_TEACHERS);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) setTeachers(parsed);
          }
        } catch {}
        setSchoolClasses(getOrInitializeSchoolClasses(schoolName));
      }, 160);
    };
    window.addEventListener('sigre-data-synced', handleSync);
    window.addEventListener('ucore-teachers-updated', handleSync);
    window.addEventListener('ucore-students-updated', handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      if (syncTimer) clearTimeout(syncTimer);
      window.removeEventListener('sigre-data-synced', handleSync);
      window.removeEventListener('ucore-teachers-updated', handleSync);
      window.removeEventListener('ucore-students-updated', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, [schoolName]);

  const handleApproveTeacherApplication = async (appId: string, assignedData: { room: string; turma: string; shift: 'Manhã' | 'Tarde' }) => {
    if (!canApproveRegistrations) return;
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
          phone: updated.phone || syncedTeacher.phone || '',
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
      setApprovalToast(`Candidatura docente indeferida. A notificação foi registada.`);
      setTimeout(() => setApprovalToast(null), 4500);
    }
  };

  // Strictly isolate teachers to the active director's school (merging all 3 teacher stores canonically)
  const schoolTeachers = useMemo(() => {
    const targetSchoolName = (schoolName || '').trim();
    if (!targetSchoolName || isPlaceholderSchoolName(targetSchoolName)) {
      return [];
    }

    const allSchools = getRegisteredSchoolsFromStorage();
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
        const mergedDisciplinesLabel = Array.from(
          new Set(
            latestAssignments.assignedTurmas.flatMap((a) =>
              isZeroDisciplinesMarker(a.subject)
                ? []
                : getAssignedDisciplinasForTeacherTurma(a.subject, undefined, a.gradeClass)
            )
          )
        ).join(', ');
        const candNewerOrEqual =
          getTeacherAssignmentTimestamp(formattedCandidate) >= getTeacherAssignmentTimestamp(prev);
        const resolvedSubject = roleProf.isNonTeaching
          ? roleProf.cargoLabel
          : mergedDisciplinesLabel ||
            (candNewerOrEqual
              ? formattedCandidate.subject || prev.subject
              : prev.subject || formattedCandidate.subject);
        const baseMergedReg =
          formattedCandidate.registrationData || prev.registrationData
            ? {
                ...(prev.registrationData || {}),
                ...(formattedCandidate.registrationData || {}),
                ...(resolvedSubject ? { disciplinas: resolvedSubject } : {}),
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
          subject: resolvedSubject || 'Ensino Geral',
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
        const allAsgSubjects = Array.from(
          new Set(
            effectiveAsg.flatMap((a) =>
              isZeroDisciplinesMarker(a.subject)
                ? []
                : getAssignedDisciplinasForTeacherTurma(a.subject, undefined, a.gradeClass)
            )
          )
        ).join(', ');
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
            : allAsgSubjects || dt.disciplinas || firstAssigned?.subject || 'Ensino Geral',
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

  // Teachers whose dossier is still incomplete (Directors & Subdirectors can complete them)
  const incompleteTeachingTeachers = useMemo(
    () => teachingOnlySchoolTeachers.filter((t) => !isTeacherRecordComplete(t)),
    [teachingOnlySchoolTeachers]
  );

  // Filtered teachers
  const filteredTeachers = useMemo(() => {
    const q = deferredSearchQuery.toLowerCase();
    return schoolTeachers.filter((t) => {
      const matchesSearch =
        !q ||
        t.name.toLowerCase().includes(q) ||
        t.gradeClass.toLowerCase().includes(q) ||
        t.room.toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q);

      const matchesShift = filterShift === 'all' || t.shift === filterShift;
      const matchesUnassigned =
        !onlyUnassignedFilter ||
        (!isSubdirectorOrNonTeachingRole(t) &&
          getEffectiveTeacherAssignments(t).length === 0);
      const isCompleteOrSub = isSubdirectorOrNonTeachingRole(t) || isTeacherRecordComplete(t);
      const matchesCompleteness =
        completenessFilter === 'all' ||
        (completenessFilter === 'completa' && isCompleteOrSub) ||
        (completenessFilter === 'parcial' && !isCompleteOrSub);
      return matchesSearch && matchesShift && matchesUnassigned && matchesCompleteness;
    });
  }, [schoolTeachers, deferredSearchQuery, filterShift, onlyUnassignedFilter, completenessFilter]);

  const PAGE_SIZE = 35;
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    setCurrentPage(1);
  }, [deferredSearchQuery, filterShift, onlyUnassignedFilter, completenessFilter]);

  const paginatedTeachers = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filteredTeachers.length / PAGE_SIZE));
    const safePage = Math.min(currentPage, totalPages);
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredTeachers.slice(start, start + PAGE_SIZE);
  }, [filteredTeachers, currentPage]);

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
        phone: syncedTeacher.phone || '',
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
        phone: syncedTeacher.phone || '',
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
        schedule: syncedTeacher.schedule,
        _scheduleUpdatedAt: syncedTeacher._scheduleUpdatedAt,
        _clearAssignments: syncedTeacher._clearAssignments,
        _assignmentsUpdatedAt: syncedTeacher._assignmentsUpdatedAt,
        _updatedAt: syncedTeacher._updatedAt,
        registrationData: syncedTeacher.registrationData,
      });
    }

    const turmasCount = syncedTeacher.assignedTurmas?.length || 0;
    const scheduleCount = syncedTeacher.schedule?.length || 0;
    const scheduleSummary =
      scheduleCount > 0
        ? ` e ${scheduleCount} ${scheduleCount === 1 ? 'aula no horário' : 'aulas no horário'}`
        : '';
    setEditToast(
      turmasCount === 0
        ? `Atribuição atualizada: "${syncedTeacher.name}" ficou sem turma atribuída${scheduleSummary} e a alteração foi sincronizada imediatamente.`
        : `Turmas e alocação do(a) Professor(a) "${syncedTeacher.name}" (${turmasCount} ${
            turmasCount === 1 ? 'turma sob responsabilidade' : 'turmas sob responsabilidade'
          }${scheduleSummary}) atualizadas com sucesso!`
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
            phone: updatedT.phone || '',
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
        ? `Turma ${params.gradeClass} (${params.turma}) desvinculada e disponível para atribuição.`
        : `Turma redefinida: ${params.gradeClass} (${params.turma}) atribuída exclusivamente ao(à) Prof. ${chosenTeacher!.name}!`
    );
    setTimeout(() => setEditToast(null), 4500);
  };

  const handleFullDossierSuccess = (savedData: TeacherRegistrationData) => {
    const comp = computeTeacherProfileCompleteness(savedData);
    const enrichedReg: TeacherRegistrationData = {
      ...savedData,
      profileStatus: comp.status,
      profileCompleteness: comp.percent,
    };
    const matchIdx = teachers.findIndex(
      (t) =>
        isSameCanonicalTeacher(t, { id: savedData.id, registrationData: savedData, email: savedData.email, name: savedData.nomeCompleto })
    );
    let updatedList: DirectorTeacher[];
    if (matchIdx >= 0) {
      updatedList = teachers.map((t, idx) =>
        idx === matchIdx
          ? {
              ...t,
              name: savedData.nomeCompleto,
              phone: savedData.telefone,
              email: savedData.email,
              gradeClass: savedData.niveisLecciona[0]?.nome || t.gradeClass,
              subject: savedData.disciplinas || t.subject,
              registrationData: enrichedReg,
              _updatedAt: Date.now(),
            }
          : t
      );
    } else {
      const target = dossierToEdit ? schoolTeachers.find((t) => t.id === dossierToEdit.id || isSameCanonicalTeacher(t, savedData)) : undefined;
      updatedList = [
        {
          id: savedData.id || target?.id || `tch-${Date.now()}`,
          name: savedData.nomeCompleto,
          schoolName: savedData.nomeEscola || schoolName,
          schoolId: savedData.escolaId || schoolId,
          gradeClass: target?.gradeClass || savedData.niveisLecciona[0]?.nome || 'Sem turma atribuída',
          room: target?.room || 'A definir',
          turma: target?.turma || '---',
          directorName,
          location: savedData.municipioEscola || 'Quêssua',
          subject: savedData.disciplinas || target?.subject || 'Ensino Geral',
          presenceRate: target?.presenceRate || 99,
          shift: target?.shift || 'Manhã',
          status: savedData.status || 'Ativo',
          phone: savedData.telefone,
          email: savedData.email,
          assignedTurmas: target?.assignedTurmas || [],
          registrationData: enrichedReg,
          _updatedAt: Date.now(),
        },
        ...teachers,
      ];
    }
    persistTeachers(updatedList);
    setEditToast(
      comp.status === 'completa'
        ? `Dossiê de "${savedData.nomeCompleto}" concluído (${comp.percent}%) — selo de verificação activado!`
        : `Dossiê de "${savedData.nomeCompleto}" actualizado (${comp.percent}% preenchido).`
    );
    setTimeout(() => setEditToast(null), 4500);
  };


  return (
    <div id="director-teachers-page" className="w-full min-h-screen bg-[#FFFFFF]">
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
          <div className="p-3.5 sm:p-4 bg-white border border-[#E8E8ED] shadow-[var(--shadow-soft-card)] rounded-[18px] flex flex-wrap sm:flex-nowrap items-start sm:items-center justify-between gap-2.5 animate-in fade-in">
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-[#E05A4F]/10 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-4 h-4 text-[#E05A4F]" />
              </div>
              <p className="text-xs sm:text-sm font-semibold text-[#232529] break-words">{approvalToast}</p>
            </div>
            <button
              onClick={() => setApprovalToast(null)}
              className="text-[#6E6E73] hover:text-[#232529] bg-[#F3F5F8] hover:bg-[#E8E8ED] rounded-full text-xs font-semibold px-3 py-1.5 shrink-0 cursor-pointer transition-colors"
            >
              Fechar
            </button>
          </div>
        )}

        {/* Notificação Toast de Edição de Docente */}
        {editToast && (
          <div className="p-3.5 sm:p-4 bg-white border border-[#E8E8ED] shadow-[var(--shadow-soft-card)] rounded-[18px] flex flex-wrap sm:flex-nowrap items-start sm:items-center justify-between gap-2.5 animate-in fade-in">
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-[#E05A4F]/10 flex items-center justify-center shrink-0">
                <CheckCircle className="w-4 h-4 text-[#E05A4F]" />
              </div>
              <p className="text-xs sm:text-sm font-semibold text-[#232529] break-words">{editToast}</p>
            </div>
            <button
              onClick={() => setEditToast(null)}
              className="text-[#6E6E73] hover:text-[#232529] bg-[#F3F5F8] hover:bg-[#E8E8ED] rounded-full text-xs font-semibold px-3 py-1.5 shrink-0 cursor-pointer transition-colors"
            >
              Fechar
            </button>
          </div>
        )}

        {!canManageTeachers && (
          <CargoReadOnlyBanner
            cargoLabel={teacherCargoLabel}
            sectionLabel="o quadro docente e respectivas alocações"
          />
        )}

        {/* Tab Switcher */}
        <div className="flex flex-wrap items-center gap-2 pb-1">
          <button
            id="tab-quadro-docente"
            onClick={() => setActiveTab('quadro')}
            className={`min-h-[40px] px-4 py-2 text-xs font-semibold rounded-full transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'quadro'
                ? 'bg-[#E05A4F] text-white shadow-[0_6px_16px_-4px_rgba(224, 90, 79,0.32)]'
                : 'bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED]'
            }`}
          >
            <Users className="w-4 h-4 shrink-0" />
            <span className="tabular-nums">Quadro Docente ({teachingOnlyFilteredTeachers.length})</span>
          </button>

          <button
            id="tab-distribuicao-turmas"
            onClick={() => setActiveTab('distribuicao')}
            className={`min-h-[40px] px-4 py-2 text-xs font-semibold rounded-full transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'distribuicao'
                ? 'bg-[#E05A4F] text-white shadow-[0_6px_16px_-4px_rgba(224, 90, 79,0.32)]'
                : 'bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED]'
            }`}
          >
            <BookOpen className="w-4 h-4 shrink-0" />
            <span>Distribuir & Redefinir Turmas</span>
          </button>

          {canApproveRegistrations && (
            <button
              id="tab-candidaturas-docentes"
              onClick={() => setActiveTab('candidaturas')}
              className={`min-h-[40px] px-4 py-2 text-xs font-semibold rounded-full transition-all cursor-pointer flex items-center gap-2 ${
                activeTab === 'candidaturas'
                  ? 'bg-[#E05A4F] text-white shadow-[0_6px_16px_-4px_rgba(224, 90, 79,0.32)]'
                  : 'bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED]'
              }`}
            >
              <Clock className="w-4 h-4 shrink-0" />
              <span className="tabular-nums">
                Candidaturas Pendentes{pendingApplications.length > 0 ? ` (${pendingApplications.length})` : ''}
              </span>
            </button>
          )}

          <div className="w-full sm:w-auto sm:ml-auto flex flex-wrap items-center gap-2">
            {onNavigateToApprovals && canApproveRegistrations && (
              <button
                id="btn-goto-full-approvals"
                onClick={onNavigateToApprovals}
                className="flex-1 sm:flex-initial min-h-[40px] px-4 py-2 text-xs font-semibold rounded-full transition-colors cursor-pointer flex items-center justify-center gap-2 bg-white hover:bg-[#F3F5F8] text-[#232529] ring-1 ring-[#232529]/[0.06]"
              >
                <ShieldCheck className="w-4 h-4 text-[#6E6E73] shrink-0" />
                <span>Central de Inscrições</span>
              </button>
            )}
          </div>
        </div>

        {/* SEÇÃO DE DISTRIBUIÇÃO E REDEFINIÇÃO DE TURMAS DOS PROFESSORES */}
        {activeTab === 'distribuicao' && (
          <div className="space-y-6 animate-in fade-in">
            <div className="bg-white p-5 sm:p-6 rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <h3 className="text-base sm:text-lg font-bold text-[#232529]">
                  Distribuição de Turmas por Professor
                </h3>

                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-[#6E6E73]">Filtrar Classe:</span>
                  <select
                    value={selectedDistClass}
                    onChange={(e) => setSelectedDistClass(e.target.value)}
                    className="px-4 py-2 rounded-full bg-[#F3F5F8] border-0 text-xs font-semibold text-[#232529] outline-none focus:ring-2 focus:ring-[#E05A4F]/25 cursor-pointer"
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
              <div className="pt-3 border-t border-[#E8E8ED]">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h4 className="text-xs font-bold text-[#232529]">
                    Professores da Escola (<span className="tabular-nums">{teachingOnlySchoolTeachers.length}</span>)
                    {unassignedTeachingTeachers.length > 0 && (
                      <span className="ml-2 font-semibold text-[#E05A4F]">
                        ({unassignedTeachingTeachers.length} sem turma)
                      </span>
                    )}
                  </h4>
                  {unassignedTeachingTeachers.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleOpenEditModal(unassignedTeachingTeachers[0], 'alocacao')}
                      className="min-h-[38px] px-4 py-2 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-xs font-bold transition-all cursor-pointer"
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
                        className="p-4 rounded-[20px] ring-1 ring-[#232529]/[0.04] bg-[#F8F9FA] flex flex-col justify-between gap-3"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2 mb-2">
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-full bg-[#F3F5F8] text-[#232529] font-bold text-xs flex items-center justify-center shrink-0">
                                {t.name.charAt(0).toUpperCase()}
                              </div>
                              <div>
                                <h5 className="text-xs font-bold text-[#232529] leading-snug">
                                  {t.name}
                                </h5>
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#6E6E73]">
                                  <span>{t.subject}</span>
                                  <span>{t.shift}</span>
                                </div>
                              </div>
                            </div>
                            <span
                              className={`text-[11px] font-semibold tabular-nums ${
                                isSubdirector
                                  ? 'text-[#6E6E73]'
                                  : turmasList.length === 0
                                    ? 'text-[#E05A4F]'
                                    : 'text-[#232529]'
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
                            <p className="mt-2 text-[11px] text-[#6E6E73]">
                              Cargo directivo (sem regência de turma)
                            </p>
                          ) : turmasList.length === 0 ? (
                            <p className="mt-2 text-[11px] text-[#E05A4F]">
                              Sem turma atribuída
                            </p>
                          ) : (
                            <div className="flex flex-wrap gap-1.5 mt-2">
                              {turmasList.map((asg, i) => (
                                <span
                                  key={asg.id || i}
                                  className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-white text-[#383B42] ring-1 ring-[#E8E8ED]"
                                >
                                  <span>{asg.gradeClass}</span>
                                  <span>{asg.turma}</span>
                                  <span className="text-[#6E6E73]">({asg.room})</span>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          {isSubdirector ? (
                            <span className="flex-1 min-h-[38px] py-2 px-3 rounded-full bg-[#F3F5F8] text-[#6E6E73] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-not-allowed">
                              <ShieldCheck className="w-3.5 h-3.5 text-[#6E6E73]" />
                              <span>Cargo Directivo</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleOpenEditModal(t, 'alocacao')}
                              className="flex-1 min-h-[38px] py-2 px-3 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>{turmasList.length === 0 ? 'Dar Turma' : 'Mudar Turma'}</span>
                            </button>
                          )}
                          {canDeleteTeachers && (
                            <button
                              type="button"
                              onClick={() => setTeacherToDelete(t)}
                              className="min-h-[38px] min-w-[38px] p-2 rounded-full bg-white hover:bg-[#E05A4F]/10 hover:text-[#E05A4F] ring-1 ring-[#E8E8ED] text-[#6E6E73] flex items-center justify-center transition-colors cursor-pointer"
                              title="Apagar Professor do Quadro"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Matriz de Turmas por Classe para Redefinição Direta pelo Director */}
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
                      className="bg-white rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 sm:p-5 space-y-4 overflow-hidden min-w-0"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E8E8ED] min-w-0">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="px-3.5 py-1 rounded-full bg-[#E05A4F] text-white text-xs font-bold shrink-0">
                            {cls.name}
                          </span>
                          <span className="text-xs font-semibold text-[#6E6E73] min-w-0 inline-flex flex-wrap items-center gap-x-2.5">
                            <span>{turmasDetails.length} {turmasDetails.length === 1 ? 'turma' : 'turmas'}</span>
                            <span>{cls.period}</span>
                          </span>
                        </div>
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
                              className="p-4 rounded-[20px] ring-1 ring-[#232529]/[0.04] bg-[#F8F9FA] flex flex-col justify-between gap-3 overflow-hidden min-w-0"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                    <span className="text-sm font-bold text-[#232529] break-words">
                                      {cls.name} {td.name}
                                    </span>
                                    <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-white ring-1 ring-[#E8E8ED] text-[#6E6E73] shrink-0 inline-flex items-center gap-1.5">
                                      <span>{td.room || cls.room}</span>
                                      <span>{shiftVal}</span>
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-[#6E6E73] mt-1 break-words">
                                    Professor:{' '}
                                    {responsibleTeacher ? (
                                      <strong className="text-[#232529]">
                                        {responsibleTeacher.name} ({responsibleTeacher.subject})
                                      </strong>
                                    ) : (
                                      <strong className="text-[#E05A4F]">
                                        Sem professor regente designado
                                      </strong>
                                    )}
                                  </p>
                                </div>

                                {responsibleTeacher && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditModal(responsibleTeacher, 'alocacao')}
                                    className="text-[11px] font-bold text-[#E05A4F] hover:underline cursor-pointer shrink-0"
                                  >
                                    Ver Turmas
                                  </button>
                                )}
                              </div>

                              <div className="pt-2 border-t border-[#E8E8ED] space-y-1.5">
                                <label className="block text-xs font-medium text-[#6E6E73]">
                                  Professor responsável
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
                                  className="w-full min-h-[38px] px-3.5 py-1.5 rounded-[14px] bg-white ring-1 ring-[#E8E8ED] text-xs font-semibold text-[#232529] focus:ring-2 focus:ring-[#E05A4F]/25 outline-none cursor-pointer"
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
        {activeTab === 'candidaturas' && canApproveRegistrations && (
          <div className="space-y-4">
            <div className="bg-white p-5 rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04]">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <h3 className="text-sm font-semibold text-[#232529]">
                  Candidaturas Pendentes
                </h3>
                <button
                  onClick={refreshPending}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#383B42] hover:text-[#232529] bg-[#F3F5F8] hover:bg-[#E8E8ED] px-3.5 py-2 rounded-full transition-colors cursor-pointer shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Actualizar
                </button>
              </div>

              {pendingApplications.length === 0 ? (
                <div className="p-6 text-center bg-[#F8F9FA] rounded-[20px] ring-1 ring-[#232529]/[0.04]">
                  <p className="text-sm font-semibold text-[#232529]">Sem candidaturas pendentes.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {pendingApplications.map((app) => (
                    <div
                      key={app.id}
                      className="p-4 rounded-[20px] ring-1 ring-[#232529]/[0.04] bg-[#F8F9FA] flex flex-col justify-between gap-3 min-w-0"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-full bg-[#F3F5F8] text-[#232529] flex items-center justify-center font-bold text-sm shrink-0">
                            {app.fullName.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <h4 className="text-sm font-bold text-[#232529] break-words">{app.fullName}</h4>
                            <p className="text-xs text-[#6E6E73] break-all">{app.email}</p>
                          </div>
                        </div>
                        <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#E05A4F]/10 text-[#E05A4F] shrink-0">
                          Aguardando Director
                        </span>
                      </div>

                      <div className="bg-white p-3 rounded-[14px] ring-1 ring-[#E8E8ED] text-xs space-y-1">
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-[#6E6E73] shrink-0">Disciplina:</span>
                          <span className="font-semibold text-[#232529] text-right break-words min-w-0">{app.subject || 'Língua Portuguesa'}</span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-[#6E6E73] shrink-0">Classe:</span>
                          <span className="font-semibold text-[#383B42] text-right break-words min-w-0">{app.gradeClass || '6ª Classe'}</span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-[#6E6E73] shrink-0">BI:</span>
                          <span className="font-mono text-[#232529] text-right break-all min-w-0">{app.biNumber || '—'}</span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-[#6E6E73] shrink-0">Telemóvel:</span>
                          <span className="text-[#383B42] tabular-nums text-right min-w-0">{app.phone}</span>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-[#E8E8ED] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <span className="text-[11px] text-[#6E6E73] break-words min-w-0">
                          {app.schoolName}
                        </span>
                        <button
                          id={`btn-validar-docente-${app.id}`}
                          onClick={() => setSelectedApplication(app)}
                          className="w-full sm:w-auto min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-xs font-semibold transition-all cursor-pointer shrink-0"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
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
        <div className="mb-5">
          <DuplicateTeachersBanner
            teachers={schoolTeachers}
            actorName={directorName}
            onMerged={(msg) => {
              try {
                const raw = localStorage.getItem(STORAGE_KEY_DIRECTOR_TEACHERS);
                if (raw) {
                  const parsed = JSON.parse(raw);
                  if (Array.isArray(parsed)) setTeachers(parsed);
                }
              } catch {}
              setSchoolClasses(getOrInitializeSchoolClasses(schoolName));
              setEditToast(msg);
              setTimeout(() => setEditToast(null), 5000);
            }}
          />
        </div>

        {unassignedTeachingTeachers.length > 0 && (
          <div className="mb-5 p-4 rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] bg-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <p className="text-xs sm:text-sm font-semibold text-[#232529] tabular-nums">
              {unassignedTeachingTeachers.length}{' '}
              {unassignedTeachingTeachers.length === 1 ? 'professor sem turma atribuída' : 'professores sem turma atribuída'}
            </p>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleOpenEditModal(unassignedTeachingTeachers[0], 'alocacao')}
                className="px-4 py-2 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-xs font-semibold transition-all cursor-pointer"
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
                className={`px-4 py-2 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  onlyUnassignedFilter
                    ? 'bg-[#E05A4F] text-white'
                    : 'bg-[#F3F5F8] text-[#232529] hover:bg-[#E8E8ED]'
                }`}
              >
                {onlyUnassignedFilter ? 'Mostrar todos' : 'Ver só sem turma'}
              </button>
            </div>
          </div>
        )}

        {incompleteTeachingTeachers.length > 0 && (
          <div className="mb-5 p-4 rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] bg-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-semibold text-[#232529] tabular-nums">
                {incompleteTeachingTeachers.length}{' '}
                {incompleteTeachingTeachers.length === 1
                  ? 'professor com ficha por completar'
                  : 'professores com ficha por completar'}
              </p>
              <p className="text-xs text-[#6E6E73] mt-0.5">
                Complete os dados obrigatórios para atribuir o selo de verificação ao docente.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleOpenFullDossier(incompleteTeachingTeachers[0])}
                className="px-4 py-2 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-xs font-semibold transition-all cursor-pointer"
              >
                Completar próximo docente
              </button>
              <button
                type="button"
                onClick={() => {
                  setCompletenessFilter((prev) => {
                    const next = prev === 'parcial' ? 'all' : 'parcial';
                    if (next === 'parcial') setViewMode('table');
                    return next;
                  });
                }}
                className={`px-4 py-2 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  completenessFilter === 'parcial'
                    ? 'bg-[#E05A4F] text-white'
                    : 'bg-[#F3F5F8] text-[#232529] hover:bg-[#E8E8ED]'
                }`}
              >
                {completenessFilter === 'parcial' ? 'Mostrar todos' : 'Ver só por completar'}
              </button>
            </div>
          </div>
        )}

        {/* Mobile Search + Quick Filter Chips (< 768px) */}
        <div className="md:hidden space-y-2.5 mb-5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-[#5F6368] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Pesquisar professor, classe ou sala..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full min-h-[48px] pl-10 pr-4 rounded-[10px] border border-[#C4C7C5] bg-[#FFFFFF] text-[16px] text-[#1F1F1F] placeholder:text-[#5F6368] focus:outline-none focus:border-2 focus:border-[#E05A4F]"
              />
            </div>
            {canManageTeachers && (
              <button
                type="button"
                onClick={() => setIsModalOpen(true)}
                className="shrink-0 min-h-[48px] px-4 rounded-[12px] bg-[#E05A4F] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
              >
                <Plus className="w-4 h-4" />
                <span>Registar</span>
              </button>
            )}
          </div>
          <MobileFilterChips
            activeId={filterShift}
            onChange={(id) => setFilterShift(id)}
            onOpenFilters={() => setIsMobileFilterSheetOpen(true)}
            activeFilterCount={
              (completenessFilter !== 'all' ? 1 : 0) + (onlyUnassignedFilter ? 1 : 0)
            }
            chips={[
              { id: 'all', label: 'Todos', count: schoolTeachers.length },
              { id: 'Manhã', label: 'Manhã' },
              { id: 'Tarde', label: 'Tarde' },
            ]}
          />
        </div>

        {/* Filter Bar (Desktop >= 768px) */}
        <div className="hidden md:flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 sm:gap-4 mb-8 bg-white p-3.5 sm:p-4 rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04]">
          {/* Left: Filtro Dropdown */}
          <div className="relative">
            <button
              onClick={() => setFilterDropdownOpen((prev) => !prev)}
              className="w-full md:w-auto min-h-[42px] inline-flex items-center justify-between md:justify-start gap-2 bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] px-4 py-2.5 rounded-full text-xs font-semibold transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 min-w-0 truncate">
                <Filter className="w-3.5 h-3.5 text-[#E05A4F] shrink-0" />
                <span className="truncate">
                  Filtro:{' '}
                  {completenessFilter === 'parcial'
                    ? 'Por completar'
                    : completenessFilter === 'completa'
                      ? 'Verificados'
                      : filterShift === 'all'
                        ? 'Professores'
                        : `Turno ${filterShift}`}
                </span>
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-[#6E6E73] shrink-0" />
            </button>

            {filterDropdownOpen && (
              <div className="absolute top-full left-0 mt-2 w-full md:w-56 bg-white rounded-[20px] shadow-[0_16px_40px_rgba(35,37,41,0.12)] ring-1 ring-[#232529]/[0.06] py-2 z-30 animate-in fade-in">
                <button
                  onClick={() => {
                    setFilterShift('all');
                    setCompletenessFilter('all');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-[#F3F5F8] text-[#383B42] cursor-pointer"
                >
                  Todos os Professores
                </button>
                <button
                  onClick={() => {
                    setFilterShift('Manhã');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-[#F3F5F8] text-[#383B42] cursor-pointer"
                >
                  Turno Manhã
                </button>
                <button
                  onClick={() => {
                    setFilterShift('Tarde');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-[#F3F5F8] text-[#383B42] cursor-pointer"
                >
                  Turno Tarde
                </button>
                <div className="my-1 border-t border-[#E8E8ED]" />
                <button
                  onClick={() => {
                    setCompletenessFilter('parcial');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-[#F3F5F8] text-[#E05A4F] cursor-pointer"
                >
                  Por completar (Parciais)
                </button>
                <button
                  onClick={() => {
                    setCompletenessFilter('completa');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-[#F3F5F8] text-[#383B42] cursor-pointer"
                >
                  Completos (Verificados)
                </button>
              </div>
            )}
          </div>

          {/* Middle: Search input */}
          <div className="flex-1 min-w-0 md:max-w-lg relative">
            <Search className="w-4 h-4 text-[#6E6E73] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Pesquisar por nome, classe, sala ou disciplina..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full min-h-[42px] pl-11 pr-4 py-2.5 rounded-full border-0 focus:ring-2 focus:ring-[#E05A4F]/25 outline-none text-xs text-[#232529] placeholder:text-[#6E6E73] transition-all bg-[#F3F5F8]"
            />
          </div>

          {/* Right: Actions */}
          <div className="flex flex-wrap lg:flex-nowrap items-center gap-2.5">
            {/* View Mode Toggle */}
            <div className="flex items-center bg-[#F3F5F8] p-1 rounded-full">
              <button
                type="button"
                id="btn-view-cards"
                onClick={() => setViewMode('cards')}
                className={`min-h-[36px] px-3.5 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                  viewMode === 'cards'
                    ? 'bg-white text-[#232529] shadow-[0_2px_8px_rgba(35,37,41,0.06)]'
                    : 'text-[#6E6E73] hover:text-[#232529]'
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
                className={`min-h-[36px] px-3.5 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                  viewMode === 'table'
                    ? 'bg-white text-[#232529] shadow-[0_2px_8px_rgba(35,37,41,0.06)]'
                    : 'text-[#6E6E73] hover:text-[#232529]'
                }`}
                title="Tabela do Quadro Completo"
              >
                <List className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Quadro Completo</span>
              </button>
            </div>

            {canManageTeachers && (
              <button
                id="btn-cadastrar-professor"
                onClick={() => setIsModalOpen(true)}
                className="flex-1 md:flex-initial min-h-[42px] bg-[#E05A4F] hover:brightness-95 text-white font-bold text-xs px-5 py-2.5 rounded-full transition-all duration-200 cursor-pointer active:scale-95 flex items-center justify-center gap-2"
              >
                <Plus className="w-4 h-4" />
                <span>Registar</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile Native Cards List (< 768px) */}
        <div className="md:hidden space-y-3">
          {safeArray(paginatedTeachers).length === 0 ? (
            <div className="rounded-[16px] bg-[#FFFFFF] border border-[#E1E3E8] p-8 text-center">
              <Users className="w-8 h-8 text-[#5F6368]/50 mx-auto mb-2" />
              <p className="text-[14px] font-semibold text-[#1F1F1F]">Nenhum professor encontrado</p>
            </div>
          ) : (
            <>
              {safeArray(paginatedTeachers).map((teacher) => {
                const roleProf = getSubdirectorRoleProfile(teacher);
                const rowAssignments = roleProf.isNonTeaching
                  ? []
                  : getEffectiveTeacherAssignments(teacher);
                const hasNoTurma = !roleProf.isNonTeaching && rowAssignments.length === 0;
                const isIncomplete = !roleProf.isNonTeaching && !isTeacherRecordComplete(teacher);
                return (
                  <article
                    key={teacher?.id}
                    className="rounded-[16px] bg-[#FFFFFF] border border-[#E1E3E8] p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="min-w-0 flex-1">
                        <h4 className="text-[16px] font-semibold text-[#1F1F1F] leading-snug inline-flex items-center gap-1.5 flex-wrap">
                          <span className="break-words">{teacher?.name || 'Docente'}</span>
                          <VerifiedBadge
                            entity={teacher}
                            category={roleProf.isNonTeaching ? 'subdirector' : 'teacher_complete'}
                            size={15}
                          />
                        </h4>
                      </div>
                      <span
                        className={`shrink-0 inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                          roleProf.isNonTeaching
                            ? 'bg-[#F3F5F8] text-[#5F6368]'
                            : hasNoTurma
                              ? 'bg-[#FDECEB] text-[#C94237]'
                              : 'bg-[#F3F5F8] text-[#1F1F1F]'
                        }`}
                      >
                        {roleProf.isNonTeaching
                          ? 'Directivo'
                          : hasNoTurma
                            ? 'Sem turma'
                            : `${rowAssignments[0]?.gradeClass || teacher?.gradeClass}, ${rowAssignments[0]?.turma || teacher?.turma}`}
                      </span>
                    </div>

                    <div className="space-y-1 text-[13px] text-[#5F6368] leading-snug">
                      <p className="font-medium text-[#1F1F1F]/80 truncate">
                        {roleProf.isNonTeaching ? roleProf.cargoLabel : teacher?.subject || 'Ensino Geral'}
                      </p>
                      <p className="truncate">
                        {roleProf.isNonTeaching ? roleProf.gabinete : teacher?.room || 'Sala a definir'}, Turno {teacher?.shift || 'Manhã'}
                      </p>
                      <p className="truncate tabular-nums">
                        {teacher?.phone ? `Tel: ${teacher.phone}, ` : ''}Assiduidade: {teacher?.presenceRate || 98.5}%
                      </p>
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-[#E1E3E8]/70">
                      {!roleProf.isNonTeaching && (
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(teacher, 'alocacao')}
                          className="flex-1 min-h-[44px] px-3 rounded-[12px] bg-[#E05A4F] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4 shrink-0" />
                          <span>{hasNoTurma ? 'Dar Turma' : 'Turmas'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleOpenFullDossier(teacher)}
                        className={`${roleProf.isNonTeaching ? 'flex-1' : ''} min-h-[44px] px-3.5 rounded-[12px] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                          isIncomplete
                            ? 'bg-[#FDECEB] text-[#C94237]'
                            : 'bg-[#F3F5F8] text-[#1F1F1F]'
                        }`}
                      >
                        <GraduationCap className="w-4 h-4 shrink-0" />
                        <span>{isIncomplete ? 'Completar' : 'Dossiê'}</span>
                      </button>
                      {canDeleteTeachers && (
                        <button
                          type="button"
                          onClick={() => setTeacherToDelete(teacher)}
                          className="min-h-[44px] min-w-[44px] rounded-[12px] bg-[#FDECEB] text-[#C94237] inline-flex items-center justify-center cursor-pointer"
                          aria-label={`Apagar ${teacher?.name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
              <PaginationControls
                currentPage={currentPage}
                totalItems={filteredTeachers.length}
                pageSize={PAGE_SIZE}
                onPageChange={setCurrentPage}
                itemLabel="professores"
              />
            </>
          )}
        </div>

        {/* DESKTOP VIEW (>= 768px): MODO 1 TABELA OU MODO 2 DETALHADO */}
        <div className="hidden md:block">
        {viewMode === 'table' ? (
          <div className="bg-white rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-[#E8E8ED] bg-[#F8F9FA] flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-[#232529] tabular-nums">
                Quadro Docente ({teachingOnlyFilteredTeachers.length} {teachingOnlyFilteredTeachers.length === 1 ? 'docente' : 'docentes'}
                {nonTeachingFilteredCount > 0 ? `, ${nonTeachingFilteredCount} direcção/admin` : ''})
              </h3>
              <span className="text-xs text-[#6E6E73]">
                {schoolName}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-[#F8F9FA] border-b border-[#E8E8ED] text-[11px] font-semibold text-[#6E6E73]">
                    <th className="py-3 px-4">Professor(a)</th>
                    <th className="py-3 px-4">Disciplina</th>
                    <th className="py-3 px-4">Classe & Turma</th>
                    <th className="py-3 px-4">Sala & Local</th>
                    <th className="py-3 px-4">Turno</th>
                    <th className="py-3 px-4">Assiduidade</th>
                    <th className="py-3 px-4 text-right">Acções</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E8ED]">
                  {paginatedTeachers.map((teacher) => {
                    const roleProf = getSubdirectorRoleProfile(teacher);
                    const rowAssignments = roleProf.isNonTeaching
                      ? []
                      : getEffectiveTeacherAssignments(teacher);
                    const hasNoTurma = !roleProf.isNonTeaching && rowAssignments.length === 0;
                    return (
                    <tr key={teacher.id} className="hover:bg-[#F8F9FA] transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-[#F3F5F8] text-[#232529] flex items-center justify-center font-bold text-xs shrink-0">
                            {teacher.name.charAt(0).toUpperCase()}
                          </div>
                          <div className="space-y-0.5 min-w-0">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-[#232529]">
                              <span className="truncate">{teacher.name}</span>
                              <VerifiedBadge
                                entity={teacher}
                                category={roleProf.isNonTeaching ? 'subdirector' : 'teacher_complete'}
                                size={15}
                              />
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {teacher.phone && (
                                <span className="text-[11px] text-[#6E6E73] tabular-nums">{teacher.phone}</span>
                              )}
                              <TeacherAccountStatusBadge teacher={teacher} compact />
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-medium text-[#232529]">
                        {roleProf.isNonTeaching ? roleProf.cargoLabel : teacher.subject}
                      </td>
                      <td className="py-3.5 px-4">
                        {roleProf.isNonTeaching ? (
                          <div>
                            <span className="text-xs font-semibold text-[#383B42] block">
                              Cargo Directivo (Sem Turma)
                            </span>
                            <span className="text-[11px] text-[#6E6E73] block">{roleProf.areaAtuacao}</span>
                          </div>
                        ) : hasNoTurma ? (
                          <span className="text-xs font-medium text-[#E05A4F]">
                            Sem turma atribuída
                          </span>
                        ) : (
                          <>
                            <span className="font-semibold text-[#232529] block">{rowAssignments[0].gradeClass}</span>
                            <span className="text-[11px] text-[#6E6E73]">{rowAssignments[0].turma}</span>
                            {rowAssignments.length > 1 && (
                              <div className="flex flex-wrap gap-x-2 text-[11px] text-[#6E6E73] mt-0.5">
                                {rowAssignments.slice(1).map((asg, i) => (
                                  <span key={asg.id || i}>+{asg.gradeClass} ({asg.turma})</span>
                                ))}
                              </div>
                            )}
                          </>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="font-medium text-[#232529] block">
                          {roleProf.isNonTeaching ? roleProf.gabinete : teacher.room}
                        </span>
                        <span className="text-[11px] text-[#6E6E73]">{teacher.location}</span>
                      </td>
                      <td className="py-3.5 px-4 text-xs font-medium text-[#383B42]">
                        {teacher.shift}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="font-semibold text-[#232529] tabular-nums">
                          {teacher.presenceRate || 98.5}%
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTeacherId(teacher.id);
                              setViewMode('cards');
                            }}
                            className="p-2 text-[#6E6E73] hover:text-[#232529] hover:bg-[#F3F5F8] rounded-full transition-colors cursor-pointer"
                            title="Ver Ficha Detalhada"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {roleProf.isNonTeaching ? (
                            <span
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#F3F5F8] text-[#6E6E73] text-[11px] font-semibold"
                              title="Subdirectores e Secretários não leccionam turmas"
                            >
                              Cargo Directivo
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleOpenEditModal(teacher, 'alocacao')}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-xs font-semibold transition-all cursor-pointer"
                              title="Escolher ou alterar a turma deste professor"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>{hasNoTurma ? 'Dar Turma' : 'Mudar Turma'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenFullDossier(teacher)}
                            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                              !roleProf.isNonTeaching && !isTeacherRecordComplete(teacher)
                                ? 'bg-[#E05A4F]/10 hover:bg-[#E05A4F]/15 text-[#E05A4F]'
                                : 'bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529]'
                            }`}
                            title={
                              !roleProf.isNonTeaching && !isTeacherRecordComplete(teacher)
                                ? 'Completar dossiê de 8 etapas para verificar este docente'
                                : 'Dossiê de 8 Etapas (SIGE)'
                            }
                          >
                            <GraduationCap className={`w-3.5 h-3.5 ${!roleProf.isNonTeaching && !isTeacherRecordComplete(teacher) ? 'text-[#E05A4F]' : 'text-[#6E6E73]'}`} />
                            <span className="hidden sm:inline">
                              {!roleProf.isNonTeaching && !isTeacherRecordComplete(teacher) ? 'Completar' : 'Dossiê'}
                            </span>
                          </button>
                          {canDeleteTeachers && (
                            <button
                              type="button"
                              onClick={() => setTeacherToDelete(teacher)}
                              className="p-2 text-[#6E6E73] hover:text-[#E05A4F] hover:bg-[#E05A4F]/10 rounded-full transition-colors cursor-pointer"
                              title="Apagar do Quadro"
                            >
                              <Trash2 className="w-4 h-4" />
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
            <div className="px-4 pb-4">
              <PaginationControls
                currentPage={currentPage}
                totalItems={filteredTeachers.length}
                pageSize={PAGE_SIZE}
                onPageChange={setCurrentPage}
                itemLabel="professores"
              />
            </div>
          </div>
        ) : !currentTeacher ? (
          <div className="bg-white rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-10 text-center">
            <Users className="w-8 h-8 text-[#6E6E73]/50 mx-auto mb-2" />
            <p className="text-sm font-bold text-[#232529]">Nenhum professor registado</p>
          </div>
        ) : (
          <>
        {/* Quick Teacher Selector */}
        <div className="mb-6 flex items-center gap-1.5 overflow-x-auto pb-2 scrollbar-none">
          <span className="text-xs font-medium text-[#6E6E73] shrink-0 mr-1">
            Docente:
          </span>
          {paginatedTeachers.map((t) => (
            <button
              key={t.id}
              onClick={() => setSelectedTeacherId(t.id)}
              className={`text-xs px-3.5 py-1.5 rounded-full font-semibold transition-colors whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 ${
                currentTeacher?.id === t.id
                  ? 'bg-[#E05A4F] text-white shadow-[0_4px_12px_rgba(224, 90, 79,0.22)]'
                  : 'bg-white text-[#383B42] ring-1 ring-[#E8E8ED] hover:bg-[#F3F5F8]'
              }`}
            >
              <span>{t.name}</span>
              <VerifiedBadge
                entity={t}
                category={isSubdirectorOrNonTeachingRole(t) ? 'subdirector' : 'teacher_complete'}
                size={13}
                onBrand={currentTeacher?.id === t.id}
              />
            </button>
          ))}
        </div>

        {/* Informações do Docente */}
        {(() => {
          const currentRoleProfile = getSubdirectorRoleProfile(currentTeacher);
          const isCurrentSubdirector = currentRoleProfile.isNonTeaching;
          return (
        <div className="bg-white rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 sm:p-6 mb-6 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-5 border-b border-[#E8E8ED]">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-[#232529]">
                {isCurrentSubdirector
                  ? `${currentRoleProfile.cargoLabel}`
                  : 'Ficha do Docente'}
              </h3>
              <TeacherAccountStatusBadge teacher={currentTeacher} showPercent />
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {!isCurrentSubdirector && (
                <button
                  id="btn-editar-docente-selecionado"
                  type="button"
                  onClick={() => currentTeacher && handleOpenEditModal(currentTeacher, 'alocacao')}
                  className="sigre-icon-btn inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-xs font-semibold transition-all cursor-pointer"
                  title="Distribuir e Redefinir Turmas, Sala e Horários do Professor"
                >
                  <Edit3 className="w-3.5 h-3.5 shrink-0" />
                  <span>Distribuir Turmas</span>
                </button>
              )}
              <button
                id="btn-editar-dossie-docente-selecionado"
                type="button"
                onClick={() => currentTeacher && handleOpenFullDossier(currentTeacher)}
                className="sigre-icon-btn inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] text-xs font-semibold transition-colors cursor-pointer"
                title="Re-editar Dossiê de 8 Etapas (SIGE/MED) com Habilitações e Documentação"
              >
                <GraduationCap className="w-3.5 h-3.5 text-[#6E6E73] shrink-0" />
                <span>Dossiê</span>
              </button>
              {canDeleteTeachers && (
                <button
                  id="btn-apagar-docente-selecionado"
                  type="button"
                  onClick={() => currentTeacher && setTeacherToDelete(currentTeacher)}
                  className="sigre-icon-btn inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#E05A4F]/10 hover:bg-[#E05A4F]/15 text-[#E05A4F] text-xs font-semibold transition-colors cursor-pointer"
                  title="Apagar do Quadro"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Apagar</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-y-4 gap-x-5">
            {/* 1. Nome */}
            <div className="flex flex-col min-w-0">
              <span className="text-[11px] font-semibold text-[#6E6E73] mb-1 truncate">
                Nome
              </span>
              <span className="text-sm font-bold text-[#232529] break-words inline-flex items-center gap-1.5">
                <span>{currentTeacher.name}</span>
                <VerifiedBadge
                  entity={currentTeacher}
                  category={isCurrentSubdirector ? 'subdirector' : 'teacher_complete'}
                  size={16}
                />
              </span>
            </div>

            {/* 2. Escola */}
            <div className="flex flex-col min-w-0">
              <span className="text-[11px] font-semibold text-[#6E6E73] mb-1 truncate">
                Escola
              </span>
              <span className="text-sm font-bold text-[#232529] leading-snug break-words">
                {currentTeacher.schoolName || schoolName}
              </span>
            </div>

            {/* 3. Classe ou Área */}
            <div className="flex flex-col min-w-0">
              <span className="text-[11px] font-semibold text-[#6E6E73] mb-1 truncate">
                {isCurrentSubdirector ? 'Área' : 'Classe'}
              </span>
              <span className="text-sm font-bold text-[#232529] break-words">
                {isCurrentSubdirector ? currentRoleProfile.areaAtuacao : currentTeacher.gradeClass || '---'}
              </span>
            </div>

            {/* 4. Sala ou Gabinete */}
            <div className="flex flex-col min-w-0">
              <span className="text-[11px] font-semibold text-[#6E6E73] mb-1 truncate">
                {isCurrentSubdirector ? 'Gabinete' : 'Sala'}
              </span>
              <span className="text-sm font-bold text-[#232529] break-words">
                {isCurrentSubdirector ? currentRoleProfile.gabinete : currentTeacher.room || '---'}
              </span>
            </div>

            {/* 5. Turma */}
            <div className="flex flex-col min-w-0">
              <span className="text-[11px] font-semibold text-[#6E6E73] mb-1 truncate">
                Turma
              </span>
              <span className={`text-sm font-bold break-words ${isCurrentSubdirector ? 'text-[#6E6E73]' : 'text-[#232529]'}`}>
                {isCurrentSubdirector ? 'Sem Turma' : currentTeacher.turma || '—'}
              </span>
            </div>

            {/* 6. Director */}
            <div className="flex flex-col min-w-0">
              <span className="text-[11px] font-semibold text-[#6E6E73] mb-1 truncate">
                Director
              </span>
              <span className="text-sm font-bold text-[#232529] leading-tight break-words">
                {currentTeacher.directorName || directorName}
              </span>
            </div>

            {/* 7. Localização */}
            <div className="flex flex-col min-w-0">
              <span className="text-[11px] font-semibold text-[#6E6E73] mb-1 truncate">
                Localização
              </span>
              <span className="text-sm font-bold text-[#232529] leading-tight break-words">
                {currentTeacher.location || '---'}
              </span>
            </div>
          </div>

          {/* Lista de Turmas (para Professores) OU Competências Institucionais (para Subdirectores) */}
          {isCurrentSubdirector ? (
            <div className="mt-5 pt-4 border-t border-[#E8E8ED]">
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-[11px] font-semibold text-[#232529]">
                    Competências ({currentRoleProfile.cargoLabel})
                  </span>
                  <span className="text-[11px] font-medium text-[#6E6E73]">
                    {currentRoleProfile.funcoesResumo}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 mt-1">
                  {currentRoleProfile.atribuicoesList.map((atrib, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1 rounded-full bg-[#F3F5F8] text-[#232529]"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-[#6E6E73] shrink-0" />
                      <span>{atrib}</span>
                    </span>
                  ))}
                </div>
              </div>
            </div>
          ) : (() => {
            const currentAsgs = getEffectiveTeacherAssignments(currentTeacher);
            return (
            <div className="mt-5 pt-4 border-t border-[#E8E8ED] flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-[#6E6E73]">
                  Turmas:
                </span>
                {currentAsgs.length === 0 ? (
                  <span className="text-xs font-medium text-[#E05A4F]">
                    Nenhuma turma atribuída
                  </span>
                ) : (
                  currentAsgs.map((asg, idx) => (
                    <span
                      key={asg.id || idx}
                      className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1 rounded-full bg-[#F3F5F8] text-[#232529]"
                    >
                      <span>{asg.gradeClass}</span>
                      <span>{asg.turma}</span>
                      <span className="text-[11px] text-[#6E6E73]">
                        ({asg.room}, {asg.shift})
                      </span>
                    </span>
                  ))
                )}
              </div>
              <button
                type="button"
                onClick={() => handleOpenEditModal(currentTeacher, 'alocacao')}
                className="px-4 py-2 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-xs font-semibold transition-all cursor-pointer"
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
          <div className="lg:col-span-4 bg-white rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 sm:p-6 flex flex-col justify-between min-h-[300px] overflow-hidden min-w-0">
            <div>
              <div className="pb-4 mb-4 border-b border-[#E8E8ED]">
                <h4 className="text-sm font-bold text-[#232529]">
                  Presença Docente
                </h4>
              </div>

              <div className="space-y-4 pt-2">
                <div>
                  <span className="text-[11px] font-semibold text-[#6E6E73] mb-1 block">
                    Taxa Mensal de Presença
                  </span>
                  <div className="flex items-baseline gap-1.5 tabular-nums">
                    <span className="text-4xl sm:text-5xl font-bold text-[#232529] tracking-tight font-display">
                      {currentTeacher.presenceRate || 0}%
                    </span>
                    <span className="text-xs text-[#6E6E73] font-semibold">Registado</span>
                  </div>
                </div>

                <div className="pt-4 border-t border-[#E8E8ED] space-y-2 tabular-nums">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#6E6E73] font-medium">Aulas Previstas:</span>
                    <span className="font-semibold text-[#232529]">{currentTeacher.schedule?.length || 0} aulas</span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#6E6E73] font-medium">Aulas Ministradas:</span>
                    <span className="font-semibold text-[#232529]">{currentTeacher.schedule?.length || 0} aulas</span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#6E6E73] font-medium">Faltas Justificadas:</span>
                    <span className="font-semibold text-[#383B42]">0 aulas</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-[#E8E8ED]">
              <span className="inline-flex items-center text-[11px] font-semibold px-3 py-1.5 rounded-full bg-[#F3F5F8] text-[#232529] w-full justify-center">
                Cumprimento do Calendário Escolar
              </span>
            </div>
          </div>

          {/* Horário das Aulas */}
          {(() => {
            const liveSchedule = normalizeTeacherSchedule(currentTeacher.schedule);
            const weeklyHours = computeTotalWeeklyHours(liveSchedule);
            return (
              <div className="lg:col-span-8 bg-white rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 sm:p-6 flex flex-col justify-between min-h-[300px] overflow-hidden min-w-0">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b border-[#E8E8ED] min-w-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-[#F3F5F8] text-[#E05A4F] flex items-center justify-center shrink-0">
                        <Clock className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-sm font-bold text-[#1F1F1F] truncate">
                          Horário das Aulas
                        </h4>
                        <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#5F6368] min-w-0">
                          <span className="truncate">{currentTeacher.name}</span>
                          <span>—</span>
                          <span>{currentTeacher.gradeClass}</span>
                          {currentTeacher.room && currentTeacher.room !== 'A definir' && (
                            <>
                              <span>—</span>
                              <span>{currentTeacher.room}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    {canManageTeachers && (
                      <button
                        type="button"
                        onClick={() => currentTeacher && handleOpenEditModal(currentTeacher, 'horario')}
                        className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-1.5 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1F1F1F] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                        title="Editar Grade Semanal e Tempos Lectivos"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-[#5F6368] shrink-0" />
                        <span>{liveSchedule.length > 0 ? 'Editar Horário' : 'Atribuir Horário'}</span>
                      </button>
                    )}
                  </div>

                  {liveSchedule.length === 0 ? (
                    <div className="rounded-[20px] border border-dashed border-[#E1E3E8] bg-[#F8F9FA] p-6 sm:p-8 text-center space-y-2">
                      <p className="text-sm font-semibold text-[#1F1F1F]">
                        Ainda sem horário atribuído
                      </p>
                      <p className="text-xs text-[#5F6368] max-w-md mx-auto">
                        Adicione dias, turnos, turmas e salas reais para que este docente veja o horário em tempo real no seu perfil.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                      {liveSchedule.map((item, idx) => (
                        <div
                          key={item.id || `${item.day}-${item.period}-${idx}`}
                          className="bg-[#F8F9FA] hover:bg-[#F3F5F8] rounded-[16px] p-3.5 border border-[#E1E3E8] transition-colors overflow-hidden min-w-0 flex flex-col justify-between gap-2"
                        >
                          <div>
                            <div className="flex items-baseline justify-between gap-2 text-xs mb-1 min-w-0">
                              <span className="font-bold text-[#C94237] truncate">{item.day}</span>
                              <span className="text-[#1F1F1F] text-[11px] font-mono font-semibold tabular-nums shrink-0">
                                {item.period}
                              </span>
                            </div>
                            <div className="font-bold text-xs text-[#1F1F1F] leading-snug break-words">
                              {item.subject}
                            </div>
                          </div>
                          <div className="text-[11px] text-[#5F6368] flex flex-wrap items-center gap-x-1.5 pt-2 border-t border-[#E1E3E8]/80">
                            {item.gradeClass && item.turma && (
                              <>
                                <span className="font-medium text-[#1F1F1F]/80">
                                  {item.gradeClass}, {item.turma}
                                </span>
                                <span>—</span>
                              </>
                            )}
                            <span>{item.room}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-5 pt-3.5 border-t border-[#E8E8ED] flex flex-wrap items-center justify-between text-xs text-[#5F6368] gap-2 tabular-nums">
                  <span className="font-medium">
                    Carga horária: <strong className="text-[#1F1F1F]">{formatWeeklyHours(weeklyHours)}</strong>
                    {liveSchedule.length > 0 && `, ${liveSchedule.length} ${liveSchedule.length === 1 ? 'aula' : 'aulas'}`}
                  </span>
                  <span className="font-medium text-[#1F1F1F]">
                    Disciplina principal: <strong className="text-[#C94237]">{currentTeacher.subject}</strong>
                  </span>
                </div>
              </div>
            );
          })()}
        </div>
          </>
        )}
        </div>
        </>
        )}
      </div>

      {/* Modal: Validação de Candidatura Específica do Professor */}
      {selectedApplication && (
        <Suspense fallback={<ModalLoadingSkeleton label="A abrir candidatura docente..." />}>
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
        </Suspense>
      )}

      {/* Modal da Direção: Edição de Alocação, Sala, Turma e Grade de Horários */}
      {isEditModalOpen && (
        <Suspense fallback={<ModalLoadingSkeleton label="A abrir edição do professor..." />}>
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
        </Suspense>
      )}

      {/* Modal Ministerial de 8 Etapas: Dossiê e Re-edição Completa (estritamente bloqueado à escola activa) */}
      {isFullDossierModalOpen && dossierToEdit && (
        <Suspense fallback={<ModalLoadingSkeleton label="A abrir dossiê docente..." />}>
          <TeacherRegistrationModal
            isOpen={isFullDossierModalOpen}
            onClose={() => {
              setIsFullDossierModalOpen(false);
              setDossierToEdit(null);
            }}
            initialData={dossierToEdit}
            defaultSchoolName={schoolName || currentUser?.schoolName || ''}
            defaultSchoolId={schoolId || currentUser?.schoolId}
            schools={propSchools && propSchools.length > 0 ? propSchools : getRegisteredSchoolsFromStorage()}
            lockSchool={true}
            defaultMunicipality="Quêssua"
            defaultProvince="Malanje"
            authorName={directorName}
            onSuccess={(savedData) => {
              handleFullDossierSuccess(savedData);
              setIsFullDossierModalOpen(false);
              setDossierToEdit(null);
            }}
          />
        </Suspense>
      )}

      {/* Registration Modal para Novos Cadastros (estritamente bloqueado à escola activa) */}
      {isModalOpen && (
        <Suspense fallback={<ModalLoadingSkeleton label="A abrir formulário de registo..." />}>
          <DirectorRegistrationModal
            isOpen={isModalOpen}
            onClose={() => setIsModalOpen(false)}
            entityType="professores"
            onSuccess={handleCreateSuccess}
            schoolName={schoolName || currentUser?.schoolName || ''}
            schoolId={schoolId || currentUser?.schoolId}
            schools={propSchools && propSchools.length > 0 ? propSchools : getRegisteredSchoolsFromStorage()}
            lockSchool={true}
            directorName={directorName}
          />
        </Suspense>
      )}

      {/* Modal de Confirmação de Exclusão de Professor */}
      <ConfirmDestructiveAction
        isOpen={Boolean(teacherToDelete)}
        onClose={() => setTeacherToDelete(null)}
        onConfirm={handleConfirmDeleteTeacher}
        title="Apagar Professor(a) do Quadro?"
        description={
          teacherToDelete
            ? `Tem a certeza que deseja apagar o registo de ${teacherToDelete.name}? Esta acção remove o docente do quadro da escola e liberta o respectivo número do BI para novo registo se necessário.`
            : ''
        }
        confirmLabel="Confirmar e Apagar"
      />

      {/* Mobile Advanced Filters Sheet (< 768px) */}
      <NativeBottomSheet
        isOpen={isMobileFilterSheetOpen}
        onClose={() => setIsMobileFilterSheetOpen(false)}
        title="Filtrar Professores"
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-[13px] font-semibold text-[#1F1F1F]">Turno</label>
            <div className="grid grid-cols-3 gap-2">
              {(['all', 'Manhã', 'Tarde'] as const).map((shift) => (
                <button
                  key={shift}
                  type="button"
                  onClick={() => setFilterShift(shift)}
                  className={`min-h-[44px] px-3 rounded-[12px] text-[13px] font-semibold border cursor-pointer ${
                    filterShift === shift
                      ? 'bg-[#FDECEB] border-[#E05A4F] text-[#C94237]'
                      : 'bg-[#FFFFFF] border-[#E1E3E8] text-[#1F1F1F]'
                  }`}
                >
                  {shift === 'all' ? 'Todos' : shift}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[13px] font-semibold text-[#1F1F1F]">Estado do Dossiê</label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'all', label: 'Todos' },
                { id: 'parcial', label: 'Por completar' },
                { id: 'completa', label: 'Verificados' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCompletenessFilter(opt.id as any)}
                  className={`min-h-[44px] px-2.5 rounded-[12px] text-[13px] font-semibold border cursor-pointer ${
                    completenessFilter === opt.id
                      ? 'bg-[#FDECEB] border-[#E05A4F] text-[#C94237]'
                      : 'bg-[#FFFFFF] border-[#E1E3E8] text-[#1F1F1F]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center justify-between min-h-[48px] px-3.5 rounded-[12px] bg-[#F3F5F8] cursor-pointer">
            <span className="text-[14px] font-medium text-[#1F1F1F]">Apenas sem turma atribuída</span>
            <input
              type="checkbox"
              checked={onlyUnassignedFilter}
              onChange={(e) => setOnlyUnassignedFilter(e.target.checked)}
              className="w-5 h-5 accent-[#E05A4F]"
            />
          </label>

          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setFilterShift('all');
                setCompletenessFilter('all');
                setOnlyUnassignedFilter(false);
                setIsMobileFilterSheetOpen(false);
              }}
              className="flex-1 min-h-[44px] rounded-[12px] bg-[#F3F5F8] text-[14px] font-semibold text-[#1F1F1F] cursor-pointer"
            >
              Limpar
            </button>
            <button
              type="button"
              onClick={() => setIsMobileFilterSheetOpen(false)}
              className="flex-1 min-h-[44px] rounded-[12px] bg-[#E05A4F] text-[14px] font-semibold text-white cursor-pointer"
            >
              Aplicar
            </button>
          </div>
        </div>
      </NativeBottomSheet>
    </div>
  );
});
