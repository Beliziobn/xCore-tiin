import React, { useState, useMemo, useEffect, Suspense } from 'react';
import { Search, ArrowLeft, Check, CheckCircle2, AlertCircle, Award, RefreshCw, FileText, CalendarCheck, Lock, LayoutList, LayoutGrid, ArrowUpDown, X, Users, AlertTriangle, ChevronRight, Megaphone, FileDown, Trash2, Pencil } from 'lucide-react';
import { StudentProfile } from '../../data/teacherData';
import { lazyWithChunkRetry } from '../../utils/runtimeRecovery';
import { triggerHaptic } from '../../utils/haptics';
import { useVisualViewportKeyboard } from '../../hooks/useVisualViewportKeyboard';
import {
  loadStudentRegistrationModal,
  loadTurmaStudentListPdfModal,
  loadPautaPdfExportModal,
  loadTeacherBoletimNotasModal,
} from '../../utils/routePrefetch';
import { ModalLoadingSkeleton } from '../common/ViewSkeletons';

const StudentRegistrationModal = lazyWithChunkRetry(loadStudentRegistrationModal);
const TurmaStudentListPdfModal = lazyWithChunkRetry(loadTurmaStudentListPdfModal);
const PautaPdfExportModal = lazyWithChunkRetry(loadPautaPdfExportModal);
const TeacherBoletimNotasModal = lazyWithChunkRetry(loadTeacherBoletimNotasModal);
import type {
  StudentRegistrationData,
  SchoolAnnouncement,
  AdminSchool,
  UserAccount,
  TeacherTurmaAssignment,
} from '../../types';
import { getStoredAnnouncements, isAnnouncementExpired } from '../../utils/announcementStorage';
import { deleteStudent, getStoredStudents } from '../../utils/studentStorage';
import {
  getStoredTeachers,
  getEffectiveTeacherAssignments,
  getTeacherAssignmentTimestamp,
  isSameCanonicalTeacher,
} from '../../utils/teacherStorage';
import { isPlaceholderSchoolName, resolveCanonicalSchool } from '../../utils/schoolMatcher';
import { saveTeacherMiniPautaAsync, restoreMiniPautaSnapshotAsync, consolidateTurmaPauta, getTurmaRosterAndTeacherInfo, normalizeStudentMatchKey, buildCanonicalMiniPautaId, calcMT, calcMFD, calcMACFromEvaluations, calcOfficialMT3ExamClass, calcOfficialMFED, calcOfficialMEC, calcOfficialMFDCombined, applySpecialExamOverride, isNationalExamClass, isTwelfthGradeExamClass, isArt35NegativeMention, roundOfficialUnit, getGradingScaleForClass, getDisciplinasForClass, getAssignedDisciplinasForTeacherTurma, getExistingMiniPautaRecord, isTeacherOwnerOfMiniPautaRecord, formatGradeForClass, isPassingGradeForClass, formatNumericScoreClean, numericToQualitativeLabel } from '../../utils/miniPautaStorage';
import {
  getEvaluationRule,
  getRegimePedagogicoShortLabel,
  isFifthOrSixthClass,
  QUALITATIVE_GRADES,
  suggestQualitativeFromScore,
  validateMiniPautaRows,
  type QualitativeGradeLabel,
  type RegimePedagogico,
} from '../../data/educationStructure';
import { resolveTurmaRegimePedagogico } from '../../services/schoolStructureService';
import { normalizeClasseName, normalizeTurmaName } from '../../utils/turmaStudentsService';
import { subscribeSigreBroadcast } from '../../utils/realtimeBroadcast';
import { safeReadLocalStorageArray } from '../../utils/gradeDataSanitizer';
import {
  ActionProgressButton,
  ConfirmDestructiveAction,
  ModalShell,
  SoftTabs,
  StatusPill,
} from '../ui/SigrePrimitives';
import { SmoothCollapse } from '../ui/SmoothCollapse';
import { SigreIcon } from '../ui/SigreIcon';
import {
  showGlobalSaveSpinner,
  hideGlobalSaveSpinner,
  showGlobalSaveToast,
  showGlobalFeedback,
} from '../ui/SaveFeedbackProvider';
import {
  InstitutionalSealModal,
  generateSigreAuthenticityCode,
  type InstitutionalSealMetric,
} from '../common/InstitutionalSealCard';
import {
  consumePendingMiniPautaDeepLink,
  formatWorkflowDateTime,
  getMiniPautaWorkflow,
  getWorkflowStatusMeta,
  syncMiniPautaWorkflowsFromSupabase,
  transitionMiniPautaWorkflow,
  type MiniPautaWorkflowStatus,
} from '../../services/miniPautaWorkflowService';
import {
  safeArray,
  safeTrim,
  sanitizeMiniPautaPayloadForSubmit,
} from '../../utils/gradeDataSanitizer';
import { MobileFilterChips } from '../mobile-native/MobileFilterChips';

interface TeacherClassPageProps {
  onBackToStats: () => void;
  onSelectStudent: (student: StudentProfile) => void;
  onAddStudent?: (newStudent: StudentRegistrationData) => void | Promise<void>;
  onNavigateToAttendance?: () => void;
  students: StudentProfile[];
  currentUser?: UserAccount | null;
  schoolName?: string;
  schoolId?: string;
  schools?: AdminSchool[];
}

