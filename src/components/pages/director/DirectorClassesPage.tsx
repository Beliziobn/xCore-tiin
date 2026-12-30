import React, { Suspense, useState, useMemo, useEffect } from 'react';
import { Search, Plus, Filter, BookOpen, ChevronDown, CheckCircle2, Award, FileDown, Pencil, Trash2 } from 'lucide-react';
import { Hero } from '../../Hero';
import { directorTeachersData as initialTeachers } from '../../../data/directorData';
import { lazyWithChunkRetry } from '../../../utils/runtimeRecovery';
import {
  loadDirectorRegistrationModalWrapper,
  loadRoomRegistrationModal,
  loadTurmaStudentListPdfModal,
} from '../../../utils/routePrefetch';
import { ModalLoadingSkeleton } from '../../common/ViewSkeletons';
import type { AdminTeacher, DirectorClass, DirectorTeacher, UserAccount } from '../../../types';
import { MobileFilterChips } from '../../mobile-native/MobileFilterChips';
import { safeArray, safeTrim } from '../../../utils/gradeDataSanitizer';
import {
  DeleteTurmaConfirmModal,
  type DeleteTurmaTarget,
} from '../../modals/DeleteTurmaConfirmModal';

const DirectorRegistrationModal = lazyWithChunkRetry(loadDirectorRegistrationModalWrapper);
const RoomRegistrationModal = lazyWithChunkRetry(loadRoomRegistrationModal);
const TurmaStudentListPdfModal = lazyWithChunkRetry(loadTurmaStudentListPdfModal);
import { StatCardItem } from '../../StatCardItem';
import { MAX_TURMA_CAPACITY } from '../../../data/classesConfig';
import {
  getDisciplinasForClass,
  getGradingScaleForClass,
} from '../../../utils/miniPautaStorage';
import { saveClassToFirestore } from '../../../utils/firestoreSync';
import { subscribeSigreBroadcast } from '../../../utils/realtimeBroadcast';
import { isSupabaseConfigured } from '../../../supabase';
import {
  DEFAULT_PERIODOS_BASE,
  savePeriodoToSupabase,
  saveTurmaToSupabase,
} from '../../../services/pedagogicalSupabaseService';
import {
  DEFAULT_ANO_LECTIVO,
  DEFAULT_TURMA_CAPACITY,
  buildDeterministicRoomId,
  buildDeterministicTurmaId,
  fetchRealRoomsAndTurmas,
  getCachedRealRooms,
  getCachedRealTurmas,
  inferModalidadeFromClasse,
  normalizeDesignacao,
  normalizeTurno,
  resolveTurmaRegimePedagogico,
  saveRealRoomConfirmed,
  saveRealTurmaConfirmed,
  type RealSchoolTurma,
} from '../../../services/schoolStructureService';
import {
  getRegimePedagogicoShortLabel,
  isFifthOrSixthClass,
  type RegimePedagogico,
} from '../../../data/educationStructure';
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
import { getSchoolCargoProfile, hasSchoolCargoCapability } from '../../../utils/roleCargoService';
import { CargoReadOnlyBanner } from '../../common/CargoReadOnlyBanner';

interface DirectorClassesPageProps {
  onOpenGetStarted: () => void;
  isLoggedIn?: boolean;
  onNavigateToPautas?: (classe?: string, turma?: string, regimePedagogico?: RegimePedagogico) => void;
  onTeacherUpdated?: (teacher: AdminTeacher) => void;
  schoolName?: string;
  currentUser?: UserAccount | null;
}

