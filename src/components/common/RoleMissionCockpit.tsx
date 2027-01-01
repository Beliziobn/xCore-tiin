import React, { useEffect, useMemo, useState } from 'react';
import type {
  AdminSchool,
  AdminStudent,
  AdminTeacher,
  PendingApplication,
  TeacherTurmaAssignment,
  UserAccount,
} from '../../types';
import { ActionProgressButton, StatusPill } from '../ui/SigrePrimitives';
import { SigreIcon } from '../ui/SigreIcon';
import { triggerHaptic } from '../../utils/haptics';
import {
  getStoredMiniPautas,
  getAssignedDisciplinasForTeacherTurma,
  type TeacherMiniPautaRecord,
} from '../../utils/miniPautaStorage';
import {
  getEffectiveTeacherAssignments,
  getStoredTeachers,
  isSameCanonicalTeacher,
} from '../../utils/teacherStorage';
import {
  getMiniPautaWorkflow,
  setPendingMiniPautaDeepLink,
  type MiniPautaWorkflowStatus,
} from '../../services/miniPautaWorkflowService';
import { normalizeClasseName, normalizeTurmaName } from '../../utils/turmaStudentsService';
import { areSameCanonicalSchool, isPlaceholderSchoolName } from '../../utils/schoolMatcher';
import { getPendingApplications } from '../../utils/authApprovalStorage';
import {
  filterUnifiedDemandsForActor,
  readUnifiedAnnouncementsCache,
} from '../../services/announcementsUnifiedService';
import {
  formatLocalDateYMD,
  TEACHER_ATTENDANCE_STORAGE_KEY,
  type TeacherAttendanceRecord,
} from '../../utils/attendanceStorage';
import { getCachedRealTurmas } from '../../services/schoolStructureService';

export type CadernetaIntegrityStage = 'rascunho' | 'pronta_para_selar' | 'selada_direccao';

export interface TeacherCadernetaItem {
  key: string;
  classe: string;
  turma: string;
  disciplina: string;
  trimestre: 'I' | 'II' | 'III';
  stage: CadernetaIntegrityStage;
  workflowStatus: MiniPautaWorkflowStatus;
  evaluatedCount: number;
  totalStudents: number;
}

export interface TeacherMissionSummary {
  activeTrimestre: 'I' | 'II' | 'III';
  items: TeacherCadernetaItem[];
  nextTarget: TeacherCadernetaItem | null;
  sealedCount: number;
  readyCount: number;
  draftCount: number;
  completionPercent: number;
}

export interface DirectorPendingMiniPautaTarget {
  miniPautaId: string;
  classe: string;
  turma: string;
  disciplina: string;
  trimestre: 'I' | 'II' | 'III';
  teacherName: string;
}

export interface DirectorMissionSummary {
  pendingMiniPautasCount: number;
  nextPendingMiniPauta: DirectorPendingMiniPautaTarget | null;
  attendanceRecordedToday: number;
  totalSchoolTeachers: number;
  pendingDmeAnnouncementsCount: number;
  homologatedTurmasCount: number;
  totalSchoolTurmasCount: number;
  closurePercent: number;
}

export interface AdminMissionSummary {
  lowLaunchSchoolsCount: number;
  totalSchoolsCount: number;
  activeSchoolsCount: number;
  pendingApprovalsCount: number;
  oldestPendingWaitLabel: string;
  activeEditalTitle: string | null;
  activeEditaisCount: number;
  coveragePercent: number;
}

export interface RoleMissionCockpitProps {
  activeRole: 'admin' | 'diretor' | 'professor';
  currentUser: UserAccount;
  schools?: AdminSchool[];
  teachers?: AdminTeacher[];
  students?: AdminStudent[];
  onOpenTeacherGradeLaunch: (target: {
    classe: string;
    turma: string;
    disciplina: string;
    trimestre: 'I' | 'II' | 'III';
  }) => void;
  onOpenDirectorPauta: (target?: DirectorPendingMiniPautaTarget | null) => void;
  onNavigateView: (view: string) => void;
}

export function resolveCurrentAcademicTrimestre(date: Date = new Date()): 'I' | 'II' | 'III' {
  const month = date.getMonth() + 1;
  if (month >= 9 || month <= 1) return 'I';
  if (month >= 2 && month <= 4) return 'II';
  return 'III';
}