export const TeacherClassPage: React.FC<TeacherClassPageProps> = React.memo(({
  onBackToStats,
  onSelectStudent,
  onAddStudent,
  onNavigateToAttendance,
  students = [],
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
  const [editingStudent, setEditingStudent] = useState<StudentRegistrationData | null>(null);
  const [isTurmaPdfModalOpen, setIsTurmaPdfModalOpen] = useState(false);
  const [isPautaPdfModalOpen, setIsPautaPdfModalOpen] = useState(false);
  const [isBoletimModalOpen, setIsBoletimModalOpen] = useState(false);
  const [isAnnouncementsModalOpen, setIsAnnouncementsModalOpen] = useState(false);
  const [isGradeModalOpen, setIsGradeModalOpen] = useState(false);

  const [activeWorkspaceTab, setActiveWorkspaceTab] = useState<'alunos' | 'lancar-notas'>(() =>
    currentUser?.role === 'professor' ? 'lancar-notas' : 'alunos'
  );
  const [workflowVersion, setWorkflowVersion] = useState(0);
  const [teacherCorrectionReply, setTeacherCorrectionReply] = useState('');
  const [isSubmittingWorkflow, setIsSubmittingWorkflow] = useState(false);
  const [workflowHistoryOpen, setWorkflowHistoryOpen] = useState(false);
  const [isPreSubmitModalOpen, setIsPreSubmitModalOpen] = useState(false);
  const [sealedSubmissionModal, setSealedSubmissionModal] = useState<{
    title: string;
    subtitle: string;
    metrics: InstitutionalSealMetric[];
    authenticityCode: string;
    timestampIso: string;
  } | null>(null);

  const [teacherVersion, setTeacherVersion] = useState(0);

  // Resolver turmas oficialmente atribuídas ao professor autenticado pela Direção/Subdireção Pedagógica
  const teacherAssignmentScope = useMemo<{
    assignedTurmas: TeacherTurmaAssignment[];
    fallbackDisciplinas: string;
  }>(() => {
    if (!currentUser || currentUser.role !== 'professor') {
      return { assignedTurmas: [], fallbackDisciplinas: '' };
    }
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
      safeReadLocalStorageArray<any>('ucore_director_teachers_v1').forEach((t: any) => {
        if (matchesUserRecord(t)) candidates.push(t);
      });
      safeReadLocalStorageArray<any>('ucore_admin_teachers').forEach((t: any) => {
        if (matchesUserRecord(t)) candidates.push(t);
      });
      safeReadLocalStorageArray<any>('ucore_registered_users').forEach((u: any) => {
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

      if (candidates.length === 0) {
        return {
          assignedTurmas: [],
          fallbackDisciplinas: String((currentUser as any).subject || '').trim(),
        };
      }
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
      return {
        assignedTurmas: getEffectiveTeacherAssignments(bestRec),
        fallbackDisciplinas: String(
          bestRec.disciplinas || bestRec.registrationData?.disciplinas || bestRec.subject || ''
        ).trim(),
      };
    } catch {}
    return { assignedTurmas: [], fallbackDisciplinas: '' };
  }, [currentUser, schoolName, teacherVersion]);

  const teacherAssignedTurmas = teacherAssignmentScope.assignedTurmas;
  const teacherFallbackDisciplinas = teacherAssignmentScope.fallbackDisciplinas;

  const inferAssignmentRegimeHint = (
    asgList: TeacherTurmaAssignment[],
    classe: string
  ): RegimePedagogico | undefined => {
    if (!isFifthOrSixthClass(classe)) return undefined;
    for (const asg of asgList) {
      const rawReg = (asg as any)?.regimePedagogico || (asg as any)?.regime_pedagogico;
      if (rawReg === 'MONODOCENCIA_ASSISTIDA' || rawReg === 'monodocencia_coadjuvada') {
        return 'MONODOCENCIA_ASSISTIDA';
      }
      if (rawReg === 'REGIME_REGULAR') return 'REGIME_REGULAR';
      const rawTurmaId = String((asg as any)?.turmaId || '');
      if (
        rawTurmaId.includes('monodocencia-assistida') ||
        rawTurmaId.includes('monodocencia_assistida')
      ) {
        return 'MONODOCENCIA_ASSISTIDA';
      }
      const subjLower = String(asg.subject || '').toLowerCase();
      if (
        subjLower.includes('monodocência assistida') ||
        subjLower.includes('monodocencia assistida') ||
        subjLower.includes('coadjuvada') ||
        subjLower.includes('ciências integradas') ||
        subjLower.includes('ciencias integradas') ||
        subjLower.includes('cidadania e desenvolvimento') ||
        subjLower.includes('educação física e artística') ||
        subjLower.includes('educacao fisica e artistica') ||
        subjLower.includes('língua francesa') ||
        subjLower.includes('lingua francesa') ||
        subjLower.includes('língua de angola') ||
        subjLower.includes('lingua de angola')
      ) {
        return 'MONODOCENCIA_ASSISTIDA';
      }
      if (
        subjLower.includes('ciências da natureza') ||
        subjLower.includes('ciencias da natureza') ||
        subjLower.includes('história') ||
        subjLower.includes('historia') ||
        subjLower.includes('geografia') ||
        subjLower.includes('educação moral') ||
        subjLower.includes('educacao moral') ||
        subjLower.includes('educação manual') ||
        subjLower.includes('educacao manual') ||
        subjLower.includes('educação musical') ||
        subjLower.includes('educacao musical')
      ) {
        return 'REGIME_REGULAR';
      }
    }
    return undefined;
  };

  const getDisciplinesForTurma = (
    classe: string,
    turma: string,
    preferredRegimeOverride?: RegimePedagogico | null
  ): string[] => {
    const normC = normalizeClasseName(classe);
    const normT = normalizeTurmaName(turma);
    const allMatches = teacherAssignedTurmas.filter(
      (a) => normalizeClasseName(a.gradeClass) === normC && normalizeTurmaName(a.turma) === normT
    );
    const matches =
      preferredRegimeOverride && isFifthOrSixthClass(normC)
        ? allMatches.filter((a) => {
            const hint = inferAssignmentRegimeHint([a], normC);
            return !hint || hint === preferredRegimeOverride;
          })
        : allMatches;
    const targetMatches = matches.length > 0 ? matches : allMatches;
    const preferredRegime = preferredRegimeOverride || inferAssignmentRegimeHint(targetMatches, normC);
    const matchedTurmaId = targetMatches.map((a) => (a as any)?.turmaId).find(Boolean);
    const regime56 = isFifthOrSixthClass(normC)
      ? resolveTurmaRegimePedagogico({
          schoolId: effectiveSchoolId,
          schoolName: effectiveSchoolName,
          classe: normC,
          turma: normT,
          turmaId: matchedTurmaId,
          preferredRegime,
          fallback: preferredRegime || 'REGIME_REGULAR',
        })
      : undefined;
    return Array.from(
      new Set(
        targetMatches.flatMap((asg) =>
          getAssignedDisciplinasForTeacherTurma(
            asg.subject,
            teacherFallbackDisciplinas,
            normC,
            regime56
          )
        )
      )
    );
  };

  const uniqueAssignedTurmas = useMemo(() => {
    const seen = new Set<string>();
    const unique: TeacherTurmaAssignment[] = [];
    for (const asg of teacherAssignedTurmas) {
      const normC = normalizeClasseName(asg.gradeClass);
      const normT = normalizeTurmaName(asg.turma);
      const hint = inferAssignmentRegimeHint([asg], normC);
      const k = hint ? `${normC}::${normT}::${hint}` : `${normC}::${normT}`;
      if (seen.has(k)) continue;
      seen.add(k);
      unique.push(asg);
    }
    return unique;
  }, [teacherAssignedTurmas]);

  // Normalização estrita na entrada: garantir que a lista de alunos é sempre um array válido
  const safePropStudents = useMemo(() => safeArray<StudentProfile>(students), [students]);

  // Detectar a classe, turma e sala inicial a partir da turma atribuída ao professor ou dos alunos da escola
  const initialStudent = safePropStudents[0];
  const primaryAssigned = safeArray<TeacherTurmaAssignment>(teacherAssignedTurmas)[0];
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
  const [selectedMiniPautaRegime56, setSelectedMiniPautaRegime56] = useState<RegimePedagogico | null>(() =>
    primaryAssigned?.gradeClass
      ? inferAssignmentRegimeHint([primaryAssigned], normalizeClasseName(primaryAssigned.gradeClass)) || null
      : null
  );
  const [selectedTrimestre, setSelectedTrimestre] = useState<'I' | 'II' | 'III'>('I');
  const [selectedDiscipline, setSelectedDiscipline] = useState('Língua Portuguesa');
  const [gradeInputs, setGradeInputs] = useState<
    Record<
      string,
      {
        mac: number;
        nt: number;
        faltasInjustificadas?: number;
        qualitativa?: QualitativeGradeLabel | '';
        qualitativaManual?: boolean;
      }
    >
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
  const [gradeSaveError, setGradeSaveError] = useState<string | null>(null);
  const [isSavingGrades, setIsSavingGrades] = useState(false);
  const { isKeyboardOpen, keyboardInset } = useVisualViewportKeyboard();
  const [activeGradeStudentIdx, setActiveGradeStudentIdx] = useState<number>(0);
  const [studentToDelete, setStudentToDelete] = useState<{ id: string; name: string } | null>(null);
  const [miniPautasVersion, setMiniPautasVersion] = useState(0);

  useEffect(() => {
    let miniPautaTimer: number | null = null;
    let teacherTimer: number | null = null;
    let workflowTimer: number | null = null;

    const scheduleMiniPautaRefresh = () => {
      if (miniPautaTimer !== null) window.clearTimeout(miniPautaTimer);
      miniPautaTimer = window.setTimeout(() => {
        miniPautaTimer = null;
        setMiniPautasVersion((v) => v + 1);
      }, 160);
    };

    const scheduleTeacherRefresh = () => {
      if (teacherTimer !== null) window.clearTimeout(teacherTimer);
      teacherTimer = window.setTimeout(() => {
        teacherTimer = null;
        setTeacherVersion((v) => v + 1);
      }, 160);
    };

    const scheduleWorkflowRefresh = () => {
      if (workflowTimer !== null) window.clearTimeout(workflowTimer);
      workflowTimer = window.setTimeout(() => {
        workflowTimer = null;
        setWorkflowVersion((v) => v + 1);
      }, 160);
    };

    const onGlobalSynced = () => {
      scheduleMiniPautaRefresh();
      scheduleTeacherRefresh();
    };

    const onStorageEvent = (e: StorageEvent) => {
      if (
        !e.key ||
        e.key === 'sigre_teacher_mini_pautas_v5_blank' ||
        e.key === 'ucore_admin_students' ||
        e.key === 'ucore_teacher_students'
      ) {
        scheduleMiniPautaRefresh();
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
        scheduleTeacherRefresh();
      }
    };
    const unsubBroadcast = subscribeSigreBroadcast((ev) => {
      if (ev?.data?.type === 'TEACHER_ASSIGNMENTS_UPDATED') {
        scheduleTeacherRefresh();
      } else if (ev?.data?.type === 'MINI_PAUTAS_UPDATED') {
        scheduleMiniPautaRefresh();
      }
    });
    const applyPendingDeepLink = () => {
      const target = consumePendingMiniPautaDeepLink();
      if (!target) return;
      if (target.classe) setSelectedMiniPautaClasse(normalizeClasseName(target.classe));
      if (target.turma) setSelectedMiniPautaTurma(normalizeTurmaName(target.turma));
      if (target.disciplina) setSelectedDiscipline(target.disciplina);
      if (target.trimestre) setSelectedTrimestre(target.trimestre);
      setActiveWorkspaceTab('lancar-notas');
      setWorkflowVersion((v) => v + 1);
      setTimeout(() => {
        document.getElementById('lancar-notas-workspace')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
    };

    applyPendingDeepLink();
    void syncMiniPautaWorkflowsFromSupabase().then(() => setWorkflowVersion((v) => v + 1));

    window.addEventListener('sigre-minipautas-updated', scheduleMiniPautaRefresh);
    window.addEventListener('sigre-minipauta-workflow-updated', scheduleWorkflowRefresh);
    window.addEventListener('sigre-open-minipauta-target', applyPendingDeepLink);
    window.addEventListener('ucore-students-updated', scheduleMiniPautaRefresh);
    window.addEventListener('sigre-data-synced', onGlobalSynced);
    window.addEventListener('ucore-teachers-updated', scheduleTeacherRefresh);
    window.addEventListener('ucore-auth-changed', scheduleTeacherRefresh);
    window.addEventListener('storage', onStorageEvent);
    return () => {
      if (miniPautaTimer !== null) window.clearTimeout(miniPautaTimer);
      if (teacherTimer !== null) window.clearTimeout(teacherTimer);
      if (workflowTimer !== null) window.clearTimeout(workflowTimer);
      window.removeEventListener('sigre-minipautas-updated', scheduleMiniPautaRefresh);
      window.removeEventListener('sigre-minipauta-workflow-updated', scheduleWorkflowRefresh);
      window.removeEventListener('sigre-open-minipauta-target', applyPendingDeepLink);
      window.removeEventListener('ucore-students-updated', scheduleMiniPautaRefresh);
      window.removeEventListener('sigre-data-synced', onGlobalSynced);
      window.removeEventListener('ucore-teachers-updated', scheduleTeacherRefresh);
      window.removeEventListener('ucore-auth-changed', scheduleTeacherRefresh);
      window.removeEventListener('storage', onStorageEvent);
      unsubBroadcast();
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
        const nextDiscs = getDisciplinesForTurma(nextC, nextT);
        if (!nextDiscs.includes(selectedDiscipline)) {
          setSelectedDiscipline(nextDiscs[0] || '');
        }
      } else if (!selectedDiscipline) {
        const nextDiscs = getDisciplinesForTurma(selectedMiniPautaClasse, selectedMiniPautaTurma);
        if (nextDiscs[0]) {
          setSelectedDiscipline(nextDiscs[0]);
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
    if (safePropStudents.length === 0) return;
    const hasMatchInCurrent = safePropStudents.some(
      (s) =>
        normalizeClasseName(s?.classe || '4ª Classe') === normalizeClasseName(selectedMiniPautaClasse) &&
        normalizeTurmaName(s?.turma || 'Turma A') === normalizeTurmaName(selectedMiniPautaTurma)
    );
    if (!hasMatchInCurrent && safePropStudents[0]) {
      const nextC = normalizeClasseName(safePropStudents[0]?.classe || '4ª Classe');
      const nextT = normalizeTurmaName(safePropStudents[0]?.turma || 'Turma A');
      setSelectedMiniPautaClasse(nextC);
      setSelectedMiniPautaTurma(nextT);
      const firstStu = safePropStudents[0] as any;
      const preferredStuRegime =
        firstStu?.regimePedagogico ||
        firstStu?.regime_pedagogico ||
        (firstStu?.nivelEnsino === 'primario_monodocencia_assistida'
          ? 'MONODOCENCIA_ASSISTIDA'
          : undefined);
      const nextRegime = isFifthOrSixthClass(nextC)
        ? resolveTurmaRegimePedagogico({
            schoolId: effectiveSchoolId,
            schoolName: effectiveSchoolName,
            classe: nextC,
            turma: nextT,
            preferredRegime: preferredStuRegime,
            fallback: 'REGIME_REGULAR',
          })
        : undefined;
      setSelectedMiniPautaRegime56(nextRegime || null);
      const nextDiscs = safeArray<string>(getDisciplinasForClass(nextC, nextRegime));
      if (!nextDiscs.includes(selectedDiscipline)) {
        setSelectedDiscipline(nextDiscs[0] || 'Língua Portuguesa');
      }
    }
  }, [
    safePropStudents,
    teacherAssignedTurmas,
    isTeacherUser,
    selectedMiniPautaClasse,
    selectedMiniPautaTurma,
    selectedDiscipline,
  ]);

  // Sem spinner bloqueante ao trocar de turma/disciplina/trimestre — a grelha abre instantaneamente
  const isGradeGridLoading = false;

  const activeRegimePedagogico = useMemo<RegimePedagogico | undefined>(() => {
    if (!isFifthOrSixthClass(selectedMiniPautaClasse)) return undefined;
    const normC = normalizeClasseName(selectedMiniPautaClasse);
    const normT = normalizeTurmaName(selectedMiniPautaTurma);
    const matches = teacherAssignedTurmas.filter(
      (a) => normalizeClasseName(a.gradeClass) === normC && normalizeTurmaName(a.turma) === normT
    );
    const preferredRegime = selectedMiniPautaRegime56 || inferAssignmentRegimeHint(matches, normC);
    const matchedTurmaId = matches.map((a) => (a as any)?.turmaId).find(Boolean);
    return resolveTurmaRegimePedagogico({
      schoolId: effectiveSchoolId,
      schoolName: effectiveSchoolName,
      classe: selectedMiniPautaClasse,
      turma: selectedMiniPautaTurma,
      turmaId: matchedTurmaId,
      preferredRegime,
      fallback: preferredRegime || 'REGIME_REGULAR',
    });
  }, [
    selectedMiniPautaClasse,
    selectedMiniPautaTurma,
    selectedMiniPautaRegime56,
    teacherAssignedTurmas,
    effectiveSchoolId,
    effectiveSchoolName,
    miniPautasVersion,
    teacherVersion,
  ]);

  const { activeTurmaInfo, activeConsolidatedPauta, gradeWorkspaceLoadError } = useMemo(() => {
    try {
      const info = getTurmaRosterAndTeacherInfo(
        effectiveSchoolName,
        selectedMiniPautaClasse,
        selectedMiniPautaTurma,
        selectedMiniPautaSala,
        effectiveSchoolId,
        activeRegimePedagogico
      );
      const pauta = consolidateTurmaPauta(
        selectedMiniPautaClasse,
        selectedMiniPautaTurma,
        effectiveSchoolName,
        selectedMiniPautaSala,
        effectiveSchoolId,
        activeRegimePedagogico
      );
      return {
        activeTurmaInfo: info,
        activeConsolidatedPauta: pauta,
        gradeWorkspaceLoadError: null as string | null,
      };
    } catch (err: any) {
      console.error('[TeacherClassPage] Erro ao consolidar turma/mini-pauta:', err);
      const fallbackScale = getGradingScaleForClass(selectedMiniPautaClasse || '1ª Classe');
      const fallbackTurmaInfo: ReturnType<typeof getTurmaRosterAndTeacherInfo> = {
        classe: selectedMiniPautaClasse || '',
        turma: selectedMiniPautaTurma || '',
        sala: 'Sala 01',
        availableSalas: ['Sala 01'],
        turno: 'Manhã',
        responsibleTeacherName: '',
        responsibleTeacherId: '',
        students: [],
      };
      const fallbackConsolidatedPauta: ReturnType<typeof consolidateTurmaPauta> = {
        classe: selectedMiniPautaClasse || '',
        turma: selectedMiniPautaTurma || '',
        sala: 'Sala 01',
        turno: 'Manhã',
        anoLectivo: '2026/2027',
        schoolName: effectiveSchoolName || '',
        disciplinas: [],
        contributingTeachers: [],
        teachersByDiscipline: {},
        responsibleTeacherName: '',
        regimeClasse: 'monodocente',
        gradingScale: fallbackScale,
        isNationalExamClass: false,
        isAutomaticTransitionClass: false,
        students: [],
      };
      return {
        activeTurmaInfo: fallbackTurmaInfo,
        activeConsolidatedPauta: fallbackConsolidatedPauta,
        gradeWorkspaceLoadError:
          err?.message || 'Ocorreu uma falha ao carregar os dados de notas desta turma.',
      };
    }
  }, [
    effectiveSchoolName,
    effectiveSchoolId,
    selectedMiniPautaClasse,
    selectedMiniPautaTurma,
    selectedMiniPautaSala,
    activeRegimePedagogico,
    safePropStudents,
    miniPautasVersion,
  ]);

  const safeAvailableSalas = useMemo(
    () => safeArray<string>(activeTurmaInfo?.availableSalas),
    [activeTurmaInfo?.availableSalas]
  );
  const safeConsolidatedStudents = useMemo(
    () => safeArray(activeConsolidatedPauta?.students),
    [activeConsolidatedPauta?.students]
  );

  const hasMandatoryGradeFilters = Boolean(
    safeTrim(selectedMiniPautaClasse) &&
      safeTrim(selectedMiniPautaTurma) &&
      safeTrim(selectedDiscipline) &&
      (selectedTrimestre === 'I' || selectedTrimestre === 'II' || selectedTrimestre === 'III')
  );

  // Estados explícitos e mutuamente exclusivos para a grelha de lançamento de notas
  const gradeGridViewState:
    | 'loading'
    | 'error'
    | 'no_assignments'
    | 'incomplete_filters'
    | 'empty'
    | 'ready' =
    isGradeGridLoading
      ? 'loading'
      : gradeWorkspaceLoadError
      ? 'error'
      : isTeacherUser && teacherAssignedTurmas.length === 0
      ? 'no_assignments'
      : !hasMandatoryGradeFilters
      ? 'incomplete_filters'
      : safeConsolidatedStudents.length === 0
      ? 'empty'
      : 'ready';

  // Alunos filtrados exclusivamente pela turma ativa (sincronizado 1:1 com os alunos matriculados da turma)
  const activeTurmaStudents = useMemo(() => {
    if (isTeacherUser && safeArray(teacherAssignedTurmas).length === 0) return [];
    const targetC = normalizeClasseName(selectedMiniPautaClasse);
    const targetT = normalizeTurmaName(selectedMiniPautaTurma);
    const propMatches = targetC
      ? safePropStudents.filter((s) => {
          if (
            normalizeClasseName(s?.classe || '4ª Classe') !== targetC ||
            normalizeTurmaName(s?.turma || 'Turma A') !== targetT
          ) {
            return false;
          }
          if (isFifthOrSixthClass(targetC) && activeRegimePedagogico) {
            const sReg = (s as any)?.regimePedagogico || (s as any)?.registrationData?.regimePedagogico;
            const sNivel = (s as any)?.nivelEnsino || (s as any)?.registrationData?.nivelEnsino;
            const explicitSReg = sReg
              ? sReg === 'MONODOCENCIA_ASSISTIDA' || sReg === 'monodocencia_coadjuvada'
                ? 'MONODOCENCIA_ASSISTIDA'
                : 'REGIME_REGULAR'
              : sNivel === 'primario_monodocencia_assistida'
                ? 'MONODOCENCIA_ASSISTIDA'
                : sNivel === 'primario_regular'
                  ? 'REGIME_REGULAR'
                  : undefined;
            if (explicitSReg && explicitSReg !== activeRegimePedagogico) {
              return false;
            }
          }
          return true;
        })
      : safePropStudents;

    const rosterStudents = safeArray(activeTurmaInfo?.students);
    if (!targetC || rosterStudents.length === 0) {
      return propMatches;
    }

    const mergedByKey = new Map<string, StudentProfile>();
    const idToKey = new Map<string, string>();
    propMatches.forEach((ps) => {
      if (!ps) return;
      const k = normalizeStudentMatchKey(ps.name || '') || ps.id;
      if (!k) return;
      mergedByKey.set(k, ps);
      if (ps.id) idToKey.set(ps.id, k);
    });

    rosterStudents.forEach((rs, idx) => {
      if (!rs) return;
      const k = (rs.id && idToKey.get(rs.id)) || normalizeStudentMatchKey(rs.nomeCompleto || '');
      if (!k) return;
      if (!mergedByKey.has(k)) {
        const consStu = safeConsolidatedStudents.find(
          (cs) =>
            (cs?.studentId && cs.studentId === rs.id) ||
            normalizeStudentMatchKey(cs?.nomeCompleto || '') === normalizeStudentMatchKey(rs.nomeCompleto || '')
        );
        const grades = (Object.entries(consStu?.byDiscipline || {}) as Array<[string, any]>).map(([subj, val]) => {
          const activeTrimData =
            val?.t3?.mt > 0
              ? val.t3
              : val?.t2?.mt > 0
                ? val.t2
                : val?.t1;
          return {
            subject: subj,
            p1: activeTrimData?.mac ?? 0,
            p2: activeTrimData?.npp ?? 0,
            trabalho: activeTrimData?.npt ?? 0,
            media: val?.mfd ?? activeTrimData?.mt ?? 0,
            t1: val?.t1?.mt ?? 0,
            t2: val?.t2?.mt ?? 0,
            t3: val?.t3?.mt ?? 0,
            mfd: val?.mfd ?? 0,
            status: isPassingGradeForClass(val?.mfd ?? activeTrimData?.mt ?? 0, targetC)
              ? ('Aprovado' as const)
              : ('Recuperação' as const),
          };
        });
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
    const normC = normalizeClasseName(selectedMiniPautaClasse);
    const normT = normalizeTurmaName(selectedMiniPautaTurma);
    const matches = teacherAssignedTurmas.filter(
      (a) => normalizeClasseName(a.gradeClass) === normC && normalizeTurmaName(a.turma) === normT
    );
    if (isFifthOrSixthClass(normC) && selectedMiniPautaRegime56) {
      const exact = matches.find((a) => {
        const hint = inferAssignmentRegimeHint([a], normC);
        return hint === selectedMiniPautaRegime56;
      });
      if (exact) return exact;
    }
    return matches[0];
  }, [teacherAssignedTurmas, selectedMiniPautaClasse, selectedMiniPautaTurma, selectedMiniPautaRegime56]);

  const allowedModalClassOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: Array<{ value: string; classe: string; regime?: RegimePedagogico; label: string }> = [];
    for (const a of teacherAssignedTurmas) {
      const normC = normalizeClasseName(a.gradeClass);
      const hint = isFifthOrSixthClass(normC)
        ? inferAssignmentRegimeHint([a], normC) ||
          resolveTurmaRegimePedagogico({
            schoolId: effectiveSchoolId,
            schoolName: effectiveSchoolName,
            classe: normC,
            turma: normalizeTurmaName(a.turma),
            turmaId: (a as any)?.turmaId,
            fallback: 'REGIME_REGULAR',
          })
        : undefined;
      const value = isFifthOrSixthClass(normC)
        ? `${normC}::${hint || 'REGIME_REGULAR'}`
        : normC;
      if (seen.has(value)) continue;
      seen.add(value);
      const label = isFifthOrSixthClass(normC)
        ? `${normC} (${hint === 'MONODOCENCIA_ASSISTIDA' ? 'Monodocência Assistida' : 'Regime Geral'})`
        : normC;
      options.push({ value, classe: normC, regime: hint, label });
    }
    return options;
  }, [teacherAssignedTurmas, effectiveSchoolId, effectiveSchoolName]);

  const allowedModalTurmas = useMemo(() => {
    const normC = normalizeClasseName(selectedMiniPautaClasse);
    return Array.from(
      new Set(
        teacherAssignedTurmas
          .filter((a) => {
            if (normalizeClasseName(a.gradeClass) !== normC) return false;
            if (isFifthOrSixthClass(normC) && activeRegimePedagogico) {
              const hint = inferAssignmentRegimeHint([a], normC);
              if (hint && hint !== activeRegimePedagogico) return false;
            }
            return true;
          })
          .map((a) => normalizeTurmaName(a.turma))
      )
    );
  }, [teacherAssignedTurmas, selectedMiniPautaClasse, activeRegimePedagogico]);

  const allowedModalDisciplines = useMemo(() => {
    if (!activeAssignment) return [];
    const normC = normalizeClasseName(selectedMiniPautaClasse);
    const normT = normalizeTurmaName(selectedMiniPautaTurma);
    const allMatches = teacherAssignedTurmas.filter(
      (a) => normalizeClasseName(a.gradeClass) === normC && normalizeTurmaName(a.turma) === normT
    );
    const matchingAssignments =
      isFifthOrSixthClass(normC) && activeRegimePedagogico
        ? allMatches.filter((a) => {
            const hint = inferAssignmentRegimeHint([a], normC);
            return !hint || hint === activeRegimePedagogico;
          })
        : allMatches;
    const effectiveMatches = matchingAssignments.length > 0 ? matchingAssignments : allMatches;
    const merged = effectiveMatches.flatMap((asg) =>
      getAssignedDisciplinasForTeacherTurma(
        asg.subject,
        teacherFallbackDisciplinas,
        selectedMiniPautaClasse,
        activeRegimePedagogico
      )
    );
    return Array.from(new Set(merged));
  }, [
    activeAssignment,
    teacherAssignedTurmas,
    teacherFallbackDisciplinas,
    selectedMiniPautaClasse,
    selectedMiniPautaTurma,
    activeRegimePedagogico,
  ]);

  const disciplineStatusBySubject = useMemo(() => {
    const map = new Map<
      string,
      { isSubmitted: boolean; isLocked: boolean; hasUnsaved: boolean }
    >();
    const gradeSuffix = `::${selectedMiniPautaClasse}::${selectedMiniPautaTurma}::`;
    const trimSuffix = `::${selectedTrimestre}`;
    const gradeKeys = Object.keys(gradeInputs);
    const examKeys = Object.keys(extraExamInputs);

    for (const disc of allowedModalDisciplines) {
      const rec = getExistingMiniPautaRecord(
        effectiveSchoolName,
        selectedMiniPautaClasse,
        selectedMiniPautaTurma,
        disc,
        activeRegimePedagogico
      );
      const recId =
        rec?.id ||
        buildCanonicalMiniPautaId(
          effectiveSchoolName || schoolName || 'Unidade Escolar',
          selectedMiniPautaClasse,
          selectedMiniPautaTurma,
          disc,
          activeRegimePedagogico
        );
      const wf = getMiniPautaWorkflow(recId, selectedTrimestre);
      const isSubmitted = Boolean(rec?.trimestresSubmetidos?.includes(selectedTrimestre));
      const isLocked =
        wf?.estado === 'submetida' ||
        wf?.estado === 'reenviada' ||
        wf?.estado === 'aprovada';
      const targetGradePart = `${gradeSuffix}${disc}${trimSuffix}`;
      const targetExamPart = `${gradeSuffix}${disc}`;
      const hasUnsaved =
        gradeKeys.some((k) => k.endsWith(targetGradePart)) ||
        examKeys.some((k) => k.endsWith(targetExamPart));
      map.set(disc, { isSubmitted, isLocked, hasUnsaved });
    }
    return map;
  }, [
    allowedModalDisciplines,
    effectiveSchoolName,
    schoolName,
    selectedMiniPautaClasse,
    selectedMiniPautaTurma,
    activeRegimePedagogico,
    selectedTrimestre,
    gradeInputs,
    extraExamInputs,
    miniPautasVersion,
    workflowVersion,
  ]);

  const totalUnsavedEdits = useMemo(
    () => Object.keys(gradeInputs).length + Object.keys(extraExamInputs).length,
    [gradeInputs, extraExamInputs]
  );

  const activeContextUnsavedCount = useMemo(() => {
    if (!selectedMiniPautaClasse || !selectedMiniPautaTurma || !selectedDiscipline) return 0;
    const gradeSuffix = `::${selectedMiniPautaClasse}::${selectedMiniPautaTurma}::${selectedDiscipline}::${selectedTrimestre}`;
    const examSuffix = `::${selectedMiniPautaClasse}::${selectedMiniPautaTurma}::${selectedDiscipline}`;
    const gCount = Object.keys(gradeInputs).filter((k) => k.endsWith(gradeSuffix)).length;
    const eCount = Object.keys(extraExamInputs).filter((k) => k.endsWith(examSuffix)).length;
    return gCount + eCount;
  }, [
    gradeInputs,
    extraExamInputs,
    selectedMiniPautaClasse,
    selectedMiniPautaTurma,
    selectedDiscipline,
    selectedTrimestre,
  ]);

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
      selectedDiscipline,
      activeRegimePedagogico
    );
  }, [
    effectiveSchoolName,
    selectedMiniPautaClasse,
    selectedMiniPautaTurma,
    selectedDiscipline,
    activeRegimePedagogico,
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

  const currentMiniPautaCanonicalId = useMemo(
    () =>
      buildCanonicalMiniPautaId(
        effectiveSchoolName || schoolName || 'Unidade Escolar',
        selectedMiniPautaClasse,
        selectedMiniPautaTurma,
        selectedDiscipline,
        activeRegimePedagogico
      ),
    [effectiveSchoolName, schoolName, selectedMiniPautaClasse, selectedMiniPautaTurma, selectedDiscipline, activeRegimePedagogico]
  );

  const currentMiniPautaWorkflow = useMemo(() => {
    const recId = existingMiniPautaForTarget?.id || currentMiniPautaCanonicalId;
    return getMiniPautaWorkflow(recId, selectedTrimestre);
  }, [existingMiniPautaForTarget?.id, currentMiniPautaCanonicalId, selectedTrimestre, workflowVersion]);

  const currentWorkflowStatus: MiniPautaWorkflowStatus =
    currentMiniPautaWorkflow?.estado || 'rascunho';

  const isLockedByWorkflow =
    currentWorkflowStatus === 'submetida' ||
    currentWorkflowStatus === 'reenviada' ||
    currentWorkflowStatus === 'aprovada';

  const canLaunchGrades = isTeacherUser && teacherAssignedTurmas.length > 0;
  const canEditCurrentMiniPauta =
    canLaunchGrades &&
    Boolean(activeAssignment) &&
    allowedModalDisciplines.includes(selectedDiscipline) &&
    isOwnMiniPauta &&
    !isLockedByWorkflow;

  const handleConfirmDeleteStudent = () => {
    if (!studentToDelete) return;
    deleteStudent(studentToDelete.id, studentToDelete.name);
    setStudentToDelete(null);
  };

  const handleMobileGradeInputFocus = (idx: number, targetEl: HTMLElement) => {
    setActiveGradeStudentIdx(idx);
    window.setTimeout(() => {
      targetEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 90);
  };

  const clampedActiveGradeIdx =
    safeConsolidatedStudents.length === 0
      ? 0
      : Math.min(Math.max(0, activeGradeStudentIdx), safeConsolidatedStudents.length - 1);

  const isAtLastGradeStudent =
    safeConsolidatedStudents.length > 0 &&
    clampedActiveGradeIdx >= safeConsolidatedStudents.length - 1;

  const handleFocusNextGradeStudent = () => {
    if (safeConsolidatedStudents.length === 0 || !canEditCurrentMiniPauta) return;
    if (isAtLastGradeStudent) {
      triggerHaptic('success');
      if (typeof document !== 'undefined') {
        (document.activeElement as HTMLElement | null)?.blur?.();
      }
      return;
    }
    if (typeof document !== 'undefined') {
      for (let i = clampedActiveGradeIdx + 1; i < safeConsolidatedStudents.length; i++) {
        const candidate = document.querySelector<HTMLElement>(
          `[data-grade-student-index="${i}"]`
        );
        const nextInput =
          candidate && candidate.tagName === 'INPUT'
            ? (candidate as HTMLInputElement)
            : candidate?.querySelector<HTMLInputElement>('input:not(:disabled)') ?? null;
        if (nextInput && !nextInput.disabled) {
          setActiveGradeStudentIdx(i);
          triggerHaptic('selection');
          nextInput.focus();
          nextInput.select?.();
          window.setTimeout(() => {
            nextInput.scrollIntoView({ block: 'center', behavior: 'smooth' });
          }, 40);
          return;
        }
      }
    }
    triggerHaptic('success');
    if (typeof document !== 'undefined') {
      (document.activeElement as HTMLElement | null)?.blur?.();
    }
  };

  const handleSaveConsolidatedGrades = async () => {
    if (
      isSavingGrades ||
      !canEditCurrentMiniPauta ||
      !hasMandatoryGradeFilters ||
      safeConsolidatedStudents.length === 0
    ) {
      return;
    }
    triggerHaptic('success');
    setIsSavingGrades(true);
    setGradeSaveError(null);
    try {
      const modalScale = getGradingScaleForClass(selectedMiniPautaClasse);
      const evalRule = getEvaluationRule({ classe: selectedMiniPautaClasse });
      const examClassActive = isNationalExamClass(selectedMiniPautaClasse);
      const resolvedSchoolName =
        effectiveSchoolName ||
        activeConsolidatedPauta?.schoolName ||
        '';

      const validationInputs: Array<{
        studentName: string;
        scores: Array<{ label: string; value: number | null | undefined }>;
        qualitativa?: string | null;
        hasAnyNumericScore?: boolean;
      }> = [];

      const rows = safeConsolidatedStudents.map((stu, idx) => {
        const existingDisc = stu?.byDiscipline?.[selectedDiscipline];
        const prevT1 = existingDisc?.t1
          ? {
              mac: existingDisc.t1.mac,
              nt: existingDisc.t1.npt ?? existingDisc.t1.nt ?? 0,
              faltasInjustificadas: existingDisc.t1.faltasInjustificadas ?? 0,
              qualitativa: existingDisc.t1.qualitativa || '',
              qualitativaManual: Boolean(existingDisc.t1.qualitativaManual),
            }
          : { mac: 0, nt: 0, faltasInjustificadas: 0, qualitativa: '' as QualitativeGradeLabel | '', qualitativaManual: false };
        const prevT2 = existingDisc?.t2
          ? {
              mac: existingDisc.t2.mac,
              nt: existingDisc.t2.npt ?? existingDisc.t2.nt ?? 0,
              faltasInjustificadas: existingDisc.t2.faltasInjustificadas ?? 0,
              qualitativa: existingDisc.t2.qualitativa || '',
              qualitativaManual: Boolean(existingDisc.t2.qualitativaManual),
            }
          : { mac: 0, nt: 0, faltasInjustificadas: 0, qualitativa: '' as QualitativeGradeLabel | '', qualitativaManual: false };
        const prevT3 = existingDisc?.t3
          ? {
              mac: existingDisc.t3.mac,
              nt: existingDisc.t3.npt ?? existingDisc.t3.nt ?? 0,
              faltasInjustificadas: existingDisc.t3.faltasInjustificadas ?? 0,
              qualitativa: existingDisc.t3.qualitativa || '',
              qualitativaManual: Boolean(existingDisc.t3.qualitativaManual),
            }
          : { mac: 0, nt: 0, faltasInjustificadas: 0, qualitativa: '' as QualitativeGradeLabel | '', qualitativaManual: false };

        const getTrimInput = (
          trim: 'I' | 'II' | 'III',
          fallback: {
            mac: number;
            nt: number;
            faltasInjustificadas?: number;
            qualitativa?: QualitativeGradeLabel | '';
            qualitativaManual?: boolean;
          }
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

        const resolveTrimQual = (
          inp: { qualitativa?: QualitativeGradeLabel | ''; qualitativaManual?: boolean },
          mtVal: number
        ): { qualitativa?: QualitativeGradeLabel | ''; qualitativaManual?: boolean } => {
          if (!modalScale.showQualitative) return {};
          if (inp.qualitativaManual) {
            return { qualitativa: inp.qualitativa || '', qualitativaManual: true };
          }
          const resolved = inp.qualitativa || (mtVal > 0 ? suggestQualitativeFromScore(mtVal, 10) : '');
          return resolved ? { qualitativa: resolved, qualitativaManual: false } : {};
        };

        const q1 = resolveTrimQual(t1Input, mt1);
        const q2 = resolveTrimQual(t2Input, mt2);
        const q3 = resolveTrimQual(t3Input, mt3);

        const activeTrimKey = `${stu.studentId || stu.nomeCompleto}::${selectedMiniPautaClasse}::${selectedMiniPautaTurma}::${selectedDiscipline}::${selectedTrimestre}`;
        const activeRawMac = rawGradeStrings[`${activeTrimKey}::mac`];
        const activeRawNt = rawGradeStrings[`${activeTrimKey}::nt`];
        const activeTrimInput =
          selectedTrimestre === 'I' ? t1Input : selectedTrimestre === 'II' ? t2Input : t3Input;
        const activeTrimQual =
          selectedTrimestre === 'I' ? q1.qualitativa : selectedTrimestre === 'II' ? q2.qualitativa : q3.qualitativa;

        const parsedRawMac =
          activeRawMac !== undefined && activeRawMac.trim() !== ''
            ? parseFloat(activeRawMac.replace(',', '.'))
            : activeTrimInput.mac;
        const parsedRawNt =
          activeRawNt !== undefined && activeRawNt.trim() !== ''
            ? parseFloat(activeRawNt.replace(',', '.'))
            : activeTrimInput.nt;

        validationInputs.push({
          studentName: stu.nomeCompleto,
          scores: [
            { label: 'MAC', value: parsedRawMac },
            { label: 'NPT', value: parsedRawNt },
            ...(examClassActive && selectedTrimestre === 'III' && examState.exameNacional !== null
              ? [{ label: 'EN', value: examState.exameNacional }]
              : []),
          ],
          qualitativa: activeTrimQual || '',
          hasAnyNumericScore: activeTrimInput.mac > 0 || activeTrimInput.nt > 0,
        });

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
            ...q1,
          },
          t2: {
            mac: t2Input.mac,
            nt: t2Input.nt,
            npt: t2Input.nt,
            mt: mt2,
            faltasInjustificadas: t2Input.faltasInjustificadas ?? 0,
            ...q2,
          },
          t3: {
            mac: t3Input.mac,
            nt: t3Input.nt,
            npt: t3Input.nt,
            mt: mt3,
            faltasInjustificadas: t3Input.faltasInjustificadas ?? 0,
            ...q3,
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

      const validationResult = validateMiniPautaRows(evalRule, validationInputs, {
        isSubmitting: true,
      });
      if (!validationResult.valid) {
        setGradeSaveError(validationResult.errors.slice(0, 3).join(', '));
        return;
      }

      const targetPrefix = `::${selectedMiniPautaClasse}::${selectedMiniPautaTurma}::${selectedDiscipline}`;
      const sanitizedPayload = sanitizeMiniPautaPayloadForSubmit(
        {
          id: buildCanonicalMiniPautaId(
            resolvedSchoolName,
            selectedMiniPautaClasse,
            selectedMiniPautaTurma,
            selectedDiscipline,
            activeRegimePedagogico
          ),
          teacherId: activeTeacherId,
          teacherName: activeTeacherName,
          schoolName: resolvedSchoolName,
          classe: selectedMiniPautaClasse,
          turma: selectedMiniPautaTurma,
          sala: activeTurmaInfo?.sala || 'Sala 01',
          turno: activeTurmaInfo?.turno || 'Manhã',
          anoLectivo: '2026/2027',
          ...(activeRegimePedagogico
            ? {
                regimePedagogico: activeRegimePedagogico,
                regime_pedagogico: activeRegimePedagogico,
                nivelEnsino:
                  activeRegimePedagogico === 'MONODOCENCIA_ASSISTIDA'
                    ? 'primario_monodocencia_assistida'
                    : 'primario_regular',
              }
            : {}),
          regimeClasse: isFifthOrSixthClass(selectedMiniPautaClasse)
            ? activeRegimePedagogico === 'MONODOCENCIA_ASSISTIDA'
              ? 'monodocencia_coadjuvada'
              : 'pluridocente'
            : [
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
          escalaAvaliacao: modalScale.escalaCodigo,
          trimestresSubmetidos: safeArray<'I' | 'II' | 'III'>(
            existingMiniPautaForTarget?.trimestresSubmetidos
          ),
          status:
            existingMiniPautaForTarget?.status === 'homologada'
              ? 'homologada'
              : 'rascunho',
          updatedAt: new Date().toISOString(),
          _updatedAt: Date.now(),
          rows,
        } as any,
        { maxNumeric: modalScale.maxNumeric, requireAtLeastOneRow: true }
      );

      if (!sanitizedPayload.ok || !sanitizedPayload.sanitizedRecord) {
        const errMsg =
          sanitizedPayload.errors.join(', ') ||
          'Dados de notas inválidos antes da gravação.';
        setGradeSaveError(errMsg);
        showGlobalSaveToast('error', errMsg);
        return;
      }

      const previousRecordSnapshot = existingMiniPautaForTarget
        ? JSON.parse(JSON.stringify(existingMiniPautaForTarget))
        : null;

      const saveRes = await saveTeacherMiniPautaAsync(
        sanitizedPayload.sanitizedRecord,
        { activeTrimestre: selectedTrimestre }
      );

      if (!saveRes.ok) {
        console.warn('[TeacherClassPage] Falha técnica ao gravar mini-pauta:', {
          code: saveRes.code,
          error: saveRes.error,
          details: saveRes.details,
        });
        const friendlyErr =
          'Não foi possível confirmar o envio para o servidor central agora, mas nenhuma nota foi perdida — tudo continua protegido no rascunho local desta turma.';
        setGradeSaveError(friendlyErr);
        showGlobalFeedback({
          variant: 'error',
          title: 'Envio adiado — notas protegidas localmente',
          description: friendlyErr,
        });
        return;
      }

      const isOfflineOrQueued = Boolean(saveRes.offline || saveRes.queued);
      const savedRecordId = saveRes.id || sanitizedPayload.sanitizedRecord.id;
      const savedCount = rows.length;
      const savedDiscipline = selectedDiscipline;
      const savedTurmaLabel = selectedMiniPautaTurma;
      const savedClasseLabel = selectedMiniPautaClasse;
      const savedTrimestre = selectedTrimestre;

      const clearTargetInMemoryInputs = () => {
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
      };

      const undoGradeSave = async () => {
        await restoreMiniPautaSnapshotAsync({
          previousRecord: previousRecordSnapshot,
          savedRecordId,
        });
        clearTargetInMemoryInputs();
        setMiniPautasVersion((v) => v + 1);
        showGlobalFeedback({
          variant: 'info',
          title: 'Alteração desfeita — notas anteriores restauradas.',
        });
      };

      clearTargetInMemoryInputs();
      setMiniPautasVersion((v) => v + 1);

      if (isOfflineOrQueued) {
        const offlineDesc = `Sem ligação agora — ${savedCount} notas de ${savedDiscipline} (${savedTurmaLabel}) estão protegidas neste dispositivo e subirão automaticamente assim que a rede voltar.`;
        showGlobalFeedback({
          variant: 'offline',
          title: 'Guardado na Caderneta Offline',
          description: offlineDesc,
          actionLabel: 'Desfazer',
          onAction: undoGradeSave,
        });
        return;
      }

      showGlobalFeedback({
        variant: 'success',
        title: `Notas de ${savedDiscipline} guardadas`,
        description: `${savedCount} alunos actualizados (${savedClasseLabel}, ${savedTurmaLabel} · ${savedTrimestre}º Trimestre · rascunho seguro).`,
        actionLabel: 'Desfazer',
        onAction: undoGradeSave,
      });
    } catch (err: any) {
      console.warn('[TeacherClassPage] Erro inesperado ao gravar notas:', err);
      const friendlyErr =
        'Não foi possível confirmar o envio para o servidor central agora, mas nenhuma nota foi perdida — tudo continua protegido no rascunho local desta turma.';
      setGradeSaveError(friendlyErr);
      showGlobalFeedback({
        variant: 'error',
        title: 'Envio interrompido — notas protegidas localmente',
        description: friendlyErr,
      });
    } finally {
      setIsSavingGrades(false);
    }
  };

  // Helper para calcular média real de um aluno com base nas notas consolidadas em miniPautaStorage ou no perfil
  const getStudentMediaNum = (student: StudentProfile): number => {
    const stuClasse = normalizeClasseName(student.classe || selectedMiniPautaClasse || '4ª Classe');
    const stuTurma = normalizeTurmaName(student.turma || selectedMiniPautaTurma || 'Turma A');
    const scale = getGradingScaleForClass(stuClasse);

    // 1. Verificar primeiro na Pauta Consolidada da turma do aluno
    const stuRegime =
      stuClasse === activeConsolidatedPauta.classe && stuTurma === activeConsolidatedPauta.turma
        ? activeRegimePedagogico
        : isFifthOrSixthClass(stuClasse)
          ? resolveTurmaRegimePedagogico({
              schoolId: effectiveSchoolId,
              schoolName: effectiveSchoolName,
              classe: stuClasse,
              turma: stuTurma,
              fallback: 'REGIME_REGULAR',
            })
          : undefined;
    const pautaForStudent =
      stuClasse === activeConsolidatedPauta.classe && stuTurma === activeConsolidatedPauta.turma
        ? activeConsolidatedPauta
        : consolidateTurmaPauta(stuClasse, stuTurma, effectiveSchoolName, undefined, effectiveSchoolId, stuRegime);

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
          badgeClass: 'bg-[var(--sigre-accent)]/10 text-[var(--sigre-accent)] font-bold border-[var(--sigre-accent)]/25',
          icon: AlertCircle,
        };
      }
      return {
        status: 'aprovado' as const,
        label: mediaNum > 0 ? qualLabel : 'Em Avaliação',
        shortLabel: mediaNum > 0 ? qualLabel : '—',
        badgeClass: 'bg-[var(--sigre-bg)] text-[var(--sigre-ink)] border-[var(--sigre-border)]',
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
        badgeClass: 'bg-[var(--sigre-accent)]/10 text-[var(--sigre-accent)] font-bold border-[var(--sigre-accent)]/25',
        icon: AlertCircle,
      };
    }
    if ((mediaNum > 0 && mediaNum < riscoCut) || presenca < 67) {
      return {
        status: 'risco' as const,
        label: presenca < 67 ? 'Risco por faltas (< 2/3)' : 'Apoio Pedagógico',
        shortLabel: 'Atenção',
        badgeClass: 'bg-[var(--sigre-bg)] text-[var(--sigre-ink-secondary)] border-[var(--sigre-border)]',
        icon: AlertTriangle,
      };
    }
    return {
      status: 'aprovado' as const,
      label: mediaNum >= honraCut ? `Excelente (≥ ${honraCut}/${scale.maxNumeric})` : `Positiva (≥ ${minPass}/${scale.maxNumeric})`,
      shortLabel: mediaNum >= honraCut ? 'Excelente' : 'Positiva',
      badgeClass: 'bg-[var(--sigre-bg)] text-[var(--sigre-ink)] border-[var(--sigre-border)]',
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

  const buildRegistrationDataFromProfile = (student: StudentProfile): StudentRegistrationData => {
    const stored = getStoredStudents().find((s) => s.id === student.id);
    const attached = ((student as any).registrationData || {}) as Partial<StudentRegistrationData>;
    const merged: Partial<StudentRegistrationData> = {
      ...stored,
      ...attached,
    };
    const resolvedSchoolName =
      merged.escola ||
      (student as any).escola ||
      (student as any).schoolName ||
      effectiveSchoolName ||
      schoolName ||
      '';
    const resolvedSchoolId =
      merged.schoolId || (student as any).schoolId || effectiveSchoolId;
    return {
      ...merged,
      id: student.id,
      name: student.name,
      nomeCompleto: merged.nomeCompleto || student.name,
      genero: student.genero === 'M' ? 'M' : 'F',
      albinismo: Boolean(student.albinismo ?? merged.albinismo),
      dataNascimento: student.dataNascimento || merged.dataNascimento || '',
      idade: student.idade ?? merged.idade,
      tipoDocumento:
        (student.tipoDocumento as any) ||
        merged.tipoDocumento ||
        (student.temDocumentos ? 'BI' : 'sem Documento'),
      numeroDocumento: student.numeroDocumento || merged.numeroDocumento || '',
      anexoDocumento: merged.anexoDocumento,
      anexoDocumentoNome: student.anexoDocumentoNome || merged.anexoDocumentoNome,
      foto: student.foto || merged.foto,
      naturezaEscola: merged.naturezaEscola || 'Pública',
      tipoEscolaModalidade: merged.tipoEscolaModalidade || 'primario_regular',
      classeEtapaModulo: merged.classeEtapaModulo || student.classe || selectedMiniPautaClasse,
      classe: student.classe || merged.classe || selectedMiniPautaClasse,
      turma: student.turma || merged.turma || selectedMiniPautaTurma,
      sala: student.sala || merged.sala || activeTurmaInfo.sala,
      periodo: (student.periodo as any) || merged.periodo || activeTurmaInfo.turno,
      turno: (merged.turno as any) || (student.periodo as any) || activeTurmaInfo.turno,
      escola: resolvedSchoolName,
      schoolId: resolvedSchoolId,
      condicaoMatricula: student.condicaoMatricula || merged.condicaoMatricula || 'primeira_vez',
      alunoRepetente: Boolean(
        merged.alunoRepetente ?? student.condicaoMatricula === 'repetente'
      ),
      temNecessidadesEspeciais: Boolean(
        student.temNecessidadesEspeciais ?? merged.temNecessidadesEspeciais
      ),
      tiposDeficiencia: (student.tiposDeficiencia as any) || merged.tiposDeficiencia || [],
      encarregado: student.encarregado || merged.encarregado || '',
      parentescoEncarregado: student.parentescoEncarregado || merged.parentescoEncarregado || 'Mãe',
      telefone: student.telefone || merged.telefone || '',
      telefoneAlternativo: student.telefoneAlternativo || merged.telefoneAlternativo || '',
      endereco: student.endereco || merged.endereco || '',
      provincia: merged.provincia || 'Malanje',
      municipio: merged.municipio || 'Quêssua',
      observacoes: student.observacoes || merged.observacoes || '',
    };
  };

  const handleSuccessRegistration = async (data: StudentRegistrationData) => {
    if (onAddStudent) {
      await onAddStudent(data);
    }
    setEditingStudent(null);
  };

  // Announcements list synced in real time
  const [announcementTick, setAnnouncementTick] = useState(0);
  useEffect(() => {
    const bump = () => setAnnouncementTick((t) => t + 1);
    window.addEventListener('sigre-announcements-updated', bump);
    window.addEventListener('sigre-data-synced', bump);
    return () => {
      window.removeEventListener('sigre-announcements-updated', bump);
      window.removeEventListener('sigre-data-synced', bump);
    };
  }, []);
  const announcements = useMemo(() => getStoredAnnouncements(), [announcementTick]);
  const activeAnnouncements = useMemo(() => announcements.filter(a => !isAnnouncementExpired(a)), [announcements]);
  const expiredAnnouncements = useMemo(() => announcements.filter(a => isAnnouncementExpired(a)), [announcements]);
  const [announcementsTab, setAnnouncementsTab] = useState<'ativos' | 'encerrados'>('ativos');

  return (
    <div className="w-full max-w-[1200px] mx-auto px-4 sm:px-6 pt-4 pb-24 md:pb-16 font-sans space-y-4 sm:space-y-6 bg-[var(--sigre-bg)]">
      {/* Botão de retorno superior */}
      <div className="flex items-center justify-between">
        <button
          onClick={onBackToStats}
          className="inline-flex items-center gap-2 min-h-[40px] md:min-h-0 text-[13px] md:text-xs font-semibold text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] bg-white hover:bg-[var(--sigre-bg)] border border-[var(--sigre-border)] md:border-[var(--sigre-border)] px-4 py-2 rounded-full transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Estatísticas</span>
        </button>
      </div>

      {/* 1. Cabeçalho da Turma */}
      <div className="bg-white rounded-[20px] md:rounded-[28px] border border-[var(--sigre-border)] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[var(--sigre-ink)]/[0.04] p-4 sm:p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 sm:gap-5">
        <div className="min-w-0 w-full md:w-auto">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] tracking-tight">
              {isTeacherUser && teacherAssignedTurmas.length === 0
                ? 'Sem turma atribuída pela Direcção'
                : `${selectedMiniPautaTurma}, ${selectedMiniPautaClasse}`}
            </h1>
            {isFifthOrSixthClass(selectedMiniPautaClasse) && activeRegimePedagogico && (
              <StatusPill variant={activeRegimePedagogico === 'MONODOCENCIA_ASSISTIDA' ? 'coral' : 'neutral'}>
                {getRegimePedagogicoShortLabel(activeRegimePedagogico)}
              </StatusPill>
            )}
          </div>
          <p className="text-[13px] md:text-xs sm:text-sm text-[var(--sigre-muted)] md:text-[var(--sigre-muted)] mt-1">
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
          <p className="text-[12.5px] md:text-xs text-[var(--sigre-muted)] md:text-[var(--sigre-muted)] mt-0.5">
            Docente: <span className="text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] font-semibold">{activeTeacherName}</span>
          </p>
          {isTeacherUser && teacherAssignedTurmas.length === 0 && (
            <div className="mt-3 px-4 py-2.5 rounded-[16px] md:rounded-[20px] bg-[var(--sigre-bg)] md:bg-[var(--sigre-bg)] border border-[var(--sigre-border)] md:border-[var(--sigre-border)] text-xs text-[var(--sigre-ink)] md:text-[var(--sigre-ink-secondary)] flex items-center gap-2 max-w-2xl">
              <Lock className="w-4 h-4 text-[var(--sigre-muted)] md:text-[var(--sigre-muted)] shrink-0" />
              <span>
                Disponível após atribuição pela Direcção.
              </span>
            </div>
          )}
          {uniqueAssignedTurmas.length > 0 && (
            <>
              <div className="md:hidden mt-3">
                <MobileFilterChips
                  chips={uniqueAssignedTurmas.map((asg, idx) => {
                    const normC = normalizeClasseName(asg.gradeClass);
                    const normT = normalizeTurmaName(asg.turma);
                    const asgReg = inferAssignmentRegimeHint([asg], normC);
                    const hasSibling = uniqueAssignedTurmas.some(
                      (other) =>
                        other !== asg &&
                        normalizeClasseName(other.gradeClass) === normC &&
                        normalizeTurmaName(other.turma) === normT
                    );
                    const regSuffix =
                      hasSibling && asgReg
                        ? asgReg === 'MONODOCENCIA_ASSISTIDA'
                          ? ', Assistida'
                          : ', Regular'
                        : '';
                    return {
                      id: asg.id || `${normC}::${normT}::${asgReg || idx}`,
                      label: `${normC}, ${normT}${regSuffix}`,
                    };
                  })}
                  activeId={
                    uniqueAssignedTurmas.find((a) => {
                      const normC = normalizeClasseName(a.gradeClass);
                      const normT = normalizeTurmaName(a.turma);
                      if (
                        normC !== normalizeClasseName(selectedMiniPautaClasse) ||
                        normT !== normalizeTurmaName(selectedMiniPautaTurma)
                      ) {
                        return false;
                      }
                      const asgReg = inferAssignmentRegimeHint([a], normC);
                      return !selectedMiniPautaRegime56 || !asgReg || asgReg === selectedMiniPautaRegime56;
                    })?.id ||
                    `${normalizeClasseName(selectedMiniPautaClasse)}::${normalizeTurmaName(selectedMiniPautaTurma)}::${selectedMiniPautaRegime56 || 0}`
                  }
                  onChange={(chipId) => {
                    const asg = uniqueAssignedTurmas.find((a, idx) => {
                      const normC = normalizeClasseName(a.gradeClass);
                      const normT = normalizeTurmaName(a.turma);
                      const asgReg = inferAssignmentRegimeHint([a], normC);
                      return (a.id || `${normC}::${normT}::${asgReg || idx}`) === chipId;
                    });
                    if (!asg) return;
                    const nextC = normalizeClasseName(asg.gradeClass || '4ª Classe');
                    const nextT = normalizeTurmaName(asg.turma || 'Turma A');
                    const nextReg = inferAssignmentRegimeHint([asg], nextC) || null;
                    setSelectedMiniPautaClasse(nextC);
                    setSelectedMiniPautaTurma(nextT);
                    setSelectedMiniPautaRegime56(nextReg);
                    setSelectedMiniPautaSala('Todas as Salas');
                    const nextDiscs = getDisciplinesForTurma(nextC, nextT, nextReg);
                    if (!nextDiscs.includes(selectedDiscipline)) {
                      setSelectedDiscipline(nextDiscs[0] || '');
                    }
                  }}
                />
              </div>

              <div className="hidden md:flex mt-3 flex-wrap items-center gap-1.5">
                <span className="text-xs font-medium text-[var(--sigre-muted)] mr-1">
                  Turmas ({uniqueAssignedTurmas.length}):
                </span>
                {uniqueAssignedTurmas.map((asg, idx) => {
                  const normC = normalizeClasseName(asg.gradeClass);
                  const normT = normalizeTurmaName(asg.turma);
                  const asgReg = inferAssignmentRegimeHint([asg], normC);
                  const hasSibling = uniqueAssignedTurmas.some(
                    (other) =>
                      other !== asg &&
                      normalizeClasseName(other.gradeClass) === normC &&
                      normalizeTurmaName(other.turma) === normT
                  );
                  const regSuffix =
                    hasSibling && asgReg
                      ? asgReg === 'MONODOCENCIA_ASSISTIDA'
                        ? ', Assistida'
                        : ', Regular'
                      : '';
                  const isCurrent =
                    normC === normalizeClasseName(selectedMiniPautaClasse) &&
                    normT === normalizeTurmaName(selectedMiniPautaTurma) &&
                    (!selectedMiniPautaRegime56 || !asgReg || asgReg === selectedMiniPautaRegime56);
                  return (
                    <button
                      key={asg.id || `${asg.gradeClass}-${asg.turma}-${asgReg || idx}`}
                      type="button"
                      onClick={() => {
                        const nextC = normalizeClasseName(asg.gradeClass || '4ª Classe');
                        const nextT = normalizeTurmaName(asg.turma || 'Turma A');
                        const nextReg = inferAssignmentRegimeHint([asg], nextC) || null;
                        setSelectedMiniPautaClasse(nextC);
                        setSelectedMiniPautaTurma(nextT);
                        setSelectedMiniPautaRegime56(nextReg);
                        setSelectedMiniPautaSala('Todas as Salas');
                        const nextDiscs = getDisciplinesForTurma(nextC, nextT, nextReg);
                        if (!nextDiscs.includes(selectedDiscipline)) {
                          setSelectedDiscipline(nextDiscs[0] || '');
                        }
                      }}
                      className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer border ${
                        isCurrent
                          ? 'bg-[var(--sigre-accent)] text-white border-[var(--sigre-accent)]'
                          : 'bg-[var(--sigre-bg)] text-[var(--sigre-ink-secondary)] border-transparent hover:bg-[var(--sigre-border)]'
                      }`}
                    >
                      {normC}, {normT}{regSuffix}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Acções principais à direita */}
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
              className="inline-flex items-center justify-center gap-2 min-h-[44px] md:min-h-0 text-[13px] md:text-xs font-semibold text-white bg-[var(--sigre-accent)] md:bg-[var(--sigre-accent)] hover:brightness-95 disabled:opacity-50 disabled:cursor-not-allowed px-4 py-2.5 rounded-full transition-all cursor-pointer flex-1 md:flex-initial whitespace-nowrap"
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
            className="inline-flex items-center justify-center gap-2 min-h-[44px] md:min-h-0 text-[13px] md:text-xs font-semibold text-white bg-[var(--sigre-accent)] md:bg-[var(--sigre-accent)] hover:brightness-95 disabled:opacity-50 disabled:cursor-not-allowed px-4 py-2.5 rounded-full transition-all cursor-pointer flex-1 md:flex-initial whitespace-nowrap"
            title="Emitir Lista Nominal Oficial da Turma (PDF / Impressão A4)"
          >
            <FileText className="w-4 h-4" />
            <span>Lista da Turma</span>
          </button>

          <button
            id="btn-boletins-notas-teacher"
            type="button"
            disabled={isTeacherUser && teacherAssignedTurmas.length === 0}
            onClick={() => setIsBoletimModalOpen(true)}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] md:min-h-0 text-[13px] md:text-xs font-semibold text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] bg-[var(--sigre-surface)] md:bg-[var(--sigre-bg)] border border-[var(--sigre-border)] md:border-0 hover:bg-[var(--sigre-bg)] md:hover:bg-[var(--sigre-border)] disabled:opacity-50 disabled:cursor-not-allowed px-4 py-2.5 rounded-full transition-colors cursor-pointer flex-1 md:flex-initial whitespace-nowrap"
            title="Emitir boletins de notas individuais ou em lote por turma ou sala"
          >
            <Award className="w-4 h-4 text-[var(--sigre-accent)] md:text-[var(--sigre-accent)]" />
            <span>Boletins de Notas</span>
          </button>

          <button
            id="btn-exportar-pauta-teacher"
            onClick={() => setIsPautaPdfModalOpen(true)}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] md:min-h-0 text-[13px] md:text-xs font-semibold text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] bg-[var(--sigre-surface)] md:bg-[var(--sigre-bg)] border border-[var(--sigre-border)] md:border-0 hover:bg-[var(--sigre-bg)] md:hover:bg-[var(--sigre-border)] px-4 py-2.5 rounded-full transition-colors cursor-pointer flex-1 md:flex-initial whitespace-nowrap"
            title="Exportar pauta oficial em formato PDF"
          >
            <FileDown className="w-4 h-4 text-[var(--sigre-muted)] md:text-[var(--sigre-ink-secondary)]" />
            <span>Exportar Pauta</span>
          </button>

          {onNavigateToAttendance && (
            <button
              id="btn-fazer-chamada-principal"
              onClick={onNavigateToAttendance}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] md:min-h-0 text-[13px] md:text-xs font-semibold text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] bg-[var(--sigre-surface)] md:bg-[var(--sigre-bg)] border border-[var(--sigre-border)] md:border-0 hover:bg-[var(--sigre-bg)] md:hover:bg-[var(--sigre-border)] px-4 py-2.5 rounded-full transition-colors cursor-pointer flex-1 md:flex-initial whitespace-nowrap"
              title="Abrir livro de chamada e registo de presenças"
            >
              <CalendarCheck className="w-4 h-4 text-[var(--sigre-muted)] md:text-[var(--sigre-ink-secondary)]" />
              <span>Fazer chamada</span>
            </button>
          )}
        </div>
      </div>

      {/* Seletor de Modo da Turma */}
      {isTeacherUser && (
        <div className="bg-white rounded-[18px] md:rounded-full border border-[var(--sigre-border)] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[var(--sigre-ink)]/[0.04] p-1.5 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveWorkspaceTab('alunos')}
            className={`w-full sm:w-auto sm:flex-1 sm:min-w-[200px] inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[46px] md:min-h-[44px] rounded-[14px] md:rounded-full text-[14px] md:text-xs font-semibold transition-colors cursor-pointer ${
              activeWorkspaceTab === 'alunos'
                ? 'bg-[var(--sigre-accent)] md:bg-[var(--sigre-accent)] text-white'
                : 'text-[var(--sigre-muted)] md:text-[var(--sigre-muted)] hover:bg-[var(--sigre-bg)] hover:text-[var(--sigre-ink)] md:hover:text-[var(--sigre-ink)]'
            }`}
          >
            <Users className="w-4 h-4 shrink-0" />
            <span>Alunos ({stats.total})</span>
          </button>
          <button
            type="button"
            disabled={!canLaunchGrades}
            onClick={() => canLaunchGrades && setActiveWorkspaceTab('lancar-notas')}
            className={`w-full sm:w-auto sm:flex-1 sm:min-w-[200px] inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[46px] md:min-h-[44px] rounded-[14px] md:rounded-full text-[14px] md:text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
              activeWorkspaceTab === 'lancar-notas'
                ? 'bg-[var(--sigre-accent)] md:bg-[var(--sigre-accent)] text-white'
                : 'text-[var(--sigre-muted)] md:text-[var(--sigre-muted)] hover:bg-[var(--sigre-bg)] hover:text-[var(--sigre-ink)] md:hover:text-[var(--sigre-ink)]'
            }`}
          >
            <Award className="w-4 h-4 shrink-0" />
            <span>Lançar Notas</span>
            {totalUnsavedEdits > 0 && (
              <span className="ml-1 text-[11px] font-medium opacity-85 tabular-nums">
                ({activeContextUnsavedCount > 0 ? `${activeContextUnsavedCount} por guardar` : 'por guardar'})
              </span>
            )}
          </button>
        </div>
      )}

      {/* 2. 4 cartões compactos em linha única */}
      {activeWorkspaceTab === 'alunos' && (
        <>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white rounded-[16px] md:rounded-[28px] border border-[var(--sigre-border)] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[var(--sigre-ink)]/[0.04] p-4 sm:p-5 flex flex-col justify-between min-h-[104px] min-w-0">
          <span className="text-xs font-medium text-[var(--sigre-muted)] md:text-[var(--sigre-muted)] truncate">Alunos matriculados</span>
          <div className="mt-2">
            <div className="text-2xl sm:text-3xl font-bold text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] tracking-tight tabular-nums">
              {stats.total}
            </div>
            <p className="text-xs text-[var(--sigre-muted)] md:text-[var(--sigre-muted)] mt-0.5 tabular-nums truncate">
              {stats.meninas} F, {stats.meninos} M
            </p>
          </div>
        </div>

        <div className="bg-white rounded-[16px] md:rounded-[28px] border border-[var(--sigre-border)] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[var(--sigre-ink)]/[0.04] p-4 sm:p-5 flex flex-col justify-between min-h-[104px] min-w-0">
          <span className="text-xs font-medium text-[var(--sigre-muted)] md:text-[var(--sigre-muted)] truncate">Sem documento</span>
          <div className="mt-2">
            <div className="text-2xl sm:text-3xl font-bold text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] tracking-tight tabular-nums">
              {stats.semDoc}
            </div>
            <button
              onClick={() => {
                setFilterDoc('nodocs');
                document.getElementById('alunos-da-turma-section')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="sigre-icon-btn text-xs font-semibold text-[var(--sigre-ink)] md:text-[var(--sigre-ink-secondary)] hover:text-[var(--sigre-ink)] hover:underline mt-0.5 inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Ver</span>
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>
        </div>

        <div className="bg-white rounded-[16px] md:rounded-[28px] border border-[var(--sigre-border)] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[var(--sigre-ink)]/[0.04] p-4 sm:p-5 flex flex-col justify-between min-h-[104px] min-w-0">
          <span className="text-xs font-medium text-[var(--sigre-muted)] md:text-[var(--sigre-muted)] truncate">Assiduidade</span>
          <div className="mt-2">
            <div className="text-2xl sm:text-3xl font-bold text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] tracking-tight tabular-nums">
              {stats.avgPresencaFormatted}%
            </div>
          </div>
        </div>

        <div className="bg-white rounded-[16px] md:rounded-[28px] border border-[var(--sigre-border)] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[var(--sigre-ink)]/[0.04] p-4 sm:p-5 flex flex-col justify-between min-h-[104px] min-w-0">
          <span className="text-xs font-medium text-[var(--sigre-muted)] md:text-[var(--sigre-muted)] truncate">Média da turma</span>
          <div className="mt-2">
            <div className="text-2xl sm:text-3xl font-bold text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] tracking-tight tabular-nums">
              {stats.avgGeralFormatted}
            </div>
          </div>
        </div>
      </div>

      {/* 4. Lista de alunos */}
      <div id="alunos-da-turma-section" className="bg-white rounded-[20px] md:rounded-[28px] border border-[var(--sigre-border)] md:border-0 md:shadow-[var(--shadow-soft-card)] md:ring-1 md:ring-[var(--sigre-ink)]/[0.04] p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-[var(--sigre-border)] md:border-[var(--sigre-border)]">
          <div className="flex items-baseline gap-2">
            <h2 className="text-lg font-bold text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] tracking-tight tabular-nums">
              Alunos da turma, {stats.total}
            </h2>
            {filteredAndSortedStudents.length !== activeTurmaStudents.length && (
              <span className="text-xs text-[var(--sigre-muted)] md:text-[var(--sigre-muted)] tabular-nums">, {filteredAndSortedStudents.length} filtrados
              </span>
            )}
          </div>

          <div className="hidden md:flex flex-wrap items-center gap-2.5 self-end sm:self-auto">
            <div className="flex items-center bg-[var(--sigre-bg)] border border-[var(--sigre-border)] rounded-full p-0.5">
              <button
                onClick={() => setViewMode('table')}
                className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-1.5 rounded-full transition-colors cursor-pointer ${
                  viewMode === 'table'
                    ? 'bg-white text-[var(--sigre-ink)] shadow-[var(--shadow-soft-pill)]'
                    : 'text-[var(--sigre-muted)] hover:text-[var(--sigre-ink)]'
                }`}
                title="Exibir pauta em tabela"
              >
                <LayoutList className="w-3.5 h-3.5" />
                <span>Pauta</span>
              </button>
              <button
                onClick={() => setViewMode('cards')}
                className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-1.5 rounded-full transition-colors cursor-pointer ${
                  viewMode === 'cards'
                    ? 'bg-white text-[var(--sigre-ink)] shadow-[var(--shadow-soft-pill)]'
                    : 'text-[var(--sigre-muted)] hover:text-[var(--sigre-ink)]'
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
        <div className="bg-[var(--sigre-surface)] md:bg-[var(--sigre-bg)] border border-[var(--sigre-border)] md:border-0 rounded-[16px] md:rounded-[20px] p-3 sm:p-4 space-y-3">
          <div className="md:hidden">
            <MobileFilterChips
              chips={[
                { id: 'all', label: 'Todos', count: stats.total },
                { id: 'aprovados', label: 'Aprovados', count: stats.aprovadosCount },
                { id: 'risco', label: 'Em Risco', count: stats.riscoCount },
                { id: 'reprovados', label: 'Abaixo da Média', count: stats.reprovadosCount },
                { id: 'excelente', label: 'Honra ≥16', count: stats.excelenteCount },
                { id: 'alta_presenca', label: 'Assiduidade ≥90%', count: stats.altaPresencaCount },
                { id: 'critica_presenca', label: 'Faltas <75%', count: stats.criticaPresencaCount },
              ]}
              activeId={quickFilterPreset}
              onChange={(id) => handleQuickPreset(id as any)}
            />
          </div>

          <div className="hidden md:flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar pt-0.5">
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
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors shrink-0 cursor-pointer border tabular-nums ${
                  quickFilterPreset === chip.id
                    ? 'bg-[var(--sigre-accent)] text-white border-[var(--sigre-accent)]'
                    : 'bg-white hover:bg-[var(--sigre-bg)] text-[var(--sigre-ink-secondary)] border-[var(--sigre-border)]'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--sigre-muted)] md:text-[var(--sigre-muted)]" />
            <input
              type="text"
              placeholder="Pesquisar por nome do aluno ou n.º de chamada..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setQuickFilterPreset('custom');
              }}
              className="w-full min-h-[44px] md:min-h-0 pl-10 pr-9 py-2.5 bg-white border border-[var(--sigre-border)] md:border-[var(--sigre-border)] rounded-[12px] md:rounded-[14px] text-[16px] md:text-xs font-medium text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] placeholder-[#5F6368] md:placeholder-[#6E6E73] focus:outline-none focus:border-2 focus:border-[var(--sigre-accent)] md:focus:border-[var(--sigre-ink)]/30 transition-colors"
            />
            {searchTerm && (
              <button
                onClick={() => setSearchTerm('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--sigre-muted)] md:text-[var(--sigre-muted)] hover:text-[var(--sigre-ink)] p-1 rounded-full cursor-pointer"
                title="Limpar pesquisa"
              >
                <X className="w-4 h-4 md:w-3.5 md:h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <div className="flex items-center gap-1.5 bg-white border border-[var(--sigre-border)] md:border-[var(--sigre-border)] rounded-[12px] md:rounded-full px-3 py-1.5 max-md:min-h-[44px] max-md:flex-1 max-md:min-w-[140px] max-md:justify-between">
              <span className="text-[11px] font-medium text-[var(--sigre-muted)] md:text-[var(--sigre-muted)]">Situação:</span>
              <select
                value={filterApproval}
                onChange={(e) => {
                  setFilterApproval(e.target.value as any);
                  setQuickFilterPreset('custom');
                }}
                className="text-[16px] md:text-xs font-semibold text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] bg-transparent outline-none cursor-pointer"
              >
                <option value="all">Todas ({stats.total})</option>
                <option value="aprovado">Aprovados ({stats.aprovadosCount})</option>
                <option value="risco">Em Risco ({stats.riscoCount})</option>
                <option value="reprovado">Abaixo da Média ({stats.reprovadosCount})</option>
              </select>
            </div>

            {/* Filtro Faixa de Média */}
            <div className="flex items-center gap-1.5 bg-white border border-[var(--sigre-border)] md:border-[var(--sigre-border)] rounded-[12px] md:rounded-full px-3 py-1.5 max-md:min-h-[44px] max-md:flex-1 max-md:min-w-[140px] max-md:justify-between">
              <span className="text-[11px] font-medium text-[var(--sigre-muted)] md:text-[var(--sigre-muted)]">Média:</span>
              <select
                value={filterGradeRange}
                onChange={(e) => {
                  setFilterGradeRange(e.target.value as any);
                  setQuickFilterPreset('custom');
                }}
                className="text-[16px] md:text-xs font-semibold text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] bg-transparent outline-none cursor-pointer"
              >
                <option value="all">Todas as faixas</option>
                <option value="excelente">Excelente: 16 - 20 ({stats.excelenteCount})</option>
                <option value="bom">Bom: 14 - 15,9 ({stats.bomCount})</option>
                <option value="suficiente">Suficiente: 10 - 13,9 ({stats.suficienteCount})</option>
                <option value="insuficiente">Insuficiente: &lt; 10 ({stats.insuficienteCount})</option>
              </select>
            </div>

            {/* Filtro Assiduidade */}
            <div className="flex items-center gap-1.5 bg-white border border-[var(--sigre-border)] md:border-[var(--sigre-border)] rounded-[12px] md:rounded-full px-3 py-1.5 max-md:min-h-[44px] max-md:flex-1 max-md:min-w-[140px] max-md:justify-between">
              <span className="text-[11px] font-medium text-[var(--sigre-muted)] md:text-[var(--sigre-muted)]">Assiduidade:</span>
              <select
                value={filterAttendance}
                onChange={(e) => {
                  setFilterAttendance(e.target.value as any);
                  setQuickFilterPreset('custom');
                }}
                className="text-[16px] md:text-xs font-semibold text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] bg-transparent outline-none cursor-pointer"
              >
                <option value="all">Todas as presenças</option>
                <option value="alta">Alta: ≥ 90% ({stats.altaPresencaCount})</option>
                <option value="regular">Regular: 75% - 89% ({stats.regularPresencaCount})</option>
                <option value="critica">Crítica: &lt; 75% ({stats.criticaPresencaCount})</option>
              </select>
            </div>

            {/* Filtro Documentação */}
            <div className="flex items-center gap-1 bg-white border border-[var(--sigre-border)] md:border-[var(--sigre-border)] rounded-[12px] md:rounded-full px-3 py-1.5 max-md:min-h-[44px] max-md:flex-1 max-md:min-w-[140px] max-md:justify-between">
              <span className="text-[11px] font-medium text-[var(--sigre-muted)] md:text-[var(--sigre-muted)]">Documentos:</span>
              <select
                value={filterDoc}
                onChange={(e) => {
                  setFilterDoc(e.target.value as any);
                  setQuickFilterPreset('custom');
                }}
                className="text-[16px] md:text-xs font-bold text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] bg-transparent outline-none cursor-pointer"
              >
                <option value="all">Todas ({stats.total})</option>
                <option value="docs">Regulares ({stats.comDoc})</option>
                <option value="nodocs">Pendentes ({stats.semDoc})</option>
              </select>
            </div>

            {/* Filtro Género */}
            <div className="flex items-center gap-1 bg-white border border-[var(--sigre-border)] md:border-[var(--sigre-border)] rounded-[12px] md:rounded-full px-3 py-1.5 max-md:min-h-[44px] max-md:flex-1 max-md:min-w-[140px] max-md:justify-between">
              <span className="text-[11px] font-bold text-[var(--sigre-muted)] md:text-[var(--sigre-muted)]">Género:</span>
              <select
                value={filterGender}
                onChange={(e) => {
                  setFilterGender(e.target.value as any);
                  setQuickFilterPreset('custom');
                }}
                className="text-[16px] md:text-xs font-bold text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] bg-transparent outline-none cursor-pointer"
              >
                <option value="all">Todos</option>
                <option value="F">Meninas ({stats.meninas})</option>
                <option value="M">Meninos ({stats.meninos})</option>
              </select>
            </div>

            {/* Ordenação */}
            <div className="flex items-center gap-1 bg-white border border-[var(--sigre-border)] md:border-[var(--sigre-border)] rounded-[12px] md:rounded-full px-3 py-1.5 max-md:min-h-[44px] max-md:w-full max-md:justify-between">
              <div className="flex items-center gap-1">
                <ArrowUpDown className="w-3.5 h-3.5 text-[var(--sigre-muted)] md:text-[var(--sigre-muted)] shrink-0" />
                <span className="text-[11px] font-bold text-[var(--sigre-muted)] md:text-[var(--sigre-muted)]">Ordenar:</span>
              </div>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="text-[16px] md:text-xs font-bold text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] bg-transparent outline-none cursor-pointer"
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
                className="min-h-[40px] md:min-h-0 text-xs font-bold text-[var(--sigre-accent)] md:text-[var(--sigre-accent)] hover:opacity-75 hover:underline cursor-pointer px-2 py-1 inline-flex items-center gap-1 transition-opacity"
                title="Limpar todos os filtros activos"
              >
                <X className="w-3 h-3" />
                <span>Limpar filtros</span>
              </button>
            )}
          </div>
        </div>

        {/* TABELA DE ALUNOS COM CABEÇALHO FIXO DURANTE ROLAGEM (DESKTOP >= 768px) */}
        {viewMode === 'table' && filteredAndSortedStudents.length > 0 && (
          <div className="hidden md:block overflow-x-auto border border-[var(--sigre-border)] rounded-[20px] max-h-[640px] relative">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-[var(--sigre-bg)] z-10 border-b border-[var(--sigre-border)]">
                <tr className="text-[11px] font-semibold text-[var(--sigre-muted)]">
                  <th className="py-3 px-3 text-center w-14 bg-[var(--sigre-bg)] whitespace-nowrap">N.º</th>
                  <th className="py-3 px-4 bg-[var(--sigre-bg)] whitespace-nowrap">Nome do Aluno</th>
                  <th className="py-3 px-4 text-center bg-[var(--sigre-bg)] w-32 whitespace-nowrap">Sexo</th>
                  <th className="py-3 px-4 text-center bg-[var(--sigre-bg)] w-28 whitespace-nowrap">Idade</th>
                  <th className="py-3 px-4 text-center bg-[var(--sigre-bg)] w-36 whitespace-nowrap">Situação</th>
                  <th className="py-3 px-4 text-right bg-[var(--sigre-bg)] w-28 whitespace-nowrap">Acção</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--sigre-border)] text-xs">
                {filteredAndSortedStudents.map((student) => {
                  const statusInfo = getStudentStatusInfo(student);
                  const StatusIcon = statusInfo.icon;

                  return (
                    <tr
                      key={student.id}
                      onClick={() => onSelectStudent(student)}
                      className="hover:bg-[var(--sigre-bg)] transition-colors cursor-pointer group"
                    >
                      {/* N.º de Chamada */}
                      <td className="py-3 px-3 text-center">
                        <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[var(--sigre-bg)] text-[var(--sigre-ink)] font-bold text-xs group-hover:bg-[var(--sigre-accent)]/15 group-hover:text-[var(--sigre-accent)] transition-colors">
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
                              className="w-9 h-9 rounded-full object-cover border border-[var(--sigre-border)] shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-full bg-[var(--sigre-bg)] text-[var(--sigre-ink-secondary)] font-bold text-xs flex items-center justify-center border border-[var(--sigre-border)] shrink-0 group-hover:border-[var(--sigre-accent)] transition-colors">
                              {student.name.charAt(0)}
                            </div>
                          )}
                          <div className="text-sm font-bold text-[var(--sigre-ink)] group-hover:text-[var(--sigre-accent)] transition-colors">
                            {student.name}
                          </div>
                        </div>
                      </td>

                      {/* Sexo */}
                      <td className="py-3 px-4 text-center text-xs text-[var(--sigre-ink-secondary)] font-medium">
                        {student.genero === 'F' ? 'Feminino' : 'Masculino'}
                      </td>

                      {/* Idade */}
                      <td className="py-3 px-4 text-center font-medium text-[var(--sigre-ink-secondary)] text-xs tabular-nums">
                        {student.idade || 9} anos
                      </td>

                      {/* Situação */}
                      <td className="py-3 px-4 text-center">
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full border ${statusInfo.badgeClass}`}
                          title={statusInfo.label}
                        >
                          <StatusIcon className="w-3.5 h-3.5 shrink-0" />
                          <span>{statusInfo.shortLabel}</span>
                        </span>
                      </td>

                      {/* Acção: Editar, Ver ficha e Apagar */}
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingStudent(buildRegistrationDataFromProfile(student));
                              setIsRegisterModalOpen(true);
                            }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--sigre-ink)] hover:bg-[var(--sigre-border)] bg-[var(--sigre-bg)] px-3 py-1.5 rounded-full transition-colors cursor-pointer"
                            title="Editar dados da matrícula"
                          >
                            <Pencil className="w-3 h-3 text-[var(--sigre-muted)]" />
                            <span>Editar</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectStudent(student);
                            }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--sigre-ink)] hover:bg-[var(--sigre-border)] bg-[var(--sigre-bg)] px-3 py-1.5 rounded-full transition-colors cursor-pointer"
                          >
                            <span>Ver ficha</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setStudentToDelete({ id: student.id, name: student.name });
                            }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--sigre-accent)] hover:bg-[var(--sigre-accent)]/15 bg-[var(--sigre-accent)]/10 px-2.5 py-1.5 rounded-full transition-colors cursor-pointer"
                            title="Apagar registo deste aluno"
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

        {/* MODO GRELHA DE FICHAS (E adaptado para mobile < 768px) */}
        {(viewMode === 'cards' || filteredAndSortedStudents.length > 0) && (
          <div className={viewMode === 'cards' ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4' : 'grid grid-cols-1 gap-3 md:hidden'}>
            {filteredAndSortedStudents.map((student) => {
              const statusInfo = getStudentStatusInfo(student);
              const StatusIcon = statusInfo.icon;

              return (
                <div
                  key={student.id}
                  onClick={() => onSelectStudent(student)}
                  className="bg-[var(--sigre-surface)] md:bg-[var(--sigre-bg)] hover:bg-white border border-[var(--sigre-border)] md:border-[var(--sigre-border)] hover:border-[var(--sigre-accent)]/40 rounded-[16px] md:rounded-[20px] p-4 transition-all cursor-pointer group flex flex-col justify-between"
                >
                  <div>
                    {/* Topo: Foto e Identificação */}
                    <div className="flex items-start justify-between gap-2.5 pb-3 border-b border-[var(--sigre-border)] md:border-[var(--sigre-border)]">
                      <div className="flex items-center gap-3">
                        <div className="relative shrink-0">
                          {student.foto ? (
                            <img
                              src={student.foto}
                              alt={student.name}
                              className="w-10 h-10 rounded-full object-cover border border-[var(--sigre-border)] md:border-[var(--sigre-border)]"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-full bg-[var(--sigre-bg)] md:bg-[var(--sigre-bg)] text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] font-bold text-xs flex items-center justify-center border border-[var(--sigre-border)] md:border-[var(--sigre-border)] group-hover:bg-[var(--sigre-accent)]/15 group-hover:text-[var(--sigre-accent)] transition-colors">
                              {student.name.charAt(0)}
                            </div>
                          )}
                          <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-[var(--sigre-accent)] md:bg-[var(--sigre-accent)] text-white text-[11px] font-bold flex items-center justify-center border border-white">
                            {student.numeroChamada || '-'}
                          </span>
                        </div>

                        <div>
                          <h4 className="text-[15px] md:text-sm font-bold text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] group-hover:text-[var(--sigre-accent)] transition-colors leading-snug line-clamp-1">
                            {student.name}
                          </h4>
                          <span className="text-[12px] md:text-xs text-[var(--sigre-muted)] md:text-[var(--sigre-muted)] block mt-0.5 tabular-nums">
                            {student.idade || 9} anos, {student.genero === 'F' ? 'Feminino' : 'Masculino'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Dados Chave: Apenas Situação */}
                    <div className="py-2.5 flex items-center justify-between text-xs">
                      <span className="text-[var(--sigre-muted)] md:text-[var(--sigre-muted)] font-semibold text-[12px] md:text-[11px]">Situação:</span>
                      <span
                        className={`inline-flex items-center gap-1 text-[11.5px] md:text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${statusInfo.badgeClass}`}
                        title={statusInfo.label}
                      >
                        <StatusIcon className="w-3 h-3 shrink-0" />
                        <span>{statusInfo.shortLabel}</span>
                      </span>
                    </div>
                  </div>

                  {/* Rodapé com Botões */}
                  <div className="pt-2.5 border-t border-[var(--sigre-border)] md:border-[var(--sigre-border)] flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setStudentToDelete({ id: student.id, name: student.name });
                      }}
                      className="min-h-[40px] md:min-h-0 px-2.5 md:px-0 inline-flex items-center gap-1 text-[13px] md:text-xs font-bold text-[var(--sigre-accent)] md:text-[var(--sigre-accent)] hover:opacity-80 cursor-pointer"
                      title="Apagar registo deste aluno"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Apagar</span>
                    </button>
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingStudent(buildRegistrationDataFromProfile(student));
                          setIsRegisterModalOpen(true);
                        }}
                        className="min-h-[40px] md:min-h-0 inline-flex items-center gap-1 text-[13px] md:text-xs font-semibold text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] bg-[var(--sigre-surface)] md:bg-[var(--sigre-bg)] border border-[var(--sigre-border)] md:border-0 hover:bg-[var(--sigre-bg)] md:hover:bg-[var(--sigre-border)] px-3 md:px-2.5 py-1 rounded-full transition-colors cursor-pointer"
                        title="Editar dados da matrícula"
                      >
                        <Pencil className="w-3.5 h-3.5 md:w-3 md:h-3 text-[var(--sigre-muted)] md:text-[var(--sigre-muted)]" />
                        <span>Editar</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectStudent(student);
                        }}
                        className="min-h-[40px] md:min-h-0 px-2 md:px-0 inline-flex items-center gap-1 text-[13px] md:text-xs font-bold text-[var(--sigre-ink)] md:text-[var(--sigre-ink-secondary)] hover:text-[var(--sigre-ink)] group-hover:underline cursor-pointer"
                      >
                        <span>Ver ficha</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Modal de Confirmação para Apagar Aluno */}
        <ModalShell
          isOpen={Boolean(studentToDelete)}
          onClose={() => setStudentToDelete(null)}
          title="Apagar Registo do Aluno"
          subtitle="Esta acção remove o registo do sistema e actualiza as estatísticas da escola."
          icon={<Trash2 className="w-5 h-5" />}
          maxWidthClass="max-w-md"
        >
          {studentToDelete && (
            <ConfirmDestructiveAction
              title={`Confirmar remoção de ${studentToDelete.name}`}
              description="O registo escolar deste aluno será removido da turma e as pautas serão recalculadas."
              confirmLabel="Sim, Apagar"
              cancelLabel="Cancelar"
              onCancel={() => setStudentToDelete(null)}
              onConfirm={handleConfirmDeleteStudent}
            />
          )}
        </ModalShell>

        {/* Estado vazio */}
        {filteredAndSortedStudents.length === 0 && (
          <div className="text-center py-12 px-4 bg-[var(--sigre-bg)] rounded-[20px] border border-dashed border-[var(--sigre-border)]">
            <div className="w-10 h-10 rounded-full bg-white border border-[var(--sigre-border)] text-[var(--sigre-muted)] flex items-center justify-center mx-auto mb-2.5">
              <Search className="w-5 h-5" />
            </div>
            <h4 className="text-sm font-bold text-[var(--sigre-ink)] mb-1">
              Nenhum aluno encontrado
            </h4>
            <p className="text-xs text-[var(--sigre-muted)] max-w-sm mx-auto mb-3">
              Não encontramos alunos para o termo pesquisado ou filtros aplicados.
            </p>
            <button
              onClick={resetAllFilters}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-white bg-[var(--sigre-accent)] hover:brightness-95 px-4 py-2 rounded-full transition-all cursor-pointer"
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
      <ModalShell
        isOpen={isAnnouncementsModalOpen}
        onClose={() => setIsAnnouncementsModalOpen(false)}
        title="Comunicados da Escola"
        subtitle="Consulte os editais em vigor e o histórico recente"
        icon={<Megaphone className="w-5 h-5" />}
        maxWidthClass="max-w-xl"
        footer={
          <div className="flex justify-end">
            <button
              onClick={() => setIsAnnouncementsModalOpen(false)}
              className="text-xs font-bold text-[var(--sigre-ink)] bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)] px-5 py-2 rounded-full transition-colors cursor-pointer"
            >
              Fechar
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <SoftTabs
            items={[
              { id: 'ativos', label: `Em vigor (${activeAnnouncements.length})` },
              { id: 'encerrados', label: `Encerrados (${expiredAnnouncements.length})` },
            ]}
            activeId={announcementsTab}
            onChange={(id) => setAnnouncementsTab(id as 'ativos' | 'encerrados')}
          />

          <div className="space-y-3">
            {announcementsTab === 'ativos' && activeAnnouncements.map((ad) => (
              <div key={ad.id} className="p-4 rounded-[20px] bg-[var(--sigre-bg)] hover:bg-[var(--sigre-bg)]/70 transition-colors">
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <span className="text-[11px] font-semibold text-[var(--sigre-ink)] bg-white px-2.5 py-0.5 rounded-full border border-[var(--sigre-border)]">
                    Em vigor
                  </span>
                  <span className="text-[11px] font-semibold text-[var(--sigre-muted)]">
                    Expira a {new Date(ad.expirationDate).toLocaleDateString('pt-PT')}
                  </span>
                </div>
                <h4 className="text-sm font-bold text-[var(--sigre-ink)] mb-1">
                  {ad.title}
                </h4>
                <p className="text-xs text-[var(--sigre-muted)] mb-3 leading-relaxed">
                  {ad.description}
                </p>
                {ad.demandType === 'notas' && (
                  <button
                    onClick={() => {
                      setIsAnnouncementsModalOpen(false);
                      setActiveWorkspaceTab('lancar-notas');
                    }}
                    className="text-xs font-bold text-[var(--sigre-accent)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>Lançar notas agora</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}

            {announcementsTab === 'encerrados' && expiredAnnouncements.map((ad) => (
              <div key={ad.id} className="p-4 rounded-[20px] bg-[var(--sigre-bg)] text-[var(--sigre-muted)]">
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <span className="text-[11px] font-bold text-[var(--sigre-muted)] bg-[var(--sigre-bg)] px-2.5 py-0.5 rounded-full">
                    Prazo encerrado
                  </span>
                  <span className="text-[11px] text-[var(--sigre-muted)]">
                    Expirou a {new Date(ad.expirationDate).toLocaleDateString('pt-PT')}
                  </span>
                </div>
                <h4 className="text-sm font-bold text-[var(--sigre-ink-secondary)] mb-1 line-through">
                  {ad.title}
                </h4>
                <p className="text-xs text-[var(--sigre-muted)] leading-relaxed">
                  {ad.description}
                </p>
              </div>
            ))}

            {announcementsTab === 'ativos' && activeAnnouncements.length === 0 && (
              <div className="text-center py-8 text-xs text-[var(--sigre-muted)] font-medium">
                Não há editais activos no momento.
              </div>
            )}
            {announcementsTab === 'encerrados' && expiredAnnouncements.length === 0 && (
              <div className="text-center py-8 text-xs text-[var(--sigre-muted)] font-medium">
                Nenhum edital encerrado no histórico.
              </div>
            )}
          </div>
        </div>
      </ModalShell>

      {/* Área Guiada de Lançamento Oficial de Notas (Mini-Pauta) */}
      {(activeWorkspaceTab === 'lancar-notas' || isGradeModalOpen) && isTeacherUser && (
        <div
          id="lancar-notas-workspace"
          className="bg-white rounded-[20px] md:rounded-[28px] border border-[var(--sigre-border)] md:border-[var(--sigre-border)] overflow-hidden animate-in fade-in duration-150"
        >
          {/* Cabeçalho da Mini-Pauta */}
          <div className="p-4 sm:p-5 border-b border-[var(--sigre-border)] md:border-[var(--sigre-border)] flex flex-wrap items-center justify-between gap-3 bg-[var(--sigre-surface)] md:bg-[var(--sigre-bg)] text-[var(--sigre-ink)] md:text-[var(--sigre-ink)]">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-full bg-[var(--sigre-accent-soft)] md:bg-[var(--sigre-accent)]/10 text-[var(--sigre-accent)] md:text-[var(--sigre-accent)] flex items-center justify-center shrink-0">
                <Award className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-[15px] md:text-base font-bold text-[var(--sigre-ink)] md:text-[var(--sigre-ink)]">
                    Mini-Pauta de Notas, {selectedTrimestre}º Trimestre ({selectedDiscipline})
                  </h3>
                  {isFifthOrSixthClass(selectedMiniPautaClasse) && activeRegimePedagogico && (
                    <StatusPill variant={activeRegimePedagogico === 'MONODOCENCIA_ASSISTIDA' ? 'coral' : 'neutral'}>
                      {getRegimePedagogicoShortLabel(activeRegimePedagogico)}
                    </StatusPill>
                  )}
                </div>
                <p className="text-[12px] md:text-xs text-[var(--sigre-muted)] md:text-[var(--sigre-muted)]">
                  {selectedMiniPautaClasse}, {selectedMiniPautaTurma}, {activeTurmaInfo.sala}, Docente:{' '}
                  <strong className="text-[var(--sigre-ink)] md:text-[var(--sigre-ink)]">{activeTeacherName}</strong>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveWorkspaceTab('alunos');
                setIsGradeModalOpen(false);
              }}
              className="inline-flex items-center gap-1.5 min-h-[42px] md:min-h-0 text-[13px] md:text-xs font-bold bg-[var(--sigre-surface)] md:bg-[var(--sigre-bg)] border border-[var(--sigre-border)] md:border-0 hover:bg-[var(--sigre-bg)] md:hover:bg-[var(--sigre-border)] text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] px-4 py-2 rounded-full transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Voltar à Lista da Turma</span>
            </button>
          </div>

          {/* Barra Compacta de Pílulas Rápidas (Quick Switcher — Mobile-First & Desktop) */}
          <div
            id="teacher-grade-quick-switcher"
            className="flex flex-col gap-2.5 p-3 sm:p-4 sm:px-5 bg-[var(--sigre-bg)]/60 border-b border-[var(--sigre-border)]"
          >
            {/* Linha 1: Turmas atribuídas em 1 toque (deslizável no mobile) + Trimestre & Atalhos */}
            <div className="flex flex-col md:flex-row md:flex-wrap md:items-center md:justify-between gap-2.5">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar md:flex-wrap min-w-0 py-0.5">
                <span className="text-[11px] font-bold uppercase tracking-[0.05em] text-[var(--sigre-muted)] mr-0.5 shrink-0">
                  Turma:
                </span>
                {(() => {
                  const uniquePairs: Array<{
                    key: string;
                    classe: string;
                    turma: string;
                    regime: RegimePedagogico | null;
                    label: string;
                  }> = [];
                  const seenPairs = new Set<string>();
                  teacherAssignedTurmas.forEach((asg) => {
                    const normC = normalizeClasseName(asg.gradeClass || '');
                    const normT = normalizeTurmaName(asg.turma || '');
                    if (!normC || !normT) return;
                    const reg = isFifthOrSixthClass(normC)
                      ? inferAssignmentRegimeHint([asg], normC) || 'REGIME_REGULAR'
                      : null;
                    const key = reg ? `${normC}::${normT}::${reg}` : `${normC}::${normT}`;
                    if (seenPairs.has(key)) return;
                    seenPairs.add(key);
                    uniquePairs.push({
                      key,
                      classe: normC,
                      turma: normT,
                      regime: reg,
                      label: reg
                        ? `${normC} ${normT} (${getRegimePedagogicoShortLabel(reg)})`
                        : `${normC} ${normT}`,
                    });
                  });

                  if (uniquePairs.length === 0) {
                    return (
                      <span className="px-3 py-1.5 rounded-full text-xs font-semibold bg-[var(--sigre-surface)] border border-[var(--sigre-border)] text-[var(--sigre-muted)] shrink-0 whitespace-nowrap">
                        {selectedMiniPautaClasse
                          ? `${selectedMiniPautaClasse} ${selectedMiniPautaTurma}`
                          : 'Sem turma atribuída'}
                      </span>
                    );
                  }

                  return uniquePairs.map((pair) => {
                    const isActive =
                      normalizeClasseName(selectedMiniPautaClasse) === pair.classe &&
                      normalizeTurmaName(selectedMiniPautaTurma) === pair.turma &&
                      (!pair.regime || !activeRegimePedagogico || activeRegimePedagogico === pair.regime);
                    return (
                      <button
                        key={pair.key}
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          setSelectedMiniPautaClasse(pair.classe);
                          setSelectedMiniPautaTurma(pair.turma);
                          setSelectedMiniPautaRegime56(pair.regime);
                          setSelectedMiniPautaSala('Todas as Salas');
                          const nextDiscs = getDisciplinesForTurma(pair.classe, pair.turma, pair.regime);
                          if (!nextDiscs.includes(selectedDiscipline)) {
                            setSelectedDiscipline(nextDiscs[0] || '');
                          }
                        }}
                        className={`min-h-[36px] md:min-h-0 px-3.5 py-1.5 rounded-full text-xs font-bold transition-all duration-150 active:scale-[0.97] cursor-pointer border shrink-0 whitespace-nowrap ${
                          isActive
                            ? 'bg-[var(--sigre-accent)] text-white border-[var(--sigre-accent)] shadow-[var(--shadow-soft-pill)]'
                            : 'bg-[var(--sigre-surface)] text-[var(--sigre-ink-secondary)] border-[var(--sigre-border)] hover:bg-[var(--sigre-bg)]'
                        }`}
                      >
                        {pair.label}
                      </button>
                    );
                  });
                })()}

                {safeAvailableSalas.length > 1 && (
                  <select
                    aria-label="Filtrar por sala"
                    value={selectedMiniPautaSala}
                    onChange={(e) => setSelectedMiniPautaSala(e.target.value)}
                    className="ml-0.5 min-h-[36px] md:min-h-0 text-xs font-semibold text-[var(--sigre-ink)] bg-[var(--sigre-surface)] border border-[var(--sigre-border)] rounded-full px-3 py-1.5 outline-none cursor-pointer shrink-0"
                  >
                    <option value="Todas as Salas">Todas as Salas</option>
                    {safeAvailableSalas.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Trimestre + Atalhos Notas · Faltas · Histórico */}
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar md:flex-wrap shrink-0 py-0.5">
                <div className="inline-flex items-center bg-[var(--sigre-surface)] border border-[var(--sigre-border)] rounded-full p-0.5 gap-0.5 shrink-0">
                  {(['I', 'II', 'III'] as const).map((trim) => {
                    const isSubmitted = Boolean(existingMiniPautaForTarget?.trimestresSubmetidos?.includes(trim));
                    return (
                      <button
                        key={trim}
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          setSelectedTrimestre(trim);
                        }}
                        className={`min-h-[32px] md:min-h-0 px-3 py-1 rounded-full text-xs font-bold transition-all duration-150 active:scale-[0.97] cursor-pointer inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${
                          selectedTrimestre === trim
                            ? 'bg-[var(--sigre-accent)] text-white'
                            : 'text-[var(--sigre-ink-secondary)] hover:bg-[var(--sigre-bg)]'
                        }`}
                      >
                        <span>{trim}º Trim</span>
                        {isSubmitted && (
                          <SigreIcon
                            name="check_circle"
                            size={13}
                            filled
                            className={selectedTrimestre === trim ? 'text-white' : 'text-[#1E2024]'}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  aria-current="page"
                  onClick={() => {
                    setActiveWorkspaceTab('lancar-notas');
                    setWorkflowHistoryOpen(false);
                  }}
                  className="min-h-[36px] md:min-h-0 px-3 py-1.5 rounded-full text-xs font-semibold bg-[var(--sigre-accent-soft)] border border-[var(--sigre-accent)]/25 text-[var(--sigre-accent)] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <SigreIcon name="edit_note" size={14} filled className="text-[var(--sigre-accent)]" />
                  <span>Notas</span>
                </button>

                {onNavigateToAttendance && (
                  <button
                    type="button"
                    onClick={onNavigateToAttendance}
                    className="min-h-[36px] md:min-h-0 px-3 py-1.5 rounded-full text-xs font-semibold bg-[var(--sigre-surface)] border border-[var(--sigre-border)] text-[var(--sigre-ink)] hover:bg-[var(--sigre-bg)] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <SigreIcon name="fact_check" size={14} className="text-[var(--sigre-accent)]" />
                    <span>Faltas</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setWorkflowHistoryOpen((prev) => !prev)}
                  className={`min-h-[36px] md:min-h-0 px-3 py-1.5 rounded-full text-xs font-semibold border inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                    workflowHistoryOpen
                      ? 'bg-[var(--sigre-ink)] text-white border-[var(--sigre-ink)]'
                      : 'bg-[var(--sigre-surface)] border-[var(--sigre-border)] text-[var(--sigre-ink)] hover:bg-[var(--sigre-bg)]'
                  }`}
                >
                  <SigreIcon
                    name="history"
                    size={14}
                    className={workflowHistoryOpen ? 'text-white' : 'text-[var(--sigre-muted)]'}
                  />
                  <span>Histórico</span>
                </button>
              </div>
            </div>

            {/* Linha 2: Disciplinas atribuídas em pílulas deslizáveis de 1 toque */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar md:flex-wrap pt-2 border-t border-[var(--sigre-border)]/70 py-0.5">
              <span className="text-[11px] font-bold uppercase tracking-[0.05em] text-[var(--sigre-muted)] mr-0.5 shrink-0">
                Disciplina:
              </span>
              {allowedModalDisciplines.length === 0 ? (
                <span className="text-xs font-medium text-[var(--sigre-muted)] whitespace-nowrap">
                  Sem disciplinas atribuídas para esta turma
                </span>
              ) : (
                allowedModalDisciplines.map((d) => {
                  const isSelected = selectedDiscipline === d;
                  const st = disciplineStatusBySubject.get(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setSelectedDiscipline(d)}
                      className={`min-h-[34px] md:min-h-0 px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 border shrink-0 whitespace-nowrap ${
                        isSelected
                          ? 'bg-[var(--sigre-ink)] text-white border-[var(--sigre-ink)]'
                          : 'bg-[var(--sigre-surface)] text-[var(--sigre-ink-secondary)] border-[var(--sigre-border)] hover:bg-[var(--sigre-bg)]'
                      }`}
                    >
                      <span className="truncate max-w-[190px]">{d}</span>
                      {st?.hasUnsaved && (
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            isSelected ? 'bg-[var(--sigre-accent-soft)]' : 'bg-[var(--sigre-accent)]'
                          }`}
                          title="Notas alteradas por guardar"
                        />
                      )}
                      {!st?.hasUnsaved && st?.isLocked && (
                        <SigreIcon name="lock" size={12} className="opacity-80" />
                      )}
                      {!st?.hasUnsaved && !st?.isLocked && st?.isSubmitted && (
                        <SigreIcon
                          name="check_circle"
                          size={13}
                          filled
                          className={isSelected ? 'text-white' : 'text-[#1E2024]'}
                        />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Barra normativa Decreto Executivo n.º 424/25 */}
          {(() => {
            const modalScale = getGradingScaleForClass(selectedMiniPautaClasse);
            const examClassActive = isNationalExamClass(selectedMiniPautaClasse);
            const isExamThirdTrim = examClassActive && selectedTrimestre === 'III';
            const isTwelfth = isTwelfthGradeExamClass(selectedMiniPautaClasse);
            return (
              <div className="px-4 sm:px-5 py-2.5 bg-[var(--sigre-bg)] md:bg-[var(--sigre-bg)] border-b border-[var(--sigre-border)] md:border-[var(--sigre-border)] text-[11px] font-semibold text-[var(--sigre-muted)] md:text-[var(--sigre-muted)] flex flex-wrap items-center justify-between gap-2">
                <span>
                  {selectedMiniPautaClasse},{' '}
                  <strong className="text-[var(--sigre-ink)] md:text-[var(--sigre-ink)]">{modalScale.badgeText}</strong>
                </span>
                <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                  <span className="text-[var(--sigre-ink)] md:text-[var(--sigre-ink-secondary)]">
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
                    className={`min-h-[38px] md:min-h-0 px-3 py-1 rounded-full text-[12px] md:text-[11px] font-bold border transition-colors cursor-pointer ${
                      showSpecialExamsPanel
                        ? 'bg-[var(--sigre-accent)] md:bg-[var(--sigre-accent)] text-white border-[var(--sigre-accent)] md:border-[var(--sigre-accent)]'
                        : 'bg-white text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] border-[var(--sigre-border)] md:border-[var(--sigre-border)] hover:bg-[var(--sigre-bg)]'
                    }`}
                  >
                    {showSpecialExamsPanel ? 'Ocultar Época Especial' : 'Época Especial & Apreciação'}
                  </button>
                </div>
              </div>
            );
          })()}

          {/* Estado oficial do fluxo de aprovação da Mini-Pauta */}
          {(() => {
            const wfMeta = getWorkflowStatusMeta(currentWorkflowStatus);
            const wf = currentMiniPautaWorkflow;
            return (
              <>
                <div className="px-5 py-3 bg-white border-b border-[var(--sigre-border)] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusPill variant={wfMeta.tone === 'danger' || wfMeta.tone === 'warning' ? 'coral' : 'neutral'}>
                      {currentWorkflowStatus === 'reenviada' && wf?.versao
                        ? `${wfMeta.label} v${wf.versao}`
                        : wfMeta.label}
                    </StatusPill>
                    {currentWorkflowStatus === 'aprovada' && wf?.aprovadaPor && (
                      <span className="text-xs text-[var(--sigre-muted)]">
                        Aprovada por <strong className="text-[var(--sigre-ink)]">{wf.aprovadaPor}</strong> em{' '}
                        {formatWorkflowDateTime(wf.aprovadaEm)}
                      </span>
                    )}
                    {(currentWorkflowStatus === 'submetida' || currentWorkflowStatus === 'reenviada') && (
                      <span className="text-xs text-[var(--sigre-muted)]">
                        A aguardar revisão do Director / Subdirector (edição bloqueada).
                      </span>
                    )}
                  </div>

                  {Array.isArray(wf?.historico) && wf.historico.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setWorkflowHistoryOpen((v) => !v)}
                      className="text-xs font-semibold text-[var(--sigre-muted)] hover:text-[var(--sigre-ink)] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <SigreIcon name="history" size={15} />
                      <span>Histórico ({wf.historico.length})</span>
                    </button>
                  )}
                </div>

                {/* Banner de Devolução pela Direcção com motivo exacto, autor e data/hora */}
                {currentWorkflowStatus === 'devolvida' && wf && (
                  <div className="px-5 py-4 bg-[var(--sigre-accent)]/[0.07] border-b border-[var(--sigre-accent)]/25 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-[var(--sigre-accent)]">
                        <SigreIcon name="undo" size={16} className="text-[var(--sigre-accent)]" />
                        <span>
                          Mini-pauta devolvida para correcção por {wf.devolvidaPor || 'Direcção Escolar'}
                          {wf.devolvidaPorCargo ? ` (${wf.devolvidaPorCargo})` : ''}
                        </span>
                      </div>
                      <span className="text-[11px] font-semibold text-[var(--sigre-muted)] tabular-nums">
                        {formatWorkflowDateTime(wf.devolvidaEm)}
                      </span>
                    </div>
                    {wf.ultimoMotivoDevolucao && (
                      <p className="text-xs text-[var(--sigre-ink)] font-medium leading-relaxed">
                        <strong>Motivo:</strong> {wf.ultimoMotivoDevolucao}
                      </p>
                    )}
                    {Array.isArray(wf.ultimosAlunosComErro) && wf.ultimosAlunosComErro.length > 0 && (
                      <p className="text-[11px] text-[var(--sigre-ink-secondary)]">
                        <strong>Alunos assinalados:</strong> {wf.ultimosAlunosComErro.join(', ')}
                      </p>
                    )}
                  </div>
                )}

                {Array.isArray(wf?.historico) && wf.historico.length > 0 && (
                  <SmoothCollapse isOpen={workflowHistoryOpen}>
                    <div className="px-5 py-3 bg-[var(--sigre-bg)] border-b border-[var(--sigre-border)] space-y-1.5">
                      {wf.historico.map((h, i) => (
                        <div key={i} className="text-[11px] text-[var(--sigre-ink-secondary)] bg-white rounded-[10px] px-3 py-1.5 ring-1 ring-[var(--sigre-border)]">
                          <span className="font-bold text-[var(--sigre-ink)] capitalize">{h?.accao || ''}</span>{' '}
                          por {h?.autorNome || 'Utilizador'} ({h?.autorCargo || 'SIGRE'}) em {formatWorkflowDateTime(h?.timestamp)}
                          {h?.motivo ? ` — ${h.motivo}` : ''}
                        </div>
                      ))}
                    </div>
                  </SmoothCollapse>
                )}
              </>
            );
          })()}

          {!canEditCurrentMiniPauta && (
            <div className="px-5 py-2.5 bg-[var(--sigre-bg)] border-b border-[var(--sigre-border)] text-xs font-bold text-[var(--sigre-ink)] flex items-center gap-2">
              <Lock className="w-4 h-4 shrink-0 text-[var(--sigre-muted)]" />
              <span>
                {isLockedByWorkflow
                  ? currentWorkflowStatus === 'aprovada'
                    ? 'Mini-pauta aprovada pela Direcção. Edição bloqueada (apenas Director ou Subdirector podem reabrir).'
                    : 'Mini-pauta submetida à Direcção. A edição fica bloqueada até aprovação ou devolução.'
                  : allowedModalDisciplines.length === 0
                  ? 'Nenhuma disciplina atribuída a esta turma pela Direcção.'
                  : !isOwnMiniPauta && existingMiniPautaForTarget
                  ? `Edição bloqueada: esta mini-pauta pertence ao(à) professor(a) ${existingMiniPautaForTarget.teacherName}.`
                  : 'Apenas o professor titular atribuído a esta turma e disciplina pode lançar ou editar estas notas.'}
              </span>
            </div>
          )}

          {gradeSaveError && (
            <div
              role="alert"
              className="px-5 py-3 bg-[var(--sigre-accent)] text-white border-b border-[var(--sigre-accent)] text-xs font-bold flex items-center justify-between gap-2"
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

          {/* Lista de Alunos Matriculados para Lançamento de Notas (Estados Explícitos Mutuamente Exclusivos) */}
          <div className="p-4 sm:p-5 overflow-x-auto space-y-4">
            {gradeGridViewState === 'loading' ? (
              <div className="text-center py-12 px-4 bg-[var(--sigre-bg)] rounded-[20px] border border-[var(--sigre-border)] space-y-2">
                <div className="w-6 h-6 border-2 border-[var(--sigre-accent)] border-t-transparent rounded-full animate-spin mx-auto" />
                <p className="text-xs font-semibold text-[var(--sigre-muted)]">
                  A preparar a grelha de lançamento de notas...
                </p>
              </div>
            ) : gradeGridViewState === 'error' ? (
              <div className="text-center py-10 px-4 bg-[var(--sigre-bg)] rounded-[20px] border border-[var(--sigre-accent)]/30 space-y-3">
                <AlertCircle className="w-8 h-8 text-[var(--sigre-accent)] mx-auto" />
                <h4 className="text-sm font-bold text-[var(--sigre-ink)]">
                  Não foi possível carregar a grelha de notas
                </h4>
                <p className="text-xs text-[var(--sigre-muted)]">{gradeWorkspaceLoadError}</p>
                <button
                  type="button"
                  onClick={() => setMiniPautasVersion((v) => v + 1)}
                  className="h-9 px-4 rounded-full bg-[var(--sigre-accent)] text-white text-xs font-semibold cursor-pointer"
                >
                  Recarregar grelha
                </button>
              </div>
            ) : gradeGridViewState === 'no_assignments' ? (
              <div
                id="teacher-no-assignments-state"
                className="text-center py-10 px-5 bg-[var(--sigre-bg)] rounded-[20px] border border-[var(--sigre-border)] space-y-3 max-w-xl mx-auto"
              >
                <div className="w-12 h-12 rounded-2xl bg-[var(--sigre-accent-soft)] text-[var(--sigre-accent)] mx-auto flex items-center justify-center">
                  <SigreIcon name="school" size={24} />
                </div>
                <div className="space-y-1">
                  <h4 className="text-sm sm:text-base font-bold text-[var(--sigre-ink)]">
                    Sem turmas atribuídas
                  </h4>
                  <p className="text-xs sm:text-[13px] text-[var(--sigre-muted)]">
                    Solicite a atribuição à direcção da escola.
                  </p>
                </div>
                <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-2.5">
                  <ActionProgressButton
                    type="button"
                    variant="primary"
                    icon="home"
                    label="Voltar ao Painel Inicial"
                    onClick={() => onBackToStats()}
                  />
                  <button
                    type="button"
                    onClick={() => setIsAnnouncementsModalOpen(true)}
                    className="h-10 px-4 rounded-full border border-[var(--sigre-border)] bg-[var(--sigre-surface)] text-xs font-semibold text-[var(--sigre-ink)] hover:bg-[var(--sigre-bg)] transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <SigreIcon name="campaign" size={16} />
                    <span>Ver Mural da Escola</span>
                  </button>
                </div>
              </div>
            ) : gradeGridViewState === 'incomplete_filters' ? (
              <div className="text-center py-10 px-4 bg-[var(--sigre-bg)] rounded-[20px] border border-dashed border-[var(--sigre-border)] space-y-1.5">
                <Users className="w-8 h-8 text-[var(--sigre-muted)] mx-auto mb-1" />
                <h4 className="text-sm font-bold text-[var(--sigre-ink)]">
                  Seleccione Classe, Turma, Disciplina e Trimestre
                </h4>
                <p className="text-xs text-[var(--sigre-muted)]">
                  A grelha de notas só é apresentada depois de todos os filtros obrigatórios estarem seleccionados.
                </p>
              </div>
            ) : gradeGridViewState === 'empty' ? (
              <div className="text-center py-10 px-4 bg-[var(--sigre-bg)] rounded-[20px] border border-dashed border-[var(--sigre-border)]">
                <Users className="w-8 h-8 text-[var(--sigre-muted)] mx-auto mb-2" />
                <h4 className="text-sm font-bold text-[var(--sigre-ink)] mb-1">
                  Nenhum aluno encontrado para {selectedMiniPautaClasse}, {selectedMiniPautaTurma} ({selectedDiscipline})
                </h4>
              </div>
            ) : (() => {
              const modalScale = getGradingScaleForClass(selectedMiniPautaClasse);
              const examClassActive = isNationalExamClass(selectedMiniPautaClasse);
              const isExamThirdTrim = examClassActive && selectedTrimestre === 'III';
              const showQualCol = modalScale.showQualitative && !isExamThirdTrim;

              return (
                <>
                  {/* Tabela Desktop de Lançamento de Notas (>= 768px) */}
                  <div className="hidden md:block border border-[var(--sigre-border)] rounded-[20px] overflow-hidden overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs tabular-nums">
                      <thead className="bg-[var(--sigre-bg)] text-[var(--sigre-ink-secondary)] border-b border-[var(--sigre-border)] font-semibold text-[11px]">
                        <tr>
                          <th className="py-2.5 px-3 text-center w-10">N.º</th>
                          <th className="py-2.5 px-3">Aluno Matriculado</th>
                          <th className="py-2.5 px-2 text-center w-32" title={`Média das Avaliações Contínuas (0–${modalScale.maxNumeric})`}>
                            MAC ({selectedTrimestre}ºT)
                          </th>
                          {isExamThirdTrim ? (
                            <>
                              <th className="py-2.5 px-2 text-center w-20 bg-[var(--sigre-bg)]" title="MT3 = (MT1 + MT2 + MACT3) / 3">
                                MT3
                              </th>
                              <th className="py-2.5 px-2 text-center w-28" title="Nota do Exame Nacional (Anexo III)">
                                EN (Exame)
                              </th>
                              <th className="py-2.5 px-2 text-center w-24 bg-[var(--sigre-bg)]" title="Média Final de Exame na Disciplina">
                                MFED
                              </th>
                            </>
                          ) : (
                            <>
                              <th className="py-2.5 px-2 text-center w-28" title={`Nota da Prova Trimestral (0–${modalScale.maxNumeric})`}>
                                NPT ({selectedTrimestre}ºT)
                              </th>
                              <th className="py-2.5 px-3 text-center w-20 bg-[var(--sigre-bg)]">
                                MT{selectedTrimestre === 'I' ? '1' : selectedTrimestre === 'II' ? '2' : '3'}
                              </th>
                              {showQualCol && (
                                <th className="py-2.5 px-2 text-center w-36 bg-[var(--sigre-bg)]" title="Avaliação Qualitativa obrigatória na Iniciação e 1.ª Classe (sugestão automática editável)">
                                  Qualitativa
                                </th>
                              )}
                            </>
                          )}
                          <th className="py-2.5 px-2 text-center w-20" title="Faltas injustificadas no trimestre (Art. 25.º)">
                            Faltas
                          </th>
                          <th className="py-2.5 px-3 text-center w-28">Situação</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--sigre-border)]">
                        {safeConsolidatedStudents.map((stu, idx) => {
                          const trimKey = selectedTrimestre === 'I' ? 't1' : selectedTrimestre === 'II' ? 't2' : 't3';
                          const existingDisc = stu?.byDiscipline?.[selectedDiscipline];
                          const savedTrim = existingDisc?.[trimKey] || { mac: 0, nt: 0, npt: 0, mt: 0 };

                          const inputKey = `${stu.studentId || stu.nomeCompleto}::${selectedMiniPautaClasse}::${selectedMiniPautaTurma}::${selectedDiscipline}::${selectedTrimestre}`;
                          const examKey = `${stu.studentId || stu.nomeCompleto}::${selectedMiniPautaClasse}::${selectedMiniPautaTurma}::${selectedDiscipline}`;

                          const currentEntry = gradeInputs[inputKey] ?? {
                            mac: savedTrim.mac,
                            nt: savedTrim.npt ?? savedTrim.nt ?? 0,
                            faltasInjustificadas: savedTrim.faltasInjustificadas ?? 0,
                            qualitativa:
                              savedTrim.qualitativa ||
                              (showQualCol && savedTrim.mt > 0
                                ? suggestQualitativeFromScore(savedTrim.mt, 10)
                                : ''),
                            qualitativaManual: Boolean(savedTrim.qualitativaManual),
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
                          const effectiveQual: QualitativeGradeLabel | '' = showQualCol
                            ? currentEntry.qualitativaManual
                              ? (currentEntry.qualitativa || '')
                              : currentEntry.qualitativa ||
                                (liveMt > 0 ? suggestQualitativeFromScore(liveMt, 10) : '')
                            : '';

                          const updateScore = (field: 'mac' | 'nt', rawStr: string) => {
                            const fieldKey = `${inputKey}::${field}`;
                            setRawGradeStrings((prev) => ({ ...prev, [fieldKey]: rawStr }));
                            if (rawStr.trim() === '') {
                              const nextMac = field === 'mac' ? 0 : currentEntry.mac;
                              const nextNt = field === 'nt' ? 0 : currentEntry.nt;
                              const nextMt = calcMT(nextMac, nextNt);
                              setGradeInputs((prev) => ({
                                ...prev,
                                [inputKey]: {
                                  ...currentEntry,
                                  [field]: 0,
                                  ...(showQualCol && !currentEntry.qualitativaManual
                                    ? {
                                        qualitativa:
                                          nextMt > 0 ? suggestQualitativeFromScore(nextMt, 10) : '',
                                      }
                                    : {}),
                                },
                              }));
                              return;
                            }
                            const parsed = parseFloat(rawStr.replace(',', '.'));
                            if (!Number.isFinite(parsed)) return;
                            const clamped = Math.max(0, Math.min(modalScale.maxNumeric, roundOfficialUnit(parsed)));
                            const nextMac = field === 'mac' ? clamped : currentEntry.mac;
                            const nextNt = field === 'nt' ? clamped : currentEntry.nt;
                            const nextMt = calcMT(nextMac, nextNt);
                            setGradeInputs((prev) => ({
                              ...prev,
                              [inputKey]: {
                                ...currentEntry,
                                [field]: clamped,
                                ...(showQualCol && !currentEntry.qualitativaManual
                                  ? {
                                      qualitativa:
                                        nextMt > 0 ? suggestQualitativeFromScore(nextMt, 10) : '',
                                    }
                                  : {}),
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
                            <tr key={stu.studentId || idx} className={`hover:bg-[var(--sigre-bg)] ${isDirtyRow ? 'bg-[var(--sigre-bg)]/70' : ''}`}>
                              <td className="py-2.5 px-3 text-center font-bold text-[var(--sigre-muted)]">
                                {idx + 1}
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="font-bold text-[var(--sigre-ink)] text-xs flex items-center gap-1.5">
                                  <span>{stu.nomeCompleto}</span>
                                  {isDirtyRow ? (
                                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--sigre-bg)] text-[var(--sigre-ink)] border border-[var(--sigre-border)]">
                                      Editado
                                    </span>
                                  ) : existingDisc?.trimestresSubmetidos?.includes(selectedTrimestre) ? (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--sigre-bg)] text-[var(--sigre-ink-secondary)] border border-[var(--sigre-border)]">
                                      Guardado
                                      <Check className="w-3 h-3 text-[var(--sigre-accent)]" />
                                    </span>
                                  ) : null}
                                </div>
                                <div className="text-[11px] text-[var(--sigre-muted)] font-semibold flex items-center gap-2 mt-0.5">
                                  <span>Cód: {stu.codigo}</span> <span className="text-[var(--sigre-ink)] font-bold">{stu.sala || activeTurmaInfo.sala}</span>
                                  {existingDisc && existingDisc.mfd > 0 && (
                                    <> <span
                                        className={
                                          !isPassingGradeForClass(existingDisc.mfd, selectedMiniPautaClasse)
                                            ? 'text-[var(--sigre-accent)] font-bold'
                                            : 'text-[var(--sigre-ink-secondary)] font-bold'
                                        }
                                      >
                                        {examClassActive ? 'MFED' : 'MFD'}:{' '}
                                        {formatGradeForClass(existingDisc.mfd, selectedMiniPautaClasse)}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </td>

                              {/* Coluna MAC (sempre numérica na escala do nível: 0–10 ou 0–20) */}
                              <td className="py-2 px-2 text-center">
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
                                      className={`w-16 px-2 py-1.5 bg-white border border-[var(--sigre-border)] rounded-[14px] text-xs font-bold text-center focus:outline-none focus:ring-2 focus:ring-[var(--sigre-ink)]/15 disabled:bg-[var(--sigre-bg)] ${
                                        currentEntry.mac > 0 && !isPassingGradeForClass(currentEntry.mac, selectedMiniPautaClasse)
                                          ? 'text-[var(--sigre-accent)]'
                                          : 'text-[var(--sigre-ink)]'
                                      }`}
                                    />
                                    {canEditCurrentMiniPauta && (
                                      <button
                                        type="button"
                                        title={`Calcular MAC a partir de várias avaliações contínuas (0–${modalScale.maxNumeric})`}
                                        onClick={() => {
                                          setMacCalcRowKey(isMacCalcOpen ? null : inputKey);
                                          setMacCalcRaw('');
                                        }}
                                        className="px-2 py-1 rounded-full border border-[var(--sigre-border)] bg-[var(--sigre-bg)] hover:bg-[var(--sigre-bg)] text-[11px] font-bold text-[var(--sigre-ink-secondary)] cursor-pointer"
                                      >
                                        Σ
                                      </button>
                                    )}
                                  </div>
                                  {isMacCalcOpen && (
                                    <div className="flex items-center gap-1 mt-0.5">
                                      <input
                                        type="text"
                                        placeholder={modalScale.maxNumeric === 10 ? '7, 8, 9' : '12, 14, 15'}
                                        value={macCalcRaw}
                                        onChange={(e) => setMacCalcRaw(e.target.value)}
                                        className="w-24 px-2 py-1 text-[11px] bg-white border border-[var(--sigre-border)] rounded-[14px] text-[var(--sigre-ink)]"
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
                                            const nextMt = calcMT(computedMac, currentEntry.nt);
                                            setGradeInputs((prev) => ({
                                              ...prev,
                                              [inputKey]: {
                                                ...currentEntry,
                                                mac: computedMac,
                                                ...(showQualCol && !currentEntry.qualitativaManual
                                                  ? {
                                                      qualitativa:
                                                        nextMt > 0 ? suggestQualitativeFromScore(nextMt, 10) : '',
                                                    }
                                                  : {}),
                                              },
                                            }));
                                          }
                                          setMacCalcRowKey(null);
                                          setMacCalcRaw('');
                                        }}
                                        className="px-2.5 py-1 rounded-full bg-[var(--sigre-bg)] text-[var(--sigre-ink)] text-[11px] font-bold cursor-pointer"
                                      >
                                        OK
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </td>

                              {/* Coluna NPT (Transição / I e II Trim) OU MT3 + EN + MFED (III Trim de Exame Nacional) */}
                              {isExamThirdTrim ? (
                                <>
                                  <td
                                    className={`py-2.5 px-2 text-center font-bold bg-[var(--sigre-bg)] ${
                                      liveMt > 0 && !isPassingGradeForClass(liveMt, selectedMiniPautaClasse)
                                        ? 'text-[var(--sigre-accent)]'
                                        : 'text-[var(--sigre-ink)]'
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
                                      className={`w-16 px-2 py-1.5 bg-white border border-[var(--sigre-border)] rounded-[14px] text-xs font-bold text-center focus:outline-none focus:ring-2 focus:ring-[var(--sigre-ink)]/15 disabled:bg-[var(--sigre-bg)] ${
                                        (currentExam.exameNacional ?? 0) > 0 &&
                                        !isPassingGradeForClass(currentExam.exameNacional ?? 0, selectedMiniPautaClasse)
                                          ? 'text-[var(--sigre-accent)]'
                                          : 'text-[var(--sigre-ink)]'
                                      }`}
                                    />
                                  </td>
                                  <td
                                    className={`py-2.5 px-2 text-center font-bold bg-[var(--sigre-bg)] ${
                                      isEvaluated && !isPassed ? 'text-[var(--sigre-accent)]' : 'text-[var(--sigre-ink)]'
                                    }`}
                                  >
                                    {formatGradeForClass(liveMfed, selectedMiniPautaClasse)}
                                  </td>
                                </>
                              ) : (
                                <>
                                  <td className="py-2 px-2 text-center">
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
                                      className={`w-16 px-2 py-1.5 bg-white border border-[var(--sigre-border)] rounded-[14px] text-xs font-bold text-center focus:outline-none focus:ring-2 focus:ring-[var(--sigre-ink)]/15 disabled:bg-[var(--sigre-bg)] ${
                                        currentEntry.nt > 0 && !isPassingGradeForClass(currentEntry.nt, selectedMiniPautaClasse)
                                          ? 'text-[var(--sigre-accent)]'
                                          : 'text-[var(--sigre-ink)]'
                                      }`}
                                    />
                                  </td>

                                  <td
                                    className={`py-2.5 px-3 text-center font-bold bg-[var(--sigre-bg)] ${
                                      isEvaluated && !isPassed ? 'text-[var(--sigre-accent)]' : 'text-[var(--sigre-ink)]'
                                    }`}
                                  >
                                    {liveMt > 0 ? formatNumericScoreClean(liveMt) : '—'}
                                  </td>

                                  {showQualCol && (
                                    <td className="py-2 px-2 text-center bg-[var(--sigre-bg)]">
                                      <select
                                        disabled={!canEditCurrentMiniPauta}
                                        value={effectiveQual}
                                        onChange={(e) => {
                                          if (!canEditCurrentMiniPauta) return;
                                          const val = e.target.value as QualitativeGradeLabel | '';
                                          setGradeInputs((prev) => ({
                                            ...prev,
                                            [inputKey]: {
                                              ...currentEntry,
                                              qualitativa: val,
                                              qualitativaManual: Boolean(val),
                                            },
                                          }));
                                        }}
                                        className={`w-full px-2.5 py-1.5 bg-white border rounded-[14px] text-[11px] font-bold focus:outline-none focus:ring-2 focus:ring-[var(--sigre-accent)]/30 disabled:bg-[var(--sigre-bg)] disabled:text-[var(--sigre-muted)] ${
                                          effectiveQual === 'Insuficiente'
                                            ? 'border-[var(--sigre-accent)]/40 text-[var(--sigre-accent)]'
                                            : 'border-[var(--sigre-border)] text-[var(--sigre-ink)]'
                                        }`}
                                      >
                                        <option value="">Selecionar…</option>
                                        {QUALITATIVE_GRADES.map((g) => (
                                          <option key={g} value={g}>
                                            {g}
                                          </option>
                                        ))}
                                      </select>
                                    </td>
                                  )}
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
                                  className="w-14 px-1.5 py-1.5 bg-white border border-[var(--sigre-border)] rounded-[14px] text-xs font-bold text-center text-[var(--sigre-ink)] disabled:bg-[var(--sigre-bg)]"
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
                                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] border ${
                                        redNeg
                                          ? 'bg-[var(--sigre-accent)]/10 text-[var(--sigre-accent)] font-bold border-[var(--sigre-accent)]/25'
                                          : 'bg-[var(--sigre-bg)] text-[var(--sigre-ink)] font-semibold border-[var(--sigre-border)]'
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

                  {/* Painel Opcional de Época Especial (Arts. 31.º–34.º), Exame Combinado (MEC) e Apreciação Descritiva (Art. 16.º n.º 3) — Desktop >= 768px */}
                  {showSpecialExamsPanel && (
                    <div className="hidden md:block border border-[var(--sigre-border)] rounded-[20px] overflow-hidden bg-white">
                      <div className="px-4 py-2.5 bg-[var(--sigre-bg)] border-b border-[var(--sigre-border)] flex items-center justify-between">
                        <span className="text-xs font-bold text-[var(--sigre-ink)]">
                          Época Especial, Exames Combinados (MEC) e Apreciação Descritiva, {selectedDiscipline}
                        </span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs tabular-nums">
                          <thead className="bg-[var(--sigre-bg)] border-b border-[var(--sigre-border)] text-[11px] font-semibold text-[var(--sigre-muted)]">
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
                          <tbody className="divide-y divide-[var(--sigre-border)]">
                            {safeConsolidatedStudents.map((stu, idx) => {
                              const existingDisc = stu?.byDiscipline?.[selectedDiscipline];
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
                                <tr key={stu.studentId || idx} className="hover:bg-[var(--sigre-bg)]">
                                  <td className="py-2 px-3 font-bold text-[var(--sigre-ink)] whitespace-nowrap">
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
                                      className="w-16 px-1.5 py-1 bg-white border border-[var(--sigre-border)] rounded-[14px] text-xs font-bold text-center text-[var(--sigre-ink)]"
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
                                      className="w-16 px-1.5 py-1 bg-white border border-[var(--sigre-border)] rounded-[14px] text-xs font-bold text-center text-[var(--sigre-ink)]"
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
                                      className="w-16 px-1.5 py-1 bg-white border border-[var(--sigre-border)] rounded-[14px] text-xs font-bold text-center text-[var(--sigre-ink)]"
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
                                        className="w-14 px-1 py-1 bg-white border border-[var(--sigre-border)] rounded-[14px] text-xs font-bold text-center text-[var(--sigre-ink)]"
                                      />
                                      <span className="text-[var(--sigre-muted)]">/</span>
                                      <input
                                        type="number"
                                        min="0"
                                        max={modalScale.maxNumeric}
                                        disabled={!canEditCurrentMiniPauta}
                                        value={currentExam.notaCombinada2 ?? ''}
                                        placeholder="N2"
                                        onChange={(e) => setNum('notaCombinada2', e.target.value)}
                                        className="w-14 px-1 py-1 bg-white border border-[var(--sigre-border)] rounded-[14px] text-xs font-bold text-center text-[var(--sigre-ink)]"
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
                                      className="w-full min-w-[200px] px-2.5 py-1 bg-white border border-[var(--sigre-border)] rounded-[14px] text-xs text-[var(--sigre-ink)]"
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
                  {/* VISTA NATIVA MOBILE (< 768px) — CARTÕES INTERACTIVOS DE LANÇAMENTO DE NOTAS */}
                  <div className={`md:hidden space-y-3 ${isKeyboardOpen ? 'pb-16' : ''}`}>
                    {safeConsolidatedStudents.map((stu, idx) => {
                      const trimKey = selectedTrimestre === 'I' ? 't1' : selectedTrimestre === 'II' ? 't2' : 't3';
                      const existingDisc = stu?.byDiscipline?.[selectedDiscipline];
                      const savedTrim = existingDisc?.[trimKey] || { mac: 0, nt: 0, npt: 0, mt: 0 };

                      const inputKey = `${stu.studentId || stu.nomeCompleto}::${selectedMiniPautaClasse}::${selectedMiniPautaTurma}::${selectedDiscipline}::${selectedTrimestre}`;
                      const examKey = `${stu.studentId || stu.nomeCompleto}::${selectedMiniPautaClasse}::${selectedMiniPautaTurma}::${selectedDiscipline}`;

                      const currentEntry = gradeInputs[inputKey] ?? {
                        mac: savedTrim.mac,
                        nt: savedTrim.npt ?? savedTrim.nt ?? 0,
                        faltasInjustificadas: savedTrim.faltasInjustificadas ?? 0,
                        qualitativa:
                          savedTrim.qualitativa ||
                          (showQualCol && savedTrim.mt > 0
                            ? suggestQualitativeFromScore(savedTrim.mt, 10)
                            : ''),
                        qualitativaManual: Boolean(savedTrim.qualitativaManual),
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
                      const effectiveQual: QualitativeGradeLabel | '' = showQualCol
                        ? currentEntry.qualitativaManual
                          ? (currentEntry.qualitativa || '')
                          : currentEntry.qualitativa ||
                            (liveMt > 0 ? suggestQualitativeFromScore(liveMt, 10) : '')
                        : '';

                      const updateScoreMobile = (field: 'mac' | 'nt', rawStr: string) => {
                        const fieldKey = `${inputKey}::${field}`;
                        setRawGradeStrings((prev) => ({ ...prev, [fieldKey]: rawStr }));
                        if (rawStr.trim() === '') {
                          const nextMac = field === 'mac' ? 0 : currentEntry.mac;
                          const nextNt = field === 'nt' ? 0 : currentEntry.nt;
                          const nextMt = calcMT(nextMac, nextNt);
                          setGradeInputs((prev) => ({
                            ...prev,
                            [inputKey]: {
                              ...currentEntry,
                              [field]: 0,
                              ...(showQualCol && !currentEntry.qualitativaManual
                                ? {
                                    qualitativa:
                                      nextMt > 0 ? suggestQualitativeFromScore(nextMt, 10) : '',
                                  }
                                : {}),
                            },
                          }));
                          return;
                        }
                        const parsed = parseFloat(rawStr.replace(',', '.'));
                        if (!Number.isFinite(parsed)) return;
                        const clamped = Math.max(0, Math.min(modalScale.maxNumeric, roundOfficialUnit(parsed)));
                        const nextMac = field === 'mac' ? clamped : currentEntry.mac;
                        const nextNt = field === 'nt' ? clamped : currentEntry.nt;
                        const nextMt = calcMT(nextMac, nextNt);
                        setGradeInputs((prev) => ({
                          ...prev,
                          [inputKey]: {
                            ...currentEntry,
                            [field]: clamped,
                            ...(showQualCol && !currentEntry.qualitativaManual
                              ? {
                                  qualitativa:
                                    nextMt > 0 ? suggestQualitativeFromScore(nextMt, 10) : '',
                                }
                              : {}),
                          },
                        }));
                      };

                      const updateExamNumberMobile = (
                        field: 'exameNacional' | 'notaCombinada1' | 'notaCombinada2' | 'exameRecurso' | 'exameExtraordinario' | 'exameMelhoria',
                        rawStr: string
                      ) => {
                        const trimmed = rawStr.trim();
                        if (trimmed === '') {
                          setExtraExamInputs((prev) => ({
                            ...prev,
                            [examKey]: {
                              ...currentExam,
                              [field]: null,
                            },
                          }));
                          return;
                        }
                        const parsed = parseFloat(trimmed.replace(',', '.'));
                        if (!Number.isFinite(parsed)) return;
                        const clamped = Math.max(0, Math.min(modalScale.maxNumeric, roundOfficialUnit(parsed)));
                        setExtraExamInputs((prev) => ({
                          ...prev,
                          [examKey]: {
                            ...currentExam,
                            [field]: clamped,
                            ...(field === 'notaCombinada1' || field === 'notaCombinada2'
                              ? { isExameCombinado: true }
                              : {}),
                          },
                        }));
                      };

                      const isMacCalcOpen = macCalcRowKey === inputKey;
                      const statusLabel = !isEvaluated
                        ? 'Em Avaliação'
                        : isPassed
                        ? 'Positiva'
                        : 'Negativa';

                      return (
                        <div
                          key={`mobile-grade-${stu.studentId || idx}`}
                          className={`rounded-[16px] border p-4 space-y-3 transition-shadow ${
                            isDirtyRow
                              ? 'border-[var(--sigre-accent)]/40 bg-[var(--sigre-accent-soft)]/20'
                              : 'border-[var(--sigre-border)] bg-[var(--sigre-surface)]'
                          } ${isKeyboardOpen && activeGradeStudentIdx === idx ? 'ring-2 ring-[var(--sigre-accent)]/25' : ''}`}
                        >
                          {/* Cabeçalho do Cartão */}
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[12px] font-mono font-bold text-[var(--sigre-muted)]">
                                  #{idx + 1}
                                </span>
                                <span className="text-[15px] font-semibold text-[var(--sigre-ink)] break-words leading-snug">
                                  {stu.nomeCompleto}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 mt-1 text-[12px] text-[var(--sigre-muted)] tabular-nums">
                                <span>Cód: {stu.codigo}</span>
                                <span>· {stu.sala || activeTurmaInfo.sala}</span>
                                {isDirtyRow ? (
                                  <span className="px-2 py-0.5 rounded-full bg-[var(--sigre-accent-soft)] text-[var(--sigre-accent-hover)] text-[11px] font-bold">
                                    Editado
                                  </span>
                                ) : safeArray<'I' | 'II' | 'III'>(existingDisc?.trimestresSubmetidos).includes(selectedTrimestre) ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--sigre-bg)] text-[var(--sigre-ink)] text-[11px] font-semibold">
                                    Guardado
                                    <Check className="w-3 h-3 text-[var(--sigre-accent)]" />
                                  </span>
                                ) : null}
                              </div>
                            </div>

                            <div className="flex flex-col items-end gap-1 shrink-0">
                              <span
                                className={`text-[13px] font-bold px-2.5 py-1 rounded-full tabular-nums ${
                                  !isEvaluated
                                    ? 'bg-[var(--sigre-bg)] text-[var(--sigre-muted)]'
                                    : isPassed
                                    ? 'bg-[var(--sigre-bg)] text-[var(--sigre-ink)]'
                                    : 'bg-[var(--sigre-accent-soft)] text-[var(--sigre-accent-hover)]'
                                }`}
                              >
                                {isExamThirdTrim ? 'MFED' : `MT${selectedTrimestre === 'I' ? '1' : selectedTrimestre === 'II' ? '2' : '3'}`}:{' '}
                                {isEvaluated ? formatNumericScoreClean(evalScore) : '—'}
                              </span>
                              <span
                                className={`text-[11px] font-semibold ${
                                  isEvaluated && !isPassed ? 'text-[var(--sigre-accent-hover)]' : 'text-[var(--sigre-muted)]'
                                }`}
                              >
                                {statusLabel}
                              </span>
                            </div>
                          </div>

                          {isExamThirdTrim && (
                            <div className="flex items-center justify-between rounded-[10px] bg-[var(--sigre-bg)] border border-[var(--sigre-border)] px-3 py-1.5 text-[12px]">
                              <span className="font-medium text-[var(--sigre-muted)]">MT3 calculada (MT1 + MT2 + MAC3) ÷ 3:</span>
                              <strong className="font-mono text-[var(--sigre-ink)] tabular-nums">
                                {formatGradeForClass(liveMt, selectedMiniPautaClasse)}
                              </strong>
                            </div>
                          )}

                          {/* Grelha Táctil de Inputs (MAC / NPT ou EN / Faltas) */}
                          <div className="grid grid-cols-3 gap-2.5">
                            <div>
                              <div className="flex items-center justify-between mb-1">
                                <label className="text-[11px] font-semibold text-[var(--sigre-muted)]">
                                  MAC ({selectedTrimestre}ºT)
                                </label>
                                {canEditCurrentMiniPauta && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setMacCalcRowKey(isMacCalcOpen ? null : inputKey);
                                      setMacCalcRaw('');
                                    }}
                                    className="px-1.5 py-0.5 rounded-full border border-[var(--sigre-border)] bg-[var(--sigre-surface)] text-[11px] font-bold text-[var(--sigre-accent)] cursor-pointer"
                                    title="Calcular MAC de várias avaliações"
                                  >
                                    Σ
                                  </button>
                                )}
                              </div>
                              <input
                                type="number"
                                inputMode="decimal"
                                min="0"
                                max={modalScale.maxNumeric}
                                step="1"
                                disabled={!canEditCurrentMiniPauta}
                                data-grade-student-index={idx}
                                value={
                                  `${inputKey}::mac` in rawGradeStrings
                                    ? rawGradeStrings[`${inputKey}::mac`]
                                    : String(currentEntry.mac)
                                }
                                onFocus={(e) => handleMobileGradeInputFocus(idx, e.currentTarget)}
                                onChange={(e) => {
                                  if (!canEditCurrentMiniPauta) return;
                                  updateScoreMobile('mac', e.target.value);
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
                                className={`w-full min-h-[48px] px-2 bg-[var(--sigre-surface)] border border-[var(--sigre-border)] rounded-[12px] text-[16px] font-mono font-bold text-center outline-none focus:border-2 focus:border-[var(--sigre-accent)] disabled:bg-[var(--sigre-bg)] ${
                                  currentEntry.mac > 0 && !isPassingGradeForClass(currentEntry.mac, selectedMiniPautaClasse)
                                    ? 'text-[var(--sigre-accent-hover)]'
                                    : 'text-[var(--sigre-ink)]'
                                }`}
                              />
                            </div>

                            <div>
                              <label className="block text-[11px] font-semibold text-[var(--sigre-muted)] mb-1">
                                {isExamThirdTrim ? 'EN (Exame)' : `NPT (${selectedTrimestre}ºT)`}
                              </label>
                              {isExamThirdTrim ? (
                                <input
                                  type="number"
                                  inputMode="decimal"
                                  min="0"
                                  max={modalScale.maxNumeric}
                                  step="1"
                                  disabled={!canEditCurrentMiniPauta}
                                  value={currentExam.exameNacional ?? ''}
                                  placeholder="EN"
                                  onFocus={(e) => handleMobileGradeInputFocus(idx, e.currentTarget)}
                                  onChange={(e) => {
                                    if (!canEditCurrentMiniPauta) return;
                                    updateExamNumberMobile('exameNacional', e.target.value);
                                  }}
                                  className={`w-full min-h-[48px] px-2 bg-[var(--sigre-surface)] border border-[var(--sigre-border)] rounded-[12px] text-[16px] font-mono font-bold text-center outline-none focus:border-2 focus:border-[var(--sigre-accent)] disabled:bg-[var(--sigre-bg)] ${
                                    (currentExam.exameNacional ?? 0) > 0 &&
                                    !isPassingGradeForClass(currentExam.exameNacional ?? 0, selectedMiniPautaClasse)
                                      ? 'text-[var(--sigre-accent-hover)]'
                                      : 'text-[var(--sigre-ink)]'
                                  }`}
                                />
                              ) : (
                                <input
                                  type="number"
                                  inputMode="decimal"
                                  min="0"
                                  max={modalScale.maxNumeric}
                                  step="1"
                                  disabled={!canEditCurrentMiniPauta}
                                  value={
                                    `${inputKey}::nt` in rawGradeStrings
                                      ? rawGradeStrings[`${inputKey}::nt`]
                                      : String(currentEntry.nt)
                                  }
                                  onFocus={(e) => handleMobileGradeInputFocus(idx, e.currentTarget)}
                                  onChange={(e) => {
                                    if (!canEditCurrentMiniPauta) return;
                                    updateScoreMobile('nt', e.target.value);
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
                                  className={`w-full min-h-[48px] px-2 bg-[var(--sigre-surface)] border border-[var(--sigre-border)] rounded-[12px] text-[16px] font-mono font-bold text-center outline-none focus:border-2 focus:border-[var(--sigre-accent)] disabled:bg-[var(--sigre-bg)] ${
                                    currentEntry.nt > 0 && !isPassingGradeForClass(currentEntry.nt, selectedMiniPautaClasse)
                                      ? 'text-[var(--sigre-accent-hover)]'
                                      : 'text-[var(--sigre-ink)]'
                                  }`}
                                />
                              )}
                            </div>

                            <div>
                              <label className="block text-[11px] font-semibold text-[var(--sigre-muted)] mb-1">
                                Faltas
                              </label>
                              <input
                                type="number"
                                inputMode="numeric"
                                min="0"
                                max="60"
                                step="1"
                                disabled={!canEditCurrentMiniPauta}
                                value={currentEntry.faltasInjustificadas ?? 0}
                                onFocus={(e) => handleMobileGradeInputFocus(idx, e.currentTarget)}
                                onChange={(e) => {
                                  if (!canEditCurrentMiniPauta) return;
                                  const val = Math.max(0, Math.min(60, parseInt(e.target.value || '0', 10) || 0));
                                  setGradeInputs((prev) => ({
                                    ...prev,
                                    [inputKey]: { ...currentEntry, faltasInjustificadas: val },
                                  }));
                                }}
                                className="w-full min-h-[48px] px-2 bg-[var(--sigre-surface)] border border-[var(--sigre-border)] rounded-[12px] text-[16px] font-mono font-bold text-center text-[var(--sigre-ink)] outline-none focus:border-2 focus:border-[var(--sigre-accent)] disabled:bg-[var(--sigre-bg)]"
                              />
                            </div>
                          </div>

                          {isMacCalcOpen && (
                            <div className="flex items-center gap-2 pt-1">
                              <input
                                type="text"
                                placeholder={modalScale.maxNumeric === 10 ? 'Notas: 7, 8, 9' : 'Notas: 12, 14, 15'}
                                value={macCalcRaw}
                                onChange={(e) => setMacCalcRaw(e.target.value)}
                                className="flex-1 min-h-[44px] px-3 text-[16px] bg-[var(--sigre-surface)] border border-[var(--sigre-border)] rounded-[12px] text-[var(--sigre-ink)] outline-none focus:border-2 focus:border-[var(--sigre-accent)]"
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
                                    const nextMt = calcMT(computedMac, currentEntry.nt);
                                    setGradeInputs((prev) => ({
                                      ...prev,
                                      [inputKey]: {
                                        ...currentEntry,
                                        mac: computedMac,
                                        ...(showQualCol && !currentEntry.qualitativaManual
                                          ? {
                                              qualitativa:
                                                nextMt > 0 ? suggestQualitativeFromScore(nextMt, 10) : '',
                                            }
                                          : {}),
                                      },
                                    }));
                                  }
                                  setMacCalcRowKey(null);
                                  setMacCalcRaw('');
                                }}
                                className="min-h-[44px] px-4 rounded-full bg-[var(--sigre-accent)] text-white text-[13px] font-bold cursor-pointer"
                              >
                                Aplicar
                              </button>
                            </div>
                          )}

                          {showQualCol && (
                            <div>
                              <label className="block text-[11px] font-semibold text-[var(--sigre-muted)] mb-1">
                                Avaliação Qualitativa
                              </label>
                              <select
                                disabled={!canEditCurrentMiniPauta}
                                value={effectiveQual}
                                onChange={(e) => {
                                  if (!canEditCurrentMiniPauta) return;
                                  const val = e.target.value as QualitativeGradeLabel | '';
                                  setGradeInputs((prev) => ({
                                    ...prev,
                                    [inputKey]: {
                                      ...currentEntry,
                                      qualitativa: val,
                                      qualitativaManual: Boolean(val),
                                    },
                                  }));
                                }}
                                className={`w-full min-h-[48px] px-3 bg-[var(--sigre-surface)] border rounded-[12px] text-[16px] font-semibold outline-none focus:border-2 focus:border-[var(--sigre-accent)] disabled:bg-[var(--sigre-bg)] disabled:text-[var(--sigre-muted)] ${
                                  effectiveQual === 'Insuficiente'
                                    ? 'border-[var(--sigre-accent)] text-[var(--sigre-accent-hover)]'
                                    : 'border-[var(--sigre-border)] text-[var(--sigre-ink)]'
                                }`}
                              >
                                <option value="">Selecionar…</option>
                                {QUALITATIVE_GRADES.map((g) => (
                                  <option key={g} value={g}>
                                    {g}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}

                          {showSpecialExamsPanel && (
                            <div className="pt-2.5 border-t border-[var(--sigre-border)] space-y-2.5">
                              <span className="block text-[11px] font-bold uppercase tracking-wide text-[var(--sigre-muted)]">
                                Época Especial & Apreciação
                              </span>
                              <div className="grid grid-cols-3 gap-2">
                                <div>
                                  <label className="block text-[11px] font-semibold text-[var(--sigre-muted)] mb-1">Recurso</label>
                                  <input
                                    type="number"
                                    inputMode="decimal"
                                    min="0"
                                    max={modalScale.maxNumeric}
                                    disabled={!canEditCurrentMiniPauta}
                                    value={currentExam.exameRecurso ?? ''}
                                    placeholder="—"
                                    onChange={(e) => updateExamNumberMobile('exameRecurso', e.target.value)}
                                    className="w-full min-h-[44px] px-2 bg-[var(--sigre-surface)] border border-[var(--sigre-border)] rounded-[12px] text-[16px] font-mono font-bold text-center text-[var(--sigre-ink)]"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-semibold text-[var(--sigre-muted)] mb-1">Extraord.</label>
                                  <input
                                    type="number"
                                    inputMode="decimal"
                                    min="0"
                                    max={modalScale.maxNumeric}
                                    disabled={!canEditCurrentMiniPauta}
                                    value={currentExam.exameExtraordinario ?? ''}
                                    placeholder="—"
                                    onChange={(e) => updateExamNumberMobile('exameExtraordinario', e.target.value)}
                                    className="w-full min-h-[44px] px-2 bg-[var(--sigre-surface)] border border-[var(--sigre-border)] rounded-[12px] text-[16px] font-mono font-bold text-center text-[var(--sigre-ink)]"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-semibold text-[var(--sigre-muted)] mb-1">Melhoria</label>
                                  <input
                                    type="number"
                                    inputMode="decimal"
                                    min="0"
                                    max={modalScale.maxNumeric}
                                    disabled={!canEditCurrentMiniPauta}
                                    value={currentExam.exameMelhoria ?? ''}
                                    placeholder="—"
                                    onChange={(e) => updateExamNumberMobile('exameMelhoria', e.target.value)}
                                    className="w-full min-h-[44px] px-2 bg-[var(--sigre-surface)] border border-[var(--sigre-border)] rounded-[12px] text-[16px] font-mono font-bold text-center text-[var(--sigre-ink)]"
                                  />
                                </div>
                              </div>
                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <label className="block text-[11px] font-semibold text-[var(--sigre-muted)] mb-1">Combinado N1</label>
                                  <input
                                    type="number"
                                    inputMode="decimal"
                                    min="0"
                                    max={modalScale.maxNumeric}
                                    disabled={!canEditCurrentMiniPauta}
                                    value={currentExam.notaCombinada1 ?? ''}
                                    placeholder="N1"
                                    onChange={(e) => updateExamNumberMobile('notaCombinada1', e.target.value)}
                                    className="w-full min-h-[44px] px-2 bg-[var(--sigre-surface)] border border-[var(--sigre-border)] rounded-[12px] text-[16px] font-mono font-bold text-center text-[var(--sigre-ink)]"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-semibold text-[var(--sigre-muted)] mb-1">Combinado N2</label>
                                  <input
                                    type="number"
                                    inputMode="decimal"
                                    min="0"
                                    max={modalScale.maxNumeric}
                                    disabled={!canEditCurrentMiniPauta}
                                    value={currentExam.notaCombinada2 ?? ''}
                                    placeholder="N2"
                                    onChange={(e) => updateExamNumberMobile('notaCombinada2', e.target.value)}
                                    className="w-full min-h-[44px] px-2 bg-[var(--sigre-surface)] border border-[var(--sigre-border)] rounded-[12px] text-[16px] font-mono font-bold text-center text-[var(--sigre-ink)]"
                                  />
                                </div>
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-[var(--sigre-muted)] mb-1">
                                  Apreciação Descritiva (Art. 16.º)
                                </label>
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
                                  className="w-full min-h-[44px] px-3 bg-[var(--sigre-surface)] border border-[var(--sigre-border)] rounded-[12px] text-[16px] text-[var(--sigre-ink)]"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              );
            })()}
          </div>

          {/* Keyboard Accessory Bar compacta (h-12) quando o teclado virtual está aberto no mobile (< 768px) */}
          {isKeyboardOpen && (
            <div
              className="md:hidden fixed left-0 right-0 z-40 h-12 px-3 bg-[var(--sigre-surface)]/95 backdrop-blur-md border-t border-[var(--sigre-border)] shadow-[0_-4px_16px_rgba(0,0,0,0.08)] flex items-center justify-between gap-2"
              style={{ bottom: `${keyboardInset}px` }}
            >
              <button
                id="btn-mobile-next-student-grade"
                type="button"
                disabled={safeConsolidatedStudents.length === 0 || !canEditCurrentMiniPauta}
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleFocusNextGradeStudent}
                className="h-9 px-3.5 rounded-full border border-[var(--sigre-border)] bg-[var(--sigre-bg)] text-[13px] font-semibold text-[var(--sigre-ink)] hover:border-[#1E2024]/30 active:scale-[0.97] transition-all duration-150 disabled:opacity-40 cursor-pointer"
              >
                {isAtLastGradeStudent ? 'Concluir' : 'Próximo aluno ↵'}
              </button>
              <button
                id="btn-mobile-save-grades-accessory"
                type="button"
                disabled={
                  isSavingGrades ||
                  !canEditCurrentMiniPauta ||
                  !hasMandatoryGradeFilters ||
                  safeConsolidatedStudents.length === 0
                }
                onClick={handleSaveConsolidatedGrades}
                className="h-9 px-4 rounded-full bg-[#E05A4F] hover:bg-[#C94237] text-white text-[13px] font-semibold shadow-xs active:scale-[0.97] transition-all duration-150 disabled:opacity-40 cursor-pointer"
              >
                {isSavingGrades ? 'A gravar...' : 'Guardar notas'}
              </button>
            </div>
          )}

          {/* Rodapé com Acções de Gravação e Sincronização (Sticky no Mobile < 768px quando teclado fechado) */}
          <div
            className={`p-4 border-t border-[var(--sigre-border)] md:border-[var(--sigre-border)] flex flex-col-reverse sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-between gap-2.5 sm:gap-3 bg-[var(--sigre-surface)] md:bg-[var(--sigre-bg)] max-md:sticky max-md:bottom-[calc(88px+env(safe-area-inset-bottom,0px))] max-md:z-20 max-md:bg-[var(--sigre-surface)]/95 max-md:backdrop-blur-sm max-md:shadow-[0_-4px_16px_rgba(0,0,0,0.06)] ${
              isKeyboardOpen ? 'max-md:hidden' : ''
            }`}
          >
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                setActiveWorkspaceTab('alunos');
                setIsGradeModalOpen(false);
              }}
              className="min-h-[46px] md:min-h-0 text-[13.5px] md:text-xs font-bold text-[var(--sigre-ink)] md:text-[var(--sigre-muted)] hover:text-[var(--sigre-ink)] px-4 py-2 rounded-full border border-[var(--sigre-border)] md:border-0 hover:bg-[var(--sigre-bg)] active:scale-[0.97] transition-all duration-150 cursor-pointer"
            >
              Ver Lista de Alunos
            </button>
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5">
              <ActionProgressButton
                type="button"
                variant="primary"
                icon="save"
                isLoading={isSavingGrades}
                loadingLabel="A gravar notas..."
                label={`Guardar Notas (${selectedTrimestre}º Trimestre)`}
                disabled={
                  isSavingGrades ||
                  !canEditCurrentMiniPauta ||
                  !hasMandatoryGradeFilters ||
                  safeConsolidatedStudents.length === 0
                }
                className="max-md:w-full max-md:h-12 max-md:text-[14.5px]"
                onClick={handleSaveConsolidatedGrades}
              />

              {/* Submeter para Direcção (rascunho) — abre Conferência Pré-Envio + Ritual de Selagem */}
              {existingMiniPautaForTarget && currentWorkflowStatus === 'rascunho' && (
                <ActionProgressButton
                  type="button"
                  isLoading={isSubmittingWorkflow}
                  disabled={!canEditCurrentMiniPauta || isSavingGrades}
                  label="Submeter Mini-Pauta à Direcção"
                  loadingLabel="A selar mini-pauta..."
                  icon="verified"
                  className="max-md:w-full max-md:h-12 max-md:text-[14.5px]"
                  onClick={() => setIsPreSubmitModalOpen(true)}
                />
              )}

              {existingMiniPautaForTarget && currentWorkflowStatus === 'devolvida' && (
                <div className="w-full mt-2 pt-3 border-t border-[var(--sigre-border)] md:border-[var(--sigre-border)] flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <input
                    type="text"
                    value={teacherCorrectionReply}
                    onChange={(e) => setTeacherCorrectionReply(e.target.value)}
                    placeholder="Nota curta de correcção para a Direcção (opcional)..."
                    className="flex-1 min-h-[48px] md:min-h-0 md:h-10 px-3.5 rounded-[12px] md:rounded-full bg-[var(--sigre-surface)] md:bg-[var(--sigre-bg)] border border-[var(--sigre-border)] md:border-0 text-[16px] md:text-xs font-medium text-[var(--sigre-ink)] md:text-[var(--sigre-ink)] placeholder:text-[var(--sigre-muted)] md:placeholder:text-[var(--sigre-muted)] outline-none focus:bg-white focus:border-2 focus:border-[var(--sigre-accent)] md:focus:border-0 md:focus:ring-2 md:focus:ring-[var(--sigre-accent)]/25"
                  />
                  <ActionProgressButton
                    type="button"
                    isLoading={isSubmittingWorkflow}
                    disabled={!canEditCurrentMiniPauta || isSavingGrades}
                    label="Reenviar para Direcção"
                    loadingLabel="A reenviar..."
                    icon="send"
                    className="max-md:w-full max-md:h-12 max-md:text-[14.5px]"
                    onClick={async () => {
                      if (!existingMiniPautaForTarget) return;
                      setIsSubmittingWorkflow(true);
                      showGlobalSaveSpinner('A reenviar mini-pauta corrigida...');
                      try {
                        const res = await transitionMiniPautaWorkflow({
                          record: existingMiniPautaForTarget,
                          trimestre: selectedTrimestre,
                          action: 'reenviar',
                          user: currentUser,
                          respostaProfessor: teacherCorrectionReply.trim(),
                          schoolId: effectiveSchoolId,
                        });
                        if (!res.ok) {
                          setGradeSaveError(res.error || 'Não foi possível reenviar a mini-pauta.');
                          return;
                        }
                        setTeacherCorrectionReply('');
                        setWorkflowVersion((v) => v + 1);
                        showGlobalSaveToast(
                          'success',
                          `Mini-pauta reenviada (v${res.workflow?.versao || 2}) para revisão da Direcção.`
                        );
                      } finally {
                        setIsSubmittingWorkflow(false);
                        hideGlobalSaveSpinner();
                      }
                    }}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Matrícula / Edição de Aluno */}
      {isRegisterModalOpen && (
        <Suspense fallback={<ModalLoadingSkeleton label="A abrir formulário de matrícula..." />}>
          <StudentRegistrationModal
            isOpen={isRegisterModalOpen}
            onClose={() => {
              setIsRegisterModalOpen(false);
              setEditingStudent(null);
            }}
            initialData={editingStudent}
            onSuccess={async (data) => {
              await handleSuccessRegistration(data);
            }}
            defaultGradeClass={selectedMiniPautaClasse}
            defaultTurma={selectedMiniPautaTurma}
            defaultRoom={activeTurmaInfo.sala}
            defaultPeriod={activeTurmaInfo.turno}
            schoolName={editingStudent?.escola || effectiveSchoolName || schoolName}
            schoolId={editingStudent?.schoolId || effectiveSchoolId}
            schools={schools}
            lockSchool={true}
          />
        </Suspense>
      )}

      {/* Modal de Lista de Alunos em PDF (A-Z) */}
      {isTurmaPdfModalOpen && (
        <Suspense fallback={<ModalLoadingSkeleton label="A preparar lista de alunos em PDF..." />}>
          <TurmaStudentListPdfModal
            isOpen={isTurmaPdfModalOpen}
            onClose={() => setIsTurmaPdfModalOpen(false)}
            initialClass={selectedMiniPautaClasse}
            initialTurma={selectedMiniPautaTurma}
            schoolName={effectiveSchoolName || 'Unidade Escolar'}
            schoolId={effectiveSchoolId}
            students={activeTurmaStudents}
            teacherAssignedTurmas={isTeacherUser ? teacherAssignedTurmas : undefined}
            professorTitular={activeTeacherName}
          />
        </Suspense>
      )}

      {/* Modal de Exportação da Pauta com Notas e Médias em PDF */}
      {isPautaPdfModalOpen && (
        <Suspense fallback={<ModalLoadingSkeleton label="A preparar exportação de pauta PDF..." />}>
          <PautaPdfExportModal
            isOpen={isPautaPdfModalOpen}
            onClose={() => setIsPautaPdfModalOpen(false)}
            students={activeTurmaStudents}
            teacherAssignedTurmas={isTeacherUser ? teacherAssignedTurmas : undefined}
            teacherFallbackDisciplinas={isTeacherUser ? teacherAssignmentScope.fallbackDisciplinas : undefined}
            selectedDisciplineInitial={selectedDiscipline}
            metadata={{
              escola: effectiveSchoolName || 'Unidade Escolar',
              schoolId: effectiveSchoolId || undefined,
              turma: selectedMiniPautaTurma,
              classe: selectedMiniPautaClasse,
              turno: activeTurmaInfo.turno,
              sala: activeTurmaInfo.sala,
              anoLectivo: '2026/2027',
              trimestre: `${selectedTrimestre}º Trimestre`,
              professorTitular: activeTeacherName,
            }}
          />
        </Suspense>
      )}
      {/* Modal de Emissão de Boletins de Notas por Turma / Sala (Professor) */}
      {isBoletimModalOpen && (
        <Suspense fallback={<ModalLoadingSkeleton label="A preparar boletins de notas..." />}>
          <TeacherBoletimNotasModal
            isOpen={isBoletimModalOpen}
            onClose={() => setIsBoletimModalOpen(false)}
            schoolName={effectiveSchoolName || schoolName || 'Unidade Escolar'}
            schoolId={effectiveSchoolId}
            teacherName={activeTeacherName}
            assignedTurmas={teacherAssignedTurmas}
            allStudents={students}
            initialClasse={selectedMiniPautaClasse}
            initialTurma={selectedMiniPautaTurma}
            initialSala={selectedMiniPautaSala !== 'Todas as Salas' ? selectedMiniPautaSala : undefined}
          />
        </Suspense>
      )}
      {/* Modal de Conferência Pré-Envio da Mini-Pauta (Fase 3 — Ritual de Submissão) */}
      {(() => {
        const rowsForDiag = safeArray(existingMiniPautaForTarget?.rows);
        const totalAlunos = Math.max(activeTurmaStudents.length, rowsForDiag.length);
        let avaliados = 0;
        let positivas = 0;
        let negativas = 0;
        let somaNotas = 0;

        rowsForDiag.forEach((row: any) => {
          const trimObj =
            selectedTrimestre === 'I'
              ? row?.t1
              : selectedTrimestre === 'II'
                ? row?.t2
                : row?.t3;
          const score = Number(trimObj?.mt ?? row?.mfd ?? 0);
          const hasQual = Boolean(trimObj?.qualitativa && String(trimObj.qualitativa).trim());
          const isEvaluated = score > 0 || hasQual;
          if (!isEvaluated) return;
          avaliados += 1;
          somaNotas += score;
          if (isPassingGradeForClass(score, selectedMiniPautaClasse)) {
            positivas += 1;
          } else {
            negativas += 1;
          }
        });

        const pendentes = Math.max(0, totalAlunos - avaliados);
        const avgNumeric = avaliados > 0 ? somaNotas / avaliados : 0;
        const mediaTurmaFormatada =
          avaliados > 0 ? formatGradeForClass(avgNumeric, selectedMiniPautaClasse) : '—';
        const turmaLabel = `${selectedMiniPautaClasse} ${selectedMiniPautaTurma}`;

        const handleConfirmSubmitMiniPauta = async () => {
          if (!existingMiniPautaForTarget) return;
          setIsSubmittingWorkflow(true);
          showGlobalSaveSpinner('A selar e enviar mini-pauta para a Direcção...');
          try {
            const res = await transitionMiniPautaWorkflow({
              record: existingMiniPautaForTarget,
              trimestre: selectedTrimestre,
              action: 'submeter',
              user: currentUser,
              schoolId: effectiveSchoolId,
            });
            if (!res.ok) {
              setGradeSaveError(res.error || 'Não foi possível submeter a mini-pauta.');
              return;
            }
            const timestampIso =
              res.workflow?.historico?.[0]?.timestamp || new Date().toISOString();
            const authenticityCode = generateSigreAuthenticityCode({
              classe: selectedMiniPautaClasse,
              turma: selectedMiniPautaTurma,
              disciplina: selectedDiscipline,
              periodo: `${selectedTrimestre}T`,
              schoolName: effectiveSchoolName || schoolName || 'Unidade Escolar',
              timestampIso,
            });
            setWorkflowVersion((v) => v + 1);
            setIsPreSubmitModalOpen(false);
            setSealedSubmissionModal({
              title: `Mini-Pauta de ${selectedDiscipline} (${turmaLabel} · ${selectedTrimestre}º Trimestre) Selada e Enviada à Direcção`,
              subtitle: `Registo oficial gravado na linha temporal da turma (v${res.workflow?.versao || 1}). A edição permanece protegida até validação da Direcção Escolar.`,
              authenticityCode,
              timestampIso,
              metrics: [
                { label: 'Alunos Avaliados', value: `${avaliados}/${totalAlunos}`, tone: pendentes > 0 ? 'warning' : 'neutral' },
                { label: 'Média da Turma', value: mediaTurmaFormatada, tone: 'neutral' },
                { label: 'Notas Positivas', value: positivas, tone: 'success' },
                { label: 'Notas Negativas', value: negativas, tone: negativas > 0 ? 'danger' : 'neutral' },
              ],
            });
          } finally {
            setIsSubmittingWorkflow(false);
            hideGlobalSaveSpinner();
          }
        };

        return (
          <>
            <ModalShell
              id="teacher-minipauta-presubmit-modal"
              isOpen={isPreSubmitModalOpen}
              onClose={() => !isSubmittingWorkflow && setIsPreSubmitModalOpen(false)}
              title="Conferência Pré-Envio da Mini-Pauta"
              subtitle={`${selectedDiscipline} · ${turmaLabel} · ${selectedTrimestre}º Trimestre`}
              icon={<SigreIcon name="fact_check" size={20} className="text-[var(--sigre-accent)]" />}
              maxWidthClass="max-w-lg"
              closeOnBackdrop={!isSubmittingWorkflow}
              closeOnEscape={!isSubmittingWorkflow}
              footer={
                <>
                  <button
                    type="button"
                    disabled={isSubmittingWorkflow}
                    onClick={() => setIsPreSubmitModalOpen(false)}
                    className="h-10 px-4 rounded-full bg-[var(--sigre-bg)] hover:bg-[var(--sigre-border)] text-xs font-semibold text-[var(--sigre-ink)] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Rever Notas
                  </button>
                  <ActionProgressButton
                    type="button"
                    isLoading={isSubmittingWorkflow}
                    label="Confirmar e Selar Mini-Pauta"
                    loadingLabel="A selar e enviar..."
                    icon="verified"
                    onClick={handleConfirmSubmitMiniPauta}
                  />
                </>
              }
            >
              <div className="space-y-4">
                <p className="text-[13.5px] text-[var(--sigre-ink-secondary)] leading-relaxed">
                  Verifique o diagnóstico real da grelha antes de selar e submeter à Direcção Escolar. Após o envio, o registo é autenticado na linha temporal da turma.
                </p>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="rounded-[14px] bg-[var(--sigre-bg)] border border-[var(--sigre-border)] p-3">
                    <p className="text-[11px] font-semibold text-[var(--sigre-muted)]">Avaliados</p>
                    <p className="mt-0.5 text-[18px] font-bold text-[var(--sigre-ink)] tabular-nums">
                      {avaliados}/{totalAlunos}
                    </p>
                  </div>
                  <div className="rounded-[14px] bg-[var(--sigre-bg)] border border-[var(--sigre-border)] p-3">
                    <p className="text-[11px] font-semibold text-[var(--sigre-muted)]">Pendentes</p>
                    <p
                      className={`mt-0.5 text-[18px] font-bold tabular-nums ${
                        pendentes > 0 ? 'text-[#E05A4F]' : 'text-[#1E2024]'
                      }`}
                    >
                      {pendentes}
                    </p>
                  </div>
                  <div className="rounded-[14px] bg-[var(--sigre-bg)] border border-[var(--sigre-border)] p-3">
                    <p className="text-[11px] font-semibold text-[var(--sigre-muted)]">Média</p>
                    <p className="mt-0.5 text-[18px] font-bold text-[var(--sigre-ink)] tabular-nums">
                      {mediaTurmaFormatada}
                    </p>
                  </div>
                  <div className="rounded-[14px] bg-[var(--sigre-bg)] border border-[var(--sigre-border)] p-3">
                    <p className="text-[11px] font-semibold text-[var(--sigre-muted)]">Pos. / Neg.</p>
                    <p className="mt-0.5 text-[16px] font-bold tabular-nums">
                      <span className="text-[#1E2024]">{positivas}</span>
                      <span className="text-[var(--sigre-muted)] mx-1">/</span>
                      <span className={negativas > 0 ? 'text-[#E05A4F]' : 'text-[var(--sigre-muted)]'}>
                        {negativas}
                      </span>
                    </p>
                  </div>
                </div>

                {pendentes > 0 ? (
                  <div className="rounded-[14px] bg-[#FDECEB] border border-[#E05A4F]/25 p-3.5 flex items-start gap-2.5">
                    <SigreIcon name="warning" size={18} filled className="text-[#E05A4F] shrink-0 mt-0.5" />
                    <div className="text-[12.5px] text-[#1E2024] leading-relaxed">
                      <strong className="font-semibold text-[#C94237]">
                        {pendentes === 1
                          ? '1 aluno ainda sem nota lançada nesta disciplina.'
                          : `${pendentes} alunos ainda sem nota lançada nesta disciplina.`}
                      </strong>{' '}
                      Pode voltar atrás para preencher os campos em branco ou confirmar o envio mesmo assim se corresponder a alunos transferidos/desistentes.
                    </div>
                  </div>
                ) : (
                  <div className="rounded-[14px] bg-[#F3F5F8] border border-[#E8E8ED] p-3.5 flex items-start gap-2.5">
                    <SigreIcon name="check_circle" size={18} filled className="text-[#1E2024] shrink-0 mt-0.5" />
                    <p className="text-[12.5px] text-[#1E2024] leading-relaxed">
                      Todos os <strong>{totalAlunos} alunos</strong> possuem avaliação registada neste trimestre. A mini-pauta está pronta para selagem institucional.
                    </p>
                  </div>
                )}
              </div>
            </ModalShell>

            {sealedSubmissionModal && (
              <InstitutionalSealModal
                isOpen={Boolean(sealedSubmissionModal)}
                onClose={() => setSealedSubmissionModal(null)}
                modalId="teacher-minipauta-sealed-modal"
                badgeLabel="Mini-Pauta Selada e Enviada"
                variant="success"
                title={sealedSubmissionModal.title}
                subtitle={sealedSubmissionModal.subtitle}
                metrics={sealedSubmissionModal.metrics}
                signerName={activeTeacherName || 'Docente Titular'}
                signerRole="Docente Responsável"
                schoolName={effectiveSchoolName || schoolName || 'Unidade Escolar'}
                timestampIso={sealedSubmissionModal.timestampIso}
                authenticityCode={sealedSubmissionModal.authenticityCode}
                auditNote="Acto registado na linha temporal oficial da mini-pauta (wf.historico) com carimbo de autenticidade SIGRE."
                primaryAction={{
                  label: 'Emitir Cópia PDF da Mini-Pauta',
                  icon: 'picture_as_pdf',
                  onClick: () => {
                    setSealedSubmissionModal(null);
                    setIsPautaPdfModalOpen(true);
                  },
                }}
                secondaryAction={{
                  label: 'Voltar à Turma',
                  icon: 'arrow_back',
                  onClick: () => {
                    setSealedSubmissionModal(null);
                    setActiveWorkspaceTab('alunos');
                  },
                }}
              />
            )}
          </>
        );
      })()}
    </div>
  );
});