export const DirectorClassesPage: React.FC<DirectorClassesPageProps> = React.memo(({
  onOpenGetStarted,
  isLoggedIn,
  onNavigateToPautas,
  onTeacherUpdated,
  schoolName = '',
  currentUser = null,
}) => {
  const canManageClasses = !currentUser || hasSchoolCargoCapability(currentUser, 'canManageClasses');
  const canDeleteClasses = !currentUser || hasSchoolCargoCapability(currentUser, 'canDeleteSchoolRecords');
  const classCargoLabel = currentUser
    ? currentUser.cargoTitle || getSchoolCargoProfile(currentUser).shortLabel
    : undefined;
  const [classesList, setClassesList] = useState<DirectorClass[]>(() =>
    safeArray<DirectorClass>(getOrInitializeSchoolClasses(schoolName))
  );
  const [selectedClassId, setSelectedClassId] = useState<string>(classesList[0]?.id || '');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCycle, setFilterCycle] = useState<string>('all');
  const [filterDropdownOpen, setFilterDropdownOpen] = useState(false);
  const [classDetailRegime, setClassDetailRegime] = useState<'REGIME_REGULAR' | 'MONODOCENCIA_ASSISTIDA'>('REGIME_REGULAR');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingRealTurma, setEditingRealTurma] = useState<RealSchoolTurma | null>(null);
  const [deleteTurmaTarget, setDeleteTurmaTarget] = useState<DeleteTurmaTarget | null>(null);
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);
  const [pdfModalClass, setPdfModalClass] = useState<string>('');
  const [pdfModalTurma, setPdfModalTurma] = useState<string>('');
  const [redefineToast, setRedefineToast] = useState<string | null>(null);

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
    let active = true;
    const nextClasses = getOrInitializeSchoolClasses(schoolName);
    setClassesList(nextClasses);
    setSelectedClassId((prev) =>
      nextClasses.some((c) => c.id === prev) ? prev : nextClasses[0]?.id || ''
    );

    // Sincronizar salas e turmas reais (Minhas Salas / servidor) para refletir em Minhas Classes
    void fetchRealRoomsAndTurmas(currentUser?.schoolId, schoolName, DEFAULT_ANO_LECTIVO)
      .then(() => {
        if (!active) return;
        const refreshed = getOrInitializeSchoolClasses(schoolName);
        setClassesList(refreshed);
        setSelectedClassId((prev) =>
          refreshed.some((c) => c.id === prev) ? prev : refreshed[0]?.id || ''
        );
      })
      .catch(() => undefined);

    let syncTimer: ReturnType<typeof setTimeout> | null = null;
    const handleSync = () => {
      if (syncTimer) clearTimeout(syncTimer);
      syncTimer = setTimeout(() => {
        syncTimer = null;
        if (!active) return;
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
      }, 160);
    };
    window.addEventListener('sigre-data-synced', handleSync);
    window.addEventListener('sigre-school-structure-updated', handleSync);
    window.addEventListener('ucore-teachers-updated', handleSync);
    window.addEventListener('ucore-students-updated', handleSync);
    window.addEventListener('storage', handleSync);
    const unsubBroadcast = subscribeSigreBroadcast((ev) => {
      if (ev?.data?.type === 'TEACHER_ASSIGNMENTS_UPDATED') {
        handleSync();
      }
    });
    return () => {
      active = false;
      if (syncTimer) clearTimeout(syncTimer);
      window.removeEventListener('sigre-data-synced', handleSync);
      window.removeEventListener('sigre-school-structure-updated', handleSync);
      window.removeEventListener('ucore-teachers-updated', handleSync);
      window.removeEventListener('ucore-students-updated', handleSync);
      window.removeEventListener('storage', handleSync);
      unsubBroadcast();
    };
  }, [schoolName, currentUser?.schoolId]);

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
          directorName: 'Director de Escola',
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
      authorName: 'Director de Escola',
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
            phone: updatedT.phone || '',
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

    // Sincronizar o professor atribuído também na turma real de "Minhas Salas" (schoolStructureService)
    try {
      const targetClsNorm = normalizeClasseName(params.gradeClass);
      const targetTurmaNorm = normalizeTurmaName(params.turma);
      const cachedTurmas = getCachedRealTurmas(currentUser?.schoolId, schoolName, DEFAULT_ANO_LECTIVO);
      const matchingRealTurma = cachedTurmas.find(
        (rt) =>
          normalizeClasseName(rt.classe) === targetClsNorm &&
          normalizeTurmaName(rt.nome || rt.designacao) === targetTurmaNorm
      );
      if (matchingRealTurma) {
        void saveRealTurmaConfirmed(
          {
            ...matchingRealTurma,
            teacherIds: chosenTeacher ? [chosenTeacher.id] : [],
            teacherNames: chosenTeacher ? [chosenTeacher.name] : [],
          },
          { allowOverwriteExistingId: true }
        ).catch(() => undefined);
      }
    } catch {
      // ignore structure sync error
    }

    setRedefineToast(
      isUnassigning
        ? `Turma ${params.gradeClass} (${params.turma}) desvinculada e disponível para atribuição.`
        : `Turma ${params.gradeClass} (${params.turma}) atribuída exclusivamente ao(à) Prof. ${chosenTeacher!.name}!`
    );
    setTimeout(() => setRedefineToast(null), 4000);
  };

  // Filtered classes
  const safeClassesList = useMemo(() => safeArray<DirectorClass>(classesList), [classesList]);
  const filteredClasses = useMemo(() => {
    const q = safeTrim(searchQuery).toLowerCase();
    return safeClassesList.filter((c) => {
      if (!c) return false;
      const matchesSearch =
        !q ||
        safeTrim(c.name).toLowerCase().includes(q) ||
        safeTrim(c.room).toLowerCase().includes(q) ||
        safeArray<string>(c.teachers).some((t) => safeTrim(t).toLowerCase().includes(q));

      let matchesCycle = true;
      if (filterCycle === 'primario') {
        matchesCycle = ['Iniciação', '1ª Classe', '2ª Classe', '3ª Classe', '4ª Classe'].includes(c.name);
      } else if (filterCycle === 'regular56' || filterCycle === 'coadjuvada') {
        if (!['5ª Classe', '6ª Classe'].includes(c.name)) {
          matchesCycle = false;
        } else {
          const targetRegime = filterCycle === 'regular56' ? 'REGIME_REGULAR' : 'MONODOCENCIA_ASSISTIDA';
          const turmasForClass = safeArray<string>(c.turmas);
          if (turmasForClass.length === 0) {
            matchesCycle = true;
          } else {
            matchesCycle = turmasForClass.some(
              (tName) =>
                resolveTurmaRegimePedagogico({
                  schoolId: currentUser?.schoolId,
                  schoolName,
                  classe: c.name,
                  turma: tName,
                  fallback: 'REGIME_REGULAR',
                }) === targetRegime
            );
          }
        }
      } else if (filterCycle === 'secundario') {
        matchesCycle = ['7ª Classe', '8ª Classe', '9ª Classe', '10ª Classe', '11ª Classe', '12ª Classe', '13ª Classe'].includes(c.name);
      } else if (filterCycle === 'modulo') {
        matchesCycle = c.category === 'modulo' || safeTrim(c.name).startsWith('Módulo');
      } else if (filterCycle === 'praeer') {
        matchesCycle = c.category === 'praeer' || safeTrim(c.name).startsWith('PRAEER');
      }

      return matchesSearch && matchesCycle;
    });
  }, [safeClassesList, searchQuery, filterCycle, currentUser?.schoolId, schoolName]);

  const currentClass =
    safeClassesList.find((c) => c?.id === selectedClassId) || filteredClasses[0] || safeClassesList[0] || null;

  const openEditTurmaModal = (classeName: string, turmaItem: { name: string; shift?: string; room?: string; maxCapacity?: number }) => {
    if (!canManageClasses) return;
    const targetClsNorm = normalizeClasseName(classeName);
    const targetTurmaNorm = normalizeTurmaName(turmaItem?.name || 'Turma A');
    const cachedTurmas = safeArray<RealSchoolTurma>(
      getCachedRealTurmas(currentUser?.schoolId, schoolName, DEFAULT_ANO_LECTIVO)
    );
    const existing = cachedTurmas.find(
      (rt) =>
        normalizeClasseName(rt?.classe) === targetClsNorm &&
        normalizeTurmaName(rt?.nome || rt?.designacao) === targetTurmaNorm
    );
    if (existing) {
      setEditingRealTurma(existing);
      return;
    }
    const modalidade = inferModalidadeFromClasse(targetClsNorm);
    const desig = normalizeDesignacao(targetTurmaNorm);
    const resolvedTurno = normalizeTurno(turmaItem?.shift);
    const resolvedRegime = isFifthOrSixthClass(targetClsNorm)
      ? resolveTurmaRegimePedagogico({
          schoolId: currentUser?.schoolId,
          schoolName,
          classe: targetClsNorm,
          turma: targetTurmaNorm,
          fallback: 'REGIME_REGULAR',
        })
      : undefined;
    const rooms = safeArray(getCachedRealRooms(currentUser?.schoolId, schoolName));
    const roomMatch = rooms.find(
      (r) => safeTrim(r?.nome).toLowerCase() === safeTrim(turmaItem?.room).toLowerCase()
    );
    setEditingRealTurma({
      id: buildDeterministicTurmaId({
        schoolId: currentUser?.schoolId,
        schoolName,
        anoLectivo: DEFAULT_ANO_LECTIVO,
        modalidade,
        classe: targetClsNorm,
        curso: '',
        designacao: desig,
        turno: resolvedTurno,
        regimePedagogico: resolvedRegime,
      }),
      schoolId: currentUser?.schoolId,
      schoolName: schoolName || currentUser?.schoolName || 'Unidade Escolar',
      anoLectivo: DEFAULT_ANO_LECTIVO,
      salaId: roomMatch?.id || '',
      salaNome: roomMatch?.nome || turmaItem?.room || 'Sala 01',
      modalidade,
      classe: targetClsNorm,
      curso: '',
      designacao: desig,
      nome: targetTurmaNorm,
      turno: resolvedTurno,
      capacidadeMaxima: turmaItem?.maxCapacity || DEFAULT_TURMA_CAPACITY,
      ...(resolvedRegime
        ? {
            regimePedagogico: resolvedRegime,
            regime_pedagogico: resolvedRegime,
            nivelEnsino:
              resolvedRegime === 'MONODOCENCIA_ASSISTIDA'
                ? 'primario_monodocencia_assistida'
                : 'primario_regular',
          }
        : {}),
      teacherIds: [],
      teacherNames: [],
      status: 'Ativa',
    });
  };

  const openDeleteTurmaModal = (classeName: string, turmaItem: { name: string; shift?: string; room?: string }) => {
    const targetClsNorm = normalizeClasseName(classeName);
    const targetTurmaNorm = normalizeTurmaName(turmaItem?.name || 'Turma A');
    const cachedTurmas = safeArray<RealSchoolTurma>(
      getCachedRealTurmas(currentUser?.schoolId, schoolName, DEFAULT_ANO_LECTIVO)
    );
    const existing = cachedTurmas.find(
      (rt) =>
        normalizeClasseName(rt?.classe) === targetClsNorm &&
        normalizeTurmaName(rt?.nome || rt?.designacao) === targetTurmaNorm
    );
    const modalidade = inferModalidadeFromClasse(targetClsNorm);
    const desig = normalizeDesignacao(targetTurmaNorm);
    const resolvedTurno = normalizeTurno(turmaItem?.shift);
    const turmaId =
      existing?.id ||
      buildDeterministicTurmaId({
        schoolId: currentUser?.schoolId,
        schoolName,
        anoLectivo: DEFAULT_ANO_LECTIVO,
        modalidade,
        classe: targetClsNorm,
        curso: '',
        designacao: desig,
        turno: resolvedTurno,
        regimePedagogico: isFifthOrSixthClass(targetClsNorm)
          ? resolveTurmaRegimePedagogico({
              schoolId: currentUser?.schoolId,
              schoolName,
              classe: targetClsNorm,
              turma: targetTurmaNorm,
              fallback: 'REGIME_REGULAR',
            })
          : undefined,
      });
    setDeleteTurmaTarget({
      turmaId,
      classe: targetClsNorm,
      turmaName: targetTurmaNorm,
      shift: existing?.turno || resolvedTurno,
      room: existing?.salaNome || turmaItem?.room,
      schoolId: existing?.schoolId || currentUser?.schoolId,
      schoolName: existing?.schoolName || schoolName || currentUser?.schoolName,
    });
  };

  const handleCreateSuccess = (newClass: any) => {
    const normClassName = normalizeClasseName(newClass.gradeClass) || newClass.gradeClass;
    const normTurma = normalizeTurmaName(newClass.turma || 'Turma A');
    const designacao = normalizeDesignacao(normTurma);
    const cleanSchool = (schoolName || '').trim();
    const resolvedSchoolName =
      cleanSchool && !isPlaceholderSchoolName(cleanSchool) ? cleanSchool : undefined;
    const resolvedTurno = normalizeTurno(newClass.period);
    const resolvedRoomName = String(newClass.room || '').trim() || 'Sala 01';
    const resolvedCapacity = Math.max(1, Number(newClass.maxCapacity) || DEFAULT_TURMA_CAPACITY);

    const nowClassTs = Date.now();
    const nowClassIso = new Date(nowClassTs).toISOString();
    const formatted: DirectorClass & { _updatedAt?: number; updatedAt?: string } = {
      id: newClass.id,
      name: normClassName,
      schoolName: resolvedSchoolName,
      category: normClassName?.startsWith('Módulo') ? 'modulo' : normClassName?.startsWith('PRAEER') ? 'praeer' : 'regular',
      period: resolvedTurno,
      room: resolvedRoomName,
      studentCount: newClass.studentCount || 0,
      teachers: [],
      turmas: [normTurma],
      turmasDetails: [
        {
          name: normTurma,
          studentCount: 0,
          maxCapacity: resolvedCapacity,
          shift: resolvedTurno,
          room: resolvedRoomName,
          isFull: false,
        },
      ],
      _updatedAt: nowClassTs,
      updatedAt: nowClassIso,
    };

    let targetClassId = formatted.id;
    let savedClassRecord: DirectorClass & { _updatedAt?: number; updatedAt?: string } = formatted;
    setClassesList((prev) => {
      const existingIdx = prev.findIndex(
        (c) => normalizeClasseName(c.name) === normClassName
      );
      let nextSchool: DirectorClass[];
      if (existingIdx >= 0) {
        const existing = prev[existingIdx];
        targetClassId = existing.id;
        const existingTurmas = Array.isArray(existing.turmas) ? existing.turmas : [];
        const nextTurmas = existingTurmas.some((t) => normalizeTurmaName(t) === normTurma)
          ? existingTurmas
          : [...existingTurmas, normTurma].sort();
        const existingDetails = Array.isArray(existing.turmasDetails) ? [...existing.turmasDetails] : [];
        const detailIdx = existingDetails.findIndex(
          (d) => normalizeTurmaName(d.name) === normTurma
        );
        const newDetail = {
          name: normTurma,
          studentCount: detailIdx >= 0 ? existingDetails[detailIdx].studentCount : 0,
          maxCapacity: resolvedCapacity,
          shift: resolvedTurno,
          room: resolvedRoomName,
          isFull: detailIdx >= 0 ? existingDetails[detailIdx].studentCount >= resolvedCapacity : false,
        };
        if (detailIdx >= 0) {
          existingDetails[detailIdx] = { ...existingDetails[detailIdx], ...newDetail };
        } else {
          existingDetails.push(newDetail);
        }
        const mergedClass: DirectorClass & { _updatedAt?: number; updatedAt?: string } = {
          ...existing,
          room: existing.room && existing.room !== 'A definir' ? existing.room : resolvedRoomName,
          turmas: nextTurmas,
          turmasDetails: existingDetails,
          _updatedAt: nowClassTs,
          updatedAt: nowClassIso,
        };
        savedClassRecord = mergedClass;
        nextSchool = prev.map((c, idx) => (idx === existingIdx ? mergedClass : c));
      } else {
        nextSchool = [formatted, ...prev.filter((c) => c.id !== formatted.id)];
      }

      try {
        const rawAll = localStorage.getItem('ucore_director_classes');
        const parsedAll: DirectorClass[] = rawAll ? JSON.parse(rawAll) : [];
        const otherSchools = Array.isArray(parsedAll)
          ? parsedAll.filter(
              (c) =>
                c &&
                c.id !== targetClassId &&
                !(
                  resolvedSchoolName &&
                  c.schoolName &&
                  areSameCanonicalSchool({ name: c.schoolName }, { name: resolvedSchoolName })
                )
            )
          : [];
        const mergedAll = [...nextSchool, ...otherSchools];
        localStorage.setItem('ucore_director_classes', JSON.stringify(mergedAll));
        localStorage.setItem('sigre_director_classes', JSON.stringify(mergedAll));
      } catch {}
      return nextSchool;
    });

    // Unificar com "Minhas Salas" e "Matrícula" (schoolStructureService + servidor /api/structure/*)
    // Se RoomRegistrationModal já persistiu a RealSchoolTurma completa (com regimePedagogico e nivelEnsino), não sobrescrever!
    const alreadySavedRealTurma = Boolean(
      newClass?.turma && typeof newClass.turma === 'object' && newClass.turma.id
    );
    if (!alreadySavedRealTurma) {
      void (async () => {
        try {
          const schoolLabel = resolvedSchoolName || currentUser?.schoolName || 'Unidade Escolar';
          const existingRooms = safeArray(getCachedRealRooms(currentUser?.schoolId, schoolLabel));
          let matchedRoom = existingRooms.find(
            (r) => safeTrim(r?.nome).toLowerCase() === resolvedRoomName.toLowerCase()
          );
          if (!matchedRoom) {
            const roomId = buildDeterministicRoomId(
              currentUser?.schoolId,
              schoolLabel,
              DEFAULT_ANO_LECTIVO,
              resolvedRoomName
            );
            const roomSave = await saveRealRoomConfirmed({
              id: roomId,
              schoolId: currentUser?.schoolId,
              schoolName: schoolLabel,
              anoLectivo: DEFAULT_ANO_LECTIVO,
              nome: resolvedRoomName,
              numero: resolvedRoomName,
              tipo: 'Regular',
              salaPendenteConfirmacao: false,
              estado: 'activa',
            });
            if (roomSave.ok && roomSave.data) {
              matchedRoom = roomSave.data;
            }
          }

          const modalidade = inferModalidadeFromClasse(normClassName);
          const fallbackRegime56 = isFifthOrSixthClass(normClassName)
            ? newClass?.regimePedagogico ||
              (filterCycle === 'coadjuvada' ? 'MONODOCENCIA_ASSISTIDA' : 'REGIME_REGULAR')
            : undefined;
          const turmaId = buildDeterministicTurmaId({
            schoolId: currentUser?.schoolId,
            schoolName: schoolLabel,
            anoLectivo: DEFAULT_ANO_LECTIVO,
            modalidade,
            classe: normClassName,
            curso: '',
            designacao,
            turno: resolvedTurno,
            regimePedagogico: fallbackRegime56,
          });

          await saveRealTurmaConfirmed(
            {
              id: turmaId,
              schoolId: currentUser?.schoolId,
              schoolName: schoolLabel,
              anoLectivo: DEFAULT_ANO_LECTIVO,
              salaId:
                matchedRoom?.id ||
                buildDeterministicRoomId(
                  currentUser?.schoolId,
                  schoolLabel,
                  DEFAULT_ANO_LECTIVO,
                  resolvedRoomName
                ),
              salaNome: matchedRoom?.nome || resolvedRoomName,
              ...(fallbackRegime56
                ? {
                    regimePedagogico: fallbackRegime56,
                    regime_pedagogico: fallbackRegime56,
                    nivelEnsino:
                      fallbackRegime56 === 'MONODOCENCIA_ASSISTIDA'
                        ? 'primario_monodocencia_assistida'
                        : 'primario_regular',
                  }
                : {}),
              modalidade,
              classe: normClassName,
              curso: '',
              designacao,
              turno: resolvedTurno,
              capacidadeMaxima: resolvedCapacity,
              origemReconciliacao: false,
              teacherIds: [],
              teacherNames: [],
              status: 'Ativa',
            },
            { allowOverwriteExistingId: true }
          );
        } catch (err) {
          console.warn('[DirectorClassesPage] Aviso ao sincronizar turma com Minhas Salas:', err);
        }
      })();
    }

    // Persistir sempre na base de dados (Supabase quando configurado ou Express /api/network/sync)
    void saveClassToFirestore(savedClassRecord).then((res) => {
      if (!res.ok) {
        console.error('[DirectorClassesPage] Erro ao gravar classe na base de dados:', res.error);
        setRedefineToast(res.error || 'Erro ao guardar classe na base de dados.');
      }
    }).catch((err) => {
      console.error('[DirectorClassesPage] Erro ao gravar classe na base de dados:', err);
    });

    if (isSupabaseConfigured()) {
      void saveTurmaToSupabase({
        id: `${targetClassId}__${normTurma}`,
        schoolId: currentUser?.schoolId,
        schoolName: resolvedSchoolName,
        classeId: targetClassId,
        classe: normClassName,
        periodo: resolvedTurno,
        nome: normTurma,
        sala: resolvedRoomName,
        capacidade: resolvedCapacity,
        anoLectivo: DEFAULT_ANO_LECTIVO,
        status: 'Ativa',
      }).catch((err) => {
        console.error('[DirectorClassesPage] Erro ao gravar turma no Supabase:', err);
      });
      const matchedPeriod = DEFAULT_PERIODOS_BASE.find(
        (p) => p.nome.toLowerCase() === resolvedTurno.toLowerCase()
      );
      if (matchedPeriod) {
        void savePeriodoToSupabase({
          ...matchedPeriod,
          schoolId: currentUser?.schoolId,
          schoolName: resolvedSchoolName,
        }).catch((err) => {
          console.error('[DirectorClassesPage] Erro ao gravar período no Supabase:', err);
        });
      }
    }

    setSelectedClassId(targetClassId);
    setRedefineToast(`${normClassName} (${normTurma}) registada e sincronizada com Minhas Salas.`);
    setTimeout(() => setRedefineToast(null), 4000);
  };

  return (
    <div id="director-classes-page" className="w-full min-h-screen bg-[#FFFFFF] md:bg-[#FFFFFF]">
      {/* Hero: "Minhas Classes" matching 20.png */}
      <Hero
        onOpenGetStarted={onOpenGetStarted}
        isLoggedIn={isLoggedIn}
        customTitle="Minhas Classes"
        customSubtitle=""
      />

      {/* Main Content Area */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-8 md:py-12">
        {redefineToast && (
          <div className="mb-5 sm:mb-6 p-3.5 sm:p-4 bg-[#E05A4F] max-md:bg-[#E05A4F] text-white rounded-[16px] md:rounded-[20px] shadow-[var(--shadow-soft-card)] flex flex-wrap sm:flex-nowrap items-start sm:items-center justify-between gap-2 animate-in fade-in">
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              <CheckCircle2 className="w-4 h-4 text-white shrink-0 mt-0.5 sm:mt-0" />
              <span className="text-xs sm:text-sm font-semibold text-white break-words">{redefineToast}</span>
            </div>
            <button
              type="button"
              onClick={() => setRedefineToast(null)}
              className="text-xs font-semibold text-white/85 hover:text-white shrink-0 cursor-pointer"
            >
              Fechar
            </button>
          </div>
        )}
        {/* Filter Bar */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 sm:gap-4 mb-5 md:mb-8 bg-white p-4 sm:p-5 rounded-[16px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 shadow-none md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04]">
          {/* Mobile: Slideable Cycle Filter Chips */}
          <div className="md:hidden">
            <MobileFilterChips
              chips={[
                { id: 'all', label: 'Todas' },
                { id: 'primario', label: 'Ini–4ª' },
                { id: 'regular56', label: '5ª–6ª Regular' },
                { id: 'coadjuvada', label: '5ª–6ª Assistida' },
                { id: 'secundario', label: '7ª–13ª' },
                { id: 'modulo', label: 'Módulos' },
                { id: 'praeer', label: 'PRAEER' },
              ]}
              activeId={filterCycle}
              onChange={(nextId) => {
                setFilterCycle(nextId);
                if (nextId === 'regular56') setClassDetailRegime('REGIME_REGULAR');
                if (nextId === 'coadjuvada') setClassDetailRegime('MONODOCENCIA_ASSISTIDA');
              }}
            />
          </div>

          {/* Desktop Left: Filtro Dropdown */}
          <div className="relative hidden md:block">
            <button
              onClick={() => setFilterDropdownOpen((prev) => !prev)}
              className="w-full md:w-auto min-h-[40px] inline-flex items-center justify-between md:justify-start gap-2 bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] px-4 py-2 rounded-full text-xs font-semibold transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 min-w-0 truncate">
                <Filter className="w-3.5 h-3.5 text-[#E05A4F] shrink-0" />
                <span className="truncate">
                  Filtro: {
                    filterCycle === 'all' ? 'Todas as Classes' :
                    filterCycle === 'primario' ? 'Ini à 4ª Classe' :
                    filterCycle === 'regular56' ? '5ª–6ª Regular (9 disc.)' :
                    filterCycle === 'coadjuvada' ? '5ª–6ª Monodocência Assistida (7 disc.)' :
                    filterCycle === 'secundario' ? '7ª à 13ª Classe' :
                    filterCycle === 'modulo' ? 'Módulos 1, 2 e 3' :
                    'PRAEER Etapas 1, 2 e 3'
                  }
                </span>
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-[#6E6E73] shrink-0" />
            </button>

            {filterDropdownOpen && (
              <div className="absolute top-full left-0 mt-2 w-full md:w-80 bg-white rounded-[20px] shadow-[0_12px_32px_rgba(35,37,41,0.12)] ring-1 ring-[#232529]/[0.06] py-2 z-30 animate-in fade-in">
                <button
                  onClick={() => {
                    setFilterCycle('all');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-[#F3F5F8] text-[#383B42] cursor-pointer"
                >
                  Todas as Classes e Módulos
                </button>
                <button
                  onClick={() => {
                    setFilterCycle('primario');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-[#F3F5F8] text-[#383B42] cursor-pointer"
                >
                  Ensino Primário — Monodocência (Ini à 4ª Classe)
                </button>
                <button
                  onClick={() => {
                    setFilterCycle('regular56');
                    setClassDetailRegime('REGIME_REGULAR');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-[#F3F5F8] text-[#383B42] cursor-pointer"
                >
                  Ensino Primário Regular (5ª e 6ª Classe · 9 disc.)
                </button>
                <button
                  onClick={() => {
                    setFilterCycle('coadjuvada');
                    setClassDetailRegime('MONODOCENCIA_ASSISTIDA');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-[#F3F5F8] text-[#383B42] cursor-pointer"
                >
                  Monodocência Assistida / Coadjuvada (5ª e 6ª · 7 disc.)
                </button>
                <button
                  onClick={() => {
                    setFilterCycle('secundario');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-[#F3F5F8] text-[#383B42] cursor-pointer"
                >
                  Ensino Secundário (7ª à 13ª Classe)
                </button>
                <button
                  onClick={() => {
                    setFilterCycle('modulo');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-[#F3F5F8] text-[#383B42] cursor-pointer"
                >
                  Módulos de Aceleração (1, 2 e 3)
                </button>
                <button
                  onClick={() => {
                    setFilterCycle('praeer');
                    setFilterDropdownOpen(false);
                  }}
                  className="w-full text-left px-4 py-2 text-xs font-semibold hover:bg-[#F3F5F8] text-[#383B42] cursor-pointer"
                >
                  PRAEER (Etapa 1, 2 e 3)
                </button>
              </div>
            )}
          </div>

          {/* Middle: Search input */}
          <div className="flex-1 min-w-0 md:max-w-lg relative">
            <Search className="w-4 h-4 text-[#6E6E73] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Pesquisar classe por nome, sala ou professor..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-11 md:h-10 pl-10 pr-4 rounded-[12px] md:rounded-full bg-[#FFFFFF] md:bg-[#F3F5F8] border border-[#C4C7C5] md:border-0 focus:outline-none focus:border-2 focus:border-[#E05A4F] md:focus:border-0 md:focus:ring-2 md:focus:ring-[#E05A4F]/25 text-[16px] md:text-xs font-medium text-[#1F1F1F] md:text-[#232529] placeholder:text-[#5F6368] md:placeholder:text-[#6E6E73] transition-all"
            />
          </div>

          {/* Actions */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
            {onNavigateToPautas && (
              <button
                id="btn-abrir-central-pautas-director"
                onClick={() => {
                  const targetCls = currentClass?.name || '4ª Classe';
                  const targetTurma = safeArray<string>(currentClass?.turmas)[0] || 'Turma A';
                  const targetRegime56: RegimePedagogico | undefined = isFifthOrSixthClass(targetCls)
                    ? filterCycle === 'coadjuvada'
                      ? 'MONODOCENCIA_ASSISTIDA'
                      : filterCycle === 'regular56'
                        ? 'REGIME_REGULAR'
                        : resolveTurmaRegimePedagogico({
                            schoolId: currentUser?.schoolId,
                            schoolName,
                            classe: targetCls,
                            turma: targetTurma,
                            fallback: 'REGIME_REGULAR',
                          })
                    : undefined;
                  onNavigateToPautas(targetCls, targetTurma, targetRegime56);
                }}
                className="w-full sm:w-auto min-h-[46px] md:min-h-[40px] bg-[#E05A4F] max-md:bg-[#E05A4F] hover:brightness-95 text-white font-semibold text-sm md:text-xs px-4 py-2 rounded-full transition-all cursor-pointer flex items-center justify-center gap-2"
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
              className="w-full sm:w-auto min-h-[46px] md:min-h-[40px] bg-[#F3F5F8] max-md:bg-[#FFFFFF] max-md:border max-md:border-[#C4C7C5] hover:bg-[#E8E8ED] text-[#232529] font-semibold text-sm md:text-xs px-4 py-2 rounded-full transition-colors cursor-pointer flex items-center justify-center gap-2"
              title="Baixar lista de alunos de qualquer turma em PDF organizada de A a Z"
            >
              <FileDown className="w-4 h-4 text-[#6E6E73] shrink-0" />
              <span>Baixar Listas em PDF (A-Z)</span>
            </button>

            {canManageClasses && (
              <button
                id="btn-cadastrar-classe"
                onClick={() => setIsModalOpen(true)}
                className="w-full sm:w-auto min-h-[46px] md:min-h-[40px] bg-[#E05A4F] max-md:bg-[#E05A4F] hover:brightness-95 text-white font-semibold text-sm md:text-xs px-5 py-2 rounded-full transition-all cursor-pointer flex items-center justify-center gap-2"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>Registar</span>
              </button>
            )}
          </div>
        </div>

        {!canManageClasses && (
          <div className="mb-5">
            <CargoReadOnlyBanner
              cargoLabel={classCargoLabel}
              sectionLabel="as classes, turmas e atribuições de professores"
            />
          </div>
        )}

        {/* Classes Selector: MobileFilterChips on <768px + original horizontal pills on Desktop */}
        <div className="md:hidden mb-5">
          <MobileFilterChips
            chips={filteredClasses.map((c) => ({
              id: c.id,
              label: c.name,
            }))}
            activeId={currentClass?.id || ''}
            onChange={(id) => setSelectedClassId(id)}
          />
        </div>

        <div className="hidden md:flex mb-6 items-center gap-1.5 overflow-x-auto pb-2 scrollbar-none">
          <span className="text-xs font-medium text-[#6E6E73] shrink-0 mr-1">
            Classes:
          </span>
          {filteredClasses.map((c) => (
            <button
              key={c.id}
              onClick={() => setSelectedClassId(c.id)}
              className={`text-xs px-4 py-1.5 rounded-full font-semibold transition-all whitespace-nowrap cursor-pointer ${
                currentClass?.id === c.id
                  ? 'bg-[#E05A4F] text-white shadow-[0_4px_12px_-3px_rgba(247,81,66,0.3)]'
                  : 'bg-white text-[#383B42] ring-1 ring-[#E8E8ED] hover:bg-[#F3F5F8]'
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>

        {/* Metric Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5 sm:gap-5 mb-6 md:mb-8 items-stretch">
          <StatCardItem
            id="dc-card-nome"
            size="sm"
            card={{
              id: 'nome',
              title: currentClass?.name || 'Classes',
              value: String(safeClassesList.length),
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
              title: 'N.º Alunos',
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
              value: String(safeArray(currentClass?.teachers).length),
              isClickable: false,
            }}
          />
        </div>

        {/* Detailed Class Syllabus & Assessment Overview */}
        <div id="class-syllabus-section" className="bg-white rounded-[16px] md:rounded-[28px] border border-[#E1E3E8] md:border-0 shadow-none md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[#232529]/[0.04] p-4 sm:p-6 overflow-hidden min-w-0">
          {currentClass ? (
            <>
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-4 border-b border-[#E8E8ED]">
                <div>
                  <h3 className="text-lg font-bold text-[#1F1F1F] md:text-[#232529]">
                    {currentClass.name}
                  </h3>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#6E6E73] mt-0.5">
                    <span>
                      {safeArray<string>(currentClass.turmas).length > 0
                        ? safeArray<string>(currentClass.turmas).join(', ')
                        : 'Nenhuma turma'}
                    </span>
                    <span>{currentClass.period || 'Manhã e Tarde'}</span>
                    <span className="text-[#6E6E73]">{getGradingScaleForClass(currentClass.name).badgeLabel}</span>
                  </div>
                </div>
              </div>

              {/* Disciplinas da Classe */}
              {(() => {
                const is56 = isFifthOrSixthClass(currentClass.name);
                const classRegime = is56 ? classDetailRegime : undefined;
                const classDisciplinas = safeArray<string>(
                  getDisciplinasForClass(currentClass.name, classRegime)
                );
                return (
                  <div className="mt-5">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                      <span className="text-xs font-semibold text-[#6E6E73]">
                        Disciplinas Curriculares ({classDisciplinas.length})
                      </span>
                      {is56 && (
                        <div className="inline-flex items-center p-0.5 rounded-full bg-[#F3F5F8] ring-1 ring-[#232529]/[0.06]">
                          <button
                            type="button"
                            onClick={() => setClassDetailRegime('REGIME_REGULAR')}
                            className={`px-3 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                              classDetailRegime === 'REGIME_REGULAR'
                                ? 'bg-white text-[#232529] shadow-xs'
                                : 'text-[#6E6E73] hover:text-[#232529]'
                            }`}
                          >
                            Regime Regular (9)
                          </button>
                          <button
                            type="button"
                            onClick={() => setClassDetailRegime('MONODOCENCIA_ASSISTIDA')}
                            className={`px-3 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                              classDetailRegime === 'MONODOCENCIA_ASSISTIDA'
                                ? 'bg-[#FDECEB] text-[#C94237] shadow-xs'
                                : 'text-[#6E6E73] hover:text-[#232529]'
                            }`}
                          >
                            Monodocência Assistida (7)
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {classDisciplinas.map((disc) => (
                        <span
                          key={disc}
                          className="px-3 py-1 rounded-full bg-[#F3F5F8] max-md:bg-[#F3F5F8] text-xs font-medium text-[#232529] max-md:text-[#1F1F1F]"
                        >
                          {disc}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* Quadro de Vagas e Docentes por Turma */}
              <div className="mt-7 pt-5 border-t border-[#E8E8ED]">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                  <h4 className="text-base font-bold text-[#1F1F1F] md:text-[#232529]">
                    Turmas ({currentClass.name})
                  </h4>
                  <span className="text-xs text-[#6E6E73] tabular-nums">
                    Lotação máxima: {MAX_TURMA_CAPACITY} alunos/turma
                  </span>
                </div>

                {(() => {
                  const safeTurmasList = safeArray<string>(currentClass.turmas);
                  const safeDetails = safeArray(currentClass.turmasDetails);
                  const allTurmaCards =
                    safeDetails.length > 0
                      ? safeDetails
                      : safeTurmasList.map((t, idx) => ({
                          name: t,
                          studentCount: 0,
                          maxCapacity: 45,
                          shift: idx === 0 ? 'Manhã' : 'Tarde',
                          room: currentClass.room || 'A definir',
                          isFull: false,
                          responsibleTeacherId: undefined as string | undefined,
                        }));

                  const is56Current = isFifthOrSixthClass(currentClass.name);
                  const turmaCards =
                    is56Current && (filterCycle === 'regular56' || filterCycle === 'coadjuvada')
                      ? allTurmaCards.filter((turmaItem) => {
                          const targetRegime =
                            filterCycle === 'regular56' ? 'REGIME_REGULAR' : 'MONODOCENCIA_ASSISTIDA';
                          const savedReg = resolveTurmaRegimePedagogico({
                            schoolId: currentUser?.schoolId,
                            schoolName,
                            classe: currentClass.name,
                            turma: turmaItem.name,
                            fallback: 'REGIME_REGULAR',
                          });
                          return savedReg === targetRegime;
                        })
                      : allTurmaCards;

                  if (turmaCards.length === 0) {
                    return (
                      <div className="rounded-[16px] bg-[#FFFFFF] md:bg-[#F8F9FA] border border-dashed border-[#C4C7C5] md:border-[#E8E8ED] p-6 text-center space-y-2">
                        <p className="text-sm font-semibold text-[#1F1F1F]">
                          {allTurmaCards.length > 0 && is56Current
                            ? `Nenhuma turma de ${currentClass.name} no regime ${
                                filterCycle === 'regular56' ? 'Regular (9 disc.)' : 'Monodocência Assistida (7 disc.)'
                              }`
                            : `Nenhuma turma activa em ${currentClass.name}`}
                        </p>
                        <p className="text-xs text-[#5F6368]">
                          {allTurmaCards.length > 0 && is56Current
                            ? 'Altere o filtro para "Todas" ou altere o regime de uma turma existente sem perder notas.'
                            : 'Registe uma turma para gerir vagas, regime pedagógico e docente responsável.'}
                        </p>
                      </div>
                    );
                  }

                  return (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 md:gap-4">
                  {turmaCards.map((turmaItem) => {
                    const maxCap = Math.max(1, turmaItem.maxCapacity || MAX_TURMA_CAPACITY);
                    const isFull = (turmaItem.studentCount ?? 0) >= maxCap;
                    const remaining = Math.max(0, maxCap - (turmaItem.studentCount ?? 0));
                    const turmaRegime56 = isFifthOrSixthClass(currentClass.name)
                      ? resolveTurmaRegimePedagogico({
                          schoolId: currentUser?.schoolId,
                          schoolName,
                          classe: currentClass.name,
                          turma: turmaItem.name,
                          fallback: 'REGIME_REGULAR',
                        })
                      : undefined;
                    const turmaDiscCount56 = turmaRegime56
                      ? safeArray(getDisciplinasForClass(currentClass.name, turmaRegime56)).length
                      : undefined;
                    return (
                      <div
                        key={turmaItem.name}
                        className="p-4 rounded-[16px] md:rounded-[20px] border border-[#E1E3E8] md:border-0 md:ring-1 md:ring-[#232529]/[0.04] bg-[#FFFFFF] md:bg-[#F8F9FA] space-y-3 overflow-hidden min-w-0"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                            <span className="font-bold text-[15px] md:text-sm text-[#1F1F1F] md:text-[#232529]">
                              {turmaItem.name}
                            </span>
                            <span className="text-xs text-[#5F6368] md:text-[#6E6E73]">
                              {turmaItem.shift || currentClass.period}
                            </span>
                            <span className="text-xs text-[#5F6368] md:text-[#6E6E73]">
                              {turmaItem.room || currentClass.room}
                            </span>
                          </div>
                          <span className={`text-xs font-semibold tabular-nums shrink-0 ${isFull ? 'text-[#E05A4F]' : 'text-[#383B42]'}`}>
                            {isFull ? 'Lotada' : `${remaining} vagas`}
                          </span>
                        </div>

                        {turmaRegime56 && (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span
                              className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                                turmaRegime56 === 'MONODOCENCIA_ASSISTIDA'
                                  ? 'bg-[#FDECEB] text-[#C94237]'
                                  : 'bg-[#F3F5F8] text-[#1F1F1F]'
                              }`}
                            >
                              {getRegimePedagogicoShortLabel(turmaRegime56)} • {turmaDiscCount56} disc.
                            </span>
                            <button
                              type="button"
                              onClick={() => openEditTurmaModal(currentClass.name, turmaItem)}
                              className="text-[11px] font-semibold text-[#6E6E73] hover:text-[#232529] underline underline-offset-2 cursor-pointer"
                            >
                              Mudar regime
                            </button>
                          </div>
                        )}

                        <div className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="text-[#5F6368] md:text-[#6E6E73]">Ocupação</span>
                            <span className="font-semibold text-[#1F1F1F] md:text-[#232529] tabular-nums">
                              {turmaItem.studentCount} / {maxCap}
                            </span>
                          </div>
                          <div className="w-full h-1.5 bg-[#E8E8ED] rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                isFull ? 'bg-[#E05A4F]' : 'bg-[#232529]'
                              }`}
                              style={{ width: `${Math.min(100, ((turmaItem.studentCount ?? 0) / maxCap) * 100)}%` }}
                            />
                          </div>
                        </div>

                        {/* Professor Responsável da Turma */}
                        {(() => {
                          const targetClsNorm = normalizeClasseName(currentClass.name);
                          const targetTurmaNorm = normalizeTurmaName(turmaItem.name);
                          const safeTeachers = safeArray<DirectorTeacher>(schoolTeachers);
                          const responsibleTeacher =
                            safeTeachers.find((t) => {
                              if (isSubdirectorOrNonTeachingRole(t)) return false;
                              return safeArray(getEffectiveTeacherAssignments(t)).some(
                                (a) =>
                                  normalizeClasseName(a.gradeClass) === targetClsNorm &&
                                  normalizeTurmaName(a.turma) === targetTurmaNorm
                              );
                            }) ||
                            (turmaItem.responsibleTeacherId
                              ? safeTeachers.find(
                                  (t) =>
                                    !isSubdirectorOrNonTeachingRole(t) &&
                                    t.id === turmaItem.responsibleTeacherId &&
                                    safeArray(getEffectiveTeacherAssignments(t)).some(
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
                              <div className="pt-2.5 border-t border-[#E8E8ED] space-y-1.5">
                                <label className="block text-xs font-medium text-[#5F6368] md:text-[#6E6E73]">
                                  Professor responsável
                                </label>
                                <select
                                  value={responsibleTeacher?.id || ''}
                                  disabled={!canManageClasses}
                                  onChange={(e) =>
                                    canManageClasses &&
                                    handleAssignTeacherToTurma({
                                      gradeClass: currentClass.name,
                                      turma: turmaItem.name,
                                      room: turmaItem.room || currentClass.room || 'Sala 01',
                                      shift: shiftVal,
                                      newTeacherId: e.target.value,
                                    })
                                  }
                                  className={`w-full max-w-full min-h-[46px] md:min-h-[38px] px-3 py-2 md:py-1.5 rounded-[12px] md:rounded-[14px] bg-[#FFFFFF] md:bg-[#F3F5F8] border border-[#C4C7C5] md:border-0 text-[16px] md:text-xs font-semibold text-[#1F1F1F] md:text-[#232529] focus:border-2 focus:border-[#E05A4F] md:focus:border-0 md:focus:ring-2 md:focus:ring-[#E05A4F]/25 outline-none truncate ${
                                    canManageClasses ? 'cursor-pointer' : 'cursor-not-allowed opacity-70'
                                  }`}
                                >
                                  <option value="">Sem professor atribuído</option>
                                  {[...safeTeachers]
                                    .filter((t) => !isSubdirectorOrNonTeachingRole(t))
                                    .sort((a, b) => {
                                      const aFree = safeArray(getEffectiveTeacherAssignments(a)).length === 0 ? 0 : 1;
                                      const bFree = safeArray(getEffectiveTeacherAssignments(b)).length === 0 ? 0 : 1;
                                      if (aFree !== bFree) return aFree - bFree;
                                      return safeTrim(a.name).localeCompare(safeTrim(b.name));
                                    })
                                    .map((t) => {
                                      const tAsg = safeArray(getEffectiveTeacherAssignments(t));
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

                              <div className="pt-2.5 border-t border-[#E8E8ED] flex flex-wrap items-center justify-end gap-2">
                                {canDeleteClasses && (
                                  <button
                                    type="button"
                                    onClick={() => openDeleteTurmaModal(currentClass.name, turmaItem)}
                                    className="min-h-[44px] md:min-h-0 inline-flex items-center justify-center gap-1.5 bg-[#FFFFFF] md:bg-[#FDECEB]/70 border border-[#E05A4F]/30 md:border-0 hover:bg-[#FDECEB] text-[#C94237] text-xs font-semibold px-3 py-2 md:py-1.5 rounded-full transition-colors cursor-pointer"
                                    title="Apagar esta turma com segurança"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Apagar</span>
                                  </button>
                                )}
                                {canManageClasses && (
                                  <button
                                    type="button"
                                    onClick={() => openEditTurmaModal(currentClass.name, turmaItem)}
                                    className="min-h-[44px] md:min-h-0 inline-flex items-center justify-center gap-1.5 bg-[#FFFFFF] md:bg-[#F3F5F8] border border-[#C4C7C5] md:border-0 hover:bg-[#F3F5F8] text-[#1F1F1F] md:text-[#232529] text-xs font-semibold px-3.5 py-2 md:py-1.5 rounded-full transition-colors cursor-pointer"
                                    title="Editar sala, capacidade ou regime pedagógico desta turma"
                                  >
                                    <Pencil className="w-3.5 h-3.5 text-[#5F6368]" />
                                    <span>Editar turma</span>
                                  </button>
                                )}
                                {onNavigateToPautas && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onNavigateToPautas(
                                        currentClass.name || '4ª Classe',
                                        turmaItem.name,
                                        turmaRegime56
                                      )
                                    }
                                    className="min-h-[44px] md:min-h-0 inline-flex items-center justify-center gap-1.5 bg-[#E05A4F] max-md:bg-[#E05A4F] hover:brightness-95 text-white text-xs font-semibold px-3.5 py-2 md:py-1.5 rounded-full transition-all cursor-pointer"
                                    title="Ver Mini-Pautas dos Professores e Gerar Pauta desta Turma"
                                  >
                                    <Award className="w-3.5 h-3.5" />
                                    <span>Mini-Pautas & Pauta Final</span>
                                  </button>
                                )}
                              </div>
                            </>
                          );
                        })()}
                      </div>
                    );
                  })}
                </div>
                  );
                })()}
              </div>
            </>
          ) : (
            <div className="text-center py-8 text-[#6E6E73]">
              <BookOpen className="w-10 h-10 text-[#E8E8ED] mx-auto mb-2" />
              <p className="font-bold text-[#232529] text-sm">Nenhuma classe registada</p>
              <p className="text-xs text-[#6E6E73] mt-1">
                Nenhuma classe adicionada.
              </p>
            </div>
          )}
        </div>
      </div>

      <Suspense fallback={<ModalLoadingSkeleton label="A abrir painel de turmas..." />}>
        {/* Registration Modal */}
        {isModalOpen && (
          <DirectorRegistrationModal
            isOpen={isModalOpen}
            onClose={() => setIsModalOpen(false)}
            entityType="classes"
            schoolName={schoolName}
            schoolId={currentUser?.schoolId}
            currentUser={currentUser}
            onSuccess={handleCreateSuccess}
          />
        )}

        {/* Edição directa da Turma (inclui alternância de Regime Pedagógico 5.ª/6.ª com pré-visualização de 9 ou 7 disciplinas) */}
        {editingRealTurma && (
          <RoomRegistrationModal
            isOpen={Boolean(editingRealTurma)}
            onClose={() => setEditingRealTurma(null)}
            editingTurma={editingRealTurma}
            initialMode="turma_only"
            schoolName={schoolName}
            schoolId={currentUser?.schoolId}
            currentUser={currentUser}
            onSuccess={() => {
              setClassesList(safeArray<DirectorClass>(getOrInitializeSchoolClasses(schoolName)));
              setRedefineToast(`${editingRealTurma.classe} (${editingRealTurma.nome}) actualizada com sucesso.`);
              setTimeout(() => setRedefineToast(null), 4000);
            }}
          />
        )}

        {/* Turma Student List PDF Modal (A-Z) */}
        {isPdfModalOpen && (
          <TurmaStudentListPdfModal
            isOpen={isPdfModalOpen}
            onClose={() => setIsPdfModalOpen(false)}
            initialClass={pdfModalClass}
            initialTurma={pdfModalTurma}
            schoolName={schoolName || 'Unidade Escolar Municipal de Quêssua'}
            schoolId={currentUser?.schoolId}
          />
        )}
      </Suspense>

      <DeleteTurmaConfirmModal
        target={deleteTurmaTarget}
        user={currentUser}
        onClose={() => setDeleteTurmaTarget(null)}
        onDeleted={(info) => {
          setClassesList(safeArray<DirectorClass>(getOrInitializeSchoolClasses(schoolName)));
          try {
            const rawT = localStorage.getItem('ucore_director_teachers_v1');
            if (rawT) {
              const parsed = JSON.parse(rawT);
              if (Array.isArray(parsed)) setRawTeachers(parsed);
            }
          } catch {}
          setRedefineToast(`${info.classe} (${info.turmaName}) apagada com sucesso.`);
          setTimeout(() => setRedefineToast(null), 4500);
        }}
      />
    </div>
  );
});