export function formatOldestPendingAge(submittedAt?: string, nowMs: number = Date.now()): string {
  if (!submittedAt) return 'Aguardando revisão';
  const parsed = Date.parse(submittedAt);
  if (Number.isNaN(parsed)) return `Registado em ${submittedAt}`;
  const diffMs = Math.max(0, nowMs - parsed);
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return mins <= 1 ? 'há instantes' : `há ${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return hours === 1 ? 'há 1 hora' : `há ${hours} horas`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'há 1 dia' : `há ${days} dias`;
}

export function buildTeacherMissionSummary(params: {
  assignments: TeacherTurmaAssignment[];
  miniPautas: TeacherMiniPautaRecord[];
  studentsCountByTurma?: Map<string, number>;
  fallbackDisciplinas?: string;
  activeTrimestre?: 'I' | 'II' | 'III';
  getWorkflowStatus?: (miniPautaId: string, trimestre: 'I' | 'II' | 'III') => MiniPautaWorkflowStatus | null;
}): TeacherMissionSummary {
  const activeTrimestre = params.activeTrimestre || resolveCurrentAcademicTrimestre();
  const seen = new Set<string>();
  const items: TeacherCadernetaItem[] = [];

  params.assignments.forEach((asg) => {
    const classe = normalizeClasseName(asg.gradeClass || '');
    const turma = normalizeTurmaName(asg.turma || '');
    if (!classe || !turma) return;
    const disciplines = getAssignedDisciplinasForTeacherTurma(
      asg.subject,
      params.fallbackDisciplinas,
      classe
    );
    const list = disciplines.length > 0 ? disciplines : [asg.subject || 'Disciplina'];
    list.forEach((disciplina) => {
      const cleanDisc = String(disciplina || '').trim();
      if (!cleanDisc) return;
      const key = `${classe}::${turma}::${cleanDisc}`;
      if (seen.has(key)) return;
      seen.add(key);

      const mp = params.miniPautas.find(
        (rec) =>
          normalizeClasseName(rec.classe) === classe &&
          normalizeTurmaName(rec.turma) === turma &&
          String(rec.disciplina || '').trim().toLowerCase() === cleanDisc.toLowerCase()
      );

      const wfStatus: MiniPautaWorkflowStatus =
        (mp && params.getWorkflowStatus?.(mp.id, activeTrimestre)) ||
        (mp?.status === 'homologada'
          ? 'aprovada'
          : mp?.status === 'submetida'
            ? 'submetida'
            : 'rascunho');

      const rows = Array.isArray(mp?.rows) ? mp!.rows : [];
      const totalFromMap = params.studentsCountByTurma?.get(`${classe}::${turma}`) || 0;
      const totalStudents = Math.max(totalFromMap, rows.length);
      let evaluatedCount = 0;
      rows.forEach((row: any) => {
        const trimObj =
          activeTrimestre === 'I' ? row?.t1 : activeTrimestre === 'II' ? row?.t2 : row?.t3;
        const score = Number(trimObj?.mt ?? row?.mfd ?? 0);
        if (score > 0 || Boolean(trimObj?.qualitativa)) {
          evaluatedCount += 1;
        }
      });

      let stage: CadernetaIntegrityStage = 'rascunho';
      if (wfStatus === 'aprovada' || wfStatus === 'submetida' || wfStatus === 'reenviada') {
        stage = 'selada_direccao';
      } else if (totalStudents > 0 && evaluatedCount >= totalStudents) {
        stage = 'pronta_para_selar';
      }

      items.push({
        key,
        classe,
        turma,
        disciplina: cleanDisc,
        trimestre: activeTrimestre,
        stage,
        workflowStatus: wfStatus,
        evaluatedCount,
        totalStudents,
      });
    });
  });

  // Prioriza cadernetas em rascunho/devolvidas, depois prontas para selar, depois a primeira atribuída
  const nextTarget =
    items.find((i) => i.workflowStatus === 'devolvida') ||
    items.find((i) => i.stage === 'rascunho') ||
    items.find((i) => i.stage === 'pronta_para_selar') ||
    items[0] ||
    null;

  const sealedCount = items.filter((i) => i.stage === 'selada_direccao').length;
  const readyCount = items.filter((i) => i.stage === 'pronta_para_selar').length;
  const draftCount = items.filter((i) => i.stage === 'rascunho').length;
  const completionPercent =
    items.length > 0 ? Math.round(((sealedCount + readyCount * 0.5) / items.length) * 100) : 0;

  return {
    activeTrimestre,
    items,
    nextTarget,
    sealedCount,
    readyCount,
    draftCount,
    completionPercent,
  };
}

export function buildDirectorMissionSummary(params: {
  schoolId?: string;
  schoolName: string;
  miniPautas: TeacherMiniPautaRecord[];
  schoolTeachersCount: number;
  todayAttendanceRecords: TeacherAttendanceRecord[];
  pendingDmeAnnouncementsCount: number;
  schoolTurmaKeys: string[];
  getWorkflowStatus?: (miniPautaId: string, trimestre: 'I' | 'II' | 'III') => MiniPautaWorkflowStatus | null;
}): DirectorMissionSummary {
  const hasRealSchool = Boolean(params.schoolName && !isPlaceholderSchoolName(params.schoolName));
  const schoolMiniPautas = params.miniPautas.filter((mp) => {
    if (!hasRealSchool) return true;
    const mpSchool = String(mp.schoolName || '').trim();
    if (!mpSchool) return false;
    return areSameCanonicalSchool({ name: mpSchool }, { name: params.schoolName });
  });

  const pendingTargets: DirectorPendingMiniPautaTarget[] = [];
  const approvedTurmas = new Set<string>();
  const discoveredTurmas = new Set<string>(params.schoolTurmaKeys);

  schoolMiniPautas.forEach((mp) => {
    const normC = normalizeClasseName(mp.classe);
    const normT = normalizeTurmaName(mp.turma);
    const tKey = `${normC}::${normT}`;
    if (normC && normT) discoveredTurmas.add(tKey);

    const trims = Array.isArray(mp.trimestresSubmetidos) && mp.trimestresSubmetidos.length > 0
      ? mp.trimestresSubmetidos
      : (['I'] as Array<'I' | 'II' | 'III'>);
    const latestTrim = trims[trims.length - 1] || 'I';
    const wfStatus =
      params.getWorkflowStatus?.(mp.id, latestTrim) ||
      (mp.status === 'homologada'
        ? 'aprovada'
        : mp.status === 'submetida'
          ? 'submetida'
          : 'rascunho');

    if (wfStatus === 'submetida' || wfStatus === 'reenviada') {
      pendingTargets.push({
        miniPautaId: mp.id,
        classe: normC,
        turma: normT,
        disciplina: mp.disciplina,
        trimestre: latestTrim,
        teacherName: mp.teacherName || 'Docente',
      });
    } else if (wfStatus === 'aprovada') {
      approvedTurmas.add(tKey);
    }
  });

  const today = formatLocalDateYMD();
  const recordedTeacherIds = new Set<string>();
  params.todayAttendanceRecords.forEach((rec) => {
    if (rec.date !== today) return;
    if (
      hasRealSchool &&
      rec.schoolName &&
      !areSameCanonicalSchool({ name: rec.schoolName }, { name: params.schoolName })
    ) {
      return;
    }
    recordedTeacherIds.add(rec.teacherId || rec.teacherName);
  });

  const totalSchoolTurmasCount = discoveredTurmas.size;
  const homologatedTurmasCount = approvedTurmas.size;
  const closurePercent =
    totalSchoolTurmasCount > 0
      ? Math.min(100, Math.round((homologatedTurmasCount / totalSchoolTurmasCount) * 100))
      : 0;

  return {
    pendingMiniPautasCount: pendingTargets.length,
    nextPendingMiniPauta: pendingTargets[0] || null,
    attendanceRecordedToday: recordedTeacherIds.size,
    totalSchoolTeachers: params.schoolTeachersCount,
    pendingDmeAnnouncementsCount: params.pendingDmeAnnouncementsCount,
    homologatedTurmasCount,
    totalSchoolTurmasCount,
    closurePercent,
  };
}

export function buildAdminMissionSummary(params: {
  schools: AdminSchool[];
  miniPautas: TeacherMiniPautaRecord[];
  pendingApplications: PendingApplication[];
  activeEditais: Array<{ title: string; status?: string }>;
  nowMs?: number;
}): AdminMissionSummary {
  const schoolsWithLaunch = new Set<string>();
  params.schools.forEach((school) => {
    const hasLaunch = params.miniPautas.some((mp) => {
      if (!mp.schoolName) return false;
      return areSameCanonicalSchool({ name: mp.schoolName }, { name: school.name });
    });
    if (hasLaunch) schoolsWithLaunch.add(school.id || school.name);
  });

  const totalSchoolsCount = params.schools.length;
  const activeSchoolsCount = schoolsWithLaunch.size;
  const lowLaunchSchoolsCount = Math.max(0, totalSchoolsCount - activeSchoolsCount);

  const pendingOnly = params.pendingApplications.filter((a) => a.status === 'pendente');
  const sortedOldest = [...pendingOnly].sort((a, b) => {
    const ta = Date.parse(a.createdAt || '') || Number.MAX_SAFE_INTEGER;
    const tb = Date.parse(b.createdAt || '') || Number.MAX_SAFE_INTEGER;
    return ta - tb;
  });
  const oldestPendingWaitLabel =
    sortedOldest.length > 0
      ? formatOldestPendingAge(sortedOldest[0].createdAt, params.nowMs)
      : 'Sem pedidos em espera';

  const activeEditais = params.activeEditais.filter((e) => e.status !== 'concluido');
  const coveragePercent =
    totalSchoolsCount > 0 ? Math.round((activeSchoolsCount / totalSchoolsCount) * 100) : 0;

  return {
    lowLaunchSchoolsCount,
    totalSchoolsCount,
    activeSchoolsCount,
    pendingApprovalsCount: pendingOnly.length,
    oldestPendingWaitLabel,
    activeEditalTitle: activeEditais[0]?.title || null,
    activeEditaisCount: activeEditais.length,
    coveragePercent,
  };
}

function readTodayTeacherAttendanceSafe(): TeacherAttendanceRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(TEACHER_ATTENDANCE_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const RoleMissionCockpit: React.FC<RoleMissionCockpitProps> = ({
  activeRole,
  currentUser,
  schools = [],
  teachers = [],
  students = [],
  onOpenTeacherGradeLaunch,
  onOpenDirectorPauta,
  onNavigateView,
}) => {
  const [refreshTick, setRefreshTick] = useState(0);
  const [hasReceivedSync, setHasReceivedSync] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const bump = () => {
      setHasReceivedSync(true);
      setRefreshTick((v) => v + 1);
    };
    const events = [
      'sigre-data-synced',
      'sigre-minipautas-updated',
      'sigre-minipauta-workflow-updated',
      'sigre-attendance-updated',
      'sigre-announcements-updated',
      'ucore-approvals-updated',
      'ucore-teachers-updated',
      'ucore-students-updated',
      'sigre-pautas-finais-updated',
    ];
    events.forEach((ev) => window.addEventListener(ev, bump));
    const hydrationGuardTimer = window.setTimeout(() => {
      setHasReceivedSync(true);
    }, 850);
    return () => {
      window.clearTimeout(hydrationGuardTimer);
      events.forEach((ev) => window.removeEventListener(ev, bump));
    };
  }, [currentUser.id, activeRole]);

  const allMiniPautas = useMemo(
    () => getStoredMiniPautas(),
    [currentUser.id, activeRole, refreshTick]
  );

  // 1. PROFESSOR MISSION
  const teacherSummary = useMemo(() => {
    if (activeRole !== 'professor') return null;
    const userCand = {
      id: currentUser.id,
      biNif: currentUser.biNumber,
      email: (currentUser.email || '').trim().toLowerCase(),
      name: `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim(),
      schoolId: currentUser.schoolId,
      schoolName: currentUser.schoolName,
    };
    const allTeachers = teachers.length > 0 ? teachers : getStoredTeachers();
    const matchedTeacher = allTeachers.find((t) => isSameCanonicalTeacher(t, userCand));
    const assignments = getEffectiveTeacherAssignments(
      matchedTeacher || (currentUser as any)
    );
    const studentsCountByTurma = new Map<string, number>();
    students.forEach((s) => {
      const k = `${normalizeClasseName(s.classe || '')}::${normalizeTurmaName(s.turma || '')}`;
      studentsCountByTurma.set(k, (studentsCountByTurma.get(k) || 0) + 1);
    });

    return buildTeacherMissionSummary({
      assignments,
      miniPautas: allMiniPautas,
      studentsCountByTurma,
      fallbackDisciplinas: matchedTeacher?.disciplinas || (currentUser as any)?.disciplinas,
      getWorkflowStatus: (id, trim) => getMiniPautaWorkflow(id, trim)?.estado || null,
    });
  }, [activeRole, currentUser, teachers, students, allMiniPautas, refreshTick]);

  // 2. DIRECTOR MISSION
  const directorSummary = useMemo(() => {
    if (activeRole !== 'diretor') return null;
    const targetSchoolName = currentUser.schoolName || '';
    const schoolTeachersCount = teachers.filter((t) =>
      targetSchoolName && t.schoolName
        ? areSameCanonicalSchool({ name: t.schoolName }, { name: targetSchoolName })
        : true
    ).length;
    const schoolDemands = filterUnifiedDemandsForActor(readUnifiedAnnouncementsCache(), {
      role: 'diretor',
      schoolId: currentUser.schoolId,
      schoolName: targetSchoolName,
    });
    const pendingDmeAnnouncementsCount = schoolDemands.filter((d) => d.status !== 'concluido').length;
    const cachedTurmas = getCachedRealTurmas(currentUser.schoolId, targetSchoolName);
    const schoolTurmaKeys = cachedTurmas.map(
      (t) => `${normalizeClasseName(t.classe)}::${normalizeTurmaName(t.nome)}`
    );

    return buildDirectorMissionSummary({
      schoolId: currentUser.schoolId,
      schoolName: targetSchoolName,
      miniPautas: allMiniPautas,
      schoolTeachersCount,
      todayAttendanceRecords: readTodayTeacherAttendanceSafe(),
      pendingDmeAnnouncementsCount,
      schoolTurmaKeys,
      getWorkflowStatus: (id, trim) => getMiniPautaWorkflow(id, trim)?.estado || null,
    });
  }, [activeRole, currentUser, teachers, allMiniPautas, refreshTick]);

  // 3. ADMIN / DME MISSION
  const adminSummary = useMemo(() => {
    if (activeRole !== 'admin') return null;
    const pendingApps = getPendingApplications();
    const editais = readUnifiedAnnouncementsCache();
    return buildAdminMissionSummary({
      schools,
      miniPautas: allMiniPautas,
      pendingApplications: pendingApps,
      activeEditais: editais,
    });
  }, [activeRole, schools, allMiniPautas, refreshTick]);

  // Evita "flash of zero" no 1.º instante enquanto a hidratação inicial decorre sem dados em cache
  const isWaitingInitialHydration =
    !hasReceivedSync &&
    allMiniPautas.length === 0 &&
    ((activeRole === 'professor' && (teacherSummary?.items.length ?? 0) === 0) ||
      (activeRole === 'diretor' &&
        (directorSummary?.totalSchoolTeachers ?? 0) === 0 &&
        (directorSummary?.totalSchoolTurmasCount ?? 0) === 0) ||
      (activeRole === 'admin' && (adminSummary?.totalSchoolsCount ?? 0) === 0));

  if (isWaitingInitialHydration) {
    return (
      <section
        id="role-mission-cockpit"
        aria-label="A carregar missão do cargo"
        aria-busy="true"
        className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-3 sm:pt-4 pb-2"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          <div className="lg:col-span-7 rounded-[26px] bg-[var(--sigre-surface)] border border-[var(--sigre-border)] shadow-[var(--shadow-soft-card)] p-4 sm:p-5 space-y-4 animate-pulse">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-2xl bg-[var(--sigre-bg)]" />
              <div className="space-y-2 flex-1">
                <div className="h-3 w-36 rounded-full bg-[var(--sigre-bg)]" />
                <div className="h-5 w-52 rounded-full bg-[var(--sigre-bg)]" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="h-24 rounded-[12px] bg-[var(--sigre-bg)]" />
              <div className="h-24 rounded-[12px] bg-[var(--sigre-bg)]" />
              <div className="h-24 rounded-[12px] bg-[var(--sigre-bg)]" />
            </div>
          </div>
          <div className="lg:col-span-5 rounded-[26px] bg-[var(--sigre-surface)] border border-[var(--sigre-border)] shadow-[var(--shadow-soft-card)] p-4 sm:p-5 space-y-4 animate-pulse">
            <div className="h-5 w-44 rounded-full bg-[var(--sigre-bg)]" />
            <div className="h-3 w-full rounded-full bg-[var(--sigre-bg)]" />
            <div className="h-16 w-full rounded-[12px] bg-[var(--sigre-bg)]" />
          </div>
        </div>
      </section>
    );
  }

  if (activeRole === 'professor' && teacherSummary) {
    const target = teacherSummary.nextTarget;
    return (
      <section
        id="role-mission-cockpit"
        aria-label="Caderneta de Hoje — Missão do Docente"
        className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-3 sm:pt-4 pb-2"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* Missão Imediata: Caderneta de Hoje */}
          <div className="lg:col-span-7 rounded-[26px] bg-[var(--sigre-surface)] border border-[var(--sigre-border)] shadow-[var(--shadow-soft-card)] p-4 sm:p-5 flex flex-col justify-between gap-4">
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2">
                  <span className="w-9 h-9 rounded-2xl bg-[var(--sigre-accent-soft)] text-[var(--sigre-accent)] flex items-center justify-center shrink-0">
                    <SigreIcon name="edit_note" size={20} filled />
                  </span>
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--sigre-accent)]">
                      Missão Imediata · {teacherSummary.activeTrimestre}º Trimestre
                    </p>
                    <h2 className="text-[18px] font-bold tracking-[-0.02em] text-[var(--sigre-ink)] leading-tight m-0">
                      Caderneta de Hoje
                    </h2>
                  </div>
                </div>
                <StatusPill tone={teacherSummary.draftCount > 0 ? 'warning' : 'success'}>
                  {teacherSummary.items.length === 0
                    ? 'Aguardando turma'
                    : teacherSummary.draftCount > 0
                      ? `${teacherSummary.draftCount} por concluir`
                      : 'Todas encaminhadas'}
                </StatusPill>
              </div>

              <p className="text-[13.5px] font-medium text-[var(--sigre-ink-secondary)] tabular-nums">
                {target
                  ? target.stage === 'selada_direccao'
                    ? `Selada · ${target.turma}`
                    : `${target.evaluatedCount}/${target.totalStudents || '—'} avaliados`
                  : 'Sem turmas atribuídas.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              {target ? (
                <ActionProgressButton
                  type="button"
                  icon="edit_note"
                  label={`Lançar notas: ${target.classe} ${target.turma} (${target.disciplina})`}
                  className="w-full sm:w-auto h-auto min-h-[44px] py-2.5 sm:py-2 whitespace-normal sm:whitespace-nowrap text-center leading-snug"
                  onClick={() => {
                    setPendingMiniPautaDeepLink({
                      classe: target.classe,
                      turma: target.turma,
                      disciplina: target.disciplina,
                      trimestre: target.trimestre,
                      schoolName: currentUser.schoolName,
                    });
                    onOpenTeacherGradeLaunch({
                      classe: target.classe,
                      turma: target.turma,
                      disciplina: target.disciplina,
                      trimestre: target.trimestre,
                    });
                  }}
                />
              ) : (
                <ActionProgressButton
                  type="button"
                  icon="groups"
                  label="Abrir Minha Turma"
                  className="w-full sm:w-auto h-auto min-h-[44px] py-2.5 sm:py-2 whitespace-normal sm:whitespace-nowrap text-center leading-snug"
                  onClick={() => onNavigateView('professor-turma')}
                />
              )}

              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  onNavigateView('professor-presenca');
                }}
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)] text-[12.5px] font-semibold text-[var(--sigre-ink)] active:scale-[0.98] transition-all duration-150 cursor-pointer"
              >
                <SigreIcon name="fact_check" size={16} className="text-[var(--sigre-accent)]" />
                <span>Registar presenças de hoje</span>
              </button>
            </div>
          </div>

          {/* Stakes Tangíveis (Estilo Forest): Integridade das Cadernetas */}
          <div className="lg:col-span-5 rounded-[26px] bg-[var(--sigre-surface)] border border-[var(--sigre-border)] shadow-[var(--shadow-soft-card)] p-4 sm:p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <SigreIcon name="verified" size={18} filled className="text-[#1E2024]" />
                  <h3 className="text-[14.5px] font-bold text-[var(--sigre-ink)] m-0">
                    Integridade das Cadernetas
                  </h3>
                </div>
                <span className="text-[12.5px] font-bold tabular-nums text-[var(--sigre-ink)]">
                  {teacherSummary.completionPercent}%
                </span>
              </div>

              <div className="h-2.5 w-full rounded-full bg-[var(--sigre-bg)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#1E2024] transition-[width] duration-300"
                  style={{ width: `${Math.max(teacherSummary.completionPercent, teacherSummary.items.length > 0 ? 6 : 0)}%` }}
                />
              </div>

              {teacherSummary.items.length > 0 ? (
                <div className="space-y-1.5 max-h-[132px] overflow-y-auto pr-1">
                  {teacherSummary.items.slice(0, 4).map((item) => {
                    const stageMeta =
                      item.stage === 'selada_direccao'
                        ? { label: 'Selada pela Direcção', tone: 'success' as const, icon: 'verified' }
                        : item.stage === 'pronta_para_selar'
                          ? { label: 'Pronta para Selar', tone: 'alert-soft' as const, icon: 'workspace_premium' }
                          : { label: 'Em Rascunho', tone: 'warning' as const, icon: 'edit_document' };

                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          setPendingMiniPautaDeepLink({
                            classe: item.classe,
                            turma: item.turma,
                            disciplina: item.disciplina,
                            trimestre: item.trimestre,
                            schoolName: currentUser.schoolName,
                          });
                          onOpenTeacherGradeLaunch({
                            classe: item.classe,
                            turma: item.turma,
                            disciplina: item.disciplina,
                            trimestre: item.trimestre,
                          });
                        }}
                        className="w-full flex flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2 rounded-[12px] bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)]/60 px-3 py-2.5 text-left active:scale-[0.98] transition-all duration-150 cursor-pointer"
                      >
                        <span className="text-[12px] font-semibold text-[var(--sigre-ink)] break-words leading-snug sm:truncate">
                          {item.classe} {item.turma} · {item.disciplina}
                        </span>
                        <StatusPill tone={stageMeta.tone} icon={stageMeta.icon}>
                          {stageMeta.label}
                        </StatusPill>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[12.5px] text-[var(--sigre-muted)]">
                  Sem disciplinas atribuídas.
                </p>
              )}
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (activeRole === 'diretor' && directorSummary) {
    return (
      <section
        id="role-mission-cockpit"
        aria-label="Mesa da Direcção — Acções de Hoje"
        className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-3 sm:pt-4 pb-2"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* Missão Imediata: Mesa da Direcção */}
          <div className="lg:col-span-7 rounded-[26px] bg-[var(--sigre-surface)] border border-[var(--sigre-border)] shadow-[var(--shadow-soft-card)] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-2xl bg-[var(--sigre-accent-soft)] text-[var(--sigre-accent)] flex items-center justify-center shrink-0">
                  <SigreIcon name="assignment_turned_in" size={20} filled />
                </span>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--sigre-accent)]">
                    Missão Imediata · Direcção Escolar
                  </p>
                  <h2 className="text-[18px] font-bold tracking-[-0.02em] text-[var(--sigre-ink)] leading-tight m-0">
                    Mesa da Direcção — Acções de Hoje
                  </h2>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  if (directorSummary.nextPendingMiniPauta) {
                    setPendingMiniPautaDeepLink({
                      miniPautaId: directorSummary.nextPendingMiniPauta.miniPautaId,
                      classe: directorSummary.nextPendingMiniPauta.classe,
                      turma: directorSummary.nextPendingMiniPauta.turma,
                      disciplina: directorSummary.nextPendingMiniPauta.disciplina,
                      trimestre: directorSummary.nextPendingMiniPauta.trimestre,
                      schoolName: currentUser.schoolName,
                    });
                  }
                  onOpenDirectorPauta(directorSummary.nextPendingMiniPauta);
                }}
                className="rounded-[12px] bg-[var(--sigre-bg)] hover:bg-[var(--sigre-accent-soft)]/70 p-3.5 text-left active:scale-[0.98] transition-all duration-150 cursor-pointer space-y-1"
              >
                <div className="flex items-center justify-between">
                  <SigreIcon name="verified" size={18} className="text-[var(--sigre-accent)]" />
                  <span className="text-[20px] font-bold tabular-nums text-[var(--sigre-ink)]">
                    {directorSummary.pendingMiniPautasCount}
                  </span>
                </div>
                <p className="text-[12px] font-bold text-[var(--sigre-ink)] leading-snug">
                  Mini-pautas por homologar
                </p>
                <p className="text-[11px] font-semibold text-[var(--sigre-accent)]">
                  {directorSummary.nextPendingMiniPauta
                    ? `Abrir ${directorSummary.nextPendingMiniPauta.classe} ${directorSummary.nextPendingMiniPauta.turma}`
                    : 'Abrir mesa de pautas'}
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  onNavigateView('diretor-presenca');
                }}
                className="rounded-[12px] bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)]/70 p-3.5 text-left active:scale-[0.98] transition-all duration-150 cursor-pointer space-y-1"
              >
                <div className="flex items-center justify-between">
                  <SigreIcon name="fact_check" size={18} className="text-[#1E2024]" />
                  <span className="text-[20px] font-bold tabular-nums text-[var(--sigre-ink)]">
                    {directorSummary.attendanceRecordedToday}/{directorSummary.totalSchoolTeachers}
                  </span>
                </div>
                <p className="text-[12px] font-bold text-[var(--sigre-ink)] leading-snug">
                  Ponto docente de hoje
                </p>
                <p className="text-[11px] font-semibold text-[var(--sigre-accent)]">
                  Abrir livro de ponto
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  onNavigateView('diretor-anuncios');
                }}
                className="rounded-[12px] bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)]/70 p-3.5 text-left active:scale-[0.98] transition-all duration-150 cursor-pointer space-y-1"
              >
                <div className="flex items-center justify-between">
                  <SigreIcon name="campaign" size={18} className="text-[#383B42]" />
                  <span className="text-[20px] font-bold tabular-nums text-[var(--sigre-ink)]">
                    {directorSummary.pendingDmeAnnouncementsCount}
                  </span>
                </div>
                <p className="text-[12px] font-bold text-[var(--sigre-ink)] leading-snug">
                  Comunicados da DME
                </p>
                <p className="text-[11px] font-semibold text-[var(--sigre-accent)]">
                  {directorSummary.pendingDmeAnnouncementsCount > 0
                    ? 'Confirmar cumprimento'
                    : 'Ver sala de comunicados'}
                </p>
              </button>
            </div>
          </div>

          {/* Stakes Tangíveis: Fecho Trimestral da Escola */}
          <div className="lg:col-span-5 rounded-[26px] bg-[var(--sigre-surface)] border border-[var(--sigre-border)] shadow-[var(--shadow-soft-card)] p-4 sm:p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <SigreIcon name="workspace_premium" size={19} filled className="text-[var(--sigre-accent)]" />
                  <h3 className="text-[15px] font-bold text-[var(--sigre-ink)] m-0">
                    Fecho Trimestral da Escola
                  </h3>
                </div>
                <StatusPill tone={directorSummary.closurePercent === 100 ? 'success' : 'alert-soft'}>
                  {directorSummary.closurePercent}%
                </StatusPill>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between text-[12.5px]">
                  <span className="font-semibold text-[var(--sigre-ink)] tabular-nums">
                    {directorSummary.homologatedTurmasCount} de {directorSummary.totalSchoolTurmasCount} turmas homologadas
                  </span>
                  <span className="text-[var(--sigre-muted)]">Selo oficial</span>
                </div>
                <div className="h-3 w-full rounded-full bg-[var(--sigre-bg)] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-[width] duration-300 ${
                      directorSummary.closurePercent === 100
                        ? 'bg-[#1E2024]'
                        : 'bg-[#E05A4F]'
                    }`}
                    style={{
                      width: `${Math.max(directorSummary.closurePercent, directorSummary.totalSchoolTurmasCount > 0 ? 5 : 0)}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-[12px] font-semibold text-[var(--sigre-muted)] tabular-nums">
                {directorSummary.pendingMiniPautasCount} pendentes
              </span>
              <ActionProgressButton
                type="button"
                size="sm"
                icon="verified"
                label="Revisar pautas"
                className="w-full sm:w-auto min-h-[40px] sm:min-h-0"
                onClick={() => onOpenDirectorPauta(directorSummary.nextPendingMiniPauta)}
              />
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (activeRole === 'admin' && adminSummary) {
    return (
      <section
        id="role-mission-cockpit"
        aria-label="Radar Municipal do Dia"
        className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-3 sm:pt-4 pb-2"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* Missão Imediata: Radar Municipal do Dia */}
          <div className="lg:col-span-8 rounded-[26px] bg-[var(--sigre-surface)] border border-[var(--sigre-border)] shadow-[var(--shadow-soft-card)] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-2xl bg-[var(--sigre-accent-soft)] text-[var(--sigre-accent)] flex items-center justify-center shrink-0">
                  <SigreIcon name="radar" size={20} filled />
                </span>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--sigre-accent)]">
                    Missão Imediata · Direcção Municipal (DME)
                  </p>
                  <h2 className="text-[18px] font-bold tracking-[-0.02em] text-[var(--sigre-ink)] leading-tight m-0">
                    Radar Municipal do Dia
                  </h2>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  onNavigateView('admin-estatisticas');
                }}
                className="rounded-[12px] bg-[var(--sigre-bg)] hover:bg-[var(--sigre-accent-soft)]/70 p-3.5 text-left active:scale-[0.98] transition-all duration-150 cursor-pointer space-y-1"
              >
                <div className="flex items-center justify-between">
                  <SigreIcon name="warning" size={18} className="text-[#E05A4F]" />
                  <span className="text-[20px] font-bold tabular-nums text-[var(--sigre-ink)]">
                    {adminSummary.lowLaunchSchoolsCount}
                  </span>
                </div>
                <p className="text-[12px] font-bold text-[var(--sigre-ink)] leading-snug">
                  Escolas com baixo lançamento
                </p>
                <p className="text-[11px] font-semibold text-[var(--sigre-accent)]">
                  Ver escolas em atraso
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  onNavigateView('admin-aprovacoes');
                }}
                className="rounded-[12px] bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)]/70 p-3.5 text-left active:scale-[0.98] transition-all duration-150 cursor-pointer space-y-1"
              >
                <div className="flex items-center justify-between">
                  <SigreIcon name="verified_user" size={18} className="text-[var(--sigre-accent)]" />
                  <span className="text-[20px] font-bold tabular-nums text-[var(--sigre-ink)]">
                    {adminSummary.pendingApprovalsCount}
                  </span>
                </div>
                <p className="text-[12px] font-bold text-[var(--sigre-ink)] leading-snug">
                  Pedidos de aprovação
                </p>
                <p className="text-[11px] font-medium text-[var(--sigre-muted)] truncate">
                  Mais antigo: <strong className="text-[var(--sigre-ink)]">{adminSummary.oldestPendingWaitLabel}</strong>
                </p>
                <p className="text-[11px] font-semibold text-[var(--sigre-accent)]">
                  Abrir fila de homologação
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  onNavigateView('admin-anuncios');
                }}
                className="rounded-[12px] bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)]/70 p-3.5 text-left active:scale-[0.98] transition-all duration-150 cursor-pointer space-y-1"
              >
                <div className="flex items-center justify-between">
                  <SigreIcon name="campaign" size={18} className="text-[#1E2024]" />
                  <span className="text-[20px] font-bold tabular-nums text-[var(--sigre-ink)]">
                    {adminSummary.activeEditaisCount}
                  </span>
                </div>
                <p className="text-[12px] font-bold text-[var(--sigre-ink)] leading-snug">
                  Edital municipal activo
                </p>
                <p className="text-[11px] font-medium text-[var(--sigre-muted)] truncate">
                  {adminSummary.activeEditalTitle || 'Nenhum edital aberto'}
                </p>
                <p className="text-[11px] font-semibold text-[var(--sigre-accent)]">
                  Gerir editais e prazos
                </p>
              </button>
            </div>
          </div>

          {/* Stakes Tangíveis: Cobertura de Lançamento na Rede */}
          <div className="lg:col-span-4 rounded-[26px] bg-[var(--sigre-surface)] border border-[var(--sigre-border)] shadow-[var(--shadow-soft-card)] p-4 sm:p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[14px] font-bold text-[var(--sigre-ink)]">
                  Ritmo da Rede Municipal
                </span>
                <StatusPill tone={adminSummary.coveragePercent >= 80 ? 'success' : 'warning'}>
                  {adminSummary.coveragePercent}%
                </StatusPill>
              </div>
              <p className="text-[12.5px] font-semibold text-[var(--sigre-ink)] tabular-nums">
                {adminSummary.activeSchoolsCount} de {adminSummary.totalSchoolsCount} escolas com pautas lançadas
              </p>
              <div className="h-3 w-full rounded-full bg-[var(--sigre-bg)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--sigre-accent)] transition-[width] duration-300"
                  style={{ width: `${Math.max(adminSummary.coveragePercent, adminSummary.totalSchoolsCount > 0 ? 5 : 0)}%` }}
                />
              </div>
            </div>
            <ActionProgressButton
              type="button"
              size="sm"
              icon="verified_user"
              label="Abrir fila de homologação"
              onClick={() => onNavigateView('admin-aprovacoes')}
            />
          </div>
        </div>
      </section>
    );
  }

  return null;
};
